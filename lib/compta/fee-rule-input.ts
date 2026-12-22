// Validation pure d'une regle de commission
import { SALES_CHANNELS } from "./categories";
import { isValidIsoDate } from "./expense-input";
import type { PlatformFeeRuleInput } from "./types";

export type FeeRuleResult =
  | { ok: true; fields: PlatformFeeRuleInput }
  | { ok: false; error: string };

export const FEE_CHANNELS = SALES_CHANNELS.filter(
  (c): c is Extract<(typeof SALES_CHANNELS)[number], { key: PlatformFeeRuleInput["channel"] }> =>
    c.key !== "site",
);

const MAX_FIXED_CENTS = 100_000; // 1 000 euros par commande

// « 2,4 » => 240 : positif, 2 decimales au plus. null si invalide
function parseHundredths(value: string): number | null {
  const s = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function parseFeeRule(get: (name: string) => string): FeeRuleResult {
  const channel = FEE_CHANNELS.find((c) => c.key === get("channel").trim())?.key;
  if (!channel) return { ok: false, error: "Plateforme invalide." };

  const startDate = get("startDate").trim();
  if (!isValidIsoDate(startDate)) return { ok: false, error: "Date de début invalide." };

  const percentBp = parseHundredths(get("percent").replace("%", ""));
  if (percentBp === null || percentBp > 10000) {
    return {
      ok: false,
      error: "Commission invalide : saisis un pourcentage entre 0 et 100, par exemple 2,4.",
    };
  }

  const fixedRaw = get("fixed").replace("€", "").trim();
  const fixedCents = fixedRaw === "" ? 0 : parseHundredths(fixedRaw);
  if (fixedCents === null || fixedCents > MAX_FIXED_CENTS) {
    return {
      ok: false,
      error: "Frais fixes invalides : saisis un montant positif ou nul, par exemple 0,30.",
    };
  }

  return { ok: true, fields: { channel, startDate, percentBp, fixedCents } };
}

// 240 => « 2,4 % »
export function formatPercentBp(bp: number): string {
  return `${String(bp / 100).replace(".", ",")} %`;
}
