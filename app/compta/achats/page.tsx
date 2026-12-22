import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { ensureRecurringExpenses, listExpenses, listSuppliers } from "@/lib/compta/db";
import { listPurchaseLines } from "@/lib/compta/db-margins";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import { categoryLabel } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import { loadPickerCards } from "@/lib/compta/picker-cards";
import { fromRows } from "@/lib/compta/purchase-form";
import type { ExpenseRow, PurchaseLine } from "@/lib/compta/types";
import ExpenseForm from "../components/ExpenseForm";
import MonthPicker, { monthLabel, resolveMonth } from "../components/MonthPicker";
import SetupNotice from "../components/SetupNotice";

export const dynamic = "force-dynamic";

function frDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export default async function AchatsPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/achats");
  const month = resolveMonth((await searchParams).mois);

  let expenses: ExpenseRow[];
  let suppliers: string[];
  try {
    await ensureRecurringExpenses(month);
    [expenses, suppliers] = await Promise.all([listExpenses(month), listSuppliers(100)]);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  // Sans la migration 0024 la page reste utilisable
  let lines: PurchaseLine[] = [];
  let linesNotice: string | null = null;
  try {
    lines = await listPurchaseLines(expenses.map((e) => e.id));
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
    linesNotice = error.message;
  }
  const cards = new Map(
    (await loadPickerCards(lines.map((l) => l.cardId))).map((c) => [c.cardId, c]),
  );
  const variantOf = (l: { cardId: string; variant: string }) =>
    cards.get(l.cardId)?.variants.find((v) => v.key === l.variant);
  // Ordre stable : par nom de carte
  const nameOf = (id: string) => cards.get(id)?.name ?? id;
  lines.sort(
    (a, b) =>
      nameOf(a.cardId).localeCompare(nameOf(b.cardId), "fr") ||
      a.variant.localeCompare(b.variant) ||
      a.unitCostCents - b.unitCostCents,
  );
  const linesByExpense = new Map<string, PurchaseLine[]>();
  for (const line of lines) {
    linesByExpense.set(line.expenseId, [...(linesByExpense.get(line.expenseId) ?? []), line]);
  }

  const total = expenses.reduce((sum, e) => sum + e.amountCents, 0);

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-black capitalize">Achats de {monthLabel(month)}</h1>
        <MonthPicker month={month} basePath="/compta/achats" />
      </header>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="mb-3 text-sm font-bold text-fuchsia-200">Nouvelle dépense</h2>
        <ExpenseForm suppliers={suppliers} />
      </section>

      <section className="space-y-3">
        <p className="text-sm font-semibold">
          Total : <span className="tabular-nums">{formatCents(total)}</span>
        </p>
        {linesNotice && <SetupNotice message={linesNotice} />}
        {expenses.length === 0 && <p className="text-sm text-white/60">Aucune dépense ce mois-ci.</p>}
        <ul className="space-y-2">
          {expenses.map((e) => (
            <li key={e.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <details>
                <summary className="flex cursor-pointer items-center gap-3">
                  {e.receiptUrl && (
                    <a href={e.receiptUrl} target="_blank" rel="noreferrer" aria-label="Voir le ticket">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={e.receiptUrl} alt="Ticket" className="h-10 w-10 rounded object-cover" />
                    </a>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {e.supplier}
                      {e.recurringId && (
                        <span className="ml-2 rounded-full bg-violet-700 px-2 py-0.5 text-[10px] font-bold">
                          Abonnement
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-violet-200/70">
                      {frDate(e.date)} · {categoryLabel(e.category)}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums">{formatCents(e.amountCents)}</span>
                </summary>
                <div className="mt-3 border-t border-white/10 pt-3">
                  <ExpenseForm
                    expense={e}
                    suppliers={suppliers}
                    savedLines={fromRows(linesByExpense.get(e.id) ?? []).map((l) => ({
                      ...l,
                      name: nameOf(l.cardId),
                      variantLabel: variantOf(l)?.label ?? l.variant,
                      sitePriceCents: variantOf(l)?.sitePriceCents ?? null,
                    }))}
                  />
                </div>
              </details>
              {linesByExpense.has(e.id) && (
                <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs text-violet-200/80">
                  {linesByExpense.get(e.id)!.map((l) => (
                    <li key={l.id} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {nameOf(l.cardId)} · {variantOf(l)?.label ?? l.variant}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {l.quantity} × {formatCents(l.unitCostCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
