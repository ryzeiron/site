import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createSale } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { parseSaleFields } from "@/lib/compta/sales-import";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// Saisie manuelle d'une vente de live
export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("Requête invalide.");
  }
  const parsed = parseSaleFields((n) => String(body?.[n] ?? ""));
  if (!parsed.ok) return fail(parsed.error);
  try {
    const sale = await createSale({ ...parsed.fields, importKey: null });
    return NextResponse.json({ sale });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
