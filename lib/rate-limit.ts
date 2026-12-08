import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, lt, ne, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "./db/client";
import { adminLoginAttempts } from "./db/schema";

// Limitation par IP basee sur la table admin_login_attempts (colonne scope).
// Aucun timer : tout est calcule au moment d'une vraie requete.

export type RateLimitScope = "admin_login" | "forgot_password" | "ticket";

// Table absente (migration pas encore passee dans Neon) : code Postgres 42P01.
export function isMissingTableError(error: unknown) {
  const codes = [
    (error as { code?: unknown })?.code,
    (error as { cause?: { code?: unknown } })?.cause?.code,
  ];
  return codes.includes("42P01");
}

// IP du client : Vercel remplit x-forwarded-for (1re valeur) et x-real-ip.
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first.slice(0, 100);
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 100);
  return "inconnue";
}

export type RateLimitStatus = {
  // false si la table n'existe pas encore (on ne bloque jamais dans ce cas)
  available: boolean;
  count: number;
  blocked: boolean;
  retryAfterSeconds: number;
};

export async function getRateLimitStatus({
  scope,
  ip,
  limit,
  windowMs,
  failuresOnly = false,
  resetOnSuccess = false,
}: {
  scope: RateLimitScope;
  ip: string;
  limit: number;
  windowMs: number;
  failuresOnly?: boolean;
  // Ne compte que les tentatives apres la derniere reussite de cette IP
  resetOnSuccess?: boolean;
}): Promise<RateLimitStatus> {
  const now = Date.now();
  const conditions = [
    eq(adminLoginAttempts.scope, scope),
    eq(adminLoginAttempts.ip, ip),
    gt(adminLoginAttempts.createdAt, new Date(now - windowMs)),
  ];
  if (failuresOnly) conditions.push(eq(adminLoginAttempts.success, false));
  if (resetOnSuccess) {
    conditions.push(
      sql`${adminLoginAttempts.createdAt} > coalesce((
        select max("created_at") from "admin_login_attempts"
        where "scope" = ${scope} and "ip" = ${ip} and "success" = true
      ), 'epoch'::timestamptz)`,
    );
  }

  try {
    const rows = await getDb()
      .select({ createdAt: adminLoginAttempts.createdAt })
      .from(adminLoginAttempts)
      .where(and(...conditions))
      .orderBy(desc(adminLoginAttempts.createdAt))
      .limit(limit);

    if (rows.length < limit) {
      return { available: true, count: rows.length, blocked: false, retryAfterSeconds: 0 };
    }
    // Fenetre glissante : debloque quand la plus ancienne des `limit` dernieres expire
    const oldest = new Date(rows[limit - 1].createdAt).getTime();
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { available: true, count: rows.length, blocked: true, retryAfterSeconds };
  } catch (error) {
    if (isMissingTableError(error)) {
      return { available: false, count: 0, blocked: false, retryAfterSeconds: 0 };
    }
    throw error;
  }
}

// Enregistre une tentative. Renvoie false si la table n'existe pas encore.
export async function recordAttempt(
  scope: RateLimitScope,
  ip: string,
  success: boolean,
): Promise<boolean> {
  try {
    await getDb()
      .insert(adminLoginAttempts)
      .values({ id: randomUUID(), scope, ip, success });
    return true;
  } catch (error) {
    if (isMissingTableError(error)) return false;
    throw error;
  }
}

// true si cette IP a deja reussi au moins une fois (null si table absente)
export async function hasSucceededBefore(
  scope: RateLimitScope,
  ip: string,
): Promise<boolean | null> {
  try {
    const rows = await getDb()
      .select({ id: adminLoginAttempts.id })
      .from(adminLoginAttempts)
      .where(
        and(
          eq(adminLoginAttempts.scope, scope),
          eq(adminLoginAttempts.ip, ip),
          eq(adminLoginAttempts.success, true),
        ),
      )
      .limit(1);
    return rows.length > 0;
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
}

// Menage des vieilles tentatives (appele lors d'une connexion admin reussie).
// Les reussites admin sont gardees 90 jours pour detecter les nouvelles IP.
export async function cleanupOldAttempts() {
  const now = Date.now();
  try {
    await getDb()
      .delete(adminLoginAttempts)
      .where(
        or(
          and(
            lt(adminLoginAttempts.createdAt, new Date(now - 2 * 86_400_000)),
            or(
              ne(adminLoginAttempts.scope, "admin_login"),
              eq(adminLoginAttempts.success, false),
            ),
          ),
          lt(adminLoginAttempts.createdAt, new Date(now - 90 * 86_400_000)),
        ),
      );
  } catch {
    // best-effort
  }
}

export function retryMinutes(seconds: number) {
  return Math.max(1, Math.ceil(seconds / 60));
}

export function tooManyAttemptsResponse(retryAfterSeconds: number) {
  const minutes = retryMinutes(retryAfterSeconds);
  return NextResponse.json(
    {
      error: `Trop de tentatives. Réessaie dans ${minutes} minute${minutes > 1 ? "s" : ""}.`,
    },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

// Limite simple pour les formulaires publics : compte chaque envoi.
// Renvoie une reponse 429 si bloque, sinon null (et enregistre l'envoi).
// En cas de souci base de donnees, on laisse passer (jamais de blocage a tort).
export async function limitPublicForm(
  request: Request,
  scope: Exclude<RateLimitScope, "admin_login">,
  { limit = 5, windowMs = 60 * 60 * 1000 }: { limit?: number; windowMs?: number } = {},
): Promise<NextResponse | null> {
  try {
    const ip = getClientIp(request);
    const status = await getRateLimitStatus({ scope, ip, limit, windowMs });
    if (status.blocked) return tooManyAttemptsResponse(status.retryAfterSeconds);
    if (status.available) await recordAttempt(scope, ip, true);
    return null;
  } catch {
    return null;
  }
}
