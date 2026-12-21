import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { deleteRecurring, updateRecurring } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { parseRecurringFields } from "@/lib/compta/recurring-input";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

type Ctx = { params: Promise<{ id: string }> };

// Corps JSON : tous les champs, ou seulement { active } pour activer/desactiver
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

  let patch: Parameters<typeof updateRecurring>[1];
  if (Object.keys(body).length === 1 && typeof body.active === "boolean") {
    patch = { active: body.active };
  } else {
    const parsed = parseRecurringFields((n) => String(body[n] ?? ""));
    if (!parsed.ok) return fail(parsed.error);
    patch = parsed.fields; // jamais vide
  }

  try {
    const recurring = await updateRecurring(id, patch);
    if (!recurring) return fail("Abonnement introuvable.", 404);
    return NextResponse.json({ recurring });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}

// Les dépenses déjà générées sont conservées
export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;
  try {
    await deleteRecurring(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
