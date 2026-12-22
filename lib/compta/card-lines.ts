// Regroupements de lignes de cartes (pur, sans dependance serveur)
import type { OrderItemInput, SaleItemInput } from "./types";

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

// Remplacement des lignes d'une vente : ce qui est deja retire du stock reste
// marque, pour ne jamais retirer deux fois. Une quantite augmentee est separee.
export function carryStockRemoved(
  previous: (SaleItemInput & { stockRemoved: boolean })[],
  next: SaleItemInput[],
): (SaleItemInput & { stockRemoved: boolean })[] {
  const removed = new Map<string, number>();
  for (const p of previous) {
    if (p.stockRemoved) removed.set(lineKey(p), (removed.get(lineKey(p)) ?? 0) + p.quantity);
  }
  return next.flatMap((line) => {
    const already = Math.min(line.quantity, removed.get(lineKey(line)) ?? 0);
    if (already === 0) return [{ ...line, stockRemoved: false }];
    removed.set(lineKey(line), removed.get(lineKey(line))! - already);
    const rows = [{ ...line, quantity: already, stockRemoved: true }];
    if (line.quantity > already) {
      rows.push({ ...line, quantity: line.quantity - already, stockRemoved: false });
    }
    return rows;
  });
}

// Ce qu'il reste a retirer du stock du site, par carte + variante
export function stockToRemove(
  items: { id: string; cardId: string; variant: string; quantity: number; stockRemoved: boolean }[],
): { cardId: string; variant: string; quantity: number; itemIds: string[] }[] {
  const groups = new Map<string, { cardId: string; variant: string; quantity: number; itemIds: string[] }>();
  for (const { id, cardId, variant, quantity, stockRemoved } of items) {
    if (stockRemoved) continue;
    const key = lineKey({ cardId, variant });
    const group = groups.get(key) ?? { cardId, variant, quantity: 0, itemIds: [] };
    group.quantity += quantity;
    group.itemIds.push(id);
    groups.set(key, group);
  }
  return [...groups.values()];
}
