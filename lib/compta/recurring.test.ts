import assert from "node:assert/strict";
import { test } from "node:test";
import { planRecurringExpenses } from "./recurring";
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
  createdAt: new Date(),
  ...p,
});

test("missing months generated once, not before start, day clamped", () => {
  const plan = planRecurringExpenses([rec({ id: "r1", startMonth: "2026-10", dayOfMonth: 31 })], "2026-12");
  assert.deepEqual(plan.map((p) => [p.period, p.date]), [
    ["2026-10", "2026-10-31"],
    ["2026-11", "2026-11-30"],
    ["2026-12", "2026-12-31"],
  ]);
  assert.equal(planRecurringExpenses([rec({ active: false })], "2026-12").length, 0);
});

test("february clamp, leap year, start after upTo", () => {
  const plan = planRecurringExpenses([rec({ startMonth: "2028-02", dayOfMonth: 30 })], "2028-02");
  assert.equal(plan[0].date, "2028-02-29");
  assert.equal(planRecurringExpenses([rec({ startMonth: "2027-01" })], "2026-12").length, 0);
});

test("plan carries supplier, category, amount, recurringId", () => {
  const [p] = planRecurringExpenses([rec({ startMonth: "2026-12" })], "2026-12");
  assert.deepEqual(p, { recurringId: "r1", period: "2026-12", date: "2026-12-05", supplier: "Outil", category: "abonnements", amountCents: 999 });
});
