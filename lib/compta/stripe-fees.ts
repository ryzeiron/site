import "server-only";
import { getStripe } from "@/lib/stripe";
import { getStripeFees, saveStripeFee } from "./db";

const STRIPE_OPTIONS = { timeout: 8000, maxNetworkRetries: 0 } as const;
const CONCURRENCY = 5;

// Frais Stripe d'une session, ou null si pas de charge (non payee, etc.)
async function fetchFee(id: string): Promise<number | null> {
  const session = await getStripe().checkout.sessions.retrieve(
    id,
    { expand: ["payment_intent.latest_charge.balance_transaction"] },
    STRIPE_OPTIONS,
  );
  const pi = session.payment_intent;
  if (!pi || typeof pi === "string") return null;
  const charge = pi.latest_charge;
  if (!charge || typeof charge === "string") return null;
  const bt = charge.balance_transaction;
  if (!bt || typeof bt === "string") return null;
  return bt.fee;
}

// Renvoie les frais connus + ceux recuperes (au plus `max` inconnus par appel)
export async function fillMissingStripeFees(
  sessionIds: string[],
  options: { max?: number } = {},
): Promise<Map<string, number>> {
  const fees = await getStripeFees(sessionIds);
  const missing = [...new Set(sessionIds)]
    .filter((id) => !fees.has(id))
    .slice(0, options.max ?? 25);

  let next = 0;
  async function worker() {
    while (next < missing.length) {
      const id = missing[next++];
      try {
        const fee = await fetchFee(id);
        if (fee == null) continue;
        await saveStripeFee(id, fee);
        fees.set(id, fee);
      } catch {
        // erreur Stripe ou DB sur cet id : on l'ignore
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker),
  );
  return fees;
}
