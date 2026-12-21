"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

// Habillage de la boutique ; /compta a son propre habillage.
// Les blocs serveur (Header...) arrivent en props car ils ne sont pas importables ici.
export default function ShopChrome({
  top,
  back,
  bottom,
  children,
}: {
  top: ReactNode;
  back: ReactNode;
  bottom: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  if (pathname === "/compta" || pathname?.startsWith("/compta/")) {
    return <>{children}</>;
  }
  return (
    <>
      {top}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
        <div className="mb-4">{back}</div>
        {children}
      </main>
      {bottom}
    </>
  );
}
