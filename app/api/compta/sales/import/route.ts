import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { insertImportedSales } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { mapSalesRows } from "@/lib/compta/sales-import";
import { decodeSalesFile, isSpreadsheetBinary, MAX_SALES_FILE_BYTES, parseCsv } from "@/lib/whatnot-sales";

export const runtime = "nodejs";

const MAX_ROWS = 5000;

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// action=preview : apercu sans ecriture ; action=apply : insertion (les lignes deja importees sont ignorees)
export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorise.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Requete invalide.");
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
  const defaultDate = String(form.get("defaultDate") ?? "");
  const { sales, ignored } = mapSalesRows(rows, channel, {
    defaultDate: /^\d{4}-\d{2}-\d{2}$/.test(defaultDate) ? defaultDate : today,
  });

  if (action === "preview") {
    return NextResponse.json({
      sales,
      ignored,
      totals: {
        count: sales.length,
        grossCents: sales.reduce((s, x) => s + x.grossCents, 0),
        feesCents: sales.reduce((s, x) => s + x.feesCents, 0),
      },
    });
  }

  try {
    const result = await insertImportedSales(sales.map((s) => ({ ...s, channel })));
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
