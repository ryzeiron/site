import type { Card, Serie } from "../../catalog";

// Collection McDonald's 2026 (France, 24/11/2026) : absente de TCGdex et de Pokepedia,
// donc hors de scripts/sync-mcdo-cards.mjs (qui reecrit mcdo.ts). Pas d'image tant
// qu'aucun scan francais n'existe : la photo se met depuis l'admin.
export const MCDO_2026_SERIE = {
  id: "2026mc",
  blocId: "mcdo",
  code: "McDo 2026",
  name: "Collection McDonald's 2026",
  releaseYear: 2026,
} satisfies Serie;

const NAMES = [
  "Archéduc",
  "Lugulabre",
  "Superdofin",
  "Pikachu",
  "Mimiqui",
  "Lucario",
  "Brutalibré",
  "Tyranocif",
  "Absol",
  "Zoroark",
  "Métalosse",
  "Jirachi",
  "Évoli",
  "Ronflex",
  "Moumouton",
];

export const MCDO_2026_CARDS = NAMES.map((name, i) => ({
  id: `mcdo-2026mc-${i + 1}`,
  serieId: MCDO_2026_SERIE.id,
  name,
  number: `${String(i + 1).padStart(3, "0")}/015`,
  rarity: "Commune",
  condition: "Near Mint",
  language: "FR",
  price: 0.5,
  stock: 0,
})) satisfies Card[];
