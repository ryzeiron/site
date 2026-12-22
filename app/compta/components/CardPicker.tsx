"use client";

import { useEffect, useState } from "react";
import type { PickerCard } from "@/lib/compta/card-search";
import { formatCents } from "@/lib/compta/money";

type Props = {
  initialQuery?: string;
  onPick(card: PickerCard, variantKey: string): void;
};

// Recherche d'une carte du catalogue puis choix de la version
export default function CardPicker({ initialQuery = "", onPick }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [cards, setCards] = useState<PickerCard[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    setError(null);
    setCards([]);
    if (q.length < 2) {
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/compta/cards?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => ({}))) as {
          cards?: PickerCard[];
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!res.ok || !json.cards) setError(json.error ?? "Recherche impossible.");
        else setCards(json.cards);
      } catch {
        if (controller.signal.aborted) return;
        setError("Recherche impossible.");
      }
      setStatus("done");
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className="space-y-2">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // Entree ne doit pas valider le formulaire parent
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        placeholder="Nom, numéro ou série de la carte…"
        aria-label="Rechercher une carte"
        className="w-full rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white"
      />
      {status === "loading" && <p className="text-xs text-violet-200/80">Recherche…</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 p-2 text-sm text-red-200">
          {error}
        </p>
      )}
      {status === "done" && !error && cards.length === 0 && (
        <p className="text-xs text-violet-200/80">Aucune carte trouvée.</p>
      )}
      {cards.length > 0 && (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {cards.map((card) => (
            <li key={card.cardId} className="flex gap-3 rounded-lg border border-white/10 p-2">
              {card.image ? (
                <img src={card.image} alt="" loading="lazy" className="h-20 w-14 rounded object-contain" />
              ) : (
                <div className="h-20 w-14 rounded bg-white/5" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-white">{card.name}</p>
                <p className="text-xs text-violet-200/80">
                  {card.number}
                  {card.serieName && ` · ${card.serieName}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {card.variants.map((variant) => (
                    <button
                      key={variant.key}
                      type="button"
                      onClick={() => onPick(card, variant.key)}
                      className="rounded-full bg-violet-700 px-3 py-1 text-xs font-semibold text-white hover:bg-violet-600"
                    >
                      {variant.label}
                      {" · "}
                      {variant.sitePriceCents === null ? "sans prix" : formatCents(variant.sitePriceCents)}
                    </button>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
