import "server-only";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { getStripeFees, saveStripeFee } from "./db";
import { listOrderChecks, listOrderItems, saveOrderCheck, saveOrderItems } from "./db-margins";
import { analyzeOrderMetadata } from "./order-items";

const STRIPE_OPTIONS = { timeout: 8000, maxNetworkRetries: 0 } as const;
const CONCURRENCY = 5;
export const TIME_BUDGET_MS = 10_000;

// Au mieux : table 0024 absente ou erreur DB, les frais continuent de marcher
async function rememberOrderItems(id: string, metadata: Record<string, string> | null) {
  try {
    const { items, cardLines, unpricedLines } = analyzeOrderMetadata(metadata);
    if (items.length > 0) await saveOrderItems(id, items);
    // apres les cartes : une commande marquee est complete en base
    await saveOrderCheck({ stripeSessionId: id, cardLines, unpricedLines });
  } catch {
    // on reessaiera a une prochaine visite
  }
}

async function runPool(
  ids: string[],
  deadline: number,
  task: (id: string) => Promise<void>,
) {
  let next = 0;
  async function worker() {
    // budget de temps global : on laisse le reste pour la prochaine visite
    while (next < ids.length && Date.now() < deadline) {
      const id = ids[next++];
      try {
        await task(id);
      } catch {
        // erreur Stripe ou DB sur cet id : on l'ignore
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
}

// Frais Stripe d'une session : 0 si aucune charge (total nul, no_payment_required),
// null si la charge existe mais n'est pas lisible (on reessaiera)
async function fetchFee(id: string): Promise<{
  fee: number | null;
  metadata: Record<string, string> | null;
}> {
  const session = await getStripe().checkout.sessions.retrieve(
    id,
    { expand: ["payment_intent.latest_charge.balance_transaction"] },
    STRIPE_OPTIONS,
  );
  return { fee: sessionFee(session), metadata: session.metadata };
}

function sessionFee(session: Stripe.Checkout.Session): number | null {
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
  options: { max?: number; deadline?: number } = {},
): Promise<Map<string, number>> {
  const fees = await getStripeFees(sessionIds);
  const missing = [...new Set(sessionIds)]
    .filter((id) => !fees.has(id))
    .slice(0, options.max ?? 25);

  await runPool(missing, options.deadline ?? Date.now() + TIME_BUDGET_MS, async (id) => {
    const { fee, metadata } = await fetchFee(id);
    if (fee != null) {
      await saveStripeFee(id, fee);
      fees.set(id, fee);
    }
    // meme lecture de session : les cartes vendues sans appel en plus
    await rememberOrderItems(id, metadata);
  });
  return fees;
}

// Rattrapage des sessions aux frais deja connus mais pas encore analysees.
// Ne leve jamais : sans la table 0024, rien n'est appele chez Stripe.
export async function fillMissingOrderItems(
  sessionIds: string[],
  options: { max?: number; deadline?: number } = {},
): Promise<void> {
  try {
    const deadline = options.deadline ?? Date.now() + TIME_BUDGET_MS;
    if (Date.now() >= deadline) return; // budget pris par les frais
    const [checks, items] = await Promise.all([
      listOrderChecks(sessionIds),
      listOrderItems(sessionIds),
    ]);
    const known = new Set([...checks, ...items].map((r) => r.stripeSessionId));
    const missing = [...new Set(sessionIds)]
      .filter((id) => !known.has(id))
      .slice(0, options.max ?? 25);
    await runPool(missing, deadline, async (id) => {
      const session = await getStripe().checkout.sessions.retrieve(id, {}, STRIPE_OPTIONS);
      await rememberOrderItems(id, session.metadata);
    });
  } catch {
    // table absente ou base indisponible : le bilan s'affiche quand meme
  }
}
