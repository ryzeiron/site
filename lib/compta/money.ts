// Montants en centimes entiers

export type ParsedAmount = { ok: true; cents: number } | { ok: false; error: string };

const MAX_CENTS = 100_000_000; // 1 000 000 euros

export function parseAmountInput(value: string): ParsedAmount {
  const s = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) {
    return { ok: false, error: "Montant invalide : saisis un nombre, par exemple 12,50." };
  }
  const cents = Math.round(Number(s) * 100);
  if (!Number.isFinite(cents) || cents <= 0) {
    return { ok: false, error: "Le montant doit être supérieur à 0." };
  }
  if (cents > MAX_CENTS) {
    return { ok: false, error: "Le montant ne peut pas dépasser 1 000 000 €." };
  }
  return { ok: true, cents };
}

export function eurosToCents(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

function plain(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const int = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, "\u202f");
  return `${sign}${int},${String(abs % 100).padStart(2, "0")} €`;
}

export function csvAmount(cents: number): string {
  return plain(cents);
}
