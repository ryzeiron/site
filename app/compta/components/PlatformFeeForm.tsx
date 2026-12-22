"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FEE_CHANNELS } from "@/lib/compta/fee-rule-input";
import type { PlatformFeeRule } from "@/lib/compta/types";

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";

function hundredthsToInput(value: number): string {
  return String(value / 100).replace(".", ",");
}

// Creation (sans `rule`) ou modification d'une regle de commission
export default function PlatformFeeForm({ rule, last = false }: { rule?: PlatformFeeRule; last?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState(false);

  async function send(url: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    setSaved(false);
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
      channel: data.get("channel"),
      startDate: data.get("startDate"),
      percent: data.get("percent"),
      fixed: data.get("fixed"),
    };
    const ok = await send(
      rule ? `/api/compta/platform-fees/${rule.id}` : "/api/compta/platform-fees",
      rule ? "PATCH" : "POST",
      body,
    );
    if (ok && !rule) setFormKey((k) => k + 1); // vide le formulaire
    if (ok && rule) setSaved(true);
  }

  async function onDelete() {
    const warning = last
      ? "\n\nLes nouvelles ventes de ce canal n'auront plus de commission calculée."
      : "";
    if (!rule || !window.confirm(`Supprimer cette règle de commission ?${warning}`)) return;
    await send(`/api/compta/platform-fees/${rule.id}`, "DELETE");
  }

  return (
    <form key={formKey} onSubmit={onSubmit} onChange={() => setSaved(false)} className="grid gap-3 sm:grid-cols-2">
      <label className={label}>
        Plateforme
        <select name="channel" defaultValue={rule?.channel ?? "voggt"} className={field}>
          {FEE_CHANNELS.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        À partir du
        <input type="date" name="startDate" required defaultValue={rule?.startDate ?? ""} className={field} />
      </label>
      <label className={label}>
        Commission (%)
        <input
          name="percent"
          required
          inputMode="decimal"
          placeholder="2,4"
          defaultValue={rule ? hundredthsToInput(rule.percentBp) : ""}
          className={field}
        />
      </label>
      <label className={label}>
        Frais fixes par commande (€)
        <input
          name="fixed"
          inputMode="decimal"
          placeholder="0,30"
          defaultValue={rule ? hundredthsToInput(rule.fixedCents) : ""}
          className={field}
        />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200 sm:col-span-2">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="rounded-lg bg-emerald-500/15 p-2 text-sm text-emerald-200 sm:col-span-2">
          Enregistré
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-violet-700 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : rule ? "Enregistrer" : "Ajouter la règle"}
        </button>
        {rule && (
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
