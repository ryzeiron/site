// Message affiche tant que la migration n'a pas ete lancee
export default function SetupNotice({ message }: { message?: string }) {
  return (
    <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-5 text-amber-100">
      <p className="text-lg font-bold">Configuration requise</p>
      <p className="mt-2 text-sm">
        {message ?? (
          <>
            Lance la migration <code className="rounded bg-black/30 px-1.5 py-0.5">drizzle/0023_compta.sql</code> dans Neon
          </>
        )}
      </p>
    </div>
  );
}
