"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EXPENSE_CATEGORIES } from "@/lib/compta/categories";
import { monthKey } from "@/lib/compta/periods";
import type { RecurringRow } from "@/lib/compta/types";

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";

function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

// Creation (sans `recurring`) ou modification d'un abonnement
export default function RecurringForm({ recurring }: { recurring?: RecurringRow }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function send(url: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Opération impossible.");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("Opération impossible.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = {
      label: data.get("label"),
      supplier: data.get("supplier"),
      category: data.get("category"),
      amount: data.get("amount"),
      dayOfMonth: data.get("dayOfMonth"),
      startMonth: data.get("startMonth"),
      active: data.get("active") === "on",
    };
    const ok = await send(
      recurring ? `/api/compta/recurring/${recurring.id}` : "/api/compta/recurring",
      recurring ? "PATCH" : "POST",
      body,
    );
    if (ok && !recurring) setFormKey((k) => k + 1); // vide le formulaire
  }

  async function onDelete() {
    if (
      !recurring ||
      !window.confirm(
        "Supprimer cet abonnement ? Les dépenses déjà générées sont conservées.",
      )
    ) {
      return;
    }
    await send(`/api/compta/recurring/${recurring.id}`, "DELETE");
  }

  return (
    <form key={formKey} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Libellé
        <input name="label" required maxLength={120} defaultValue={recurring?.label ?? ""} className={field} />
      </label>
      <label className={label}>
        Fournisseur
        <input name="supplier" required maxLength={120} defaultValue={recurring?.supplier ?? ""} className={field} />
      </label>
      <label className={label}>
        Catégorie
        <select name="category" defaultValue={recurring?.category ?? "abonnements"} className={field}>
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
          placeholder="9,99"
          defaultValue={recurring ? centsToInput(recurring.amountCents) : ""}
          className={field}
        />
      </label>
      <label className={label}>
        Jour du mois (1–31)
        <input
          type="number"
          name="dayOfMonth"
          required
          min={1}
          max={31}
          step={1}
          defaultValue={recurring?.dayOfMonth ?? 1}
          className={field}
        />
      </label>
      <label className={label}>
        Mois de début
        <input
          type="month"
          name="startMonth"
          required
          defaultValue={recurring?.startMonth ?? monthKey(new Date())}
          className={field}
        />
        <span className="block text-[11px] font-normal text-violet-200/60">
          Les mois passés depuis cette date seront ajoutés aux dépenses.
        </span>
      </label>
      <label className="flex items-center gap-2 text-xs text-violet-200/80 sm:col-span-2">
        <input type="checkbox" name="active" defaultChecked={recurring?.active ?? true} />
        Actif (génère une dépense chaque mois)
      </label>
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
          {busy ? "Enregistrement…" : recurring ? "Enregistrer" : "Ajouter l'abonnement"}
        </button>
        {recurring && (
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
