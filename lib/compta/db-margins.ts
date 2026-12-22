import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  comptaExpenses,
  comptaOrderItems,
  comptaOrderItemsChecked,
  comptaPlatformFees,
  comptaPurchaseLines,
  comptaSaleItems,
  comptaSaleShipping,
  comptaSaleStockRemovals,
  comptaSales,
  orderAnalytics,
  orders,
} from "@/lib/db/schema";
import { mergeOrderItems } from "./card-lines";
import { isMissingTableError, MarginsSetupError } from "./errors";
import type {
  OrderCheck,
  OrderItem,
  OrderItemInput,
  PlatformFeeRule,
  PlatformFeeRuleInput,
  PurchaseLine,
  PurchaseLineInput,
  SaleItem,
  SaleItemInput,
  SaleShipping,
  SaleStockRemoval,
} from "./types";

export type {
  OrderCheck,
  OrderItem,
  OrderItemInput,
  PlatformFeeRule,
  PlatformFeeRuleInput,
  PurchaseLine,
  PurchaseLineInput,
  SaleItem,
  SaleItemInput,
  SaleShipping,
  SaleStockRemoval,
} from "./types";

// Table 0024 absente => message de migration au lieu d'un crash
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isMissingTableError(error)) throw new MarginsSetupError();
    throw error;
  }
}

function toRule(r: typeof comptaPlatformFees.$inferSelect): PlatformFeeRule {
  return { ...r, channel: r.channel as PlatformFeeRule["channel"] };
}

// --- Lignes d'achat ---

export function listPurchaseLines(expenseIds: string[]): Promise<PurchaseLine[]> {
  if (expenseIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb()
      .select()
      .from(comptaPurchaseLines)
      .where(inArray(comptaPurchaseLines.expenseId, expenseIds)),
  );
}

export function listAllPurchaseLines(): Promise<PurchaseLine[]> {
  return run(() => getDb().select().from(comptaPurchaseLines));
}

// batch : suppression et insertion dans la meme transaction
export function replacePurchaseLines(
  expenseId: string,
  lines: PurchaseLineInput[],
): Promise<void> {
  return run(async () => {
    const db = getDb();
    const remove = db
      .delete(comptaPurchaseLines)
      .where(eq(comptaPurchaseLines.expenseId, expenseId));
    if (lines.length === 0) {
      await remove;
      return;
    }
    await db.batch([
      remove,
      db
        .insert(comptaPurchaseLines)
        .values(lines.map((l) => ({ ...l, expenseId, id: crypto.randomUUID() }))),
    ]);
  });
}

export function deletePurchaseLines(expenseId: string): Promise<void> {
  return replacePurchaseLines(expenseId, []);
}

// --- Cartes des commandes du site ---

export function listOrderItems(sessionIds: string[]): Promise<OrderItem[]> {
  if (sessionIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb()
      .select()
      .from(comptaOrderItems)
      .where(inArray(comptaOrderItems.stripeSessionId, sessionIds)),
  );
}

// Remplace les lignes de la session ; les doublons sont regroupes
export function saveOrderItems(sessionId: string, items: OrderItemInput[]): Promise<void> {
  return run(async () => {
    const db = getDb();
    const remove = db
      .delete(comptaOrderItems)
      .where(eq(comptaOrderItems.stripeSessionId, sessionId));
    const rows = mergeOrderItems(items).map((i) => ({ ...i, stripeSessionId: sessionId }));
    if (rows.length === 0) {
      await remove;
      return;
    }
    // Deux chargements en meme temps : la contrainte unique ne doit pas lever
    await db.batch([remove, db.insert(comptaOrderItems).values(rows).onConflictDoNothing()]);
  });
}

// --- Commandes deja analysees ---

export function listOrderChecks(sessionIds: string[]): Promise<OrderCheck[]> {
  if (sessionIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb()
      .select()
      .from(comptaOrderItemsChecked)
      .where(inArray(comptaOrderItemsChecked.stripeSessionId, sessionIds)),
  );
}

export function saveOrderCheck(check: OrderCheck): Promise<void> {
  return run(async () => {
    const { cardLines, unpricedLines } = check;
    await getDb()
      .insert(comptaOrderItemsChecked)
      .values(check)
      .onConflictDoUpdate({
        target: comptaOrderItemsChecked.stripeSessionId,
        set: { cardLines, unpricedLines, checkedAt: new Date() },
      });
  });
}

// --- Frais de port des ventes hors site ---

