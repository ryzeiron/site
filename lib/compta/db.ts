import "server-only";
import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  comptaExpenses,
  comptaRecurring,
  comptaSales,
  comptaStripeFees,
  orderAnalytics,
  orders,
} from "@/lib/db/schema";
import type { ExpenseCategory } from "./categories";
import { ComptaSetupError, isMissingTableError } from "./errors";
import { eurosToCents } from "./money";
import { monthRange, shiftMonth } from "./periods";
import { planRecurringExpenses } from "./recurring";
import type {
  ExpenseInput,
  ExpenseRow,
  RecurringExpenseInsert,
  RecurringInput,
  RecurringRow,
  SaleInput,
  SaleRow,
  SiteOrderRow,
} from "./types";

export type {
  ExpenseInput,
  ExpenseRow,
  RecurringExpenseInsert,
  RecurringInput,
  RecurringRow,
  SaleInput,
  SaleRow,
  SiteOrderRow,
} from "./types";

// Table absente => message de migration au lieu d'un crash
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isMissingTableError(error)) throw new ComptaSetupError();
    throw error;
  }
}

// Bornes d'un intervalle de mois inclusifs [from, to]
function dateBounds(from: string, to: string): { startDate: string; endDate: string } {
  return { startDate: `${from}-01`, endDate: `${shiftMonth(to, 1)}-01` };
}

function toExpense(r: typeof comptaExpenses.$inferSelect): ExpenseRow {
  return { ...r, category: r.category as ExpenseCategory };
}
function toRecurring(r: typeof comptaRecurring.$inferSelect): RecurringRow {
  return { ...r, category: r.category as ExpenseCategory };
}
function toSale(r: typeof comptaSales.$inferSelect): SaleRow {
  return { ...r, channel: r.channel as SaleRow["channel"] };
}

// --- Depenses ---

// from/to : mois "YYYY-MM" inclusifs
export function listExpensesBetween(from: string, to: string): Promise<ExpenseRow[]> {
  const { startDate, endDate } = dateBounds(from, to);
  return run(async () => {
    const rows = await getDb()
      .select()
      .from(comptaExpenses)
      .where(and(gte(comptaExpenses.date, startDate), lt(comptaExpenses.date, endDate)))
      .orderBy(desc(comptaExpenses.date), desc(comptaExpenses.createdAt));
    return rows.map(toExpense);
  });
}

export function listExpenses(month: string): Promise<ExpenseRow[]> {
  return listExpensesBetween(month, month);
}

export function createExpense(input: ExpenseInput): Promise<ExpenseRow> {
  return run(async () => {
    const [row] = await getDb()
      .insert(comptaExpenses)
      .values({ ...input, id: crypto.randomUUID() })
      .returning();
    return toExpense(row);
  });
}

export function updateExpense(
  id: string,
  patch: Partial<ExpenseInput>,
): Promise<ExpenseRow | null> {
  return run(async () => {
    const [row] = await getDb()
      .update(comptaExpenses)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(comptaExpenses.id, id))
      .returning();
    return row ? toExpense(row) : null;
  });
}

export function deleteExpense(id: string): Promise<void> {
  return run(async () => {
    await getDb().delete(comptaExpenses).where(eq(comptaExpenses.id, id));
  });
}

// --- Recurrentes ---

export function listRecurring(): Promise<RecurringRow[]> {
  return run(async () => {
    const rows = await getDb()
      .select()
      .from(comptaRecurring)
      .orderBy(asc(comptaRecurring.createdAt));
    return rows.map(toRecurring);
  });
}

export function createRecurring(input: RecurringInput): Promise<RecurringRow> {
  return run(async () => {
    const [row] = await getDb()
      .insert(comptaRecurring)
      .values({ ...input, id: crypto.randomUUID() })
      .returning();
    return toRecurring(row);
  });
}

export function updateRecurring(
  id: string,
  patch: Partial<RecurringInput>,
): Promise<RecurringRow | null> {
  return run(async () => {
    const [row] = await getDb()
      .update(comptaRecurring)
      .set(patch)
      .where(eq(comptaRecurring.id, id))
      .returning();
    return row ? toRecurring(row) : null;
  });
}

// Les depenses deja generees restent (recurring_id sans contrainte FK)
export function deleteRecurring(id: string): Promise<void> {
  return run(async () => {
    await getDb().delete(comptaRecurring).where(eq(comptaRecurring.id, id));
  });
}

