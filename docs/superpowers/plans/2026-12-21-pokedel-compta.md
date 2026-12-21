# PokeDel Compta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build « PokeDel Compta », an installable accounting web app at `/compta` (PC + phone) that tracks purchases/expenses, counts site sales automatically, imports live-show sales, and exports the micro-entrepreneur registers.

**Architecture:** A section of the existing Next.js app (`app/compta/**`, `app/api/compta/**`) with its own layout and PWA manifest, protected by `isAdmin()`. Pure logic (money, periods, summaries, recurring generation, CSV mapping/exports) lives in dependency-free modules under `lib/compta/` with `node:test` tests; database and Stripe access live in `server-only` modules.

**Tech Stack:** Next.js 15.5 App Router, TypeScript, Drizzle ORM + Neon, Stripe, Cloudflare R2 (`lib/r2.ts`), Tailwind, Node test runner via `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-21-pokedel-compta-design.md`

## Global Constraints

- All UI text in French; code comments short, in French, unaccented like the codebase.
- Every `app/compta/**` page and `app/api/compta/**` route checks `isAdmin()` from `lib/admin/auth.ts` (pages: `redirect("/admin/login?next=/compta")`; API: 401).
- No scheduled jobs, polling, timers or background refresh: the DB is touched only by requests the owner makes.
- Amounts stored as integer cents; time periods are Europe/Paris calendar months (`YYYY-MM`) and quarters (`YYYY-Tn`).
- Migration `drizzle/0023_compta.sql` is run by hand in Neon; until then pages show « Lance la migration drizzle/0023_compta.sql dans Neon » instead of crashing.
- Must not change shop or admin behaviour (only additions: a link on the admin dashboard, `?next=` on admin login).
- Receipt photos in R2 under `compta/receipts/<uuid>.<ext>` (unguessable), via `uploadToR2` from `lib/r2.ts`.
- Expense categories (exact keys → labels): `cartes` Cartes et lots · `scelle` Boosters et produits scellés · `fournitures` Sleeves et fournitures · `envois` Envois et emballages · `abonnements` Abonnements et outils · `plateformes` Frais de plateformes · `autre` Autre.
- Sales channels: `site`, `whatnot`, `voggt`, `autre` (labels: Site, Whatnot, Voggt, Autre).
- CSV exports: separator `;`, UTF-8 with BOM, decimal comma (`12,50`), dates `JJ/MM/AAAA`.
- App shows once (footer of dashboard): « Outil de suivi, pas une comptabilité certifiée. Vérifie tes déclarations auprès de l'URSSAF ou d'un expert-comptable. »

## Review Focus

- A site order refunded (`orders.status = 'refunded'`) must not count as revenue in its order month (test in Task 3).
- Importing the same live-sales file twice must not double the sales (stable import keys, Task 8; insert `ON CONFLICT DO NOTHING`).
- Month boundaries follow Paris time: an order at `2026-01-31T23:30:00Z` belongs to `2026-02` (test in Task 1).
- Amount typed as `12,50`, ` 12.5 `, `abc`, `-3` or `0`: first two accepted as 1250, others rejected with a French message (test in Task 1).
- Opening the app after skipping months creates each missing recurring expense exactly once and never before its start month (test in Task 3; unique `(recurring_id, period)` in DB).

---

### Task 1: Test tooling, money and period helpers, categories

**Files:**
- Modify: `package.json` (devDependency `tsx@4.21.0`; script `"test": "node --import tsx --test \"lib/compta/**/*.test.ts\""`)
- Create: `lib/compta/money.ts`, `lib/compta/periods.ts`, `lib/compta/categories.ts`
- Test: `lib/compta/money.test.ts`, `lib/compta/periods.test.ts`

**Interfaces:**
- Produces:
  - `parseAmountInput(value: string): { ok: true; cents: number } | { ok: false; error: string }` — accepts comma or dot, trims, rejects non-numbers, ≤ 0 and > 1 000 000 €.
  - `eurosToCents(value: number | null | undefined): number` (rounded, null → 0)
  - `formatCents(cents: number): string` → `"12,50 €"`
  - `csvAmount(cents: number): string` → `"12,50"`
  - `monthKey(date: Date | string): string` (Paris) · `quarterKey(month: string): string` (`"2026-T1"`)
  - `monthRange(month: string): { start: Date; end: Date }` (UTC instants of Paris month start, next month start)
  - `shiftMonth(month: string, delta: number): string` · `monthsBetween(from: string, to: string): string[]` (inclusive)
  - `isValidMonth(value: string): boolean`
  - `EXPENSE_CATEGORIES: readonly { key: ExpenseCategory; label: string }[]`, `type ExpenseCategory`, `SALES_CHANNELS`, `type SalesChannel`, `categoryLabel(key)`, `channelLabel(key)`

