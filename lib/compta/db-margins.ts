import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  comptaOrderItems,
  comptaPlatformFees,
  comptaPurchaseLines,
  comptaSaleItems,
} from "@/lib/db/schema";
import { carryStockRemoved, mergeOrderItems } from "./card-lines";
import { isMissingTableError, MarginsSetupError } from "./errors";
import type {
  OrderItem,
  OrderItemInput,
  PlatformFeeRule,
  PlatformFeeRuleInput,
  PurchaseLine,
  PurchaseLineInput,
  SaleItem,
  SaleItemInput,
} from "./types";

export type {
  OrderItem,
  OrderItemInput,
  PlatformFeeRule,
  PlatformFeeRuleInput,
  PurchaseLine,
  PurchaseLineInput,
  SaleItem,
  SaleItemInput,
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

// --- Cartes des ventes hors site ---

export function listSaleItems(saleIds: string[]): Promise<SaleItem[]> {
  if (saleIds.length === 0) return Promise.resolve([]);
  return run(() =>
    getDb().select().from(comptaSaleItems).where(inArray(comptaSaleItems.saleId, saleIds)),
  );
}

// Les ids changent ; stockRemoved est reporte (voir carryStockRemoved).
// Retourne les lignes enregistrees.
export function replaceSaleItems(saleId: string, items: SaleItemInput[]): Promise<SaleItem[]> {
  return run(async () => {
    const db = getDb();
    const previous = await db
      .select()
      .from(comptaSaleItems)
      .where(eq(comptaSaleItems.saleId, saleId));
    const remove = db.delete(comptaSaleItems).where(eq(comptaSaleItems.saleId, saleId));
    if (items.length === 0) {
      await remove;
      return [];
    }
    const rows = carryStockRemoved(previous, items).map((i) => ({
      ...i,
      saleId,
      id: crypto.randomUUID(),
    }));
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

export function markSaleItemsStockRemoved(itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return Promise.resolve();
  return run(async () => {
    await getDb()
      .update(comptaSaleItems)
      .set({ stockRemoved: true })
      .where(inArray(comptaSaleItems.id, itemIds));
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
