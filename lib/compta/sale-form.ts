// Lignes de cartes du formulaire de vente (pur, sans dependance serveur)
import { splitLot } from "./margins";
import { centsToInput, fromRows, parseQuantity, toRows, type FormLine } from "./purchase-form";
import type { SaleItemInput } from "./types";

// cost = prix unitaire saisi, "" = reparti automatiquement
export type SaleFormLine = FormLine;
export type AutoPrice = { cost: string; extraCost: string | null };

export const MAX_SALE_LINES = 200;
const MAX_QUANTITY = 999;
const MAX_UNIT_PRICE_CENTS = 100_000_000;

export type SaleLineRows =
  | { ok: true; rows: SaleItemInput[]; auto: Record<string, AutoPrice> }
  | { ok: false; error: string };

const toItem = (r: { cardId: string; variant: string; quantity: number; unitCostCents: number }) => ({
  cardId: r.cardId,
  variant: r.variant,
  quantity: r.quantity,
  unitPriceCents: r.unitCostCents,
});

// Les lignes sans prix se partagent (total - port - prix saisis) au prorata du site
export function saleLineRows(
  lines: SaleFormLine[],
  totalCents: number | null,
  shippingCents: number,
): SaleLineRows {
  const fail = (error: string) => ({ ok: false, error }) as const;
  if (lines.some((l) => parseQuantity(l.quantity) === null)) {
    return fail("Quantité invalide : entre 1 et 999.");
  }
  const manual = new Map<string, SaleItemInput[]>();
  const autoLines: SaleFormLine[] = [];
  for (const line of lines) {
    if (line.cost.trim() === "") {
      autoLines.push(line);
      continue;
    }
    const rows = toRows([line]);
    if (!rows) return fail("Prix unitaire invalide : saisis un nombre, par exemple 2,50.");
    manual.set(line.uid, rows.map(toItem));
  }

  const auto: Record<string, AutoPrice> = {};
  const split = new Map<string, SaleItemInput[]>();
  if (autoLines.length > 0) {
    if (totalCents === null) return fail("Saisis d'abord le montant payé par l'acheteur.");
    if (shippingCents > totalCents) return fail("Les frais de port dépassent le montant payé.");
    const manualCents = [...manual.values()]
      .flat()
      .reduce((s, r) => s + r.quantity * r.unitPriceCents, 0);
    const rest = totalCents - shippingCents - manualCents;
    if (rest < 0) return fail("Les prix saisis dépassent le montant de la vente.");
    const shares = splitLot(
      rest,
      autoLines.map((l) => ({
        key: l.uid,
        quantity: parseQuantity(l.quantity)!,
        sitePriceCents: l.sitePriceCents,
      })),
    );
    for (const { uid, cardId, variant } of autoLines) {
      const own = shares.filter((s) => s.key === uid);
      split.set(uid, own.map((s) => toItem({ ...s, cardId, variant })));
      auto[uid] = {
        cost: centsToInput(own[0].unitCostCents),
        extraCost: own[1] ? centsToInput(own[1].unitCostCents) : null,
      };
    }
  }
  return { ok: true, rows: lines.flatMap((l) => manual.get(l.uid) ?? split.get(l.uid)!), auto };
}

export type SavedSaleLine = SaleItemInput & { extraPriceCents?: number };

// Lignes enregistrees -> lignes du formulaire (une par carte + variante + prix)
export function savedSaleLines(items: SaleItemInput[]): SavedSaleLine[] {
  const merged = new Map<string, SaleItemInput>();
  for (const { cardId, variant, quantity, unitPriceCents } of items) {
    const key = `${cardId}:${variant}:${unitPriceCents}`;
    const prev = merged.get(key);
    merged.set(key, { cardId, variant, unitPriceCents, quantity: (prev?.quantity ?? 0) + quantity });
  }
  // Recolle le reste d'arrondi, comme pour les achats
  const rows = [...merged.values()].map(({ unitPriceCents, ...l }) => ({
    ...l,
    unitCostCents: unitPriceCents,
  }));
  return fromRows(rows).map(({ unitCostCents, extraCostCents, ...l }) => ({
    ...l,
    unitPriceCents: unitCostCents,
    ...(extraCostCents === undefined ? {} : { extraPriceCents: extraCostCents }),
  }));
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isText = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 200;

// Champ "items" recu par l'API (une liste vide retire les cartes)
export function parseSaleItems(
  data: unknown,
): { ok: true; items: SaleItemInput[] } | { ok: false; error: string } {
  const invalid = { ok: false, error: "Lignes de cartes invalides." } as const;
  if (!Array.isArray(data) || data.length > MAX_SALE_LINES) return invalid;
  const items: SaleItemInput[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") return invalid;
    const { cardId, variant, quantity, unitPriceCents } = item as Record<string, unknown>;
    if (!isText(cardId) || !isText(variant)) return invalid;
    if (!isInt(quantity, 1, MAX_QUANTITY)) {
      return { ok: false, error: "Quantité invalide : entre 1 et 999." };
    }
    if (!isInt(unitPriceCents, 0, MAX_UNIT_PRICE_CENTS)) {
      return { ok: false, error: "Prix unitaire invalide." };
    }
    items.push({ cardId, variant, quantity, unitPriceCents });
  }
  return { ok: true, items };
}
