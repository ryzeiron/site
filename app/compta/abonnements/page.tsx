import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { listRecurring } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { categoryLabel } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import type { RecurringRow } from "@/lib/compta/types";
import RecurringForm from "../components/RecurringForm";
import SetupNotice from "../components/SetupNotice";
import { monthLabel } from "../components/MonthPicker";

export const dynamic = "force-dynamic";

export default async function AbonnementsPage() {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/abonnements");

  let items: RecurringRow[];
  try {
    items = await listRecurring();
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-black">Abonnements</h1>
        <p className="text-sm text-white/60">
          Une dépense est créée automatiquement chaque mois pour les abonnements actifs. Désactiver
          ou supprimer un abonnement ne retire jamais les dépenses déjà générées.
        </p>
      </header>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="mb-3 text-sm font-bold text-fuchsia-200">Nouvel abonnement</h2>
        <RecurringForm />
      </section>

      <section className="space-y-3">
        {items.length === 0 && <p className="text-sm text-white/60">Aucun abonnement.</p>}
        <ul className="space-y-2">
          {items.map((r) => (
            <li key={r.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <details>
                <summary className="flex cursor-pointer items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {r.label}
                      {!r.active && (
                        <span className="ml-2 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold">
                          Inactif
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-violet-200/70">
                      {r.supplier} · {categoryLabel(r.category)} · le {r.dayOfMonth} du mois · depuis{" "}
                      {monthLabel(r.startMonth)}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums">{formatCents(r.amountCents)}</span>
                </summary>
                <div className="mt-3 border-t border-white/10 pt-3">
                  <RecurringForm recurring={r} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
