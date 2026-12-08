import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { discordAdminUrl, sendDiscordNotification } from "@/lib/discord";
import { revalidatePublicStockCache } from "@/lib/stock";
import {
  MAX_SALES_FILE_BYTES,
  applySalesLines,
  buildSalesGroups,
  decodeSalesFile,
  isSpreadsheetBinary,
  loadImportedKeys,
  matchSalesLines,
  parseWhatnotSales,
  shortfallWarning,
} from "@/lib/whatnot-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIGRATION_MESSAGE =
  "Table whatnot_sale_imports absente : lance la migration SQL drizzle/0022_whatnot_sale_imports.sql dans Neon.";

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return errorResponse("Non autorisé.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse("Formulaire invalide.");
  }

  const action = String(form.get("action") ?? "preview");
  if (action !== "preview" && action !== "apply") {
    return errorResponse("Action inconnue.");
  }

  const file = form.get("file");
  if (!file || typeof file === "string") return errorResponse("Choisis un fichier CSV.");
  if (file.size === 0) return errorResponse("Le fichier est vide.");
  if (file.size > MAX_SALES_FILE_BYTES) return errorResponse("Fichier trop lourd (5 Mo maximum).");

  const buffer = await file.arrayBuffer();
  if (/\.xlsx?$/i.test(file.name) || isSpreadsheetBinary(buffer)) {
    return errorResponse(
      "Fichier Excel non pris en charge : exporte le fichier en CSV (ou dans Excel : Fichier > Enregistrer sous > CSV).",
    );
  }

  let parsed: ReturnType<typeof parseWhatnotSales>;
  try {
    parsed = parseWhatnotSales(decodeSalesFile(buffer));
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Fichier illisible.");
  }

  try {
    const { matched, unmatched } = await matchSalesLines(parsed.lines);
    const importedKeys = await loadImportedKeys(matched.map((line) => line.lineKey));
    const tableMissing = importedKeys === null;
    const alreadyImported = importedKeys
      ? matched.filter((line) => importedKeys.has(line.lineKey))
      : [];
    const fresh = importedKeys ? matched.filter((line) => !importedKeys.has(line.lineKey)) : matched;

    const common = {
      fileName: file.name,
      columns: parsed.columns,
      totalLines: parsed.lines.length + parsed.cancelled.length + parsed.ignored.length,
      cancelled: parsed.cancelled,
      ignored: parsed.ignored,
      unmatched,
      alreadyImported: alreadyImported.map((line) => ({
        row: line.row,
        label: line.title || line.sku,
        quantity: line.quantity,
      })),
    };

    if (action === "preview") {
      const groups = await buildSalesGroups(fresh);
      const shortfall = groups
        .filter((group) => !group.error)
        .reduce((sum, group) => sum + group.shortfall, 0);
      return NextResponse.json({
        ok: true,
        action,
        tableMissing,
        warning: tableMissing ? MIGRATION_MESSAGE : null,
        shortfallWarning: shortfall > 0 ? shortfallWarning(shortfall) : null,
        groups,
        ...common,
      });
    }

    // action = apply
    if (tableMissing) return errorResponse(MIGRATION_MESSAGE, 409);
    if (fresh.length === 0) {
      return errorResponse("Aucune nouvelle vente à retirer du stock (déjà importée ou introuvable).");
    }

    const { applied, skippedLines } = await applySalesLines(fresh);
    const success = applied.filter((group) => !group.error);
    const failed = applied.filter((group) => group.error);
    if (success.length > 0) revalidatePublicStockCache();

    const units = success.reduce((sum, group) => sum + group.quantity, 0);
    const shortfall = success.reduce((sum, group) => sum + group.shortfall, 0);
    const toCheck = success.filter((group) => group.shortfall > 0);
    // Cartes a verifier en premier dans la liste Discord
    const listed = [...toCheck, ...success.filter((group) => group.shortfall === 0)]
      .slice(0, 12)
      .map(
        (group) =>
          `${group.name} ${group.number} (${group.rarity}) : ${group.currentStock} → ${group.newStock}${
            group.shortfall > 0 ? ` (${shortfallWarning(group.shortfall)})` : ""
          }`,
      );
    if (success.length > listed.length) listed.push(`… et ${success.length - listed.length} autre(s)`);

    await sendDiscordNotification("stock", {
      title:
        shortfall > 0
          ? "Ventes Whatnot retirées du stock - à vérifier"
          : "Ventes Whatnot retirées du stock",
      description: `[Ouvrir l'admin stock](${discordAdminUrl("/admin")})`,
      color: shortfall > 0 ? 0xf59e0b : undefined,
      fields: [
        {
          name: "Résumé",
          value: [
            `${units} carte(s) retirée(s) sur ${success.length} référence(s)`,
            `Fichier : ${file.name}`,
            shortfall > 0 ? shortfallWarning(shortfall) : "",
            alreadyImported.length + skippedLines > 0
              ? `${alreadyImported.length + skippedLines} ligne(s) déjà importée(s), ignorée(s)`
              : "",
            unmatched.length > 0 ? `${unmatched.length} ligne(s) non reconnue(s)` : "",
            parsed.cancelled.length > 0 ? `${parsed.cancelled.length} ligne(s) annulée(s)` : "",
            failed.length > 0 ? `${failed.length} erreur(s) de stock` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        },
        ...(listed.length > 0 ? [{ name: "Cartes", value: listed.join("\n") }] : []),
      ],
    }).catch(() => false);

    return NextResponse.json({
      ok: true,
      action,
      tableMissing: false,
      warning: null,
      shortfallWarning: shortfall > 0 ? shortfallWarning(shortfall) : null,
      groups: applied,
      skippedLines,
      units,
      ...common,
    });
  } catch (error) {
    return errorResponse(
      error instanceof Error ? error.message : "Erreur pendant l'import.",
      500,
    );
  }
}
