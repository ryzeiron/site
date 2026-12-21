import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { deleteSale } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return fail("Non autorise.", 401);
  const { id } = await params;
  try {
    await deleteSale(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
