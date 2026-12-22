// Types de lignes Compta (purs, sans dependance serveur)
import type { ExpenseCategory, SalesChannel } from "./categories";

export type ExpenseRow = {
  id: string;
  date: string; // YYYY-MM-DD
  supplier: string;
  category: ExpenseCategory;
  amountCents: number;
  paymentMethod: string | null;
  note: string | null;
  receiptUrl: string | null;
  recurringId: string | null;
  period: string | null; // YYYY-MM pour les recurrentes
  createdAt: Date;
  updatedAt: Date;
};
export type ExpenseInput = Omit<ExpenseRow, "id" | "createdAt" | "updatedAt">;

export type RecurringRow = {
  id: string;
  label: string;
  supplier: string;
  category: ExpenseCategory;
  amountCents: number;
  dayOfMonth: number;
  active: boolean;
  startMonth: string; // YYYY-MM
  generatedThrough: string | null; // YYYY-MM, dernier mois deja genere
  createdAt: Date;
};
export type RecurringInput = Omit<RecurringRow, "id" | "createdAt" | "generatedThrough">;

export type SaleRow = {
  id: string;
  date: string;
  channel: Exclude<SalesChannel, "site">;
  label: string;
  grossCents: number;
  feesCents: number;
  importKey: string | null;
  createdAt: Date;
};
export type SaleInput = Omit<SaleRow, "id" | "createdAt">;

export type SiteOrderRow = {
  orderId: string;
  stripeSessionId: string;
  createdAt: Date;
  totalCents: number | null; // null : pas de ligne order_analytics
  shippingCents: number;
  status: string;
  customerName: string | null;
  customerEmail: string | null;
};

export type RecurringExpenseInsert = {
  recurringId: string;
  period: string;
  date: string;
  supplier: string;
  category: ExpenseCategory;
  amountCents: number;
};

// --- Marges (migration 0024) ---

export type PurchaseLine = {
  id: string;
  expenseId: string;
  cardId: string;
  variant: string;
  quantity: number;
  unitCostCents: number;
};
export type PurchaseLineInput = Omit<PurchaseLine, "id" | "expenseId">;

export type OrderItem = {
  stripeSessionId: string;
  cardId: string;
  variant: string;
  quantity: number;
  unitPriceCents: number; // apres remise
};
export type OrderItemInput = Omit<OrderItem, "stripeSessionId">;

export type SaleItem = {
  id: string;
  saleId: string;
  cardId: string;
  variant: string;
  quantity: number;
  unitPriceCents: number;
};
export type SaleItemInput = Omit<SaleItem, "id" | "saleId">;

// Quantite deja retiree du stock du site pour une vente
export type SaleStockRemoval = {
  saleId: string;
  cardId: string;
  variant: string;
  quantity: number;
};

export type PlatformFeeRule = {
  id: string;
  channel: Exclude<SalesChannel, "site">;
  startDate: string; // YYYY-MM-DD
  percentBp: number; // 240 = 2,4 %
  fixedCents: number; // par commande
};
export type PlatformFeeRuleInput = Omit<PlatformFeeRule, "id">;

// Frais de port d'une vente de live ; inGross : compris dans le montant brut
export type SaleShipping = { saleId: string; shippingCents: number; inGross: boolean };

// Commande du site dont les metadonnees ont ete lues
export type OrderCheck = { stripeSessionId: string; cardLines: number; unpricedLines: number };
