// Cartes vendues sur une periode, pretes pour computeMargins (pur)
import { splitLot, type MarginRow, type SoldItem } from "./margins";
import { isValidMonth, monthKey } from "./periods";
import type { OrderCheck, OrderItem, SaleItem, SaleRow, SiteOrderRow } from "./types";

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(key(row));
    if (list) list.push(row);
    else out.set(key(row), [row]);
  }
  return out;
}

// Bon de reduction : si les cartes depassent ce qui a ete paye hors port, on
// reduit au prorata (somme exacte, une ligne peut etre rendue en deux)
function capToPaid(items: OrderItem[], paidCents: number, date: string): SoldItem[] {
  const sum = items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
  const asSold = ({ cardId, variant, quantity, unitPriceCents }: OrderItem): SoldItem => ({
    cardId,
    variant,
    quantity,
    unitPriceCents,
    date,
  });
  if (sum <= paidCents) return items.map(asSold);
  // Les cartes gratuites restent a 0 (splitLot leur donnerait un poids moyen)
  const priced = items.filter((i) => i.unitPriceCents > 0);
  const scaled = splitLot(
    paidCents,
    priced.map((i, n) => ({ key: String(n), quantity: i.quantity, sitePriceCents: i.unitPriceCents })),
  ).map((r) => ({ ...asSold(priced[Number(r.key)]), quantity: r.quantity, unitPriceCents: r.unitCostCents }));
  return [...items.filter((i) => i.unitPriceCents <= 0).map(asSold), ...scaled];
}

export function siteSoldItems(orders: SiteOrderRow[], items: OrderItem[], checks: OrderCheck[] = []) {
  const bySession = groupBy(items, (i) => i.stripeSessionId);
  const checked = new Map(checks.map((c) => [c.stripeSessionId, c]));
  const soldItems: SoldItem[] = [];
  let unknownAmountOrders = 0;
  let unknownAmountCards = 0;
  let pendingOrders = 0; // pas encore analysees
  let pricelessOrders = 0; // analysees, des lignes sans prix
  for (const order of orders) {
    if (order.status === "refunded") continue;
    const own = bySession.get(order.stripeSessionId) ?? [];
    // Montant paye inconnu : on n'invente pas le chiffre d'affaires
    if (order.totalCents === null) {
      unknownAmountOrders++;
      unknownAmountCards += own.reduce((s, i) => s + i.quantity, 0);
      continue;
    }
    const check = checked.get(order.stripeSessionId);
    if (check && check.unpricedLines > 0) pricelessOrders++;
    if (own.length === 0) {
      if (!check) pendingOrders++;
      continue;
    }
    const paid = Math.max(0, order.totalCents - order.shippingCents);
    soldItems.push(...capToPaid(own, paid, dayFmt.format(order.createdAt)));
  }
  return { soldItems, unknownAmountOrders, unknownAmountCards, pendingOrders, pricelessOrders };
}

// Prix unitaire deja net des remboursements partiels (import)
export function liveSoldItems(sales: SaleRow[], items: SaleItem[]) {
  const bySale = groupBy(items, (i) => i.saleId);
  const soldItems: SoldItem[] = [];
  let salesWithoutCards = 0;
  let salesWithoutCardsCents = 0;
  for (const sale of sales) {
    const own = bySale.get(sale.id);
    if (!own) {
      salesWithoutCards++;
      salesWithoutCardsCents += sale.grossCents;
      continue;
    }
    for (const { cardId, variant, quantity, unitPriceCents } of own) {
      soldItems.push({ cardId, variant, quantity, unitPriceCents, date: sale.date });
    }
  }
  return { soldItems, salesWithoutCards, salesWithoutCardsCents };
}

export type Period = { kind: "mois" | "annee"; from: string; to: string };

type Param = string | string[] | undefined;
const first = (p: Param) => (Array.isArray(p) ? p[0] : p);

// ?annee=YYYY, sinon ?mois=YYYY-MM, sinon le mois courant (Paris)
export function resolvePeriod(params: { mois?: Param; annee?: Param }, now = new Date()): Period {
  const year = first(params.annee);
  if (year && /^20\d{2}$/.test(year)) return { kind: "annee", from: `${year}-01`, to: `${year}-12` };
  const value = first(params.mois);
  const month = value && isValidMonth(value) ? value : monthKey(now);
  return { kind: "mois", from: month, to: month };
}

export const SORTS = [
  { key: "marge", label: "Meilleure marge" },
  { key: "marge-asc", label: "Moins bonne marge" },
  { key: "ventes", label: "Plus grosses ventes" },
] as const;
export type Sort = (typeof SORTS)[number]["key"];

export function resolveSort(param: Param): Sort {
  return SORTS.find((s) => s.key === first(param))?.key ?? "marge";
}

export function sortRows(rows: MarginRow[], sort: Sort): MarginRow[] {
  const value = (r: MarginRow) =>
    sort === "ventes" ? r.salesCents : sort === "marge" ? (r.marginCents ?? 0) : -(r.marginCents ?? 0);
  return [...rows].sort((a, b) => value(b) - value(a) || a.key.localeCompare(b.key));
}
