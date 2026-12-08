import "server-only";
import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import type { VariantKey } from "@/lib/catalog";

export type StockReservationItem = {
  cardId: string;
  variant: VariantKey;
  quantity: number;
  initialStock: number;
};

let sqlSingleton: NeonQueryFunction<false, false> | null = null;

function getReservationSql() {
  if (!sqlSingleton) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error(
        "DATABASE_URL manquante. Ajoute-la dans .env.local ou sur Vercel.",
      );
    }
    sqlSingleton = neon(url);
  }

  return sqlSingleton!;
}

/**
 * Une réservation payée quitte l'id du panier (permanent côté client) pour un
 * id propre à la commande : le même panier peut racheter la même carte plus
 * tard sans heurter la clé primaire (reservation_id, card_id, variant).
 * Les lignes d'une commande se retrouvent ensuite par stripe_session_id.
 */
export function orderReservationId(stripeSessionId: string) {
  return `order:${stripeSessionId}`;
}

export async function reserveStockItems(
  reservationId: string,
  items: StockReservationItem[],
  status: "cart" | "reserved" = "reserved",
) {
  if (items.length === 0) return;

  const sql = getReservationSql();

  await sql`
    DELETE FROM stock_reservations
    WHERE reservation_id = ${reservationId}
      AND status = 'released'
  `;
  // Anciennes commandes confirmées encore rangées sous l'id du panier
  // (avant orderReservationId) : on les range sous l'id de leur commande.
  await sql`
    UPDATE stock_reservations
    SET reservation_id = 'order:' || stripe_session_id
    WHERE reservation_id = ${reservationId}
      AND status = 'confirmed'
      AND stripe_session_id IS NOT NULL
  `;

  type DoneItem = { cardId: string; variant: string; quantity: number };
  const done: DoneItem[] = [];

  async function rollback() {
    for (const it of done) {
      try {
        await sql`
          UPDATE stock_overrides
          SET stock = stock_overrides.stock + ${it.quantity}, updated_at = now()
          WHERE card_id = ${it.cardId} AND variant = ${it.variant}
        `;
        await sql`
          DELETE FROM stock_reservations
          WHERE reservation_id = ${reservationId}
            AND card_id = ${it.cardId}
            AND variant = ${it.variant}
        `;
      } catch {
        // best-effort
      }
    }
  }

  for (const item of items) {
    const variant = String(item.variant);
    let inserted: { reservation_id: string }[] = [];
    try {
      inserted = (await sql`
        WITH upsert AS (
          INSERT INTO stock_overrides (card_id, variant, stock, updated_at)
          VALUES (
            ${item.cardId},
            ${variant},
            ${item.initialStock - item.quantity},
            now()
          )
          ON CONFLICT (card_id, variant) DO UPDATE
            SET stock = stock_overrides.stock - ${item.quantity},
                updated_at = now()
            WHERE stock_overrides.stock >= ${item.quantity}
          RETURNING card_id, variant
        )
        INSERT INTO stock_reservations (
          reservation_id, card_id, variant, quantity, status, created_at, updated_at
        )
        SELECT
          ${reservationId},
          upsert.card_id,
          upsert.variant,
          ${item.quantity},
          ${status},
          now(),
          now()
        FROM upsert
        RETURNING reservation_id
      `) as { reservation_id: string }[];
    } catch (e) {
      await rollback();
      throw e instanceof Error
        ? e
        : new Error("Erreur lors de la réservation du stock.");
    }

    if (inserted.length === 0) {
      await rollback();
      throw new Error(
        "Stock insuffisant : une carte du panier vient peut-être d'être réservée par un autre client.",
      );
    }

    done.push({ cardId: item.cardId, variant, quantity: item.quantity });
  }
}

/**
 * Reconcile a cart's reservations with new items.
 * Releases everything currently reserved as 'cart' for the given cartId,
 * then re-reserves the new items as 'cart'.
 * If insufficient stock, the previous cart reservation is restored.
 */
