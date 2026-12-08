"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LogoutAllDevicesButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  return (
    <button
      type="button"
      disabled={loading}
      onClick={async () => {
        if (
          !window.confirm(
            "Déconnecter tous les appareils connectés à l'admin, y compris celui-ci ?",
          )
        ) {
          return;
        }
        setLoading(true);
        const res = await fetch("/api/admin/logout-all", { method: "POST" });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          window.alert(data.error ?? "Erreur inconnue.");
          setLoading(false);
          return;
        }
        router.push("/admin/login");
        router.refresh();
      }}
      className="rounded bg-red-500/15 hover:bg-red-500/25 text-red-100 px-4 py-2 text-sm"
    >
      {loading ? "..." : "Déconnecter tous les appareils"}
    </button>
  );
}
