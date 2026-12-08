"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Interrupteur Actif / Inactif d'un code promo Stripe (reversible).
export default function AdminPromoToggle({
  promotionCodeId,
  code,
  active,
  canActivate,
}: {
  promotionCodeId: string;
  code: string;
  active: boolean;
  // false si la reduction liee a ete supprimee ou a expire : le code ne
  // peut plus etre rallume.
  canActivate: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(active);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !current;
    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/promos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: promotionCodeId, active: next }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ?? "Modification impossible.");
        return;
      }

      setCurrent(Boolean(data.active));
      router.refresh();
    } catch {
      setError("Erreur réseau.");
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || (!current && !canActivate);

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={current}
        aria-label={`${current ? "Désactiver" : "Activer"} le code ${code}`}
        onClick={toggle}
        disabled={disabled}
        className={`inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
          current
            ? "bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
            : "bg-white/10 text-gray-300 hover:bg-white/20"
        }`}
      >
        <span
          className={`relative h-4 w-7 rounded-full transition ${
            current ? "bg-emerald-500" : "bg-gray-600"
          }`}
        >
          <span
            className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
              current ? "left-3.5" : "left-0.5"
            }`}
          />
        </span>
        {busy ? "..." : current ? "ACTIF" : "INACTIF"}
      </button>
      {!current && !canActivate ? (
        <span className="text-[11px] text-gray-500">Réduction supprimée ou expirée</span>
      ) : null}
      {error ? <span className="text-[11px] text-red-300">{error}</span> : null}
    </div>
  );
}
