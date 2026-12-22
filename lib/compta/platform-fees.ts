// Commissions des plateformes (pur, sans dependance serveur)
import type { SalesChannel } from "./categories";
import type { PlatformFeeRule } from "./types";

// Regle en vigueur a la date : la plus recente dont le debut est <= date.
// Pourcentage arrondi au centime (demi superieur) + frais fixes par commande.
export function platformFeeCents(
  rules: PlatformFeeRule[],
  channel: SalesChannel,
  date: string,
  amountCents: number,
  orders = 1,
): number {
  let rule: PlatformFeeRule | undefined;
  for (const r of rules) {
    if (r.channel !== channel || r.startDate > date) continue;
    if (!rule || r.startDate > rule.startDate) rule = r;
  }
  if (!rule) return 0;
  return Math.round((amountCents * rule.percentBp) / 10000) + rule.fixedCents * orders;
}
