import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { createExpense, deleteExpense } from "@/lib/compta/db";
import {
  deletePurchaseLines,
  listPurchaseLines,
  replacePurchaseLines,
} from "@/lib/compta/db-margins";
import { ComptaSetupError, MarginsSetupError } from "@/lib/compta/errors";
import {
  MAX_RECEIPT_BYTES,
  parseExpenseForm,
  receiptFormat,
} from "@/lib/compta/expense-input";
import { isR2Configured, uploadToR2 } from "@/lib/r2";

export const runtime = "nodejs";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Requête invalide.");
  }

  const parsed = parseExpenseForm((n) => String(form.get(n) ?? ""));
  if (!parsed.ok) return fail(parsed.error);
  const { lines } = parsed;

  // Verifie la migration 0024 avant d'ecrire quoi que ce soit
  if (lines) {
    try {
      await listPurchaseLines(["probe"]);
    } catch (error) {
      if (error instanceof MarginsSetupError) return fail(error.message, 503);
      throw error;
    }
  }

  let receiptUrl: string | null = null;
  const file = form.get("receipt");
  if (file instanceof File && file.size > 0) {
    const format = receiptFormat(file.type, file.name);
    if (!format) return fail("La photo doit être au format JPEG, PNG, WebP ou HEIC.");
    if (file.size > MAX_RECEIPT_BYTES) return fail("La photo ne peut pas dépasser 8 Mo.");
    if (!isR2Configured()) {
      return fail("Le stockage des photos (R2) n'est pas configuré. Enregistre sans photo.", 500);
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
    if (lines) {
      try {
        await replacePurchaseLines(expense.id, lines);
      } catch (error) {
        // Ni depense sans ses cartes, ni lignes orphelines (au mieux)
        await deletePurchaseLines(expense.id).catch(() => {});
        await deleteExpense(expense.id);
        throw error;
      }
    }
    return NextResponse.json({ expense });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
