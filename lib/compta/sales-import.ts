// Correspondance des colonnes d'un fichier de ventes de live (pur, sans serveur)
import { createHash } from "node:crypto";
import { parseAmountInput } from "./money";
import type { SalesChannel } from "./categories";

export type ImportedSale = {
  date: string; // YYYY-MM-DD ("" si le fichier n'a pas de date et aucune date par defaut)
  label: string;
  grossCents: number;
  feesCents: number;
  importKey: string;
};
export type IgnoredLine = { line: number; reason: string };

const DATE = ["date", "order date", "date de commande", "created at"];
const AMOUNT = ["total", "price", "prix", "amount", "montant", "sold price", "prix de vente"];
const FEES = ["fee", "fees", "frais", "commission"];
const LABEL = ["title", "titre", "product", "produit", "item", "name", "nom"];
const ORDER = ["order id", "order number", "numero de commande", "n de commande", "id commande"];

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

function findColumn(headers: string[], names: string[]): number {
  for (const name of names) {
    const i = headers.indexOf(name);
    if (i >= 0) return i;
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

  const dateCol = findColumn(headers, DATE);
  const amountCol = findColumn(headers, AMOUNT);
  const feesCol = findColumn(headers, FEES);
  const labelCol = findColumn(headers, LABEL);
  const orderCol = findColumn(headers, ORDER);
  const statusText: number[] = [];
  const statusFlag: number[] = [];
  headers.forEach((h, i) => {
    if (/\b(status|statut)\b/.test(h)) statusText.push(i);
    else if (/(cancel|annul|refund|rembours)/.test(h)) statusFlag.push(i);
  });

  const seen = new Map<string, number>();
  for (let r = headerAt + 1; r < rows.length; r += 1) {
    const cells = rows[r];
    if (!cells.some((c) => c.trim() !== "")) continue;
    const line = r + 1;

    if (isCancelled(cells, statusText, statusFlag)) {
      ignored.push({ line, reason: "Annulée" });
      continue;
    }
    const gross = parseMoney(cells[amountCol] ?? "", false);
    if (gross === "ambigu") {
      ignored.push({ line, reason: "Montant ambigu" });
      continue;
    }
    if (gross === null) {
      ignored.push({ line, reason: "Montant illisible" });
      continue;
    }
    let fees = 0;
    if (feesCol >= 0 && (cells[feesCol] ?? "").trim() !== "") {
      const f = parseMoney(cells[feesCol], true);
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
    sales.push({
      date,
      label,
      grossCents: gross,
      feesCents: fees,
      importKey: n === 1 ? base : `${base}#${n}`,
    });
  }
  return { sales, ignored, hasDateColumn: dateCol >= 0 };
}

export type ParsedSaleFields =
  | { ok: true; fields: Omit<ImportedSale, "importKey"> & { channel: Exclude<SalesChannel, "site"> } }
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