- [ ] **Step 1: Write failing tests**

```ts
// money.test.ts
test("parseAmountInput accepts comma and dot", () => {
  assert.deepEqual(parseAmountInput("12,50"), { ok: true, cents: 1250 });
  assert.deepEqual(parseAmountInput(" 12.5 "), { ok: true, cents: 1250 });
});
test("parseAmountInput rejects garbage, zero and negatives", () => {
  for (const v of ["abc", "-3", "0", "", "1.2.3"]) assert.equal(parseAmountInput(v).ok, false);
});
test("formatCents / csvAmount", () => {
  assert.equal(formatCents(1250), "12,50 €");
  assert.equal(csvAmount(100005), "1000,05");
});
// periods.test.ts
test("monthKey uses Paris time", () => {
  assert.equal(monthKey("2026-01-31T23:30:00Z"), "2026-02");
  assert.equal(monthKey("2026-07-31T21:59:00Z"), "2026-07");
});
test("quarterKey, shiftMonth, monthsBetween", () => {
  assert.equal(quarterKey("2026-05"), "2026-T2");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.deepEqual(monthsBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
});
test("monthRange returns Paris boundaries as UTC", () => {
  const r = monthRange("2026-03");
  assert.equal(r.start.toISOString(), "2026-02-28T23:00:00.000Z");
  assert.equal(r.end.toISOString(), "2026-03-31T22:00:00.000Z");
});
```

- [ ] **Step 2: Run `npm install -D tsx@4.21.0 && npm test` — expect FAIL (modules missing)**
- [ ] **Step 3: Implement the three modules** (no imports outside `node:` / each other; use `Intl.DateTimeFormat` with `timeZone: "Europe/Paris"` for `monthKey`; compute `monthRange` by finding the Paris offset at the 1st via `Intl`)
- [ ] **Step 4: Run `npm test` — expect PASS; `npx tsc --noEmit` — no errors**
- [ ] **Step 5: Commit** `git add package.json package-lock.json lib/compta && git commit -m "Compta : outils de test, montants, periodes, categories"`

---

### Task 2: Database schema, migration, data access

**Files:**
- Create: `drizzle/0023_compta.sql`, `lib/compta/db.ts` (`import "server-only"`), `lib/compta/errors.ts`
- Modify: `lib/db/schema.ts` (append tables)
- Test: `lib/compta/errors.test.ts`

**Interfaces:**
- Consumes: Task 1 types and `monthRange`.
- Produces (tables, snake_case in SQL):
  - `compta_expenses`: `id text pk`, `date date not null`, `supplier text not null`, `category text not null`, `amount_cents integer not null`, `payment_method text`, `note text`, `receipt_url text`, `recurring_id text`, `period text` (`YYYY-MM`, for recurring), `created_at`, `updated_at`; unique index `(recurring_id, period)`.
  - `compta_recurring`: `id text pk`, `label text not null`, `supplier text not null`, `category text not null`, `amount_cents integer not null`, `day_of_month integer not null default 1`, `active boolean not null default true`, `start_month text not null`, `created_at`.
  - `compta_sales`: `id text pk`, `date date not null`, `channel text not null`, `label text not null`, `gross_cents integer not null`, `fees_cents integer not null default 0`, `import_key text unique`, `created_at`.
  - `compta_stripe_fees`: `stripe_session_id text pk`, `fee_cents integer not null`, `fetched_at timestamptz not null default now()`.
