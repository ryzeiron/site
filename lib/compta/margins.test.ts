import { test } from "node:test";
import assert from "node:assert/strict";
import { averageCosts, computeMargins, soldSinceFirstPurchase, splitLot, stockValueAtCost, isMarginUnknown } from "./margins";
import type { PurchaseLine } from "./types";

const line = (cardId: string, variant: string, quantity: number, unitCostCents: number): PurchaseLine => ({
  id: "l",
  expenseId: "e",
  cardId,
  variant,
  quantity,
  unitCostCents,
});

const total = (rows: { quantity: number; unitCostCents: number }[]) =>
  rows.reduce((sum, r) => sum + r.quantity * r.unitCostCents, 0);
const quantityOf = (rows: { key: string; quantity: number }[], key: string) =>
  rows.filter((r) => r.key === key).reduce((sum, r) => sum + r.quantity, 0);

const sold = (cardId: string, quantity: number, unitPriceCents: number) => ({
  cardId,
  variant: "base",
  quantity,
  unitPriceCents,
  date: "2026-12-22",
});

test("lot split sums to total, prorata, remainder on top line", () => {
  const rows = splitLot(2500, [
    { key: "a", quantity: 1, sitePriceCents: 1000 },
    { key: "b", quantity: 2, sitePriceCents: 500 },
    { key: "c", quantity: 1, sitePriceCents: 333 },
  ]);
  assert.equal(total(rows), 2500);
  assert.equal(quantityOf(rows, "a"), 1);
  assert.equal(quantityOf(rows, "b"), 2);
  assert.equal(quantityOf(rows, "c"), 1);
  // parts entieres 1071 / 1071 / 356, reste de 2 sur la ligne la plus chere
  assert.deepEqual(rows, [
    { key: "a", quantity: 1, unitCostCents: 1073 },
    { key: "b", quantity: 1, unitCostCents: 535 },
    { key: "b", quantity: 1, unitCostCents: 536 },
    { key: "c", quantity: 1, unitCostCents: 356 },
  ]);
});

test("lot split equal shares when no prices", () => {
  const rows = splitLot(1000, [
    { key: "a", quantity: 1, sitePriceCents: null },
    { key: "b", quantity: 3, sitePriceCents: null },
  ]);
  assert.equal(total(rows), 1000);
  assert.deepEqual(rows, [
    { key: "a", quantity: 1, unitCostCents: 250 },
    { key: "b", quantity: 3, unitCostCents: 250 },
  ]);
});

test("lot split: total not divisible by the quantity of a single line", () => {
  const rows = splitLot(1000, [{ key: "a", quantity: 3, sitePriceCents: 500 }]);
  assert.equal(total(rows), 1000);
  assert.deepEqual(rows, [
    { key: "a", quantity: 2, unitCostCents: 333 },
    { key: "a", quantity: 1, unitCostCents: 334 },
  ]);
});

test("lot split: single line of one card", () => {
  assert.deepEqual(splitLot(1234, [{ key: "a", quantity: 1, sitePriceCents: 0 }]), [
    { key: "a", quantity: 1, unitCostCents: 1234 },
  ]);
});

test("lot split: no lines", () => {
  assert.deepEqual(splitLot(1000, []), []);
});

test("average cost weighted", () => {
  const c = averageCosts([line("x", "base", 1, 200), line("x", "base", 1, 400)]);
  assert.deepEqual(c.get("x:base"), { quantity: 2, avgUnitCostCents: 300 });
});

test("average cost rounded, variants kept apart", () => {
  const c = averageCosts([line("x", "base", 2, 333), line("x", "base", 1, 334), line("x", "reverse", 1, 900)]);
  assert.equal(c.get("x:base")!.avgUnitCostCents, 333);
  assert.equal(c.get("x:reverse")!.avgUnitCostCents, 900);
});

test("unknown cost never counted as zero", () => {
  const r = computeMargins({ soldItems: [sold("x", 1, 500)], costs: new Map() });
  assert.equal(r.marginCents, 0);
  assert.equal(r.totalSalesCents, 0);
  assert.equal(r.unknownCostQuantity, 1);
  assert.equal(r.unknownCostSalesCents, 500);
  assert.equal(r.rows[0].costCents, null);
  assert.equal(r.rows[0].marginCents, null);
});

