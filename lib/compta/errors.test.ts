import test from "node:test";
import assert from "node:assert/strict";
import { isMissingTableError, ComptaSetupError } from "./errors";

test("isMissingTableError reconnait 42P01", () => {
  assert.equal(isMissingTableError({ code: "42P01" }), true);
  assert.equal(isMissingTableError({ cause: { code: "42P01" } }), true);
});

test("isMissingTableError rejette le reste", () => {
  assert.equal(isMissingTableError({ code: "23505" }), false);
  assert.equal(isMissingTableError(null), false);
  assert.equal(isMissingTableError(new Error("x")), false);
});

test("ComptaSetupError a un message francais", () => {
  assert.match(new ComptaSetupError().message, /0023_compta\.sql/);
});