export function listSaleShipping(saleIds: string[]): Promise<SaleShipping[]> {
  if (saleIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb().select().from(comptaSaleShipping).where(inArray(comptaSaleShipping.saleId, saleIds)),
  );
}

// Ventes neuves (import) : une seule insertion
export function insertSaleShipping(rows: SaleShipping[]): Promise<void> {
  if (rows.length === 0) return Promise.resolve();
  return run(async () => {
    await getDb().insert(comptaSaleShipping).values(rows).onConflictDoNothing();
  });
}

// Saisie manuelle : le port saisi est compris dans le montant. Un champ vide
// garde le port seulement note par l'import (hors montant)
export function setSaleShipping(saleId: string, shippingCents: number): Promise<void> {
  return run(async () => {
    const db = getDb();
    if (shippingCents <= 0) {
      await db
        .delete(comptaSaleShipping)
        .where(and(eq(comptaSaleShipping.saleId, saleId), eq(comptaSaleShipping.inGross, true)));
      return;
    }
    await db
      .insert(comptaSaleShipping)
      .values({ saleId, shippingCents, inGross: true })
      .onConflictDoUpdate({
        target: comptaSaleShipping.saleId,
        set: { shippingCents, inGross: true },
      });
  });
}

export function deleteSaleShipping(saleId: string): Promise<void> {
  return run(async () => {
    await getDb().delete(comptaSaleShipping).where(eq(comptaSaleShipping.saleId, saleId));
  });
}

// --- Cartes des ventes hors site ---

export function listSaleItems(saleIds: string[]): Promise<SaleItem[]> {
  if (saleIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb().select().from(comptaSaleItems).where(inArray(comptaSaleItems.saleId, saleIds)),
  );
}

// Les ids changent. Retourne les lignes enregistrees.
export function replaceSaleItems(saleId: string, items: SaleItemInput[]): Promise<SaleItem[]> {
  return run(async () => {
    const db = getDb();
    const remove = db.delete(comptaSaleItems).where(eq(comptaSaleItems.saleId, saleId));
    if (items.length === 0) {
      await remove;
      return [];
    }
    const rows = items.map((i) => ({ ...i, saleId, id: crypto.randomUUID() }));
    const [, inserted] = await db.batch([
      remove,
      db.insert(comptaSaleItems).values(rows).returning(),
    ]);
    return inserted;
  });
}

// Ventes neuves (import) : une seule insertion, rien a remplacer
export function insertSaleItems(items: (SaleItemInput & { saleId: string })[]): Promise<void> {
  if (items.length === 0) return Promise.resolve();
  return run(async () => {
    await getDb()
      .insert(comptaSaleItems)
      .values(items.map((i) => ({ ...i, id: crypto.randomUUID() })));
  });
}

// --- Ventes a ce jour (valeur du stock) ---

// Date de la depense du premier achat, cle "cardId:variante"
export function listFirstPurchaseDates(): Promise<Map<string, string>> {
  return run(async () => {
    const rows = await getDb()
      .select({
        cardId: comptaPurchaseLines.cardId,
        variant: comptaPurchaseLines.variant,
        date: sql<string>`min(${comptaExpenses.date})::text`,
      })
      .from(comptaPurchaseLines)
      .innerJoin(comptaExpenses, eq(comptaExpenses.id, comptaPurchaseLines.expenseId))
      .groupBy(comptaPurchaseLines.cardId, comptaPurchaseLines.variant);
    return new Map(rows.map((r) => [`${r.cardId}:${r.variant}`, r.date]));
  });
}

export type DatedQuantity = { cardId: string; variant: string; date: string; quantity: number };

