import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { sendDiscordErrorNotification, sendDiscordNotification } from "@/lib/discord";
import {
  deletePrivateFromR2,
  hasDedicatedBackupBucket,
  isR2PrivateConfigured,
  listPrivateR2Objects,
  uploadPrivateToR2,
} from "@/lib/r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BACKUP_PREFIX = "backups/";
const BACKUPS_TO_KEEP = 8;

// Tables de presence/visites : volumineuses et sans valeur pour une restauration.
const SKIPPED_TABLES = new Set(["active_visitors", "visitor_hourly_stats"]);
// Sans bucket dedie, la sauvegarde part dans le bucket photos (peut-etre public) :
// on exclut aussi les jetons de reinitialisation et on vide les hash de mots de passe.
const SENSITIVE_TABLES = ["password_resets"];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error ?? "Erreur inconnue");
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function backupTables(skipped: Set<string>) {
  return (Object.values(schema) as unknown[])
    .filter((value): value is PgTable => is(value, PgTable))
    .map((table) => ({ name: getTableName(table), table }))
    .filter(({ name }) => !skipped.has(name));
}

// Cle courte pour Discord : date + debut du suffixe, jamais la cle complete.
function maskKey(key: string) {
  const match = /(\d{4}-\d{2}-\d{2})-([0-9a-f]+)/.exec(key);
  return match ? `${match[1]}-${match[2].slice(0, 8)}…` : "…";
}

/**
 * Cron Vercel hebdomadaire : sauvegarde de toute la base sur R2 (JSON gzip).
 * Garde les 8 dernieres sauvegardes. Header requis : Bearer CRON_SECRET.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET manquante." },
      { status: 500 },
    );
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (!isR2PrivateConfigured()) {
      throw new Error("Configuration R2 incomplete (identifiants ou bucket).");
    }

    const dedicatedBucket = hasDedicatedBackupBucket();
    const skippedTables = new Set(SKIPPED_TABLES);
    if (!dedicatedBucket) {
      for (const name of SENSITIVE_TABLES) skippedTables.add(name);
    }

    const db = getDb();
    const data: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};
    const tableErrors: Record<string, string> = {};

    // Une table absente (migration pas encore lancee) n'empeche pas le reste.
    for (const { name, table } of backupTables(skippedTables)) {
      try {
        let rows: unknown[] = await db.select().from(table);
        if (!dedicatedBucket && name === "users") {
          rows = (rows as Record<string, unknown>[]).map((row) => ({
            ...row,
            passwordHash: "",
          }));
        }
        data[name] = rows;
        counts[name] = rows.length;
      } catch (error) {
        tableErrors[name] = errorMessage(error);
      }
    }

    if (Object.keys(data).length === 0) {
      throw new Error("Aucune table n'a pu etre lue.");
    }

    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    // Suffixe aleatoire : le bucket peut etre public, la cle ne doit pas se deviner.
    const key = `${BACKUP_PREFIX}${day}-${randomBytes(16).toString("hex")}.json.gz`;
    const body = gzipSync(
      Buffer.from(
        JSON.stringify({
          createdAt: now.toISOString(),
          skippedTables: [...skippedTables],
          passwordHashesBlanked: !dedicatedBucket,
          tableErrors,
          counts,
          tables: data,
        }),
      ),
    );

    await uploadPrivateToR2({ key, body, contentType: "application/gzip" });

    // Rotation : on ne garde que les plus recentes.
    let deleted = 0;
    let rotationError: string | null = null;
    try {
      const existing = await listPrivateR2Objects(BACKUP_PREFIX);
      const sorted = existing.sort((a, b) => {
        const timeA = a.lastModified?.getTime() ?? 0;
        const timeB = b.lastModified?.getTime() ?? 0;
        return timeB - timeA || b.key.localeCompare(a.key);
      });
      for (const old of sorted.slice(BACKUPS_TO_KEEP)) {
        if (old.key === key) continue;
        await deletePrivateFromR2(old.key);
        deleted += 1;
      }
    } catch (error) {
      rotationError = errorMessage(error);
    }

    const totalRows = Object.values(counts).reduce((sum, n) => sum + n, 0);
    const countsText = Object.entries(counts)
      .map(([name, n]) => `${name} : ${n}`)
      .join("\n");
    const errorsText = Object.entries(tableErrors)
      .map(([name, message]) => `${name} : ${message}`)
      .join("\n");
    const hasProblem = Boolean(errorsText || rotationError || !dedicatedBucket);

    await sendDiscordNotification("backups", {
      title: hasProblem
        ? "Sauvegarde base effectuee (avec avertissements)"
        : "Sauvegarde base effectuee",
      color: hasProblem ? 0xf59e0b : undefined,
      fields: [
        { name: "Taille", value: formatSize(body.length), inline: true },
        { name: "Lignes", value: String(totalRows), inline: true },
        { name: "Anciennes supprimees", value: String(deleted), inline: true },
        { name: "Fichier", value: `\`${maskKey(key)}\``, inline: false },
        ...(dedicatedBucket
          ? []
          : [
              {
                name: "Bucket",
                value:
                  "⚠️ bucket photos (public) — configure R2_BACKUP_BUCKET",
                inline: false,
              },
            ]),
        { name: "Lignes par table", value: countsText, inline: false },
        ...(errorsText
          ? [{ name: "Tables non lues", value: errorsText, inline: false }]
          : []),
        ...(rotationError
          ? [{ name: "Rotation", value: rotationError, inline: false }]
          : []),
      ],
    }).catch(() => false);

    return NextResponse.json({
      ok: true,
      key,
      size: body.length,
      totalRows,
      counts,
      tableErrors,
      deleted,
      rotationError,
    });
  } catch (error) {
    const message = errorMessage(error);
    await sendDiscordErrorNotification({
      title: "Echec de la sauvegarde base",
      message,
      route: "/api/cron/backup",
    }).catch(() => false);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
