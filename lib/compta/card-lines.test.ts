import test from "node:test";
import assert from "node:assert/strict";
import { carryStockRemoved, mergeOrderItems, stockToRemove } from "./card-lines";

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

const saved = (id: string, cardId: string, quantity: number, stockRemoved: boolean) => ({
  ...item(cardId, quantity),
  id,
  stockRemoved,
});

test("stockToRemove ignore le deja retire et regroupe par carte + variante", () => {
  assert.deepEqual(
    stockToRemove([saved("1", "a", 2, true), saved("2", "a", 1, false), saved("3", "a", 2, false), saved("4", "b", 1, true)]),
    [{ cardId: "a", variant: "base", quantity: 3, itemIds: ["2", "3"] }],
  );
});

test("apres modification, seule la quantite ajoutee est a retirer", () => {
  const previous = [{ ...item("a", 2), stockRemoved: true }, { ...item("b", 3), stockRemoved: true }];
  const next = carryStockRemoved(previous, [item("a", 5), item("b", 1), item("c", 2)]);
  const rows = next.map((l, i) => ({ ...l, id: String(i) }));
  assert.deepEqual(
    stockToRemove(rows).map((g) => [g.cardId, g.quantity]),
    [["a", 3], ["c", 2]],
  );
});
