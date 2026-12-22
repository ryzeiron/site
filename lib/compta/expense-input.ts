// Validation pure des champs d'une depense (formulaire achats)
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "./categories";
import { parseAmountInput } from "./money";
import type { PurchaseLineInput } from "./types";

export const PAYMENT_METHODS = ["Carte", "Espèces", "Virement", "PayPal", "Autre"] as const;
export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;

export type ExpenseFields = {
  date: string;
  supplier: string;
  category: ExpenseCategory;
  amountCents: number;
  paymentMethod: string | null;
  note: string | null;
};

export type ExpenseFieldsResult =
  | { ok: true; fields: ExpenseFields }
  | { ok: false; error: string };

export function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function parseExpenseFields(get: (name: string) => string): ExpenseFieldsResult {
  const date = get("date").trim();
  if (!isValidIsoDate(date)) return { ok: false, error: "Date invalide." };

  const supplier = get("supplier").trim();
  if (!supplier) return { ok: false, error: "Le fournisseur est obligatoire." };
  if (supplier.length > 120) {
    return { ok: false, error: "Le fournisseur ne peut pas dépasser 120 caractères." };
  }

  const category = get("category").trim();
  if (!EXPENSE_CATEGORIES.some((c) => c.key === category)) {
    return { ok: false, error: "Catégorie invalide." };
  }

  const amount = parseAmountInput(get("amount"));
  if (!amount.ok) return { ok: false, error: amount.error };

  const method = get("paymentMethod").trim();
  if (method && !(PAYMENT_METHODS as readonly string[]).includes(method)) {
    return { ok: false, error: "Mode de paiement invalide." };
  }

  const note = get("note").trim();
  if (note.length > 500) {
    return { ok: false, error: "La note ne peut pas dépasser 500 caractères." };
  }

  return {
    ok: true,
    fields: {
      date,
      supplier,
      category: category as ExpenseCategory,
      amountCents: amount.cents,
      paymentMethod: method || null,
      note: note || null,
    },
  };
}

export const MAX_PURCHASE_LINES = 50;
export const MAX_LINE_QUANTITY = 999;
const MAX_UNIT_COST_CENTS = 100_000_000;

export type PurchaseLinesResult =
  | { ok: true; lines: PurchaseLineInput[] }
  | { ok: false; error: string };

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isText = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 200;

// Ligne "reste d'arrondi" d'un lot (meme carte, 1 exemplaire, quelques centimes de plus) :
// elle ne compte pas dans la limite de lignes
function isRemainder(prev: PurchaseLineInput | undefined, line: PurchaseLineInput): boolean {
  if (!prev || line.quantity !== 1) return false;
  if (prev.cardId !== line.cardId || prev.variant !== line.variant) return false;
  const extra = line.unitCostCents - prev.unitCostCents;
  return extra > 0 && extra <= prev.quantity;
}

// Champ "lines" (JSON) du formulaire achats en mode cartes
export function parsePurchaseLines(raw: string): PurchaseLinesResult {
  const invalid = { ok: false, error: "Lignes de cartes invalides." } as const;
  const tooMany = {
    ok: false,
    error: `Pas plus de ${MAX_PURCHASE_LINES} lignes de cartes par dépense.`,
  } as const;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (!Array.isArray(data)) return invalid;
  if (data.length === 0) return { ok: false, error: "Ajoute au moins une carte." };
  if (data.length > MAX_PURCHASE_LINES * 2) return tooMany;

  const lines: PurchaseLineInput[] = [];
  let count = 0;
  let remainder = false;
  for (const item of data) {
    if (!item || typeof item !== "object") return invalid;
    const { cardId, variant, quantity, unitCostCents } = item as Record<string, unknown>;
    if (!isText(cardId) || !isText(variant)) return invalid;
    if (!isInt(quantity, 1, MAX_LINE_QUANTITY)) {
      return { ok: false, error: "Quantité invalide : entre 1 et 999." };
    }
    if (!isInt(unitCostCents, 0, MAX_UNIT_COST_CENTS)) {
      return { ok: false, error: "Coût unitaire invalide." };
    }
    const line = { cardId, variant, quantity, unitCostCents };
    remainder = !remainder && isRemainder(lines[lines.length - 1], line);
    if (!remainder) count += 1;
    lines.push(line);
  }
  return count > MAX_PURCHASE_LINES ? tooMany : { ok: true, lines };
}

// Formulaire complet : en mode cartes (champ "lines"), la categorie est forcee
// et le montant est la somme des lignes
export function parseExpenseForm(
  get: (name: string) => string,
): { ok: true; fields: ExpenseFields; lines: PurchaseLineInput[] | null } | { ok: false; error: string } {
  const raw = get("lines");
  if (!raw) {
    const simple = parseExpenseFields(get);
    return simple.ok ? { ...simple, lines: null } : simple;
  }
  const parsed = parsePurchaseLines(raw);
  if (!parsed.ok) return parsed;
  const total = parsed.lines.reduce((s, l) => s + l.quantity * l.unitCostCents, 0);
  const fields = parseExpenseFields((n) => {
    if (n === "category") return "cartes";
    if (n === "amount") return (total / 100).toFixed(2);
    return get(n);
  });
  return fields.ok ? { ...fields, lines: parsed.lines } : fields;
}

const TYPE_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heic",
};

// Extension et type a stocker, ou null si format non accepte
export function receiptFormat(
  type: string,
  name: string,
): { ext: string; contentType: string } | null {
  const t = type.toLowerCase();
  if (TYPE_EXT[t]) return { ext: TYPE_EXT[t], contentType: t };
  // Certains navigateurs laissent le type vide pour les HEIC
  if (!t) {
    const ext = name.toLowerCase().split(".").pop() ?? "";
    const map: Record<string, string> = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
      webp: "image/webp", heic: "image/heic", heif: "image/heif",
    };
    if (map[ext]) return { ext: TYPE_EXT[map[ext]], contentType: map[ext] };
  }
  return null;
}
