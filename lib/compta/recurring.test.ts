import assert from "node:assert/strict";
import { test } from "node:test";
import { nextGeneratedThrough, planRecurringExpenses } from "./recurring";
import type { RecurringRow } from "./types";

const rec = (p: Partial<RecurringRow> = {}): RecurringRow => ({
  id: "r1",
  label: "Abo",
  supplier: "Outil",
  category: "abonnements",
  amountCents: 999,
  dayOfMonth: 5,
  active: true,
  startMonth: "2026-10",
  generatedThrough: "2026-09",
  createdAt: new Date(),
  ...p,
});

test("missing months generated once, not before start, day clamped", () => {
  const plan = planRecurringExpenses([rec({ id: "r1", startMonth: "2026-10", generatedThrough: "2026-09", dayOfMonth: 31 })], "2026-12", "2026-12").inserts;
  assert.deepEqual(plan.map((p) => [p.period, p.date]), [
    ["2026-10", "2026-10-31"],
    ["2026-11", "2026-11-30"],
    ["2026-12", "2026-12-31"],
  ]);
  assert.equal(planRecurringExpenses([rec({ active: false })], "2026-12", "2026-12").inserts.length, 0);
});

test("february clamp, leap year, start after upTo", () => {
  const plan = planRecurringExpenses([rec({ startMonth: "2028-02", generatedThrough: "2028-01", dayOfMonth: 30 })], "2028-02", "2028-02").inserts;
  assert.equal(plan[0].date, "2028-02-29");
  assert.equal(planRecurringExpenses([rec({ startMonth: "2027-01", generatedThrough: "2026-12" })], "2026-12", "2026-12").inserts.length, 0);
});

test("plan carries supplier, category, amount, recurringId", () => {
  const [p] = planRecurringExpenses([rec({ startMonth: "2026-12", generatedThrough: "2026-11" })], "2026-12", "2026-12").inserts;
  assert.deepEqual(p, { recurringId: "r1", period: "2026-12", date: "2026-12-05", supplier: "Outil", category: "abonnements", amountCents: 999 });
});

test("future viewed month is clamped to current month", () => {
  const { inserts, advances } = planRecurringExpenses([rec()], "2027-06", "2026-11");
  assert.deepEqual(inserts.map((p) => p.period), ["2026-10", "2026-11"]);
  assert.deepEqual(advances, [{ id: "r1", generatedThrough: "2026-11" }]);
});

test("generatedThrough is respected: no regeneration, no advance when nothing to do", () => {
  const r = rec({ generatedThrough: "2026-11" });
  const a = planRecurringExpenses([r], "2026-12", "2026-12");
  assert.deepEqual(a.inserts.map((p) => p.period), ["2026-12"]);
  const b = planRecurringExpenses([rec({ generatedThrough: "2026-12" })], "2026-12", "2026-12");
  assert.equal(b.inserts.length, 0);
  assert.equal(b.advances.length, 0);
});

test("null generatedThrough starts at startMonth; never before startMonth", () => {
  const { inserts } = planRecurringExpenses([rec({ generatedThrough: null })], "2026-11", "2026-12");
  assert.deepEqual(inserts.map((p) => p.period), ["2026-10", "2026-11"]);
  const early = planRecurringExpenses([rec({ generatedThrough: "2025-01" })], "2026-11", "2026-12");
  assert.equal(early.inserts[0].period, "2026-10");
});

test("viewing a past month only generates up to that month", () => {
  const { inserts, advances } = planRecurringExpenses([rec()], "2026-10", "2026-12");
  assert.deepEqual(inserts.map((p) => p.period), ["2026-10"]);
  assert.equal(advances[0].generatedThrough, "2026-10");
});

test("reactivation does not back-fill the pause", () => {
  const paused = rec({ active: false, generatedThrough: "2026-10" });
  const next = nextGeneratedThrough(paused, { active: true, startMonth: paused.startMonth }, "2026-12");
  assert.equal(next, "2026-11");
  const { inserts } = planRecurringExpenses([{ ...paused, active: true, generatedThrough: next }], "2026-12", "2026-12");
  assert.deepEqual(inserts.map((p) => p.period), ["2026-12"]);
  // deja genere au-dela : on ne recule pas
  assert.equal(nextGeneratedThrough(rec({ active: false, generatedThrough: "2026-12" }), { active: true, startMonth: "2026-10" }, "2026-12"), "2026-12");
});

test("startMonth change resets generatedThrough; unchanged leaves it", () => {
  assert.equal(nextGeneratedThrough(rec(), { active: true, startMonth: "2026-08" }, "2026-12"), "2026-07");
  assert.equal(nextGeneratedThrough(rec(), { active: true, startMonth: "2026-10" }, "2026-12"), undefined);
  assert.equal(nextGeneratedThrough(rec(), { startMonth: "2026-10" }, "2026-12"), undefined);
});
