import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPercentBp, parseFeeRule } from "./fee-rule-input";

const base = { channel: "voggt", startDate: "2026-12-21", percent: "2,4", fixed: "0,30" };

function parse(patch: Record<string, string> = {}) {
  const body: Record<string, string> = { ...base, ...patch };
  return parseFeeRule((n) => body[n] ?? "");
}

function fields(patch: Record<string, string> = {}) {
  const r = parse(patch);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.fields;
}

test("regle complete", () => {
  assert.deepEqual(fields(), {
    channel: "voggt",
    startDate: "2026-12-21",
    percentBp: 240,
    fixedCents: 30,
  });
});

test("pourcentage : virgule, point, bornes", () => {
  assert.equal(fields({ percent: "8.4" }).percentBp, 840);
  assert.equal(fields({ percent: "0" }).percentBp, 0);
  assert.equal(fields({ percent: "100" }).percentBp, 10000);
  assert.equal(fields({ percent: " 2,45 % " }).percentBp, 245);
  for (const percent of ["101", "100,01", "-1", "2,456", "", "abc", "1e2"]) {
    assert.equal(parse({ percent }).ok, false, percent);
  }
});

test("frais fixes : zero ou vide accepte, negatif refuse", () => {
  assert.equal(fields({ fixed: "0,30" }).fixedCents, 30);
  assert.equal(fields({ fixed: "0" }).fixedCents, 0);
  assert.equal(fields({ fixed: "" }).fixedCents, 0);
  assert.equal(fields({ fixed: "0.3 €" }).fixedCents, 30);
  for (const fixed of ["-0,30", "0,301", "abc", "1001"]) {
    assert.equal(parse({ fixed }).ok, false, fixed);
  }
});

test("date reelle du calendrier", () => {
  assert.equal(fields({ startDate: "2028-02-29" }).startDate, "2028-02-29");
  for (const startDate of ["2027-02-29", "2027-13-01", "2027-04-31", "01/01/2027", ""]) {
    assert.equal(parse({ startDate }).ok, false, startDate);
  }
});

test("canal whatnot, voggt ou autre", () => {
  for (const channel of ["whatnot", "voggt", "autre"]) {
    assert.equal(fields({ channel }).channel, channel);
  }
  for (const channel of ["site", "ebay", ""]) {
    assert.equal(parse({ channel }).ok, false, channel);
  }
});

test("corps vide refuse", () => {
  assert.equal(parseFeeRule(() => "").ok, false);
});

test("affichage du pourcentage", () => {
  assert.equal(formatPercentBp(240), "2,4 %");
  assert.equal(formatPercentBp(840), "8,4 %");
  assert.equal(formatPercentBp(245), "2,45 %");
  assert.equal(formatPercentBp(205), "2,05 %");
  assert.equal(formatPercentBp(0), "0 %");
  assert.equal(formatPercentBp(10000), "100 %");
});
