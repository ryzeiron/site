import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { deletePlatformFeeRule, updatePlatformFeeRule } from "@/lib/compta/db-margins";
import { ComptaSetupError, isUniqueViolation } from "@/lib/compta/errors";
import { parseFeeRule } from "@/lib/compta/fee-rule-input";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

type Ctx = { params: Promise<{ id: string }> };

// Corps JSON : tous les champs (un patch vide est refuse par la validation)
export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("Requête invalide.");
  }
  if (!body || typeof body !== "object") return fail("Requête invalide.");

  const parsed = parseFeeRule((n) => String(body[n] ?? ""));
  if (!parsed.ok) return fail(parsed.error);

  try {
    const rule = await updatePlatformFeeRule(id, parsed.fields);
    if (!rule) return fail("Règle introuvable.", 404);
    return NextResponse.json({ rule });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("Une règle existe déjà pour cette date.", 409);
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;
  try {
    await deletePlatformFeeRule(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