export async function syncCartReservation(
  cartId: string,
  items: StockReservationItem[],
) {
  const sql = getReservationSql();

  // Get current cart reservations to be able to restore on failure
  const previous = (await sql`
    SELECT card_id, variant, quantity FROM stock_reservations
    WHERE reservation_id = ${cartId} AND status = 'cart'
  `) as { card_id: string; variant: string; quantity: number }[];

  // Release current cart reservations
  await releaseCartReservation(cartId);

  if (items.length === 0) return;

  try {
    await reserveStockItems(cartId, items, "cart");
  } catch (e) {
    // Restore previous cart reservation
    if (previous.length > 0) {
      const restoreItems = previous.map((p) => ({
        cardId: p.card_id,
        variant: p.variant,
        quantity: p.quantity,
        // initialStock unused since the row already exists in stock_overrides
        initialStock: p.quantity,
      }));
      try {
        await reserveStockItems(cartId, restoreItems, "cart");
      } catch {
        // best-effort
      }
    }
    throw e;
  }
}

export async function releaseCartReservation(cartId: string) {
  const sql = getReservationSql();
  // Libère aussi les réservations 'reserved' avec stripe_session_id='pending'
  // (cas : l'utilisateur a clique sur "passer au paiement" puis est revenu
  // en arrière sans payer). On ne touche pas aux réservations confirmées
  // (status='confirmed') ni aux 'reserved' avec un vrai session_id.
  const released = (await sql`
    DELETE FROM stock_reservations
    WHERE reservation_id = ${cartId}
      AND (
        status = 'cart'
        OR (status = 'reserved' AND stripe_session_id = 'pending')
      )
    RETURNING card_id, variant, quantity
  `) as { card_id: string; variant: string; quantity: number }[];

  for (const r of released) {
    await sql`
      UPDATE stock_overrides
      SET stock = stock_overrides.stock + ${r.quantity},
          updated_at = now()
      WHERE card_id = ${r.card_id} AND variant = ${r.variant}
    `;
  }
}

/**
 * Libère les réservations 'cart' inactives depuis plus de N minutes.
 * Retourne le nombre de lignes libérées.
 */
