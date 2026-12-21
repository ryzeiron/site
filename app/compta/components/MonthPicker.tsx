import Link from "next/link";
import { isValidMonth, monthKey, shiftMonth } from "@/lib/compta/periods";

// Mois demande (?mois=YYYY-MM), mois courant (Paris) si absent ou invalide
export function resolveMonth(param: string | string[] | undefined): string {
  const value = Array.isArray(param) ? param[0] : param;
  return value && isValidMonth(value) ? value : monthKey(new Date());
}

const MONTH_NAMES = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

export function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

// Selecteur de mois : precedent / suivant / saisie directe, via ?mois=
export default function MonthPicker({
  month,
  basePath = "/compta",
}: {
  month: string;
  basePath?: string;
}) {
  const href = (m: string) => `${basePath}?mois=${m}`;
  const btn =
    "flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-lg text-white hover:bg-white/20";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={href(shiftMonth(month, -1))} className={btn} aria-label="Mois précédent">
        ‹
      </Link>
      <form method="get" action={basePath} className="flex items-center gap-2">
        <input
          type="month"
          name="mois"
          defaultValue={month}
          aria-label="Choisir le mois"
          className="rounded-lg border border-white/10 bg-violet-950/60 px-3 py-2 text-sm text-white"
        />
        <button
          type="submit"
          className="rounded-full bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-600"
        >
          Voir
        </button>
      </form>
      <Link href={href(shiftMonth(month, 1))} className={btn} aria-label="Mois suivant">
        ›
      </Link>
    </div>
  );
}
