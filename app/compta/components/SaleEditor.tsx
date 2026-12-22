"use client";

import { useState } from "react";
import SaleForm, { type EditableSale } from "./SaleForm";
import type { PlatformFeeRule } from "@/lib/compta/types";

// Le formulaire n'est monte qu'a l'ouverture : pas de recherche par vente
export default function SaleEditor({
  sale,
  rules,
  cardsNotice,
}: {
  sale: EditableSale;
  rules: PlatformFeeRule[];
  cardsNotice: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white hover:bg-white/10"
      >
        {open ? "Fermer" : "Modifier"}
      </button>
      {open && <SaleForm sale={sale} rules={rules} cardsNotice={cardsNotice} />}
    </div>
  );
}
