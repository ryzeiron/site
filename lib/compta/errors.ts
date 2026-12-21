// Erreur de configuration : la migration n'a pas ete lancee

export class ComptaSetupError extends Error {
  constructor() {
    super("Lance la migration drizzle/0023_compta.sql dans Neon");
    this.name = "ComptaSetupError";
  }
}

// 42P01 = undefined_table (Postgres), parfois dans error.cause
export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; cause?: { code?: unknown } | null };
  return e.code === "42P01" || e.cause?.code === "42P01";
}
