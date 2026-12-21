"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DeleteSaleButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (!window.confirm("Supprimer cette vente ?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/compta/sales/${id}`, { method: "DELETE" });
      if (!res.ok) window.alert("Suppression impossible.");
      else router.refresh();
    } catch {
      window.alert("Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label="Supprimer la vente"
      className="rounded-full bg-red-600/80 px-3 py-1 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
    >
      Supprimer
    </button>
  );
}
