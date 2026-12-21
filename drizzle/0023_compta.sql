-- PokeDel Compta : depenses, recurrentes, ventes hors site, frais Stripe.
CREATE TABLE IF NOT EXISTS "compta_expenses" (
  "id" text PRIMARY KEY NOT NULL,
  "date" date NOT NULL,
  "supplier" text NOT NULL,
  "category" text NOT NULL,
  "amount_cents" integer NOT NULL,
  "payment_method" text,
  "note" text,
  "receipt_url" text,
  "recurring_id" text,
  "period" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "compta_expenses_date_idx" ON "compta_expenses" ("date");
CREATE UNIQUE INDEX IF NOT EXISTS "compta_expenses_recurring_period_uq" ON "compta_expenses" ("recurring_id", "period");

CREATE TABLE IF NOT EXISTS "compta_recurring" (
  "id" text PRIMARY KEY NOT NULL,
  "label" text NOT NULL,
  "supplier" text NOT NULL,
  "category" text NOT NULL,
  "amount_cents" integer NOT NULL,
  "day_of_month" integer DEFAULT 1 NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "start_month" text NOT NULL,
  "generated_through" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "compta_sales" (
  "id" text PRIMARY KEY NOT NULL,
  "date" date NOT NULL,
  "channel" text NOT NULL,
  "label" text NOT NULL,
  "gross_cents" integer NOT NULL,
  "fees_cents" integer DEFAULT 0 NOT NULL,
  "import_key" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "compta_sales_import_key_unique" UNIQUE("import_key")
);
CREATE INDEX IF NOT EXISTS "compta_sales_date_idx" ON "compta_sales" ("date");

CREATE TABLE IF NOT EXISTS "compta_stripe_fees" (
  "stripe_session_id" text PRIMARY KEY NOT NULL,
  "fee_cents" integer NOT NULL,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
