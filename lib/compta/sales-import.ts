// Correspondance des colonnes d'un fichier de ventes de live (pur, sans serveur)
import { createHash } from "node:crypto";
import { parseAmountInput } from "./money";
import { platformFeeCents } from "./platform-fees";
import type { SalesChannel } from "./categories";
import type { PlatformFeeRule, SaleItemInput } from "./types";

export type ImportedSale = {
  date: string; // YYYY-MM-DD ("" si le fichier n'a pas de date et aucune date par defaut)
  label: string;
  grossCents: number; // articles (+ port sur Voggt) - rembourse
  feesCents: number;
  shippingCents: number;
  shippingInGross: boolean; // false : port note mais pas compte dans le brut
  items: SaleItemInput[]; // cartes reconnues par le SKU
  feesFromFile: boolean; // false : frais a calculer avec le bareme
  orderId: string; // "" si le fichier n'en a pas
  importKey: string;
};
export type IgnoredLine = { line: number; reason: string };

const DATE = ["date", "order date", "date de commande", "created at"];
const AMOUNT = ["total", "price", "prix", "amount", "montant", "sold price", "prix de vente"];
const FEES = ["fee", "fees", "frais", "commission"];
const LABEL = ["title", "titre", "product", "produit", "item", "name", "nom"];
const ORDER = ["order id", "order number", "numero de commande", "n de commande", "id commande"];
const SHIPPING = ["frais de port", "shipping", "shipping fee", "shipping price", "shipping cost", "shipping amount"];
const REFUND = ["montant rembourse", "refunded amount"];
const PAYMENT = ["statut de paiement", "payment status"];
// Meme regle que lib/whatnot-sales.ts : nom exact, sinon en-tete qui contient
const SKU = ["sku"];
const QUANTITY = ["quantity", "quantite", "qty", "product quantity", "quantity sold", "quantite vendue"];
const QUANTITY_PART = ["quantit", "qty"];
const NOT_A_VALUE = /\b(cancel\w*|annul\w*|refund\w*|rembours\w*|status|statut|date)\b/;
const PAID = new Set(["succes", "success", "paid", "paye", "payee", "complete", "completed", "reussi"]);
const REFUND_WORDING = /(rembours|refund|annul|cancel)/;

// Meme regle que lib/whatnot-sales.ts
const CANCELLED_TEXT = /(cancel|annul|refund|rembours|fail|echou|echec)/;
const NEGATED_TEXT = /\b(no|not|non|pas|aucun\w*|none|false|faux)\b/;
const TRUE_VALUES = new Set(["true", "yes", "oui", "vrai", "1", "x", "y"]);

function norm(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Nom exact d'abord ; puis, si demande, en-tete qui commence par le nom
// ("date de commande dd mm yyyy"), le plus precis en premier
function findColumn(headers: string[], names: string[], prefix?: { not?: RegExp }): number {
  for (const name of names) {
    const i = headers.indexOf(name);
    if (i >= 0) return i;
  }
  if (!prefix) return -1;
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const i = headers.findIndex((h) => h.startsWith(`${name} `) && !prefix.not?.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

function findContaining(headers: string[], exact: string[], parts: string[]): number {
  const i = findColumn(headers, exact);
  if (i >= 0) return i;
  for (const part of parts) {
    const j = headers.findIndex((h) => h.includes(part) && !NOT_A_VALUE.test(h));
    if (j >= 0) return j;
  }
  return -1;
}

const parisDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });

function validYmd(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// JJ/MM/AAAA, AAAA-MM-JJ ou horodatage ISO (=> date Paris) ; null si illisible
export function parseSaleDate(value: string): string | null {
  const s = value.trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T].*)?$/.exec(s);
  if (m) return validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) {
    const t = new Date(s.replace(" ", "T"));
    if (Number.isNaN(t.getTime())) return null;
    return parisDate.format(t);
  }
  return null;
}

// "12,50 €", "1.234,56", "$ 3" -> centimes ; null si illisible. allowZero pour les frais
// "ambigu" : un seul separateur suivi de 3 chiffres ("1,234") => on ne devine pas
function parseMoney(value: string, allowZero: boolean): number | null | "ambigu" {
  let s = value.replace(/[\s\u00a0\u202f€$£]|eur|usd/gi, "");
  if (s.includes(",") && s.includes(".")) {
    const decimalComma = s.lastIndexOf(",") > s.lastIndexOf(".");
    s = decimalComma ? s.replace(/\./g, "") : s.replace(/,/g, "");
  }
  if (/^\d{1,3}[.,]\d{3}$/.test(s)) return "ambigu";
  if (allowZero && /^0+([.,]0*)?$/.test(s)) return 0;
  const r = parseAmountInput(s);
  return r.ok ? r.cents : null;
}