test("margins aggregated per card, unknown kept out of totals", () => {
  const r = computeMargins({
    soldItems: [sold("x", 1, 500), sold("y", 2, 100), sold("x", 2, 400)],
    costs: averageCosts([line("x", "base", 5, 200)]),
  });
  assert.deepEqual(r.rows, [
    { key: "x:base", cardId: "x", variant: "base", soldQuantity: 3, salesCents: 1300, costCents: 600, marginCents: 700 },
    { key: "y:base", cardId: "y", variant: "base", soldQuantity: 2, salesCents: 200, costCents: null, marginCents: null },
  ]);
  assert.equal(r.totalSalesCents, 1300);
  assert.equal(r.totalCostCents, 600);
  assert.equal(r.marginCents, 700);
  assert.equal(r.unknownCostQuantity, 2);
  assert.equal(r.unknownCostSalesCents, 200);
});

test("stock value at cost never goes below zero", () => {
  const purchased = averageCosts([line("x", "base", 3, 200), line("y", "base", 1, 500)]);
  const soldQty = new Map([["x:base", 1], ["y:base", 4], ["z:base", 2]]);
  assert.equal(stockValueAtCost(purchased, soldQty), 400);
});

test("lot split: unpriced card weighs the average priced unit", () => {
  const rows = splitLot(1000, [
    { key: "a", quantity: 1, sitePriceCents: 500 },
    { key: "b", quantity: 1, sitePriceCents: null },
  ]);
  assert.deepEqual(rows, [
    { key: "a", quantity: 1, unitCostCents: 500 },
    { key: "b", quantity: 1, unitCostCents: 500 },
  ]);
  assert.equal(total(rows), 1000);
});

test("lot split: mixed prices with quantities", () => {
  const rows = splitLot(900, [
    { key: "a", quantity: 2, sitePriceCents: 300 },
    { key: "b", quantity: 1, sitePriceCents: 0 },
  ]);
  assert.deepEqual(rows, [
    { key: "a", quantity: 2, unitCostCents: 300 },
    { key: "b", quantity: 1, unitCostCents: 300 },
  ]);
});

test("invalid quantity throws instead of producing NaN", () => {
  for (const quantity of [0, -1, 1.5, NaN]) {
    assert.throws(() => splitLot(1000, [{ key: "a", quantity, sitePriceCents: 500 }]), /Quantité invalide/);
    assert.throws(() => averageCosts([line("x", "base", quantity, 200)]), /Quantité invalide/);
  }
});

test("stock : seules les ventes depuis le premier achat sont deduites", () => {
  const sold = (date: string, quantity: number, cardId = "c1") => ({ cardId, variant: "base", date, quantity });
  const first = new Map([["c1:base", "2026-12-22"]]);
  const result = soldSinceFirstPurchase(
    [sold("2026-11-10", 5), sold("2026-12-22", 1), sold("2027-01-05", 2), sold("2027-01-05", 4, "jamais-achetee")],
    first,
  );
  assert.deepEqual([...result], [["c1:base", 3]]);
});

test("stock : vente avant achat ignoree, jamais negatif", () => {
  const costs = new Map([["c1:base", { quantity: 5, avgUnitCostCents: 100 }]]);
  const first = new Map([["c1:base", "2026-12-22"]]);
  const value = (date: string, quantity: number) =>
    stockValueAtCost(costs, soldSinceFirstPurchase([{ cardId: "c1", variant: "base", date, quantity }], first));
  assert.equal(value("2026-11-30", 5), 500);
  assert.equal(value("2026-12-23", 2), 300);
  assert.equal(value("2026-12-23", 9), 0);
});

test("marge inconnue : aucun cout connu et des ventes inconnues", () => {
  const none = { rows: [], unknownCostQuantity: 0, salesWithoutCards: 0, pendingOrders: 0, pricelessOrders: 0 };
  const row = (costCents: number | null) => ({ costCents }) as never;
  assert.equal(isMarginUnknown(none), false); // rien vendu : 0 est juste
  assert.equal(isMarginUnknown({ ...none, rows: [row(null)], unknownCostQuantity: 1 }), true);
  assert.equal(isMarginUnknown({ ...none, salesWithoutCards: 1 }), true);
  assert.equal(isMarginUnknown({ ...none, pricelessOrders: 1 }), true);
  assert.equal(isMarginUnknown({ ...none, rows: [row(null), row(100)], unknownCostQuantity: 1 }), false);
});
