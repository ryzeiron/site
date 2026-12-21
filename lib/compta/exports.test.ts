import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRecettesCsv,
  buildAchatsCsv,
  buildUrssafCsv,
  buildRecettesEntries,
  monthlyRevenue,
} from "./exports";
import type { ExpenseRow, SaleRow, SiteOrderRow } from "./types";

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

const order = (o: Partial<SiteOrderRow>): SiteOrderRow => ({
  orderId: "o1", stripeSessionId: "s", createdAt: new Date("2026-01-31T23:30:00Z"),
  totalCents: 2000, shippingCents: 0, status: "paid", customerName: null, customerEmail: "a@b.fr", ...o,
});
const sale = (o: Partial<SaleRow>): SaleRow => ({
  id: "1", date: "2026-02-10", channel: "whatnot", label: "Live", grossCents: 500, feesCents: 0, importKey: null, createdAt: new Date(), ...o,
});

test("recettes entries: Paris date, refunded excluded, sorted", () => {
  const entries = buildRecettesEntries(
    [order({}), order({ orderId: "o2", status: "refunded" })],
    [sale({ date: "2026-02-01" })],
  );
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], { date: "2026-02-01", reference: "o1", client: "a@b.fr", channel: "site", paymentMethod: "Carte (Stripe)", amountCents: 2000 });
  assert.equal(entries[1].paymentMethod, "Plateforme");
  assert.equal(entries[1].reference, "Live");
});

test("monthlyRevenue includes empty months", () => {
  const entries = buildRecettesEntries([], [sale({ date: "2026-02-10" }), sale({ date: "2026-04-01", grossCents: 100 })]);
  assert.deepEqual(monthlyRevenue(entries, "2026-02", "2026-04"), [
    { month: "2026-02", revenueCents: 500 },
    { month: "2026-03", revenueCents: 0 },
    { month: "2026-04", revenueCents: 100 },
  ]);
});

test("achats CSV uses note or category label", () => {
  const row = { date: "2026-03-04", supplier: "Dragon \"Shop\"", category: "cartes", amountCents: 999, paymentMethod: null, note: null } as ExpenseRow;
  const csv = buildAchatsCsv([row, { ...row, note: "Lot", paymentMethod: "CB" }]);
  assert.ok(csv.startsWith("\uFEFFDate;Fournisseur;Nature;Catégorie;Montant;Mode de paiement\r\n"));
  assert.ok(csv.includes('04/03/2026;"Dragon ""Shop""";Cartes et lots;Cartes et lots;9,99;\r\n'));
  assert.ok(csv.includes("04/03/2026;"));
  assert.ok(csv.includes(";Lot;Cartes et lots;9,99;CB\r\n"));
});

test("CSV neutralise les formules dans les colonnes texte seulement", () => {
  const achats = buildAchatsCsv([
    { date: "2026-03-04", supplier: '=HYPERLINK("x")', category: "cartes", amountCents: -300, paymentMethod: "@cmd", note: "-2+3" } as ExpenseRow,
  ]);
  assert.ok(achats.includes(`;"'=HYPERLINK(""x"")";'-2+3;Cartes et lots;-3,00;'@cmd\r\n`));
  const recettes = buildRecettesCsv([
    { date: "2026-12-05", reference: "+1", client: "+cmd|x", channel: "site", paymentMethod: "Carte (Stripe)", amountCents: -300 },
  ]);
  assert.ok(recettes.includes("05/12/2026;'+1;'+cmd|x;Site;Carte (Stripe);-3,00\r\n"));
});

test("CSV met entre guillemets une valeur avec retour a la ligne", () => {
  const csv = buildRecettesCsv([
    { date: "2026-12-05", reference: "R", client: "Jean\nDupont", channel: "site", paymentMethod: "Carte (Stripe)", amountCents: 100 },
  ]);
  assert.ok(csv.includes('R;"Jean\nDupont";Site'));
});

test("recettes entries skip orders without recorded amount", () => {
  const entries = buildRecettesEntries([order({}), order({ orderId: "o3", totalCents: null })], []);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].reference, "o1");
});
