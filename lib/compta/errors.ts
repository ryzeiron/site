// Erreur de configuration : la migration n'a pas ete lancee

export class ComptaSetupError extends Error {
  constructor(message = "Lance la migration drizzle/0023_compta.sql dans Neon") {
    super(message);
    this.name = "ComptaSetupError";
  }
}

// Tables marges/cartes absentes : le reste de la compta fonctionne sans
export class MarginsSetupError extends ComptaSetupError {
  constructor() {
    super("Lance la migration drizzle/0024_compta_marges.sql dans Neon");
    this.name = "MarginsSetupError";
  }
}

// 42P01 = undefined_table (Postgres), parfois dans error.cause
export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; cause?: { code?: unknown } | null };
  return e.code === "42P01" || e.cause?.code === "42P01";
}

// 23505 = unique_violation (Postgres), parfois dans error.cause
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; cause?: { code?: unknown } | null };
  return e.code === "23505" || e.cause?.code === "23505";
}
