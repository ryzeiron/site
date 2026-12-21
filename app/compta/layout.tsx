import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import ComptaNav from "./components/ComptaNav";

export const metadata: Metadata = {
  title: { absolute: "PokeDel Compta" },
  applicationName: "PokeDel Compta",
  manifest: "/compta/manifest.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "PokeDel Compta", statusBarStyle: "black-translucent" },
  icons: { icon: "/compta/icon-192.png", apple: "/compta/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#2e1065",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Habillage propre a Compta (la boutique est retiree par ShopChrome)
export default function ComptaLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative z-10 flex min-h-screen bg-[#0b0820] text-white md:flex-row">
      <ComptaNav />
      <main className="min-w-0 flex-1 px-4 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))] md:px-8 md:pb-10">
        <div className="mx-auto max-w-4xl">{children}</div>
      </main>
    </div>
  );
}