// Retourne le nombre de lignes reellement inserees
export function insertRecurringExpenses(rows: RecurringExpenseInsert[]): Promise<number> {
  if (rows.length === 0) return Promise.resolve(0);
  return run(async () => {
    const inserted = await getDb()
      .insert(comptaExpenses)
      .values(
        rows.map((r) => ({
          id: crypto.randomUUID(),
          date: r.date,
          supplier: r.supplier,
          category: r.category,
          amountCents: r.amountCents,
          recurringId: r.recurringId,
          period: r.period,
        })),
      )
      .onConflictDoNothing({ target: [comptaExpenses.recurringId, comptaExpenses.period] })
      .returning({ id: comptaExpenses.id });
    return inserted.length;
  });
}

// Cree les depenses recurrentes manquantes jusqu'a upToMonth (idempotent)
export async function ensureRecurringExpenses(upToMonth: string): Promise<number> {
  const plan = planRecurringExpenses(await listRecurring(), upToMonth);
  return insertRecurringExpenses(plan);
}

// --- Ventes hors site ---

// from/to : mois "YYYY-MM" inclusifs
export function listSalesBetween(from: string, to: string): Promise<SaleRow[]> {
  const { startDate, endDate } = dateBounds(from, to);
  return run(async () => {
    const rows = await getDb()
      .select()
      .from(comptaSales)
      .where(and(gte(comptaSales.date, startDate), lt(comptaSales.date, endDate)))
      .orderBy(desc(comptaSales.date), desc(comptaSales.createdAt));
    return rows.map(toSale);
  });
}

export function listSales(month: string): Promise<SaleRow[]> {
  return listSalesBetween(month, month);
}

export function createSale(input: SaleInput): Promise<SaleRow> {
  return run(async () => {
    const [row] = await getDb()
      .insert(comptaSales)
      .values({ ...input, id: crypto.randomUUID() })
      .returning();
    return toSale(row);
  });
}

export function deleteSale(id: string): Promise<void> {
  return run(async () => {
    await getDb().delete(comptaSales).where(eq(comptaSales.id, id));
  });
}

// Reimport du meme fichier : import_key deja connue => ignoree
export function insertImportedSales(
  rows: SaleInput[],
): Promise<{ inserted: number; skipped: number }> {
  if (rows.length === 0) return Promise.resolve({ inserted: 0, skipped: 0 });
  return run(async () => {
    const inserted = await getDb()
      .insert(comptaSales)
      .values(rows.map((r) => ({ ...r, id: crypto.randomUUID() })))
      .onConflictDoNothing({ target: comptaSales.importKey })
      .returning({ id: comptaSales.id });
    return { inserted: inserted.length, skipped: rows.length - inserted.length };
  });
}

// --- Commandes du site (lecture seule des tables de la boutique) ---

// Filtre sur order_analytics.created_at (instants du mois Paris).
// from/to : mois "YYYY-MM" inclusifs. Ne leve pas ComptaSetupError pour les
// tables de la boutique : elles existent deja.
export async function listSiteOrdersBetween(from: string, to: string): Promise<SiteOrderRow[]> {
  const start = monthRange(from).start;
  const end = monthRange(to).end;
  const rows = await getDb()
    .select({
      orderId: orders.id,
      stripeSessionId: orders.stripeSessionId,
      createdAt: orderAnalytics.createdAt,
      total: orderAnalytics.amountTotalEuros,
      shipping: orderAnalytics.shippingTotalEuros,
      status: orders.status,
      customerName: orders.customerName,
      customerEmail: orders.customerEmail,
    })
    .from(orderAnalytics)
    .innerJoin(orders, eq(orders.id, orderAnalytics.orderId))
    .where(and(gte(orderAnalytics.createdAt, start), lt(orderAnalytics.createdAt, end)))
    .orderBy(asc(orderAnalytics.createdAt));
  return rows.map((r) => ({
    orderId: r.orderId,
    stripeSessionId: r.stripeSessionId,
    createdAt: r.createdAt,
    totalCents: eurosToCents(r.total),
    shippingCents: eurosToCents(r.shipping),
    status: r.status,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
  }));
}

export function listSiteOrders(month: string): Promise<SiteOrderRow[]> {
  return listSiteOrdersBetween(month, month);
}

// --- Frais Stripe (cache) ---

export function getStripeFees(sessionIds: string[]): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return Promise.resolve(new Map());
  return run(async () => {
    const rows = await getDb()
      .select()
      .from(comptaStripeFees)
      .where(inArray(comptaStripeFees.stripeSessionId, sessionIds));
    return new Map(rows.map((r) => [r.stripeSessionId, r.feeCents]));
  });
}

export function saveStripeFee(sessionId: string, feeCents: number): Promise<void> {
  return run(async () => {
    await getDb()
      .insert(comptaStripeFees)
      .values({ stripeSessionId: sessionId, feeCents })
      .onConflictDoUpdate({
        target: comptaStripeFees.stripeSessionId,
        set: { feeCents, fetchedAt: new Date() },
      });
  });
}
