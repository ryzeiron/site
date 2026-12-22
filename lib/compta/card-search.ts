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

// Plus le score est haut, plus la carte remonte
function score(entry: SearchEntry, query: string, terms: string[]): number {
  const number = normalizeSearch(entry.number);
  const shortNumber = stripZeros(number.split("/")[0]);
  const names = [entry.overriddenName, entry.name]
    .filter((n): n is string => Boolean(n))
    .map(normalizeSearch);

  let total = 0;
  if (terms.some((t) => t === number || stripZeros(t) === shortNumber)) total += 4;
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
      return terms.every((term) => text.includes(term));
    })
    .map((entry) => ({ entry, score: score(entry, normalized, terms) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((r) => r.entry);
}
