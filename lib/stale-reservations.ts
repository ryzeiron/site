import "server-only";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { revalidatePublicStockCache } from "@/lib/stock";
import { sendDiscordErrorNotification } from "@/lib/discord";
import {
  confirmStaleCheckoutReservation,
  listStaleCheckoutReservations,
  releaseStaleCheckoutReservation,
  touchStaleCheckoutReservation,
  type StaleCheckoutReservation,
} from "@/lib/stock-reservations";

// Filet de sécurité : une réservation de paiement de plus de 2 h sans commande
// et dont la session Stripe n'est pas payée est rendue au stock.
const STALE_AFTER_MINUTES = 120;
const THROTTLE_MS = 10 * 60 * 1000;
// Marge autour de la réservation pour retrouver sa session Stripe par date
const SESSION_SEARCH_MARGIN_S = 15 * 60;
const SESSION_SEARCH_MAX = 300;

let lastRunAt = 0;
let running: Promise<number> | null = null;

// paid : session payée / terminée mais aucune commande en base (anomalie)
type Verdict = "release" | "keep" | "paid";

function isPaidOrComplete(session: Stripe.Checkout.Session) {
  return (
    session.status === "complete" ||
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required"
  );
}

function sessionVerdict(session: Stripe.Checkout.Session): Verdict {
  if (isPaidOrComplete(session)) return "paid";
  if (session.status === "open") return "keep";
  return "release";
}

async function verdictForSessionId(
  stripe: Stripe,
  sessionId: string,
): Promise<Verdict> {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return sessionVerdict(session);
  } catch (error) {
    // Session inconnue de Stripe : elle ne pourra jamais être payée
    const code = (error as { code?: string } | null)?.code;
    return code === "resource_missing" ? "release" : "keep";
  }
}

// Sans id de session (crash entre réservation et création), on cherche les
// sessions créées autour de la réservation avec le même reservation_id.
async function verdictWithoutSessionId(
  stripe: Stripe,
  group: StaleCheckoutReservation,
): Promise<Verdict> {
  try {
    const gte =
      Math.floor(group.oldestAt.getTime() / 1000) - SESSION_SEARCH_MARGIN_S;
    const lte =
      Math.floor(group.newestAt.getTime() / 1000) + SESSION_SEARCH_MARGIN_S;
    let seen = 0;
    for await (const session of stripe.checkout.sessions.list({
      created: { gte, lte },
      limit: 100,
    })) {
      seen += 1;
      if (session.metadata?.reservation_id === group.reservationId) {
        const verdict = sessionVerdict(session);
        if (verdict !== "release") return verdict;
      }
      if (seen >= SESSION_SEARCH_MAX) return "keep";
    }
    return "release";
  } catch {
    return "keep";
  }
}

/**
 * Libère les réservations de paiement abandonnées (> 2 h, sans commande,
 * session Stripe non payée). Retourne le nombre de lignes libérées.
 */
export async function releaseStaleCheckoutReservations(): Promise<number> {
  const groups = await listStaleCheckoutReservations(STALE_AFTER_MINUTES);
  if (groups.length === 0) return 0;

  const stripe = getStripe();
  let released = 0;

  for (const group of groups) {
    try {
      if (group.hasOrder && group.stripeSessionId) {
        // Payé : le webhook a raté la confirmation, on répare
        await confirmStaleCheckoutReservation(
          group.reservationId,
          group.stripeSessionId,
        );
        continue;
      }

      const sessionId = group.stripeSessionId;
      const verdict =
        sessionId && sessionId.startsWith("cs_")
          ? await verdictForSessionId(stripe, sessionId)
          : await verdictWithoutSessionId(stripe, group);

      if (verdict !== "release") {
        if (verdict === "paid") {
          // Une seule alerte : le groupe est ensuite mis de côté (updated_at)
          await sendDiscordErrorNotification({
            title: "Paiement Stripe sans commande",
            message: `Réservation ${group.reservationId} (session ${
              group.stripeSessionId ?? "inconnue"
            }) : session Stripe payée mais aucune commande en base. Stock toujours réservé, à vérifier.`,
            route: "lib/stale-reservations",
          }).catch(() => {});
        }
        // Gardé volontairement : réexaminé seulement après un nouveau délai
        await touchStaleCheckoutReservation(
          group.reservationId,
          group.stripeSessionId,
        );
        continue;
      }

      released += await releaseStaleCheckoutReservation(
        group.reservationId,
        group.stripeSessionId,
        STALE_AFTER_MINUTES,
      );
    } catch {
      // on passe au groupe suivant
    }
  }

  if (released > 0) {
    try {
      revalidatePublicStockCache();
    } catch {
      // le cache se mettra à jour plus tard
    }
  }

  return released;
}

/**
 * Version limitée à un passage toutes les 10 min par instance serveur.
 * À appeler depuis des routes qui touchent déjà la base (pas de timer).
 */
export function releaseStaleCheckoutReservationsThrottled(): Promise<number> {
  const now = Date.now();
  if (running || now - lastRunAt < THROTTLE_MS) return Promise.resolve(0);
  lastRunAt = now;
  running = releaseStaleCheckoutReservations()
    .catch(() => 0)
    .finally(() => {
      running = null;
    });
  return running;
}
