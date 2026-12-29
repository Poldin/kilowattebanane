"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceChart } from "@/components/anno-luce/AnnoLuceChart";
import { AnnoLuceCopyAiButton } from "@/components/anno-luce/AnnoLuceCopyAiButton";
import { AnnoLuceShareButton } from "@/components/anno-luce/AnnoLuceShareButton";
import { annoLuceCopyMarkdown } from "@/lib/anno-luce/copy-text";
import { annoLuceOwnedCopyInstructions } from "@/lib/mcp/connect-prompt";
import { MonthArt } from "@/components/anno-luce/MonthArt";
import { OfferBadge, offerKey, offerLabel, offerTone } from "@/components/anno-luce/offer-style";
import { inputFromForecast } from "@/lib/anno-luce/input";
import { monthCardIt } from "@/lib/anno-luce/window";
import { ANNO_LUCE_PROFILE_LABEL } from "@/lib/anno-luce/profiles";
import { chosenOffer, collectForecastOffers } from "@/lib/anno-luce/selection";
import {
  ANNO_LUCE_PROFILES,
  type AnnoLuceForecast,
  type AnnoLuceInput,
  type AnnoLuceMonthBreakdown,
  type AnnoLuceOfferForecast,
} from "@/lib/anno-luce/types";

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const euro2 = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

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
  const [forecast, setForecast] = useState(initialForecast);
  const [draft, setDraft] = useState<AnnoLuceInput>(() => inputFromForecast(initialForecast));
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [openOfferKey, setOpenOfferKey] = useState<string | null>(null);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const offers = useMemo(() => collectForecastOffers(forecast), [forecast]);
  const pricedOffers = offers.filter((offer) => offer.priced !== false && offer.months.length > 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const horizon = forecast.horizonMonths ?? forecast.window.months.length;
  const [useMonthly, setUseMonthly] = useState(
    Boolean(draft.monthly_kwh?.length === 12 || draft.monthly_kwh?.length === horizon),
  );
  const router = useRouter();
  const showNotes = mode === "owner" || mode === "history";
  const canEdit = mode === "anonymous" || mode === "owner";
  const chosen = chosenOffer(forecast);
  const others = offers
    .filter((offer) => !chosen || offerKey(offer) !== offerKey(chosen))
    .toSorted((a, b) => {
      if (a.role === "current") return 1;
      if (b.role === "current") return -1;
      return a.annualEur - b.annualEur;
    });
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
  const firstMonth = forecast.window.months[0];
  const lastMonth = forecast.window.months[forecast.window.months.length - 1];
  const periodTitle =
    firstMonth && lastMonth ? `da ${monthCardIt(firstMonth.start)} a ${monthCardIt(lastMonth.start)}` : forecast.window.label;

  const copyText = annoLuceCopyMarkdown({
    pageUrl:
      mode === "public" && publicShareUrl
        ? publicShareUrl
        : typeof window === "undefined"
          ? `/anno-luce/${snapshotId}`
          : window.location.href,
    forecast,
    selectedOffers: offers,
    editedInput: {
      ...draft,
      monthly_kwh: useMonthly ? draft.monthly_kwh : undefined,
      annual_consumption_kwh: useMonthly ? undefined : draft.annual_consumption_kwh,
    },
    nextUpdateAt,
    mcpInstructions: mode === "owner" && forecastId ? annoLuceOwnedCopyInstructions(forecastId) : null,
    includeNotes: showNotes,
  });

  async function recalculate() {
    setBusy(true);
    setError(null);
    const input: AnnoLuceInput = {
      ...draft,
      monthly_kwh: useMonthly ? draft.monthly_kwh : undefined,
      annual_consumption_kwh: useMonthly ? undefined : draft.annual_consumption_kwh,
    };
    try {
      const response = await fetch("/api/anno-luce/recalculate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(forecastId ? { forecastId, input } : { id: snapshotId, input }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        forecast?: AnnoLuceForecast;
        id?: string;
      };
      if (!response.ok || !data.forecast) {
        setError(data.error ?? "Ricalcolo non riuscito.");
        return;
      }
      setForecast(data.forecast);
      setDraft(inputFromForecast(data.forecast));
      if (!forecastId && data.id && data.id !== snapshotId) {
        router.replace(`/anno-luce/${data.id}`);
        router.refresh();
      } else if (forecastId) {
        router.refresh();
      }
    } catch {
      setError("Ricalcolo non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  const savings =
    chosen && forecast.current && offerKey(chosen) !== offerKey(forecast.current)
      ? forecast.current.annualEur - chosen.annualEur
      : null;

  return (
    <article>
      <div className="flex flex-nowrap items-stretch gap-2 overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]">
        {mode === "history" ? null : (
          <AnnoLuceShareButton
            url={mode === "public" ? publicShareUrl ?? undefined : undefined}
            prepareUrl={
              mode === "owner" && forecastId
                ? async () => {
                    const response = await fetch("/api/anno-luce/account", {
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
            Stima <AnnoLuceBrand className="text-[0.86em] leading-none" />
          </span>
          <span className="mt-1 block">{periodTitle}</span>
        </h1>
      </header>

      <div className="mt-5 flex flex-col items-start gap-2">
        <p className="text-xl font-medium tracking-tight">
          Consumerai circa <span className="tabular-nums">{kwhHero(forecast.profile.annualKwh)}</span> kWh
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
        <div className="mt-3 space-y-3">
          <section className="rounded-xl border border-neutral-200 p-3.5 dark:border-neutral-800">
            <h2 className="text-sm font-semibold">Consumi stimati mese per mese</h2>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {forecast.window.months.map((month, index) => (
                <div key={month.start} className="rounded-lg border border-neutral-100 bg-neutral-50 px-2 py-1.5 dark:border-neutral-800 dark:bg-neutral-900">
                  <p className="text-xs text-neutral-500">{monthCardIt(month.start)}</p>
                  <p className="text-sm font-medium tabular-nums">{kwhHero(forecast.profile.kwhByMonth[index] ?? 0)} kWh</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-neutral-500">
              Totale {horizon} mesi: {kwhHero(forecast.profile.annualKwh)} kWh
              {forecast.profile.consumptionSource === "monthly"
                ? " · consumi mensili inseriti con il tuo agente AI."
                : "."}
            </p>
          </section>
          <section className="rounded-xl border border-neutral-200 p-3.5 dark:border-neutral-800">
            <h2 className="text-sm font-semibold">Parametri della stima</h2>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Param label="CAP" value={forecast.profile.cap ?? "non indicato"} />
              <Param label="Potenza impegnata" value={`${forecast.profile.powerKw} kW`} />
              <Param
                label="Cliente"
                value={
                  forecast.profile.customerType === "business"
                    ? "Non domestico"
                    : forecast.profile.resident
                      ? "Domestico residente"
                      : "Domestico non residente"
                }
              />
              <Param label="Periodo" value={forecast.window.label} />
              <Param
                label="Contratto attuale"
                value={
                  forecast.current
                    ? `${forecast.current.priceType === "variable" ? "Variabile" : "Fisso"}, ${forecast.current.plan ?? "monoraria"}`
                    : "non indicato"
                }
              />
              <Param
                label="Prezzo attuale"
                value={
                  forecast.current?.priceType === "variable"
                    ? forecast.current.spreadEurKwh == null
                      ? "—"
                      : `${forecast.current.spreadEurKwh.toLocaleString("it-IT")} €/kWh`
                    : forecast.current?.energyEurKwh == null
                      ? "—"
                      : `${forecast.current.energyEurKwh.toLocaleString("it-IT")} €/kWh`
                }
              />
              <Param
                label="Quota fissa attuale"
                value={forecast.current?.pcvEurYear == null ? "—" : `${euro0.format(Math.round(forecast.current.pcvEurYear))} €/anno`}
              />
              <Param label="Offerte confrontate" value={`${offers.length}`} />
            </div>
            {canEdit ? (
              <div className="mt-4">
                <ParamsForm
                  draft={draft}
                  setDraft={setDraft}
                  useMonthly={useMonthly}
                  setUseMonthly={setUseMonthly}
                  busy={busy}
                  error={error}
                  horizon={horizon}
                  windowMonths={forecast.window.months.map((month) => monthCardIt(month.start))}
                  onSubmit={recalculate}
                />
              </div>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-neutral-500">
                Per cambiare consumi o parametri, usa «Copia per l&apos;AI» e chiedilo al tuo agente.
              </p>
            )}
          </section>
        </div>
      ) : null}

      {chosen ? (
        <section className="mt-6">
          <p className="text-[22px] font-semibold leading-snug tracking-tight">
            Con <span className="whitespace-nowrap">{offerLabel(chosen)}</span> spenderai{" "}
            <span className="tabular-nums">{euroHero(chosen.annualEur)}</span>
          </p>
          {chosen.unavailable ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900">
              {chosen.unavailableReason ?? "Questa offerta non è più sul mercato."}
            </p>
          ) : null}
          {savings != null && forecast.current ? (
            <p className="mt-2 inline-block rounded-lg bg-[#f4f7f5] px-2.5 py-1.5 text-sm leading-snug text-[#165b44]">
              <b className="font-semibold">
                {euro0.format(Math.abs(Math.round(savings)))} € {savings >= 0 ? "in meno" : "in più"}
              </b>{" "}
              rispetto al tuo contratto attuale, che costerebbe {euroHero(forecast.current.annualEur)}
            </p>
          ) : null}
          <OfferNotes
            offer={chosen}
            showNotes={showNotes}
            highlightOpen={highlightKey === offerKey(chosen)}
            onToggleHighlights={() =>
              setHighlightKey((current) => (current === offerKey(chosen) ? null : offerKey(chosen)))
            }
          />
        </section>
      ) : null}

      {others.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-2xl font-semibold tracking-tight">Altri contratti di interesse</h2>
          <div className="mt-3 space-y-2">
            {others.map((offer, index) => {
              const key = offerKey(offer);
              const open = openOfferKey === key;
              const toneIndex = colorIndex(offer);
              return (
                <div key={key} className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setOpenOfferKey(open ? null : key)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: offerTone(offer, toneIndex).dot }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{offerLabel(offer)}</span>
                      <span className="mt-0.5 block text-[13px] text-neutral-500">
                        {offer.role === "current" ? currentSubtitle(offer) : (offer.seller ?? "Venditore")}
                        {offer.unavailable ? " · non più sul mercato" : ""}
                      </span>
                    </span>
                    <span className="text-[17px] font-semibold tabular-nums">
                        {offer.priced === false || offer.months.length === 0 ? "—" : euroHero(offer.annualEur)}
                    </span>
                    <ChevronDown className={`h-4 w-4 text-neutral-500 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                  {open ? (
                    <div className="border-t border-neutral-100 px-3.5 py-3 pl-8 dark:border-neutral-900">
                      {offer.unavailable ? (
                        <p className="mb-2 text-sm text-amber-800">
                          {offer.unavailableReason ?? "Questa offerta non è più sul mercato."}
                        </p>
                      ) : null}
                      <OfferNotes
                        offer={offer}
                        showNotes={showNotes}
                        highlightOpen={highlightKey === key}
                        onToggleHighlights={() => setHighlightKey((current) => (current === key ? null : key))}
                      />
                      {(!showNotes || !(offer.notes ?? []).length) && offer.highlights.length === 0 ? (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {offer.role === "current"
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
          offers={pricedOffers}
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
                    {pricedOffers.toSorted((a, b) => a.annualEur - b.annualEur).map((offer) => (
                      <th key={offerKey(offer)} className="px-1.5 py-1.5 font-medium">
                        <OfferBadge offer={offer} index={colorIndex(offer)} short />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-neutral-100 dark:border-neutral-900">
                    <td className="px-1.5 py-1.5 font-semibold">Totale</td>
                    <td className="px-1.5 py-1.5 tabular-nums">{kwhHero(forecast.profile.annualKwh)}</td>
                    {pricedOffers.toSorted((a, b) => a.annualEur - b.annualEur).map((offer) => (
                      <td key={offerKey(offer)} className="px-1.5 py-1.5 tabular-nums">
                        {euroHero(offer.annualEur)}
                      </td>
                    ))}
                  </tr>
                  {forecast.window.months.map((month, index) => {
                    const cheapest = monthCheapest(pricedOffers, index);
                    const columns = pricedOffers.toSorted((a, b) => a.annualEur - b.annualEur);
                    return (
                      <tr key={month.start} className="border-t border-neutral-100 dark:border-neutral-900">
                        <td className="whitespace-nowrap px-1.5 py-1.5">{monthCardIt(month.start)}</td>
                        <td className="px-1.5 py-1.5 tabular-nums">{kwh0.format(forecast.profile.kwhByMonth[index] ?? 0)}</td>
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
                  <tr className="border-t border-neutral-100 dark:border-neutral-900">
                    <td className="px-1.5 py-1.5" colSpan={2}>
                      Più conveniente
                    </td>
                    {pricedOffers.toSorted((a, b) => a.annualEur - b.annualEur).map((offer) => {
                      const wins = forecast.window.months.filter((_, index) => {
                        const cheapest = monthCheapest(pricedOffers, index);
                        return cheapest && offerKey(cheapest) === offerKey(offer);
                      }).length;
                      return (
                        <td key={offerKey(offer)} className="whitespace-nowrap px-1.5 py-1.5 tabular-nums">
                          {wins} {wins === 1 ? "mese" : "mesi"}
                        </td>
                      );
                    })}
                  </tr>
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
                  {ranked.map((offer) => {
                    const index = colorIndex(offer);
                    const isChosen = chosen && offerKey(offer) === offerKey(chosen);
                    return (
                      <tr key={offerKey(offer)} className="border-t border-neutral-100 dark:border-neutral-900">
                        <td className="px-3.5 py-2">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ background: offerTone(offer, index).dot }}
                            />
                            {offerLabel(offer)}
                            {isChosen ? <span className="text-xs text-neutral-500">· scelto</span> : null}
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
          {tableOpen ? (
            <p className="border-t border-neutral-100 px-3.5 py-2 text-xs text-neutral-500 dark:border-neutral-900">
              In evidenza il contratto più conveniente di ogni mese.
            </p>
          ) : null}
        </div>
      </section>
    </article>
  );
}

function Param({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-neutral-100 bg-neutral-50 px-2.5 py-2 dark:border-neutral-800 dark:bg-neutral-900">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className="mt-0.5 text-[15px] font-medium">{value}</p>
    </div>
  );
}

function OfferNotes({
  offer,
  showNotes,
  highlightOpen,
  onToggleHighlights,
}: {
  offer: AnnoLuceOfferForecast;
  showNotes: boolean;
  highlightOpen: boolean;
  onToggleHighlights: () => void;
}) {
  const notes = showNotes ? (offer.notes ?? []) : [];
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
      {offer.highlights.length > 0 ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={onToggleHighlights}
            className="inline-flex items-center gap-0.5 text-sm underline decoration-neutral-300 underline-offset-2"
          >
            Vedi highlights di Kilowatt e Banane
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          {highlightOpen ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-400">
              {offer.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </div>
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
}) {
  const [open, setOpen] = useState(false);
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
        {otherOffers.map((offer, offerIndex) => {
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

function ParamsForm({
  draft,
  setDraft,
  useMonthly,
  setUseMonthly,
  busy,
  error,
  horizon,
  windowMonths,
  onSubmit,
}: {
  draft: AnnoLuceInput;
  setDraft: (next: AnnoLuceInput) => void;
  useMonthly: boolean;
  setUseMonthly: (value: boolean) => void;
  busy: boolean;
  error: string | null;
  horizon: number;
  windowMonths: string[];
  onSubmit: () => void;
}) {
  const monthCount = draft.monthly_kwh?.length && draft.monthly_kwh.length !== 12 ? draft.monthly_kwh.length : horizon;
  const monthly = Array.from({ length: monthCount }, (_, index) => {
    const value = draft.monthly_kwh?.[index];
    return typeof value === "number" ? value : (value?.kwh ?? 0);
  });
  const current = draft.current_offer ?? {};

  function patch(partial: Partial<AnnoLuceInput>) {
    setDraft({ ...draft, ...partial });
  }

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="text-sm">
        Mese di inizio
        <input
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.start_month ?? ""}
          onChange={(event) => patch({ start_month: event.target.value })}
          placeholder="AAAA-MM"
        />
      </label>
      <label className="text-sm">
        Mesi della stima
        <input
          type="number"
          min={12}
          max={24}
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.horizon_months ?? horizon}
          onChange={(event) => patch({ horizon_months: Number(event.target.value) })}
        />
      </label>
      <label className="text-sm">
        Profilo
        <select
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.household_profile ?? "standard"}
          onChange={(event) => patch({ household_profile: event.target.value as AnnoLuceInput["household_profile"] })}
        >
          {ANNO_LUCE_PROFILES.map((profile) => (
            <option key={profile} value={profile}>
              {ANNO_LUCE_PROFILE_LABEL[profile]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={useMonthly} onChange={(event) => setUseMonthly(event.target.checked)} />
        Usa i kWh mensili
      </label>
      {useMonthly ? (
        <div className="grid grid-cols-3 gap-2 sm:col-span-2 sm:grid-cols-6">
          {monthly.map((value, index) => (
            <label key={index} className="text-xs text-neutral-500">
              {windowMonths[index] ?? `M${index + 1}`}
              <input
                type="number"
                min={0}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1 text-sm text-foreground dark:border-neutral-700"
                value={value}
                onChange={(event) => {
                  const next = [...monthly];
                  next[index] = Number(event.target.value);
                  patch({ monthly_kwh: next });
                }}
              />
            </label>
          ))}
        </div>
      ) : (
        <label className="text-sm">
          kWh annui
          <input
            type="number"
            className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
            value={draft.annual_consumption_kwh ?? ""}
            onChange={(event) => patch({ annual_consumption_kwh: Number(event.target.value) })}
          />
        </label>
      )}
      <label className="text-sm">
        CAP
        <input
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.cap ?? ""}
          onChange={(event) => patch({ cap: event.target.value })}
        />
      </label>
      <label className="text-sm">
        Potenza kW
        <input
          type="number"
          step="0.5"
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.contracted_power_kw ?? ""}
          onChange={(event) => patch({ contracted_power_kw: Number(event.target.value) })}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.resident !== false}
          onChange={(event) => patch({ resident: event.target.checked })}
        />
        Residente
      </label>
      <label className="text-sm">
        Preferenza prezzo
        <select
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.price_type ?? "any"}
          onChange={(event) => patch({ price_type: event.target.value as AnnoLuceInput["price_type"] })}
        >
          <option value="any">qualsiasi</option>
          <option value="fixed">fisso</option>
          <option value="variable">variabile</option>
        </select>
      </label>
      <label className="text-sm">
        Fasce
        <select
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={draft.band_structure ?? "any"}
          onChange={(event) => patch({ band_structure: event.target.value as AnnoLuceInput["band_structure"] })}
        >
          <option value="any">qualsiasi</option>
          <option value="monoraria">monoraria</option>
          <option value="bioraria">bioraria</option>
          <option value="fasce">fasce</option>
          <option value="dinamica">dinamica</option>
        </select>
      </label>
      <label className="text-sm">
        Contratto attuale: tipo
        <select
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.price_type ?? ""}
          onChange={(event) =>
            patch({
              current_offer: {
                ...current,
                price_type: (event.target.value || undefined) as "fixed" | "variable" | undefined,
              },
            })
          }
        >
          <option value="">non indicato</option>
          <option value="fixed">fisso</option>
          <option value="variable">variabile</option>
        </select>
      </label>
      <label className="text-sm">
        Codice offerta attuale
        <input
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.offer_code ?? ""}
          onChange={(event) => patch({ current_offer: { ...current, offer_code: event.target.value } })}
        />
      </label>
      <label className="text-sm">
        Prezzo o spread €/kWh
        <input
          type="number"
          step="0.001"
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.price_type === "variable" ? (current.spread_eur_kwh ?? "") : (current.energy_eur_kwh ?? "")}
          onChange={(event) => {
            const n = event.target.value === "" ? undefined : Number(event.target.value);
            patch({
              current_offer:
                current.price_type === "variable"
                  ? { ...current, spread_eur_kwh: n }
                  : { ...current, energy_eur_kwh: n },
            });
          }}
        />
      </label>
      <label className="text-sm">
        PCV €/anno
        <input
          type="number"
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.pcv_eur_year ?? ""}
          onChange={(event) =>
            patch({
              current_offer: {
                ...current,
                pcv_eur_year: event.target.value === "" ? undefined : Number(event.target.value),
              },
            })
          }
        />
      </label>
      <label className="text-sm">
        Sconto €
        <input
          type="number"
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.discount_eur ?? ""}
          onChange={(event) =>
            patch({
              current_offer: {
                ...current,
                discount_eur: event.target.value === "" ? undefined : Number(event.target.value),
              },
            })
          }
        />
      </label>
      <label className="text-sm">
        Scadenza sconto
        <input
          className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          value={current.discount_expires_month ?? ""}
          onChange={(event) =>
            patch({ current_offer: { ...current, discount_expires_month: event.target.value } })
          }
          placeholder="AAAA-MM"
        />
      </label>
      <div className="sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-yellow-50 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900"
        >
          {busy ? "Ricalcolo…" : "Ricalcola"}
        </button>
        {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
      </div>
    </form>
  );
}
