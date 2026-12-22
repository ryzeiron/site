"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatCents } from "@/lib/compta/money";
import type { ImportedSale, IgnoredLine } from "@/lib/compta/sales-import";

const field =
  "w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white";
const label = "block space-y-1 text-xs font-semibold text-violet-200/80";
const MAX_BYTES = 5 * 1024 * 1024;
const SHOWN = 100;

type Preview = {
  sales: ImportedSale[];
  ignored: IgnoredLine[];
  hasDateColumn: boolean;
  defaultDate: string;
  warning: string | null;
  feesFromFile: boolean;
  totals: { count: number; grossCents: number; feesCents: number };
};

function todayParis(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

function frDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

// Import d'un fichier CSV de ventes : apercu puis validation
export default function SalesImport() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  async function send(action: "preview" | "apply"): Promise<Response | null> {
    const data = new FormData(formRef.current!);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError("Choisis un fichier CSV.");
      return null;
    }
    if (file.size > MAX_BYTES) {
      setError("Fichier trop lourd (5 Mo maximum).");
      return null;
    }
    data.set("action", action);
    return fetch("/api/compta/sales/import", { method: "POST", body: data });
  }

  async function run(action: "preview" | "apply") {
    setBusy(true);
    setError(null);
    setDone(null);
    setWarning(null);
    try {
      const res = await send(action);
      if (!res) return;
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        inserted?: number;
        skipped?: number;
        linked?: number;
      } & Partial<Preview>;
      if (!res.ok) {
        setError(json.error ?? "Import impossible.");
        return;
      }
      if (action === "preview") {
        setPreview(json as Preview);
      } else {
        const n = json.inserted ?? 0;
        const m = json.skipped ?? 0;
        const k = json.linked ?? 0;
        const cards = k > 0 ? `, ${k} ligne${k > 1 ? "s" : ""} reliée${k > 1 ? "s" : ""} à une carte` : "";
        setDone(`${n} vente${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""}, ${m} déjà importée${m > 1 ? "s" : ""}${cards}`);
        setWarning(json.warning ?? null);
        setPreview(null);
        formRef.current?.reset();
        router.refresh();
      }
    } catch {
      setError("Import impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          void run("preview");
        }}
        className="grid gap-3 sm:grid-cols-2"
      >
        <label className={label}>
          Canal
          <select name="channel" defaultValue="whatnot" className={field} onChange={() => setPreview(null)}>
            <option value="whatnot">Whatnot</option>
            <option value="voggt">Voggt</option>
            <option value="autre">Autre</option>
          </select>
        </label>
        <label className={label}>
          Fichier CSV (5 Mo max)
          <input type="file" name="file" accept=".csv,text/csv,text/plain" className={field} onChange={() => setPreview(null)} />
        </label>
        <label className={label}>
          Date des ventes (si le fichier n&apos;en a pas)
          <input
            type="date"
            name="defaultDate"
            required
            defaultValue={todayParis()}
            className={field}
            onChange={() => setPreview(null)}
          />
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-violet-700 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-50"
          >
            {busy && !preview ? "Lecture…" : "Voir l'aperçu"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200">
          {error}
        </p>
      )}
      {done && <p role="status" className="rounded-lg bg-emerald-500/15 p-2 text-sm text-emerald-200">{done}</p>}

      {(preview?.warning ?? warning) && (
        <p role="status" className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-100">
          {preview?.warning ?? warning}
        </p>
      )}

      {preview && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">
            {preview.totals.count} vente{preview.totals.count > 1 ? "s" : ""} · brut{" "}
            <span className="tabular-nums">{formatCents(preview.totals.grossCents)}</span> · frais{" "}
            <span className="tabular-nums">{formatCents(preview.totals.feesCents)}</span> (
            {preview.feesFromFile ? "du fichier" : "calculée"})
          </p>
          {!preview.hasDateColumn && (
            <p className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-100">
              Le fichier n&apos;a pas de colonne date : les ventes sont datées du {frDate(preview.defaultDate)}
            </p>
          )}
          {preview.sales.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-violet-200/70">
                  <tr>
                    <th className="p-1">Date</th>
                    <th className="p-1">Libellé</th>
                    <th className="p-1">Carte</th>
                    <th className="p-1 text-right">Brut</th>
                    <th className="p-1 text-right">Frais</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sales.slice(0, SHOWN).map((s) => (
                    <tr key={s.importKey} className="border-t border-white/10">
                      <td className="p-1">{frDate(s.date)}</td>
                      <td className="p-1">{s.label}</td>
                      <td className="p-1">
                        {s.items.map((i) => `${i.cardId} (${i.variant}) × ${i.quantity}`).join(", ") || "—"}
                      </td>
                      <td className="p-1 text-right tabular-nums">{formatCents(s.grossCents)}</td>
                      <td className="p-1 text-right tabular-nums">{formatCents(s.feesCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.sales.length > SHOWN && (
                <p className="mt-1 text-xs text-white/60">… et {preview.sales.length - SHOWN} autres lignes.</p>
              )}
            </div>
          )}
          {preview.ignored.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-100">
              <p className="font-semibold">
                {preview.ignored.length} ligne{preview.ignored.length > 1 ? "s" : ""} ignorée
                {preview.ignored.length > 1 ? "s" : ""}
              </p>
              <ul className="mt-1 space-y-0.5">
                {preview.ignored.slice(0, SHOWN).map((i) => (
                  <li key={i.line}>
                    Ligne {i.line} : {i.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {preview.totals.count > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("apply")}
              className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? "Ajout…" : `Ajouter ${preview.totals.count} vente${preview.totals.count > 1 ? "s" : ""}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
