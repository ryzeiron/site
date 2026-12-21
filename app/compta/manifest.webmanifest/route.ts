// Manifeste PWA de PokeDel Compta
export const dynamic = "force-static";

export function GET() {
  const manifest = {
    name: "PokeDel Compta",
    short_name: "Compta",
    start_url: "/compta",
    scope: "/compta",
    display: "standalone",
    background_color: "#0b1240",
    theme_color: "#2e1065",
    lang: "fr",
    icons: [
      { src: "/compta/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/compta/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
