import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createPlatformFeeRule, listPlatformFeeRules } from "@/lib/compta/db-margins";
import { ComptaSetupError, isUniqueViolation } from "@/lib/compta/errors";
import { parseFeeRule } from "@/lib/compta/fee-rule-input";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function GET() {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  try {
    return NextResponse.json({ rules: await listPlatformFeeRules() });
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

  const parsed = parseFeeRule((n) => String(body[n] ?? ""));
  if (!parsed.ok) return fail(parsed.error);

  try {
    const rule = await createPlatformFeeRule(parsed.fields);
    return NextResponse.json({ rule });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("Une règle existe déjà pour cette date.", 409);
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
