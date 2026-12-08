import { NextResponse } from "next/server";
import { and, eq, inArray, ne } from "drizzle-orm";
import { isAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db/client";
import { orderPreparationItems, orders, stockReservations } from "@/lib/db/schema";
import { discordAdminUrl, sendDiscordNotification } from "@/lib/discord";
import {
  sendOrderReadyForPickupEmail,
  sendOrderReviewRequestEmail,
  sendOrderShippedEmail,
} from "@/lib/email";
import {
  ORDER_STATUS_LABELS,
  STATUS_AFTER_PREPARATION,
  TO_PREPARE_STATUSES,
  isManualOrderStatus,
  isToPrepareStatus,
  orderStatusLabel,
  type OrderStatus,
} from "@/lib/order-status";

type Body = {
  orderId?: string;
  status?: string;
  action?: string;
  expeditionNumber?: string;
  labelUrl?: string;
  sendShippingEmail?: boolean;
  sendReviewEmail?: boolean;
};

async function notifyStatusChange({
  orderId,
  previousStatus,
  status,
  customerEmail,
}: {
  orderId: string;
  previousStatus: string;
  status: OrderStatus;
  customerEmail: string | null;
}) {
  const channel = isToPrepareStatus(status) ? "preparation" : "orders";

  await sendDiscordNotification(channel, {
    title:
      status === "picked_up"
        ? "Colis retire par le client"
        : "Statut de commande modifie",
    description:
      status === "picked_up"
        ? `Le colis est bien dans les mains du destinataire. [Ouvrir les commandes admin](${discordAdminUrl("/admin/commandes")})`
        : `[Ouvrir les commandes admin](${discordAdminUrl("/admin/commandes")})`,
    fields: [
      { name: "Commande", value: orderId, inline: false },
      {
        name: "Ancien statut",
        value: orderStatusLabel(previousStatus),
        inline: true,
      },
      { name: "Nouveau statut", value: ORDER_STATUS_LABELS[status], inline: true },
      { name: "Client", value: customerEmail, inline: false },
    ],
  }).catch(() => false);
}

// Checklist entierement cochee : on passe au statut suivant sans toucher au
// suivi colis. Conditionne au statut actuel, donc un double clic est sans effet.
async function markPreparationDone(orderId: string) {
  const db = getDb();
  const [existingOrder] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!existingOrder) {
    return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });
  }

  if (!isToPrepareStatus(existingOrder.status)) {
    return NextResponse.json(
      {
        error: `La commande n'est plus à préparer (statut : ${orderStatusLabel(existingOrder.status)}).`,
      },
      { status: 409 },
    );
  }

  const updated = await db
    .update(orders)
    .set({ status: STATUS_AFTER_PREPARATION })
    .where(
      and(eq(orders.id, orderId), inArray(orders.status, TO_PREPARE_STATUSES)),
    )
    .returning({ id: orders.id });

  if (updated.length > 0) {
    await notifyStatusChange({
      orderId,
      previousStatus: existingOrder.status,
      status: STATUS_AFTER_PREPARATION,
      customerEmail: existingOrder.customerEmail,
    });
  }

  return NextResponse.json({ ok: true, status: STATUS_AFTER_PREPARATION });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorise." }, { status: 401 });
  }

  let body: Body;

  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const orderId = body.orderId?.trim();
  const status = body.status?.trim();
  const expeditionNumber = cleanOptional(body.expeditionNumber);
  const labelUrl = cleanOptional(body.labelUrl);

  if (!orderId) {
    return NextResponse.json({ error: "Commande invalide." }, { status: 400 });
  }

  if (body.action === "preparation_done") {
    try {
      return await markPreparationDone(orderId);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Erreur inconnue.";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  if (!status || !isManualOrderStatus(status)) {
    return NextResponse.json({ error: "Statut invalide." }, { status: 400 });
  }

  if (labelUrl && !isValidUrl(labelUrl)) {
    return NextResponse.json(
      { error: "Lien de bordereau invalide." },
      { status: 400 },
    );
  }

  try {
    const db = getDb();

    const existingRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    const existingOrder = existingRows[0];

    if (!existingOrder) {
      return NextResponse.json(
        { error: "Commande introuvable." },
        { status: 404 },
      );
    }

    if (existingOrder.status === "refunded") {
      return NextResponse.json(
        { error: "Cette commande est annulée et remboursée : son statut ne peut plus changer." },
        { status: 409 },
      );
    }

    const shouldSendShippingEmail =
      status === "shipped" &&
      (body.sendShippingEmail === true || existingOrder.status !== "shipped");
    const shouldSendReadyForPickupEmail =
      status === "ready_for_pickup" &&
      (body.sendShippingEmail === true ||
        existingOrder.status !== "ready_for_pickup");
    const shouldSendReviewEmail =
      status === "picked_up" && body.sendReviewEmail === true;

    if (
      shouldSendShippingEmail ||
      shouldSendReadyForPickupEmail ||
      shouldSendReviewEmail
    ) {
      if (!existingOrder.customerEmail) {
        return NextResponse.json(
          { error: "Email client introuvable pour cette commande." },
          { status: 400 },
        );
      }
    }

    if (shouldSendShippingEmail && !expeditionNumber) {
      return NextResponse.json(
        { error: "Numéro de suivi obligatoire pour passer la commande en colis expédié." },
        { status: 400 },
      );
    }

    if (shouldSendReadyForPickupEmail && !expeditionNumber) {
      return NextResponse.json(
        { error: "Numéro de suivi obligatoire pour passer la commande en colis à retirer." },
        { status: 400 },
      );
    }

    // Mise a jour conditionnelle AVANT les emails : si la commande vient d'etre
    // annulee et remboursee, on ne la modifie pas et aucun email ne part.
    const updated = await db
      .update(orders)
      .set({
        status,
        mondialRelayExpeditionNumber: expeditionNumber,
        mondialRelayLabelUrl: labelUrl,
        mondialRelayError: null,
      })
      .where(and(eq(orders.id, orderId), ne(orders.status, "refunded")))
      .returning({ id: orders.id });

    if (updated.length === 0) {
      return NextResponse.json(
        { error: "Commande annulée et remboursée : son statut ne peut plus changer." },
        { status: 409 },
      );
    }

    try {
      if (shouldSendShippingEmail) {
        await sendOrderShippedEmail({
          to: existingOrder.customerEmail!,
          customerName: existingOrder.customerName,
          orderId: existingOrder.stripeSessionId,
          trackingNumber: expeditionNumber!,
          labelUrl,
        });
      }

      if (shouldSendReadyForPickupEmail) {
        await sendOrderReadyForPickupEmail({
          to: existingOrder.customerEmail!,
          customerName: existingOrder.customerName,
          orderId: existingOrder.stripeSessionId,
          trackingNumber: expeditionNumber!,
          labelUrl,
        });
      }

      if (shouldSendReviewEmail) {
        await sendOrderReviewRequestEmail({
          to: existingOrder.customerEmail!,
          customerName: existingOrder.customerName,
          orderId: existingOrder.stripeSessionId,
        });
      }
    } catch (emailError) {
      // Email non parti : on remet la commande comme avant pour que l'admin
      // puisse relancer (meme comportement qu'avant), sauf si elle a ete
      // annulee entre-temps.
      await db
        .update(orders)
        .set({
          status: existingOrder.status,
          mondialRelayExpeditionNumber:
            existingOrder.mondialRelayExpeditionNumber,
          mondialRelayLabelUrl: existingOrder.mondialRelayLabelUrl,
          mondialRelayError: existingOrder.mondialRelayError,
        })
        .where(and(eq(orders.id, orderId), eq(orders.status, status)))
        .catch(() => undefined);
      throw emailError;
    }

    if (existingOrder.status !== status) {
      await notifyStatusChange({
        orderId,
        previousStatus: existingOrder.status,
        status,
        customerEmail: existingOrder.customerEmail,
      });
    }

    return NextResponse.json({
      ok: true,
      emailSent: shouldSendShippingEmail,
      readyForPickupEmailSent: shouldSendReadyForPickupEmail,
      reviewEmailSent: shouldSendReviewEmail,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorise." }, { status: 401 });
  }

  let body: Pick<Body, "orderId">;

  try {
    body = (await request.json()) as Pick<Body, "orderId">;
  } catch {
    return NextResponse.json({ error: "Requete invalide." }, { status: 400 });
  }

  const orderId = body.orderId?.trim();

  if (!orderId) {
    return NextResponse.json({ error: "Commande invalide." }, { status: 400 });
  }

  try {
    const db = getDb();
    const existingRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    const existingOrder = existingRows[0];

    if (!existingOrder) {
      return NextResponse.json(
        { error: "Commande introuvable." },
        { status: 404 },
      );
    }

    await db
      .delete(orderPreparationItems)
      .where(eq(orderPreparationItems.orderId, orderId))
      .catch(() => undefined);

    await db
      .delete(stockReservations)
      .where(eq(stockReservations.stripeSessionId, existingOrder.stripeSessionId))
      .catch(() => undefined);

    await db.delete(orders).where(eq(orders.id, orderId));

    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function cleanOptional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
