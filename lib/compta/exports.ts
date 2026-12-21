// Exports CSV : separateur ;, BOM UTF-8, virgule decimale, dates JJ/MM/AAAA
import { categoryLabel, channelLabel, type SalesChannel } from "./categories";
import { csvAmount } from "./money";
import { monthsBetween, quarterKey } from "./periods";
import type { ExpenseRow, SaleRow, SiteOrderRow } from "./types";

export type RecetteEntry = {
  date: string;
  reference: string;
  client: string;
  channel: SalesChannel;
  paymentMethod: string;
  amountCents: number;
};

export type MonthlyRevenue = { month: string; revenueCents: number };

const BOM = "\uFEFF";

function field(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// Texte libre : neutralise les formules (Excel) avec une apostrophe
function text(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function toCsv(header: string[], lines: string[][]): string {
  return BOM + [header, ...lines].map((l) => l.map(field).join(";")).join("\r\n") + "\r\n";
}

function frDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

// Date Paris YYYY-MM-DD d'un instant
function parisDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// Commandes du site (hors remboursees et sans montant) + ventes de live, triees par date
export function buildRecettesEntries(orders: SiteOrderRow[], sales: SaleRow[]): RecetteEntry[] {
  const fromOrders: RecetteEntry[] = orders
    .filter((o) => o.status !== "refunded" && o.totalCents !== null)
    .map((o) => ({
      date: parisDate(o.createdAt),
      reference: o.orderId,
      client: o.customerName || o.customerEmail || "",
      channel: "site",
      paymentMethod: "Carte (Stripe)",
      amountCents: o.totalCents ?? 0,
    }));
  const fromSales: RecetteEntry[] = sales.map((s) => ({
    date: s.date,
    reference: s.label,
    client: "",
    channel: s.channel,
    paymentMethod: "Plateforme",
    amountCents: s.grossCents,
  }));
  return [...fromOrders, ...fromSales].sort((a, b) => a.date.localeCompare(b.date));
}

// CA par mois pour chaque mois de la plage (0 inclus)
export function monthlyRevenue(entries: RecetteEntry[], from: string, to: string): MonthlyRevenue[] {
  const totals = new Map<string, number>();
  for (const e of entries) {
    const m = e.date.slice(0, 7);
    totals.set(m, (totals.get(m) ?? 0) + e.amountCents);
  }
  return monthsBetween(from, to).map((month) => ({ month, revenueCents: totals.get(month) ?? 0 }));
}

export function buildRecettesCsv(entries: RecetteEntry[]): string {
  return toCsv(
    ["Date", "Référence", "Client", "Canal", "Mode d'encaissement", "Montant"],
    entries.map((e) => [
      frDate(e.date),
      text(e.reference),
      text(e.client),
      channelLabel(e.channel),
      text(e.paymentMethod),
      csvAmount(e.amountCents),
    ]),
  );
}

export function buildAchatsCsv(rows: ExpenseRow[]): string {
  return toCsv(
    ["Date", "Fournisseur", "Nature", "Catégorie", "Montant", "Mode de paiement"],
    rows.map((r) => [
      frDate(r.date),
      text(r.supplier),
      text(r.note || categoryLabel(r.category)),
      categoryLabel(r.category),
      csvAmount(r.amountCents),
      text(r.paymentMethod ?? ""),
    ]),
  );
}

export function buildUrssafCsv(monthly: MonthlyRevenue[]): string {
  const quarters = new Map<string, number>();
  let total = 0;
  for (const m of monthly) {
    const q = quarterKey(m.month);
    quarters.set(q, (quarters.get(q) ?? 0) + m.revenueCents);
    total += m.revenueCents;
  }
  return toCsv(
    ["Période", "Chiffre d'affaires encaissé"],
    [
      ...monthly.map((m) => [m.month, csvAmount(m.revenueCents)]),
      ...[...quarters].map(([q, c]) => [q, csvAmount(c)]),
      ["Total", csvAmount(total)],
    ],
  );
}

