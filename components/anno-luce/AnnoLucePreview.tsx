import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { MonthArt } from "@/components/anno-luce/MonthArt";
import { OfferBadge } from "@/components/anno-luce/offer-style";
import {
  LANDING_PREVIEW_ANNUAL_KWH,
  LANDING_PREVIEW_BEST_EUR,
  LANDING_PREVIEW_CURRENT_EUR,
  landingPreviewFigures,
} from "@/lib/anno-luce/preview";
import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import { monthCardIt, type LandingPreviewWindow } from "@/lib/anno-luce/window";

const EXAMPLE_BEST: AnnoLuceOfferForecast = {
  role: "best_fixed",
  source: "ml",
  offerCode: null,
  name: "Nuova offerta fissa",
  seller: null,
  priceType: "fixed",
  plan: null,
  url: null,
  annualEur: LANDING_PREVIEW_BEST_EUR,
  annualEurLow: null,
  annualEurHigh: null,
  months: [],
  highlights: [],
  discountNotes: [],
  pcvEurYear: null,
  energyEurKwh: null,
  spreadEurKwh: null,
};

const EXAMPLE_CURRENT: AnnoLuceOfferForecast = {
  ...EXAMPLE_BEST,
  role: "current",
  source: "current",
  name: "Contratto attuale",
  priceType: "fixed",
  annualEur: LANDING_PREVIEW_CURRENT_EUR,
};

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

export function AnnoLucePreview({
  preview,
}: {
  preview: LandingPreviewWindow;
}) {
  return (
    <figure className="mt-4">
      <div className="overflow-hidden rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
        <p className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          <span className="whitespace-nowrap">
            Stima <AnnoLuceBrand className="text-[0.86em] leading-none" />
          </span>{" "}
          <span className="whitespace-nowrap tabular-nums">€{euro0.format(LANDING_PREVIEW_BEST_EUR)}</span>
          {" · "}
          <span className="whitespace-nowrap tabular-nums">{kwh0.format(LANDING_PREVIEW_ANNUAL_KWH)} kWh</span>
        </p>
        <p className="mt-2 text-sm text-neutral-500">{preview.label}</p>
        <table className="mt-4 w-full max-w-md divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          <tbody>
            <tr>
              <td className="py-1.5 pr-4 align-middle">
                <OfferBadge offer={EXAMPLE_BEST} />
              </td>
              <td className="py-1.5 text-right align-middle font-semibold tabular-nums">
                €{euro0.format(LANDING_PREVIEW_BEST_EUR)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-4 align-middle">
                <OfferBadge offer={EXAMPLE_CURRENT} />
              </td>
              <td className="py-1.5 text-right align-middle tabular-nums">
                €{euro0.format(LANDING_PREVIEW_CURRENT_EUR)}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="mt-5 flex items-start gap-3 overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]">
          {preview.months.map((month, index) => {
            const calendarMonth = Number(month.start.slice(5, 7));
            const figures = landingPreviewFigures(calendarMonth);
            return (
              <article
                key={month.start}
                className="w-[232px] shrink-0 self-start overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800"
              >
                <MonthArt
                  month={calendarMonth}
                  label={monthCardIt(month.start)}
                  alt={month.labelLong}
                  cardIndex={index}
                />
                <div className="px-3 py-2.5">
                  <div className="mb-1 min-w-0">
                    <OfferBadge offer={EXAMPLE_BEST} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-2xl font-semibold tabular-nums">€{figures.eur}</p>
                    <p className="text-sm tabular-nums text-neutral-500">{figures.kwh} kWh</p>
                  </div>
                  <div className="mt-1 flex min-w-0 items-center justify-between gap-1.5">
                    <OfferBadge offer={EXAMPLE_CURRENT} />
                    <span className="shrink-0 text-xs tabular-nums text-neutral-500">+€{figures.delta}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
