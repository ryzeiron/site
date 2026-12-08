-- Ventes Whatnot deja retirees du stock (evite un double import du meme fichier).
CREATE TABLE IF NOT EXISTS "whatnot_sale_imports" (
  "id" text PRIMARY KEY NOT NULL,
  "line_key" text NOT NULL,
  "card_id" text NOT NULL,
  "variant" text NOT NULL,
  "quantity" integer NOT NULL,
  "imported_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "whatnot_sale_imports_line_key_unique" UNIQUE("line_key")
);
