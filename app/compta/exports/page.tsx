import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { listSalesBetween, listSiteOrdersBetween } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { buildRecettesEntries, monthlyRevenue, type MonthlyRevenue } from "@/lib/compta/exports";
import { formatCents } from "@/lib/compta/money";
import { isValidMonth, monthKey, monthsBetween, quarterKey, shiftMonth } from "@/lib/compta/periods";
import { monthLabel } from "../components/MonthPicker";
import SetupNotice from "../components/SetupNotice";

export const dynamic = "force-dynamic";

const MAX_MONTHS = 24;

function pick(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ExportsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; de?: string | string[]; a?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/exports");
  const sp = await searchParams;

  const now = monthKey(new Date());
  const year = now.slice(0, 4);
  const quarterStart = shiftMonth(now, -((Number(now.slice(5, 7)) - 1) % 3));

  const typeParam = pick(sp.type);
  const type = typeParam === "achats" || typeParam === "urssaf" ? typeParam : "recettes";
  let de = pick(sp.de);
  let a = pick(sp.a);
  if (!de || !a || !isValidMonth(de) || !isValidMonth(a) || de > a || monthsBetween(de, a).length > MAX_MONTHS) {
    de = now;
    a = now;
  }

  const presets = [
    { label: "Mois en cours", de: now, a: now },
    { label: "Trimestre en cours", de: quarterStart, a: shiftMonth(quarterStart, 2) },
    { label: "Année en cours", de: `${year}-01`, a: `${year}-12` },
  ];

  let monthly: MonthlyRevenue[];
  let missingAmounts = 0;
  try {
    const [orders, sales] = await Promise.all([listSiteOrdersBetween(de, a), listSalesBetween(de, a)]);
    missingAmounts = orders.filter((o) => o.status !== "refunded" && o.totalCents === null).length;
    monthly = monthlyRevenue(buildRecettesEntries(orders, sales), de, a);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  const quarters = new Map<string, number>();
  for (const m of monthly) {
    const q = quarterKey(m.month);
    quarters.set(q, (quarters.get(q) ?? 0) + m.revenueCents);
  }
  const total = monthly.reduce((s, m) => s + m.revenueCents, 0);
  const field =
    "rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">Exports</h1>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <Link
              key={p.label}
              href={`/compta/exports?type=${type}&de=${p.de}&a=${p.a}`}
              className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20"
            >
              {p.label}
            </Link>
          ))}
        </div>
        <form method="get" action="/compta/exports" className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-violet-200/70">
            Export
            <select name="type" defaultValue={type} className={`${field} block`}>
              <option value="recettes">Livre des recettes</option>
              <option value="achats">Registre des achats</option>
              <option value="urssaf">Chiffre d'affaires URSSAF</option>
            </select>
          </label>
          <label className="text-xs text-violet-200/70">
            De
            <input type="month" name="de" defaultValue={de} className={`${field} block`} />
          </label>
          <label className="text-xs text-violet-200/70">
            À
            <input type="month" name="a" defaultValue={a} className={`${field} block`} />
          </label>
          <button
            type="submit"
            className="rounded-full bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-600"
          >
            Voir
          </button>
          <button
            type="submit"
            formAction="/api/compta/export"
            className="rounded-full bg-fuchsia-600 px-5 py-2 text-sm font-bold text-white hover:bg-fuchsia-500"
          >
            Télécharger le CSV
          </button>
        </form>
        <p className="text-xs text-violet-200/70">Période : {monthLabel(de)} → {monthLabel(a)} (24 mois maximum).</p>
      </section>

      {missingAmounts > 0 && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          {missingAmounts} commande{missingAmounts > 1 ? "s" : ""} sans montant enregistré : vérifie-les dans l&apos;admin
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-fuchsia-200">Aperçu URSSAF : chiffre d'affaires encaissé</h2>
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
          <table className="w-full text-sm">
            <tbody>
              {monthly.map((m) => (
                <tr key={m.month} className="border-b border-white/5">
                  <td className="px-4 py-2 capitalize">{monthLabel(m.month)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatCents(m.revenueCents)}</td>
                </tr>
              ))}
              {[...quarters].map(([q, c]) => (
                <tr key={q} className="border-b border-white/5 bg-white/5 font-semibold">
                  <td className="px-4 py-2">Trimestre {q}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatCents(c)}</td>
                </tr>
              ))}
              <tr className="font-black">
                <td className="px-4 py-2">Total</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatCents(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
