import "server-only";
import crypto from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import { getSerie, listVariants, type Card } from "./catalog";
import { getCardsByIds } from "./custom-cards";
import { getDb } from "./db/client";
import { stockOverrides, whatnotSaleImports } from "./db/schema";
import { applyStockOverrides } from "./stock";
import { getInStockCandidates, whatnotTitle } from "./whatnot-export";

// Import du fichier des ventes Whatnot (Seller Hub) : chaque carte vendue
// pendant un live est retiree du stock du site. Whatnot n'a pas d'API
// publique, d'ou cet import manuel en deux temps (apercu puis validation).

export const MAX_SALES_FILE_BYTES = 5 * 1024 * 1024;
const MAX_SALES_ROWS = 5000;
const MAX_QUANTITY_PER_LINE = 999;

export type SalesLine = {
  row: number; // numero de ligne dans le fichier (1 = premiere ligne)
  sku: string;
  title: string;
  orderId: string;
  quantity: number;
  lineKey: string;
};

export type SalesColumns = {
  sku: string | null;
  title: string | null;
  quantity: string | null;
  orderId: string | null;
  status: string[];
};

export type ParsedSalesFile = {
  columns: SalesColumns;
  lines: SalesLine[];
  cancelled: { row: number; label: string }[];
  ignored: { row: number; label: string; reason: string }[];
};

// ---------- Lecture du CSV ----------

// UTF-8 d'abord ; sinon Windows-1252 (CSV enregistre depuis Excel FR).
export function decodeSalesFile(buffer: ArrayBuffer) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer);
  }
  return text.replace(/^﻿/, "");
}

export function isSpreadsheetBinary(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer.slice(0, 4));
  // Zip (xlsx) ou ancien format Excel (xls).
  return (
    (bytes[0] === 0x50 && bytes[1] === 0x4b) ||
    (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
  );
}

function detectDelimiter(text: string) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (const char of text) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (char === "\n" || char === "\r")) break;
    else if (!inQuotes && char in counts) counts[char as keyof typeof counts] += 1;
  }
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","]) return "\t";
  return ",";
}

