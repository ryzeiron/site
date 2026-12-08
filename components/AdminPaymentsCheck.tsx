"use client";

import { useState } from "react";

type MissingPayment = {
  sessionId: string;
  amountCents: number | null;
  currency: string;
  email: string | null;
  name: string | null;
  createdAt: string;
  dashboardUrl: string;
};

type CheckResult = {
  days: number;
  checked: number;
  truncated: boolean;
  missing: MissingPayment[];
};

function formatAmount(cents: number | null, currency: string) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format((cents ?? 0) / 100);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

// Bouton "Vérifier les paiements" : Stripe payé mais commande absente du site.
export default function AdminPaymentsCheck() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);

  async function runCheck() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/payments-check", {
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error ?? "Vérification impossible.");
      }

      setResult(data as CheckResult);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-6 rounded-lg border border-white/10 bg-white/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={runCheck}
          disabled={loading}
          className="rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
        >
          {loading ? "Vérification..." : "Vérifier les paiements"}
        </button>
        <span className="text-xs text-gray-400">
          Compare les paiements Stripe des 7 derniers jours avec les commandes du site.
        </span>
      </div>

      {error ? <p className="mt-3 text-sm text-red-300">{error}</p> : null}

      {result && result.missing.length === 0 ? (
        <p className="mt-3 text-sm text-emerald-300">
          Tout est en ordre : {result.checked} paiement(s) Stripe sur{" "}
          {result.days} jours, tous présents dans les commandes.
        </p>
      ) : null}

      {result && result.missing.length > 0 ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-amber-300">
            {result.missing.length} paiement(s) Stripe sans commande sur le site
          </p>
          <p className="mt-1 text-xs text-gray-400">
            Renvoie l&apos;événement checkout.session.completed depuis Stripe
            (Développeurs &gt; Événements) pour créer la commande. Une commande
            supprimée depuis l&apos;admin apparaît aussi ici.
          </p>
          <ul className="mt-3 space-y-2">
            {result.missing.map((payment) => (
              <li
                key={payment.sessionId}
                className="rounded border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-gray-200"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-semibold text-white">
                    {formatAmount(payment.amountCents, payment.currency)}
                  </span>
                  <span>{payment.name ?? "Client"}</span>
                  <span className="text-gray-400">{payment.email ?? "Email inconnu"}</span>
                  <span className="text-gray-400">{formatDate(payment.createdAt)}</span>
                  <a
                    href={payment.dashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-violet-300 underline hover:text-violet-200"
                  >
                    Voir sur Stripe
                  </a>
                </div>
                <p className="mt-1 break-all text-xs text-gray-500">
                  {payment.sessionId}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {result?.truncated ? (
        <p className="mt-2 text-xs text-gray-400">
          Liste tronquée aux 1000 sessions les plus récentes.
        </p>
      ) : null}
    </div>
  );
}