- Produces (functions in `lib/compta/db.ts`; all throw `ComptaSetupError` when a table is missing):
  - `type ExpenseRow`, `type RecurringRow`, `type SaleRow`, `type SiteOrderRow = { orderId: string; stripeSessionId: string; createdAt: Date; totalCents: number; shippingCents: number; status: string; customerName: string | null; customerEmail: string | null }`
  - `listExpenses(month: string): Promise<ExpenseRow[]>`, `listExpensesBetween(from: string, to: string)`, `createExpense(input: Omit<ExpenseRow, "id" | "createdAt" | "updatedAt">): Promise<ExpenseRow>`, `updateExpense(id, patch)`, `deleteExpense(id)`
  - `listRecurring()`, `createRecurring(input)`, `updateRecurring(id, patch)`, `deleteRecurring(id)` (keeps past expenses)
  - `insertRecurringExpenses(rows: { recurringId: string; period: string; date: string; supplier: string; category: ExpenseCategory; amountCents: number }[]): Promise<number>` (`ON CONFLICT (recurring_id, period) DO NOTHING`, returns inserted count)
  - `listSales(month)`, `listSalesBetween(from, to)`, `createSale(input)`, `deleteSale(id)`, `insertImportedSales(rows): Promise<{ inserted: number; skipped: number }>` (`ON CONFLICT (import_key) DO NOTHING`)
  - `listSiteOrders(month: string): Promise<SiteOrderRow[]>`, `listSiteOrdersBetween(from, to)` — join `orders` + `order_analytics` on `order_id`, `totalCents = eurosToCents(amount_total_euros)`.
  - `getStripeFees(sessionIds: string[]): Promise<Map<string, number>>`, `saveStripeFee(sessionId, feeCents)`
- `lib/compta/errors.ts`: `class ComptaSetupError extends Error`, `isMissingTableError(error: unknown): boolean` (Postgres `42P01` in `error.code` or `error.cause.code`).

- [ ] **Step 1: Write failing test** `isMissingTableError` true for `{ code: "42P01" }` and `{ cause: { code: "42P01" } }`, false for `{ code: "23505" }`, `null`, `new Error("x")`.
- [ ] **Step 2: Run `npm test` — FAIL**
- [ ] **Step 3: Write SQL (`CREATE TABLE IF NOT EXISTS`, indexes on `date`), schema tables, `errors.ts`, `db.ts`** (ids via `crypto.randomUUID()`; wrap each query: missing table → `throw new ComptaSetupError()`)
- [ ] **Step 4: Run `npm test` and `npx tsc --noEmit` — PASS**
- [ ] **Step 5: Commit** `"Compta : tables, migration 0023 et acces base"`

---

### Task 3: Month summary and recurring generation (pure)

