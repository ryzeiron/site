"use client";

import { useState } from "react";

type Group = {
  cardId: string;
  variant: string;
  name: string;
  number: string;
  serie: string;
  rarity: string;
  currentStock: number;
  quantity: number;
  newStock: number;
  lines: number;
  matchedBy: ("sku" | "titre")[];
  // Vendus sur Whatnot au-dela du stock disponible (reserves ou deja vendus
  // sur le site)
  shortfall?: number;
  error?: string;
};

type SalesResult = {
  ok: true;
  action: "preview" | "apply";
  fileName: string;
  tableMissing: boolean;
  warning: string | null;
  shortfallWarning?: string | null;
  columns: {
    sku: string | null;
    title: string | null;
    quantity: string | null;
    orderId: string | null;
    status: string[];
  };
  totalLines: number;
  groups: Group[];
  cancelled: { row: number; label: string; column: string }[];
  ignored: { row: number; label: string; reason: string }[];
  unmatched: { row: number; sku: string; title: string; quantity: number; reason: string }[];
  alreadyImported: { row: number; label: string; quantity: number }[];
  skippedLines?: number;
  units?: number;
};

export default function AdminWhatnotSalesImport() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<SalesResult | null>(null);
  const [loading, setLoading] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState("");

  async function send(action: "preview" | "apply") {
    if (!file) {
      setError("Choisis d'abord le fichier des ventes Whatnot (CSV).");
      return;
    }
    if (
      action === "apply" &&
      !window.confirm("Retirer ces cartes du stock du site ? Cette action modifie le stock.")
    ) {
      return;
    }

    setLoading(action);
    setError("");
    try {
      const body = new FormData();
      body.set("action", action);
      body.set("file", file);
      const response = await fetch("/api/admin/whatnot-sales", { method: "POST", body });
      const data = (await response.json().catch(() => null)) as
        | SalesResult
        | { ok: false; error: string }
        | null;
      if (!data || !data.ok) {
        setError(data && !data.ok ? data.error : "Erreur serveur.");
        if (action === "preview") setResult(null);
        return;
      }
      setResult(data);
    } catch {
      setError("Connexion impossible, réessaie.");
    } finally {
      setLoading(null);
    }
  }

  const validGroups = result?.groups.filter((group) => !group.error) ?? [];
  const failedGroups = result?.groups.filter((group) => group.error) ?? [];
  const units = validGroups.reduce((sum, group) => sum + group.quantity, 0);
  const applied = result?.action === "apply";
  const cancelledColumns = Array.from(
    new Set(result?.cancelled.map((line) => line.column).filter(Boolean) ?? []),
  );
  const mostlyCancelled =
    result !== null && result.totalLines > 0 && result.cancelled.length * 2 > result.totalLines;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setResult(null);
            setError("");
          }}
          className="block text-sm text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-zinc-700"
        />
        <button
          type="button"
          onClick={() => send("preview")}
          disabled={!file || loading !== null}
          className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
        >
          {loading === "preview" ? "Analyse…" : "Analyser le fichier"}
        </button>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="space-y-4">
          {result.warning ? (
            <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
              {result.warning}
            </p>
          ) : null}

          {result.shortfallWarning ? (
            <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
              {result.shortfallWarning}. Une carte réservée dans un panier ou un
              paiement du site reviendra à 0 (et non en vente) quand la réservation
              sera libérée ; si elle est aussi payée sur le site, elle a été vendue deux
              fois.
            </p>
          ) : null}

          {applied ? (
            <p className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
              Stock mis à jour : {result.units ?? 0} carte(s) retirée(s) sur{" "}
              {validGroups.length} référence(s).
              {result.skippedLines ? ` ${result.skippedLines} ligne(s) déjà importée(s) ignorée(s).` : ""}
            </p>
          ) : null}

          {failedGroups.length > 0 ? (
            <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {failedGroups.length} référence(s) en erreur : stock non modifié pour celles-ci (détail
              dans le tableau).{applied ? " Corrige puis relance l'import : les autres ventes ne seront pas retirées deux fois." : ""}
            </p>
          ) : null}

          {mostlyCancelled ? (
            <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
              Attention : {result.cancelled.length} ligne(s) sur {result.totalLines} sont classées
              annulées ou remboursées d&apos;après la colonne «{" "}
              {cancelledColumns.join(" », « ") || "statut"} ». Vérifie que cette colonne indique
              bien une annulation : ces ventes ne seront pas retirées du stock.
            </p>
          ) : null}

          <p className="text-xs text-gray-400">
            {result.fileName} : {result.totalLines} ligne(s). Colonnes lues : SKU «{" "}
            {result.columns.sku ?? "absente"} », titre « {result.columns.title ?? "absente"} »,
            quantité « {result.columns.quantity ?? "absente, 1 par ligne"} », commande «{" "}
            {result.columns.orderId ?? "absente"} »
            {result.columns.status.length > 0
              ? `, statut « ${result.columns.status.join(" », « ")} »`
              : ""}
            .
          </p>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">
              {applied ? "Cartes retirées du stock" : `À retirer du stock (${units} carte(s))`}
            </h3>
            {result.groups.length === 0 ? (
              <p className="text-sm text-gray-400">Aucune nouvelle vente reconnue.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead className="bg-white/[0.04] text-xs uppercase text-gray-400">
                    <tr>
                      <th className="px-3 py-2">Carte</th>
                      <th className="px-3 py-2">Variante</th>
                      <th className="px-3 py-2 text-right">
                        {applied ? "Stock avant" : "Stock actuel"}
                      </th>
                      <th className="px-3 py-2 text-right">Vendu</th>
                      <th className="px-3 py-2 text-right">Nouveau stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.groups.map((group) => (
                      <tr key={`${group.cardId}:${group.variant}`} className="border-t border-white/5">
                        <td className="px-3 py-2 text-gray-100">
                          {group.name} {group.number}
                          <span className="block text-xs text-gray-500">
                            {group.serie}
                            {group.matchedBy.includes("titre") ? " · trouvée par le titre" : ""}
                          </span>
                          {group.error ? (
                            <span className="block text-xs text-red-300">Erreur : {group.error}</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-gray-300">{group.rarity}</td>
                        <td className="px-3 py-2 text-right text-gray-300">
                          {group.currentStock}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-white">
                          {group.quantity}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            group.error
                              ? "text-red-300"
                              : (group.shortfall ?? 0) > 0
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }`}
                        >
                          {group.error ? "-" : group.newStock}
                          {!group.error && (group.shortfall ?? 0) > 0 ? (
                            <span className="block text-xs font-normal">
                              {group.shortfall} exemplaire(s) réservé(s) ou déjà vendu(s)
                              sur le site : à vérifier
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {result.alreadyImported.length > 0 ? (
            <LineList
              title={`Déjà importées, ignorées (${result.alreadyImported.length})`}
              items={result.alreadyImported.map(
                (line) => `Ligne ${line.row} : ${line.label} (x${line.quantity})`,
              )}
            />
          ) : null}
          {result.unmatched.length > 0 ? (
            <LineList
              title={`Non reconnues, à retirer à la main (${result.unmatched.length})`}
              tone="amber"
              items={result.unmatched.map(
                (line) =>
                  `Ligne ${line.row} : ${line.title || line.sku} (x${line.quantity}) - ${line.reason}`,
              )}
            />
          ) : null}
          {result.cancelled.length > 0 ? (
            <LineList
              title={`Annulées ou remboursées, ignorées (${result.cancelled.length})`}
              items={result.cancelled.map((line) => `Ligne ${line.row} : ${line.label}`)}
            />
          ) : null}
          {result.ignored.length > 0 ? (
            <LineList
              title={`Lignes ignorées (${result.ignored.length})`}
              items={result.ignored.map((line) => `Ligne ${line.row} : ${line.label} - ${line.reason}`)}
            />
          ) : null}

          {!applied && validGroups.length > 0 ? (
            <button
              type="button"
              onClick={() => send("apply")}
              disabled={loading !== null || result.tableMissing}
              className="rounded-lg bg-emerald-500 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {loading === "apply" ? "Mise à jour…" : `Retirer ${units} carte(s) du stock`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function LineList({
  title,
  items,
  tone = "gray",
}: {
  title: string;
  items: string[];
  tone?: "gray" | "amber";
}) {
  return (
    <details className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2" open={tone === "amber"}>
      <summary
        className={`cursor-pointer text-sm font-semibold ${tone === "amber" ? "text-amber-200" : "text-gray-300"}`}
      >
        {title}
      </summary>
      <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs text-gray-400">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
