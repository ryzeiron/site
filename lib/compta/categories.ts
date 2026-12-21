// Categories de depenses et canaux de vente

export const EXPENSE_CATEGORIES = [
  { key: "cartes", label: "Cartes et lots" },
  { key: "scelle", label: "Boosters et produits scellés" },
  { key: "fournitures", label: "Sleeves et fournitures" },
  { key: "envois", label: "Envois et emballages" },
  { key: "abonnements", label: "Abonnements et outils" },
  { key: "plateformes", label: "Frais de plateformes" },
  { key: "autre", label: "Autre" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["key"];

export const SALES_CHANNELS = [
  { key: "site", label: "Site" },
  { key: "whatnot", label: "Whatnot" },
  { key: "voggt", label: "Voggt" },
  { key: "autre", label: "Autre" },
] as const;

export type SalesChannel = (typeof SALES_CHANNELS)[number]["key"];

export function categoryLabel(key: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

export function channelLabel(key: string): string {
  return SALES_CHANNELS.find((c) => c.key === key)?.label ?? key;
}