**Files:**
- Create: `lib/compta/summary.ts`, `lib/compta/recurring.ts`
- Modify: `lib/compta/db.ts` (add `ensureRecurringExpenses(upToMonth: string): Promise<number>` using `planRecurringExpenses` + `insertRecurringExpenses`)
- Test: `lib/compta/summary.test.ts`, `lib/compta/recurring.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers, Task 2 row types (import types only).
- Produces:
  - `computeMonthSummary(input: { month: string; siteOrders: SiteOrderRow[]; stripeFees: Map<string, number>; sales: SaleRow[]; expenses: ExpenseRow[] }): MonthSummary`
  - `type MonthSummary = { month: string; revenueByChannel: Record<SalesChannel, number>; revenueCents: number; feesCents: number; expensesByCategory: Record<ExpenseCategory, number>; expensesCents: number; profitCents: number; siteOrderCount: number; refundedCount: number; missingStripeFees: number }`
  - Rules: site revenue = sum of `totalCents` of orders whose status ≠ `refunded`; fees = Stripe fees of counted site orders + `fees_cents` of external sales; `profitCents = revenueCents - feesCents - expensesCents`; `missingStripeFees` = counted site orders without a fee in the map.
  - `planRecurringExpenses(recurring: RecurringRow[], upToMonth: string): { recurringId; period; date; supplier; category; amountCents }[]` — for each active row, every month from `start_month` to `upToMonth`; `date` = that month's `day_of_month` clamped to the month length.

- [ ] **Step 1: Write failing tests**

```ts
test("refunded site orders are not revenue", () => {
  const s = computeMonthSummary({ month: "2026-12", siteOrders: [order({ totalCents: 2000 }), order({ totalCents: 500, status: "refunded" })],
    stripeFees: new Map(), sales: [], expenses: [] });
  assert.equal(s.revenueByChannel.site, 2000);
  assert.equal(s.refundedCount, 1);
});
test("profit = revenue - fees - expenses", () => {
  const s = computeMonthSummary({ month: "2026-12", siteOrders: [order({ stripeSessionId: "cs_1", totalCents: 3000 })],
    stripeFees: new Map([["cs_1", 120]]), sales: [sale({ channel: "whatnot", grossCents: 1000, feesCents: 80 })],
    expenses: [expense({ category: "cartes", amountCents: 1500 })] });
  assert.deepEqual([s.revenueCents, s.feesCents, s.expensesCents, s.profitCents], [4000, 200, 1500, 2300]);
});
test("missing months generated once, not before start, day clamped", () => {
  const plan = planRecurringExpenses([rec({ id: "r1", startMonth: "2026-10", dayOfMonth: 31 })], "2026-12");
  assert.deepEqual(plan.map((p) => [p.period, p.date]), [["2026-10", "2026-10-31"], ["2026-11", "2026-11-30"], ["2026-12", "2026-12-31"]]);
  assert.equal(planRecurringExpenses([rec({ active: false })], "2026-12").length, 0);
});
```
(`order`, `sale`, `expense`, `rec` are small factories in the test file with defaults.)

- [ ] **Step 2: Run `npm test` — FAIL**
- [ ] **Step 3: Implement both modules and `ensureRecurringExpenses`**
- [ ] **Step 4: Run `npm test`, `npx tsc --noEmit` — PASS**
- [ ] **Step 5: Commit** `"Compta : bilan du mois et abonnements recurrents"`

---

### Task 4: Stripe fees for site orders

**Files:**
- Create: `lib/compta/stripe-fees.ts` (`server-only`)

**Interfaces:**
- Consumes: `getStripeFees`, `saveStripeFee` (Task 2), `getStripe()` from `lib/stripe.ts`.
- Produces: `fillMissingStripeFees(sessionIds: string[], options?: { max?: number }): Promise<Map<string, number>>` — returns known + newly fetched fees; fetches at most `max` (default 25) unknown ids per call: `stripe.checkout.sessions.retrieve(id, { expand: ["payment_intent.latest_charge.balance_transaction"] })`, fee = `balance_transaction.fee`; saves each; on Stripe error skips that id (never throws).

- [ ] **Step 1: Implement** (no unit test: thin wrapper over Stripe; covered by Task 5 page check)
- [ ] **Step 2: `npx tsc --noEmit` — PASS**
- [ ] **Step 3: Commit** `"Compta : recuperation des frais Stripe"`

---

### Task 5: App shell, PWA, login redirect, dashboard

**Files:**
- Create: `app/compta/layout.tsx`, `app/compta/page.tsx`, `app/compta/components/ComptaNav.tsx`, `app/compta/components/MonthPicker.tsx`, `app/compta/components/SetupNotice.tsx`, `app/compta/manifest.webmanifest/route.ts`, `scripts/generate-compta-icons.mjs`, `public/compta/icon-192.png`, `public/compta/icon-512.png`
- Modify: `app/admin/login/page.tsx` (after login go to `next` if it starts with `/compta` or `/admin`, else `/admin/dashboard`), `app/admin/dashboard/page.tsx` (button « Ouvrir PokeDel Compta » → `/compta`)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `ComptaNav` links: Bilan `/compta`, Achats `/compta/achats`, Abonnements `/compta/abonnements`, Ventes `/compta/ventes`, Exports `/compta/exports`. `MonthPicker` reads/writes `?mois=YYYY-MM` (default current Paris month; invalid → current). `SetupNotice` renders the migration message.
- Layout: own `<html>`-level look (dark, site colours), no shop header/banners; `metadata.manifest = "/compta/manifest.webmanifest"`, `appleWebApp` title « PokeDel Compta », theme colour `#2e1065`. Bottom tab bar on mobile, side nav ≥ `md`.
- Manifest: `name` « PokeDel Compta », `short_name` « Compta », `start_url` `/compta`, `scope` `/compta`, `display` `standalone`, icons 192/512 (generated once from `public/logo.png` with `sharp`, square, dark background `#0b1240`).
- Dashboard (`/compta?mois=`): runs `ensureRecurringExpenses(month)`, loads month data, `fillMissingStripeFees` for the month's site orders, `computeMonthSummary`; shows cards Chiffre d'affaires / Frais / Achats et dépenses / Bénéfice, revenue by channel, expenses by category, « N frais Stripe pas encore récupérés » when > 0, the disclaimer line; `ComptaSetupError` → `SetupNotice`.

- [ ] **Step 1: Run icon script `node scripts/generate-compta-icons.mjs` — expect two PNGs in `public/compta/`**
- [ ] **Step 2: Implement layout, components, manifest route, dashboard, login `next`, dashboard link**
- [ ] **Step 3: Verify** `npx tsc --noEmit` passes; `next build` (dummy env vars as in previous builds) compiles; Playwright screenshot of `/compta` at 390×844 with the admin cookie unset shows a redirect to `/admin/login?next=/compta`
- [ ] **Step 4: Commit** `"Compta : application installable et tableau de bord"`

---

### Task 6: Purchases and expenses (with receipt photo)

