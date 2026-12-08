import "server-only";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { cache } from "react";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { siteSettings } from "@/lib/db/schema";
import { isMissingTableError } from "@/lib/rate-limit";

const COOKIE_NAME = "pokedel_admin";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const SESSION_VERSION_KEY = "admin_session_version";

type SessionPayload = { iat: number; v: number };

function getPassword(): string | null {
  return process.env.ADMIN_PASSWORD || null;
}

function sign(password: string, payload: string): string {
  return crypto.createHmac("sha256", password).update(payload).digest("base64url");
}

function parseVersion(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

// Version des sessions admin (site_settings). L'augmenter deconnecte tous les
// appareils. Lue une seule fois par requete grace a cache().
// null = lecture impossible (base en panne) : on refuse l'acces.
const getSessionVersion = cache(async (): Promise<number | null> => {
  try {
    const [row] = await getDb()
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, SESSION_VERSION_KEY))
      .limit(1);
    return row ? parseVersion(row.value) : 1;
  } catch (error) {
    if (isMissingTableError(error)) return 1;
    return null;
  }
});

function readToken(token: string, password: string): SessionPayload | null {
  const [payloadB64, signature] = token.split(".");
  if (!payloadB64 || !signature) return null;

  const expected = Buffer.from(sign(password, payloadB64));
  const received = Buffer.from(signature);
  if (expected.length !== received.length) return null;
  if (!crypto.timingSafeEqual(expected, received)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as Partial<SessionPayload>;
    if (typeof payload.iat !== "number" || typeof payload.v !== "number") {
      return null;
    }
    return { iat: payload.iat, v: payload.v };
  } catch {
    return null;
  }
}

export async function isAdmin(): Promise<boolean> {
  const password = getPassword();
  if (!password) return false;
  const c = await cookies();
  const token = c.get(COOKIE_NAME)?.value;
  if (!token) return false;

  // Signature + expiration d'abord : aucune requete base pour un faux cookie
  const payload = readToken(token, password);
  if (!payload) return false;
  const now = Math.floor(Date.now() / 1000);
  if (payload.iat > now + 60) return false;
  if (now - payload.iat > SESSION_MAX_AGE_SECONDS) return false;

  const version = await getSessionVersion();
  return version !== null && payload.v === version;
}

export async function setAdminCookie() {
  const password = getPassword();
  if (!password) {
    throw new Error(
      "ADMIN_PASSWORD manquante. Ajoute-la dans les variables d'environnement Vercel.",
    );
  }
  const version = await getSessionVersion();
  if (version === null) {
    throw new Error("Impossible de lire la version de session admin.");
  }
  const payloadB64 = Buffer.from(
    JSON.stringify({ iat: Math.floor(Date.now() / 1000), v: version }),
  ).toString("base64url");

  const c = await cookies();
  c.set(COOKIE_NAME, `${payloadB64}.${sign(password, payloadB64)}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearAdminCookie() {
  const c = await cookies();
  c.delete(COOKIE_NAME);
}

// Incremente la version : toutes les sessions existantes deviennent invalides.
export async function revokeAllAdminSessions(): Promise<number> {
  const [row] = await getDb()
    .insert(siteSettings)
    .values({ key: SESSION_VERSION_KEY, value: 2, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: sql`to_jsonb(coalesce(("site_settings"."value" #>> '{}')::int, 1) + 1)`,
        updatedAt: new Date(),
      },
    })
    .returning({ value: siteSettings.value });
  return parseVersion(row?.value);
}

export function checkPassword(submitted: string): boolean {
  const expected = getPassword();
  if (!expected) return false;
  // Hash des deux cotes : comparaison a temps constant sans reveler la longueur
  const a = crypto.createHash("sha256").update(submitted).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
