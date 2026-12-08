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
  state: "missing" | "refunded" | "pending";
};

type CheckResult = {
  days: number;
  pendingMinutes: number;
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

const BADGES: Record<MissingPayment["state"], { label: string; className: string } | null> = {
  missing: null,
  refunded: {
    label: "Remboursé",
    className: "bg-sky-500/20 text-sky-200",
  },
  pending: {
    label: "En cours de traitement",
    className: "bg-gray-500/20 text-gray-200",
  },
};

function PaymentItem({ payment }: { payment: MissingPayment }) {
  const badge = BADGES[payment.state];
  const border =
    payment.state === "missing"
      ? "border-amber-400/30 bg-amber-400/5"
      : "border-white/10 bg-white/5";
  return (
    <li className={`rounded border p-3 text-sm text-gray-200 ${border}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-semibold text-white">
          {formatAmount(payment.amountCents, payment.currency)}
        </span>
        {badge ? (
          <span
            className={`rounded px-2 py-0.5 text-xs font-semibold ${badge.className}`}
          >
            {badge.label}
          </span>
        ) : null}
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
      <p className="mt-1 break-all text-xs text-gray-500">{payment.sessionId}</p>
    </li>
  );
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

  const toHandle = result?.missing.filter((p) => p.state === "missing") ?? [];
  const others = result?.missing.filter((p) => p.state !== "missing") ?? [];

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

      {result && toHandle.length === 0 ? (
        <p className="mt-3 text-sm text-emerald-300">
          Tout est en ordre : {result.checked} paiement(s) Stripe sur{" "}
          {result.days} jours, aucune commande manquante.
        </p>
      ) : null}

      {result && toHandle.length > 0 ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-amber-300">
            {toHandle.length} paiement(s) Stripe sans commande sur le site
          </p>
          <p className="mt-1 text-xs text-gray-400">
            Si la commande n&apos;a jamais été créée, renvoie l&apos;événement
            checkout.session.completed depuis Stripe (Développeurs &gt;
            Événements). Ne le renvoie jamais pour une commande supprimée
            volontairement depuis l&apos;admin : la commande serait recréée et
            le stock décrémenté une seconde fois.
          </p>
          <ul className="mt-3 space-y-2">
            {toHandle.map((payment) => (
              <PaymentItem key={payment.sessionId} payment={payment} />
            ))}
          </ul>
        </div>
      ) : null}

      {result && others.length > 0 ? (
        <div className="mt-3">
          <p className="text-xs text-gray-400">
            Sans action à faire : paiements remboursés, ou de moins de{" "}
            {result.pendingMinutes} minutes (webhook en cours de traitement).
          </p>
          <ul className="mt-2 space-y-2">
            {others.map((payment) => (
              <PaymentItem key={payment.sessionId} payment={payment} />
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
