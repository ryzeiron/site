import "server-only";

import { eq, or, sql } from "drizzle-orm";
import { revalidateTag, unstable_cache } from "next/cache";
import { getDb } from "@/lib/db/client";
import { orders, siteSettings } from "@/lib/db/schema";

const FIRST_ORDER_PROMO_CODES = new Set(["BIENVENUE"]);
// Le code BIENVENUE est aussi verifie par le site (premiere commande). Son
// etat suit l'interrupteur Actif / Inactif de l'admin (site_settings).
// Par defaut : desactive (promo arretee en novembre 2026).
const FIRST_ORDER_PROMO_SETTING_KEY = "first_order_promo_enabled";

export async function isFirstOrderPromoEnabled(): Promise<boolean> {
  try {
    const [row] = await getDb()
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, FIRST_ORDER_PROMO_SETTING_KEY))
      .limit(1);
    return row?.value === true;
  } catch {
    return false;
  }
}

export const FIRST_ORDER_PROMO_CACHE_TAG = "first-order-promo";

// Version en cache pour la banderole (aucune requete Neon a chaque page).
// L'interrupteur de l'admin vide ce cache ; le panier verifie toujours sans cache.
const loadCachedFirstOrderPromoEnabled = unstable_cache(
  () => isFirstOrderPromoEnabled(),
  ["first-order-promo-enabled"],
  { revalidate: 86_400, tags: [FIRST_ORDER_PROMO_CACHE_TAG] },
);

export async function isFirstOrderPromoEnabledCached(): Promise<boolean> {
  try {
    return await loadCachedFirstOrderPromoEnabled();
  } catch {
    return false;
  }
}

export async function setFirstOrderPromoEnabled(enabled: boolean) {
  await getDb()
    .insert(siteSettings)
    .values({ key: FIRST_ORDER_PROMO_SETTING_KEY, value: enabled, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: enabled, updatedAt: new Date() },
    });
  revalidateTag(FIRST_ORDER_PROMO_CACHE_TAG);
}

function cleanPromoCode(code: string | undefined | null) {
  return code?.trim().toUpperCase() ?? "";
}

function cleanEmail(email: string | undefined | null) {
  return email?.trim().toLowerCase() ?? "";
}

export function isFirstOrderPromoCode(code: string | undefined | null) {
  const cleaned = cleanPromoCode(code);
  return !!cleaned && FIRST_ORDER_PROMO_CODES.has(cleaned);
}

export async function hasCustomerAlreadyOrdered(input: {
  userId?: string | null;
  email?: string | null;
}) {
  const userId = input.userId?.trim();
  const email = cleanEmail(input.email);

  if (!userId && !email) return false;

  const db = getDb();
  const emailCondition = email
    ? sql`lower(${orders.customerEmail}) = ${email}`
    : undefined;

  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      userId && emailCondition
        ? or(eq(orders.userId, userId), emailCondition)
        : userId
          ? eq(orders.userId, userId)
          : emailCondition,
    )
    .limit(1);

  return rows.length > 0;
}

export async function getFirstOrderPromoError(
  code: string | undefined | null,
  customer: { userId?: string | null; email?: string | null },
) {
  if (!isFirstOrderPromoCode(code)) return null;

  if (!(await isFirstOrderPromoEnabled())) {
    return "Le code BIENVENUE n'est plus disponible.";
  }

  if (!customer.userId && !customer.email) {
    return "Connecte-toi pour utiliser le code BIENVENUE. Il est reserve a la premiere commande.";
  }

  const alreadyOrdered = await hasCustomerAlreadyOrdered(customer);
  if (alreadyOrdered) {
    return "Le code BIENVENUE est reserve a la premiere commande.";
  }

  return null;
}
