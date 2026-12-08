import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { and, eq, ne, sql } from "drizzle-orm";
import { isAdmin } from "@/lib/admin/auth";
import { resolveVariant, type VariantKey } from "@/lib/catalog";
import { getCardsByIds } from "@/lib/custom-cards";
import { getDb } from "@/lib/db/client";
import { orders, stockOverrides } from "@/lib/db/schema";
import {
  discordAdminUrl,
  sendDiscordErrorNotification,
  sendDiscordNotification,
} from "@/lib/discord";
import { sendOrderRefundedEmail } from "@/lib/email";
import { refundOrderPoints } from "@/lib/loyalty";
import { ORDER_STATUS_LABELS, orderStatusLabel } from "@/lib/order-status";
import { incrementSleeveStock } from "@/lib/sleeves";
import { revalidatePublicStockCache } from "@/lib/stock";
import {
  confirmSessionStockReservation,
  releaseConfirmedStockReservation,
} from "@/lib/stock-reservations";
import { getStripe } from "@/lib/stripe";
import { decodeCompactMetadata } from "@/lib/stripe-order-metadata";
import { restoreUserDiscount } from "@/lib/user-discounts";

export const runtime = "nodejs";

type CompactItem = [string, VariantKey, number, number?];
type CompactSleeveItem = [string, number, number?];

// Meme decodage que le webhook Stripe : on remet exactement ce qu'il a retire.
function decodeItems(metadata: Stripe.Metadata | null): CompactItem[] {
  return decodeCompactMetadata(metadata, "items").filter(
    (item): item is CompactItem =>
      Array.isArray(item) &&
      typeof item[0] === "string" &&
      typeof item[1] === "string" &&
      typeof item[2] === "number",
  );
}

function decodeSleeves(metadata: Stripe.Metadata | null): CompactSleeveItem[] {
  return decodeCompactMetadata(metadata, "sleeves").filter(
    (item): item is CompactSleeveItem =>
      Array.isArray(item) &&
      typeof item[0] === "string" &&
      typeof item[1] === "number",
  );
}

function metadataValue(value: string | null | undefined): string | null {
  return value && value.trim() ? value : null;
}

function formatAmount(cents: number | null | undefined) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
  }).format((cents ?? 0) / 100);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

// Rembourse integralement le paiement. Si Stripe l'a deja rembourse (clic
// precedent interrompu), on ne recommence pas.
async function refundStripePayment(session: Stripe.Checkout.Session) {
  const stripe = getStripe();
  const paymentIntent = session.payment_intent;

  if (!paymentIntent) {
    if ((session.amount_total ?? 0) === 0) {
      return { refundId: null, amountCents: 0, alreadyRefunded: false };
    }
    throw new Error("Paiement Stripe introuvable pour cette commande.");
  }

  const intent =
    typeof paymentIntent === "string"
      ? await stripe.paymentIntents.retrieve(paymentIntent, {
          expand: ["latest_charge"],
        })
      : paymentIntent;
  const charge =
    typeof intent.latest_charge === "string"
      ? await stripe.charges.retrieve(intent.latest_charge)
      : intent.latest_charge;

  if (charge && (charge.refunded || charge.amount_refunded >= charge.amount)) {
    return {
      refundId: null,
      amountCents: charge.amount_refunded,
      alreadyRefunded: true,
    };
  }

  const refund = await stripe.refunds.create(
    { payment_intent: intent.id, reason: "requested_by_customer" },
    { idempotencyKey: `pokedel-refund-${session.id}` },
  );

  if (refund.status === "failed" || refund.status === "canceled") {
    throw new Error(`Remboursement Stripe refusé (statut : ${refund.status}).`);
  }

  return {
    refundId: refund.id,
    amountCents: refund.amount,
    alreadyRefunded: false,
  };
}

// Statuts ou le colis n'est pas encore parti : remise en stock par defaut.
const RESTOCK_BY_DEFAULT_STATUSES = ["paid", "label_to_create", "label_created"];

// Commandes avec reservation : on remet exactement les lignes de cette
// session Stripe (confirmees, ou encore 'reserved' si le webhook ne les a pas
// confirmees) et on les passe en 'released', donc idempotent.
async function restoreReservedCardStock(stripeSessionId: string) {
  const rows = await releaseConfirmedStockReservation(stripeSessionId);
  const restored = rows.filter((row) => row.restored);
  const missing = rows
    .filter((row) => !row.restored)
    .map((row) => `${row.cardId} (${row.variant}) x${row.quantity}`);

  if (restored.length > 0) {
    revalidatePublicStockCache();
  }

  return { released: rows.length, restored, missing };
}

