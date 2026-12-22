// Decodage des metadonnees de commande Stripe (pur, sans dependance serveur)
import { inflateRawSync } from "zlib";
import type { VariantKey } from "./catalog";

export const COMPRESSED_ENCODING = "deflate64";

// [cardId, variante, quantite, prix unitaire paye en centimes]
export type CompactItem = [string, VariantKey, number, number?];

export function decodeCompactMetadata(
  metadata: Record<string, string> | null,
  key: "items" | "sleeves",
): unknown[] {
  if (!metadata) return [];

  const partsCount = Number(metadata[`${key}_parts`] ?? "0");
  const encoding = metadata[`${key}_encoding`];
  let raw = metadata[key] ?? "";

  if (!raw && partsCount > 0) {
    for (let i = 0; i < partsCount; i++) {
      const chunk = metadata[`${key}_${i}`];
      if (!chunk) return [];
      raw += chunk;
    }
  }

  if (!raw) return [];

  try {
    const json =
      encoding === COMPRESSED_ENCODING
        ? inflateRawSync(Buffer.from(raw, "base64")).toString("utf8")
        : raw;
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function decodeCardItems(metadata: Record<string, string> | null): CompactItem[] {
  return decodeCompactMetadata(metadata, "items").filter(
    (item): item is CompactItem =>
      Array.isArray(item) &&
      typeof item[0] === "string" &&
      typeof item[1] === "string" &&
      typeof item[2] === "number" &&
      (typeof item[3] === "undefined" ||
        item[3] === null ||
        typeof item[3] === "number"),
  );
}
