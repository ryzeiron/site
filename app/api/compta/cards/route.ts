import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { getSerie, listVariants, type Card } from "@/lib/catalog";
import { searchCards, type PickerCard } from "@/lib/compta/card-search";
import { getAllCards } from "@/lib/custom-cards";
import { applyStockOverrides, getCardNameOverrides } from "@/lib/stock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RESULTS = 20;
const MAX_IDS = 50;

// Prix actuels du site, en lecture seule. Les variantes masquees ne sont
// gardees que pour reafficher des cartes deja choisies.
async function toPickerCards(
  cards: Card[],
  names: Map<string, string>,
  includeHidden: boolean,
): Promise<PickerCard[]> {
  const priced = await applyStockOverrides(cards, { cache: true });
  return priced.map((card) => ({
    cardId: card.id,
    name: names.get(card.id) ?? card.name,
    number: card.number,
    serieName: getSerie(card.serieId)?.name ?? "",
    image: card.variantImages?.base?.image ?? card.image ?? null,
    variants: listVariants(card, { includeHidden }).map(({ key, variant }) => ({
      key,
      label: variant.rarity,
      sitePriceCents: variant.price > 0 ? Math.round(variant.price * 100) : null,
    })),
  }));
}

// Recherche (?q=) ou relecture de cartes deja choisies (?ids=)
export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const idsParam = params.get("ids");
  const query = (params.get("q") ?? "").trim();

  if (idsParam === null && query.length < 2) {
    return NextResponse.json({ cards: [] });
  }

  const [all, names] = await Promise.all([getAllCards({ cache: true }), getCardNameOverrides()]);

  if (idsParam !== null) {
    const ids = Array.from(new Set(idsParam.split(",").map((id) => id.trim()).filter(Boolean)))
      .slice(0, MAX_IDS);
    const byId = new Map(all.map((card) => [card.id, card]));
    const cards = ids.flatMap((id) => byId.get(id) ?? []);
    return NextResponse.json({ cards: await toPickerCards(cards, names, true) });
  }

  const entries = all.map((card) => {
    const serie = getSerie(card.serieId);
    return {
      id: card.id,
      name: card.name,
      overriddenName: names.get(card.id),
      number: card.number,
      serieName: serie?.name,
      serieCode: serie?.code,
      card,
    };
  });
  const cards = searchCards(entries, query, MAX_RESULTS).map((e) => e.card);
  return NextResponse.json({ cards: await toPickerCards(cards, names, false) });
}
