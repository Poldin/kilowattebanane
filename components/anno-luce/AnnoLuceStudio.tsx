"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import {
  CurrentContractBadge,
  OfferBadge,
  offerKey,
  offerLabel,
  offerTone,
  showCurrentContractBadge,
} from "@/components/anno-luce/offer-style";
import { inputFromForecast } from "@/lib/anno-luce/input";
import { formatAverageEurPerKwh } from "@/lib/anno-luce/average-price";
import { formatBillEurPerKwh, formatBillKwh, pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { headingPeriodBounds, monthCardIt } from "@/lib/anno-luce/window";
import {
  chartSeriesNote,
  chartSeriesOffers,
  chosenOffer,
  collectForecastOffers,
  comparedOfferTotal,
  hiddenComparedCount,
  moreOffersLabel,
  previewComparedOffers,
  sortWatchedOffers,
  watchedOfferCost,
} from "@/lib/anno-luce/selection";
import type {
  AnnoLuceCustomOfferInput,
  AnnoLuceForecast,
  AnnoLuceMonthBreakdown,
  AnnoLuceOfferForecast,
  AnnoLucePastMonth,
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
  const [moreOffersOpen, setMoreOffersOpen] = useState(false);
  const monthRowRef = useRef<HTMLDivElement>(null);
  const offers = useMemo(() => collectForecastOffers(forecast), [forecast]);
  const pricedOffers = offers.filter((offer) => offer.priced !== false && offer.months.length > 0);
  const showNotes = mode === "owner" || mode === "history";
  const chosen = chosenOffer(forecast);
  const watched = sortWatchedOffers(offers);
  const marketColorIndex = (offer: AnnoLuceOfferForecast) =>
    Math.max(
      0,
      pricedOffers.filter((item) => item.role !== "current").findIndex((item) => offerKey(item) === offerKey(offer)),
    );
  const colorIndex = (offer: AnnoLuceOfferForecast) => (offer.role === "current" ? 0 : marketColorIndex(offer));
  const previewWatched = previewComparedOffers(watched, moreOffersOpen, watchedOfferCost);
  const visibleWatched =
    chosen && !previewWatched.some((offer) => offerKey(offer) === offerKey(chosen))
      ? sortWatchedOffers([...previewWatched, chosen])
      : previewWatched;
  const hiddenWatched = hiddenComparedCount(watched, visibleWatched);
  const chartOffers = chartSeriesOffers(pricedOffers);
  const collapseCompared = comparedOfferTotal(pricedOffers) > 10;
  const pastMonths =
    forecast.pastMonths ?? pastMonthsFromBills(forecast.input?.past_bills, forecast.window.startMonth);
  const firstMonth = forecast.window.months[0];
  const lastMonth = forecast.window.months[forecast.window.months.length - 1];
  const periodBounds =
    firstMonth && lastMonth ? headingPeriodBounds(firstMonth.start, lastMonth.start) : null;

  useLayoutEffect(() => {
    const row = monthRowRef.current;
    if (!row) return;
    const current = row.querySelector<HTMLElement>("[data-stima-current-month]");
    if (!current) return;
    const rowBox = row.getBoundingClientRect();
    const cardBox = current.getBoundingClientRect();
    row.scrollLeft += cardBox.left - rowBox.left;
  }, [pastMonths.length, firstMonth?.start]);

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
        </h1>
      </header>

      <div className="flex flex-col items-start gap-2">
        <p className="text-xl font-normal tracking-tight">
          {periodBounds ? `Da ${periodBounds.start} a ${periodBounds.end} consumerai circa ` : "Consumerai circa "}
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
          <div className="mt-3 space-y-2">
            {visibleWatched.map((offer, index) => {
              const key = offerKey(offer);
              const open = openOfferKey === key;
              const toneIndex = colorIndex(offer);
              const tone = offerTone(offer, toneIndex);
              const priced = offer.priced !== false && offer.months.length > 0;
              const averagePrice = priced ? formatAverageEurPerKwh(offer.annualEur, forecast.profile.annualKwh) : null;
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
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[15px] font-medium">{offerLabel(offer)}</span>
                        {showCurrentContractBadge(offer) ? <CurrentContractBadge /> : null}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-neutral-500">
                        {offer.role === "current"
                          ? currentSubtitle(offer)
                          : [offer.seller, offer.custom ? (offer.seller ? "inserita dall'agente" : "Inserita dall'agente") : null]
                              .filter(Boolean)
                              .join(" · ")}
                        {offer.unavailable ? " · non più sul mercato" : ""}
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      {priced ? <span className="text-[11px] text-neutral-500">spenderai</span> : null}
                      <span className="text-[17px] font-semibold tabular-nums">
                        {priced ? euroHero(offer.annualEur) : "—"}
                      </span>
                      {averagePrice ? (
                        <span className="text-[11px] font-normal tabular-nums text-neutral-400 dark:text-neutral-500">
                          {averagePrice}
                        </span>
                      ) : null}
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
        <div
          ref={monthRowRef}
          className="mt-3 flex items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch]"
        >
          {pastMonths.map((month) => (
            <PastMonthCard key={month.start} month={month} />
          ))}
          {pastMonths.length > 0 ? (
            <div className="mx-1 w-px shrink-0 self-stretch bg-neutral-300 dark:bg-neutral-700" aria-hidden />
          ) : null}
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
                marked={pastMonths.length > 0}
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
          pastMonths={pastMonths}
          note={chartSeriesNote(pricedOffers, chartOffers)}
        />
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
  marked = false,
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
  marked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const visibleOthers = collapseOthers
    ? previewComparedOffers(otherOffers, moreOpen, (offer) => offer.months[cardIndex]?.eur ?? Number.POSITIVE_INFINITY)
    : otherOffers;
  const hiddenOthers = hiddenComparedCount(otherOffers, visibleOthers);
  const bestEur = bestMonth?.eur ?? null;
  const breakdown = bestMonth?.breakdown;
  const eurPerKwh = bestEur != null && kwh > 0 ? bestEur / kwh : null;
  const total =
    bestEur == null
      ? "—"
      : `€${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 }).format(Math.round(bestEur))}`;

  return (
    <article
      data-stima-current-month={cardIndex === 0 ? "" : undefined}
      className={`w-[232px] shrink-0 self-start overflow-hidden rounded-xl border bg-white dark:bg-neutral-950 ${
        marked
          ? "border-dashed border-neutral-300 opacity-90 dark:border-neutral-700"
          : "border-neutral-300 dark:border-neutral-700"
      }`}
    >
      <MonthArt month={monthNumber} label={monthCardIt(monthStart)} alt={monthLabel} cardIndex={cardIndex} />
      <div className="px-3 py-2.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-800 dark:text-neutral-100">
          Stima
        </p>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">kWh stimati</dt>
            <dd className="font-medium tabular-nums">{formatBillKwh(kwh)}</dd>
          </div>
        </dl>
        {best ? (
          <div className="mt-1.5 min-w-0">
            <OfferBadge offer={best} index={bestIndex} />
          </div>
        ) : null}
        <dl className="mt-1.5 space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">€/kWh</dt>
            <dd className="font-medium tabular-nums">{eurPerKwh == null ? "—" : formatBillEurPerKwh(eurPerKwh)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">totale €</dt>
            <dd className="text-lg font-semibold tabular-nums">{total}</dd>
          </div>
        </dl>
        {breakdown || visibleOthers.length > 0 ? (
          <div className="mt-2 border-t border-neutral-200 pt-1.5 dark:border-neutral-800">
            {breakdown ? (
              <div>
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
                    offerIndex === 0 && !breakdown ? "" : "mt-1"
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
        ) : null}
      </div>
    </article>
  );
}

function PastMonthCard({ month }: { month: AnnoLucePastMonth }) {
  const kwh = formatBillKwh(month.kwh);
  const eur = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 }).format(Math.round(month.eur));
  return (
    <article className="w-[232px] shrink-0 self-start overflow-hidden rounded-xl border-2 border-neutral-800 bg-white dark:border-neutral-200 dark:bg-neutral-950">
      <MonthArt
        month={Number(month.start.slice(5, 7))}
        label={month.label}
        alt={month.labelLong}
        cardIndex={Number(month.start.slice(5, 7))}
      />
      <div className="px-3 py-2.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-800 dark:text-neutral-100">
          Reale
        </p>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">kWh consumati</dt>
            <dd className="font-medium tabular-nums">{kwh}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">€/kWh</dt>
            <dd className="font-medium tabular-nums">{formatBillEurPerKwh(month.eurPerKwh)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-neutral-500">totale €</dt>
            <dd className="text-lg font-semibold tabular-nums">€{eur}</dd>
          </div>
        </dl>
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