// Quantites vendues par carte, variante et jour (Paris). Sans les commandes remboursees.
export function listSoldQuantities(): Promise<DatedQuantity[]> {
  return run(async () => {
    const db = getDb();
    // une ligne par session : stripe_session_id n'est pas unique dans orders
    const at = sql`min(coalesce(${orderAnalytics.createdAt}, ${orders.createdAt}))`;
    const sessions = db
      .select({
        sessionId: orders.stripeSessionId,
        date: sql<string>`to_char(${at} at time zone 'Europe/Paris', 'YYYY-MM-DD')`.as("date"),
        refunded: sql<boolean>`bool_or(${orders.status} = 'refunded')`.as("refunded"),
      })
      .from(orders)
      .leftJoin(orderAnalytics, eq(orders.id, orderAnalytics.orderId))
      .groupBy(orders.stripeSessionId)
      .as("sessions");
    const [site, live] = await Promise.all([
      db
        .select({
          cardId: comptaOrderItems.cardId,
          variant: comptaOrderItems.variant,
          date: sessions.date,
          quantity: sql<number>`sum(${comptaOrderItems.quantity})::int`,
        })
        .from(comptaOrderItems)
        .innerJoin(sessions, eq(sessions.sessionId, comptaOrderItems.stripeSessionId))
        .where(eq(sessions.refunded, false))
        .groupBy(comptaOrderItems.cardId, comptaOrderItems.variant, sessions.date),
      db
        .select({
          cardId: comptaSaleItems.cardId,
          variant: comptaSaleItems.variant,
          date: comptaSales.date,
          quantity: sql<number>`sum(${comptaSaleItems.quantity})::int`,
        })
        .from(comptaSaleItems)
        // pas de lignes orphelines d'une vente supprimee
        .innerJoin(comptaSales, eq(comptaSales.id, comptaSaleItems.saleId))
        .groupBy(comptaSaleItems.cardId, comptaSaleItems.variant, comptaSales.date),
    ]);
    return [...site, ...live];
  });
}

// --- Stock du site deja retire ---

export function listSaleStockRemovals(saleIds: string[]): Promise<SaleStockRemoval[]> {
  if (saleIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb()
      .select()
      .from(comptaSaleStockRemovals)
      .where(inArray(comptaSaleStockRemovals.saleId, saleIds)),
  );
}

const removalOf = (r: Omit<SaleStockRemoval, "quantity">) =>
  and(
    eq(comptaSaleStockRemovals.saleId, r.saleId),
    eq(comptaSaleStockRemovals.cardId, r.cardId),
    eq(comptaSaleStockRemovals.variant, r.variant),
  );

// Reserve le retrait AVANT de toucher au stock : n'ecrit que si la quantite
// retiree vaut toujours "previous" (sinon un autre enregistrement est passe)
export function claimSaleStockRemoval(
  claim: SaleStockRemoval,
  previous: number,
): Promise<boolean> {
  return run(async () => {
    const rows = await getDb()
      .insert(comptaSaleStockRemovals)
      .values(claim)
      .onConflictDoUpdate({
        target: [
          comptaSaleStockRemovals.saleId,
          comptaSaleStockRemovals.cardId,
          comptaSaleStockRemovals.variant,
        ],
        set: { quantity: claim.quantity },
        setWhere: eq(comptaSaleStockRemovals.quantity, previous),
      })
      .returning();
    return rows.length > 0;
  });
}

// Stock non modifie : on rend ce qui etait reserve
export function releaseSaleStockRemoval(
  removal: Omit<SaleStockRemoval, "quantity">,
  quantity: number,
): Promise<void> {
  return run(async () => {
    await getDb()
      .update(comptaSaleStockRemovals)
      .set({ quantity: sql`${comptaSaleStockRemovals.quantity} - ${quantity}` })
      .where(removalOf(removal));
  });
}

// Uniquement avec la vente : le stock n'est jamais remis
export function deleteSaleStockRemovals(saleId: string): Promise<void> {
  return run(async () => {
    await getDb()
      .delete(comptaSaleStockRemovals)
      .where(eq(comptaSaleStockRemovals.saleId, saleId));
  });
}

// --- Commissions des plateformes ---

export function listPlatformFeeRules(): Promise<PlatformFeeRule[]> {
  return run(async () => {
    const rows = await getDb()
      .select()
      .from(comptaPlatformFees)
      .orderBy(asc(comptaPlatformFees.channel), asc(comptaPlatformFees.startDate));
    return rows.map(toRule);
  });
}

export function createPlatformFeeRule(input: PlatformFeeRuleInput): Promise<PlatformFeeRule> {
  return run(async () => {
    const [row] = await getDb()
      .insert(comptaPlatformFees)
      .values({ ...input, id: crypto.randomUUID() })
      .returning();
    return toRule(row);
  });
}

export function updatePlatformFeeRule(
  id: string,
  patch: Partial<PlatformFeeRuleInput>,
): Promise<PlatformFeeRule | null> {
  return run(async () => {
    const [row] = await getDb()
      .update(comptaPlatformFees)
      .set(patch)
      .where(eq(comptaPlatformFees.id, id))
      .returning();
    return row ? toRule(row) : null;
  });
}

export function deletePlatformFeeRule(id: string): Promise<void> {
  return run(async () => {
    await getDb().delete(comptaPlatformFees).where(eq(comptaPlatformFees.id, id));
  });
}
