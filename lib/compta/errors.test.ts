import test from "node:test";
import assert from "node:assert/strict";
import {
  isMissingTableError,
  isUniqueViolation,
  ComptaSetupError,
  MarginsSetupError,
} from "./errors";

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

test("MarginsSetupError est une ComptaSetupError avec le message 0024", () => {
  const error = new MarginsSetupError();
  assert.ok(error instanceof ComptaSetupError);
  assert.equal(error.name, "MarginsSetupError");
  assert.equal(error.message, "Lance la migration drizzle/0024_compta_marges.sql dans Neon");
});

test("isUniqueViolation reconnait 23505, direct ou dans cause", () => {
  assert.equal(isUniqueViolation({ code: "23505" }), true);
  assert.equal(isUniqueViolation({ cause: { code: "23505" } }), true);
  assert.equal(isUniqueViolation({ code: "42P01" }), false);
  assert.equal(isUniqueViolation(null), false);
});
