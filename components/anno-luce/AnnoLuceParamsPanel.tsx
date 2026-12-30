import {
  calculationSentence,
  currentTariffRows,
  fasciaMonthCells,
  fasciaSentence,
  formatEstimateKwh,
  monthGridLabel,
  preferenceRows,
} from "@/lib/anno-luce/params-panel";
import type { AnnoLuceForecast } from "@/lib/anno-luce/types";

export function AnnoLuceParamsPanel({
  forecast,
  showNotes,
}: {
  forecast: AnnoLuceForecast;
  showNotes: boolean;
}) {
  const months = forecast.window.months;
  const kwh = forecast.profile.kwhByMonth;
  const methodNote = showNotes ? forecast.input?.method_note : undefined;
  const estimateNotes = showNotes ? forecast.input?.estimate_notes : undefined;
  const preferenceNotes = showNotes ? forecast.input?.preference_notes : undefined;
  const tariff = currentTariffRows(forecast);
  const preferences = preferenceRows(forecast);
  const fasciaMonths = fasciaMonthCells(forecast);

  return (
    <section className="rounded-xl border border-neutral-200 p-3.5 dark:border-neutral-800">
      <h2 className="text-sm font-semibold">Parametri della stima</h2>

      <h3 className="mt-3 border-t border-neutral-200 pt-3 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500 dark:border-neutral-800">Consumi stimati</h3>
      <dl className="mt-2 space-y-1.5 text-sm">
        <Row label="Durata" value={`${months.length} mesi`} />
        <Row label="Totale" value={`${formatEstimateKwh(forecast.profile.annualKwh)} kWh`} />
      </dl>
      {kwh.length > 0 ? (
        <div className="mt-2 grid grid-cols-6 gap-1.5">
          {months.map((month, index) => (
            <div key={month.start} className="rounded-md bg-neutral-50 px-1 py-1.5 text-center dark:bg-neutral-900">
              <p className="text-[11px] text-neutral-500">{monthGridLabel(month.start, months)}</p>
              <p className="text-sm font-medium tabular-nums">{formatEstimateKwh(kwh[index] ?? 0)}</p>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-3">
        <p className="text-sm text-neutral-500">Modalità di calcolo</p>
        <p className="mt-0.5 text-sm leading-snug">
          {calculationSentence(forecast)}
          {methodNote ? ` ${methodNote}` : ""}
        </p>
        <p className="mt-1 text-sm leading-snug">{fasciaSentence(forecast)}</p>
        {fasciaMonths.length > 0 ? (
          <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {fasciaMonths.map((month) => (
              <div key={month.start} className="rounded-md bg-neutral-50 px-1 py-1.5 text-center dark:bg-neutral-900">
                <p className="text-[11px] text-neutral-500">{month.label}</p>
                <p className="text-[11px] font-medium tabular-nums tracking-tight">{month.value}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {estimateNotes ? (
        <div className="mt-2">
          <p className="text-sm text-neutral-500">Note</p>
          <p className="mt-0.5 text-sm leading-snug">{estimateNotes}</p>
        </div>
      ) : null}

      <h3 className="mt-4 border-t border-neutral-200 pt-3 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500 dark:border-neutral-800">Filtri e preferenze</h3>
      <dl className="mt-2 space-y-1.5 text-sm">
        {preferences.map((row) => (
          <Row key={row.label} label={row.label} value={row.value} />
        ))}
      </dl>
      {preferenceNotes ? (
        <div className="mt-2">
          <p className="text-sm text-neutral-500">Note</p>
          <p className="mt-0.5 text-sm leading-snug">{preferenceNotes}</p>
        </div>
      ) : null}

      {tariff.length > 0 ? (
        <>
          <h3 className="mt-4 border-t border-neutral-200 pt-3 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500 dark:border-neutral-800">Tariffa attuale</h3>
          <dl className="mt-2 space-y-1.5 text-sm">
            {tariff.map((row) => (
              <Row key={row.label} label={row.label} value={row.value} />
            ))}
          </dl>
        </>
      ) : null}

      <p className="mt-4 border-t border-neutral-200 pt-3 text-xs leading-relaxed text-neutral-500 dark:border-neutral-800">
        Puoi modificare questi parametri con il tuo agente AI.
      </p>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{value}</dd>
    </div>
  );
}
