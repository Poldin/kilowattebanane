import Link from "next/link";
import { formatItalianDateRome } from "@/lib/anno-luce/schedule";
import type { AnnoLuceVersionReason, AnnoLuceVersionRow } from "@/lib/anno-luce/account";

const REASON_LABEL: Record<AnnoLuceVersionReason, string> = {
  created: "Creazione",
  recalculated: "Ricalcolo",
  mcp_update: "Aggiornamento",
  scheduled: "Aggiornamento programmato",
};

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

export function AnnoLuceVersionHistory({
  forecastId,
  versions,
}: {
  forecastId: string;
  versions: AnnoLuceVersionRow[];
}) {
  if (versions.length === 0) return null;
  const euros = versions.map((row) => row.annual_eur ?? 0);
  const max = Math.max(...euros, 1);
  const currentId = versions[versions.length - 1]?.id;

  return (
    <section className="mt-8 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-base font-medium">Evoluzione della stima</h2>
      <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        La pagina si apre sulla stima migliore attuale. Le versioni precedenti restano consultabili.
      </p>
      <div className="mt-4 flex h-28 items-end gap-2" aria-hidden>
        {versions.map((row) => (
          <div key={row.id} className="flex min-w-8 flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[11px] tabular-nums text-neutral-600 dark:text-neutral-400">
              {euro0.format(Math.round(row.annual_eur ?? 0))}
            </span>
            <div
              className="w-full rounded-t bg-neutral-900 dark:bg-neutral-100"
              style={{ height: `${Math.max(12, ((row.annual_eur ?? 0) / max) * 72)}px` }}
            />
          </div>
        ))}
      </div>
      <ol className="mt-4 divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
        {versions
          .slice()
          .reverse()
          .map((row) => (
            <li key={row.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-baseline sm:justify-between">
              <span>
                {row.id === currentId ? (
                  <span>
                    {formatItalianDateRome(row.created_at)} · {REASON_LABEL[row.reason]} · attuale
                  </span>
                ) : (
                  <Link href={`/anno-luce/f/${forecastId}/v/${row.id}`} className="underline">
                    {formatItalianDateRome(row.created_at)} · {REASON_LABEL[row.reason]}
                  </Link>
                )}
                {row.best_offer_name ? (
                  <span className="text-neutral-500"> · {row.best_offer_name}</span>
                ) : null}
              </span>
              <span className="tabular-nums text-neutral-600 dark:text-neutral-400">
                {row.annual_eur == null ? "—" : `${euro0.format(Math.round(row.annual_eur))} €`}
                {" · "}
                {row.annual_kwh == null ? "—" : `${kwh0.format(Math.round(row.annual_kwh))} kWh`}
              </span>
            </li>
          ))}
      </ol>
    </section>
  );
}
