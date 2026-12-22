import "server-only";
import { decrementSiteStock } from "@/lib/stock-decrement";
import { revalidatePublicStockCache } from "@/lib/stock";
import { removableStock } from "./card-lines";
import {
  claimSaleStockRemoval,
  listPlatformFeeRules,
  listSaleItems,
  listSaleStockRemovals,
  releaseSaleStockRemoval,
  setSaleShipping,
} from "./db-margins";
import { MarginsSetupError } from "./errors";
import { platformFeeCents } from "./platform-fees";
import { parseCostInput } from "./purchase-form";
import { parseSaleItems } from "./sale-form";
import { parseSaleFields } from "./sales-import";
import type { SaleInput, SaleItem, SaleItemInput } from "./types";

// failed : stock non modifie ; busy : retrait deja en cours ailleurs
export type StockResult = { removed: number; short: number; failed: number; busy: number };

type SaleRequest =
  | {
      ok: true;
      fields: Omit<SaleInput, "importKey">;
      items: SaleItemInput[] | null; // null : ne pas toucher aux cartes
      removeStock: boolean;
      shippingCents: number | null; // null : ne pas toucher au port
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

  let shippingCents: number | null = null;
  if (body.shipping !== undefined) {
    shippingCents = get("shipping").trim() === "" ? 0 : parseCostInput(get("shipping"));
    if (shippingCents === null) return fail("Frais de port invalides.");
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
  return { ok: true, fields, items, removeStock: body.removeStock === true, shippingCents };
}

// Au mieux : la vente est deja enregistree, le port ne sert qu'au pre-remplissage
export async function saveSaleShipping(saleId: string, shippingCents: number | null): Promise<void> {
  if (shippingCents === null) return;
  try {
    await setSaleShipping(saleId, shippingCents);
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) {
      console.error("compta: frais de port non enregistres", saleId, error);
    }
  }
}

// Retire du stock ce qui ne l'a pas encore ete pour cette vente. Un echec
// n'annule pas la vente : il est compte et signale.
export async function removeSaleStock(saleId: string, items: SaleItem[]): Promise<StockResult> {
  const result: StockResult = { removed: 0, short: 0, failed: 0, busy: 0 };
  let groups;
  try {
    groups = removableStock(items, await listSaleStockRemovals([saleId]));
  } catch (error) {
    console.error("compta: lecture du stock retire impossible", saleId, error);
    result.failed = removableStock(items, []).length;
    return result;
  }
  let changed = false;
  for (const { cardId, variant, removed, quantity } of groups) {
    const key = { saleId, cardId, variant };
    let claimed = false;
    try {
      claimed = await claimSaleStockRemoval({ ...key, quantity: removed + quantity }, removed);
      if (!claimed) {
        result.busy += 1;
        continue;
      }
      const { short } = await decrementSiteStock(cardId, variant, quantity);
      changed = true;
      result.removed += quantity - short;
      result.short += short;
    } catch (error) {
      console.error("compta: retrait du stock impossible", cardId, variant, error);
      result.failed += 1;
      if (claimed) {
        await releaseSaleStockRemoval(key, quantity).catch((e) =>
          console.error("compta: annulation du retrait impossible", saleId, cardId, variant, e),
        );
      }
    }
  }
  if (changed) revalidatePublicStockCache();
  return result;
}
