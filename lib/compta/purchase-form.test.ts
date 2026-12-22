import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fromRows,
  lotError,
  newFormLine,
  parseCostInput,
  splitFormLines,
  toRows,
  type FormLine,
} from "./purchase-form";

const line = (uid: string, quantity: string, sitePriceCents: number | null = null): FormLine => ({
  uid, cardId: uid, variant: "base", quantity, cost: "", extraCost: null, sitePriceCents,
});
const sum = (lines: FormLine[]) =>
  toRows(lines)!.reduce((s, r) => s + r.quantity * r.unitCostCents, 0);

test("cout saisi : 0 accepte, texte et negatif refuses", () => {
  assert.equal(parseCostInput("0"), 0);
  assert.equal(parseCostInput(" 12,5 "), 1250);
  for (const v of ["", "-1", "abc", "1,234"]) assert.equal(parseCostInput(v), null);
});
test("lot indivisible : total exact avec une carte a part", () => {
  const lines = splitFormLines(100, [line("a", "3")])!;
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].cost, lines[0].extraCost], ["0,33", "0,34"]);
  assert.equal(sum(lines), 100);
});
test("quantite invalide : pas de repartition ni de lignes", () => {
  assert.equal(splitFormLines(100, [line("a", "")]), null);
  assert.equal(toRows([{ ...line("a", "0"), cost: "1" }]), null);
});
test("total de lot trop petit", () => {
  const message = "Le total du lot est trop petit pour le nombre de cartes.";
  assert.equal(lotError(2, [line("a", "3")]), message);
  assert.equal(lotError(0, []), message);
  assert.equal(lotError(3, [line("a", "3")]), null);
});
test("relecture : le reste d'arrondi revient sur une seule ligne", () => {
  const card = { cardId: "a", variant: "base" };
  const rows = [
    { ...card, quantity: 1, unitCostCents: 34 },
    { ...card, quantity: 2, unitCostCents: 33 },
  ];
  assert.deepEqual(fromRows(rows), [{ ...card, quantity: 3, unitCostCents: 33, extraCostCents: 34 }]);
  const distinct = [
    { ...card, quantity: 1, unitCostCents: 500 },
    { ...card, quantity: 2, unitCostCents: 33 },
  ];
  assert.equal(fromRows(distinct).length, 2);
});
test("nouvelles lignes : identifiants uniques sans compteur dans le composant", () => {
  // Deux ajouts avant/apres un remontage de l'editeur : meme appel, aucun etat local
  const card = { cardId: "a", variant: "base", sitePriceCents: null };
  const first = newFormLine(card);
  const second = newFormLine(card);
  assert.notEqual(first.uid, second.uid);
  assert.deepEqual([second.quantity, second.cost, second.extraCost], ["1", "", null]);
});
