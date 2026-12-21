// Generation des depenses recurrentes manquantes (pur)
import { monthsBetween } from "./periods";
import type { RecurringExpenseInsert, RecurringRow } from "./types";

export function planRecurringExpenses(recurring: RecurringRow[], upToMonth: string): RecurringExpenseInsert[] {
  const out: RecurringExpenseInsert[] = [];
  for (const r of recurring) {
    if (!r.active) continue;
    for (const period of monthsBetween(r.startMonth, upToMonth)) {
      const y = Number(period.slice(0, 4));
      const m = Number(period.slice(5, 7));
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const day = Math.min(Math.max(r.dayOfMonth, 1), last);
      out.push({
        recurringId: r.id,
        period,
        date: `${period}-${String(day).padStart(2, "0")}`,
        supplier: r.supplier,
        category: r.category,
        amountCents: r.amountCents,
      });
    }
  }
  return out;
}
