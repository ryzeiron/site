// Cartes d'une commande du site, lues dans les metadonnees Stripe (pur)
import { decodeCardItems } from "../stripe-metadata-decode";
import { mergeOrderItems } from "./card-lines";
import type { OrderItemInput } from "./types";

// Une ligne sans prix paye (ou invalide) est ignoree : jamais de prix invente
export function orderItemsFromMetadata(
  metadata: Record<string, string> | null,
): OrderItemInput[] {
  const items: OrderItemInput[] = [];
  for (const [cardId, variant, quantity, unitPriceCents] of decodeCardItems(metadata)) {
    if (!cardId || !variant || !Number.isInteger(quantity) || quantity < 1) continue;
    if (typeof unitPriceCents !== "number" || unitPriceCents < 0) continue;
    items.push({ cardId, variant, quantity, unitPriceCents: Math.round(unitPriceCents) });
  }
  return mergeOrderItems(items);
}
