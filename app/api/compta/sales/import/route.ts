import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { insertImportedSales } from "@/lib/compta/db";
import { insertSaleItems, listPlatformFeeRules } from "@/lib/compta/db-margins";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import { applyPlatformFees, mapSalesRows, parseSaleDate } from "@/lib/compta/sales-import";
import { decodeSalesFile, isSpreadsheetBinary, MAX_SALES_FILE_BYTES, parseCsv } from "@/lib/whatnot-sales";

export const runtime = "nodejs";

const MAX_ROWS = 5000;
const NO_CARDS = "Cartes non reliées : lance la migration drizzle/0024_compta_marges.sql dans Neon";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// action=preview : apercu sans ecriture ; action=apply : insertion (les lignes deja importees sont ignorees)
export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Requête invalide.");
  }
  const action = form.get("action");
  const channel = form.get("channel");
  if (action !== "preview" && action !== "apply") return fail("Action invalide.");
  if (channel !== "whatnot" && channel !== "voggt" && channel !== "autre") return fail("Canal invalide.");

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choisis un fichier CSV.");
  if (file.size > MAX_SALES_FILE_BYTES) return fail("Fichier trop lourd (5 Mo maximum).");
  const buffer = await file.arrayBuffer();
  if (isSpreadsheetBinary(buffer)) {
    return fail("Ce fichier est un classeur Excel. Enregistre-le au format CSV puis réessaie.");
  }

  const rows = parseCsv(decodeSalesFile(buffer)).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return fail("Le fichier est vide.");
  if (rows.length > MAX_ROWS + 1) return fail(`Fichier trop long (${MAX_ROWS} lignes maximum).`);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  const rawDate = String(form.get("defaultDate") ?? "").trim();
  let defaultDate = today;
  if (rawDate !== "") {
    // vraie date calendaire AAAA-MM-JJ uniquement
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? parseSaleDate(rawDate) : null;
    if (!parsed) return fail("Date des ventes invalide.");
    defaultDate = parsed;
  }
  const mapped = mapSalesRows(rows, channel, { defaultDate });
  const { ignored, hasDateColumn } = mapped;

  // Sans la migration 0024 : import quand meme, sans cartes ni bareme
  let rules: Awaited<ReturnType<typeof listPlatformFeeRules>> = [];
  let marginsReady = true;
  try {
    rules = await listPlatformFeeRules();
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
    marginsReady = false;
  }
  const sales = applyPlatformFees(mapped.sales, rules, channel);
  let warning: string | null = null;
  if (!marginsReady) {
    warning = sales.some((s) => !s.feesFromFile) ? `${NO_CARDS} (commissions non calculées).` : `${NO_CARDS}.`;
  }

  if (action === "preview") {
    return NextResponse.json({
      sales,
      ignored,
      hasDateColumn,
      defaultDate,
      warning,
      feesFromFile: sales.every((s) => s.feesFromFile),
      totals: {
        count: sales.length,
        grossCents: sales.reduce((s, x) => s + x.grossCents, 0),
        feesCents: sales.reduce((s, x) => s + x.feesCents, 0),
      },
    });
  }

  try {
    const { inserted, skipped, created } = await insertImportedSales(
      sales.map((s) => ({ ...s, channel })),
    );
    let linked = 0;
    if (marginsReady) {
      const byKey = new Map(sales.map((s) => [s.importKey, s.items]));
      const items = created.flatMap(({ id, importKey }) =>
        (byKey.get(importKey) ?? []).map((item) => ({ ...item, saleId: id })),
      );
      try {
        await insertSaleItems(items);
        linked = items.length;
      } catch (error) {
        // les ventes sont deja enregistrees : le signaler sans annoncer un echec
        console.error("compta import : cartes non reliees", error);
        warning = "Les ventes sont ajoutées, mais les cartes n'ont pas pu être reliées.";
      }
    }
    return NextResponse.json({ inserted, skipped, linked, warning });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