// Cellule facultative (port, frais, remboursement) : vide ou "N/A" => 0
function parseOptionalMoney(value: string): number | null | "ambigu" {
  const s = value.trim();
  if (s === "" || /^(n\/?a|-)$/i.test(s)) return 0;
  return parseMoney(s, true);
}

// SKU "<cardId>:<variante>" (meme forme que l'export du site)
function skuItems(sku: string, quantity: string, amountCents: number): SaleItemInput[] {
  const m = /^([^\s:]+):([^\s:]+)$/.exec(sku.trim());
  const q = quantity.trim() === "" ? 1 : /^\d{1,3}$/.test(quantity.trim()) ? Number(quantity) : 0;
  if (!m || q < 1) return [];
  return [{ cardId: m[1], variant: m[2].toLowerCase(), quantity: q, unitPriceCents: Math.round(amountCents / q) }];
}

// "Ref : <cardId>:<variante>" ecrit dans la description par l'export Voggt du
// site ; une variante coupee ("…") est refusee
const REFERENCE = /R[ée]f\s*:\s*([^\s|:]+):([a-z][a-z0-9-]{0,30})(?![a-z0-9…-])/i;

function referenceItems(cells: string[], amountCents: number): SaleItemInput[] {
  for (const cell of cells) {
    const m = REFERENCE.exec(cell.normalize("NFC"));
    if (m) return [{ cardId: m[1], variant: m[2].toLowerCase(), quantity: 1, unitPriceCents: amountCents }];
  }
  return [];
}

function isCancelled(cells: string[], text: number[], flag: number[]): boolean {
  for (const i of text) {
    const v = norm(cells[i] ?? "");
    if (NEGATED_TEXT.test(v)) continue;
    if (CANCELLED_TEXT.test(v)) return true;
  }
  return flag.some((i) => TRUE_VALUES.has(norm(cells[i] ?? "")));
}

