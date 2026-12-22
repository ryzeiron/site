// Recherche de cartes de la compta (pur, sans dependance serveur)

export type PickerVariant = {
  key: string;
  label: string;
  sitePriceCents: number | null;
};

export type PickerCard = {
  cardId: string;
  name: string;
  number: string;
  serieName: string;
  image: string | null;
  variants: PickerVariant[];
};

export type SearchEntry = {
  id: string;
  name: string;
  overriddenName?: string;
  number: string;
  serieName?: string;
  serieCode?: string;
};

export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/’/g, "'")
    .toLowerCase()
    .trim();
}

const stripZeros = (value: string) => value.replace(/^0+(?=\d)/, "");

// "024/073" et "24/73" : meme numero ("TG03/TG30" aussi)
const canonNumber = (value: string) => value.replace(/(^|[a-z/])0+(?=\d)/g, "$1");
const isFraction = (value: string) => /^[a-z]{0,3}\d+\/[a-z]{0,3}\d+$/.test(value);

// Plus le score est haut, plus la carte remonte
function score(entry: SearchEntry, query: string, terms: string[]): number {
  const number = normalizeSearch(entry.number);
  const shortNumber = stripZeros(number.split("/")[0]);
  const names = [entry.overriddenName, entry.name]
    .filter((n): n is string => Boolean(n))
    .map(normalizeSearch);

  let total = 0;
  if (terms.some((t) => canonNumber(t) === canonNumber(number) || stripZeros(t) === shortNumber)) {
    total += 4;
  }
  if (names.includes(query)) total += 3;
  else if (names.some((n) => n.startsWith(terms[0]))) total += 2;
  else if (names.some((n) => n.includes(terms[0]))) total += 1;
  return total;
}

// Tous les mots doivent correspondre ; a score egal l'ordre du catalogue est garde
export function searchCards<T extends SearchEntry>(entries: T[], query: string, max: number): T[] {
  const normalized = normalizeSearch(query);
  const terms = normalized.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  return entries
    .filter((entry) => {
      const text = normalizeSearch(
        [entry.overriddenName, entry.name, entry.number, entry.serieName, entry.serieCode]
          .filter(Boolean)
          .join(" "),
      );
      const number = canonNumber(normalizeSearch(entry.number));
      return terms.every(
        (term) => text.includes(term) || (isFraction(term) && canonNumber(term) === number),
      );
    })
    .map((entry) => ({ entry, score: score(entry, normalized, terms) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((r) => r.entry);
}

const NOISE_WORDS = new Set([
  "reverse", "rev", "holo", "stamp", "stamped", "lot", "bloc", "set", "carte", "cartes", "pokemon",
]);
const SET_CODE = /^[a-z]{1,4}\d{1,2}(\.\d)?[a-z]?$/;

// Libelle de vente -> recherche : nom probable et numero, sans le bruit
export function cleanSaleTitle(title: string): string {
  const words = normalizeSearch(title)
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter((w) => isFraction(w) || /^\d+$/.test(w) || (w.length > 2 && !SET_CODE.test(w)))
    .filter((w) => !NOISE_WORDS.has(w));
  // Ce qui suit le numero est en general le nom de la serie
  const number = words.findIndex(isFraction);
  return (number > 0 ? words.slice(0, number + 1) : words).join(" ");
}

// Deux versions de meme rarete : l'etat les distingue
export function variantLabels(variants: { label: string; condition?: string }[]): string[] {
  return variants.map(({ label, condition }) =>
    condition && variants.filter((v) => v.label === label).length > 1 ? `${label} (${condition})` : label,
  );
}
