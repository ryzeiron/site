# Compta — prix d'achat carte par carte et marges — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record purchase cost card by card in PokeDel Compta, link site / Whatnot / Voggt sales to cards, compute per-card margins, and apply Voggt commission rates; adapt the live-sales import to the real Voggt export.

**Architecture:** New tables (migration 0024) for purchase lines, site order items, live-sale items and platform fee schedules. Pure modules in `lib/compta/` compute lot splits, average cost, margins and platform fees (node tests); server-only DB access in `lib/compta/db.ts` (or a sibling `lib/compta/db-margins.ts` if db.ts grows too large). UI extends existing compta pages and adds `/compta/marges`.

**Tech Stack:** Next.js 15.5 App Router, TypeScript, Drizzle + Neon, Stripe metadata (`decodeCompactMetadata`), Tailwind, `node --import tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-compta-marges-cartes-design.md` (extends `docs/superpowers/specs/2026-12-21-pokedel-compta-design.md`).

## Global Constraints

- The compta never changes the site stock (`stock_overrides` is read for prices only), with ONE exception: the checkbox « Retirer aussi du stock du site » (unchecked by default) in the live-sale form (Task 7).
- New migration file `drizzle/0024_compta_marges.sql` (do not edit 0023). Existing screens (Bilan, Achats, Abonnements, Ventes, Exports) must keep working when 0024 is not run; only card/margin features show « Lance la migration drizzle/0024_compta_marges.sql dans Neon ».
- A card with no purchase line, or a sale with no card, is « coût inconnu » — never counted with cost 0.
- Amounts in integer cents; months Europe/Paris; UI French with accents; code comments short French unaccented; every page/route checks `isAdmin()` (401 body « Non autorisé. »).
- No background jobs, timers or polling.
- Voggt fee schedule seeded by the migration: from `2026-12-21`: 240 basis points + 30 cents per order; from `2027-01-01`: 840 basis points + 0 cents. Fee base = amount paid by buyer (items + shipping). Rounded to the cent (half up).
- Real Voggt export columns (sample, comma-separated): `Commande,Item,Description,Date de commande (DD/MM/YYYY HH:mm:ss),Client,Statut de paiement,Statut de l'envoi,Montant,Frais de port,Transporteur,Numéro de suivi,Frais d'envoi facilité,Date de génération de l'étiquette d'envoi (DD/MM/YYYY HH:mm:ss),Commission,Montant remboursé,Raison du remboursement,Date du remboursement (DD/MM/YYYY HH:mm:ss),Montant Net,Devise,Show`. Sample rows: `10665238,lot Elkebab746,vu en live,21/12/2026 19:00:13,Elkebab746,succès,En attente,206,5,,,0,N/A,5.36,0,,,205.64,eur,373437` and `10664480,SL3.5 - Palkia reverse 24/73 SL legendes brillantes,vu en live,21/12/2026 15:51:04,Xav4one,succès,En attente,2,5,,,0,N/A,0.47,0,,,6.53,eur,373437`.

## Review Focus

- Importing the real Voggt file: date read from `Date de commande (DD/MM/YYYY HH:mm:ss)` (not the default date), order id from `Commande`, gross = Montant + Frais de port (211,00 €), fees = Commission column (5,36 €) — Task 6 test.
- Partially/fully refunded Voggt lines (`Montant remboursé` > 0) and unpaid lines (`Statut de paiement` ≠ succès) not counted as full revenue — Task 6 test.
- Lot split rounding: lines always sum exactly to the lot total; cards without site price get equal shares — Task 2 test.
- Margin with unknown cost never treated as 0 € cost — Task 2 test.
- Commission at a date boundary (2026-12-31 vs 2027-01-01) uses the right rate — Task 2 test.

---

### Task 1: Migration 0024, schema, types, data access

**Files:**
- Create: `drizzle/0024_compta_marges.sql`; `lib/compta/db-margins.ts` (`server-only`) if `lib/compta/db.ts` would exceed ~600 lines, else extend `db.ts`
- Modify: `lib/db/schema.ts`, `lib/compta/types.ts`, `lib/compta/errors.ts` (add `MarginsSetupError extends ComptaSetupError` with message « Lance la migration drizzle/0024_compta_marges.sql dans Neon »)
- Test: `lib/compta/errors.test.ts` (extend)

