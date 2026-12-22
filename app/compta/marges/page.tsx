import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { listVariants } from "@/lib/catalog";
import { listSalesBetween, listSiteOrdersBetween } from "@/lib/compta/db";
import {
  listAllPurchaseLines,
  listFirstPurchaseDates,
  listSoldQuantities,
} from "@/lib/compta/db-margins";
import { ComptaSetupError } from "@/lib/compta/errors";
import { resolvePeriod, resolveSort, sortRows, SORTS, type Period } from "@/lib/compta/margin-items";
import {
  averageCosts,
  computeMargins,
  isMarginUnknown,
  soldSinceFirstPurchase,
  stockValueAtCost,
  type MarginRow,
} from "@/lib/compta/margins";
import { loadSoldItems } from "@/lib/compta/margins-loader";
import { formatCents } from "@/lib/compta/money";
import { getCardsByIds } from "@/lib/custom-cards";
import { getCardNameOverrides } from "@/lib/stock";
import MonthPicker, { monthLabel } from "../components/MonthPicker";
import SetupNotice from "../components/SetupNotice";

export const dynamic = "force-dynamic";

type CardInfo = { name: string; number: string; variantLabel: string; image: string | null };

// Aucun appel Stripe ici : les cartes du site sont enregistrees par le Bilan
async function loadMargins(period: Period) {
  const [siteOrders, sales] = await Promise.all([
    listSiteOrdersBetween(period.from, period.to),
    listSalesBetween(period.from, period.to),
  ]);
  const [lines, sold, firstPurchases, allSold] = await Promise.all([
    listAllPurchaseLines(),
    loadSoldItems(siteOrders, sales),
    listFirstPurchaseDates(),
    listSoldQuantities(),
  ]);
  const costs = averageCosts(lines);
  return {
    ...sold,
    costs,
    margins: computeMargins({ soldItems: sold.soldItems, costs }),
    stockCents: stockValueAtCost(costs, soldSinceFirstPurchase(allSold, firstPurchases)),
  };
}

