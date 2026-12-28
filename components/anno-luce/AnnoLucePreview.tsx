import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { MonthArt } from "@/components/anno-luce/MonthArt";
import { OfferBadge } from "@/components/anno-luce/offer-style";
import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

const EXAMPLE_BEST: AnnoLuceOfferForecast = {
  role: "best_fixed",
  source: "ml",
  offerCode: null,
  name: "DOLOMITI FISSO LUCE 120",
  seller: null,
  priceType: "fixed",
  plan: null,
  url: null,
  annualEur: 1239,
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
  annualEur: 1340,
};

const EXAMPLE_MONTHS = [
  { start: "2027-01-01", month: 1, label: "Gennaio 2027", card: "Gen '27", eur: 103, kwh: 513, delta: 9 },
  { start: "2027-02-01", month: 2, label: "Febbraio 2027", card: "Feb '27", eur: 103, kwh: 480, delta: 8 },
] as const;

export function AnnoLucePreview() {
  return (
    <figure className="mt-4">
      <figcaption className="text-sm text-neutral-500">
        Esempio di pagina risultato. I numeri sono inventati e non sono una stima.
      </figcaption>
      <div className="mt-3 overflow-hidden rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
        <p className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          <span className="whitespace-nowrap">
            Stima <AnnoLuceBrand className="text-[0.86em] leading-none" />
          </span>{" "}
          <span className="whitespace-nowrap tabular-nums">€1.239</span>
          {" · "}
          <span className="whitespace-nowrap tabular-nums">3.950 kWh</span>
        </p>
        <p className="mt-2 text-sm text-neutral-500">Gennaio 2027 – Dicembre 2027</p>
        <table className="mt-4 w-full max-w-md divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          <tbody>
            <tr>
              <td className="py-1.5 pr-4 align-middle">
                <OfferBadge offer={EXAMPLE_BEST} />
              </td>
              <td className="py-1.5 text-right align-middle font-semibold tabular-nums">€1.239</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-4 align-middle">
                <OfferBadge offer={EXAMPLE_CURRENT} />
              </td>
              <td className="py-1.5 text-right align-middle tabular-nums">€1.340</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-5 flex items-start gap-3 overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]">
          {EXAMPLE_MONTHS.map((month, index) => (
            <article
              key={month.start}
              className="w-[232px] shrink-0 self-start overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800"
            >
              <MonthArt
                month={month.month}
                label={month.card}
                alt={month.label}
                cardIndex={index}
              />
              <div className="px-3 py-2.5">
                <div className="mb-1 min-w-0">
                  <OfferBadge offer={EXAMPLE_BEST} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-2xl font-semibold tabular-nums">€{month.eur}</p>
                  <p className="text-sm tabular-nums text-neutral-500">{month.kwh} kWh</p>
                </div>
                <div className="mt-1 flex min-w-0 items-center justify-between gap-1.5">
                  <OfferBadge offer={EXAMPLE_CURRENT} />
                  <span className="shrink-0 text-xs tabular-nums text-neutral-500">+€{month.delta}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </figure>
  );
}