**Interfaces (produces):**
- Tables: `compta_purchase_lines` (`id text pk`, `expense_id text not null` → index, `card_id text not null`, `variant text not null`, `quantity integer not null`, `unit_cost_cents integer not null`); `compta_order_items` (`stripe_session_id text not null`, `card_id`, `variant`, `quantity`, `unit_price_cents`, unique `(stripe_session_id, card_id, variant)`); `compta_sale_items` (`id pk`, `sale_id text not null` → index, `card_id`, `variant`, `quantity`, `unit_price_cents`); `compta_platform_fees` (`id pk`, `channel text not null`, `start_date date not null`, `percent_bp integer not null`, `fixed_cents integer not null default 0`, unique `(channel, start_date)`) + seed rows from Global Constraints (`ON CONFLICT DO NOTHING`).
- Types (pure `types.ts`): `PurchaseLine { id; expenseId; cardId; variant; quantity; unitCostCents }`, `PurchaseLineInput = Omit<PurchaseLine,"id"|"expenseId">`, `OrderItem { stripeSessionId; cardId; variant; quantity; unitPriceCents }`, `SaleItem { id; saleId; cardId; variant; quantity; unitPriceCents }`, `SaleItemInput`, `PlatformFeeRule { id; channel: Exclude<SalesChannel,"site">; startDate: string; percentBp: number; fixedCents: number }`.
- Functions: `replacePurchaseLines(expenseId, lines: PurchaseLineInput[])`, `listPurchaseLines(expenseIds: string[])`, `listAllPurchaseLines()`, `deletePurchaseLines(expenseId)` (called from expense delete), `saveOrderItems(sessionId, items)`, `listOrderItems(sessionIds)`, `replaceSaleItems(saleId, items)`, `listSaleItems(saleIds)`, `listPlatformFeeRules()`, `createPlatformFeeRule`, `updatePlatformFeeRule`, `deletePlatformFeeRule`. Missing 0024 tables → `MarginsSetupError`.

- [ ] **Step 1:** test `MarginsSetupError` is a `ComptaSetupError` with the 0024 message — RED
- [ ] **Step 2:** implement SQL (+seed), schema, types, functions; `npm test`, `npx tsc --noEmit` — GREEN
- [ ] **Step 3:** commit `"Compta marges : tables, migration 0024 et acces base"`

### Task 2: Pure logic — lot split, average cost, margins, platform fees

**Files:** Create `lib/compta/margins.ts`, `lib/compta/platform-fees.ts`; Test `lib/compta/margins.test.ts`, `lib/compta/platform-fees.test.ts`

**Interfaces (produces):**
- `splitLot(totalCents: number, lines: { key: string; quantity: number; sitePriceCents: number | null }[]): Map<string, number>` → unit cost per key; prorata of `sitePriceCents × quantity`; rounding remainder on the most expensive line; all null/0 prices → equal shares per unit.
- `averageCosts(lines: PurchaseLine[]): Map<string, { quantity: number; avgUnitCostCents: number }>` keyed `${cardId}:${variant}` (weighted, rounded).
- `computeMargins(input: { soldItems: { cardId: string; variant: string; quantity: number; unitPriceCents: number; date: string }[]; costs: Map<…> }): { rows: MarginRow[]; totalSalesCents; totalCostCents; marginCents; unknownCostQuantity; unknownCostSalesCents }` — `MarginRow { key; cardId; variant; soldQuantity; salesCents; costCents | null; marginCents | null }`; unknown cost → `costCents: null`, excluded from margin totals, counted in `unknownCost*`.
- `stockValueAtCost(purchased: Map<key, qty&avg>, soldQty: Map<key, number>): number` (remaining qty ≥ 0 × avg).
- `platformFeeCents(rules: PlatformFeeRule[], channel, date: string, amountCents: number, orders = 1): number` — latest rule with `startDate ≤ date`; `round(amount × bp / 10000) + fixed × orders`; no rule → 0.

- [ ] **Step 1: failing tests**

```ts
test("lot split sums to total, prorata, remainder on top line", () => {
  const m = splitLot(2500, [{ key: "a", quantity: 1, sitePriceCents: 1000 }, { key: "b", quantity: 2, sitePriceCents: 500 }, { key: "c", quantity: 1, sitePriceCents: 333 }]);
  assert.equal(m.get("a")! * 1 + m.get("b")! * 2 + m.get("c")! * 1, 2500);
});
test("lot split equal shares when no prices", () => {
  const m = splitLot(1000, [{ key: "a", quantity: 1, sitePriceCents: null }, { key: "b", quantity: 3, sitePriceCents: null }]);
  assert.equal(m.get("a")! + m.get("b")! * 3, 1000);
});
test("unknown cost never counted as zero", () => {
  const r = computeMargins({ soldItems: [{ cardId: "x", variant: "base", quantity: 1, unitPriceCents: 500, date: "2026-12-22" }], costs: new Map() });
  assert.equal(r.marginCents, 0); assert.equal(r.unknownCostQuantity, 1); assert.equal(r.rows[0].costCents, null);
});
test("average cost weighted", () => {
  const c = averageCosts([line("x", "base", 1, 200), line("x", "base", 1, 400)]);
  assert.equal(c.get("x:base")!.avgUnitCostCents, 300);
});
test("Voggt fees by date", () => {
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-21", 21100), 536);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-31", 700), 47);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2027-01-01", 10000), 840);
  assert.equal(platformFeeCents(VOGGT_RULES, "voggt", "2026-12-20", 10000), 0);
});
```
- [ ] **Step 2:** RED → implement → GREEN (`npm test`, `npx tsc --noEmit`)
- [ ] **Step 3:** commit `"Compta marges : calculs (lots, prix de revient, marges, commissions)"`

