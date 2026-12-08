import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { isAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { sendOrderShippedEmail } from "@/lib/email";

type OrderStatus =
  | "paid"
  | "label_to_create"
  | "label_created"
  | "shipped"
  | "ready_for_pickup"
  | "picked_up";

type Body = {
  orderId?: string;
  status?: string;
  expeditionNumber?: string;
  labelUrl?: string;
};

const ALLOWED_STATUSES: OrderStatus[] = [
  "paid",
  "label_to_create",
  "label_created",
  "shipped",
  "ready_for_pickup",
  "picked_up",
];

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

  if (!status || !isOrderStatus(status)) {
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
      status === "shipped" && existingOrder.status !== "shipped";

    if (shouldSendShippingEmail) {
      if (!existingOrder.customerEmail) {
        return NextResponse.json(
          { error: "Email client introuvable pour cette commande." },
          { status: 400 },
        );
      }

      if (!expeditionNumber) {
        return NextResponse.json(
          { error: "Numéro de suivi obligatoire pour passer la commande en colis expédié." },
          { status: 400 },
        );
      }
    }

    // Mise a jour conditionnelle AVANT l'email : une commande annulee et
    // remboursee entre-temps n'est pas modifiee et aucun email ne part.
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

    if (shouldSendShippingEmail) {
      try {
        await sendOrderShippedEmail({
          to: existingOrder.customerEmail!,
          customerName: existingOrder.customerName,
          orderId: existingOrder.stripeSessionId,
          trackingNumber: expeditionNumber!,
          labelUrl,
        });
      } catch (emailError) {
        // Email non parti : on remet la commande comme avant pour pouvoir
        // relancer, sauf si elle a ete annulee entre-temps.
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
    }

    return NextResponse.json({
      ok: true,
      emailSent: shouldSendShippingEmail,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function cleanOptional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function isOrderStatus(value: string): value is OrderStatus {
  return ALLOWED_STATUSES.includes(value as OrderStatus);
}

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
