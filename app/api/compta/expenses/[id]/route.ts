import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin/auth";
import { deleteExpense, updateExpense } from "@/lib/compta/db";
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

type Ctx = { params: Promise<{ id: string }> };

// Sans la migration 0024 il n'y a aucune ligne a supprimer
async function removeLines(expenseId: string) {
  try {
    await deletePurchaseLines(expenseId);
  } catch (error) {
    if (!(error instanceof MarginsSetupError)) throw error;
  }
}

// Modification complete (multipart) ; "removeReceipt=1" retire la photo,
// "lines" vide retire les cartes (retour en depense simple)
export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Requête invalide.");
  }

  const parsed = parseExpenseForm((n) => String(form.get(n) ?? ""));
  if (!parsed.ok) return fail(parsed.error);
  const { lines } = parsed;

  if (lines) {
    try {
      await listPurchaseLines([id]);
    } catch (error) {
      if (error instanceof MarginsSetupError) return fail(error.message, 503);
      throw error;
    }
  }

  const patch: Parameters<typeof updateExpense>[1] = { ...parsed.fields };

  const file = form.get("receipt");
  if (file instanceof File && file.size > 0) {
    const format = receiptFormat(file.type, file.name);
    if (!format) return fail("La photo doit être au format JPEG, PNG, WebP ou HEIC.");
    if (file.size > MAX_RECEIPT_BYTES) return fail("La photo ne peut pas dépasser 8 Mo.");
    if (!isR2Configured()) {
      return fail("Le stockage des photos (R2) n'est pas configuré. Enregistre sans photo.", 500);
    }
    try {
      patch.receiptUrl = await uploadToR2({
        key: `compta/receipts/${randomUUID()}.${format.ext}`,
        body: Buffer.from(await file.arrayBuffer()),
        contentType: format.contentType,
      });
    } catch {
      return fail("Envoi de la photo impossible.", 500);
    }
  } else if (form.get("removeReceipt") === "1") {
    patch.receiptUrl = null;
  }

  try {
    const expense = await updateExpense(id, patch);
    if (!expense) return fail("Dépense introuvable.", 404);
    if (lines) await replacePurchaseLines(id, lines);
    else if (form.get("lines") === "") await removeLines(id);
    return NextResponse.json({ expense });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Non autorisé.", 401);
  const { id } = await params;
  try {
    // Les lignes d'abord : une ligne orpheline fausserait les prix de revient
    await removeLines(id);
    await deleteExpense(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ComptaSetupError) return fail(error.message, 500);
    throw error;
  }
}
