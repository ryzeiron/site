import "server-only";
import { decrementSiteStock } from "@/lib/stock-decrement";
import { revalidatePublicStockCache } from "@/lib/stock";
import { stockToRemove } from "./card-lines";
import { listPlatformFeeRules, listSaleItems, markSaleItemsStockRemoved } from "./db-margins";
import { MarginsSetupError } from "./errors";
import { platformFeeCents } from "./platform-fees";
import { parseSaleItems } from "./sale-form";
import { parseSaleFields } from "./sales-import";
import type { SaleInput, SaleItem, SaleItemInput } from "./types";

export type StockResult = { removed: number; short: number; failed: number };

type SaleRequest =
  | {
      ok: true;
      fields: Omit<SaleInput, "importKey">;
      items: SaleItemInput[] | null; // null : ne pas toucher aux cartes
      removeStock: boolean;
    }
  | { ok: false; error: string; status: number };

// Corps commun a la creation et a la modification ; rien n'est ecrit ici
export async function readSaleRequest(request: Request): Promise<SaleRequest> {
  const fail = (error: string, status = 400) => ({ ok: false, error, status }) as const;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("Requête invalide.");
  }
  const get = (n: string) => String(body?.[n] ?? "");
  const parsed = parseSaleFields(get);
  if (!parsed.ok) return fail(parsed.error);

  let items: SaleItemInput[] | null = null;
  if (body.items !== undefined) {
    const result = parseSaleItems(body.items);
    if (!result.ok) return fail(result.error);
    items = result.items;
    if (items.length > 0) {
      try {
        await listSaleItems(["probe"]);
      } catch (error) {
        if (error instanceof MarginsSetupError) return fail(error.message, 503);
        throw error;
      }
    }
  }

  const fields = { ...parsed.fields };
  // Frais vides : commission du bareme (0 sans la migration 0024)
  if (get("fees").trim() === "") {
    try {
      const rules = await listPlatformFeeRules();
      fields.feesCents = platformFeeCents(rules, fields.channel, fields.date, fields.grossCents);
    } catch (error) {
      if (!(error instanceof MarginsSetupError)) throw error;
    }
  }
  return { ok: true, fields, items, removeStock: body.removeStock === true };
}

// Retire du stock les lignes pas encore retirees, puis les marque. Un echec
// n'annule pas la vente : il est compte et signale.
export async function removeSaleStock(items: SaleItem[]): Promise<StockResult> {
  const result: StockResult = { removed: 0, short: 0, failed: 0 };
  let changed = false;
  for (const group of stockToRemove(items)) {
    try {
      const { short } = await decrementSiteStock(group.cardId, group.variant, group.quantity);
      changed = true;
      result.removed += group.quantity - short;
      result.short += short;
      await markSaleItemsStockRemoved(group.itemIds);
    } catch (error) {
      console.error("compta: retrait du stock impossible", group.cardId, group.variant, error);
      result.failed += 1;
    }
  }
  if (changed) revalidatePublicStockCache();
  return result;
}
