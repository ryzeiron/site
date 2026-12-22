"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SalesChannel } from "@/lib/compta/categories";
import { cleanSaleTitle, type PickerCard } from "@/lib/compta/card-search";
import { formatCents, parseAmountInput } from "@/lib/compta/money";
import { platformFeeCents } from "@/lib/compta/platform-fees";
import { centsToInput, newFormLine, parseCostInput } from "@/lib/compta/purchase-form";
import { saleLineRows, type SaleFormLine } from "@/lib/compta/sale-form";
import type { PlatformFeeRule } from "@/lib/compta/types";
import CardPicker from "./CardPicker";

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";
const small = "rounded-lg border border-white/10 bg-violet-950/60 px-2 py-1 text-sm text-white";

export type EditorSaleLine = SaleFormLine & { name: string; variantLabel: string };

export type EditableSale = {
  id: string;
  date: string;
  channel: Exclude<SalesChannel, "site">;
  label: string;
  grossCents: number;
  feesCents: number;
  shippingCents: number; // 0 : inconnu ou hors montant
  lines: EditorSaleLine[];
  removed: Record<string, number>; // "carte:variante" -> deja retire du stock
};

type Props = {
  sale?: EditableSale; // absent : nouvelle vente
  rules: PlatformFeeRule[];
  cardsNotice: string | null; // migration 0024 absente
};

type StockResult = { removed: number; short: number; failed: number; busy: number };