### Task 3: Card search API and card picker

**Files:** Create `app/api/compta/cards/route.ts` (GET `?q=` and `?ids=`), `app/compta/components/CardPicker.tsx` (client)

**Interfaces:**
- GET `?q=` (≥ 2 chars) → `{ cards: { cardId; name; number; serieName; image: string|null; variants: { key; label; sitePriceCents: number|null }[] }[] }`, max 20, using `getAllCards`, `getCardNameOverrides` (renamed names searchable), `listVariants`, `applyStockOverrides` for prices (read only). Variant label: rarity (« Normale » for base when rarity is the card's).
- `CardPicker` props: `{ initialQuery?: string; onPick(card, variantKey): void }` — debounced search (300 ms), results with image, number and variant buttons.

- [ ] **Step 1:** implement; verify `npx tsc --noEmit`, build (dummy env: `DATABASE_URL="postgres://u:p@localhost:5432/db" AUTH_SECRET=x ADMIN_PASSWORD=x STRIPE_SECRET_KEY=sk_test_x NEXT_TELEMETRY_DISABLED=1 npx next build`)
- [ ] **Step 2:** commit `"Compta marges : recherche de cartes"`

### Task 4: Purchases « Cartes (détail) » and lots

**Files:** Modify `app/compta/components/ExpenseForm.tsx`, `app/api/compta/expenses/route.ts`, `app/api/compta/expenses/[id]/route.ts`, `app/compta/achats/page.tsx`, `lib/compta/expense-input.ts` (+test)

**Interfaces:**
- Form mode switch: « Dépense simple » | « Cartes (détail) ». Detail mode: CardPicker to add lines (card, variant, quantity, unit cost); toggle « Lot (prix total) » → total field + per-line quantities, unit costs pre-filled by `splitLot`, editable; save blocked unless Σ(qty × unit) = total. Category forced to `cartes`; expense amount = Σ lines.
- API accepts `lines` (JSON string field in the multipart form) validated by `parsePurchaseLines(raw: string): { ok: true; lines: PurchaseLineInput[] } | { ok: false; error: string }` (qty 1–999, unit cost ≥ 0 cents, ≤ 50 lines, card ids non-empty) — unit tested; create/update call `replacePurchaseLines`; delete calls `deletePurchaseLines`. If 0024 missing and lines sent → 503 with the 0024 message; simple expenses still work.
- Achats list shows each card line under its expense (name, variant, qty × unit).

- [ ] **Step 1:** tests for `parsePurchaseLines` (valid, qty 0, qty 1000, bad JSON, > 50 lines) — RED → GREEN
- [ ] **Step 2:** implement UI/API; tsc, tests, build
- [ ] **Step 3:** commit `"Compta marges : achats carte par carte et lots"`

### Task 5: Site order items from Stripe metadata

**Files:** Modify `lib/compta/stripe-fees.ts` (or create `lib/compta/order-items.ts`), dashboard loader in `app/compta/page.tsx`

**Interfaces:** When a session is retrieved for fees, also decode its card items (`decodeCompactMetadata` / the decoder used by `lib/order-contents.ts`; unit price = `unitAmountCents` from metadata, already after percent discount) and `saveOrderItems`. Add `fillMissingOrderItems(sessionIds, { max: 25, budgetMs: 10_000 })` for sessions with a known fee but no items (backfill). Refunded orders excluded later by the margin loader, not here. Missing 0024 → skip silently (fees still work).

- [ ] **Step 1:** implement; tsc, tests, build
- [ ] **Step 2:** commit `"Compta marges : cartes vendues sur le site"`

### Task 6: Live-sales import for the real Voggt file, SKU for Whatnot, commissions

**Files:** Modify `lib/compta/sales-import.ts` (+test), `app/api/compta/sales/import/route.ts`, `app/compta/components/SalesImport.tsx`

**Interfaces:**
- Header matching: exact first, then normalized header **starting with** a known name (so `Date de commande (DD/MM/YYYY HH:mm:ss)` → date). Add `commande` to order-id names (exact), `frais de port` / `shipping` as shipping column, `commission` as fees, `montant rembourse` / `refunded amount` as refund column, `statut de paiement` / `payment status` as payment status. Amount column stays exact `montant` (must not pick `Montant Net` / `Montant remboursé`).
- `ImportedSale` gains `shippingCents: number`, `items: { cardId; variant; quantity; unitPriceCents }[]` (from a `sku` column `<cardId>:<variant>` when present), `feesFromFile: boolean`.
- gross = amount + shipping − refunded; refunded ≥ amount + shipping → ignored « Remboursée »; payment status present and not « succès/success/paid/payé » → ignored « Paiement non abouti ».
- When the file has no fees column, the route applies `platformFeeCents(rules, channel, date, gross, 1)` per order id (fixed fee once per order) or per line.
- Preview shows commission source (« du fichier » / « calculée »).

- [ ] **Step 1: failing test with the two real sample rows** (Global Constraints): first → `{ date: "2026-12-21", label: "lot Elkebab746", grossCents: 21100, feesCents: 536, shippingCents: 500, importKey: "voggt:order:10665238:lot Elkebab746" }`, second gross 700 / fees 47; plus a refunded row and an unpaid row ignored; plus a Whatnot-like row with `SKU` `me06-001:reverse` → items.
- [ ] **Step 2:** RED → implement → GREEN; tsc, build
- [ ] **Step 3:** commit `"Compta marges : import Voggt reel, SKU Whatnot et commissions"`

### Task 7: Manual sale as an order with cards, and « Modifier » on existing sales

**Files:** Modify `app/compta/components/SaleForm.tsx`, `app/api/compta/sales/route.ts`, `app/api/compta/sales/[id]/route.ts` (add PATCH), `app/compta/ventes/page.tsx`

**Interfaces:** Manual form: date, canal, libellé, total payé par l'acheteur (envoi compris), frais (empty → computed by `platformFeeCents` for that channel/date, shown before saving), card lines via CardPicker (qty, unit price; prices default to the order total minus shipping split by site price when left empty). « Modifier » on each live sale opens the same form prefilled, CardPicker initial query = sale label; button « Recalculer la commission ». PATCH updates sale fields and `replaceSaleItems`.
- Checkbox « Retirer aussi du stock du site » (unchecked by default, shown when at least one card line exists): when checked on save, decrement `stock_overrides` for the sale's card lines not yet removed, reusing the per-group SQL of `lib/whatnot-sales.ts` (`applyGroup`: never above current stock, may go negative only by active reservations, warning when short) and `revalidatePublicStockCache()`. `compta_sale_items` gets `stock_removed boolean not null default false` (add it in 0024) so a line is never removed twice; removing or reducing a line afterwards does NOT restore stock (the form says « Le stock retiré n'est pas remis automatiquement : corrige-le dans l'admin si besoin. »). Result message: « N carte(s) retirée(s) du stock du site ».

- [ ] **Step 1:** implement; tsc, tests, build
- [ ] **Step 2:** commit `"Compta marges : ventes avec cartes et modification"`

### Task 8: Platform fee settings

**Files:** Create `app/compta/reglages/page.tsx`, `app/compta/components/PlatformFeeForm.tsx`, `app/api/compta/platform-fees/route.ts`, `app/api/compta/platform-fees/[id]/route.ts`; Modify `app/compta/components/ComptaNav.tsx` (add « Réglages »)

**Interfaces:** List rules per channel (date de début, %, frais fixes par commande), add/edit/delete; % entered like « 2,4 » → 240 bp; validation unit tested in a pure helper `parseFeeRule`.

- [ ] **Step 1:** test `parseFeeRule` (« 2,4 » → 240, « 8.4 » → 840, « 101 » rejected, fixed « 0,30 » → 30) — RED → GREEN
- [ ] **Step 2:** implement; tsc, build
- [ ] **Step 3:** commit `"Compta marges : reglages des commissions"`

### Task 9: Margins on the dashboard and `/compta/marges`

**Files:** Create `app/compta/marges/page.tsx`; Modify `app/compta/page.tsx`, `app/compta/components/ComptaNav.tsx` (add « Marges »)

**Interfaces:** Loader gathers sold items for the period: site orders (not refunded) → order items; live sales → sale items (unit price as stored); costs from `averageCosts(listAllPurchaseLines())`; `computeMargins`. Dashboard: card « Marge sur les cartes vendues » + « N cartes vendues à coût inconnu ». Marges page: period (mois / année via `?mois=` or `?annee=`), table per card (image, nom, variante, achetées, vendues, prix de revient moyen, prix de vente moyen, marge), sort (`?tri=marge|marge-asc|ventes`), total marge, « Valeur du stock au prix d'achat » (`stockValueAtCost`). 0024 missing → SetupNotice with the 0024 message on Marges and no margin card on the dashboard (dashboard otherwise unchanged).

- [ ] **Step 1:** implement; tsc, tests, build
- [ ] **Step 2:** commit `"Compta marges : bilan et onglet Marges"`
