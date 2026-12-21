import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createRecurring, listRecurring } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import { parseRecurringFields } from "@/lib/compta/recurring-input";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function GET() {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  try {
    return NextResponse.json({ recurring: await listRecurring() });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("Requête invalide.");
  }
  if (!body || typeof body !== "object") return fail("Requête invalide.");

  const parsed = parseRecurringFields((n) => String(body[n] ?? ""));
  if (!parsed.ok) return fail(parsed.error);

  try {
    const recurring = await createRecurring(parsed.fields);
    return NextResponse.json({ recurring });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
