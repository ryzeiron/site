import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createExpense } from "@/lib/compta/db";
import { ComptaSetupError } from "@/lib/compta/errors";
import {
  MAX_RECEIPT_BYTES,
  parseExpenseFields,
  receiptFormat,
} from "@/lib/compta/expense-input";
import { isR2Configured, uploadToR2 } from "@/lib/r2";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorise.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Requete invalide.");
  }

  const parsed = parseExpenseFields((n) => String(form.get(n) ?? ""));
  if (!parsed.ok) return fail(parsed.error);

  let receiptUrl: string | null = null;
  const file = form.get("receipt");
  if (file instanceof File && file.size > 0) {
    const format = receiptFormat(file.type, file.name);
    if (!format) return fail("La photo doit etre au format JPEG, PNG, WebP ou HEIC.");
    if (file.size > MAX_RECEIPT_BYTES) return fail("La photo ne peut pas depasser 8 Mo.");
    if (!isR2Configured()) {
      return fail("Le stockage des photos (R2) n'est pas configure. Enregistre sans photo.", 500);
    }
    try {
      receiptUrl = await uploadToR2({
        key: `compta/receipts/${randomUUID()}.${format.ext}`,
        body: Buffer.from(await file.arrayBuffer()),
        contentType: format.contentType,
      });
    } catch {
      return fail("Envoi de la photo impossible.", 500);
    }
  }

  try {
    const expense = await createExpense({
      ...parsed.fields,
      receiptUrl,
      recurringId: null,
      period: null,
    });
    return NextResponse.json({ expense });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
