// Bilan d'un mois (pur)
import { EXPENSE_CATEGORIES, SALES_CHANNELS } from "./categories";
import type { ExpenseCategory, SalesChannel } from "./categories";
import type { ExpenseRow, SaleRow, SiteOrderRow } from "./types";

export type MonthSummary = {
  month: string;
  revenueByChannel: Record<SalesChannel, number>;
  revenueCents: number;
  feesCents: number;
  expensesByCategory: Record<ExpenseCategory, number>;
  expensesCents: number;
  profitCents: number;
  siteOrderCount: number;
  refundedCount: number;
  missingAmountCount: number;
  missingStripeFees: number;
};

export function computeMonthSummary(input: {
  month: string;
  siteOrders: SiteOrderRow[];
  stripeFees: Map<string, number>;
  sales: SaleRow[];
  expenses: ExpenseRow[];
}): MonthSummary {
  const revenueByChannel = Object.fromEntries(SALES_CHANNELS.map((c) => [c.key, 0])) as Record<SalesChannel, number>;
  const expensesByCategory = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.key, 0])) as Record<ExpenseCategory, number>;
  let feesCents = 0;
  let siteOrderCount = 0;
  let refundedCount = 0;
  let missingAmountCount = 0;
  let missingStripeFees = 0;

  for (const o of input.siteOrders) {
    // Commande remboursee : ni chiffre d'affaires ni frais
    if (o.status === "refunded") {
      refundedCount++;
      continue;
    }
    // Pas de montant enregistre : on ne l'invente pas
    if (o.totalCents === null) {
      missingAmountCount++;
      continue;
    }
    siteOrderCount++;
    revenueByChannel.site += o.totalCents;
    const fee = input.stripeFees.get(o.stripeSessionId);
    if (fee === undefined) missingStripeFees++;
    else feesCents += fee;
  }
  for (const s of input.sales) {
    revenueByChannel[s.channel] += s.grossCents;
    feesCents += s.feesCents;
  }
  for (const e of input.expenses) expensesByCategory[e.category] += e.amountCents;

  const revenueCents = Object.values(revenueByChannel).reduce((a, b) => a + b, 0);
  const expensesCents = Object.values(expensesByCategory).reduce((a, b) => a + b, 0);
  return {
    month: input.month,
    revenueByChannel,
    revenueCents,
    feesCents,
    expensesByCategory,
    expensesCents,
    profitCents: revenueCents - feesCents - expensesCents,
    siteOrderCount,
    refundedCount,
    missingAmountCount,
    missingStripeFees,
  };
}