// Commandes sans reservation (ancien parcours) : quantites des metadata.
async function restoreCardStock(items: CompactItem[]) {
  const db = getDb();
  const restored: string[] = [];
  const missing: string[] = [];
  const cards = await getCardsByIds(items.map(([cardId]) => cardId));

  for (const [cardId, variant, quantity] of items) {
    if (!cardId || !variant || !quantity || quantity <= 0) continue;

    const card = cards.get(cardId);
    if (!card) {
      missing.push(`${cardId} (${variant}) x${quantity}`);
      continue;
    }

    const v = resolveVariant(card, variant);

    await db
      .insert(stockOverrides)
      .values({ cardId, variant, stock: v.stock + quantity })
      .onConflictDoUpdate({
        target: [stockOverrides.cardId, stockOverrides.variant],
        set: {
          stock: sql`${stockOverrides.stock} + ${quantity}`,
          updatedAt: new Date(),
        },
      });

    restored.push(`${card.name} ${card.number} (${variant}) x${quantity}`);
  }

  if (restored.length > 0) {
    revalidatePublicStockCache();
  }

  return { restored, missing };
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorise." }, { status: 401 });
  }

  let body: { orderId?: string; restock?: unknown };
  try {
    body = (await request.json()) as { orderId?: string; restock?: unknown };
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const orderId = body.orderId?.trim();
  if (!orderId) {
    return NextResponse.json({ error: "Commande invalide." }, { status: 400 });
  }

  const db = getDb();
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1)
    .catch(() => []);

  if (!order) {
    return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });
  }

  if (order.status === "refunded") {
    return NextResponse.json(
      { error: "Cette commande est déjà annulée et remboursée." },
      { status: 409 },
    );
  }

  // Un colis deja parti n'est plus en stock : par defaut, pas de remise en
  // stock pour ces statuts si l'admin n'a rien precise.
  const restock =
    typeof body.restock === "boolean"
      ? body.restock
      : RESTOCK_BY_DEFAULT_STATUSES.includes(order.status);

  // 1) Remboursement Stripe. En cas d'echec, rien d'autre n'est modifie.
  let session: Stripe.Checkout.Session;
  let refund: Awaited<ReturnType<typeof refundStripePayment>>;
  try {
    session = await getStripe().checkout.sessions.retrieve(order.stripeSessionId);
    refund = await refundStripePayment(session);
  } catch (error) {
    const message = errorMessage(error, "Remboursement Stripe impossible.");
    return NextResponse.json(
      {
        error: `Remboursement Stripe échoué : ${message}. Rien n'a été modifié.`,
      },
      { status: 502 },
    );
  }

  // Le remboursement est fait : on verrouille la commande tout de suite pour
  // qu'un double clic ne remette pas le stock deux fois.
  let claimed: { id: string }[];
  try {
    claimed = await db
      .update(orders)
      .set({ status: "refunded" })
      .where(and(eq(orders.id, orderId), ne(orders.status, "refunded")))
      .returning({ id: orders.id });
  } catch (error) {
    const message = errorMessage(error, "Base de données indisponible.");
    await sendDiscordErrorNotification({
      title: "Remboursement fait, commande non mise à jour",
      message: `${orderId} : remboursement Stripe effectué mais statut non enregistré (${message}). Relancer « Annuler et rembourser » terminera les étapes restantes.`,
      route: "/api/admin/orders/refund",
    }).catch(() => false);
    return NextResponse.json(
      {
        error: `Remboursement Stripe effectué, mais la commande n'a pas pu être mise à jour (${message}). Relance le bouton : le remboursement ne sera pas refait.`,
        refunded: true,
      },
      { status: 500 },
    );
  }

  if (claimed.length === 0) {
    return NextResponse.json(
      { error: "Cette commande est déjà annulée et remboursée." },
      { status: 409 },
    );
  }

  const metadata = session.metadata ?? {};
  const warnings: string[] = [];
  const done: string[] = [
    refund.alreadyRefunded
      ? `Paiement déjà remboursé sur Stripe (${formatAmount(refund.amountCents)})`
      : `Remboursement Stripe : ${formatAmount(refund.amountCents)}`,
  ];

  // 2) Remise en stock des cartes et sleeves (sauf si l'admin l'a decochee,
  // ex. colis deja expedie).
  if (!restock) {
    // Lignes restees 'reserved' (webhook sans confirmation) : on les confirme
    // pour que le filet de securite ne les remette pas en stock plus tard.
    // En cas d'echec, on previent : sinon ces cartes (deja parties chez le
    // client) pourraient revenir en stock par le filet de securite.
    await confirmSessionStockReservation(session.id).catch(() => {
      warnings.push(
        "Réservation non confirmée : vérifie que ces cartes ne reviennent pas en stock.",
      );
      return 0;
    });
    done.push("Stock non modifié");
  } else {
    const cardItems = decodeItems(session.metadata);
    const reservationId = metadataValue(metadata.reservation_id);
    try {
      if (reservationId) {
        const { released, restored, missing } = await restoreReservedCardStock(
          session.id,
        );
        if (restored.length > 0) {
          done.push(`${restored.length} ligne(s) de cartes remise(s) en stock`);
        }
        if (missing.length > 0) {
          warnings.push(
            `Stock introuvable, à corriger à la main : ${missing.join(", ")}`,
          );
        }
        if (released === 0 && cardItems.length > 0) {
          warnings.push(
            "Cartes : aucune réservation trouvée pour cette commande, rien n'a été remis en stock. Vérifie le stock de ces cartes à la main.",
          );
        }
      } else {
        const { restored, missing } = await restoreCardStock(cardItems);
        if (restored.length > 0) {
          done.push(`${restored.length} ligne(s) de cartes remise(s) en stock`);
        }
        if (missing.length > 0) {
          warnings.push(
            `Cartes introuvables, stock à corriger à la main : ${missing.join(", ")}`,
          );
        }
      }
    } catch (error) {
      warnings.push(
        `Remise en stock des cartes échouée : ${errorMessage(error, "erreur inconnue")}`,
      );
    }

    try {
      const sleeves = await incrementSleeveStock(
        decodeSleeves(session.metadata).map(([sleeveId, quantity]) => ({
          sleeveId,
          quantity,
        })),
      );
      if (sleeves.length > 0) {
        done.push(`${sleeves.length} sleeve(s) remis en stock`);
      }
    } catch (error) {
      warnings.push(
        `Remise en stock des sleeves échouée : ${errorMessage(error, "erreur inconnue")}`,
      );
    }
  }

  // 3) Fidelite et remise client.
  const userId = order.userId ?? metadataValue(metadata.user_id);
  if (userId) {
    try {
      const points = await refundOrderPoints({ userId, orderId });
      if (points) {
        done.push(
          `Fidélité : -${points.removed} pts gagnés, +${points.restored} pts rendus`,
        );
      }
    } catch (error) {
      warnings.push(
        `Points de fidélité non corrigés : ${errorMessage(error, "erreur inconnue")}`,
      );
    }
  }

  const discountId = metadataValue(metadata.user_discount_id);
  if (discountId) {
    try {
      if (await restoreUserDiscount({ discountId, orderId })) {
        done.push("Remise client réactivée");
      }
    } catch (error) {
      warnings.push(
        `Remise client non réactivée : ${errorMessage(error, "erreur inconnue")}`,
      );
    }
  }

  // 4) Le statut "refunded" est deja enregistre (verrou ci-dessus).
  done.push(`Statut : ${ORDER_STATUS_LABELS.refunded}`);

  // 5) Email client et Discord.
  if (order.customerEmail) {
    try {
      await sendOrderRefundedEmail({
        to: order.customerEmail,
        customerName: order.customerName,
        orderId: order.stripeSessionId,
        amount: refund.amountCents > 0 ? formatAmount(refund.amountCents) : null,
      });
      done.push("Email envoyé au client");
    } catch (error) {
      warnings.push(
        `Email client non envoyé : ${errorMessage(error, "erreur inconnue")}`,
      );
    }
  } else {
    warnings.push("Email client introuvable : aucun email envoyé");
  }

  await sendDiscordNotification("orders", {
    title:
      warnings.length > 0
        ? "Commande annulée et remboursée - à vérifier"
        : "Commande annulée et remboursée",
    description: `[Ouvrir les commandes admin](${discordAdminUrl("/admin/commandes")})`,
    color: warnings.length > 0 ? 0xef4444 : undefined,
    fields: [
      { name: "Commande", value: orderId, inline: false },
      { name: "Client", value: order.customerEmail, inline: false },
      {
        name: "Ancien statut",
        value: orderStatusLabel(order.status),
        inline: true,
      },
      { name: "Montant remboursé", value: formatAmount(refund.amountCents), inline: true },
      {
        name: "Stock",
        value: restock ? "Articles remis en stock" : "Stock non modifié",
        inline: true,
      },
      { name: "Fait", value: done.join("\n"), inline: false },
      ...(warnings.length > 0
        ? [
            {
              name: "À vérifier (remboursement déjà fait)",
              value: warnings.join("\n"),
              inline: false,
            },
          ]
        : []),
    ],
  }).catch(() => false);

  return NextResponse.json({
    ok: true,
    refundId: refund.refundId,
    amount: formatAmount(refund.amountCents),
    done,
    warnings,
  });
}
