import assert from "node:assert/strict";
import { test } from "node:test";
import { fitWithin } from "./image-size";

test("petite image inchangee", () => {
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
});
test("paysage reduit sur la largeur", () => {
  assert.deepEqual(fitWithin(4000, 3000, 1600), { width: 1600, height: 1200 });
});
test("portrait reduit sur la hauteur", () => {
  assert.deepEqual(fitWithin(3000, 4000, 1600), { width: 1200, height: 1600 });
});
