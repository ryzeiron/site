import test from "node:test";
import assert from "node:assert/strict";
import { mergeOrderItems, removableStock } from "./card-lines";

const item = (cardId: string, quantity: number, unitPriceCents = 100, variant = "base") => ({
  cardId,
  variant,
  quantity,
  unitPriceCents,
});
test("mergeOrderItems additionne les doublons carte + variante", () => {
  assert.deepEqual(mergeOrderItems([item("a", 1, 100), item("a", 3, 200), item("a", 1, 50, "reverse")]), [
    item("a", 4, 175),
    item("a", 1, 50, "reverse"),
  ]);
});

test("removableStock : la quantite deja retiree ne revient jamais", () => {
  const removable = (removed: number, ...quantities: number[]) =>
    removableStock(
      quantities.map((q) => item("a", q)),
      removed ? [{ cardId: "a", variant: "base", quantity: removed }] : [],
    ).map((g) => [g.removed, g.quantity]);
  assert.deepEqual(removable(3, 1), []);
  assert.deepEqual(removable(3, 3), []); // baisse a 1 puis remonte a 3
  assert.deepEqual(removable(3, 5), [[3, 2]]);
  assert.deepEqual(removable(0, 2), [[0, 2]]);
  assert.deepEqual(removable(0), []);
});

test("removableStock additionne les lignes d'une meme carte et separe les versions", () => {
  assert.deepEqual(
    removableStock(
      [item("a", 2), item("a", 1, 101), item("a", 1, 100, "reverse")],
      [{ cardId: "a", variant: "base", quantity: 1 }],
    ),
    [
      { cardId: "a", variant: "base", removed: 1, quantity: 2 },
      { cardId: "a", variant: "reverse", removed: 0, quantity: 1 },
    ],
  );
});
