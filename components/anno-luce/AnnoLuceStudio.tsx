"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AnnoLuceOfferSheet } from "@/components/anno-luce/AnnoLuceOfferSheet";
import {
  canOpenOfferSheet,
  customOfferHighlights,
  customOfferInputFor,
  isCustomOffer,
  portaleOfferHighlights,
} from "@/lib/anno-luce/offer-sheet";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceParamsPanel } from "@/components/anno-luce/AnnoLuceParamsPanel";
import { AnnoLuceChart } from "@/components/anno-luce/AnnoLuceChart";
import { AnnoLuceCopyAiButton } from "@/components/anno-luce/AnnoLuceCopyAiButton";
import { AnnoLuceShareButton } from "@/components/anno-luce/AnnoLuceShareButton";
import { annoLuceCopyMarkdown } from "@/lib/anno-luce/copy-text";
import { annoLuceOwnedCopyInstructions } from "@/lib/mcp/connect-prompt";
import { MonthArt } from "@/components/anno-luce/MonthArt";
import { OfferBadge, offerKey, offerLabel, offerTone } from "@/components/anno-luce/offer-style";
import { inputFromForecast } from "@/lib/anno-luce/input";
import { formatEstimateKwh } from "@/lib/anno-luce/params-panel";
import { headingPeriodLabel, monthCardIt } from "@/lib/anno-luce/window";
import {
  chartSeriesNote,
  chartSeriesOffers,
  chosenOffer,
  collectForecastOffers,
  comparedOfferTotal,
  hiddenComparedCount,
  moreOffersLabel,
  previewComparedOffers,
} from "@/lib/anno-luce/selection";
import { ANNO_LUCE_FEE_DISCLAIMER, priceTypeGapSentence, softPricePreferenceActive } from "@/lib/anno-luce/preferences";
import type {
  AnnoLuceCustomOfferInput,
  AnnoLuceForecast,
  AnnoLuceMonthBreakdown,
  AnnoLuceOfferForecast,
} from "@/lib/anno-luce/types";

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const euro2 = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1, useGrouping: true });

function euroHero(value: number) {
  return `€${euro0.format(Math.round(value))}`;
}

function euroExact(value: number) {
  return `€${euro2.format(value)}`;
}

function euroDiscount(value: number) {
  return `−€${euro2.format(Math.abs(value))}`;
}

function kwhHero(value: number) {
  return kwh0.format(Math.round(value));
}

function monthCheapest(offers: AnnoLuceOfferForecast[], index: number) {
  const priced = offers.filter((offer) => !offer.unavailable);
  if (priced.length === 0) return null;
  return priced.reduce((best, offer) =>
    (offer.months[index]?.eur ?? Infinity) < (best.months[index]?.eur ?? Infinity) ? offer : best,
  );
}

function currentSubtitle(offer: AnnoLuceOfferForecast) {
  const bits = [
    offer.priceType === "variable" ? "Variabile" : "Fisso",
    offer.priceType === "variable"
      ? offer.spreadEurKwh == null
        ? null
        : `${offer.spreadEurKwh.toLocaleString("it-IT", { maximumFractionDigits: 3 })} €/kWh`
      : offer.energyEurKwh == null
        ? null
        : `${offer.energyEurKwh.toLocaleString("it-IT", { maximumFractionDigits: 3 })} €/kWh`,
    offer.pcvEurYear == null ? null : `${euro0.format(Math.round(offer.pcvEurYear))} €/anno`,
  ].filter(Boolean);
  return bits.join(", ");
}

