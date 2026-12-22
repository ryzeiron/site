import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPlatformFees, mapSalesRows, oldImportSuspects, type ExistingSale } from "./sales-import";

test("maps French columns and decimal comma", () => {
  const r = mapSalesRows([["Date de commande", "Titre", "Prix de vente", "Frais", "Numéro de commande"],
    ["05/12/2026", "Pikachu 025", "12,50 €", "1,20", "A1"]], "whatnot");
  assert.deepEqual(r.sales[0], { date: "2026-12-05", label: "Pikachu 025", grossCents: 1250, feesCents: 120, shippingCents: 0, shippingInGross: false, items: [], feesFromFile: true, orderId: "A1", importKey: "whatnot:order:A1:Pikachu 025" });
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
test("dates: ISO, timestamps in Paris time, unreadable ignored", () => {
  const r = mapSalesRows([["Date", "Total"], ["2026-12-05", "1"], ["2026-01-31T23:30:00Z", "1"], ["pas une date", "1"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => s.date), ["2026-12-05", "2026-02-01"]);
  assert.equal(r.ignored[0].reason, "Date illisible");
  assert.equal(r.ignored[0].line, 4);
});
test("thousands separators and missing date column", () => {
  const r = mapSalesRows([["Item", "Amount"], ["X", "1.234,56 €"]], "voggt", { defaultDate: "2026-12-21" });
  assert.equal(r.sales[0].grossCents, 123456);
  assert.equal(r.sales[0].date, "2026-12-21");
});
import { parseSaleFields } from "./sales-import";
test("manual sale: fees optional, bad inputs rejected", () => {
  const ok = parseSaleFields((n) => ({ date: "2026-12-05", channel: "voggt", label: " Lot ", gross: "12,5", fees: "" })[n] ?? "");
  assert.deepEqual(ok, { ok: true, fields: { date: "2026-12-05", channel: "voggt", label: "Lot", grossCents: 1250, feesCents: 0 } });
  const bad = parseSaleFields((n) => ({ date: "2026-12-05", channel: "site", label: "x", gross: "1", fees: "" })[n] ?? "");
  assert.equal(bad.ok, false);
});

test("dateless lines: default date is part of the key", () => {
  const rows = [["Title", "Total"], ["Card", "3"]];
  const a = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" }).sales[0].importKey;
  const b = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-08" }).sales[0].importKey;
  const a2 = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" }).sales[0].importKey;
  assert.notEqual(a, b);
  assert.equal(a, a2);
});
test("file with date column ignores default date in key", () => {
  const rows = [["Date", "Total"], ["2026-12-05", "3"]];
  const a = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" });
  const b = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-08" });
  assert.equal(a.sales[0].importKey, b.sales[0].importKey);
  assert.equal(a.hasDateColumn, true);
});
test("hasDateColumn false without date column", () => {
  assert.equal(mapSalesRows([["Title", "Total"], ["Card", "3"]], "whatnot", { defaultDate: "2026-12-01" }).hasDateColumn, false);
});
test("ambiguous lone separator + 3 digits is ignored", () => {
  const r = mapSalesRows([["Title", "Total"], ["A", "1,234"], ["B", "1.234"], ["C", "€1,234"], ["D", "12,50"], ["E", "1 234,56"], ["F", "1,234.56"], ["G", "1.234,56"]], "whatnot");
  assert.deepEqual(r.sales.map((s) => [s.label, s.grossCents]), [["D", 1250], ["E", 123456], ["F", 123456], ["G", 123456]]);
  assert.deepEqual(r.ignored.map((i) => i.reason), ["Montant ambigu", "Montant ambigu", "Montant ambigu"]);
});

const VOGGT_HEADER = "Commande,Item,Description,Date de commande (DD/MM/YYYY HH:mm:ss),Client,Statut de paiement,Statut de l'envoi,Montant,Frais de port,Transporteur,Numéro de suivi,Frais d'envoi facilité,Date de génération de l'étiquette d'envoi (DD/MM/YYYY HH:mm:ss),Commission,Montant remboursé,Raison du remboursement,Date du remboursement (DD/MM/YYYY HH:mm:ss),Montant Net,Devise,Show";
const VOGGT_ROWS = [
  "10665238,lot Elkebab746,vu en live,21/12/2026 19:00:13,Elkebab746,succès,En attente,206,5,,,0,N/A,5.36,0,,,205.64,eur,373437",
  "10664480,SL3.5 - Palkia reverse 24/73 SL legendes brillantes,vu en live,21/12/2026 15:51:04,Xav4one,succès,En attente,2,5,,,0,N/A,0.47,0,,,6.53,eur,373437",
];
const voggt = (...lines: string[]) =>
  mapSalesRows([VOGGT_HEADER, ...lines].map((l) => l.split(",")), "voggt", { defaultDate: "2026-12-30" });
// modifie des colonnes de la premiere ligne reelle
function variant(changes: Record<string, string>): string {
  const headers = VOGGT_HEADER.split(",");
  const cells = VOGGT_ROWS[0].split(",");
  for (const [name, value] of Object.entries(changes)) cells[headers.indexOf(name)] = value;
  return cells.join(",");
}

test("real Voggt export: date, order id, shipping and commission", () => {
  const r = voggt(...VOGGT_ROWS);
  assert.deepEqual(r.ignored, []);
  assert.equal(r.hasDateColumn, true);
  assert.deepEqual(r.sales[0], {
    date: "2026-12-21",
    label: "lot Elkebab746",
    grossCents: 21100,
    feesCents: 536,
    shippingCents: 500,
    shippingInGross: true,
    items: [],
    feesFromFile: true,
    orderId: "10665238",
    importKey: "voggt:order:10665238:lot Elkebab746",
  });
  assert.equal(r.sales[1].grossCents, 700);
  assert.equal(r.sales[1].feesCents, 47);
  assert.equal(r.sales[1].date, "2026-12-21");
});
test("refunds are deducted, fully refunded lines ignored", () => {
  const partial = voggt(variant({ "Montant remboursé": "1" }));
  assert.equal(partial.sales[0].grossCents, 21000);
  const full = voggt(variant({ "Montant remboursé": "211" }), variant({ "Montant remboursé": "300" }));
  assert.equal(full.sales.length, 0);
  assert.deepEqual(full.ignored.map((i) => i.reason), ["Remboursée", "Remboursée"]);
  assert.equal(voggt(variant({ "Montant remboursé": "abc" })).ignored[0].reason, "Remboursement illisible");
});
test("unpaid lines are ignored, empty status accepted", () => {
  const r = voggt(variant({ "Statut de paiement": "En attente" }), variant({ "Statut de paiement": "échec" }));
  assert.equal(r.sales.length, 0);
  assert.deepEqual(r.ignored.map((i) => i.reason), ["Paiement non abouti", "Paiement non abouti"]);
  for (const status of ["", "Payé", "Payée", "paid", "Completed", "Réussi"]) {
    assert.equal(voggt(variant({ "Statut de paiement": status })).sales.length, 1, status);
  }
  assert.equal(voggt(variant({ "Statut de l'envoi": "Annulée" })).ignored[0].reason, "Annulée");
});
test("free item with paid shipping is kept", () => {
  assert.equal(voggt(variant({ Montant: "0" })).sales[0].grossCents, 500);
});
test("shipping columns are never read as fees", () => {
  const r = mapSalesRows([["Montant", "Frais de port", "Frais d'envoi facilité"], ["10", "3", "2"]], "voggt");
  assert.deepEqual([r.sales[0].grossCents, r.sales[0].feesCents, r.sales[0].feesFromFile], [1300, 0, false]);
});
test("Whatnot SKU links the card, invalid SKU keeps the line", () => {
  const r = mapSalesRows([["Title", "SKU", "Quantity", "Price", "Shipping"],
    ["A", "me06-001:Reverse", "2", "7", "3"],
    ["B", "pas un sku", "1", "4", ""],
    ["C", "me06-002:base", "", "4", ""]], "whatnot");
  assert.deepEqual(r.sales[0].items, [{ cardId: "me06-001", variant: "reverse", quantity: 2, unitPriceCents: 350 }]);
  assert.equal(r.sales[0].grossCents, 700);
  assert.deepEqual([r.sales[0].shippingCents, r.sales[0].shippingInGross], [300, false]);
  assert.deepEqual(r.sales[1].items, []);
  assert.equal(r.sales[1].grossCents, 400);
  assert.deepEqual(r.sales[2].items, [{ cardId: "me06-002", variant: "base", quantity: 1, unitPriceCents: 400 }]);
});

const RULES = [
  { id: "a", channel: "voggt" as const, startDate: "2026-12-21", percentBp: 240, fixedCents: 30 },
];
test("computed commission: fixed fee once per order, shares sum exactly", () => {
  const { sales } = mapSalesRows([["Commande", "Item", "Montant", "Date"],
    ["1", "A", "10", "21/12/2026"], ["1", "B", "20", "21/12/2026"], ["2", "C", "10", "21/12/2026"],
    ["", "D", "10", "21/12/2026"], ["", "E", "10", "21/12/2026"]], "voggt");
  // commande 1 : 2,4 % de 30 EUR + 0,30 = 1,02
  assert.deepEqual(applyPlatformFees(sales, RULES, "voggt").map((s) => s.feesCents), [34, 68, 54, 54, 54]);
});
test("computed commission never replaces the file commission", () => {
  assert.deepEqual(applyPlatformFees(voggt(...VOGGT_ROWS).sales, RULES, "voggt").map((s) => s.feesCents), [536, 47]);
});

test("computed commission outside Voggt includes shipping not counted in gross", () => {
  const { sales } = mapSalesRows([["Order ID", "Title", "Price", "Shipping", "Date"],
    ["9", "A", "10", "3", "21/12/2026"]], "whatnot");
  assert.equal(sales[0].grossCents, 1000);
  const rules = [{ id: "w", channel: "whatnot" as const, startDate: "2026-12-01", percentBp: 1000, fixedCents: 0 }];
  // 10 % de 13 EUR (port compris)
  assert.deepEqual(applyPlatformFees(sales, rules, "whatnot").map((s) => s.feesCents), [130]);
});

test("partial refund is kept net whatever the refund wording", () => {
  const probes: Record<string, string>[] = [
    { "Statut de paiement": "Partiellement remboursé" },
    { "Statut de paiement": "Remboursé partiellement" },
    { "Statut de l'envoi": "Remboursée" },
  ];
  for (const probe of probes) {
    const r = voggt(variant({ "Montant remboursé": "10", ...probe }));
    assert.deepEqual(r.ignored, [], JSON.stringify(probe));
    assert.equal(r.sales[0].grossCents, 20100);
  }
});
test("full refund with refund wording is ignored as refunded", () => {
  const r = voggt(variant({ "Montant remboursé": "211", "Statut de paiement": "Remboursé", "Statut de l'envoi": "Annulée" }));
  assert.equal(r.sales.length, 0);
  assert.equal(r.ignored[0].reason, "Remboursée");
});
test("unpaid stays ignored, even with a partial refund", () => {
  for (const status of ["échec", "failed", "pending", "En attente", "Annulé"]) {
    assert.equal(voggt(variant({ "Statut de paiement": status })).sales.length, 0, status);
  }
  for (const status of ["échec", "failed", "pending", "En attente"]) {
    const r = voggt(variant({ "Statut de paiement": status, "Montant remboursé": "10" }));
    assert.equal(r.ignored[0]?.reason, "Paiement non abouti", status);
  }
});
test("partial refund lowers the card unit price, never below zero", () => {
  const run = (refund: string, channel: "whatnot" | "voggt") =>
    mapSalesRows([["Title", "SKU", "Quantity", "Price", "Shipping", "Refunded amount"],
      ["A", "me06-001:base", "2", "7", "3", refund]], channel);
  const price = (refund: string) => run(refund, "voggt").sales[0].items[0].unitPriceCents;
  assert.equal(price("1"), 300);
  assert.equal(price("9"), 0);
  // hors Voggt le port ne compte pas : rembourser plus que l'article = remboursee
  assert.equal(run("9", "whatnot").ignored[0].reason, "Remboursée");
});

test("shipping is added to the gross on Voggt only", () => {
  const rows = [["Montant", "Frais de port"], ["10", "3"]];
  for (const channel of ["whatnot", "autre"] as const) {
    const s = mapSalesRows(rows, channel, { defaultDate: "2026-12-01" }).sales[0];
    assert.deepEqual([s.grossCents, s.shippingCents, s.shippingInGross], [1000, 300, false]);
  }
  assert.equal(mapSalesRows(rows, "voggt", { defaultDate: "2026-12-01" }).sales[0].grossCents, 1300);
});
test("outside Voggt: a free item with paid shipping is ignored, refunds compare to the item price", () => {
  const rows = [["Montant", "Frais de port", "Montant remboursé"], ["0", "3", ""], ["10", "3", "10"]];
  const r = mapSalesRows(rows, "whatnot", { defaultDate: "2026-12-01" });
  assert.equal(r.sales.length, 0);
  assert.deepEqual(r.ignored.map((i) => i.reason), ["Montant nul", "Remboursée"]);
});

test("SKU and quantity columns matched by contains", () => {
  const r = mapSalesRows([["Title", "Product SKU", "Quantity Sold", "Price"], ["A", "me06-001:base", "2", "7"]], "whatnot");
  assert.deepEqual(r.sales[0].items, [{ cardId: "me06-001", variant: "base", quantity: 2, unitPriceCents: 350 }]);
});

const DESCRIPTION = "Carte Pokémon Pikachu 025/165 | Série : 151 (MEW) | Rareté : Reverse | Langue : Français | Boutique : pokedel62.fr | Réf : me06-001:reverse";
test("card reference read from the description when there is no SKU column", () => {
  const r = mapSalesRows([["Item", "Description", "Montant", "Frais de port", "Montant remboursé"],
    ["Pikachu", DESCRIPTION, "5", "3", "1"],
    ["Ref sans accent", "ref:me06-002:Base | suite", "4", "", ""],
    ["Sans ref", "vu en live", "4", "", ""]], "voggt", { defaultDate: "2026-12-01" });
  assert.deepEqual(r.sales[0].items, [{ cardId: "me06-001", variant: "reverse", quantity: 1, unitPriceCents: 400 }]);
  assert.deepEqual(r.sales[1].items, [{ cardId: "me06-002", variant: "base", quantity: 1, unitPriceCents: 400 }]);
  assert.deepEqual(r.sales[2].items, []);
});
test("a truncated reference is ignored", () => {
  const r = mapSalesRows([["Item", "Description", "Montant"], ["A", "Réf : me06-001:rever…", "5"]], "voggt");
  assert.deepEqual(r.sales[0].items, []);
});

test("lines maybe imported with the old version are flagged once", () => {
  const { sales } = voggt(...VOGGT_ROWS);
  const old = (patch: Partial<ExistingSale>): ExistingSale => ({
    date: "2026-12-21", label: "lot Elkebab746", grossCents: 20600, importKey: "voggt:abc", ...patch,
  });
  const flagged = (existing: ExistingSale[]) => oldImportSuspects(sales, existing, "voggt");
  const key = sales[0].importKey;
  assert.deepEqual(flagged([old({})]), [key]); // ancien brut sans le port
  assert.deepEqual(flagged([old({ grossCents: 21100 })]), [key]);
  assert.deepEqual(flagged([old({ date: "2026-12-30" })]), [key]); // datee du jour de l'ancien import
  assert.deepEqual(flagged([old({ date: "2026-12-20" })]), []);
  assert.deepEqual(flagged([old({ date: "2027-03-01" })]), []);
  assert.deepEqual(flagged([old({ grossCents: 5000 })]), []);
  assert.deepEqual(flagged([old({ label: "autre" })]), []);
  assert.deepEqual(flagged([old({ importKey: null })]), []); // saisie a la main
  assert.deepEqual(flagged([old({ importKey: "voggt:order:1:lot Elkebab746" })]), []);
  // deja importee avec la nouvelle cle : ignoree par l'import, pas signalee
  assert.deepEqual(flagged([old({}), old({ importKey: key })]), []);
  const twice = [sales[0], { ...sales[0], importKey: `${key}#2` }];
  assert.deepEqual(oldImportSuspects(twice, [old({})], "voggt"), [key]);
});