export function mapSalesRows(
  rows: string[][],
  channel: Exclude<SalesChannel, "site">,
  options: { defaultDate?: string } = {},
): { sales: ImportedSale[]; ignored: IgnoredLine[]; hasDateColumn: boolean } {
  const sales: ImportedSale[] = [];
  const ignored: IgnoredLine[] = [];

  // En-tete : premiere ligne (parmi les 5 premieres) avec une colonne montant
  let headerAt = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(5, rows.length); i += 1) {
    const h = rows[i].map(norm);
    if (findColumn(h, AMOUNT) >= 0) {
      headerAt = i;
      headers = h;
      break;
    }
  }
  if (headerAt < 0) {
    return { sales, ignored: [{ line: 1, reason: "Colonne du montant introuvable" }], hasDateColumn: false };
  }

  const dateCol = findColumn(headers, DATE, {
    not: /(rembours|refund|cancel|annul|etiquette|label|generation)/,
  });
  const amountCol = findColumn(headers, AMOUNT); // exact : pas "montant net"
  const shippingCol = findColumn(headers, ["frais de port"], {});
  const shipping = shippingCol >= 0 ? shippingCol : findColumn(headers, SHIPPING);
  // "frais" reste exact : sinon "frais de port" serait pris pour une commission
  const feesExact = findColumn(headers, FEES);
  const feesCol =
    feesExact >= 0
      ? feesExact
      : findColumn(headers, ["fee", "fees", "commission"], { not: /\b(rate|taux|port|shipping|envoi)\b/ });
  const labelCol = findColumn(headers, LABEL, {
    not: /\b(id|price|prix|sku|number|numero|quantity|quantite|count|url)\b/,
  });
  const orderExact = findColumn(headers, [...ORDER, "commande"]);
  const orderCol =
    orderExact >= 0 ? orderExact : findColumn(headers, ORDER, { not: /\b(date|status|statut)\b/ });
  const refundCol = findColumn(headers, REFUND, {});
  const paymentCol = findColumn(headers, PAYMENT, {});
  const skuCol = findContaining(headers, SKU, SKU);
  const quantityCol = findContaining(headers, QUANTITY, QUANTITY_PART);
  // Montant Net de Voggt : le port est paye au vendeur. Ailleurs, non prouve
  const shippingInGross = channel === "voggt";
  const statusText: number[] = [];
  const statusFlag: number[] = [];
  headers.forEach((h, i) => {
    // paiement et montant rembourse sont traites a part ("1" n'est pas un drapeau)
    if (i === paymentCol || i === refundCol) return;
    if (/\b(status|statut)\b/.test(h)) statusText.push(i);
    else if (/(cancel|annul|refund|rembours)/.test(h)) statusFlag.push(i);
  });

  const seen = new Map<string, number>();
  for (let r = headerAt + 1; r < rows.length; r += 1) {
    const cells = rows[r];
    if (!cells.some((c) => c.trim() !== "")) continue;
    const line = r + 1;

    // zero accepte ici : un article offert peut avoir des frais de port payes
    const amount = parseMoney(cells[amountCol] ?? "", true);
    const port = shipping >= 0 ? parseOptionalMoney(cells[shipping] ?? "") : 0;
    const refunded = refundCol >= 0 ? parseOptionalMoney(cells[refundCol] ?? "") : 0;
    const readable = typeof amount === "number" && typeof port === "number" && typeof refunded === "number";
    if (readable && refunded > 0 && refunded >= amount + (shippingInGross ? port : 0)) {
      ignored.push({ line, reason: "Remboursée" });
      continue;
    }
    // remboursement partiel : la vente reste (au net) malgre les libelles des statuts
    const partial = readable && refunded > 0;
    if (!partial && isCancelled(cells, statusText, statusFlag)) {
      ignored.push({ line, reason: "Annulée" });
      continue;
    }
    if (amount === "ambigu" || port === "ambigu" || refunded === "ambigu") {
      ignored.push({ line, reason: "Montant ambigu" });
      continue;
    }
    if (amount === null || amount + (port ?? 0) <= 0) {
      ignored.push({ line, reason: "Montant illisible" });
      continue;
    }
    if (port === null) {
      ignored.push({ line, reason: "Frais de port illisibles" });
      continue;
    }
    if (refunded === null) {
      ignored.push({ line, reason: "Remboursement illisible" });
      continue;
    }
    const counted = shippingInGross ? port : 0;
    if (amount + counted <= 0) {
      ignored.push({ line, reason: "Montant nul" });
      continue;
    }
    const payment = paymentCol >= 0 ? norm(cells[paymentCol] ?? "") : "";
    if (payment && !PAID.has(payment) && !(partial && REFUND_WORDING.test(payment))) {
      ignored.push({ line, reason: "Paiement non abouti" });
      continue;
    }
    let fees = 0;
    if (feesCol >= 0 && (cells[feesCol] ?? "").trim() !== "") {
      const f = parseOptionalMoney(cells[feesCol]);
      if (f === "ambigu") {
        ignored.push({ line, reason: "Frais ambigus" });
        continue;
      }
      if (f === null) {
        ignored.push({ line, reason: "Frais illisibles" });
        continue;
      }
      fees = f;
    }
    let date = options.defaultDate ?? "";
    if (dateCol >= 0) {
      const d = parseSaleDate(cells[dateCol] ?? "");
      if (!d) {
        ignored.push({ line, reason: "Date illisible" });
        continue;
      }
      date = d;
    }

    const label = ((labelCol >= 0 ? cells[labelCol] : "") ?? "").trim() || "Vente live";
    const orderId = orderCol >= 0 ? (cells[orderCol] ?? "").trim() : "";
    const base = orderId
      ? `${channel}:order:${orderId}:${label}`
      : `${channel}:${createHash("sha256")
          .update((dateCol < 0 ? `${date}|` : "") + cells.map((c) => norm(c)).join("|"))
          .digest("hex")}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const cardCents = Math.max(0, amount - refunded);
    sales.push({
      date,
      label,
      grossCents: amount + counted - refunded,
      feesCents: fees,
      shippingCents: port,
      shippingInGross,
      items:
        skuCol >= 0
          ? skuItems(cells[skuCol] ?? "", quantityCol >= 0 ? cells[quantityCol] ?? "" : "", cardCents)
          : referenceItems(cells, cardCents),
      feesFromFile: feesCol >= 0,
      orderId,
      importKey: n === 1 ? base : `${base}#${n}`,
    });
  }
  return { sales, ignored, hasDateColumn: dateCol >= 0 };
}