export function AnnoLuceStudio({
  snapshotId,
  initialForecast,
  nextUpdateAt = null,
  mode = "anonymous",
  forecastId = null,
  publicShareUrl = null,
}: {
  snapshotId: string;
  initialForecast: AnnoLuceForecast;
  nextUpdateAt?: string | null;
  mode?: "anonymous" | "owner" | "public" | "history";
  forecastId?: string | null;
  publicShareUrl?: string | null;
}) {
  const forecast = initialForecast;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [openOfferKey, setOpenOfferKey] = useState<string | null>(null);
  const [sheetOffer, setSheetOffer] = useState<AnnoLuceOfferForecast | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [moreOffersOpen, setMoreOffersOpen] = useState(false);
  const [moreTableOpen, setMoreTableOpen] = useState(false);
  const offers = useMemo(() => collectForecastOffers(forecast), [forecast]);
  const pricedOffers = offers.filter((offer) => offer.priced !== false && offer.months.length > 0);
  const showNotes = mode === "owner" || mode === "history";
  const chosen = chosenOffer(forecast);
  const others = offers
    .filter((offer) => !chosen || offerKey(offer) !== offerKey(chosen))
    .toSorted((a, b) => {
      if (a.role === "current") return 1;
      if (b.role === "current") return -1;
      return a.annualEur - b.annualEur;
    });
  const watched = chosen ? [chosen, ...others] : others;
  const marketColorIndex = (offer: AnnoLuceOfferForecast) =>
    Math.max(
      0,
      pricedOffers.filter((item) => item.role !== "current").findIndex((item) => offerKey(item) === offerKey(offer)),
    );
  const colorIndex = (offer: AnnoLuceOfferForecast) => (offer.role === "current" ? 0 : marketColorIndex(offer));
  const ranked = offers.toSorted((a, b) => {
    if (a.unavailable !== b.unavailable) return a.unavailable ? 1 : -1;
    return a.annualEur - b.annualEur;
  });
  const annualCost = (offer: AnnoLuceOfferForecast) => offer.annualEur;
  const previewWatched = previewComparedOffers(watched, moreOffersOpen, annualCost);
  const visibleWatched =
    chosen && !previewWatched.some((offer) => offerKey(offer) === offerKey(chosen))
      ? [chosen, ...previewWatched]
      : previewWatched;
  const hiddenWatched = hiddenComparedCount(watched, visibleWatched);
  const chartOffers = chartSeriesOffers(pricedOffers);
  const visibleRanked = previewComparedOffers(ranked, moreTableOpen, annualCost);
  const hiddenRanked = hiddenComparedCount(ranked, visibleRanked);
  const tableColumns = previewComparedOffers(
    pricedOffers.toSorted((a, b) => a.annualEur - b.annualEur),
    moreTableOpen,
    annualCost,
  );
  const collapseCompared = comparedOfferTotal(pricedOffers) > 10;
  const firstMonth = forecast.window.months[0];
  const lastMonth = forecast.window.months[forecast.window.months.length - 1];
  const periodTitle =
    firstMonth && lastMonth ? headingPeriodLabel(firstMonth.start, lastMonth.start) : forecast.window.label;

  const copyText = annoLuceCopyMarkdown({
    pageUrl:
      mode === "public" && publicShareUrl
        ? publicShareUrl
        : typeof window === "undefined"
          ? `/stima-luce/${snapshotId}`
          : window.location.href,
    forecast,
    selectedOffers: offers,
    editedInput: inputFromForecast(forecast),
    nextUpdateAt,
    mcpInstructions: mode === "owner" && forecastId ? annoLuceOwnedCopyInstructions(forecastId) : null,
    includeNotes: showNotes,
  });

  return (
    <article>
      <div className="flex flex-nowrap items-stretch gap-2 overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]">
        {mode === "history" ? null : (
          <AnnoLuceShareButton
            url={mode === "public" ? publicShareUrl ?? undefined : undefined}
            prepareUrl={
              mode === "owner" && forecastId
                ? async () => {
                    const response = await fetch("/api/stima-luce/account", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ action: "share", forecastId }),
                    });
                    const data = (await response.json()) as { ok?: boolean; url?: string };
                    if (!data.ok || !data.url) throw new Error("share");
                    window.dispatchEvent(new CustomEvent("anno-luce-share", { detail: data.url }));
                    return data.url;
                  }
                : undefined
            }
          />
        )}
        {mode === "public" || mode === "history" ? null : <AnnoLuceCopyAiButton text={copyText} />}
      </div>

      <header className="mt-8">
        <h1 className="text-balance text-3xl font-semibold tracking-tight">
          <span>
            <AnnoLuceBrand className="text-[0.86em] leading-none" />
          </span>
          <span className="mt-1 block text-2xl font-normal tracking-tight">{periodTitle}</span>
        </h1>
      </header>

      <div className="mt-5 flex flex-col items-start gap-2">
        <p className="text-xl font-normal tracking-tight">
          Consumerai circa{" "}
          <span className="font-bold tabular-nums">{kwhHero(forecast.profile.annualKwh)} kWh</span>
        </p>
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-neutral-50 px-2.5 py-1 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
        >
          Dimmi di più
          <ChevronDown className={`h-3 w-3 transition-transform ${detailsOpen ? "rotate-180" : ""}`} />
        </button>
      </div>

      {detailsOpen ? (
        <div className="mt-3">
          <AnnoLuceParamsPanel forecast={forecast} showNotes={showNotes} />
        </div>
      ) : null}

      {watched.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-2xl font-semibold tracking-tight">Contratti da tenere d&apos;occhio</h2>
          {softPricePreferenceActive(forecast.input ?? {}) && priceTypeGapSentence(forecast.priceTypeGap) ? (
            <p className="mt-2 text-sm leading-snug text-neutral-500">{priceTypeGapSentence(forecast.priceTypeGap)}</p>
          ) : null}
          {forecast.input?.avoid_early_termination_fee === true ? (
            <p className="mt-2 text-sm leading-snug text-neutral-500">{ANNO_LUCE_FEE_DISCLAIMER}</p>
          ) : null}
          <div className="mt-3 space-y-2">
            {visibleWatched.map((offer, index) => {
              const key = offerKey(offer);
              const open = openOfferKey === key;
              const toneIndex = colorIndex(offer);
              const tone = offerTone(offer, toneIndex);
              return (
                <div
                  key={key}
                  className={`overflow-hidden rounded-xl border-2 ${tone.borderClass}`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenOfferKey(open ? null : key)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{offerLabel(offer)}</span>
                      <span className="mt-0.5 block text-[13px] text-neutral-500">
                        {offer.role === "current"
                          ? currentSubtitle(offer)
                          : [offer.seller, offer.custom ? (offer.seller ? "inserita dall'agente" : "Inserita dall'agente") : null]
                              .filter(Boolean)
                              .join(" · ")}
                        {offer.unavailable ? " · non più sul mercato" : ""}
                      </span>
                    </span>
                    <span className="text-[17px] font-semibold tabular-nums">
                        {offer.priced === false || offer.months.length === 0 ? "—" : euroHero(offer.annualEur)}
                    </span>
                    <ChevronDown className={`h-4 w-4 text-neutral-500 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                  {open ? (
                    <div className={`border-t px-3.5 py-3 ${tone.dividerClass}`}>
                      {offer.unavailable ? (
                        <p className="mb-2 text-sm text-amber-800">
                          {offer.unavailableReason ?? "Questa offerta non è più sul mercato."}
                        </p>
                      ) : null}
                      {offer.custom ? (
                        <p className="mb-2 text-sm leading-snug text-neutral-500">Inserita dall&apos;agente</p>
                      ) : null}
                      <OfferConstraintFlags offer={offer} />
                      <OfferCardHighlights offer={offer} customOffers={forecast.input?.custom_offers} />
                      <OfferNotes offer={offer} showNotes={showNotes} onOpenSheet={() => setSheetOffer(offer)} />
                      {(!showNotes || !(offer.notes ?? []).length) && !canOpenOfferSheet(offer) ? (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {offer.role === "current" || offer.custom
                            ? currentSubtitle(offer)
                            : `${offer.priceType === "variable" ? "Prezzo variabile" : "Prezzo fisso"}${offer.seller ? ` · ${offer.seller}` : ""}`}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <span className="sr-only">{index}</span>
                </div>
              );
            })}
          </div>
          {comparedOfferTotal(watched) > 10 ? (
            <button
              type="button"
              onClick={() => setMoreOffersOpen((open) => !open)}
              aria-expanded={moreOffersOpen}
              className="mt-3 text-sm text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-300"
            >
              {moreOffersOpen ? "Mostra meno offerte" : moreOffersLabel(hiddenWatched)}
            </button>
          ) : null}
        </section>
      ) : null}

      <section className="mt-10">
        <h2 className="text-2xl font-semibold tracking-tight">Mese per mese</h2>
        <div className="mt-3 flex items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch]">
          {forecast.window.months.map((month, index) => {
            const bestMonthOffer = monthCheapest(pricedOffers, index);
            return (
              <MonthCashCard
                key={month.start}
                monthStart={month.start}
                monthLabel={month.labelLong}
                monthNumber={Number(month.start.slice(5, 7))}
                cardIndex={index}
                kwh={forecast.profile.kwhByMonth[index] ?? 0}
                best={bestMonthOffer}
                bestIndex={bestMonthOffer ? colorIndex(bestMonthOffer) : 0}
                bestMonth={bestMonthOffer?.months[index] ?? null}
                otherOffers={pricedOffers.filter((offer) => !bestMonthOffer || offerKey(offer) !== offerKey(bestMonthOffer))}
                offers={pricedOffers}
                collapseOthers={collapseCompared}
              />
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-2xl font-semibold tracking-tight">Andamento mensile</h2>
        <AnnoLuceChart
          months={forecast.window.months}
          kwhByMonth={forecast.profile.kwhByMonth}
          offers={chartOffers}
          colorOffers={pricedOffers}
          note={chartSeriesNote(pricedOffers, chartOffers)}
        />
      </section>

      <section className="mt-10">
        <h2 className="text-2xl font-semibold tracking-tight">Tabella comparativa</h2>
        <div className="mt-3 overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center justify-between border-b border-neutral-100 px-3.5 py-3 text-sm font-medium dark:border-neutral-900">
            <span>Confronto dei contratti</span>
            <button
              type="button"
              onClick={() => setTableOpen((open) => !open)}
              aria-expanded={tableOpen}
              className="inline-flex items-center gap-1 text-[13px] font-normal text-neutral-500"
            >
              {tableOpen ? "Nascondi i mesi" : "Mostra i mesi"}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${tableOpen ? "rotate-180" : ""}`} />
            </button>
          </div>
          <div className="overflow-x-auto">
            {tableOpen ? (
              <table className={`w-full text-left text-[11px] ${pricedOffers.length > 4 ? "min-w-[520px]" : "pr-1"}`}>
                <thead>
                  <tr className="text-neutral-500">
                    <th className="px-1.5 py-1.5 font-medium">Mese</th>
                    <th className="px-1.5 py-1.5 font-medium">kWh</th>
                    {tableColumns.map((offer) => (
                      <th key={offerKey(offer)} className="px-1.5 py-1.5 font-medium">
                        <OfferBadge offer={offer} index={colorIndex(offer)} short />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-neutral-100 dark:border-neutral-900">
                    <td className="px-1.5 py-1.5 font-semibold">Totale</td>
                    <td className="px-1.5 py-1.5 tabular-nums">{formatEstimateKwh(forecast.profile.annualKwh)}</td>
                    {tableColumns.map((offer) => (
                      <td key={offerKey(offer)} className="px-1.5 py-1.5 tabular-nums">
                        {euroHero(offer.annualEur)}
                      </td>
                    ))}
                  </tr>
                  {forecast.window.months.map((month, index) => {
                    const cheapest = monthCheapest(pricedOffers, index);
                    const columns = tableColumns;
                    return (
                      <tr key={month.start} className="border-t border-neutral-100 dark:border-neutral-900">
                        <td className="whitespace-nowrap px-1.5 py-1.5">{monthCardIt(month.start)}</td>
                        <td className="px-1.5 py-1.5 tabular-nums">{formatEstimateKwh(forecast.profile.kwhByMonth[index] ?? 0)}</td>
                        {columns.map((offer) => {
                          const win = cheapest && offerKey(offer) === offerKey(cheapest);
                          return (
                            <td
                              key={offerKey(offer)}
                              className={`px-1.5 py-1.5 tabular-nums ${win ? "bg-emerald-50 font-semibold dark:bg-emerald-950/40" : ""}`}
                            >
                              {euro0.format(Math.round(offer.months[index]?.eur ?? 0))}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-[13px] text-neutral-500">
                    <th className="px-3.5 py-2 font-medium">Contratto</th>
                    <th className="px-3.5 py-2 text-right font-medium">Totale</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRanked.map((offer) => {
                    const index = colorIndex(offer);
                    return (
                      <tr key={offerKey(offer)} className="border-t border-neutral-100 dark:border-neutral-900">
                        <td className="px-3.5 py-2">
                          <span className="inline-flex max-w-full flex-wrap items-center gap-2">
                            <OfferBadge offer={offer} index={index} size="md" />
                            {offer.unavailable ? <span className="text-xs text-amber-700">· non più sul mercato</span> : null}
                          </span>
                        </td>
                        <td className="px-3.5 py-2 text-right font-semibold tabular-nums">
                          {offer.priced === false || offer.months.length === 0 ? "—" : euroHero(offer.annualEur)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {comparedOfferTotal(ranked) > 10 ? (
            <button
              type="button"
              onClick={() => setMoreTableOpen((open) => !open)}
              aria-expanded={moreTableOpen}
              className="block w-full border-t border-neutral-100 px-3.5 py-2 text-left text-sm text-neutral-600 dark:border-neutral-900 dark:text-neutral-300"
            >
              {moreTableOpen ? "Mostra meno offerte" : moreOffersLabel(hiddenRanked)}
            </button>
          ) : null}
        </div>
      </section>
      {sheetOffer ? (
        <AnnoLuceOfferSheet
          offer={sheetOffer}
          customOffer={customOfferInputFor(sheetOffer, forecast.input?.custom_offers)}
          notes={showNotes ? (sheetOffer.notes ?? []) : []}
          onClose={() => setSheetOffer(null)}
        />
      ) : null}
    </article>
  );
}

function OfferCardHighlights({
  offer,
  customOffers,
}: {
  offer: AnnoLuceOfferForecast;
  customOffers?: AnnoLuceCustomOfferInput[];
}) {
  const custom = isCustomOffer(offer);
  const stored = custom
    ? customOfferHighlights(offer, customOfferInputFor(offer, customOffers))
    : portaleOfferHighlights(offer.highlights);
  const [fetched, setFetched] = useState<string[] | null>(null);

  useEffect(() => {
    if (custom || stored.length > 0) return;
    const code = offer.offerCode?.trim();
    if (!code) return;
    const controller = new AbortController();
    fetch(`/api/stima-luce/offer-sheet?cod=${encodeURIComponent(code)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json()) as { highlights?: string[] };
        setFetched(data.highlights ?? []);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFetched([]);
      });
    return () => controller.abort();
  }, [custom, offer.offerCode, stored.length]);

  const highlights = stored.length > 0 ? stored : portaleOfferHighlights(fetched ?? []);
  if (highlights.length === 0) return null;
  return (
    <div className="mt-3">
      {custom ? null : (
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
          Highlights di Kilowatt e Banane
        </p>
      )}
      <ul className={`list-disc space-y-1 pl-5 text-sm leading-snug text-neutral-700 dark:text-neutral-300 ${custom ? "" : "mt-2"}`}>
        {highlights.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function OfferConstraintFlags({ offer }: { offer: AnnoLuceOfferForecast }) {
  const flags = offer.constraintFlags ?? [];
  if (flags.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 text-sm leading-snug text-neutral-500">
      {flags.map((flag) => (
        <li key={flag}>{flag}</li>
      ))}
    </ul>
  );
}

function OfferNotes({
  offer,
  showNotes,
  onOpenSheet,
}: {
  offer: AnnoLuceOfferForecast;
  showNotes: boolean;
  onOpenSheet: () => void;
}) {
  const notes = showNotes ? (offer.notes ?? []) : [];
  const showSheet = canOpenOfferSheet(offer);
  if (notes.length === 0 && !showSheet) return null;
  return (
    <div>
      {notes.length > 0 ? (
        <>
          <p className="mt-4 text-[15px] font-semibold">Tieni presente che</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] leading-snug text-neutral-700 dark:text-neutral-300">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      ) : null}
      {showSheet ? (
        <button
          type="button"
          onClick={onOpenSheet}
          className="mt-3 rounded-full bg-neutral-100 px-3 py-1.5 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
        >
          Vedi scheda offerta
        </button>
      ) : null}
    </div>
  );
}

function MonthCashCard({
  monthStart,
  monthLabel,
  monthNumber,
  cardIndex,
  kwh,
  best,
  bestIndex,
  bestMonth,
  otherOffers,
  offers,
  collapseOthers = false,
}: {
  monthStart: string;
  monthLabel: string;
  monthNumber: number;
  cardIndex: number;
  kwh: number;
  best: AnnoLuceOfferForecast | null;
  bestIndex: number;
  bestMonth: AnnoLuceOfferForecast["months"][number] | null;
  otherOffers: AnnoLuceOfferForecast[];
  offers: AnnoLuceOfferForecast[];
  collapseOthers?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const visibleOthers = collapseOthers
    ? previewComparedOffers(otherOffers, moreOpen, (offer) => offer.months[cardIndex]?.eur ?? Number.POSITIVE_INFINITY)
    : otherOffers;
  const hiddenOthers = hiddenComparedCount(otherOffers, visibleOthers);
  const bestEur = bestMonth?.eur ?? null;
  const breakdown = bestMonth?.breakdown;

  return (
    <article className="w-[232px] shrink-0 self-start overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
      <MonthArt month={monthNumber} label={monthCardIt(monthStart)} alt={monthLabel} cardIndex={cardIndex} />
      <div className="px-3 py-2.5">
        {best ? (
          <div className="mb-1 min-w-0">
            <OfferBadge offer={best} index={bestIndex} />
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-2xl font-semibold tabular-nums">{bestEur == null ? "—" : euroHero(bestEur)}</p>
          <p className="text-sm tabular-nums text-neutral-500">{kwh0.format(kwh)} kWh</p>
        </div>
        {breakdown ? (
          <div className="mt-1">
            <button
              type="button"
              onClick={() => setOpen((current) => !current)}
              aria-expanded={open}
              className="inline-flex items-center gap-0.5 text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            >
              Dettaglio
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
            {open ? <MonthBreakdownList breakdown={breakdown} /> : null}
          </div>
        ) : null}
        {visibleOthers.map((offer, offerIndex) => {
          const eur = offer.months[cardIndex]?.eur ?? 0;
          const delta = bestEur == null ? null : eur - bestEur;
          const index =
            offer.role === "current"
              ? 0
              : Math.max(
                  0,
                  offers.filter((item) => item.role !== "current").findIndex((item) => offerKey(item) === offerKey(offer)),
                );
          return (
            <div
              key={offerKey(offer)}
              className={`flex min-w-0 items-center justify-between gap-1.5 ${
                offerIndex === 0 && open ? "mt-2" : "mt-1"
              }`}
            >
              <OfferBadge offer={offer} index={index} />
              {delta == null ? null : (
                <span className="shrink-0 text-xs tabular-nums text-neutral-500">
                  {delta >= 0 ? "+" : "−"}
                  {Math.abs(delta) < 1 ? euroExact(Math.abs(delta)) : euroHero(Math.abs(delta))}
                </span>
              )}
            </div>
          );
        })}
        {collapseOthers && comparedOfferTotal(otherOffers) > 10 ? (
          <button
            type="button"
            onClick={() => setMoreOpen((current) => !current)}
            aria-expanded={moreOpen}
            className="mt-1 text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
          >
            {moreOpen ? "Mostra meno" : moreOffersLabel(hiddenOthers, true)}
          </button>
        ) : null}
      </div>
    </article>
  );
}

function MonthBreakdownList({ breakdown }: { breakdown: AnnoLuceMonthBreakdown }) {
  const rows: Array<{ label: string; value: string }> = [
    { label: "Energia", value: euroExact(breakdown.energyEur) },
    { label: "Quota fissa (PCV)", value: euroExact(breakdown.pcvEur) },
    { label: "Rete e oneri ARERA", value: euroExact(breakdown.regulatedEur) },
    { label: "Imposte e IVA", value: euroExact(breakdown.taxesEur) },
  ];
  if (breakdown.discountsEur !== 0) {
    rows.push({ label: "Sconti", value: euroDiscount(breakdown.discountsEur) });
  }
  return (
    <dl className="mt-1.5 space-y-0.5 text-xs text-neutral-600 dark:text-neutral-400">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-2">
          <dt>{row.label}</dt>
          <dd className="tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
