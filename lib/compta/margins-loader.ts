import "server-only";
import { listOrderChecks, listOrderItems, listSaleItems } from "./db-margins";
import { liveSoldItems, siteSoldItems } from "./margin-items";
import type { SaleRow, SiteOrderRow } from "./types";

// Cartes vendues des commandes et lives donnes (lecture base seule, aucun appel
// Stripe). Leve MarginsSetupError sans la migration 0024.
export async function loadSoldItems(siteOrders: SiteOrderRow[], sales: SaleRow[]) {
  const sessionIds = siteOrders.filter((o) => o.status !== "refunded").map((o) => o.stripeSessionId);
  const [orderItems, checks, saleItems] = await Promise.all([
    listOrderItems(sessionIds),
    listOrderChecks(sessionIds),
    listSaleItems(sales.map((s) => s.id)),
  ]);
  const site = siteSoldItems(siteOrders, orderItems, checks);
  const live = liveSoldItems(sales, saleItems);
  return { ...site, ...live, soldItems: [...site.soldItems, ...live.soldItems] };
}
