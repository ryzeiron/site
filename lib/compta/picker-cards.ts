import "server-only";
import { getSerie, listVariants, type Card } from "@/lib/catalog";
import { getAllCards } from "@/lib/custom-cards";
import { applyStockOverrides, getCardNameOverrides } from "@/lib/stock";
import { variantLabels, type PickerCard } from "./card-search";

// Prix actuels du site, en lecture seule. Les variantes masquees ne sont
// gardees que pour reafficher des cartes deja choisies.
export async function toPickerCards(
  cards: Card[],
  names: Map<string, string>,
  includeHidden: boolean,
): Promise<PickerCard[]> {
  const priced = await applyStockOverrides(cards, { cache: true });
  return priced.map((card) => {
    const variants = listVariants(card, { includeHidden });
    const labels = variantLabels(
      variants.map(({ variant }) => ({
        label: variant.rarity,
        condition: variant.condition ?? card.condition,
      })),
    );
    return {
      cardId: card.id,
      name: names.get(card.id) ?? card.name,
      number: card.number,
      serieName: getSerie(card.serieId)?.name ?? "",
      image: card.variantImages?.base?.image ?? card.image ?? null,
      variants: variants.map(({ key, variant }, i) => ({
        key,
        label: labels[i],
        sitePriceCents: variant.price > 0 ? Math.round(variant.price * 100) : null,
      })),
    };
  });
}

// Cartes deja choisies (les ids inconnus du catalogue sont ignores)
export async function loadPickerCards(ids: string[]): Promise<PickerCard[]> {
  if (ids.length === 0) return [];
  const [all, names] = await Promise.all([getAllCards({ cache: true }), getCardNameOverrides()]);
  const byId = new Map(all.map((card) => [card.id, card]));
  return toPickerCards(Array.from(new Set(ids)).flatMap((id) => byId.get(id) ?? []), names, true);
}
