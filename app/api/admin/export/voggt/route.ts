import { isAdmin } from "@/lib/admin/auth";
import { normalizeSiteUrl } from "@/lib/site-url";
import { buildVoggtCsv, type VoggtExportOptions } from "@/lib/voggt-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function number(params: URLSearchParams, key: string, fallback: number, min: number, max: number) {
  const raw = params.get(key);
  const value = Number((raw ?? "").replace(",", "."));
  if (!raw || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return new Response("Non autorise.", { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const options: VoggtExportOptions = {
    scope: (params.get("scope") ?? "").trim().slice(0, 80),
    minPrice: number(params, "minPrice", 0, 0, 100_000),
    maxQuantity: Math.round(number(params, "maxQuantity", 0, 0, 100_000)),
    priceAdjustPercent: number(params, "priceAdjustPercent", 0, -90, 300),
    // Case cochee par defaut dans le formulaire.
    withCondition: params.has("submitted") ? params.get("withCondition") === "1" : true,
    siteUrl: normalizeSiteUrl(
      process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://")
        ? process.env.NEXT_PUBLIC_SITE_URL
        : "https://www.pokedel62.fr",
    ),
  };

  const { csv } = await buildVoggtCsv(options);
  const date = new Date().toISOString().slice(0, 10);
  const suffix = options.scope ? `-${options.scope.replace(/[^a-z0-9-]+/gi, "-")}` : "";

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="voggt-inventaire${suffix}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
