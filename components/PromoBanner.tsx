"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Banderole du code BIENVENUE : affichee seulement quand le code est actif
// dans l'admin (Promos), pour ne jamais annoncer une promo refusee au panier.
export default function PromoBanner() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/first-order-promo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { enabled?: unknown } | null) => {
        if (!cancelled) setEnabled(data?.enabled === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;

  return (
    <div className="relative z-[150] border-b border-violet-300/20 bg-gradient-to-r from-violet-950 via-violet-700 to-fuchsia-700 text-white shadow-lg shadow-violet-950/20">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-xs sm:text-sm">
        <span className="rounded-full bg-white/15 px-3 py-1 font-black tracking-wide ring-1 ring-white/20">
          Code BIENVENUE
        </span>
        <span className="font-semibold">
          -10% de réduction sur ta première commande*
        </span>
        <Link
          href="/panier"
          className="font-bold text-white underline decoration-white/60 underline-offset-4 transition hover:decoration-white"
        >
          À saisir dans le panier
        </Link>
      </div>
    </div>
  );
}
