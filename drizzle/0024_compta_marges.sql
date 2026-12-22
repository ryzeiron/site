-- PokeDel Compta : achats carte par carte, cartes vendues, commissions des plateformes.
CREATE TABLE IF NOT EXISTS "compta_purchase_lines" (
  "id" text PRIMARY KEY NOT NULL,
  "expense_id" text NOT NULL,
  "card_id" text NOT NULL,
  "variant" text NOT NULL,
  "quantity" integer NOT NULL,
  "unit_cost_cents" integer NOT NULL
);
CREATE INDEX IF NOT EXISTS "compta_purchase_lines_expense_idx" ON "compta_purchase_lines" ("expense_id");

CREATE TABLE IF NOT EXISTS "compta_order_items" (
  "stripe_session_id" text NOT NULL,
  "card_id" text NOT NULL,
  "variant" text NOT NULL,
  "quantity" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  CONSTRAINT "compta_order_items_session_card_variant_uq" UNIQUE("stripe_session_id", "card_id", "variant")
);

CREATE TABLE IF NOT EXISTS "compta_sale_items" (
  "id" text PRIMARY KEY NOT NULL,
  "sale_id" text NOT NULL,
  "card_id" text NOT NULL,
  "variant" text NOT NULL,
  "quantity" integer NOT NULL,
  "unit_price_cents" integer NOT NULL
);
CREATE INDEX IF NOT EXISTS "compta_sale_items_sale_idx" ON "compta_sale_items" ("sale_id");

-- Quantite deja retiree du stock du site, par vente et carte (ne baisse jamais)
CREATE TABLE IF NOT EXISTS "compta_sale_stock_removals" (
  "sale_id" text NOT NULL,
  "card_id" text NOT NULL,
  "variant" text NOT NULL,
  "quantity" integer NOT NULL,
  PRIMARY KEY ("sale_id", "card_id", "variant")
);

-- Frais de port des ventes hors site (in_gross : compris dans le montant)
CREATE TABLE IF NOT EXISTS "compta_sale_shipping" (
  "sale_id" text PRIMARY KEY NOT NULL,
  "shipping_cents" integer NOT NULL,
  "in_gross" boolean DEFAULT true NOT NULL
);

-- Commandes du site deja analysees (avec ou sans carte)
CREATE TABLE IF NOT EXISTS "compta_order_items_checked" (
  "stripe_session_id" text PRIMARY KEY NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "card_lines" integer NOT NULL,
  "unpriced_lines" integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "compta_platform_fees" (
  "id" text PRIMARY KEY NOT NULL,
  "channel" text NOT NULL,
  "start_date" date NOT NULL,
  "percent_bp" integer NOT NULL,
  "fixed_cents" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "compta_platform_fees_channel_start_uq" UNIQUE("channel", "start_date")
);

-- Bareme Voggt initial (240 = 2,4 %)
INSERT INTO "compta_platform_fees" ("id", "channel", "start_date", "percent_bp", "fixed_cents") VALUES
  ('voggt-2026-12-21', 'voggt', '2026-12-21', 240, 30),
  ('voggt-2027-01-01', 'voggt', '2027-01-01', 840, 0)
ON CONFLICT DO NOTHING;
