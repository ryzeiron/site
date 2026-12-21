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
