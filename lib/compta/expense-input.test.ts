import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidIsoDate, parseExpenseFields, parseExpenseForm, parsePurchaseLines } from "./expense-input";

const base: Record<string, string> = {
  date: "2026-12-21", supplier: "Cardmarket", category: "cartes",
  amount: "12,50", paymentMethod: "Carte", note: "",
};
const run = (o: Record<string, string> = {}) => {
  const v = { ...base, ...o };
  return parseExpenseFields((n) => v[n] ?? "");
};

test("depense valide", () => {
  const r = run();
  assert.ok(r.ok && r.fields.amountCents === 1250 && r.fields.note === null);
});
test("montant abc refuse avec Montant invalide", () => {
  const r = run({ amount: "abc" });
  assert.ok(!r.ok && r.error.startsWith("Montant invalide"));
});
test("montant 0 et -3 refuses", () => {
  assert.ok(!run({ amount: "0" }).ok);
  assert.ok(!run({ amount: "-3" }).ok);
});
test("fournisseur vide ou trop long refuse", () => {
  assert.ok(!run({ supplier: "  " }).ok);
  assert.ok(!run({ supplier: "x".repeat(121) }).ok);
});
test("dates", () => {
  assert.ok(isValidIsoDate("2024-02-29"));
  assert.ok(!isValidIsoDate("2026-02-30"));
  assert.ok(!isValidIsoDate("21/12/2026"));
});
test("categorie et paiement inconnus refuses", () => {
  assert.ok(!run({ category: "zzz" }).ok);
  assert.ok(!run({ paymentMethod: "Cheque" }).ok);
});

const line = { cardId: "sv1-1", variant: "base", quantity: 2, unitCostCents: 150 };
const parse = (value: unknown) => parsePurchaseLines(JSON.stringify(value));

test("lignes valides, champs en trop ignores", () => {
  const r = parse([{ ...line, id: "x" }, { ...line, unitCostCents: 0, quantity: 999 }]);
  assert.ok(r.ok);
  assert.deepEqual(r.lines, [line, { ...line, unitCostCents: 0, quantity: 999 }]);
});
test("quantite 0, 1000 ou non entiere refusee", () => {
  for (const quantity of [0, 1000, 1.5, "2"]) assert.ok(!parse([{ ...line, quantity }]).ok);
});
test("cout negatif, non entier ou enorme refuse", () => {
  for (const unitCostCents of [-1, 0.5, null, 1e12]) {
    assert.ok(!parse([{ ...line, unitCostCents }]).ok);
  }
});
test("carte ou version vide refusee", () => {
  assert.ok(!parse([{ ...line, cardId: "  " }]).ok);
  assert.ok(!parse([{ ...line, variant: "" }]).ok);
});
test("JSON illisible, pas un tableau ou vide refuse", () => {
  assert.ok(!parsePurchaseLines("{oops").ok);
  assert.ok(!parse({}).ok);
  assert.ok(!parse([null]).ok);
  assert.ok(!parse([]).ok);
});
test("plus de 50 lignes refuse", () => {
  assert.ok(parse(Array.from({ length: 50 }, () => line)).ok);
  assert.ok(!parse(Array.from({ length: 51 }, () => line)).ok);
});
test("le reste d'arrondi d'un lot ne compte pas comme une ligne", () => {
  const rows = Array.from({ length: 50 }, (_, i) => {
    const card = { ...line, cardId: `c${i}`, quantity: 2, unitCostCents: 33 };
    return [card, { ...card, quantity: 1, unitCostCents: 34 }];
  }).flat();
  assert.ok(parse(rows).ok);
  assert.ok(!parse([...rows, line]).ok);
});

test("mode cartes : categorie forcee et montant = somme des lignes", () => {
  const v: Record<string, string> = {
    ...base, category: "autre", amount: "999", lines: JSON.stringify([line]),
  };
  const r = parseExpenseForm((n) => v[n] ?? "");
  assert.ok(r.ok && r.fields.category === "cartes" && r.fields.amountCents === 300);
  assert.equal(r.lines?.length, 1);
  const simple = parseExpenseForm((n) => base[n] ?? "");
  assert.ok(simple.ok && simple.lines === null && simple.fields.amountCents === 1250);
});
