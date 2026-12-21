import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { ensureRecurringExpenses, listExpenses } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { categoryLabel } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import type { ExpenseRow } from "@/lib/compta/types";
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
  try {
    await ensureRecurringExpenses(month);
    expenses = await listExpenses(month);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  const total = expenses.reduce((sum, e) => sum + e.amountCents, 0);
  const suppliers = [...new Set(expenses.map((e) => e.supplier))].sort((a, b) =>
    a.localeCompare(b, "fr"),
  );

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
                  <ExpenseForm expense={e} suppliers={suppliers} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
