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

// Les tentatives sont enregistrees AVANT d'etre verifiees, puis comptees
// (celle qui vient d'etre enregistree incluse) : des requetes envoyees en
// parallele se voient toutes et ne peuvent pas contourner la limite.

// Enregistre une tentative et renvoie son id. Leve une erreur si la base
// est indisponible ou si la table n'existe pas encore (isMissingTableError).
export async function insertAttempt(
  scope: RateLimitScope,
  ip: string,
  success: boolean,
): Promise<string> {
  const id = randomUUID();
  await getDb().insert(adminLoginAttempts).values({ id, scope, ip, success });
  // Menage opportuniste (1 fois sur 50) : pas de timer, la table reste petite
  // meme sans connexion admin.
  if (Math.random() < 1 / 50) await cleanupOldAttempts();
  return id;
}

export type AttemptCheck = {
  // Nombre de tentatives dans la fenetre, la tentative courante incluse
  // (plafonne a limit + 1)
  count: number;
  // true si count > limit : la tentative courante est refusee (et supprimee)
  blocked: boolean;
  // Delai avant qu'une nouvelle tentative soit acceptee (0 si pas concerne)
  retryAfterSeconds: number;
};

// Compte les tentatives recentes de cette IP, y compris `attemptId` qui
// vient d'etre enregistree. Si la limite est depassee, la tentative courante
// est supprimee (best-effort) pour ne pas prolonger le blocage indefiniment.
export async function checkRecordedAttempt({
  scope,
  ip,
  attemptId,
  limit,
  windowMs,
  failuresOnly = false,
  resetOnSuccess = false,
}: {
  scope: RateLimitScope;
  ip: string;
  attemptId: string;
  limit: number;
  windowMs: number;
  failuresOnly?: boolean;
  // Ne compte que les tentatives apres la derniere reussite de cette IP
  resetOnSuccess?: boolean;
}): Promise<AttemptCheck> {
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

  const rows = await getDb()
    .select({ id: adminLoginAttempts.id, createdAt: adminLoginAttempts.createdAt })
    .from(adminLoginAttempts)
    .where(and(...conditions))
    .orderBy(desc(adminLoginAttempts.createdAt))
    .limit(limit + 1);

  const count = rows.length;
  const blocked = count > limit;
  if (blocked) await deleteAttempt(attemptId);

  // Fenetre glissante : une nouvelle tentative sera acceptee quand la plus
  // ancienne des `limit` dernieres tentatives conservees expirera.
  const kept = blocked ? rows.filter((row) => row.id !== attemptId) : rows;
  let retryAfterSeconds = 0;
  if (kept.length >= limit) {
    const oldest = new Date(kept[limit - 1].createdAt).getTime();
    retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
  } else if (blocked) {
    retryAfterSeconds = Math.ceil(windowMs / 1000);
  }
  return { count, blocked, retryAfterSeconds };
}

// Supprime une tentative (best-effort)
export async function deleteAttempt(id: string) {
  try {
    await getDb().delete(adminLoginAttempts).where(eq(adminLoginAttempts.id, id));
  } catch {
    // ignore
  }
}

// Marque une tentative deja enregistree comme reussie
export async function markAttemptSucceeded(id: string) {
  await getDb()
    .update(adminLoginAttempts)
    .set({ success: true })
    .where(eq(adminLoginAttempts.id, id));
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

// Menage des vieilles tentatives (connexion admin reussie, et 1 insertion
// sur 50).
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
// Renvoie une reponse 429 si bloque (envoi non compte), sinon null (envoi compte).
// En cas de souci base de donnees, on laisse passer (jamais de blocage a tort).
export async function limitPublicForm(
  request: Request,
  scope: Exclude<RateLimitScope, "admin_login">,
  { limit = 5, windowMs = 60 * 60 * 1000 }: { limit?: number; windowMs?: number } = {},
): Promise<NextResponse | null> {
  try {
    const ip = getClientIp(request);
    // Enregistre d'abord, compte ensuite (resiste aux requetes paralleles)
    const attemptId = await insertAttempt(scope, ip, true);
    const check = await checkRecordedAttempt({ scope, ip, attemptId, limit, windowMs });
    if (check.blocked) return tooManyAttemptsResponse(check.retryAfterSeconds);
    return null;
  } catch {
    return null;
  }
}
