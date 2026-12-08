import "server-only";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { revalidatePublicStockCache } from "@/lib/stock";
import { sendDiscordErrorNotification } from "@/lib/discord";
import {
  confirmSessionStockReservation,
  getSettledOrderSessionIds,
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
// Payée sans commande : une alerte, puis un rappel par jour au plus.
const PAID_SNOOZE_MINUTES = 24 * 60;
// Par passage : quelques groupes et ~3 s au plus (le checkout attend ce
// passage) ; le reste est traité au passage suivant.
const DEFAULT_MAX_GROUPS = 5;
const DEFAULT_BUDGET_MS = 3000;
const MIN_STRIPE_TIMEOUT_MS = 1000;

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
  timeout: number,
): Promise<Verdict> {
  try {
    const session = await stripe.checkout.sessions.retrieve(
      sessionId,
      {},
      { timeout, maxNetworkRetries: 0 },
    );
    return sessionVerdict(session);
  } catch (error) {
    // Session inconnue de Stripe : elle ne pourra jamais être payée
    const code = (error as { code?: string } | null)?.code;
    return code === "resource_missing" ? "release" : "keep";
  }
}

// Sans id de session (crash entre réservation et création), on cherche les
// sessions créées autour de la réservation (created_at, fixe) avec le même
// reservation_id. Le panier garde le même id : une session qui a déjà sa
// commande en base (et sa réservation traitée) appartient à un achat
// précédent et ne compte pas.
async function verdictWithoutSessionId(
  stripe: Stripe,
  group: StaleCheckoutReservation,
  deadline: number,
): Promise<Verdict> {
  try {
    const gte =
      Math.floor(group.oldestAt.getTime() / 1000) - SESSION_SEARCH_MARGIN_S;
    const lte =
      Math.floor(group.newestAt.getTime() / 1000) + SESSION_SEARCH_MARGIN_S;
    const timeout = Math.max(MIN_STRIPE_TIMEOUT_MS, deadline - Date.now());
    let seen = 0;
    let open = false;
    const paidIds: string[] = [];
    for await (const session of stripe.checkout.sessions.list(
      { created: { gte, lte }, limit: 100 },
      { timeout, maxNetworkRetries: 0 },
    )) {
      seen += 1;
      if (session.metadata?.reservation_id === group.reservationId) {
        const verdict = sessionVerdict(session);
        if (verdict === "paid") paidIds.push(session.id);
        else if (verdict === "keep") open = true;
      }
      // Recherche trop longue : on garde, réexaminé plus tard
      if (seen >= SESSION_SEARCH_MAX || Date.now() > deadline) return "keep";
    }
    if (paidIds.length > 0) {
      const settled = await getSettledOrderSessionIds(paidIds);
      if (paidIds.some((id) => !settled.has(id))) return "paid";
    }
    return open ? "keep" : "release";
  } catch {
    return "keep";
  }
}

/**
 * Libère les réservations de paiement abandonnées (> 2 h, sans commande,
 * session Stripe non payée). Retourne le nombre de lignes libérées.
 * Limité à maxGroups groupes et ~budgetMs par passage.
 */
export async function releaseStaleCheckoutReservations({
  maxGroups = DEFAULT_MAX_GROUPS,
  budgetMs = DEFAULT_BUDGET_MS,
}: { maxGroups?: number; budgetMs?: number } = {}): Promise<number> {
  const deadline = Date.now() + budgetMs;
  const groups = await listStaleCheckoutReservations(
    STALE_AFTER_MINUTES,
    maxGroups,
  );
  if (groups.length === 0) return 0;

  const stripe = getStripe();
  let released = 0;

  for (const group of groups) {
    // Budget épuisé : la suite au prochain passage
    if (Date.now() > deadline) break;
    try {
      if (group.hasOrder && group.stripeSessionId) {
        if (group.orderStatus === "refunded") {
          // Commande remboursée sans que la réservation ait été rendue :
          // on remet le stock au lieu de confirmer une vente annulée.
          released += await releaseStaleCheckoutReservation(
            group.reservationId,
            group.stripeSessionId,
            STALE_AFTER_MINUTES,
          );
        } else {
          // Payé : le webhook a raté la confirmation, on répare
          await confirmSessionStockReservation(group.stripeSessionId);
        }
        continue;
      }

      const sessionId = group.stripeSessionId;
      const verdict =
        sessionId && sessionId.startsWith("cs_")
          ? await verdictForSessionId(
              stripe,
              sessionId,
              Math.max(MIN_STRIPE_TIMEOUT_MS, deadline - Date.now()),
            )
          : await verdictWithoutSessionId(stripe, group, deadline);

      if (verdict !== "release") {
        if (verdict === "paid") {
          // Mis de côté 24 h ensuite : une alerte par jour au plus
          await sendDiscordErrorNotification({
            title: "Paiement Stripe sans commande",
            message: `Réservation ${group.reservationId} (session ${
              group.stripeSessionId ?? "inconnue"
            }) : session Stripe payée mais aucune commande en base (ou commande dont la réservation n'a pas été confirmée). Stock toujours réservé, à vérifier (renvoyer l'événement depuis Stripe crée la commande). Rappel dans 24 h si rien ne change.`,
            route: "lib/stale-reservations",
          }).catch(() => {});
        }
        // Gardé volontairement : réexaminé seulement après un nouveau délai
        await touchStaleCheckoutReservation(
          group.reservationId,
          group.stripeSessionId,
          verdict === "paid" ? PAID_SNOOZE_MINUTES : 0,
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
