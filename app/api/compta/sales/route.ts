import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createSale, deleteSale } from "@/lib/compta/db";
import { replaceSaleItems } from "@/lib/compta/db-margins";
import { ComptaSetupError } from "@/lib/compta/errors";
import { readSaleRequest, removeSaleStock, saveSaleShipping } from "@/lib/compta/sale-save";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// Saisie manuelle d'une vente de live, avec ses cartes
export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  try {
    const input = await readSaleRequest(request);
    if (!input.ok) return fail(input.error, input.status);
    const sale = await createSale({ ...input.fields, importKey: null });
    if (!input.items?.length) {
      await saveSaleShipping(sale.id, input.shippingCents);
      return NextResponse.json({ sale });
    }

    let rows;
    try {
      rows = await replaceSaleItems(sale.id, input.items);
    } catch (error) {
      // Pas de vente sans ses cartes (la re-saisie ne doit pas doubler)
      await deleteSale(sale.id);
      throw error;
    }
    await saveSaleShipping(sale.id, input.shippingCents);
    const stock = input.removeStock ? await removeSaleStock(sale.id, rows) : undefined;
    return NextResponse.json({ sale, stock });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
