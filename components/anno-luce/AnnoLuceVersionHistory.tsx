import Link from "next/link";
import type { AnnoLuceVersionRow } from "@/lib/anno-luce/account";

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

function versionHref(forecastId: string, versionId: string, latestId: string | undefined) {
  if (versionId === latestId) return `/anno-luce/f/${forecastId}`;
  return `/anno-luce/f/${forecastId}/v/${versionId}`;
}

export function AnnoLuceVersionHistory({
  forecastId,
  versions,
  openVersionId,
}: {
  forecastId: string;
  versions: AnnoLuceVersionRow[];
  openVersionId?: string | null;
}) {
  if (versions.length === 0) return null;
  const latestId = versions[versions.length - 1]?.id;
  const openId = openVersionId ?? latestId;

  return (
    <section className="mt-6">
      <h2 className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Evoluzione della stima</h2>
      <p className="mt-1 text-[11px] leading-snug text-neutral-400 dark:text-neutral-500">
        Ogni data è una versione della tua stima. Toccala per rivederla.
      </p>
      <ol className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
        {versions.map((row) => {
          const latest = row.id === latestId;
          const open = row.id === openId;
          return (
            <li key={row.id} className="shrink-0">
              <Link
                href={versionHref(forecastId, row.id, latestId)}
                aria-current={open ? "page" : undefined}
                aria-label={`Stima del ${longDate(row.created_at)}${latest ? ", ultima modifica" : ""}${
                  open && !latest ? ", aperta" : ""
                }`}
                className={[
                  "flex min-w-14 items-center justify-center rounded-md border px-2 py-1.5 text-[11px] leading-none tabular-nums",
                  latest
                    ? "border-amber-400 bg-amber-100 font-semibold text-neutral-900 dark:border-amber-300 dark:bg-amber-300/25 dark:text-amber-50"
                    : "border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300",
                  open && !latest ? "ring-1 ring-neutral-400 dark:ring-neutral-500" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {shortDate(row.created_at)}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
