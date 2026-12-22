// Etat des lignes de cartes du formulaire achats (pur, sans dependance serveur)
import { splitLot } from "./margins";
import type { PurchaseLineInput } from "./types";

export const LOT_TOO_SMALL = "Le total du lot est trop petit pour le nombre de cartes.";

export type FormLine = {
  uid: string;
  cardId: string;
  variant: string;
  quantity: string; // saisie
  cost: string; // saisie, cout unitaire en euros
  extraCost: string | null; // cout de la derniere carte si le lot ne tombe pas juste
  sitePriceCents: number | null;
};

export type SavedLine = PurchaseLineInput & { extraCostCents?: number };

// Nouvelle ligne : uid aleatoire, l'editeur peut etre demonte puis remonte
export function newFormLine(
  card: Pick<FormLine, "cardId" | "variant" | "sitePriceCents">,
): FormLine {
  return { ...card, uid: crypto.randomUUID(), quantity: "1", cost: "", extraCost: null };
}

export function parseQuantity(value: string): number | null {
  const n = /^\d{1,3}$/.test(value.trim()) ? Number(value) : 0;
  return n >= 1 ? n : null;
}

// Contrairement a parseAmountInput, 0 est accepte
export function parseCostInput(value: string): number | null {
  const s = value.replace(/\s/g, "").replace(",", ".");
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

export function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

// Lignes a enregistrer, null si une saisie est invalide
export function toRows(lines: FormLine[]): PurchaseLineInput[] | null {
  const rows: PurchaseLineInput[] = [];
  for (const { cardId, variant, ...line } of lines) {
    const quantity = parseQuantity(line.quantity);
    const cost = parseCostInput(line.cost);
    if (quantity === null || cost === null) return null;
    if (line.extraCost === null || quantity < 2) {
      rows.push({ cardId, variant, quantity, unitCostCents: cost });
      continue;
    }
    const extra = parseCostInput(line.extraCost);
    if (extra === null) return null;
    rows.push(
      { cardId, variant, quantity: quantity - 1, unitCostCents: cost },
      { cardId, variant, quantity: 1, unitCostCents: extra },
    );
  }
  return rows;
}

// Recolle les deux lignes enregistrees d'un reste d'arrondi
export function fromRows(rows: PurchaseLineInput[]): SavedLine[] {
  const rest = [...rows].sort((a, b) => b.quantity - a.quantity);
  const result: SavedLine[] = [];
  while (rest.length > 0) {
    const line = rest.shift()!;
    const i = rest.findIndex((o) => {
      const diff = o.unitCostCents - line.unitCostCents;
      return (
        o.quantity === 1 && o.cardId === line.cardId && o.variant === line.variant &&
        diff > 0 && diff <= line.quantity
      );
    });
    if (i < 0) {
      result.push(line);
      continue;
    }
    const [extra] = rest.splice(i, 1);
    result.push({ ...line, quantity: line.quantity + 1, extraCostCents: extra.unitCostCents });
  }
  return result;
}

export function lotError(totalCents: number, lines: FormLine[]): string | null {
  const units = lines.reduce((s, l) => s + (parseQuantity(l.quantity) ?? 0), 0);
  return totalCents <= 0 || totalCents < units ? LOT_TOO_SMALL : null;
}

// Repartit le total du lot sur les lignes ; null si impossible
export function splitFormLines(totalCents: number, lines: FormLine[]): FormLine[] | null {
  if (lotError(totalCents, lines) || lines.some((l) => parseQuantity(l.quantity) === null)) {
    return null;
  }
  const rows = splitLot(
    totalCents,
    lines.map((l) => ({
      key: l.uid,
      quantity: parseQuantity(l.quantity)!,
      sitePriceCents: l.sitePriceCents,
    })),
  );
  return lines.map((line) => {
    // Une ligne peut revenir en deux parties (la seconde : derniere carte)
    const [first, second] = rows.filter((r) => r.key === line.uid);
    return {
      ...line,
      cost: centsToInput(first.unitCostCents),
      extraCost: second ? centsToInput(second.unitCostCents) : null,
    };
  });
}
