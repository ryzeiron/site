// Regroupements de lignes de cartes (pur, sans dependance serveur)
import type { OrderItemInput } from "./types";

const lineKey = (l: { cardId: string; variant: string }) => `${l.cardId}:${l.variant}`;

// Une seule ligne par carte + variante (contrainte unique) : prix moyen pondere
export function mergeOrderItems(items: OrderItemInput[]): OrderItemInput[] {
  const merged = new Map<string, { item: OrderItemInput; totalCents: number }>();
  for (const item of items) {
    const prev = merged.get(lineKey(item));
    const totalCents = (prev?.totalCents ?? 0) + item.quantity * item.unitPriceCents;
    const quantity = (prev?.item.quantity ?? 0) + item.quantity;
    merged.set(lineKey(item), {
      item: { ...item, quantity, unitPriceCents: Math.round(totalCents / quantity) },
      totalCents,
    });
  }
  return [...merged.values()].map((m) => m.item);
}

// Ce qu'il reste a retirer du stock du site, par carte + variante : quantite
// de la vente moins ce qui a deja ete retire (jamais negatif)
export function removableStock(
  items: { cardId: string; variant: string; quantity: number }[],
  removals: { cardId: string; variant: string; quantity: number }[],
): { cardId: string; variant: string; removed: number; quantity: number }[] {
  const totals = new Map<string, { cardId: string; variant: string; total: number }>();
  for (const { cardId, variant, quantity } of items) {
    const key = lineKey({ cardId, variant });
    const prev = totals.get(key)?.total ?? 0;
    totals.set(key, { cardId, variant, total: prev + quantity });
  }
  const done = new Map(removals.map((r) => [lineKey(r), r.quantity]));
  return [...totals].flatMap(([key, { cardId, variant, total }]) => {
    const removed = done.get(key) ?? 0;
    return total > removed ? [{ cardId, variant, removed, quantity: total - removed }] : [];
  });
}
