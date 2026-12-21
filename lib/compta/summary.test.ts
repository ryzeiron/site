import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMonthSummary } from "./summary";
import type { ExpenseRow, SaleRow, SiteOrderRow } from "./types";

let n = 0;
const order = (p: Partial<SiteOrderRow> = {}): SiteOrderRow => ({
  orderId: `o${++n}`,
  stripeSessionId: `cs_${n}`,
  createdAt: new Date("2026-12-10T10:00:00Z"),
  totalCents: 1000,
  shippingCents: 0,
  status: "paid",
  customerName: null,
  customerEmail: null,
  ...p,
});
const sale = (p: Partial<SaleRow> = {}): SaleRow => ({
  id: `s${++n}`,
  date: "2026-12-05",
  channel: "whatnot",
  label: "live",
  grossCents: 1000,
  feesCents: 0,
  importKey: null,
  createdAt: new Date(),
  ...p,
});
const expense = (p: Partial<ExpenseRow> = {}): ExpenseRow => ({
  id: `e${++n}`,
  date: "2026-12-03",
  supplier: "x",
  category: "autre",
  amountCents: 100,
  paymentMethod: null,
  note: null,
  receiptUrl: null,
  recurringId: null,
  period: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...p,
});

test("refunded site orders are not revenue", () => {
  const s = computeMonthSummary({
    month: "2026-12",
    siteOrders: [order({ totalCents: 2000 }), order({ totalCents: 500, status: "refunded" })],
    stripeFees: new Map(),
    sales: [],
    expenses: [],
  });
  assert.equal(s.revenueByChannel.site, 2000);
  assert.equal(s.refundedCount, 1);
  assert.equal(s.siteOrderCount, 1);
});

test("profit = revenue - fees - expenses", () => {
  const s = computeMonthSummary({
    month: "2026-12",
    siteOrders: [order({ stripeSessionId: "cs_1", totalCents: 3000 })],
    stripeFees: new Map([["cs_1", 120]]),
    sales: [sale({ channel: "whatnot", grossCents: 1000, feesCents: 80 })],
    expenses: [expense({ category: "cartes", amountCents: 1500 })],
  });
  assert.deepEqual([s.revenueCents, s.feesCents, s.expensesCents, s.profitCents], [4000, 200, 1500, 2300]);
  assert.equal(s.missingStripeFees, 0);
});

test("empty month has every key at 0 and counts missing fees", () => {
  const e = computeMonthSummary({ month: "2026-12", siteOrders: [], stripeFees: new Map(), sales: [], expenses: [] });
  assert.deepEqual(e.revenueByChannel, { site: 0, whatnot: 0, voggt: 0, autre: 0 });
  assert.equal(Object.keys(e.expensesByCategory).length, 7);
  assert.equal(e.profitCents, 0);
  const m = computeMonthSummary({
    month: "2026-12",
    siteOrders: [order({ stripeSessionId: "a" }), order({ stripeSessionId: "b", status: "refunded" })],
    stripeFees: new Map(),
    sales: [],
    expenses: [],
  });
  assert.equal(m.missingStripeFees, 1);
});

test("order without recorded amount is counted apart, no invented revenue", () => {
  const s = computeMonthSummary({
    month: "2026-12",
    siteOrders: [order({ totalCents: 2000 }), order({ totalCents: null }), order({ totalCents: null, status: "refunded" })],
    stripeFees: new Map(),
    sales: [],
    expenses: [],
  });
  assert.equal(s.revenueByChannel.site, 2000);
  assert.equal(s.siteOrderCount, 1);
  assert.equal(s.missingAmountCount, 1);
  assert.equal(s.refundedCount, 1);
});
