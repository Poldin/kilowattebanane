import Link from "next/link";
import type { AnnoLuceVersionReason, AnnoLuceVersionRow } from "@/lib/anno-luce/account";

const REASON_LABEL: Record<AnnoLuceVersionReason, string> = {
  created: "Creazione",
  recalculated: "Ricalcolo",
  mcp_update: "Aggiornamento",
  scheduled: "Aggiornamento programmato",
};

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

function shortDate(iso: string) {
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Rome",
  }).format(new Date(iso));
}

function longDate(iso: string) {
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(iso));
}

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
  const min = Math.min(...euros);
  const floor = Math.max(0, min - Math.max(40, (max - min) * 0.4));
  const span = Math.max(max - floor, 1);
  const currentId = versions[versions.length - 1]?.id;

  return (
    <section className="mt-8 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-base font-medium">Evoluzione della stima</h2>
      <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        La pagina si apre sulla stima migliore attuale. Le versioni precedenti restano consultabili.
      </p>
      <div className="mt-4 overflow-x-auto">
        <div
          className="flex h-36 items-end gap-1"
          style={{ minWidth: versions.length > 6 ? `${versions.length * 44}px` : undefined }}
        >
          {versions.map((row) => {
            const value = row.annual_eur ?? 0;
            const height = Math.max(16, ((value - floor) / span) * 72);
            return (
              <div key={row.id} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[11px] tabular-nums text-neutral-600 dark:text-neutral-400">
                  €{euro0.format(Math.round(value))}
                </span>
                <div
                  className="w-full max-w-10 rounded-t bg-amber-200 dark:bg-amber-300/70"
                  style={{ height: `${height}px` }}
                  title={`${longDate(row.created_at)} · €${euro0.format(Math.round(value))}`}
                />
                <span className="text-[10px] leading-tight text-neutral-500">{shortDate(row.created_at)}</span>
              </div>
            );
          })}
        </div>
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
                    {longDate(row.created_at)} · {REASON_LABEL[row.reason]} · attuale
                  </span>
                ) : (
                  <Link href={`/anno-luce/f/${forecastId}/v/${row.id}`} className="underline">
                    {longDate(row.created_at)} · {REASON_LABEL[row.reason]}
                  </Link>
                )}
                {row.best_offer_name ? (
                  <span className="text-neutral-500"> · {row.best_offer_name}</span>
                ) : null}
              </span>
              <span className="tabular-nums text-neutral-600 dark:text-neutral-400">
                {row.annual_eur == null ? "—" : `€${euro0.format(Math.round(row.annual_eur))}`}
                {" · "}
                {row.annual_kwh == null ? "—" : `${kwh0.format(Math.round(row.annual_kwh))} kWh`}
              </span>
            </li>
          ))}
      </ol>
    </section>
  );
}
