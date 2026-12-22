import "server-only";
import { listOrderItems, listSaleItems } from "./db-margins";
import { liveSoldItems, siteSoldItems } from "./margin-items";
import type { SaleRow, SiteOrderRow } from "./types";

// Cartes vendues des commandes et lives donnes (lecture base seule, aucun appel
// Stripe). Leve MarginsSetupError sans la migration 0024.
export async function loadSoldItems(siteOrders: SiteOrderRow[], sales: SaleRow[]) {
  const [orderItems, saleItems] = await Promise.all([
    listOrderItems(siteOrders.filter((o) => o.status !== "refunded").map((o) => o.stripeSessionId)),
    listSaleItems(sales.map((s) => s.id)),
  ]);
  const site = siteSoldItems(siteOrders, orderItems);
  const live = liveSoldItems(sales, saleItems);
  return { ...site, ...live, soldItems: [...site.soldItems, ...live.soldItems] };
}
