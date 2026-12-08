import { NextResponse } from "next/server";
import { cleanupExpiredCartReservations } from "@/lib/stock-reservations";
import { releaseStaleCheckoutReservations } from "@/lib/stale-reservations";

export const runtime = "nodejs";

/**
 * Cron : libère les réservations 'cart' anciennes (>30 min) et les
 * paiements abandonnés (>2 h). Sécurité : header CRON_SECRET obligatoire.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    // Sans secret configuré, la route reste fermée
    return NextResponse.json(
      { error: "CRON_SECRET manquante." },
      { status: 503 },
    );
  }
  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const released = await cleanupExpiredCartReservations(30);
    const staleCheckoutReleased = await releaseStaleCheckoutReservations({
      maxGroups: 25,
      budgetMs: 20_000,
    });
    return NextResponse.json({ ok: true, released, staleCheckoutReleased });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
