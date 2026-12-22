import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import {
  ensureRecurringExpenses,
  listExpenses,
  listSales,
  listSiteOrders,
} from "@/lib/compta/db";
import { fillMissingOrderItems, fillMissingStripeFees } from "@/lib/compta/stripe-fees";
import { computeMonthSummary, type MonthSummary } from "@/lib/compta/summary";
import { ComptaSetupError } from "@/lib/compta/errors";
import { EXPENSE_CATEGORIES, SALES_CHANNELS } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import MonthPicker, { monthLabel, resolveMonth } from "./components/MonthPicker";
import SetupNotice from "./components/SetupNotice";

export const dynamic = "force-dynamic";

async function loadSummary(month: string): Promise<MonthSummary> {
  await ensureRecurringExpenses(month);
  const [expenses, sales, siteOrders] = await Promise.all([
    listExpenses(month),
    listSales(month),
    listSiteOrders(month),
  ]);
  // Pas d'appel Stripe sans commande du site
  const stripeFees =
    siteOrders.length > 0
      ? await fillMissingStripeFees(siteOrders.map((o) => o.stripeSessionId))
      : new Map<string, number>();
  // Cartes vendues : rattrapage des commandes aux frais connus, hors remboursees
  const itemSessions = siteOrders
    .filter((o) => o.status !== "refunded" && stripeFees.has(o.stripeSessionId))
    .map((o) => o.stripeSessionId);
  if (itemSessions.length > 0) {
    await fillMissingOrderItems(itemSessions, { max: 25, budgetMs: 10_000 });
  }
  return computeMonthSummary({ month, siteOrders, stripeFees, sales, expenses });
}

export default async function ComptaPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta");
  const month = resolveMonth((await searchParams).mois);

  let summary: MonthSummary;
  try {
    summary = await loadSummary(month);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  const profitPositive = summary.profitCents >= 0;
  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-black capitalize">Bilan de {monthLabel(month)}</h1>
        <MonthPicker month={month} />
      </header>

      <section className="grid grid-cols-2 gap-3">
        <Card label="Chiffre d'affaires" value={formatCents(summary.revenueCents)} />
        <Card label="Frais" value={formatCents(summary.feesCents)} />
        <Card label="Achats et dépenses" value={formatCents(summary.expensesCents)} />
        <Card
          label="Bénéfice"
          value={formatCents(summary.profitCents)}
          tone={profitPositive ? "text-emerald-300" : "text-red-300"}
        />
      </section>

      {summary.missingStripeFees > 0 && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          {summary.missingStripeFees} frais Stripe pas encore récupérés
        </p>
      )}

      {summary.missingAmountCount > 0 && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          {summary.missingAmountCount} commande{summary.missingAmountCount > 1 ? "s" : ""} sans montant enregistré : vérifie-les dans l&apos;admin
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Breakdown
          title="Chiffre d'affaires par canal"
          rows={SALES_CHANNELS.map((c) => ({ label: c.label, cents: summary.revenueByChannel[c.key] }))}
        />
        <Breakdown
          title="Dépenses par catégorie"
          rows={EXPENSE_CATEGORIES.map((c) => ({ label: c.label, cents: summary.expensesByCategory[c.key] }))}
        />
      </div>

      <footer className="pt-4 text-xs text-violet-200/60">
        Outil de suivi, pas une comptabilité certifiée. Vérifie tes déclarations auprès de l&apos;URSSAF ou d&apos;un expert-comptable.
        <Link href="/compta/reglages" className="mt-3 block text-sm font-semibold text-fuchsia-300 md:hidden">
          ⚙️ Réglages des commissions
        </Link>
      </footer>
    </div>
  );
}

function Card({ label, value, tone = "text-white" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-violet-300/20 bg-gradient-to-br from-violet-950 to-violet-900/60 p-4">
      <p className="text-xs font-semibold text-violet-200/80">{label}</p>
      <p className={`mt-1 text-xl font-black sm:text-2xl ${tone}`}>{value}</p>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { label: string; cents: number }[] }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <h2 className="mb-3 text-sm font-bold text-fuchsia-200">{title}</h2>
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.label} className="flex justify-between gap-3">
            <span className={r.cents === 0 ? "text-white/40" : "text-white/90"}>{r.label}</span>
            <span className="font-semibold tabular-nums">{formatCents(r.cents)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
