import test from "node:test";
import assert from "node:assert/strict";
import { monthKey, quarterKey, shiftMonth, monthsBetween, monthRange, isValidMonth } from "./periods";

test("monthKey uses Paris time", () => {
  assert.equal(monthKey("2026-01-31T23:30:00Z"), "2026-02");
  assert.equal(monthKey("2026-07-31T21:59:00Z"), "2026-07");
  assert.equal(monthKey(new Date("2026-07-31T22:00:00Z")), "2026-08");
});
test("quarterKey, shiftMonth, monthsBetween", () => {
  assert.equal(quarterKey("2026-05"), "2026-T2");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2025-12", 1), "2026-01");
  assert.deepEqual(monthsBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(monthsBetween("2026-02", "2025-11"), []);
});
test("monthRange returns Paris boundaries as UTC", () => {
  const r = monthRange("2026-03");
  assert.equal(r.start.toISOString(), "2026-02-28T23:00:00.000Z");
  assert.equal(r.end.toISOString(), "2026-03-31T22:00:00.000Z");
  const d = monthRange("2026-12");
  assert.equal(d.start.toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(d.end.toISOString(), "2026-12-31T23:00:00.000Z");
});
test("isValidMonth", () => {
  assert.equal(isValidMonth("2026-05"), true);
  assert.equal(isValidMonth("2026-13"), false);
  assert.equal(isValidMonth("2026-5"), false);
  assert.equal(isValidMonth("abc"), false);
});