// Nom (renomme s'il y en a un), numero, variante et image des cartes affichees
async function loadCardInfos(rows: MarginRow[]): Promise<Map<string, CardInfo>> {
  if (rows.length === 0) return new Map();
  const [cards, names] = await Promise.all([
    getCardsByIds(Array.from(new Set(rows.map((r) => r.cardId))), { cache: true }),
    getCardNameOverrides(),
  ]);
  return new Map(
    rows.map((r) => {
      const card = cards.get(r.cardId);
      const variant = card
        ? listVariants(card, { includeHidden: true }).find((v) => v.key === r.variant)?.variant
        : undefined;
      return [
        r.key,
        {
          name: names.get(r.cardId) ?? card?.name ?? r.cardId,
          number: card?.number ?? "",
          variantLabel: variant?.rarity ?? r.variant,
          image:
            card?.variantImages?.[r.variant as keyof NonNullable<typeof card.variantImages>]?.image ??
            card?.variantImages?.base?.image ??
            card?.image ??
            null,
        },
      ];
    }),
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

export default async function MargesPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[]; annee?: string | string[]; tri?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/marges");
  const params = await searchParams;
  const period = resolvePeriod(params);
  const sort = resolveSort(params.tri);

  let data: Awaited<ReturnType<typeof loadMargins>>;
  try {
    data = await loadMargins(period);
  } catch (error) {
    // 0023 ou 0024 : le message dit quelle migration lancer
    if (error instanceof ComptaSetupError) return <SetupNotice message={error.message} />;
    throw error;
  }

  const { margins, costs } = data;
  const known = sortRows(margins.rows.filter((r) => r.costCents !== null), sort);
  const unknown = sortRows(margins.rows.filter((r) => r.costCents === null), "ventes");
  const infos = await loadCardInfos(margins.rows);

  const year = period.from.slice(0, 4);
  const periodQuery = period.kind === "annee" ? `annee=${year}` : `mois=${period.from}`;
  const hasUnknown =
    unknown.length > 0 ||
    data.salesWithoutCards > 0 ||
    data.unknownAmountOrders > 0 ||
    data.pricelessOrders > 0;
  const marginUnknown = isMarginUnknown({ ...data, ...margins });

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-black">
          Marges {period.kind === "annee" ? `de ${year}` : `de ${monthLabel(period.from)}`}
        </h1>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {/* depuis la vue annuelle : mois vide => mois courant */}
          <Pill
            href={`/compta/marges?mois=${period.kind === "mois" ? period.from : ""}&tri=${sort}`}
            active={period.kind === "mois"}
          >
            Par mois
          </Pill>
          <Pill href={`/compta/marges?annee=${year}&tri=${sort}`} active={period.kind === "annee"}>
            Par année
          </Pill>
        </div>
        {period.kind === "mois" ? (
          <MonthPicker month={period.from} basePath="/compta/marges" />
        ) : (
          <div className="flex items-center gap-3">
            <Pill href={`/compta/marges?annee=${Number(year) - 1}&tri=${sort}`}>‹ {Number(year) - 1}</Pill>
            <Pill href={`/compta/marges?annee=${Number(year) + 1}&tri=${sort}`}>{Number(year) + 1} ›</Pill>
          </div>
        )}
      </header>

      <section className="grid grid-cols-2 gap-3">
        <Total
          label="Marge totale"
          value={marginUnknown ? "—" : formatCents(margins.marginCents)}
          tone={marginUnknown ? "text-white" : margins.marginCents >= 0 ? "text-emerald-300" : "text-red-300"}
        />
        <Total label="Ventes (coût connu)" value={formatCents(margins.totalSalesCents)} />
        <Total label="Prix de revient" value={formatCents(margins.totalCostCents)} />
        <Total label="Valeur du stock au prix d'achat" value={formatCents(data.stockCents)} />
      </section>
      <p className="text-xs text-violet-200/60">
        Marge = prix de vente des cartes moins leur prix d&apos;achat moyen, hors frais et envois. La valeur du
        stock porte sur tous les achats à ce jour. Ventes comptées à partir du premier achat enregistré de
        chaque carte.
      </p>

      {data.pendingOrders > 0 && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          {plural(data.pendingOrders, "commande du site pas encore analysée", "commandes du site pas encore analysées")}{" "}
          — ouvre le Bilan du mois concerné
        </p>
      )}

      <section className="space-y-3">
        <nav aria-label="Trier" className="flex flex-wrap gap-2 text-xs font-semibold">
          {SORTS.map((s) => (
            <Pill key={s.key} href={`/compta/marges?${periodQuery}&tri=${s.key}`} active={s.key === sort}>
              {s.label}
            </Pill>
          ))}
        </nav>
        {known.length === 0 && (
          <p className="text-sm text-white/60">Aucune carte vendue à coût connu sur cette période.</p>
        )}
        <ul className="space-y-2">
          {known.map((r) => (
            <CardRow
              key={r.key}
              row={r}
              info={infos.get(r.key)!}
              bought={costs.get(r.key)!.quantity}
              cost={costs.get(r.key)!.avgUnitCostCents}
            />
          ))}
        </ul>
      </section>

      {hasUnknown && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-amber-200">Coût inconnu</h2>
          <ul className="space-y-1 text-sm text-white/80">
            {margins.unknownCostQuantity > 0 && (
              <li>
                {plural(margins.unknownCostQuantity, "carte vendue", "cartes vendues")} sans prix d&apos;achat :{" "}
                {formatCents(margins.unknownCostSalesCents)}
              </li>
            )}
            {data.salesWithoutCards > 0 && (
              <li>
                {plural(data.salesWithoutCards, "vente de live", "ventes de live")} sans cartes :{" "}
                {formatCents(data.salesWithoutCardsCents)}
              </li>
            )}
            {data.pricelessOrders > 0 && (
              <li>
                {plural(data.pricelessOrders, "commande du site", "commandes du site")} sans détail de prix
                (cartes non comptées)
              </li>
            )}
            {data.unknownAmountOrders > 0 && (
              <li>
                {plural(data.unknownAmountOrders, "commande du site", "commandes du site")} sans montant enregistré
                ({plural(data.unknownAmountCards, "carte", "cartes")}), non comptée
                {data.unknownAmountOrders > 1 ? "s" : ""}
              </li>
            )}
          </ul>
          <ul className="space-y-2">
            {unknown.map((r) => (
              <CardRow key={r.key} row={r} info={infos.get(r.key)!} bought={0} cost={null} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Pill({ href, active, children }: { href: string; active?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={`rounded-full px-3 py-2 ${active ? "bg-fuchsia-700 text-white" : "bg-white/10 text-violet-100 hover:bg-white/20"}`}
    >
      {children}
    </Link>
  );
}

function Total({ label, value, tone = "text-white" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-violet-300/20 bg-gradient-to-br from-violet-950 to-violet-900/60 p-4">
      <p className="text-xs font-semibold text-violet-200/80">{label}</p>
      <p className={`mt-1 text-xl font-black tabular-nums sm:text-2xl ${tone}`}>{value}</p>
    </div>
  );
}

function CardRow({
  row,
  info,
  bought,
  cost,
}: {
  row: MarginRow;
  info: CardInfo;
  bought: number;
  cost: number | null;
}) {
  const margin = row.marginCents;
  return (
    <li className="flex gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
      {info.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={info.image} alt="" loading="lazy" className="h-20 w-14 shrink-0 rounded object-cover" />
      ) : (
        <span aria-hidden className="h-20 w-14 shrink-0 rounded bg-white/10" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{info.name}</p>
        <p className="truncate text-xs text-violet-200/70">
          {info.number && `n° ${info.number} · `}
          {info.variantLabel}
        </p>
        <dl className="mt-2 grid grid-cols-3 gap-2 text-xs sm:grid-cols-5">
          <Stat label="Achetées (total)" value={String(bought)} />
          <Stat label="Vendues" value={String(row.soldQuantity)} />
          <Stat label="Revient moyen" value={cost === null ? "coût inconnu" : formatCents(cost)} />
          <Stat label="Vente moyenne" value={formatCents(Math.round(row.salesCents / row.soldQuantity))} />
          <Stat
            label="Marge"
            value={margin === null ? "coût inconnu" : formatCents(margin)}
            tone={margin === null ? "text-amber-200" : margin >= 0 ? "text-emerald-300" : "text-red-300"}
          />
        </dl>
      </div>
    </li>
  );
}

function Stat({ label, value, tone = "text-white" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-violet-200/60">{label}</dt>
      <dd className={`font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}
