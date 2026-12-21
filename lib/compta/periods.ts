// Periodes : mois civils Europe/Paris (YYYY-MM) et trimestres (YYYY-Tn)

const TZ = "Europe/Paris";

const monthFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
});

const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function isValidMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = monthFmt.formatToParts(d);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  return `${y}-${m}`;
}

export function quarterKey(month: string): string {
  const m = Number(month.slice(5, 7));
  return `${month.slice(0, 4)}-T${Math.ceil(m / 3)}`;
}

export function shiftMonth(month: string, delta: number): string {
  const idx = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + delta;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

// Instant UTC du 1er du mois a minuit, heure de Paris
function parisMonthStart(month: string): Date {
  const y = Number(month.slice(0, 4));
  const mo = Number(month.slice(5, 7));
  const guess = Date.UTC(y, mo - 1, 1, 0, 0, 0);
  const p = Object.fromEntries(
    partsFmt.formatToParts(new Date(guess)).map((x) => [x.type, x.value]),
  );
  const asParis = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  // decalage de Paris au 1er (pas de changement d'heure le 1er du mois)
  return new Date(guess - (asParis - guess));
}

export function monthRange(month: string): { start: Date; end: Date } {
  return { start: parisMonthStart(month), end: parisMonthStart(shiftMonth(month, 1)) };
}