// Fichier sans colonne commission : bareme applique une fois par commande
// (frais fixe unique), reparti entre ses lignes au prorata du brut
export function applyPlatformFees(
  sales: ImportedSale[],
  rules: PlatformFeeRule[],
  channel: Exclude<SalesChannel, "site">,
): ImportedSale[] {
  const groups = new Map<string, number[]>();
  sales.forEach((s, i) => {
    if (s.feesFromFile) return;
    const key = s.orderId ? `order:${s.orderId}` : `line:${i}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const result = [...sales];
  for (const indexes of groups.values()) {
    // base de la commission : total paye par l'acheteur, port compris
    const base = (i: number) =>
      sales[i].grossCents + (sales[i].shippingInGross ? 0 : sales[i].shippingCents);
    const gross = indexes.reduce((sum, i) => sum + base(i), 0);
    const total = platformFeeCents(rules, channel, sales[indexes[0]].date, gross);
    const shares = indexes.map((i) => (gross > 0 ? Math.floor((total * base(i)) / gross) : 0));
    shares[0] += total - shares.reduce((a, b) => a + b, 0);
    indexes.forEach((i, n) => {
      result[i] = { ...sales[i], feesCents: shares[n] };
    });
  }
  return result;
}

export type ExistingSale = {
  date: string;
  label: string;
  grossCents: number;
  importKey: string | null;
};

const OLD_IMPORT_DAYS = 31;

// Lignes peut-etre deja importees par l'ancienne version : ses cles etaient des
// empreintes, son brut sans le port, sa date parfois celle du jour de l'import
export function oldImportSuspects(
  sales: ImportedSale[],
  existing: ExistingSale[],
  channel: Exclude<SalesChannel, "site">,
): string[] {
  const keys = new Set(existing.map((e) => e.importKey));
  const old = existing.filter((e) => e.importKey !== null && !e.importKey.startsWith(`${channel}:order:`));
  const suspects: string[] = [];
  for (const sale of sales) {
    if (keys.has(sale.importKey)) continue; // deja ignoree par l'import
    const i = old.findIndex((e) => {
      const days = (Date.parse(e.date) - Date.parse(sale.date)) / 86_400_000;
      const low = sale.grossCents - (sale.shippingInGross ? sale.shippingCents : 0);
      return (
        e.label === sale.label &&
        e.importKey !== sale.importKey &&
        days >= 0 &&
        days <= OLD_IMPORT_DAYS &&
        e.grossCents >= low - 1 &&
        e.grossCents <= sale.grossCents + 1
      );
    });
    if (i < 0) continue;
    old.splice(i, 1); // une ancienne vente ne signale qu'une ligne
    suspects.push(sale.importKey);
  }
  return suspects;
}

type SaleFields = Pick<ImportedSale, "date" | "label" | "grossCents" | "feesCents">;

export type ParsedSaleFields =
  | { ok: true; fields: SaleFields & { channel: Exclude<SalesChannel, "site"> } }
  | { ok: false; error: string };

// Saisie manuelle d'une vente de live
export function parseSaleFields(get: (name: string) => string): ParsedSaleFields {
  const date = parseSaleDate(get("date"));
  if (!date) return { ok: false, error: "Date invalide." };
  const channel = get("channel");
  if (channel !== "whatnot" && channel !== "voggt" && channel !== "autre") {
    return { ok: false, error: "Canal invalide." };
  }
  const label = get("label").trim();
  if (!label) return { ok: false, error: "Le libellé est obligatoire." };
  if (label.length > 200) return { ok: false, error: "Libellé trop long (200 caractères max)." };
  const gross = parseAmountInput(get("gross"));
  if (!gross.ok) return { ok: false, error: gross.error };
  let feesCents = 0;
  if (get("fees").trim() !== "") {
    const fees = parseMoney(get("fees"), true);
    if (fees === "ambigu") return { ok: false, error: "Frais ambigus : écris les centimes, par exemple 1,20." };
    if (fees === null) return { ok: false, error: "Frais invalides : saisis un nombre, par exemple 1,20." };
    feesCents = fees;
  }
  return { ok: true, fields: { date, channel, label, grossCents: gross.cents, feesCents } };
}
