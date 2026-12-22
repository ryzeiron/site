import test from "node:test";
import assert from "node:assert/strict";
import { carryStockRemoved, mergeOrderItems } from "./card-lines";

const item = (cardId: string, quantity: number, unitPriceCents = 100, variant = "base") => ({
  cardId,
  variant,
  quantity,
  unitPriceCents,
});
const flags = (lines: { cardId: string; quantity: number; stockRemoved: boolean }[]) =>
  lines.map((l) => [l.cardId, l.quantity, l.stockRemoved]);

test("mergeOrderItems additionne les doublons carte + variante", () => {
  assert.deepEqual(mergeOrderItems([item("a", 1, 100), item("a", 3, 200), item("a", 1, 50, "reverse")]), [
    item("a", 4, 175),
    item("a", 1, 50, "reverse"),
  ]);
});

test("carryStockRemoved garde le marquage d'une ligne inchangee", () => {
  const previous = [{ ...item("a", 2), stockRemoved: true }];
  assert.deepEqual(flags(carryStockRemoved(previous, [item("a", 2), item("b", 1)])), [
    ["a", 2, true],
    ["b", 1, false],
  ]);
});

test("carryStockRemoved separe la quantite ajoutee", () => {
  const previous = [{ ...item("a", 1), stockRemoved: true }];
  assert.deepEqual(flags(carryStockRemoved(previous, [item("a", 3)])), [
    ["a", 1, true],
    ["a", 2, false],
  ]);
});

test("carryStockRemoved : quantite reduite reste marquee", () => {
  const previous = [
    { ...item("a", 3), stockRemoved: true },
    { ...item("b", 1), stockRemoved: false },
  ];
  assert.deepEqual(flags(carryStockRemoved(previous, [item("a", 1), item("b", 1)])), [
    ["a", 1, true],
    ["b", 1, false],
  ]);
});
