import assert from "node:assert/strict";
import { test } from "node:test";
import { mapSalesRows } from "./sales-import";

test("maps French columns and decimal comma", () => {
  const r = mapSalesRows([["Date de commande", "Titre", "Prix de vente", "Frais", "Numéro de commande"],
    ["05/12/2026", "Pikachu 025", "12,50 €", "1,20", "A1"]], "whatnot");
  assert.deepEqual(r.sales[0], { date: "2026-12-05", label: "Pikachu 025", grossCents: 1250, feesCents: 120, importKey: "whatnot:order:A1:Pikachu 025" });
});
test("same file twice gives the same keys", () => {
  const rows = [["Title", "Total"], ["Card", "3"], ["Card", "3"]];
  const a = mapSalesRows(rows, "voggt").sales.map((s) => s.importKey);
  assert.deepEqual(a, mapSalesRows(rows, "voggt").sales.map((s) => s.importKey));
  assert.equal(new Set(a).size, 2);
});
test("unreadable amounts and cancelled lines are ignored", () => {
  const r = mapSalesRows([["Title", "Total", "Status"], ["A", "abc", "paid"], ["B", "5", "Cancelled"], ["C", "5", "Not cancelled"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => s.label), ["C"]);
  assert.equal(r.ignored.length, 2);
});
test("dates: ISO, timestamps in Paris time, unreadable ignored", () => {
  const r = mapSalesRows([["Date", "Total"], ["2026-12-05", "1"], ["2026-01-31T23:30:00Z", "1"], ["pas une date", "1"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => s.date), ["2026-12-05", "2026-02-01"]);
  assert.equal(r.ignored[0].reason, "Date illisible");
  assert.equal(r.ignored[0].line, 4);
});
test("thousands separators and missing date column", () => {
  const r = mapSalesRows([["Item", "Amount"], ["X", "1.234,56 €"]], "voggt", { defaultDate: "2026-12-21" });
  assert.equal(r.sales[0].grossCents, 123456);
  assert.equal(r.sales[0].date, "2026-12-21");
});
import { parseSaleFields } from "./sales-import";
test("manual sale: fees optional, bad inputs rejected", () => {
  const ok = parseSaleFields((n) => ({ date: "2026-12-05", channel: "voggt", label: " Lot ", gross: "12,5", fees: "" })[n] ?? "");
  assert.deepEqual(ok, { ok: true, fields: { date: "2026-12-05", channel: "voggt", label: "Lot", grossCents: 1250, feesCents: 0 } });
  const bad = parseSaleFields((n) => ({ date: "2026-12-05", channel: "site", label: "x", gross: "1", fees: "" })[n] ?? "");
  assert.equal(bad.ok, false);
});

test("dateless lines: default date is part of the key", () => {
  const rows = [["Title", "Total"], ["Card", "3"]];
  const a = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" }).sales[0].importKey;
  const b = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-08" }).sales[0].importKey;
  const a2 = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" }).sales[0].importKey;
  assert.notEqual(a, b);
  assert.equal(a, a2);
});
test("file with date column ignores default date in key", () => {
  const rows = [["Date", "Total"], ["2026-12-05", "3"]];
  const a = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" });
  const b = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-08" });
  assert.equal(a.sales[0].importKey, b.sales[0].importKey);
  assert.equal(a.hasDateColumn, true);
});
test("hasDateColumn false without date column", () => {
  assert.equal(mapSalesRows([["Title", "Total"], ["Card", "3"]], "whatnot", { defaultDate: "2026-12-01" }).hasDateColumn, false);
});
test("ambiguous lone separator + 3 digits is ignored", () => {
  const r = mapSalesRows([["Title", "Total"], ["A", "1,234"], ["B", "1.234"], ["C", "€1,234"], ["D", "12,50"], ["E", "1 234,56"], ["F", "1,234.56"], ["G", "1.234,56"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => [s.label, s.grossCents]), [["D", 1250], ["E", 123456], ["F", 123456], ["G", 123456]]);
  assert.deepEqual(r.ignored.map((i) => i.reason), ["Montant ambigu", "Montant ambigu", "Montant ambigu"]);
});
