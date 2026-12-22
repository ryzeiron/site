import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { analyzeOrderMetadata, orderItemsFromMetadata } from "./order-items";

const meta = (items: unknown) => ({ items: JSON.stringify(items), items_parts: "1" });

test("metadonnees -> lignes avec le prix paye", () => {
  assert.deepEqual(orderItemsFromMetadata(meta([["c1", "normal", 2, 150], ["c2", "reverse", 1, 0]])), [
    { cardId: "c1", variant: "normal", quantity: 2, unitPriceCents: 150 },
    { cardId: "c2", variant: "reverse", quantity: 1, unitPriceCents: 0 },
  ]);
});

test("doublons regroupes au prix moyen pondere", () => {
  assert.deepEqual(orderItemsFromMetadata(meta([["c1", "normal", 1, 100], ["c1", "normal", 3, 200]])), [
    { cardId: "c1", variant: "normal", quantity: 4, unitPriceCents: 175 },
  ]);
});

test("lignes invalides ou sans prix ignorees", () => {
  const items = [
    ["c1", "normal", 0, 100],
    ["c2", "normal", -1, 100],
    ["c3", "normal", 1.5, 100],
    ["c4", "normal", 1],
    ["c5", "normal", 1, null],
    ["c6", "normal", 1, -5],
    ["", "normal", 1, 100],
    ["c7", "", 1, 100],
    "n'importe quoi",
  ];
  assert.deepEqual(orderItemsFromMetadata(meta(items)), []);
});

test("commande sans carte (sleeves seules) ou sans metadonnees", () => {
  assert.deepEqual(orderItemsFromMetadata({ sleeves: '[["s1",1,500]]', sleeves_parts: "1" }), []);
  assert.deepEqual(orderItemsFromMetadata(null), []);
});

test("metadonnees compressees en plusieurs morceaux", () => {
  const items = Array.from({ length: 40 }, (_, i) => [`carte-${i}`, "normal", 1, 100 + i]);
  const b64 = deflateRawSync(Buffer.from(JSON.stringify(items))).toString("base64");
  const half = Math.ceil(b64.length / 2);
  const result = orderItemsFromMetadata({
    items_encoding: "deflate64",
    items_parts: "2",
    items_0: b64.slice(0, half),
    items_1: b64.slice(half),
  });
  assert.equal(result.length, 40);
  assert.deepEqual(result[39], { cardId: "carte-39", variant: "normal", quantity: 1, unitPriceCents: 139 });
});

test("analyse : lignes avec prix, sans prix, sleeves seules, sans detail", () => {
  const counts = (m: Record<string, string> | null) => {
    const { cardLines, unpricedLines } = analyzeOrderMetadata(m);
    return [cardLines, unpricedLines];
  };
  assert.deepEqual(counts(meta([["c1", "normal", 1, 100], ["c2", "normal", 1]])), [1, 1]);
  assert.deepEqual(counts(meta([["c1", "normal", 1]])), [0, 1]);
  assert.deepEqual(counts({ sleeves: '[["s1",1,500]]' }), [0, 0]);
  assert.deepEqual(counts(null), [0, 1]);
  assert.deepEqual(counts({ country: "FR" }), [0, 1]);
});
