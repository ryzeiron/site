import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidIsoDate, parseExpenseFields } from "./expense-input";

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
