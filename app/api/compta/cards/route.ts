import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { getSerie } from "@/lib/catalog";
import { searchCards } from "@/lib/compta/card-search";
import { loadPickerCards, toPickerCards } from "@/lib/compta/picker-cards";
import { getAllCards } from "@/lib/custom-cards";
import { getCardNameOverrides } from "@/lib/stock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RESULTS = 20;
const MAX_IDS = 50;
const MAX_QUERY = 100;

// Recherche (?q=) ou relecture de cartes deja choisies (?ids=)
export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const idsParam = params.get("ids");
  const query = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);

  if (idsParam === null && query.length < 2) {
    return NextResponse.json({ cards: [] });
  }

  if (idsParam !== null) {
    const ids = Array.from(new Set(idsParam.split(",").map((id) => id.trim()).filter(Boolean)))
      .slice(0, MAX_IDS);
    return NextResponse.json({ cards: await loadPickerCards(ids) });
  }

  const [all, names] = await Promise.all([getAllCards({ cache: true }), getCardNameOverrides()]);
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
