import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import {
  ensureRecurringExpenses,
  listExpenses,
  listSales,
  listSiteOrders,
} from "@/lib/compta/db";
import { fillMissingOrderItems, fillMissingStripeFees, TIME_BUDGET_MS } from "@/lib/compta/stripe-fees";
import { computeMonthSummary } from "@/lib/compta/summary";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import { listAllPurchaseLines } from "@/lib/compta/db-margins";
import { averageCosts, computeMargins, isMarginUnknown } from "@/lib/compta/margins";
import { loadSoldItems } from "@/lib/compta/margins-loader";
import type { SaleRow, SiteOrderRow } from "@/lib/compta/types";
import { EXPENSE_CATEGORIES, SALES_CHANNELS } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import MonthPicker, { monthLabel, resolveMonth } from "./components/MonthPicker";
import SetupNotice from "./components/SetupNotice";

export const dynamic = "force-dynamic";

// null : migration 0024 absente, le Bilan s'affiche sans la carte de marge
async function loadMargin(siteOrders: SiteOrderRow[], sales: SaleRow[]) {
  try {
    const [lines, sold] = await Promise.all([
      listAllPurchaseLines(),
      loadSoldItems(siteOrders, sales),
    ]);
    const margins = computeMargins({ soldItems: sold.soldItems, costs: averageCosts(lines) });
    return { ...sold, ...margins };
  } catch (error) {
    if (error instanceof MarginsSetupError) return null;
    throw error;
  }
}

async function loadSummary(month: string) {
  await ensureRecurringExpenses(month);
  const [expenses, sales, siteOrders] = await Promise.all([
    listExpenses(month),
    listSales(month),
    listSiteOrders(month),
  ]);
  // Une seule echeance pour les frais puis les cartes
  const deadline = Date.now() + TIME_BUDGET_MS;
  // Pas d'appel Stripe sans commande du site
  const stripeFees =
    siteOrders.length > 0
      ? await fillMissingStripeFees(siteOrders.map((o) => o.stripeSessionId), { deadline })
      : new Map<string, number>();
  // Cartes vendues : rattrapage des commandes aux frais connus, hors remboursees
  const itemSessions = siteOrders
    .filter((o) => o.status !== "refunded" && stripeFees.has(o.stripeSessionId))
    .map((o) => o.stripeSessionId);
  if (itemSessions.length > 0) {
    await fillMissingOrderItems(itemSessions, { max: 25, deadline });
  }
  return {
    summary: computeMonthSummary({ month, siteOrders, stripeFees, sales, expenses }),
    // apres le rattrapage Stripe : les cartes vendues viennent d'etre enregistrees
    margin: await loadMargin(siteOrders, sales),
  };
}

export default async function ComptaPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta");
  const month = resolveMonth((await searchParams).mois);

  let data: Awaited<ReturnType<typeof loadSummary>>;
  try {
    data = await loadSummary(month);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  const { summary, margin } = data;
  const profitPositive = summary.profitCents >= 0;
  const marginUnknown = !!margin && isMarginUnknown(margin);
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

      {margin && (
        <Link
          href={`/compta/marges?mois=${month}`}
          className="block rounded-2xl border border-fuchsia-300/30 bg-fuchsia-950/40 p-4 hover:bg-fuchsia-950/60"
        >
          <p className="text-xs font-semibold text-violet-200/80">Marge sur les cartes vendues</p>
          <p
            className={`mt-1 text-xl font-black sm:text-2xl ${
              marginUnknown ? "text-white" : margin.marginCents >= 0 ? "text-emerald-300" : "text-red-300"
            }`}
          >
            {marginUnknown ? "—" : formatCents(margin.marginCents)}
          </p>
          {margin.unknownCostQuantity > 0 && (
            <p className="mt-1 text-xs text-amber-200">
              {plural(margin.unknownCostQuantity, "carte vendue", "cartes vendues")} à coût inconnu
            </p>
          )}
          {margin.salesWithoutCards > 0 && (
            <p className="mt-1 text-xs text-amber-200">
              {plural(margin.salesWithoutCards, "vente de live", "ventes de live")} sans cartes (coût inconnu)
            </p>
          )}
          {margin.pendingOrders > 0 && (
            <p className="mt-1 text-xs text-amber-200">
              {plural(margin.pendingOrders, "commande pas encore analysée", "commandes pas encore analysées")} : les
              chiffres peuvent être incomplets
            </p>
          )}
          {margin.pricelessOrders > 0 && (
            <p className="mt-1 text-xs text-amber-200">
              {plural(margin.pricelessOrders, "commande sans détail de prix", "commandes sans détail de prix")}
            </p>
          )}
        </Link>
      )}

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
        <Link href="/compta/abonnements" className="mt-3 block text-sm font-semibold text-fuchsia-300 md:hidden">
          🔁 Abonnements
        </Link>
      </footer>
    </div>
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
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
