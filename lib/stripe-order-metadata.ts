import "server-only";

import { deflateRawSync } from "zlib";
import { COMPRESSED_ENCODING } from "./stripe-metadata-decode";

export { decodeCompactMetadata } from "./stripe-metadata-decode";

const META_VALUE_MAX = 450;

export function encodeCompactMetadata(
  key: "items" | "sleeves",
  value: unknown,
): Record<string, string> {
  const json = JSON.stringify(value);

  if (json.length <= META_VALUE_MAX) {
    return { [key]: json, [`${key}_parts`]: "1" };
  }

  const compressed = deflateRawSync(Buffer.from(json, "utf8")).toString(
    "base64",
  );
  const parts: Record<string, string> = {
    [`${key}_encoding`]: COMPRESSED_ENCODING,
  };

  let i = 0;
  for (
    let offset = 0;
    offset < compressed.length;
    offset += META_VALUE_MAX, i++
  ) {
    parts[`${key}_${i}`] = compressed.slice(offset, offset + META_VALUE_MAX);
  }

  parts[`${key}_parts`] = String(i);
  return parts;
}
