import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSearch, searchCards, type SearchEntry } from "./card-search";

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
