import "server-only";
import { getBloc, getSerie, listVariants, type Card, type Condition } from "./catalog";
import {
  absoluteUrl,
  getInStockCandidates,
  truncate,
  whatnotTitle,
} from "./whatnot-export";

// Export de l'inventaire au format du modele CSV Voggt
// (voggt-products-import-template.csv). Achat immediat uniquement :
// startingPrice vide, instantBuyPrice rempli. Une ligne par carte ET variante.

export const VOGGT_HEADERS = [
  "name",
  "description",
  "quantity",
  "startingPrice",
  "instantBuyPrice",
  "imagesUrls",
  "cardType",
  "cardLanguage",
  "cardCondition",
  "cardGrade",
  "cardGradingService",
] as const;

// Etat du site -> valeur Voggt (le modele montre "mint" : valeurs en minuscules
// avec tirets). Desactivable dans le formulaire si l'import les refuse.
export const SITE_TO_VOGGT_CONDITION: Record<Condition, string> = {
  Mint: "mint",
  "Near Mint": "near-mint",
  Excellent: "excellent",
  Good: "good",
  Played: "played",
};

const LANGUAGE_TO_VOGGT: Record<Card["language"], string> = {
  FR: "french",
  EN: "english-us",
  JP: "japanese",
};

export type VoggtExportOptions = {
  scope: string;
  minPrice: number;
  maxQuantity: number;
  priceAdjustPercent: number;
  withCondition: boolean;
  siteUrl: string;
};

const DESCRIPTION_MAX = 1000;

// Prix Voggt : moins de 1 EUR -> 1 EUR, sinon arrondi a l'euro superieur
// (1,50 -> 2). Un prix rond reste identique (le -0,001 evite 2,0000001 -> 3).
export function voggtPrice(price: number, adjustPercent = 0) {
  const adjusted = price * (1 + adjustPercent / 100);
  return Math.max(1, Math.ceil(adjusted - 0.001));
}

function csvCell(value: string | number) {
  // Le modele Voggt met chaque valeur entre guillemets.
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export async function buildVoggtCsv(options: VoggtExportOptions) {
  return buildVoggtCsvFromCards(await getInStockCandidates(options.scope), options);
}

export function buildVoggtCsvFromCards(cards: Card[], options: VoggtExportOptions) {
  const lines: string[] = [VOGGT_HEADERS.map(csvCell).join(",")];
  let rowCount = 0;
  let unitCount = 0;

  for (const card of cards) {
    const serie = getSerie(card.serieId);
    const bloc = serie ? getBloc(serie.blocId) : undefined;

    for (const { key, variant } of listVariants(card)) {
      if (variant.stock <= 0 || variant.price <= 0) continue;
      if (options.minPrice > 0 && variant.price < options.minPrice) continue;

      const quantity =
        options.maxQuantity > 0 ? Math.min(variant.stock, options.maxQuantity) : variant.stock;
      const price = voggtPrice(variant.price, options.priceAdjustPercent);
      const condition: Condition | undefined = variant.condition ?? card.condition;

      const description = truncate(
        [
          `Carte Pokémon ${card.name} ${card.number}`,
          serie ? `Série : ${serie.name}${serie.code ? ` (${serie.code})` : ""}` : "",
          bloc ? `Bloc : ${bloc.name}` : "",
          `Rareté : ${variant.rarity}`,
          condition ? `État : ${condition}` : "",
          `Langue : ${card.language === "FR" ? "Français" : card.language}`,
          card.description ?? "",
          "Boutique : pokedel62.fr",
          // Reference du site : permet de retrouver la carte apres le live.
          `Réf : ${card.id}:${key}`,
        ]
          .filter(Boolean)
          .join(" | "),
        DESCRIPTION_MAX,
      );

      const images = [
        absoluteUrl(variant.image ?? card.image, options.siteUrl),
        absoluteUrl(variant.imageBack ?? card.imageBack, options.siteUrl),
      ].filter(Boolean);

      const row = [
        whatnotTitle(card, variant),
        description,
        quantity,
        "", // pas d'enchere : achat immediat uniquement
        price,
        images.join("|"),
        "individual-cards",
        LANGUAGE_TO_VOGGT[card.language] ?? "french",
        options.withCondition && condition ? SITE_TO_VOGGT_CONDITION[condition] ?? "" : "",
        "",
        "",
      ];

      lines.push(row.map(csvCell).join(","));
      rowCount += 1;
      unitCount += quantity;
    }
  }

  return { csv: `${lines.join("\n")}\n`, rowCount, unitCount };
}
