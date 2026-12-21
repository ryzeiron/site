import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRecurringFields } from "./recurring-input";

const base: Record<string, string> = {
  label: "Shopify", supplier: "Shopify", category: "abonnements",
  amount: "29,99", dayOfMonth: "5", active: "true", startMonth: "2026-12",
};
const run = (o: Record<string, string> = {}) => {
  const v = { ...base, ...o };
  return parseRecurringFields((n) => v[n] ?? "");
};

test("abonnement valide", () => {
  const r = run();
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.fields.amountCents, 2999);
    assert.equal(r.fields.dayOfMonth, 5);
    assert.equal(r.fields.active, true);
  }
});
test("libelle et fournisseur obligatoires, longueur max", () => {
  assert.ok(!run({ label: " " }).ok);
  assert.ok(!run({ supplier: "" }).ok);
  assert.ok(!run({ label: "x".repeat(121) }).ok);
  assert.ok(!run({ supplier: "x".repeat(121) }).ok);
});
test("montant invalide refuse", () => {
  assert.ok(!run({ amount: "abc" }).ok);
  assert.ok(!run({ amount: "0" }).ok);
});
test("jour du mois 1 a 31 entier", () => {
  assert.ok(run({ dayOfMonth: "1" }).ok);
  assert.ok(run({ dayOfMonth: "31" }).ok);
  assert.ok(!run({ dayOfMonth: "0" }).ok);
  assert.ok(!run({ dayOfMonth: "32" }).ok);
  assert.ok(!run({ dayOfMonth: "2.5" }).ok);
  assert.ok(!run({ dayOfMonth: "" }).ok);
});
test("mois de debut et categorie", () => {
  assert.ok(!run({ startMonth: "2026-13" }).ok);
  assert.ok(!run({ startMonth: "" }).ok);
  assert.ok(!run({ category: "zzz" }).ok);
});
test("actif : faux seulement si explicitement false", () => {
  const r = run({ active: "false" });
  assert.ok(r.ok && r.fields.active === false);
  const off = run({ active: "off" });
  assert.ok(off.ok && off.fields.active === false);
});
