import assert from "node:assert/strict";
import { test } from "node:test";
import { liveSoldItems, resolvePeriod, siteSoldItems, sortRows } from "./margin-items";
import type { MarginRow } from "./margins";
import type { OrderItem, SaleItem, SaleRow, SiteOrderRow } from "./types";

const order = (id: string, patch: Partial<SiteOrderRow> = {}): SiteOrderRow => ({
  orderId: id,
  stripeSessionId: id,
  createdAt: new Date("2026-12-22T10:00:00Z"),
  totalCents: 1500,
  shippingCents: 500,
  status: "paid",
  customerName: null,
  customerEmail: null,
  ...patch,
});

const item = (session: string, cardId: string, quantity: number, unitPriceCents: number): OrderItem => ({
  stripeSessionId: session,
  cardId,
  variant: "base",
  quantity,
  unitPriceCents,
});

const total = (items: { quantity: number; unitPriceCents: number }[]) =>
  items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);

test("site : pas de reduction quand les cartes ne depassent pas le montant paye", () => {
  const r = siteSoldItems([order("a")], [item("a", "c1", 2, 300), item("a", "c2", 1, 400)]);
  assert.deepEqual(
    r.soldItems.map((i) => [i.cardId, i.quantity, i.unitPriceCents, i.date]),
    [["c1", 2, 300, "2026-12-22"], ["c2", 1, 400, "2026-12-22"]],
  );
});

test("site : bon de reduction reparti au prorata, somme exacte", () => {
  // paye 1500 - 500 de port = 1000 pour 1500 de cartes
  const r = siteSoldItems([order("a")], [item("a", "c1", 3, 200), item("a", "c2", 1, 900)]);
  assert.equal(total(r.soldItems), 1000);
  const c1 = r.soldItems.filter((i) => i.cardId === "c1");
  assert.equal(c1.reduce((s, i) => s + i.quantity, 0), 3);
  assert.equal(total(c1), 400);
});

test("site : une carte gratuite reste a 0, port superieur au total => 0", () => {
  const r = siteSoldItems([order("a")], [item("a", "c1", 1, 0), item("a", "c2", 1, 2000)]);
  assert.deepEqual(r.soldItems.map((i) => [i.cardId, i.unitPriceCents]), [["c1", 0], ["c2", 1000]]);
  const free = siteSoldItems([order("b", { totalCents: 100 })], [item("b", "c1", 1, 300)]);
  assert.equal(total(free.soldItems), 0);
});

test("site : remboursee ignoree, sans montant et sans cartes comptees a part", () => {
  const r = siteSoldItems(
    [
      order("ref", { status: "refunded" }),
      order("noamount", { totalCents: null }),
      order("pending"),
    ],
    [item("ref", "c1", 1, 100), item("noamount", "c2", 2, 100)],
  );
  assert.deepEqual(r.soldItems, []);
  assert.equal(r.unknownAmountOrders, 1);
  assert.equal(r.unknownAmountCards, 2);
  assert.equal(r.pendingOrders, 1);
});

const sale = (id: string, grossCents: number): SaleRow => ({
  id,
  date: "2026-12-21",
  channel: "voggt",
  label: id,
  grossCents,
  feesCents: 0,
  importKey: null,
  createdAt: new Date(),
});

test("lives : prix enregistre x quantite, ventes sans cartes comptees", () => {
  const items: SaleItem[] = [
    { id: "i", saleId: "s1", cardId: "c1", variant: "reverse", quantity: 2, unitPriceCents: 250 },
  ];
  const r = liveSoldItems([sale("s1", 700), sale("s2", 400), sale("s3", 100)], items);
  assert.deepEqual(r.soldItems, [
    { cardId: "c1", variant: "reverse", quantity: 2, unitPriceCents: 250, date: "2026-12-21" },
  ]);
  assert.equal(r.salesWithoutCards, 2);
  assert.equal(r.salesWithoutCardsCents, 500);
});

test("periode : annee prioritaire, mois par defaut", () => {
  const now = new Date("2026-12-31T23:30:00Z"); // deja 2027 a Paris
  assert.deepEqual(resolvePeriod({}, now), { kind: "mois", from: "2027-01", to: "2027-01" });
  assert.deepEqual(resolvePeriod({ mois: "2026-05" }, now), { kind: "mois", from: "2026-05", to: "2026-05" });
  assert.deepEqual(resolvePeriod({ annee: "2026", mois: "2026-05" }, now), {
    kind: "annee",
    from: "2026-01",
    to: "2026-12",
  });
  assert.equal(resolvePeriod({ annee: "abc" }, now).kind, "mois");
});

test("tri : marge, marge croissante, ventes", () => {
  const row = (key: string, salesCents: number, marginCents: number): MarginRow => ({
    key,
    cardId: key,
    variant: "base",
    soldQuantity: 1,
    salesCents,
    costCents: salesCents - marginCents,
    marginCents,
  });
  const rows = [row("a", 100, 50), row("b", 900, 10), row("c", 500, 300)];
  const keys = (tri: Parameters<typeof sortRows>[1]) => sortRows(rows, tri).map((r) => r.key);
  assert.deepEqual(keys("marge"), ["c", "a", "b"]);
  assert.deepEqual(keys("marge-asc"), ["b", "a", "c"]);
  assert.deepEqual(keys("ventes"), ["b", "c", "a"]);
});

test("site : commande analysee sans carte non comptee, sans prix comptee a part", () => {
  const r = siteSoldItems(
    [order("sleeves"), order("noprice"), order("partial"), order("new"), order("ref", { status: "refunded" })],
    [item("partial", "c1", 1, 100)],
    [
      { stripeSessionId: "sleeves", cardLines: 0, unpricedLines: 0 },
      { stripeSessionId: "noprice", cardLines: 0, unpricedLines: 2 },
      { stripeSessionId: "partial", cardLines: 1, unpricedLines: 1 },
      { stripeSessionId: "ref", cardLines: 0, unpricedLines: 1 },
    ],
  );
  assert.equal(r.pendingOrders, 1);
  assert.equal(r.pricelessOrders, 2);
  assert.equal(r.soldItems.length, 1);
});