function todayParis(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

function initial(sale?: EditableSale) {
  return {
    date: sale?.date ?? todayParis(),
    channel: sale?.channel ?? "whatnot",
    label: sale?.label ?? "",
    gross: sale ? centsToInput(sale.grossCents) : "",
    fees: sale ? centsToInput(sale.feesCents) : "",
    shipping: sale?.shippingCents ? centsToInput(sale.shippingCents) : "",
  };
}

// Saisie ou modification d'une vente de live et de ses cartes
export default function SaleForm({ sale, rules, cardsNotice }: Props) {
  const router = useRouter();
  const [values, setValues] = useState(() => initial(sale));
  const [lines, setLines] = useState<EditorSaleLine[]>(sale?.lines ?? []);
  const [removeStock, setRemoveStock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ stock?: StockResult } | null>(null);
  const [formKey, setFormKey] = useState(0);

  const amount = parseAmountInput(values.gross);
  const total = amount.ok ? amount.cents : null;
  const shipping = values.shipping.trim() === "" ? 0 : parseCostInput(values.shipping);
  const prices = saleLineRows(lines, total, shipping ?? 0);
  const commission =
    total === null
      ? null
      : platformFeeCents(rules, values.channel as EditableSale["channel"], values.date, total);
  const hasCards = !cardsNotice && lines.length > 0;

  const set = (name: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues({ ...values, [name]: e.target.value });
    setSaved(null);
  };

  function changeLines(next: EditorSaleLine[]) {
    setLines(next);
    setSaved(null);
  }
  const patch = (uid: string, v: Partial<EditorSaleLine>) =>
    changeLines(lines.map((l) => (l.uid === uid ? { ...l, ...v } : l)));

  function add(card: PickerCard, variantKey: string) {
    const variant = card.variants.find((v) => v.key === variantKey);
    changeLines([
      ...lines,
      {
        ...newFormLine({
          cardId: card.cardId,
          variant: variantKey,
          sitePriceCents: variant?.sitePriceCents ?? null,
        }),
        name: card.name,
        variantLabel: variant?.label ?? variantKey,
      },
    ]);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(null);
    if (!cardsNotice && lines.length > 0) {
      if (shipping === null) return setError("Frais de port invalides.");
      if (!prices.ok) return setError(prices.error);
    }
    setBusy(true);
    try {
      const { shipping: shippingText, ...fields } = values;
      const items = !cardsNotice && prices.ok ? prices.rows : undefined;
      const res = await fetch(sale ? `/api/compta/sales/${sale.id}` : "/api/compta/sales", {
        method: sale ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          items,
          removeStock: hasCards && removeStock,
          // champ cache sans carte : on ne l'envoie que s'il est lisible
          shipping: !cardsNotice && shipping !== null ? shippingText : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        sale?: { feesCents: number };
        stock?: StockResult;
      };
      if (!res.ok) {
        setError(json.error ?? "Enregistrement impossible.");
        return;
      }
      if (!sale) {
        setValues(initial());
        setLines([]);
        setFormKey((k) => k + 1); // vide la recherche de cartes
      } else if (json.sale) {
        setValues({ ...values, fees: centsToInput(json.sale.feesCents) });
      }
      setRemoveStock(false);
      setSaved({ stock: json.stock });
      router.refresh();
    } catch {
      setError("Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Date
        <input type="date" required value={values.date} onChange={set("date")} className={field} />
      </label>
      <label className={label}>
        Canal
        <select value={values.channel} onChange={set("channel")} className={field}>
          <option value="whatnot">Whatnot</option>
          <option value="voggt">Voggt</option>
          <option value="autre">Autre</option>
        </select>
      </label>
      <label className={`${label} sm:col-span-2`}>
        Libellé
        <input
          required
          maxLength={200}
          value={values.label}
          onChange={set("label")}
          placeholder="Live du soir, lot de 10 cartes…"
          className={field}
        />
      </label>
      <label className={label}>
        Montant payé par l’acheteur, envoi compris (€)
        <input
          required
          inputMode="decimal"
          value={values.gross}
          onChange={set("gross")}
          placeholder="12,50"
          className={field}
        />
      </label>
      <div className="space-y-1">
        <label className={label}>
          Frais (€, facultatif)
          <input
            inputMode="decimal"
            value={values.fees}
            onChange={set("fees")}
            placeholder={commission === null ? "0" : centsToInput(commission)}
            className={field}
          />
        </label>
        {commission !== null && !cardsNotice && (
          <p className="text-xs text-violet-200/80">
            {values.fees.trim() === "" ? "Commission calculée" : "Commission au barème"} :{" "}
            {formatCents(commission)}
          </p>
        )}
        {sale && !cardsNotice && (
          <button
            type="button"
            disabled={commission === null}
            onClick={() => {
              if (commission !== null) setValues({ ...values, fees: centsToInput(commission) });
            }}
            className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
          >
            Recalculer la commission
          </button>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-white/10 p-3 sm:col-span-2">
        <p className="text-xs font-semibold text-violet-200/80">Cartes vendues (facultatif)</p>
        {cardsNotice ? (
          <p className="rounded-lg bg-amber-500/15 p-2 text-sm text-amber-100">{cardsNotice}</p>
        ) : (
          <>
            <CardPicker
              key={formKey}
              initialQuery={sale ? cleanSaleTitle(sale.label) : ""}
              onPick={add}
            />
            {lines.length > 0 && (
              <>
                <label className={label}>
                  Dont frais de port (€, facultatif)
                  <input
                    inputMode="decimal"
                    value={values.shipping}
                    onChange={set("shipping")}
                    placeholder="0"
                    className={field}
                  />
                </label>
                <p className="text-xs text-violet-200/80">
                  Un prix laissé vide est calculé : le montant moins le port, réparti selon les prix
                  du site.
                </p>
                <ul className="space-y-2">
                  {lines.map((l) => {
                    const auto = prices.ok ? prices.auto[l.uid] : undefined;
                    const removed = sale?.removed[`${l.cardId}:${l.variant}`];
                    return (
                      <li key={l.uid} className="flex flex-wrap items-end gap-2 rounded-lg bg-white/5 p-2">
                        <p className="min-w-0 basis-full text-sm text-white">
                          {l.name}{" "}
                          <span className="text-xs text-violet-200/80">
                            · {l.variantLabel}
                            {removed ? ` · ${removed} déjà retirée(s) du stock` : ""}
                          </span>
                        </p>
                        <label className="text-xs text-violet-200/80">
                          Quantité
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={l.quantity}
                            onChange={(e) => patch(l.uid, { quantity: e.target.value, extraCost: null })}
                            className={`${small} block w-20`}
                          />
                        </label>
                        <label className="text-xs text-violet-200/80">
                          Prix unitaire (€)
                          <input
                            inputMode="decimal"
                            value={l.cost}
                            onChange={(e) =>
                              patch(l.uid, {
                                cost: e.target.value,
                                ...(e.target.value.trim() === "" ? { extraCost: null } : {}),
                              })
                            }
                            placeholder={auto?.cost}
                            className={`${small} block w-28`}
                          />
                        </label>
                        {l.extraCost !== null && (
                          <label className="text-xs text-violet-200/80">
                            Dont la dernière à (€)
                            <input
                              inputMode="decimal"
                              value={l.extraCost}
                              onChange={(e) => patch(l.uid, { extraCost: e.target.value })}
                              className={`${small} block w-28`}
                            />
                          </label>
                        )}
                        {l.cost.trim() === "" && auto?.extraCost && (
                          <span className="text-xs text-violet-200/80">dont la dernière à {auto.extraCost} €</span>
                        )}
                        <button
                          type="button"
                          onClick={() => changeLines(lines.filter((o) => o.uid !== l.uid))}
                          className="ml-auto rounded-full bg-red-600/80 px-3 py-1 text-xs font-semibold text-white hover:bg-red-600"
                        >
                          Retirer
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {!prices.ok && total !== null && <p className="text-xs text-amber-200">{prices.error}</p>}
                {lines.some((l) => l.cost.trim() !== "") && (
                  <button
                    type="button"
                    onClick={() => changeLines(lines.map((l) => ({ ...l, cost: "", extraCost: null })))}
                    className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    Répartir à nouveau les prix
                  </button>
                )}
                <label className="flex items-center gap-2 text-sm font-semibold text-white">
                  <input
                    type="checkbox"
                    checked={removeStock}
                    onChange={(e) => setRemoveStock(e.target.checked)}
                  />
                  Retirer aussi du stock du site
                </label>
                {values.channel === "whatnot" && removeStock && (
                  <p className="text-xs text-amber-200">
                    Si ce live a déjà été importé dans l’admin (ventes Whatnot), le stock est déjà
                    retiré : ne coche pas la case.
                  </p>
                )}
              </>
            )}
            {(lines.length > 0 || Object.keys(sale?.removed ?? {}).length > 0) && (
              <p className="text-xs text-violet-200/80">
                Le stock retiré n’est pas remis automatiquement : corrige-le dans l’admin si besoin.
              </p>
            )}
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200 sm:col-span-2">
          {error}
        </p>
      )}
      {saved && (
        <div role="status" className="space-y-1 text-sm sm:col-span-2">
          <p className="rounded-lg bg-emerald-500/15 p-2 text-emerald-200">
            Vente enregistrée.
            {saved.stock && ` ${saved.stock.removed} carte(s) retirée(s) du stock du site.`}
          </p>
          {saved.stock && saved.stock.short > 0 && (
            <p className="rounded-lg bg-amber-500/15 p-2 text-amber-100">
              {saved.stock.short} exemplaire(s) n’étaient plus en stock.
            </p>
          )}
          {saved.stock && saved.stock.busy > 0 && (
            <p className="rounded-lg bg-amber-500/15 p-2 text-amber-100">
              Retrait déjà en cours pour {saved.stock.busy} carte(s) : vérifie dans l’admin.
            </p>
          )}
          {saved.stock && saved.stock.failed > 0 && (
            <p className="rounded-lg bg-red-500/15 p-2 text-red-200">
              Le stock n’a pas pu être mis à jour pour {saved.stock.failed} carte(s) : vérifie dans
              l’admin.
            </p>
          )}
        </div>
      )}
      <div className="sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-violet-700 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : sale ? "Enregistrer" : "Ajouter la vente"}
        </button>
      </div>
    </form>
  );
}
