// Cartes d'une commande du site, lues dans les metadonnees Stripe (pur)
import { decodeCardItems, decodeCompactMetadata } from "../stripe-metadata-decode";
import { mergeOrderItems } from "./card-lines";
import type { OrderItemInput } from "./types";

// cardLines : lignes de cartes avec prix ; unpricedLines : lignes sans prix
// utilisable (1 si la commande n'a aucun detail, ni carte ni sleeve)
export function analyzeOrderMetadata(metadata: Record<string, string> | null): {
  items: OrderItemInput[];
  cardLines: number;
  unpricedLines: number;
} {
  const items: OrderItemInput[] = [];
  const decoded = decodeCardItems(metadata);
  for (const [cardId, variant, quantity, unitPriceCents] of decoded) {
    if (!cardId || !variant || !Number.isInteger(quantity) || quantity < 1) continue;
    if (typeof unitPriceCents !== "number" || unitPriceCents < 0) continue;
    items.push({ cardId, variant, quantity, unitPriceCents: Math.round(unitPriceCents) });
  }
  const noDetail = decoded.length === 0 && decodeCompactMetadata(metadata, "sleeves").length === 0;
  return {
    items: mergeOrderItems(items),
    cardLines: items.length,
    unpricedLines: noDetail ? 1 : decoded.length - items.length,
  };
}

// Une ligne sans prix paye (ou invalide) est ignoree : jamais de prix invente
export function orderItemsFromMetadata(
  metadata: Record<string, string> | null,
): OrderItemInput[] {
  return analyzeOrderMetadata(metadata).items;
}
