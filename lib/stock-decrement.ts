import "server-only";
import { sql } from "drizzle-orm";
import { listVariants } from "./catalog";
import { getCardsByIds } from "./custom-cards";
import { getDb } from "./db/client";

type Row = { previous_stock: number | null; new_stock: number | null };

// Meme calcul que applyGroup de lib/whatnot-sales.ts, sans les cles d'import :
// le stock ne remonte jamais et ne passe sous 0 qu'a hauteur des reservations
// en cours. Une seule requete, donc atomique. L'appelant vide le cache.
export async function decrementSiteStock(
  cardId: string,
  variant: string,
  quantity: number,
): Promise<{ before: number; after: number; short: number }> {
  const card = (await getCardsByIds([cardId])).get(cardId);
  // null : variante absente du catalogue (creee dans l'admin, ligne deja en base)
  const baseStock = card
    ? listVariants(card, { includeHidden: true }).find((v) => v.key === variant)?.variant.stock ?? null
    : null;

  const result = await getDb().execute<Row>(sql`
    WITH previous AS (
      SELECT stock FROM stock_overrides WHERE card_id = ${cardId} AND variant = ${variant}
    ),
    reserved AS (
      SELECT COALESCE(SUM(quantity), 0)::integer AS quantity
      FROM stock_reservations
      WHERE card_id = ${cardId} AND variant = ${variant}
        AND status IN ('cart', 'reserved')
    ),
    updated AS (
      INSERT INTO stock_overrides (card_id, variant, stock, updated_at)
      SELECT ${cardId}, ${variant}, GREATEST(0, ${baseStock}::integer - ${quantity}::integer), now()
      WHERE ${baseStock}::integer IS NOT NULL OR EXISTS (SELECT 1 FROM previous)
      ON CONFLICT (card_id, variant) DO UPDATE SET
        stock = LEAST(
          stock_overrides.stock,
          GREATEST(
            -(SELECT quantity FROM reserved),
            stock_overrides.stock - ${quantity}::integer
          )
        ),
        updated_at = now()
      RETURNING stock
    )
    SELECT
      COALESCE((SELECT stock FROM previous), ${baseStock}::integer)::integer AS previous_stock,
      (SELECT stock FROM updated) AS new_stock
  `);

  const row = result.rows[0];
  if (!row || row.new_stock === null || row.previous_stock === null) {
    throw new Error("Carte ou variante introuvable sur le site");
  }
  const before = Number(row.previous_stock);
  return {
    before,
    after: Number(row.new_stock),
    short: Math.max(0, quantity - Math.max(0, before)),
  };
}
