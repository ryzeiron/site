import { NextResponse } from "next/server";
import { isFirstOrderPromoEnabledCached } from "@/lib/first-order-promo";

export const dynamic = "force-dynamic";

// La banderole -10 % ne s'affiche que si le code BIENVENUE est actif (admin > Promos).
export async function GET() {
  const enabled = await isFirstOrderPromoEnabledCached();
  return NextResponse.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
}
