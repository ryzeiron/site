import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { listSales } from "@/lib/compta/db";
import {
  listPlatformFeeRules,
  listSaleItems,
  listSaleShipping,
  listSaleStockRemovals,
} from "@/lib/compta/db-margins";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import { channelLabel } from "@/lib/compta/categories";
import { formatCents } from "@/lib/compta/money";
import { loadPickerCards } from "@/lib/compta/picker-cards";
import { centsToInput } from "@/lib/compta/purchase-form";
import { savedSaleLines } from "@/lib/compta/sale-form";
import type { PlatformFeeRule, SaleItem, SaleRow, SaleShipping, SaleStockRemoval } from "@/lib/compta/types";
import DeleteSaleButton from "../components/DeleteSaleButton";
import MonthPicker, { monthLabel, resolveMonth } from "../components/MonthPicker";
import SaleEditor from "../components/SaleEditor";
import SaleForm from "../components/SaleForm";
import SalesImport from "../components/SalesImport";
import SetupNotice from "../components/SetupNotice";

export const dynamic = "force-dynamic";

function frDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export default async function VentesPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/ventes");
  const month = resolveMonth((await searchParams).mois);

  let sales: SaleRow[];
  try {
    sales = await listSales(month);
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice />;
    throw error;
  }

  // Sans la migration 0024 la page reste utilisable, sans les cartes
  let items: SaleItem[] = [];
  let rules: PlatformFeeRule[] = [];
  let removals: SaleStockRemoval[] = [];
  let cardsNotice: string | null = null;
  try {
    const ids = sales.map((s) => s.id);
    [items, rules, removals] = await Promise.all([
      listSaleItems(ids),
      listPlatformFeeRules(),
      listSaleStockRemovals(ids),
    ]);
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
    cardsNotice = error.message;
  }
  // Port memorise : seulement pour pre-remplir « Dont frais de port »
  let shipping: SaleShipping[] = [];
  try {
    shipping = await listSaleShipping(sales.map((s) => s.id));
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
  }
  const shippingOf = new Map(shipping.filter((r) => r.inGross).map((r) => [r.saleId, r.shippingCents]));
  const cards = new Map(
    (await loadPickerCards(items.map((i) => i.cardId))).map((c) => [c.cardId, c]),
  );
  const nameOf = (cardId: string) => cards.get(cardId)?.name ?? cardId;
  const variantOf = (l: { cardId: string; variant: string }) =>
    cards.get(l.cardId)?.variants.find((v) => v.key === l.variant);

  // Lignes du formulaire d'une vente, triees par nom
  function editorData(saleId: string) {
    const own = items.filter((i) => i.saleId === saleId);
    own.sort(
      (a, b) =>
        nameOf(a.cardId).localeCompare(nameOf(b.cardId), "fr") || a.variant.localeCompare(b.variant),
    );
    const removed: Record<string, number> = {};
    for (const r of removals) {
      if (r.saleId === saleId && r.quantity > 0) removed[`${r.cardId}:${r.variant}`] = r.quantity;
    }
    const lines = savedSaleLines(own).map((l, index) => ({
      uid: `${saleId}-${index}`,
      cardId: l.cardId,
      variant: l.variant,
      quantity: String(l.quantity),
      cost: centsToInput(l.unitPriceCents),
      extraCost: l.extraPriceCents === undefined ? null : centsToInput(l.extraPriceCents),
      sitePriceCents: variantOf(l)?.sitePriceCents ?? null,
      name: nameOf(l.cardId),
      variantLabel: variantOf(l)?.label ?? l.variant,
    }));
    return { lines, removed };
  }

  const gross = sales.reduce((s, x) => s + x.grossCents, 0);
  const fees = sales.reduce((s, x) => s + x.feesCents, 0);

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-black capitalize">Ventes de {monthLabel(month)}</h1>
        <MonthPicker month={month} basePath="/compta/ventes" />
      </header>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="mb-3 text-sm font-bold text-fuchsia-200">Nouvelle vente de live</h2>
        <SaleForm rules={rules} cardsNotice={cardsNotice} />
      </section>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="mb-3 text-sm font-bold text-fuchsia-200">Importer un fichier de ventes</h2>
        <SalesImport />
      </section>

      <section className="space-y-3">
        <p className="text-sm font-semibold">
          Brut : <span className="tabular-nums">{formatCents(gross)}</span> · Frais :{" "}
          <span className="tabular-nums">{formatCents(fees)}</span>
        </p>
        {sales.length === 0 && <p className="text-sm text-white/60">Aucune vente de live ce mois-ci.</p>}
        <ul className="space-y-2">
          {sales.map((s) => {
            const { lines, removed } = editorData(s.id);
            return (
              <li key={s.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{s.label}</span>
                    <span className="block truncate text-xs text-violet-200/70">
                      {frDate(s.date)} · {channelLabel(s.channel)}
                      {s.feesCents > 0 && ` · frais ${formatCents(s.feesCents)}`}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums">{formatCents(s.grossCents)}</span>
                  <DeleteSaleButton id={s.id} />
                </div>
                {lines.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs text-violet-200/80">
                    {lines.map((l) => (
                      <li key={l.uid} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {l.name} · {l.variantLabel}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {l.quantity} × {l.cost} €
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <SaleEditor
                  sale={{
                    id: s.id,
                    date: s.date,
                    channel: s.channel,
                    label: s.label,
                    grossCents: s.grossCents,
                    feesCents: s.feesCents,
                    shippingCents: shippingOf.get(s.id) ?? 0,
                    lines,
                    removed,
                  }}
                  rules={rules}
                  cardsNotice={cardsNotice}
                />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
