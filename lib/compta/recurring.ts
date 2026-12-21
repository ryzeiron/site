// Generation des depenses recurrentes manquantes (pur)
import { monthsBetween, shiftMonth } from "./periods";
import type { RecurringExpenseInsert, RecurringRow } from "./types";

export type RecurringPlan = {
  inserts: RecurringExpenseInsert[];
  // nouvelle valeur de generated_through par abonnement a avancer
  advances: { id: string; generatedThrough: string }[];
};

// Genere les mois dans (generatedThrough, min(upToMonth, currentMonth)] et >= startMonth
export function planRecurringExpenses(
  recurring: RecurringRow[],
  upToMonth: string,
  currentMonth: string,
): RecurringPlan {
  const inserts: RecurringExpenseInsert[] = [];
  const advances: RecurringPlan["advances"] = [];
  const to = upToMonth < currentMonth ? upToMonth : currentMonth;
  for (const r of recurring) {
    if (!r.active) continue;
    let from = r.startMonth;
    if (r.generatedThrough) {
      const after = shiftMonth(r.generatedThrough, 1);
      if (after > from) from = after;
    }
    if (from > to) continue;
    for (const period of monthsBetween(from, to)) {
      const y = Number(period.slice(0, 4));
      const m = Number(period.slice(5, 7));
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const day = Math.min(Math.max(r.dayOfMonth, 1), last);
      inserts.push({
        recurringId: r.id,
        period,
        date: `${period}-${String(day).padStart(2, "0")}`,
        supplier: r.supplier,
        category: r.category,
        amountCents: r.amountCents,
      });
    }
    advances.push({ id: r.id, generatedThrough: to });
  }
  return { inserts, advances };
}

// generated_through a l'enregistrement d'une modification ; undefined = inchange
export function nextGeneratedThrough(
  prev: Pick<RecurringRow, "active" | "startMonth" | "generatedThrough">,
  patch: { active?: boolean; startMonth?: string },
  currentMonth: string,
): string | undefined {
  if (patch.startMonth !== undefined && patch.startMonth !== prev.startMonth) {
    return shiftMonth(patch.startMonth, -1);
  }
  if (patch.active === true && !prev.active) {
    // pas de rattrapage de la pause, sans jamais reculer
    const floor = shiftMonth(currentMonth, -1);
    return prev.generatedThrough && prev.generatedThrough > floor ? prev.generatedThrough : floor;
  }
  return undefined;
}
