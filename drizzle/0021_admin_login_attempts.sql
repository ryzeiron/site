CREATE TABLE IF NOT EXISTS "admin_login_attempts" (
  "id" text PRIMARY KEY NOT NULL,
  "scope" text DEFAULT 'admin_login' NOT NULL,
  "ip" text NOT NULL,
  "success" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "admin_login_attempts_scope_ip_created_idx"
  ON "admin_login_attempts" ("scope", "ip", "created_at");