**Files:**
- Create: `app/compta/achats/page.tsx`, `app/compta/components/ExpenseForm.tsx` (client), `app/api/compta/expenses/route.ts` (POST create, multipart), `app/api/compta/expenses/[id]/route.ts` (PATCH, DELETE)

**Interfaces:**
- Consumes: Task 2 CRUD, Task 1 `parseAmountInput`, `EXPENSE_CATEGORIES`, `uploadToR2`.
- Form fields: date (default today), fournisseur (required, ≤ 120 chars, datalist of previous suppliers), catégorie (select), montant (`parseAmountInput`), mode de paiement (Carte, Espèces, Virement, PayPal, Autre), note (≤ 500), photo (`<input type="file" accept="image/*" capture="environment">`, ≤ 8 MB, jpeg/png/webp/heic → stored as-is).
- API validation errors return `{ error: "<message français>" }` with 400; photo key `compta/receipts/${randomUUID()}.${ext}`.
- Page: list of the month's expenses (`?mois=`), newest first, total, each line editable/deletable (confirm « Supprimer cette dépense ? »), receipt thumbnail opens full image; recurring-generated lines marked « Abonnement ».

- [ ] **Step 1: Implement API routes, form, page**
- [ ] **Step 2: Verify** `npx tsc --noEmit`; build compiles; POST with amount `abc` returns 400 « Montant invalide » (call the route handler from a small `tsx` script with a mocked `isAdmin` is not required — check by reading the validation path)
- [ ] **Step 3: Commit** `"Compta : achats et depenses avec photo du ticket"`

---

### Task 7: Recurring subscriptions page

**Files:**
- Create: `app/compta/abonnements/page.tsx`, `app/compta/components/RecurringForm.tsx`, `app/api/compta/recurring/route.ts` (GET, POST), `app/api/compta/recurring/[id]/route.ts` (PATCH, DELETE)

**Interfaces:**
- Consumes: Task 2 recurring CRUD, Task 1 helpers.
- Fields: libellé, fournisseur, catégorie (default `abonnements`), montant, jour du mois (1–31), actif, mois de début (default current). Deleting or deactivating never removes already generated expenses (message says so).

- [ ] **Step 1: Implement**
- [ ] **Step 2: `npx tsc --noEmit`, build — PASS**
- [ ] **Step 3: Commit** `"Compta : abonnements recurrents"`

---

### Task 8: Live sales (manual + file import)

**Files:**
- Create: `lib/compta/sales-import.ts`, `app/compta/ventes/page.tsx`, `app/compta/components/SalesImport.tsx`, `app/compta/components/SaleForm.tsx`, `app/api/compta/sales/route.ts` (POST manual), `app/api/compta/sales/[id]/route.ts` (DELETE), `app/api/compta/sales/import/route.ts` (POST multipart: `action=preview|apply`, `channel`)
- Test: `lib/compta/sales-import.test.ts`

**Interfaces:**
- Consumes: `parseCsv`, `decodeSalesFile`, `isSpreadsheetBinary` from `lib/whatnot-sales.ts` (server route only), Task 2 `insertImportedSales`.
- Produces: `mapSalesRows(rows: string[][], channel: Exclude<SalesChannel, "site">): { sales: ImportedSale[]; ignored: { line: number; reason: string }[] }`, `type ImportedSale = { date: string; label: string; grossCents: number; feesCents: number; importKey: string }`.
  - Header detection (case/accent-insensitive): date (`date`, `order date`, `date de commande`, `created at`); amount (`total`, `price`, `prix`, `amount`, `montant`, `sold price`, `prix de vente`); fees (`fee`, `fees`, `frais`, `commission`); label (`title`, `titre`, `product`, `produit`, `item`, `name`, `nom`); order id (`order id`, `order number`, `numero de commande`, `id commande`).
  - Amounts parsed like `parseAmountInput` but allowing currency signs/spaces (`"12,50 €"`); unreadable or ≤ 0 → ignored « Montant illisible »; cancelled/refunded status values (same negation rule as `lib/whatnot-sales.ts`) → ignored « Annulée ».
  - `importKey` = `${channel}:order:${orderId}:${label}` when an order id exists, else `${channel}:${sha256(normalized line)}` with `#2`, `#3` suffix for identical lines in one file.
- Page: manual form (date, canal, libellé, montant, frais) + import (preview table with totals and ignored lines, then « Ajouter N ventes »), list of the month's sales with delete.

- [ ] **Step 1: Write failing tests**

