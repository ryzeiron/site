"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";

function todayParis(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

// Saisie manuelle d'une vente de live
export default function SaleForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const res = await fetch("/api/compta/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Enregistrement impossible.");
        return;
      }
      setFormKey((k) => k + 1);
      router.refresh();
    } catch {
      setError("Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form key={formKey} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Date
        <input type="date" name="date" required defaultValue={todayParis()} className={field} />
      </label>
      <label className={label}>
        Canal
        <select name="channel" defaultValue="whatnot" className={field}>
          <option value="whatnot">Whatnot</option>
          <option value="voggt">Voggt</option>
          <option value="autre">Autre</option>
        </select>
      </label>
      <label className={`${label} sm:col-span-2`}>
        Libellé
        <input name="label" required maxLength={200} placeholder="Live du soir, lot de 10 cartes…" className={field} />
      </label>
      <label className={label}>
        Montant brut (€)
        <input name="gross" required inputMode="decimal" placeholder="12,50" className={field} />
      </label>
      <label className={label}>
        Frais (€, facultatif)
        <input name="fees" inputMode="decimal" placeholder="0" className={field} />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200 sm:col-span-2">
          {error}
        </p>
      )}
      <div className="sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-violet-700 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : "Ajouter la vente"}
        </button>
      </div>
    </form>
  );
}
