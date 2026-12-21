import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { ensureRecurringExpenses, listExpensesBetween, listSalesBetween, listSiteOrdersBetween } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import {
  buildAchatsCsv,
  buildRecettesCsv,
  buildRecettesEntries,
  buildUrssafCsv,
  monthlyRevenue,
} from "@/lib/compta/exports";
import { isValidMonth, monthsBetween } from "@/lib/compta/periods";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MONTHS = 24;

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// GET ?type=recettes|achats|urssaf&de=YYYY-MM&a=YYYY-MM
export async function GET(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const params = new URL(request.url).searchParams;
  const type = params.get("type") ?? "";
  const de = params.get("de") ?? "";
  const a = params.get("a") ?? "";
  if (type !== "recettes" && type !== "achats" && type !== "urssaf") return fail("Type d'export invalide.");
  if (!isValidMonth(de) || !isValidMonth(a)) return fail("Mois invalide (format AAAA-MM).");
  if (de > a) return fail("La période est inversée.");
  if (monthsBetween(de, a).length > MAX_MONTHS) return fail("Période trop longue (24 mois maximum).");

  try {
    let csv: string;
    if (type === "achats") {
      // abonnements manquants (plafonnes au mois courant)
      await ensureRecurringExpenses(a);
      const rows = await listExpensesBetween(de, a);
      csv = buildAchatsCsv([...rows].sort((x, y) => x.date.localeCompare(y.date)));
    } else {
      const [orders, sales] = await Promise.all([
        listSiteOrdersBetween(de, a),
        listSalesBetween(de, a),
      ]);
      const entries = buildRecettesEntries(orders, sales);
      csv = type === "recettes" ? buildRecettesCsv(entries) : buildUrssafCsv(monthlyRevenue(entries, de, a));
    }
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="compta-${type}-${de}-${a}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
