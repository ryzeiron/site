import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { listPlatformFeeRules } from "@/lib/compta/db-margins";
import { ComptaSetupError } from "@/lib/compta/errors";
import { FEE_CHANNELS, formatPercentBp } from "@/lib/compta/fee-rule-input";
import { formatCents } from "@/lib/compta/money";
import type { PlatformFeeRule } from "@/lib/compta/types";
import PlatformFeeForm from "../components/PlatformFeeForm";
import SetupNotice from "../components/SetupNotice";

export const dynamic = "force-dynamic";

function ruleText(r: PlatformFeeRule): string {
  const [y, m, d] = r.startDate.split("-");
  const fixed = r.fixedCents > 0 ? ` + ${formatCents(r.fixedCents)} par commande` : "";
  return `à partir du ${d}/${m}/${y} : ${formatPercentBp(r.percentBp)}${fixed}`;
}

export default async function ReglagesPage() {
  if (!(await isAdmin())) redirect("/admin/login?next=/compta/reglages");

  let rules: PlatformFeeRule[];
  try {
    rules = await listPlatformFeeRules(); // deja triees par date de debut
  } catch (error) {
    if (error instanceof ComptaSetupError) return <SetupNotice message={error.message} />;
    throw error;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-black">Réglages</h1>
        <p className="text-sm text-white/60">
          La commission s&apos;applique au total payé par l&apos;acheteur (frais d&apos;envoi
          compris). Les fichiers Voggt qui contiennent déjà la commission l&apos;utilisent tel quel.
          Les ventes déjà enregistrées gardent leurs frais.
        </p>
      </header>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="mb-3 text-sm font-bold text-fuchsia-200">Nouvelle commission</h2>
        <PlatformFeeForm />
      </section>

      {FEE_CHANNELS.map((channel) => {
        const items = rules.filter((r) => r.channel === channel.key);
        return (
          <section key={channel.key} className="space-y-2">
            <h2 className="text-sm font-bold text-fuchsia-200">{channel.label}</h2>
            {items.length === 0 && <p className="text-sm text-white/60">Aucune commission.</p>}
            <ul className="space-y-2">
              {items.map((r) => (
                <li key={r.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <details>
                    <summary className="flex cursor-pointer items-center justify-between gap-3">
                      <span className="text-sm font-semibold tabular-nums">{ruleText(r)}</span>
                      <span className="text-xs text-violet-200/70">Modifier</span>
                    </summary>
                    <div className="mt-3 border-t border-white/10 pt-3">
                      <PlatformFeeForm rule={r} last={items.length === 1} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
