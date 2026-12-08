import { NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { isAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { getStripe } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHECK_DAYS = 7;
const MAX_SESSIONS = 1000;

type MissingPayment = {
  sessionId: string;
  amountCents: number | null;
  currency: string;
  email: string | null;
  name: string | null;
  createdAt: string;
  dashboardUrl: string;
};

function dashboardUrl(
  sessionId: string,
  paymentIntentId: string | null,
  livemode: boolean,
) {
  const base = `https://dashboard.stripe.com${livemode ? "" : "/test"}`;
  return paymentIntentId
    ? `${base}/payments/${paymentIntentId}`
    : `${base}/search?query=${encodeURIComponent(sessionId)}`;
}

// Compare les paiements Stripe des 7 derniers jours avec les commandes en base.
export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorise." }, { status: 401 });
  }

  try {
    const since = Math.floor(Date.now() / 1000) - CHECK_DAYS * 24 * 60 * 60;
    const sessions = await getStripe()
      .checkout.sessions.list({
        created: { gte: since },
        status: "complete",
        limit: 100,
      })
      .autoPagingToArray({ limit: MAX_SESSIONS });

    const paid = sessions.filter((s) => s.payment_status === "paid");
    const paidIds = paid.map((s) => s.id);

    const known = new Set<string>();
    if (paidIds.length > 0) {
      const rows = await getDb()
        .select({ stripeSessionId: orders.stripeSessionId })
        .from(orders)
        .where(inArray(orders.stripeSessionId, paidIds));
      for (const row of rows) known.add(row.stripeSessionId);
    }

    const missing: MissingPayment[] = paid
      .filter((s) => !known.has(s.id))
      .map((s) => {
        const paymentIntentId =
          typeof s.payment_intent === "string"
            ? s.payment_intent
            : (s.payment_intent?.id ?? null);
        return {
          sessionId: s.id,
          amountCents: s.amount_total,
          currency: s.currency ?? "eur",
          email: s.customer_details?.email ?? null,
          name: s.customer_details?.name ?? null,
          createdAt: new Date(s.created * 1000).toISOString(),
          dashboardUrl: dashboardUrl(s.id, paymentIntentId, s.livemode),
        };
      });

    return NextResponse.json({
      ok: true,
      days: CHECK_DAYS,
      checked: paid.length,
      truncated: sessions.length >= MAX_SESSIONS,
      missing,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
