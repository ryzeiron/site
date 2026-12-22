import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSaleTitle, normalizeSearch, searchCards, type SearchEntry, variantLabels } from "./card-search";

const entry = (id: string, name: string, number: string, extra: Partial<SearchEntry> = {}): SearchEntry => ({
  id,
  name,
  number,
  serieName: "Évolutions à Paldea",
  serieCode: "EV02",
  ...extra,
});

const ids = (entries: SearchEntry[], query: string, max = 20) =>
  searchCards(entries, query, max).map((e) => e.id);

test("normalizeSearch ignore accents, casse et apostrophes typographiques", () => {
  assert.equal(normalizeSearch("  Évoli d’Or "), "evoli d'or");
});

test("tous les mots doivent correspondre (nom, numero, serie, code)", () => {
  const entries = [entry("a", "Pikachu", "025/193"), entry("b", "Raichu", "026/193")];
  assert.deepEqual(ids(entries, "pikachu paldea"), ["a"]);
  assert.deepEqual(ids(entries, "ev02 026"), ["b"]);
  assert.deepEqual(ids(entries, "pikachu 151"), []);
  assert.deepEqual(ids(entries, "   "), []);
});

test("le nom modifie et le nom d'origine sont cherchables", () => {
  const entries = [entry("a", "Palkia", "024/073", { overriddenName: "Palkia Légendes" })];
  assert.deepEqual(ids(entries, "legendes"), ["a"]);
  assert.deepEqual(ids(entries, "palkia"), ["a"]);
});

test("numero exact d'abord, sans tenir compte des zeros de tete", () => {
  const entries = [entry("a", "Pikachu", "125/193"), entry("b", "Pikachu", "025/193")];
  assert.deepEqual(ids(entries, "pikachu 25"), ["b", "a"]);
  assert.deepEqual(ids(entries, "025/193"), ["b"]);
});

test("nom exact, puis debut de nom, puis le reste", () => {
  const entries = [
    entry("a", "Dresseur de Mew", "001/193"),
    entry("b", "Mewtwo", "002/193"),
    entry("c", "Mew", "003/193"),
  ];
  assert.deepEqual(ids(entries, "mew"), ["c", "b", "a"]);
});

test("la limite s'applique apres le classement", () => {
  const entries = [entry("a", "Mewtwo", "001/193"), entry("b", "Mew", "002/193")];
  assert.deepEqual(ids(entries, "mew", 1), ["b"]);
});

test("numero sans zeros de tete : 24/73 trouve 024/073", () => {
  const entries = [entry("a", "Palkia", "024/073"), entry("b", "Palkia", "124/173")];
  assert.deepEqual(ids(entries, "palkia 24/73"), ["a"]);
  assert.deepEqual(ids(entries, "24/73"), ["a"]);
  assert.deepEqual(ids(entries, "024/073"), ["a"]);
  assert.deepEqual(ids(entries, "24"), ["a", "b"]);
  assert.deepEqual(ids([entry("c", "Dracaufeu", "TG03/TG30")], "tg3/tg30"), ["c"]);
});

test("cleanSaleTitle garde le nom et le numero", () => {
  const q = cleanSaleTitle("SL3.5 - Palkia reverse 24/73 SL legendes brillantes");
  assert.equal(q, "palkia 24/73");
  assert.equal(cleanSaleTitle("EV02 BLOC EX - Dracaufeu holo stamp"), "dracaufeu");
  assert.equal(cleanSaleTitle("24/73 Palkia"), "24/73 palkia");
  assert.equal(cleanSaleTitle("Lot Évoli 151"), "evoli 151");
  assert.equal(cleanSaleTitle("lot - SL"), "");
});

test("le titre nettoye retrouve la carte", () => {
  const entries = [entry("a", "Palkia", "024/073", { serieName: "Légendes Brillantes" })];
  assert.deepEqual(ids(entries, cleanSaleTitle("SL3.5 - Palkia reverse 24/73 SL legendes brillantes")), ["a"]);
});

test("versions de meme rarete : l'etat est ajoute au libelle", () => {
  assert.deepEqual(
    variantLabels([
      { label: "Holo", condition: "Mint" },
      { label: "Holo", condition: "Played" },
      { label: "Reverse", condition: "Mint" },
      { label: "Promo" },
      { label: "Promo" },
    ]),
    ["Holo (Mint)", "Holo (Played)", "Reverse", "Promo", "Promo"],
  );
});
