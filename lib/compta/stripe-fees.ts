import "server-only";
import { getStripe } from "@/lib/stripe";
import { getStripeFees, saveStripeFee } from "./db";

const STRIPE_OPTIONS = { timeout: 8000, maxNetworkRetries: 0 } as const;
const CONCURRENCY = 5;
const TIME_BUDGET_MS = 10_000;

// Frais Stripe d'une session : 0 si aucune charge (total nul, no_payment_required),
// null si la charge existe mais n'est pas lisible (on reessaiera)
async function fetchFee(id: string): Promise<number | null> {
  const session = await getStripe().checkout.sessions.retrieve(
    id,
    { expand: ["payment_intent.latest_charge.balance_transaction"] },
    STRIPE_OPTIONS,
  );
  const pi = session.payment_intent;
  if (!pi) {
    // pas de paiement : rien a facturer
    if (session.amount_total === 0 || session.payment_status === "no_payment_required") return 0;
    return null;
  }
  if (typeof pi === "string") return null;
  const charge = pi.latest_charge;
  if (!charge) return pi.amount === 0 ? 0 : null;
  if (typeof charge === "string") return null;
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
  const deadline = Date.now() + TIME_BUDGET_MS;
  async function worker() {
    // budget de temps global : on laisse le reste pour la prochaine visite
    while (next < missing.length && Date.now() < deadline) {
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
