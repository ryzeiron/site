import test from "node:test";
import assert from "node:assert/strict";
import { parseAmountInput, formatCents, csvAmount, eurosToCents } from "./money";

test("parseAmountInput accepts comma and dot", () => {
  assert.deepEqual(parseAmountInput("12,50"), { ok: true, cents: 1250 });
  assert.deepEqual(parseAmountInput(" 12.5 "), { ok: true, cents: 1250 });
});
test("parseAmountInput rejects garbage, zero and negatives", () => {
  for (const v of ["abc", "-3", "0", "", "1.2.3"]) assert.equal(parseAmountInput(v).ok, false);
});
test("parseAmountInput rejects amounts above 1 000 000 euros", () => {
  assert.equal(parseAmountInput("1000000").ok, true);
  assert.equal(parseAmountInput("1000000,01").ok, false);
});
test("parseAmountInput errors are in French", () => {
  const r = parseAmountInput("abc");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /montant/i);
});
test("eurosToCents rounds and handles null", () => {
  assert.equal(eurosToCents(12.345), 1235);
  assert.equal(eurosToCents(null), 0);
  assert.equal(eurosToCents(undefined), 0);
});
test("formatCents / csvAmount", () => {
  assert.equal(formatCents(1250).replace(/\s/g, " "), "12,50 €");
  assert.equal(csvAmount(100005), "1000,05");
  assert.equal(csvAmount(-250), "-2,50");
});
