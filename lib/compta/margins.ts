// Lots, prix de revient moyen et marges (pur, sans dependance serveur)
import type { PurchaseLine } from "./types";

export type LotLine = { key: string; quantity: number; sitePriceCents: number | null };
export type LotRow = { key: string; quantity: number; unitCostCents: number };

// Les appelants valident avant : ici on refuse plutot que de produire des NaN
function assertQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Error("Quantité invalide : un entier d'au moins 1 est attendu.");
  }
}

// Repartit le prix d'un lot au prorata (prix du site x quantite). Une carte sans
// prix pese le prix unitaire moyen des cartes qui en ont un (jamais un cout de 0) ;
// parts egales par carte si aucun prix. La somme quantite x cout des lignes vaut toujours le
// total : une ligne non divisible est rendue en deux (la derniere carte prend le reste).
export function splitLot(totalCents: number, lines: LotLine[]): LotRow[] {
  if (lines.length === 0) return [];
  let pricedCents = 0;
  let pricedQuantity = 0;
  for (const l of lines) {
    assertQuantity(l.quantity);
    if (!l.sitePriceCents) continue;
    pricedCents += l.sitePriceCents * l.quantity;
    pricedQuantity += l.quantity;
  }
  // Poids multiplies par pricedQuantity pour rester en nombres entiers
  const weights = lines.map((l) => {
    if (pricedQuantity === 0) return l.quantity;
    return l.quantity * (l.sitePriceCents ? l.sitePriceCents * pricedQuantity : pricedCents);
  });
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => Math.floor((totalCents * w) / weightSum));
  // Reste d'arrondi sur la ligne la plus chere (la premiere en cas d'egalite)
  const top = weights.indexOf(Math.max(...weights));
  shares[top] += totalCents - shares.reduce((a, b) => a + b, 0);

  return lines.flatMap(({ key, quantity }, i) => {
    const unitCostCents = Math.floor(shares[i] / quantity);
    const rest = shares[i] - unitCostCents * quantity;
    if (rest === 0) return [{ key, quantity, unitCostCents }];
    return [
      { key, quantity: quantity - 1, unitCostCents },
      { key, quantity: 1, unitCostCents: unitCostCents + rest },
    ];
  });
}

export type AverageCost = { quantity: number; avgUnitCostCents: number };

const cardKey = (l: { cardId: string; variant: string }) => `${l.cardId}:${l.variant}`;

// Moyenne ponderee de tous les achats, par carte + variante
export function averageCosts(lines: PurchaseLine[]): Map<string, AverageCost> {
  const sums = new Map<string, { quantity: number; totalCents: number }>();
  for (const line of lines) {
    assertQuantity(line.quantity);
    const prev = sums.get(cardKey(line)) ?? { quantity: 0, totalCents: 0 };
    sums.set(cardKey(line), {
      quantity: prev.quantity + line.quantity,
      totalCents: prev.totalCents + line.quantity * line.unitCostCents,
    });
  }
  return new Map(
    [...sums].map(([key, s]) => [
      key,
      { quantity: s.quantity, avgUnitCostCents: Math.round(s.totalCents / s.quantity) },
    ]),
  );
}

export type SoldItem = {
  cardId: string;
  variant: string;
  quantity: number;
  unitPriceCents: number;
  date: string; // YYYY-MM-DD
};

export type MarginRow = {
  key: string;
  cardId: string;
  variant: string;
  soldQuantity: number;
  salesCents: number;
  costCents: number | null; // null : cout inconnu
  marginCents: number | null;
};

export type Margins = {
  rows: MarginRow[];
  totalSalesCents: number; // ventes a cout connu uniquement
  totalCostCents: number;
  marginCents: number;
  unknownCostQuantity: number;
  unknownCostSalesCents: number;
};

// Les ventes a cout inconnu sont comptees a part, jamais avec un cout de 0
export function computeMargins(input: {
  soldItems: SoldItem[];
  costs: Map<string, AverageCost>;
}): Margins {
  const sold = new Map<string, MarginRow>();
  for (const item of input.soldItems) {
    const key = cardKey(item);
    const row = sold.get(key) ?? {
      key,
      cardId: item.cardId,
      variant: item.variant,
      soldQuantity: 0,
      salesCents: 0,
      costCents: null,
      marginCents: null,
    };
    row.soldQuantity += item.quantity;
    row.salesCents += item.quantity * item.unitPriceCents;
    sold.set(key, row);
  }

  const result: Margins = {
    rows: [...sold.values()],
    totalSalesCents: 0,
    totalCostCents: 0,
    marginCents: 0,
    unknownCostQuantity: 0,
    unknownCostSalesCents: 0,
  };
  for (const row of result.rows) {
    const cost = input.costs.get(row.key);
    if (!cost) {
      result.unknownCostQuantity += row.soldQuantity;
      result.unknownCostSalesCents += row.salesCents;
      continue;
    }
    row.costCents = cost.avgUnitCostCents * row.soldQuantity;
    row.marginCents = row.salesCents - row.costCents;
    result.totalSalesCents += row.salesCents;
    result.totalCostCents += row.costCents;
    result.marginCents += row.marginCents;
  }
  return result;
}

// Quantites a deduire du stock : seules les ventes datees du premier achat de la
// carte ou apres (avant, c'est de l'ancien stock jamais saisi)
export function soldSinceFirstPurchase(
  sold: { cardId: string; variant: string; date: string; quantity: number }[],
  firstPurchase: Map<string, string>, // "cardId:variante" -> YYYY-MM-DD
): Map<string, number> {
  const quantities = new Map<string, number>();
  for (const s of sold) {
    const key = cardKey(s);
    const first = firstPurchase.get(key);
    if (first === undefined || s.date < first) continue;
    quantities.set(key, (quantities.get(key) ?? 0) + s.quantity);
  }
  return quantities;
}

// Valeur du stock au prix d'achat : (achete - vendu, jamais negatif) x prix de revient
export function stockValueAtCost(
  purchased: Map<string, AverageCost>,
  soldQty: Map<string, number>,
): number {
  let total = 0;
  for (const [key, { quantity, avgUnitCostCents }] of purchased) {
    total += Math.max(0, quantity - (soldQty.get(key) ?? 0)) * avgUnitCostCents;
  }
  return total;
}

// Aucune vente a cout connu mais des ventes inconnues : pas de faux 0,00 €
export function isMarginUnknown(m: {
  rows: { costCents: number | null }[];
  unknownCostQuantity: number;
  salesWithoutCards: number;
  pendingOrders: number;
  pricelessOrders: number;
}): boolean {
  return (
    m.rows.every((r) => r.costCents === null) &&
    m.unknownCostQuantity + m.salesWithoutCards + m.pendingOrders + m.pricelessOrders > 0
  );
}
