"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Tant que le colis n'est pas parti, les articles sont encore la.
const RESTOCK_BY_DEFAULT_STATUSES = ["paid", "label_to_create", "label_created"];

type RefundResult = {
  done: string[];
  warnings: string[];
};

export default function AdminOrderRefundButton({
  orderId,
  customerLabel,
  amountLabel,
  itemCount,
  loyaltyEarnedPoints,
  loyaltySpentPoints,
  hasCustomerEmail,
  refunded,
  status,
}: {
  orderId: string;
  refunded: boolean;
  status: string;
  customerLabel: string;
  amountLabel: string | null;
  itemCount: number;
  loyaltyEarnedPoints: number;
  loyaltySpentPoints: number;
  hasCustomerEmail: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RefundResult | null>(null);
  const [restock, setRestock] = useState(
    RESTOCK_BY_DEFAULT_STATUSES.includes(status),
  );

  async function refund() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/orders/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, restock }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error ?? "Annulation impossible.");
      }

      setResult({
        done: Array.isArray(data.done) ? data.done : [],
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
    } finally {
      setLoading(false);
    }
  }

  if (result) {
    return (
      <div
        className={`mt-3 rounded-lg border p-3 text-xs ${
          result.warnings.length > 0
            ? "border-red-500/40 bg-red-500/10 text-red-100"
            : "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
        }`}
      >
        <div className="font-semibold text-white">
          Commande annulée et remboursée
        </div>
        <ul className="mt-1 list-disc pl-4">
          {result.done.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {result.warnings.length > 0 ? (
          <>
            <div className="mt-2 font-semibold text-white">
              À vérifier (le remboursement est déjà fait) :
            </div>
            <ul className="mt-1 list-disc pl-4">
              {result.warnings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    );
  }

  if (refunded) {
    return (
      <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-100">
        Commande annulée et remboursée : le paiement a été remboursé.
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setRestock(RESTOCK_BY_DEFAULT_STATUSES.includes(status));
            setOpen(true);
          }}
          className="rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-100 transition hover:bg-red-500/20"
        >
          Annuler et rembourser
        </button>
      </div>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-labelledby={`refund-title-${orderId}`}
      className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-50"
    >
      <div id={`refund-title-${orderId}`} className="font-semibold text-white">
        Annuler et rembourser cette commande ?
      </div>
      <div className="mt-1 text-xs text-red-100/80">{customerLabel}</div>

      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs">
        <li>
          Remboursement intégral sur Stripe
          {amountLabel ? ` (${amountLabel})` : ""}.
        </li>
        <li>
          {restock
            ? `Remise en stock de ${itemCount} article${itemCount > 1 ? "s" : ""} (cartes et sleeves).`
            : "Stock non modifié (articles non remis en stock)."}
        </li>
        {loyaltyEarnedPoints > 0 || loyaltySpentPoints > 0 ? (
          <li>
            Fidélité :
            {loyaltyEarnedPoints > 0
              ? ` retrait des ${loyaltyEarnedPoints} points gagnés`
              : ""}
            {loyaltyEarnedPoints > 0 && loyaltySpentPoints > 0 ? "," : ""}
            {loyaltySpentPoints > 0
              ? ` ${loyaltySpentPoints} points utilisés rendus au client`
              : ""}
            .
          </li>
        ) : null}
        <li>Remise client utilisée sur cette commande réactivée, s&apos;il y en a une.</li>
        <li>Statut passé en « Annulée et remboursée » (définitif).</li>
        <li>
          {hasCustomerEmail
            ? "Email d'annulation envoyé au client"
            : "Pas d'email client connu : aucun email envoyé"}{" "}
          et notification Discord.
        </li>
      </ul>

      <label className="mt-3 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={restock}
          onChange={(event) => setRestock(event.target.checked)}
          disabled={loading}
        />
        Remettre les articles en stock
      </label>
      {!restock && RESTOCK_BY_DEFAULT_STATUSES.includes(status) ? (
        <p className="mt-1 text-xs text-red-200">
          Le colis n&apos;est pas encore parti : sans remise en stock, ces
          articles disparaissent du stock.
        </p>
      ) : null}
      {restock && !RESTOCK_BY_DEFAULT_STATUSES.includes(status) ? (
        <p className="mt-1 text-xs text-red-200">
          Colis déjà parti : ne remets en stock que si les articles sont
          revenus.
        </p>
      ) : null}

      <p className="mt-3 text-xs font-semibold text-red-200">
        Le remboursement Stripe ne peut pas être annulé.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={refund}
          disabled={loading}
          className="rounded bg-red-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
        >
          {loading ? "Remboursement en cours..." : "Confirmer l'annulation et le remboursement"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={loading}
          className="rounded bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-60"
        >
          Retour
        </button>
      </div>

      {error ? <p className="mt-2 text-xs text-red-200">{error}</p> : null}
    </div>
  );
}
