import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { deleteSale, updateSale } from "@/lib/compta/db";
import { deleteSaleShipping, deleteSaleStockRemovals, replaceSaleItems } from "@/lib/compta/db-margins";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import { readSaleRequest, removeSaleStock, saveSaleShipping } from "@/lib/compta/sale-save";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// Sans la migration 0024 il n'y a pas de cartes a effacer
async function ignoringSetup(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;
  try {
    const input = await readSaleRequest(request);
    if (!input.ok) return fail(input.error, input.status);
    const sale = await updateSale(id, input.fields);
    if (!sale) return fail("Vente introuvable.", 404);
    await saveSaleShipping(id, input.shippingCents);
    if (input.items === null) return NextResponse.json({ sale });
    if (input.items.length === 0) {
      await ignoringSetup(() => replaceSaleItems(id, []));
      return NextResponse.json({ sale });
    }
    const rows = await replaceSaleItems(id, input.items);
    const stock = input.removeStock ? await removeSaleStock(id, rows) : undefined;
    return NextResponse.json({ sale, stock });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;
  try {
    await ignoringSetup(() => replaceSaleItems(id, []));
    await deleteSale(id);
    // Apres la vente : si sa suppression echoue, rien n'est oublie
    await ignoringSetup(() => deleteSaleStockRemovals(id));
    await ignoringSetup(() => deleteSaleShipping(id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