```ts
test("maps French columns and decimal comma", () => {
  const r = mapSalesRows([["Date de commande", "Titre", "Prix de vente", "Frais", "Numéro de commande"],
    ["05/12/2026", "Pikachu 025", "12,50 €", "1,20", "A1"]], "whatnot");
  assert.deepEqual(r.sales[0], { date: "2026-12-05", label: "Pikachu 025", grossCents: 1250, feesCents: 120, importKey: "whatnot:order:A1:Pikachu 025" });
});
test("same file twice gives the same keys", () => {
  const rows = [["Title", "Total"], ["Card", "3"], ["Card", "3"]];
  const a = mapSalesRows(rows, "voggt").sales.map((s) => s.importKey);
  assert.deepEqual(a, mapSalesRows(rows, "voggt").sales.map((s) => s.importKey));
  assert.equal(new Set(a).size, 2);
});
test("unreadable amounts and cancelled lines are ignored", () => {
  const r = mapSalesRows([["Title", "Total", "Status"], ["A", "abc", "paid"], ["B", "5", "Cancelled"], ["C", "5", "Not cancelled"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => s.label), ["C"]);
  assert.equal(r.ignored.length, 2);
});
```
(Dates accepted: `JJ/MM/AAAA`, `AAAA-MM-JJ`, ISO timestamps → `AAAA-MM-JJ` in Paris time.)

- [ ] **Step 2: Run `npm test` — FAIL**
- [ ] **Step 3: Implement mapper, routes, components, page**
- [ ] **Step 4: `npm test`, `npx tsc --noEmit`, build — PASS**
- [ ] **Step 5: Commit** `"Compta : ventes des lives (saisie et import)"`

---

### Task 9: Exports (livre des recettes, registre des achats, URSSAF)

**Files:**
- Create: `lib/compta/exports.ts`, `app/api/compta/export/route.ts` (GET `?type=recettes|achats|urssaf&de=YYYY-MM&a=YYYY-MM`), `app/compta/exports/page.tsx`
- Test: `lib/compta/exports.test.ts`

**Interfaces:**
- Consumes: Task 2 `listSiteOrdersBetween`, `listSalesBetween`, `listExpensesBetween`; Task 1 helpers.
- Produces:
  - `buildRecettesCsv(entries: { date: string; reference: string; client: string; channel: SalesChannel; paymentMethod: string; amountCents: number }[]): string` — header `Date;Référence;Client;Canal;Mode d'encaissement;Montant`; refunded site orders excluded by the route; site payment method « Carte (Stripe) ».
  - `buildAchatsCsv(rows: ExpenseRow[]): string` — header `Date;Fournisseur;Nature;Catégorie;Montant;Mode de paiement` (Nature = note or category label).
  - `buildUrssafCsv(monthly: { month: string; revenueCents: number }[]): string` — header `Période;Chiffre d'affaires encaissé`, one line per month then one per quarter (`2026-T4`), then `Total`.
  - All: BOM `\uFEFF`, `;` separator, `\r\n` line ends, fields containing `;` or `"` quoted.
- Route: invalid or reversed months → 400; range capped at 24 months; filename `compta-<type>-<de>-<a>.csv`.
- Page: pick type and range (presets: mois en cours, trimestre en cours, année en cours), download button, URSSAF table preview for the range.

- [ ] **Step 1: Write failing tests**

```ts
test("recettes CSV format", () => {
  const csv = buildRecettesCsv([{ date: "2026-12-05", reference: "CMD-1", client: "Jean; D.", channel: "site", paymentMethod: "Carte (Stripe)", amountCents: 1250 }]);
  assert.ok(csv.startsWith("\uFEFFDate;Référence;Client;Canal;Mode d'encaissement;Montant\r\n"));
  assert.ok(csv.includes('05/12/2026;CMD-1;"Jean; D.";Site;Carte (Stripe);12,50\r\n'));
});
test("URSSAF CSV has months, quarters and total", () => {
  const csv = buildUrssafCsv([{ month: "2026-10", revenueCents: 1000 }, { month: "2026-11", revenueCents: 2000 }, { month: "2026-12", revenueCents: 500 }]);
  assert.ok(csv.includes("2026-T4;35,00\r\n"));
  assert.ok(csv.trimEnd().endsWith("Total;35,00"));
});
```

- [ ] **Step 2: Run `npm test` — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: `npm test`, `npx tsc --noEmit`, build — PASS**
- [ ] **Step 5: Commit** `"Compta : exports recettes, achats et URSSAF"`
