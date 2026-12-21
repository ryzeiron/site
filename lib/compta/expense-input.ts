// Validation pure des champs d'une depense (formulaire achats)
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "./categories";
import { parseAmountInput } from "./money";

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
