import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import AdminCatalogTabs from "@/components/AdminCatalogTabs";
import LogoutButton from "@/components/LogoutButton";
import { isAdmin } from "@/lib/admin/auth";
import { BLOCS, SERIES } from "@/lib/catalog";

export const dynamic = "force-dynamic";

const inputClass =
  "w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white";

export default async function AdminVoggtPage() {
  if (!(await isAdmin())) redirect("/admin/login");

  const blocsWithSeries = BLOCS.map((bloc) => ({
    bloc,
    series: SERIES.filter((serie) => serie.blocId === bloc.id),
  })).filter((group) => group.series.length > 0);

  return (
    <div className="py-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white">Admin - Export Voggt</h1>
          <p className="mt-1 text-sm text-gray-400">
            Télécharge les cartes en stock au format CSV de Voggt, en achat immédiat.
          </p>
        </div>
        <LogoutButton />
      </div>

      <AdminCatalogTabs active="voggt" />

      <form
        action="/api/admin/export/voggt"
        method="get"
        className="grid gap-6 rounded-2xl border border-white/10 bg-zinc-950/70 p-5 lg:grid-cols-2"
      >
        <input type="hidden" name="submitted" value="1" />

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white">Cartes à exporter</h2>

          <Field label="Série ou bloc" hint="Commence par une seule série pour tester l'import.">
            <select name="scope" defaultValue="" className={inputClass}>
              <option value="">Tout l'inventaire en stock</option>
              {blocsWithSeries.map(({ bloc, series }) => (
                <optgroup key={bloc.id} label={bloc.name}>
                  <option value={`bloc:${bloc.id}`}>Tout le bloc {bloc.name}</option>
                  {series.map((serie) => (
                    <option key={serie.id} value={`serie:${serie.id}`}>
                      {serie.code} - {serie.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>

          <Field label="Prix minimum (€)" hint="0 = toutes les cartes en stock.">
            <input name="minPrice" inputMode="decimal" defaultValue="0" className={inputClass} />
          </Field>

          <Field
            label="Quantité max par carte"
            hint="0 = tout le stock. Ex. 1 pour garder le reste en vente sur le site."
          >
            <input name="maxQuantity" inputMode="numeric" defaultValue="0" className={inputClass} />
          </Field>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white">Prix et options</h2>

          <div className="rounded-lg border border-white/10 bg-zinc-900 p-3 text-sm text-gray-300">
            <p className="font-semibold text-white">Achat immédiat, prix arrondis :</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-400">
              <li>moins de 1 € → 1 € (0,50 € devient 1 €)</li>
              <li>sinon à l'euro au-dessus (1,50 € → 2 €, 3,20 € → 4 €)</li>
              <li>un prix rond ne bouge pas (2,00 € → 2 €)</li>
            </ul>
          </div>

          <Field
            label="Ajustement du prix (%)"
            hint="0 = prix du site. Ex. 10 pour +10 % (frais Voggt). L'arrondi se fait après."
          >
            <input name="priceAdjustPercent" inputMode="decimal" defaultValue="0" className={inputClass} />
          </Field>

          <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-gray-200">
            <input
              type="checkbox"
              name="withCondition"
              value="1"
              defaultChecked
              className="mt-1 accent-emerald-500"
            />
            <span>
              Remplir la colonne « état » (Mint → mint, Near Mint → near-mint, Excellent →
              excellent, Good → good, Played → played).
              <span className="block text-xs text-gray-400">
                Si Voggt refuse l'import à cause de l'état, décoche : l'état reste écrit dans la
                description.
              </span>
            </span>
          </label>
        </section>

        <div className="flex flex-wrap items-center gap-4 lg:col-span-2">
          <button
            type="submit"
            className="rounded-lg bg-emerald-500 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400"
          >
            Télécharger le CSV Voggt
          </button>
          <p className="text-xs text-gray-400">
            Une ligne par carte et par variante en stock, avec photos. La référence du site
            (ex. me06-001:base) est à la fin de la description.
          </p>
        </div>
      </form>

      <div className="mt-6 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm text-amber-100">
        Le stock n'est pas synchronisé : une carte vendue sur Voggt reste en vente sur le site.
        Pense à baisser le stock après le live, ou utilise « Quantité max par carte ».
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-gray-200">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-gray-400">{hint}</span> : null}
    </label>
  );
}
