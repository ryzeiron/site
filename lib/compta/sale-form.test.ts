import test from "node:test";
import assert from "node:assert/strict";
import { parseSaleItems, saleLineRows, savedSaleLines, type SaleFormLine } from "./sale-form";

const line = (uid: string, quantity: string, cost = "", sitePriceCents: number | null = null): SaleFormLine => ({
  uid,
  cardId: uid,
  variant: "base",
  quantity,
  cost,
  extraCost: null,
  sitePriceCents,
});
const row = (cardId: string, quantity: number, unitPriceCents: number) => ({
  cardId,
  variant: "base",
  quantity,
  unitPriceCents,
});

test("prix par defaut : total moins port, au prorata du prix du site", () => {
  const r = saleLineRows([line("a", "1", "", 300), line("b", "1", "", 100)], 900, 500);
  assert.ok(r.ok);
  assert.deepEqual(r.rows, [row("a", 1, 300), row("b", 1, 100)]);
  assert.equal(r.auto.a.cost, "3,00");
});

test("les prix saisis sont gardes, le reste est reparti", () => {
  const r = saleLineRows([line("a", "1", "7,50"), line("b", "3")], 1000, 0);
  assert.ok(r.ok);
  // 250 sur 3 : une ligne en deux parties
  assert.deepEqual(r.rows, [row("a", 1, 750), row("b", 2, 83), row("b", 1, 84)]);
  assert.deepEqual(r.auto.b, { cost: "0,83", extraCost: "0,84" });
});

test("prix saisis sans total, et erreurs", () => {
  const manual = saleLineRows([line("a", "2", "1,00")], null, 0);
  assert.ok(manual.ok);
  assert.deepEqual(manual.rows, [row("a", 2, 100)]);
  const error = (r: ReturnType<typeof saleLineRows>) => (r.ok ? null : r.error);
  assert.match(error(saleLineRows([line("a", "0")], 100, 0))!, /Quantité/);
  assert.match(error(saleLineRows([line("a", "1", "abc")], 100, 0))!, /Prix/);
  assert.match(error(saleLineRows([line("a", "1")], null, 0))!, /montant/);
  assert.match(error(saleLineRows([line("a", "1", "2,00"), line("b", "1")], 100, 0))!, /dépassent/);
  assert.match(error(saleLineRows([line("a", "1")], 100, 200))!, /port/);
});

test("savedSaleLines recolle les lignes separees", () => {
  const rows = [row("a", 1, 83), row("a", 1, 83), row("a", 1, 84)];
  assert.deepEqual(savedSaleLines(rows), [
    { cardId: "a", variant: "base", quantity: 3, unitPriceCents: 83, extraPriceCents: 84 },
  ]);
});

test("parseSaleItems valide les lignes envoyees", () => {
  const ok = parseSaleItems([{ ...row("a", 1, 0), stockRemoved: true }]);
  assert.deepEqual(ok, { ok: true, items: [row("a", 1, 0)] });
  assert.deepEqual(parseSaleItems([]), { ok: true, items: [] });
  for (const bad of [null, "x", [null], [row("", 1, 1)], [row("a", 0, 1)], [row("a", 1.5, 1)], [row("a", 1, -1)]]) {
    assert.equal(parseSaleItems(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseSaleItems(Array.from({ length: 201 }, () => row("a", 1, 1))).ok, false);
});
