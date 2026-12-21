"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EXPENSE_CATEGORIES } from "@/lib/compta/categories";
import { PAYMENT_METHODS } from "@/lib/compta/expense-input";
import { fitWithin } from "@/lib/compta/image-size";
import type { ExpenseRow } from "@/lib/compta/types";

const TOO_HEAVY = "Photo trop lourde (4 Mo max). Prends une photo plus légère ou une capture d'écran.";
const MAX_SIDE = 1600;
const FALLBACK_MAX_BYTES = 4 * 1024 * 1024;

// Reduit la photo (1600 px, JPEG 0.8) ; null si trop lourde et illisible par le navigateur
async function prepareReceipt(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file);
    let blob: Blob | null;
    try {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_SIDE);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.8),
      );
    } finally {
      bitmap.close?.();
    }
    if (!blob) throw new Error("encode");
    return new File([blob], "receipt.jpg", { type: "image/jpeg" });
  } catch {
    return file.size <= FALLBACK_MAX_BYTES ? file : null;
  }
}

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";

function todayParis(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

// Creation (sans `expense`) ou modification d'une depense
export default function ExpenseForm({
  expense,
  suppliers,
}: {
  expense?: ExpenseRow;
  suppliers: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [formKey, setFormKey] = useState(0);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = new FormData(event.currentTarget);
      if (removeReceipt) data.set("removeReceipt", "1");
      const receipt = data.get("receipt");
      if (receipt instanceof File && receipt.size > 0) {
        const prepared = await prepareReceipt(receipt);
        if (!prepared) {
          setError(TOO_HEAVY);
          return;
        }
        data.set("receipt", prepared);
      }
      const res = await fetch(
        expense ? `/api/compta/expenses/${expense.id}` : "/api/compta/expenses",
        { method: expense ? "PATCH" : "POST", body: data },
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(res.status === 413 ? TOO_HEAVY : (json.error ?? "Enregistrement impossible."));
        return;
      }
      if (!expense) setFormKey((k) => k + 1); // vide le formulaire
      router.refresh();
    } catch {
      setError("Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!expense || !window.confirm("Supprimer cette dépense ?")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/compta/expenses/${expense.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error ?? "Suppression impossible.");
        return;
      }
      router.refresh();
    } catch {
      setError("Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  const listId = `suppliers-${expense?.id ?? "new"}`;
  return (
    <form key={formKey} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Date
        <input type="date" name="date" required defaultValue={expense?.date ?? todayParis()} className={field} />
      </label>
      <label className={label}>
        Fournisseur
        <input
          name="supplier"
          required
          maxLength={120}
          list={listId}
          defaultValue={expense?.supplier ?? ""}
          className={field}
        />
        <datalist id={listId}>
          {suppliers.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>
      <label className={label}>
        Catégorie
        <select name="category" defaultValue={expense?.category ?? "cartes"} className={field}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Montant (€)
        <input
          name="amount"
          required
          inputMode="decimal"
          placeholder="12,50"
          defaultValue={expense ? centsToInput(expense.amountCents) : ""}
          className={field}
        />
      </label>
      <label className={label}>
        Mode de paiement
        <select name="paymentMethod" defaultValue={expense?.paymentMethod ?? ""} className={field}>
          <option value="">—</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Note
        <input name="note" maxLength={500} defaultValue={expense?.note ?? ""} className={field} />
      </label>
      <label className={`${label} sm:col-span-2`}>
        Photo du ticket {expense?.receiptUrl && "(remplace l'actuelle)"}
        <input type="file" name="receipt" accept="image/*" capture="environment" className={field} />
      </label>
      {expense?.receiptUrl && (
        <label className="flex items-center gap-2 text-xs text-violet-200/80 sm:col-span-2">
          <input type="checkbox" checked={removeReceipt} onChange={(e) => setRemoveReceipt(e.target.checked)} />
          Retirer la photo
        </label>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200 sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-violet-700 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : expense ? "Enregistrer" : "Ajouter la dépense"}
        </button>
        {expense && (
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            className="rounded-full bg-red-600/80 px-5 py-2 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
          >
            Supprimer
          </button>
        )}
      </div>
    </form>
  );
}
