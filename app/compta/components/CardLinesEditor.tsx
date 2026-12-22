"use client";

import { useRef } from "react";
import type { PickerCard } from "@/lib/compta/card-search";
import {
  centsToInput,
  parseCostInput,
  splitFormLines,
  toRows,
  type FormLine,
} from "@/lib/compta/purchase-form";
import CardPicker from "./CardPicker";

export type EditorLine = FormLine & { name: string; variantLabel: string };
export type CardLinesState = { lines: EditorLine[]; lotOn: boolean; lotTotal: string };

const input = "rounded-lg border border-white/10 bg-violet-950/60 px-2 py-1 text-sm text-white";

// Lot : recalcule les couts unitaires quand le total ou les cartes changent
function resplit(state: CardLinesState): CardLinesState {
  const total = state.lotOn ? parseCostInput(state.lotTotal) : null;
  const lines = total === null ? null : splitFormLines(total, state.lines);
  return lines ? { ...state, lines: lines as EditorLine[] } : state;
}

export default function CardLinesEditor({
  state,
  onChange,
}: {
  state: CardLinesState;
  onChange(state: CardLinesState): void;
}) {
  const nextId = useRef(0);
  const { lines, lotOn, lotTotal } = state;

  function add(card: PickerCard, variantKey: string) {
    const variant = card.variants.find((v) => v.key === variantKey);
    const line: EditorLine = {
      uid: `new-${nextId.current++}`,
      cardId: card.cardId,
      variant: variantKey,
      name: card.name,
      variantLabel: variant?.label ?? variantKey,
      sitePriceCents: variant?.sitePriceCents ?? null,
      quantity: "1",
      cost: "",
      extraCost: null,
    };
    onChange(resplit({ ...state, lines: [...lines, line] }));
  }

  const patch = (uid: string, values: Partial<EditorLine>): CardLinesState => ({
    ...state,
    lines: lines.map((l) => (l.uid === uid ? { ...l, ...values } : l)),
  });

  // Cocher reprend la somme actuelle sans toucher aux couts ; si des couts
  // manquent, on repartit le total deja saisi
  function toggleLot(on: boolean) {
    const rows = on && lines.length > 0 ? toRows(lines) : null;
    const sum = rows?.reduce((s, r) => s + r.quantity * r.unitCostCents, 0) ?? 0;
    const next = { ...state, lotOn: on, lotTotal: sum > 0 ? centsToInput(sum) : lotTotal };
    onChange(rows ? next : resplit(next));
  }

  return (
    <div className="space-y-3 rounded-lg border border-white/10 p-3">
      <CardPicker onPick={add} />
      <label className="flex items-center gap-2 text-xs font-semibold text-violet-200/80">
        <input type="checkbox" checked={lotOn} onChange={(e) => toggleLot(e.target.checked)} />
        Lot (prix total)
      </label>
      {lotOn && (
        <div className="space-y-1 text-xs text-violet-200/80">
          <label className="block space-y-1 font-semibold">
            Prix total du lot (€)
            <input
              inputMode="decimal"
              placeholder="50,00"
              value={lotTotal}
              onChange={(e) => onChange(resplit({ ...state, lotTotal: e.target.value }))}
              className={`${input} w-full`}
            />
          </label>
          <p>
            Le total est réparti selon les prix du site ; tu peux ensuite ajuster chaque coût (la
            répartition est refaite si tu changes le total, les cartes ou les quantités).
          </p>
        </div>
      )}
      {lines.length > 0 && (
        <ul className="space-y-2">
          {lines.map((l) => (
            <li key={l.uid} className="flex flex-wrap items-end gap-2 rounded-lg bg-white/5 p-2">
              <p className="min-w-0 basis-full text-sm text-white">
                {l.name} <span className="text-xs text-violet-200/80">· {l.variantLabel}</span>
              </p>
              <label className="text-xs text-violet-200/80">
                Quantité
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={l.quantity}
                  onChange={(e) =>
                    // hors lot, le cout saisi vaut pour toutes les cartes
                    onChange(resplit(patch(l.uid, { quantity: e.target.value, extraCost: null })))
                  }
                  className={`${input} block w-20`}
                />
              </label>
              <label className="text-xs text-violet-200/80">
                Coût unitaire (€)
                <input
                  inputMode="decimal"
                  value={l.cost}
                  onChange={(e) => onChange(patch(l.uid, { cost: e.target.value }))}
                  className={`${input} block w-28`}
                />
              </label>
              {l.extraCost !== null && (
                <label className="text-xs text-violet-200/80">
                  Dont la dernière à (€)
                  <input
                    inputMode="decimal"
                    value={l.extraCost}
                    onChange={(e) => onChange(patch(l.uid, { extraCost: e.target.value }))}
                    className={`${input} block w-28`}
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() =>
                  onChange(resplit({ ...state, lines: lines.filter((o) => o.uid !== l.uid) }))
                }
                className="ml-auto rounded-full bg-red-600/80 px-3 py-1 text-xs font-semibold text-white hover:bg-red-600"
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
