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

function formatGrossShare(part: number, total: number) {
  if (!(total > 0)) return null;
  return `${nf(1).format((part / total) * 100)}%`;
}

/** Quota del saldo netto sui consumi italiani. Null se manca un denominatore valido. */
function formatDemandShare(netImportGwh: number, consumptionGwh: number | null | undefined) {
  if (consumptionGwh == null || !(consumptionGwh > 0) || !Number.isFinite(netImportGwh)) return null;
  const pct = (Math.abs(netImportGwh) / consumptionGwh) * 100;
  if (!Number.isFinite(pct)) return null;
  return `${nf(1).format(pct)}%`;
}

function DemandShare({ share }: { share: string | null }) {
  if (!share) return null;
  return (
    <>
      , pari al <Strong>{share}</Strong> dei consumi italiani
    </>
  );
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

function FlowArrow({ imported }: { imported: boolean }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={`h-3.5 w-3.5 shrink-0 ${imported ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}
      aria-hidden="true"
      focusable="false"
    >
      {imported ? (
        <path d="M7 12.15 2.4 6.9h2.85V1.85h3.5V6.9h2.85L7 12.15Z" fill="currentColor" />
      ) : (
        <path d="M7 1.85 11.6 7.1H8.75v5.05h-3.5V7.1H2.4L7 1.85Z" fill="currentColor" />
      )}
    </svg>
  );
}

function FlowDirection({ imported }: { imported: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <FlowArrow imported={imported} />
      {imported ? "Importato" : "Esportato"}
    </span>
  );
}

function GrossTotals({ imported, exported }: { imported: number; exported: number }) {
  const total = imported + exported;
  const importShare = formatGrossShare(imported, total);
  const exportShare = formatGrossShare(exported, total);
  return (
    <>
      {" "}
      (
      <span className="inline-flex items-center gap-0.5 align-baseline">
        <FlowArrow imported />
        {formatEnergy(imported)} importati
        {importShare ? ` · ${importShare}` : ""}
      </span>
      {", "}
      <span className="inline-flex items-center gap-0.5 align-baseline">
        <FlowArrow imported={false} />
        {formatEnergy(exported)} esportati
        {exportShare ? ` · ${exportShare}` : ""}
      </span>
      )
    </>
  );
}

export function TernaForeignFlowCard({
  daily,
  dailyDateLabel,
  annual,
  dailyConsumptionGwh,
  annualConsumptionGwh,
  annualShareNetGwh,
}: {
  daily: ForeignFlowDay | null;
  dailyDateLabel: string | null;
  annual: ForeignFlowAnnual | null;
  dailyConsumptionGwh?: number | null;
  annualConsumptionGwh?: number | null;
  annualShareNetGwh?: number | null;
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
  const demandShare = formatDemandShare(
    activeMode === "year" ? (annualShareNetGwh ?? Number.NaN) : net,
    activeMode === "year" ? annualConsumptionGwh : dailyConsumptionGwh,
  );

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
              Negli ultimi 12 mesi abbiamo importato <Strong>{formatEnergy(net)}</Strong> netti dall&apos;estero
              <GrossTotals imported={annual.import_gwh} exported={annual.export_gwh} />
              <DemandShare share={demandShare} />.
            </>
          ) : (
            <>
              Negli ultimi 12 mesi abbiamo esportato <Strong>{formatEnergy(-net)}</Strong> netti verso l&apos;estero
              <GrossTotals imported={annual.import_gwh} exported={annual.export_gwh} />
              <DemandShare share={demandShare} />.
            </>
          )
        ) : net >= 0 ? (
          <>
            {dailyDateLabel} abbiamo importato <Strong>{formatEnergy(net)}</Strong> netti dall&apos;estero
            <GrossTotals imported={active.import_gwh} exported={active.export_gwh} />
            <DemandShare share={demandShare} />.
          </>
        ) : (
          <>
            {dailyDateLabel} abbiamo esportato <Strong>{formatEnergy(-net)}</Strong> netti verso l&apos;estero
            <GrossTotals imported={active.import_gwh} exported={active.export_gwh} />
            <DemandShare share={demandShare} />.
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
                  <td className="py-1.5 pr-3">
                    <FlowDirection imported={c.net_import_gwh >= 0} />
                  </td>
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