export async function cleanupExpiredCartReservations(
  olderThanMinutes = 30,
): Promise<number> {
  const sql = getReservationSql();
  const rows = (await sql`
    WITH expired AS (
      DELETE FROM stock_reservations
      WHERE status = 'cart'
        AND updated_at < now() - (${olderThanMinutes} || ' minutes')::interval
      RETURNING card_id, variant, quantity
    ),
    restored AS (
      UPDATE stock_overrides
      SET stock = stock_overrides.stock + expired.quantity,
          updated_at = now()
      FROM expired
      WHERE stock_overrides.card_id = expired.card_id
        AND stock_overrides.variant = expired.variant
      RETURNING 1
    )
    SELECT count(*)::int AS n FROM expired
  `) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/**
 * Upgrade an existing cart reservation to a checkout-grade 'reserved' status.
 * Used at checkout to lock the stock for the Stripe session without
 * double-decrementing.
 */
export async function upgradeCartToReserved(
  cartId: string,
  stripeSessionId: string,
): Promise<number> {
  const sql = getReservationSql();
  // Idempotent : upgrade 'cart' OU rafraîchit une 'reserved'+'pending' existante
  // (cas : utilisateur revenu de Stripe sans payer puis re-clique sur paiement).
  const updated = (await sql`
    UPDATE stock_reservations
    SET status = 'reserved',
        stripe_session_id = ${stripeSessionId},
        updated_at = now()
    WHERE reservation_id = ${cartId}
      AND (
        status = 'cart'
        OR (status = 'reserved' AND stripe_session_id = 'pending')
      )
    RETURNING card_id
  `) as { card_id: string }[];
  return updated.length;
}

/**
 * Paiement reçu : confirme les lignes 'reserved' de CETTE session (ou sans
 * session : crash entre la création Stripe et l'attache) et les range sous
 * orderReservationId. Une ligne d'une autre session n'est jamais touchée.
 * Renvoie le nombre de lignes confirmées pour cette session, celles déjà
 * rangées par un passage précédent comprises (idempotent).
 */
export async function confirmStockReservation(
  reservationId: string,
  stripeSessionId: string,
): Promise<number> {
  const sql = getReservationSql();
  const orderId = orderReservationId(stripeSessionId);

  const rows = (await sql`
    WITH confirmed AS (
      UPDATE stock_reservations
      SET status = 'confirmed',
          stripe_session_id = ${stripeSessionId},
          reservation_id = ${orderId},
          updated_at = now()
      WHERE reservation_id = ${reservationId}
        AND status = 'reserved'
        AND (stripe_session_id = ${stripeSessionId} OR stripe_session_id IS NULL)
      RETURNING card_id
    )
    SELECT
      (SELECT count(*) FROM confirmed)::int
      + (
        SELECT count(*) FROM stock_reservations
        WHERE reservation_id = ${orderId} AND status = 'confirmed'
      )::int AS n
  `) as { n: number }[];

  return rows[0]?.n ?? 0;
}

/**
 * Libère les réservations 'reserved' d'un panier pour UNE session Stripe
 * (null = lignes pas encore rattachées à une session) et remet le stock.
 * Une seule requête : soit tout est libéré, soit rien (un nouvel essai
 * retrouve donc les lignes si la base a planté). Les lignes des autres
 * sessions (ex. payée, en attente du webhook) ne sont jamais touchées.
 */
export async function releaseStockReservation(
  reservationId: string,
  stripeSessionId: string | null,
): Promise<number> {
  const sql = getReservationSql();

  const rows = (await sql`
    WITH released AS (
      UPDATE stock_reservations
      SET status = 'released',
          updated_at = now()
      WHERE reservation_id = ${reservationId}
        AND status = 'reserved'
        AND stripe_session_id IS NOT DISTINCT FROM ${stripeSessionId}::text
      RETURNING card_id, variant, quantity
    ),
    restored AS (
      UPDATE stock_overrides
      SET stock = stock_overrides.stock + released.quantity,
          updated_at = now()
      FROM released
      WHERE stock_overrides.card_id = released.card_id
        AND stock_overrides.variant = released.variant
      RETURNING 1
    )
    SELECT count(*)::int AS n FROM released
  `) as { n: number }[];

  return rows[0]?.n ?? 0;
}

export type StaleCheckoutReservation = {
  reservationId: string;
  stripeSessionId: string | null;
  hasOrder: boolean;
  // Statut de la commande liée (null si aucune)
  orderStatus: string | null;
  // Dates de création des lignes : ne bougent jamais (contrairement à
  // updated_at, remis à jour quand un groupe est gardé)
  oldestAt: Date;
  newestAt: Date;
};

/**
 * Réservations de paiement ('reserved') plus vieilles que N minutes,
 * groupées par panier + session Stripe.
 */
export async function listStaleCheckoutReservations(
  olderThanMinutes: number,
  limit = 25,
): Promise<StaleCheckoutReservation[]> {
  const sql = getReservationSql();
  const rows = (await sql`
    SELECT
      r.reservation_id,
      r.stripe_session_id,
      (
        SELECT o.status FROM orders o WHERE o.id = r.stripe_session_id
      ) AS order_status,
      min(r.created_at) AS oldest_at,
      max(r.created_at) AS newest_at
    FROM stock_reservations r
    WHERE r.status = 'reserved'
      AND r.updated_at < now() - (${olderThanMinutes} || ' minutes')::interval
    GROUP BY r.reservation_id, r.stripe_session_id
    ORDER BY min(r.updated_at)
    LIMIT ${limit}
  `) as {
    reservation_id: string;
    stripe_session_id: string | null;
    order_status: string | null;
    oldest_at: string | Date;
    newest_at: string | Date;
  }[];

  return rows.map((r) => ({
    reservationId: r.reservation_id,
    stripeSessionId: r.stripe_session_id,
    hasOrder: r.order_status !== null,
    orderStatus: r.order_status,
    oldestAt: new Date(r.oldest_at),
    newestAt: new Date(r.newest_at),
  }));
}

/**
 * Libère un groupe de réservations périmées (même panier, même session),
 * seulement les lignes toujours plus vieilles que N minutes.
 */
export async function releaseStaleCheckoutReservation(
  reservationId: string,
  stripeSessionId: string | null,
  olderThanMinutes: number,
): Promise<number> {
  const sql = getReservationSql();
  const rows = (await sql`
    WITH released AS (
      UPDATE stock_reservations
      SET status = 'released',
          updated_at = now()
      WHERE reservation_id = ${reservationId}
        AND status = 'reserved'
        AND stripe_session_id IS NOT DISTINCT FROM ${stripeSessionId}::text
        AND updated_at < now() - (${olderThanMinutes} || ' minutes')::interval
      RETURNING card_id, variant, quantity
    ),
    restored AS (
      UPDATE stock_overrides
      SET stock = stock_overrides.stock + released.quantity,
          updated_at = now()
      FROM released
      WHERE stock_overrides.card_id = released.card_id
        AND stock_overrides.variant = released.variant
      RETURNING 1
    )
    SELECT count(*)::int AS n FROM released
  `) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/**
 * Groupe gardé volontairement (session ouverte, payée sans commande, erreur
 * Stripe) : on repousse updated_at pour qu'il ne soit réexaminé qu'après un
 * nouveau délai et ne bloque pas les groupes plus récents. snoozeMinutes > 0
 * le met de côté plus longtemps (updated_at dans le futur). La recherche de
 * session se fait sur created_at, qui ne bouge pas.
 */
export async function touchStaleCheckoutReservation(
  reservationId: string,
  stripeSessionId: string | null,
  snoozeMinutes = 0,
): Promise<number> {
  const sql = getReservationSql();
  const rows = (await sql`
    UPDATE stock_reservations
    SET updated_at = now() + (${snoozeMinutes} || ' minutes')::interval
    WHERE reservation_id = ${reservationId}
      AND status = 'reserved'
      AND stripe_session_id IS NOT DISTINCT FROM ${stripeSessionId}::text
    RETURNING card_id
  `) as { card_id: string }[];
  return rows.length;
}

/**
 * La commande existe déjà (paiement reçu) mais la réservation de cette
 * session est restée 'reserved' : on la passe en 'confirmed' (rangée sous
 * orderReservationId) sans toucher au stock. Sert au filet de sécurité et au
 * remboursement sans remise en stock.
 */
export async function confirmSessionStockReservation(
  stripeSessionId: string,
): Promise<number> {
  const sql = getReservationSql();
  const rows = (await sql`
    UPDATE stock_reservations
    SET status = 'confirmed',
        reservation_id = ${orderReservationId(stripeSessionId)},
        updated_at = now()
    WHERE stripe_session_id = ${stripeSessionId}
      AND status = 'reserved'
    RETURNING card_id
  `) as { card_id: string }[];
  return rows.length;
}

/**
 * Parmi ces sessions Stripe, celles qui ont déjà leur commande en base ET
 * une réservation déjà traitée (confirmée ou rendue) : achat précédent du
 * même panier, réglé. Une commande sans réservation traitée n'en fait pas
 * partie (ses lignes sont peut-être justement celles examinées).
 */
export async function getSettledOrderSessionIds(
  stripeSessionIds: string[],
): Promise<Set<string>> {
  if (stripeSessionIds.length === 0) return new Set();
  const sql = getReservationSql();
  const rows = (await sql`
    SELECT o.id FROM orders o
    WHERE o.id = ANY(${stripeSessionIds}::text[])
      AND EXISTS (
        SELECT 1 FROM stock_reservations r
        WHERE r.stripe_session_id = o.id
          AND r.status IN ('confirmed', 'released')
      )
  `) as { id: string }[];
  return new Set(rows.map((row) => row.id));
}

// Rattache à la session Stripe les lignes que ce checkout vient de réserver
// (encore sans session) ; celles d'une autre session ne sont jamais réécrites.
export async function attachStockReservationSession(
  reservationId: string,
  stripeSessionId: string,
) {
  const sql = getReservationSql();

  await sql`
    UPDATE stock_reservations
    SET stripe_session_id = ${stripeSessionId},
        updated_at = now()
    WHERE reservation_id = ${reservationId}
      AND status = 'reserved'
      AND stripe_session_id IS NULL
  `;
}

// Lignes reservees sans session Stripe creees il y a moins de 2 minutes :
// un autre paiement de ce panier est en train d'etre cree (deux onglets,
// double clic). Les liberer volerait la reservation de cet autre paiement.
export async function hasRecentUnattachedReservation(
  reservationId: string,
  seconds = 120,
): Promise<boolean> {
  const sql = getReservationSql();
  const rows = (await sql`
    SELECT 1
    FROM stock_reservations
    WHERE reservation_id = ${reservationId}
      AND status = 'reserved'
      AND stripe_session_id IS NULL
      AND created_at > now() - make_interval(secs => ${seconds})
    LIMIT 1
  `) as unknown[];
  return rows.length > 0;
}

export async function getReservedStockReservationSessionIds(
  reservationId: string,
): Promise<string[]> {
  const sql = getReservationSql();

  const rows = (await sql`
    SELECT DISTINCT stripe_session_id
    FROM stock_reservations
    WHERE reservation_id = ${reservationId}
      AND status = 'reserved'
      AND stripe_session_id IS NOT NULL
  `) as { stripe_session_id: string | null }[];

  return rows
    .map((row) => row.stripe_session_id)
    .filter((sessionId): sessionId is string => Boolean(sessionId));
}

/**
 * Lit les réservations actives du panier de l'utilisateur (statut 'cart' ou
 * 'reserved'+'pending' pour le cas ou il est revenu de Stripe sans payer).
 * Sert au checkout pour ne pas voir comme "stock 0" ce que l'utilisateur a déjà
 * dans son propre panier.
 */
export async function getCartReservations(
  cartId: string,
): Promise<{ cardId: string; variant: string; quantity: number }[]> {
  const sql = getReservationSql();
  const rows = (await sql`
    SELECT card_id, variant, quantity
    FROM stock_reservations
    WHERE reservation_id = ${cartId}
      AND (
        status = 'cart'
        OR (status = 'reserved' AND stripe_session_id = 'pending')
      )
  `) as { card_id: string; variant: string; quantity: number }[];
  return rows.map((r) => ({
    cardId: r.card_id,
    variant: r.variant,
    quantity: r.quantity,
  }));
}

/**
 * Annulation d'une commande payée : remet en stock exactement ce que la
 * réservation de cette session Stripe avait retiré ('confirmed', ou encore
 * 'reserved' si le webhook n'a pas confirmé), et passe ces lignes en
 * 'released' dans la même requête. Recherche par session (les lignes
 * confirmées ne portent plus l'id du panier). Idempotent : une ligne déjà
 * 'released' n'est plus touchée. `restored` est false si la ligne
 * stock_overrides n'existe plus (stock à corriger à la main).
 */
export async function releaseConfirmedStockReservation(
  stripeSessionId: string,
): Promise<
  { cardId: string; variant: string; quantity: number; restored: boolean }[]
> {
  const sql = getReservationSql();
  const rows = (await sql`
    WITH released AS (
      UPDATE stock_reservations
      SET status = 'released',
          updated_at = now()
      WHERE stripe_session_id = ${stripeSessionId}
        AND status IN ('confirmed', 'reserved')
      RETURNING card_id, variant, quantity
    ),
    restored AS (
      UPDATE stock_overrides
      SET stock = stock_overrides.stock + released.quantity,
          updated_at = now()
      FROM released
      WHERE stock_overrides.card_id = released.card_id
        AND stock_overrides.variant = released.variant
      RETURNING stock_overrides.card_id, stock_overrides.variant
    )
    SELECT
      released.card_id,
      released.variant,
      released.quantity,
      EXISTS (
        SELECT 1 FROM restored
        WHERE restored.card_id = released.card_id
          AND restored.variant = released.variant
      ) AS restored
    FROM released
  `) as {
    card_id: string;
    variant: string;
    quantity: number;
    restored: boolean;
  }[];

  return rows.map((r) => ({
    cardId: r.card_id,
    variant: r.variant,
    quantity: Number(r.quantity),
    restored: Boolean(r.restored),
  }));
}
