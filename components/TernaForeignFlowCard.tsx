"use client";

import { useState, type ReactNode } from "react";
import { CountryFlag } from "@/components/CountryFlag";
import type { ForeignFlowAnnual, ForeignFlowDay } from "@/lib/terna/data";

type ViewMode = "day" | "year";

const nf = (digits: number) =>
  new Intl.NumberFormat("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function formatEnergy(gwhValue: number) {
  const abs = Math.abs(gwhValue);
  if (abs >= 1000) {
    return `${nf(1).format(abs / 1000)} TWh`;
  }
  return `${nf(abs >= 100 ? 0 : 1).format(abs)} GWh`;
}

function formatShortDate(ymd: string) {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString("it-IT", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function Strong({ children }: { children: ReactNode }) {
  return <span className="font-semibold tabular-nums">{children}</span>;
}

export function TernaForeignFlowCard({
  daily,
  dailyDateLabel,
  annual,
}: {
  daily: ForeignFlowDay | null;
  dailyDateLabel: string | null;
  annual: ForeignFlowAnnual | null;
}) {
  const [mode, setMode] = useState<ViewMode>(daily ? "day" : "year");
  const activeMode: ViewMode = mode === "year" && annual ? "year" : daily ? "day" : "year";
  const showToggle = Boolean(daily && annual);

  const active = activeMode === "year" ? annual : daily;
  if (!active) return null;

  const net = active.net_import_gwh;
  const rows = active.countries
    .filter((c) => Math.abs(c.net_import_gwh) > 0)
    .sort((x, y) => Math.abs(y.net_import_gwh) - Math.abs(x.net_import_gwh));
  const totalAbs = rows.reduce((s, r) => s + Math.abs(r.net_import_gwh), 0);

  return (
    <>
      {showToggle ? (
        <div
          role="tablist"
          aria-label="Periodo scambi con l'estero"
          className="mb-3 inline-flex gap-1 rounded-md border border-neutral-200 p-0.5 dark:border-neutral-800"
        >
          {(
            [
              { id: "day", label: "Ultimo giorno" },
              { id: "year", label: "Ultimi 12 mesi" },
            ] as const
          ).map((tab) => {
            const isActive = activeMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setMode(tab.id)}
                className={
                  isActive
                    ? "rounded px-2.5 py-1 text-xs font-semibold bg-[#F5D547] text-[#111111]"
                    : "rounded px-2.5 py-1 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-900"
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      <p>
        {activeMode === "year" && annual ? (
          net >= 0 ? (
            <>
              Negli ultimi 12 mesi abbiamo importato <Strong>{formatEnergy(net)}</Strong> netti dall&apos;estero.
            </>
          ) : (
            <>
              Negli ultimi 12 mesi abbiamo esportato <Strong>{formatEnergy(-net)}</Strong> netti verso l&apos;estero.
            </>
          )
        ) : net >= 0 ? (
          <>
            {dailyDateLabel} abbiamo importato <Strong>{formatEnergy(net)}</Strong> netti dall&apos;estero.
          </>
        ) : (
          <>
            {dailyDateLabel} abbiamo esportato <Strong>{formatEnergy(-net)}</Strong> netti verso l&apos;estero.
          </>
        )}
      </p>

      {activeMode === "year" && annual ? (
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {formatShortDate(annual.from_date)} – {formatShortDate(annual.to_date)} ({annual.days} giorni)
        </p>
      ) : null}

      {rows.length > 0 && totalAbs > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <th className="py-1.5 pr-3 font-medium">Paese</th>
                <th className="py-1.5 pr-3 font-medium">Flusso</th>
                <th className="py-1.5 pr-3 text-right font-medium">Energia</th>
                <th className="py-1.5 text-right font-medium">Quota</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.country} className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
                  <td className="py-1.5 pr-3">
                    <span className="inline-flex items-center gap-1.5">
                      <CountryFlag country={c.country} fallback={c.country_it} />
                      {c.country_it}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3">{c.net_import_gwh >= 0 ? "Importato" : "Esportato"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatEnergy(c.net_import_gwh)}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {nf(1).format((Math.abs(c.net_import_gwh) / totalAbs) * 100)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
