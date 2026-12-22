"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/compta", label: "Bilan", icon: "📊" },
  { href: "/compta/achats", label: "Achats", icon: "🧾" },
  // Hors barre mobile (place limitee) : liens en bas du Bilan
  { href: "/compta/abonnements", label: "Abonnements", icon: "🔁", desktopOnly: true },
  { href: "/compta/ventes", label: "Ventes", icon: "💶" },
  { href: "/compta/marges", label: "Marges", icon: "📈" },
  { href: "/compta/exports", label: "Exports", icon: "📥" },
  { href: "/compta/reglages", label: "Réglages", icon: "⚙️", desktopOnly: true },
];

function isActive(pathname: string, href: string) {
  return href === "/compta" ? pathname === href : pathname.startsWith(href);
}

// Barre du bas sur mobile, menu lateral des md
export default function ComptaNav() {
  const pathname = usePathname() ?? "";
  return (
    <>
      <nav
        aria-label="Navigation Compta"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-violet-300/20 bg-violet-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {ITEMS.filter((item) => !item.desktopOnly).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? "page" : undefined}
            className={`flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-semibold ${
              isActive(pathname, item.href) ? "text-fuchsia-300" : "text-violet-200/70"
            }`}
          >
            <span aria-hidden className="text-lg leading-none">{item.icon}</span>
            {item.label}
          </Link>
        ))}
      </nav>
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col gap-1 border-r border-violet-300/15 bg-violet-950/60 p-4 md:flex">
        <p className="mb-4 text-lg font-black text-white">PokeDel Compta</p>
        {ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              isActive(pathname, item.href)
                ? "bg-gradient-to-r from-violet-700 to-fuchsia-700 text-white"
                : "text-violet-100/80 hover:bg-white/10"
            }`}
          >
            <span aria-hidden>{item.icon}</span>
            {item.label}
          </Link>
        ))}
      </aside>
    </>
  );
}
