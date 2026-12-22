import { test } from "node:test";
import assert from "node:assert/strict";
import { platformFeeCents } from "./platform-fees";
import type { PlatformFeeRule } from "./types";

// ordre volontairement inverse : la regle retenue ne depend pas du tri
const VOGGT_RULES: PlatformFeeRule[] = [
  { id: "2", channel: "voggt", startDate: "2027-01-01", percentBp: 840, fixedCents: 0 },
  { id: "1", channel: "voggt", startDate: "2026-12-21", percentBp: 240, fixedCents: 30 },
];

test("Voggt fees by date", () => {
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-21", 21100), 536);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-31", 700), 47);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2027-01-01", 10000), 840);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-20", 10000), 0);
});

test("fixed fee once per order, percent rounded half up", () => {
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-22", 1000, 3), 114);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-22", 1000, 0), 24);
  // 8,4 % de 125 = 10,5
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2027-01-02", 125), 11);
});

test("no rule for the channel", () => {
  assert.equal(platformFeeCents(VOGGT_RULES, "whatnot", "2027-01-01", 10000), 0);
  assert.equal(platformFeeCents(VOGGT_RULES, "site", "2027-01-01", 10000), 0);
});