// Parseur CSV : guillemets, "" echappes, retours a la ligne dans un champ.
export function parseCsv(text: string): string[][] {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"' && cell.trim() === "") {
      cell = "";
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

// ---------- Colonnes (francais ou anglais) ----------

function normalizeHeader(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NEGATIVE_WORDS = /\b(cancel\w*|annul\w*|refund\w*|rembours\w*|status|statut|date)\b/;

function findColumn(
  headers: string[],
  exact: string[],
  contains: string[],
  exclude: RegExp = NEGATIVE_WORDS,
) {
  for (const name of exact) {
    const index = headers.indexOf(name);
    if (index >= 0) return index;
  }
  for (const part of contains) {
    const index = headers.findIndex(
      (header) => header.includes(part) && !exclude.test(header),
    );
    if (index >= 0) return index;
  }
  return -1;
}

function detectColumns(rawHeaders: string[]) {
  const headers = rawHeaders.map(normalizeHeader);
  const sku = findColumn(headers, ["sku"], ["sku"]);
  const quantity = findColumn(
    headers,
    ["quantity", "quantite", "qty", "product quantity", "quantity sold", "quantite vendue"],
    ["quantit", "qty"],
  );
  const title = findColumn(
    headers,
    [
      "title",
      "titre",
      "product name",
      "nom du produit",
      "item",
      "item name",
      "listing title",
      "product title",
      "titre du produit",
    ],
    ["product name", "nom du produit", "titre", "title", "item name"],
  );
  const orderId = findColumn(
    headers,
    [
      "order id",
      "order number",
      "order numeric id",
      "commande",
      "id de commande",
      "id commande",
      "numero de commande",
      "n de commande",
    ],
    ["order id", "order number", "commande"],
  );

  // Colonnes de statut (texte) et d'annulation / remboursement (oui / non).
  const statusText: number[] = [];
  const statusFlag: number[] = [];
  headers.forEach((header, index) => {
    if (/\b(status|statut)\b/.test(header)) statusText.push(index);
    else if (/(cancel|annul|refund|rembours)/.test(header)) statusFlag.push(index);
  });

  return { headers, sku, quantity, title, orderId, statusText, statusFlag };
}

const CANCELLED_TEXT = /(cancel|annul|refund|rembours|fail|echou|echec)/;
const TRUE_VALUES = new Set(["true", "yes", "oui", "vrai", "1", "x", "y"]);

function isCancelled(
  cells: string[],
  statusText: number[],
  statusFlag: number[],
) {
  for (const index of statusText) {
    if (CANCELLED_TEXT.test(normalizeHeader(cells[index] ?? ""))) return true;
  }
  for (const index of statusFlag) {
    if (TRUE_VALUES.has(normalizeHeader(cells[index] ?? ""))) return true;
  }
  return false;
}

function parseQuantity(value: string | undefined) {
  if (value === undefined || value.trim() === "") return 1;
  const parsed = Number.parseInt(value.replace(/[^\d-]/g, ""), 10);
  if (!Number.isFinite(parsed)) return 1;
  return Math.min(MAX_QUANTITY_PER_LINE, Math.max(0, parsed));
}

export function normalizeTitle(value: string) {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function parseWhatnotSales(text: string): ParsedSalesFile {
  const rows = parseCsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ""));
  if (rows.length === 0) throw new Error("Le fichier est vide.");
  if (rows.length > MAX_SALES_ROWS + 1) {
    throw new Error(`Fichier trop long (${MAX_SALES_ROWS} lignes maximum).`);
  }

  // L'en-tete est la premiere ligne (parmi les 5 premieres) avec SKU ou titre.
  let headerIndex = -1;
  let columns = detectColumns(rows[0]);
  for (let i = 0; i < Math.min(5, rows.length); i += 1) {
    const detected = detectColumns(rows[i]);
    if (detected.sku >= 0 || detected.title >= 0) {
      headerIndex = i;
      columns = detected;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new Error(
      "Colonnes introuvables : le fichier doit contenir une colonne « SKU » (ou un titre de produit).",
    );
  }

  const rawHeaders = rows[headerIndex];
  const lines: SalesLine[] = [];
  const cancelled: ParsedSalesFile["cancelled"] = [];
  const ignored: ParsedSalesFile["ignored"] = [];
  const seenKeys = new Map<string, number>();
  const statusColumns = new Set([...columns.statusText, ...columns.statusFlag]);

  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const cells = rows[i].map((cell) => cell.trim());
    const rowNumber = i + 1;
    const sku = columns.sku >= 0 ? cells[columns.sku] ?? "" : "";
    const title = columns.title >= 0 ? cells[columns.title] ?? "" : "";
    const orderId = columns.orderId >= 0 ? cells[columns.orderId] ?? "" : "";
    const label = title || sku || `Ligne ${rowNumber}`;

    if (isCancelled(cells, columns.statusText, columns.statusFlag)) {
      cancelled.push({ row: rowNumber, label });
      continue;
    }

    if (!sku && !title) {
      ignored.push({ row: rowNumber, label, reason: "Ni SKU ni titre" });
      continue;
    }

    const quantity = columns.quantity >= 0 ? parseQuantity(cells[columns.quantity]) : 1;
    if (quantity <= 0) {
      ignored.push({ row: rowNumber, label, reason: "Quantité 0" });
      continue;
    }

    // Cle anti double import : commande + SKU, sinon empreinte de la ligne
    // (sans les colonnes de statut, qui changent apres l'envoi).
    let baseKey: string;
    if (orderId) {
      baseKey = `order:${orderId}|${sku || normalizeTitle(title)}`;
    } else {
      const stableCells = cells.filter((_, index) => !statusColumns.has(index));
      baseKey = `raw:${crypto
        .createHash("sha256")
        .update(stableCells.join("\u001f"))
        .digest("hex")
        .slice(0, 40)}`;
    }
    // Meme cle deux fois dans le fichier : 2 ventes distinctes (#2, #3...).
    const occurrence = (seenKeys.get(baseKey) ?? 0) + 1;
    seenKeys.set(baseKey, occurrence);
    const lineKey = occurrence > 1 ? `${baseKey}#${occurrence}` : baseKey;

    lines.push({ row: rowNumber, sku, title, orderId, quantity, lineKey });
  }

  const name = (index: number) => (index >= 0 ? rawHeaders[index]?.trim() || null : null);
  return {
    columns: {
      sku: name(columns.sku),
      title: name(columns.title),
      quantity: name(columns.quantity),
      orderId: name(columns.orderId),
      status: [...columns.statusText, ...columns.statusFlag]
        .map((index) => rawHeaders[index]?.trim() ?? "")
        .filter(Boolean),
    },
    lines,
    cancelled,
    ignored,
  };
}

// ---------- Correspondance avec les cartes du site ----------

export type MatchedLine = SalesLine & {
  cardId: string;
  variant: string;
  matchedBy: "sku" | "titre";
};

export type UnmatchedLine = {
  row: number;
  sku: string;
  title: string;
  quantity: number;
  reason: string;
};

function splitSku(sku: string) {
  const index = sku.lastIndexOf(":");
  if (index <= 0) return null;
  return { cardId: sku.slice(0, index).trim(), variant: sku.slice(index + 1).trim().toLowerCase() };
}

function hasVariant(card: Card, variant: string) {
  return listVariants(card, { includeHidden: true }).some((entry) => entry.key === variant);
}

export async function matchSalesLines(lines: SalesLine[]) {
  const matched: MatchedLine[] = [];
  const unmatched: UnmatchedLine[] = [];
  const pending: SalesLine[] = [];

  // 1) Par SKU "<cardId>:<variante>" (rempli par l'export du site).
  const skuParts = lines.map((line) => (line.sku ? splitSku(line.sku) : null));
  const cardsById = await getCardsByIds(
    Array.from(new Set(skuParts.flatMap((part) => (part ? [part.cardId] : [])))),
  );

  lines.forEach((line, index) => {
    const part = skuParts[index];
    const card = part ? cardsById.get(part.cardId) : undefined;
    if (part && card && hasVariant(card, part.variant)) {
      matched.push({ ...line, cardId: card.id, variant: part.variant, matchedBy: "sku" });
    } else {
      pending.push(line);
    }
  });

  // 2) Sinon par titre exact, compare aux titres de l'export (cartes en stock).
  if (pending.some((line) => line.title)) {
    const byTitle = new Map<string, { cardId: string; variant: string } | "ambigu">();
    for (const card of await getInStockCandidates("")) {
      for (const { key, variant } of listVariants(card)) {
        if (variant.stock <= 0 || variant.price <= 0) continue;
        const title = normalizeTitle(whatnotTitle(card, variant));
        const existing = byTitle.get(title);
        byTitle.set(
          title,
          existing && (existing === "ambigu" || existing.cardId !== card.id || existing.variant !== key)
            ? "ambigu"
            : { cardId: card.id, variant: key },
        );
      }
    }

    for (const line of pending) {
      const found = line.title ? byTitle.get(normalizeTitle(line.title)) : undefined;
      if (found && found !== "ambigu") {
        matched.push({ ...line, ...found, matchedBy: "titre" });
      } else {
        unmatched.push({
          row: line.row,
          sku: line.sku,
          title: line.title,
          quantity: line.quantity,
          reason:
            found === "ambigu"
              ? "Titre ambigu (plusieurs cartes)"
              : line.sku
                ? "SKU inconnu et titre introuvable"
                : "Pas de SKU, titre introuvable",
        });
      }
    }
  } else {
    for (const line of pending) {
      unmatched.push({
        row: line.row,
        sku: line.sku,
        title: line.title,
        quantity: line.quantity,
        reason: "SKU inconnu sur le site",
      });
    }
  }

  matched.sort((a, b) => a.row - b.row);
  unmatched.sort((a, b) => a.row - b.row);
  return { matched, unmatched };
}

// ---------- Lignes deja importees ----------

// Table absente (migration pas encore passee dans Neon) : code Postgres 42P01.
export function isMissingTableError(error: unknown) {
  const codes = [
    (error as { code?: unknown })?.code,
    (error as { cause?: { code?: unknown } })?.cause?.code,
  ];
  return codes.includes("42P01");
}

// null = table absente (migration a lancer).
export async function loadImportedKeys(keys: string[]): Promise<Set<string> | null> {
  const found = new Set<string>();
  try {
    if (keys.length === 0) {
      // Verifie quand meme que la table existe.
      await getDb().select({ id: whatnotSaleImports.id }).from(whatnotSaleImports).limit(1);
      return found;
    }
    for (let i = 0; i < keys.length; i += 500) {
      const rows = await getDb()
        .select({ lineKey: whatnotSaleImports.lineKey })
        .from(whatnotSaleImports)
        .where(inArray(whatnotSaleImports.lineKey, keys.slice(i, i + 500)));
      for (const row of rows) found.add(row.lineKey);
    }
    return found;
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
}

// ---------- Recap par carte / variante ----------

export type SalesGroup = {
  cardId: string;
  variant: string;
  name: string;
  number: string;
  serie: string;
  rarity: string;
  currentStock: number;
  quantity: number;
  newStock: number;
  lines: number;
  matchedBy: ("sku" | "titre")[];
};

export async function buildSalesGroups(lines: MatchedLine[]): Promise<SalesGroup[]> {
  const groups = new Map<string, { lines: MatchedLine[]; quantity: number }>();
  for (const line of lines) {
    const key = `${line.cardId}\u0000${line.variant}`;
    const group = groups.get(key) ?? { lines: [], quantity: 0 };
    group.lines.push(line);
    group.quantity += line.quantity;
    groups.set(key, group);
  }

  const ids = Array.from(new Set(lines.map((line) => line.cardId)));
  const cards = new Map(
    (await applyStockOverrides(Array.from((await getCardsByIds(ids)).values()))).map(
      (card) => [card.id, card] as const,
    ),
  );

  const result: SalesGroup[] = [];
  for (const { lines: groupLines, quantity } of groups.values()) {
    const { cardId, variant } = groupLines[0];
    const card = cards.get(cardId);
    if (!card) continue;
    const entry = listVariants(card, { includeHidden: true }).find((v) => v.key === variant);
    const currentStock = entry?.variant.stock ?? 0;
    result.push({
      cardId,
      variant,
      name: card.name,
      number: card.number,
      serie: getSerie(card.serieId)?.name ?? "",
      rarity: entry?.variant.rarity ?? "",
      currentStock,
      quantity,
      newStock: Math.max(0, currentStock - quantity),
      lines: groupLines.length,
      matchedBy: Array.from(new Set(groupLines.map((line) => line.matchedBy))),
    });
  }

  return result.sort(
    (a, b) => a.serie.localeCompare(b.serie, "fr") || a.number.localeCompare(b.number, "fr", { numeric: true }),
  );
}

// ---------- Application ----------

export type AppliedGroup = SalesGroup & { error?: string };

// Enregistre les lignes puis baisse le stock (jamais sous 0). L'insertion
// avec ON CONFLICT DO NOTHING garantit qu'une ligne n'est retiree qu'une fois,
// meme si le bouton est clique deux fois.
export async function applySalesLines(lines: MatchedLine[]) {
  const db = getDb();
  const insertedKeys = new Set<string>();

  for (let i = 0; i < lines.length; i += 200) {
    const rows = await db
      .insert(whatnotSaleImports)
      .values(
        lines.slice(i, i + 200).map((line) => ({
          id: crypto.randomUUID(),
          lineKey: line.lineKey,
          cardId: line.cardId,
          variant: line.variant,
          quantity: line.quantity,
        })),
      )
      .onConflictDoNothing({ target: whatnotSaleImports.lineKey })
      .returning({ lineKey: whatnotSaleImports.lineKey });
    for (const row of rows) insertedKeys.add(row.lineKey);
  }

  const toApply = lines.filter((line) => insertedKeys.has(line.lineKey));
  const groups = await buildSalesGroups(toApply);
  const applied: AppliedGroup[] = [];

  for (const group of groups) {
    const groupKeys = toApply
      .filter((line) => line.cardId === group.cardId && line.variant === group.variant)
      .map((line) => line.lineKey);
    try {
      const [row] = await db
        .insert(stockOverrides)
        .values({ cardId: group.cardId, variant: group.variant, stock: group.newStock })
        .onConflictDoUpdate({
          target: [stockOverrides.cardId, stockOverrides.variant],
          set: {
            stock: sql`GREATEST(0, ${stockOverrides.stock} - ${group.quantity})`,
            updatedAt: new Date(),
          },
        })
        .returning({ stock: stockOverrides.stock });
      applied.push({ ...group, newStock: row?.stock ?? group.newStock });
    } catch (error) {
      // Stock non modifie : on libere les lignes pour pouvoir reessayer.
      await db
        .delete(whatnotSaleImports)
        .where(inArray(whatnotSaleImports.lineKey, groupKeys))
        .catch(() => undefined);
      applied.push({
        ...group,
        newStock: group.currentStock,
        error: error instanceof Error ? error.message : "Erreur stock",
      });
    }
  }

  return {
    applied,
    skippedLines: lines.length - toApply.length,
  };
}
