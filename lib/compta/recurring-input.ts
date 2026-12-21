// Validation pure des champs d'un abonnement recurrent
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "./categories";
import { parseAmountInput } from "./money";
import { isValidMonth } from "./periods";

export type RecurringFields = {
  label: string;
  supplier: string;
  category: ExpenseCategory;
  amountCents: number;
  dayOfMonth: number;
  active: boolean;
  startMonth: string;
};

export type RecurringFieldsResult =
  | { ok: true; fields: RecurringFields }
  | { ok: false; error: string };

export function parseRecurringFields(get: (name: string) => string): RecurringFieldsResult {
  const label = get("label").trim();
  if (!label) return { ok: false, error: "Le libellé est obligatoire." };
  if (label.length > 120) {
    return { ok: false, error: "Le libellé ne peut pas dépasser 120 caractères." };
  }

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

  const dayRaw = get("dayOfMonth").trim();
  const dayOfMonth = Number(dayRaw);
  if (!/^\d{1,2}$/.test(dayRaw) || dayOfMonth < 1 || dayOfMonth > 31) {
    return { ok: false, error: "Le jour du mois doit être compris entre 1 et 31." };
  }

  const startMonth = get("startMonth").trim();
  if (!isValidMonth(startMonth)) return { ok: false, error: "Mois de début invalide." };

  const activeRaw = get("active").trim().toLowerCase();
  const active = !["false", "off", "0", "non"].includes(activeRaw);

  return {
    ok: true,
    fields: {
      label,
      supplier,
      category: category as ExpenseCategory,
      amountCents: amount.cents,
      dayOfMonth,
      active,
      startMonth,
    },
  };
}
