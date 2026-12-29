"use client";

import { ChevronDown, Info } from "lucide-react";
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
const kwhPrice = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 4,
});

type Accordion = { kind: "params" } | { kind: "offer"; key: string } | null;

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
  return `${kwh0.format(Math.round(value))} kWh`;
}

function collectOffers(forecast: AnnoLuceForecast) {
  const list: AnnoLuceOfferForecast[] = [];
  const seen = new Set<string>();
  for (const offer of [forecast.current, forecast.bestFixed, forecast.bestVariable, forecast.recommended]) {
    if (!offer) continue;
    const key = offer.role === "current" ? "current" : (offer.offerCode ?? offer.name);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(offer);
  }
  return list;
}

function defaultActive(offers: AnnoLuceOfferForecast[]) {
  const keys = offers.map(offerKey);
  return keys.length > 0 ? keys : [];
}

function bestActive(offers: AnnoLuceOfferForecast[]) {
  if (offers.length === 0) return null;
  return offers.reduce((best, offer) => (offer.annualEur < best.annualEur ? offer : best));
}

function monthNote(offer: AnnoLuceOfferForecast | null, index: number, windowMonths: number) {
  if (!offer?.discountNotes.length) return null;
  if (index === 0) return offer.discountNotes[0] ?? null;
  if (index === windowMonths - 1 && offer.discountNotes.some((note) => /fino a|scad/i.test(note))) {
    return offer.discountNotes.find((note) => /fino a|scad/i.test(note)) ?? null;
  }
  return null;
}

export function AnnoLuceStudio({
  snapshotId,
  initialForecast,
  expiresAt,
  nextUpdateAt = null,
  mode = "anonymous",
  forecastId = null,
  publicShareUrl = null,
}: {
  snapshotId: string;
  initialForecast: AnnoLuceForecast;
  expiresAt: string;
  nextUpdateAt?: string | null;
  mode?: "anonymous" | "owner" | "public" | "history";
  forecastId?: string | null;
  publicShareUrl?: string | null;
}) {
  const [forecast, setForecast] = useState(initialForecast);
  const [draft, setDraft] = useState<AnnoLuceInput>(() => inputFromForecast(initialForecast));
  const [accordion, setAccordion] = useState<Accordion>(null);
  const offers = useMemo(() => collectOffers(forecast), [forecast]);
  const [activeKeys, setActiveKeys] = useState<string[]>(() => defaultActive(collectOffers(initialForecast)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useMonthly, setUseMonthly] = useState(Boolean(draft.monthly_kwh?.length === 12));
  const router = useRouter();

  const activeOffers = offers.filter((offer) => activeKeys.includes(offerKey(offer)));
  const rankedActiveOffers = activeOffers.toSorted((a, b) => a.annualEur - b.annualEur);
  const best = bestActive(activeOffers);
  const expiry = new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(expiresAt));
  const nextUpdateLabel =
    nextUpdateAt && mode !== "owner" && mode !== "history"
      ? new Intl.DateTimeFormat("it-IT", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Europe/Rome",
        }).format(new Date(nextUpdateAt))
      : null;
  const copyText = annoLuceCopyMarkdown({
    pageUrl:
      mode === "public" && publicShareUrl
        ? publicShareUrl
        : typeof window === "undefined"
          ? `/anno-luce/${snapshotId}`
          : window.location.href,
    forecast,
    selectedOffers: activeOffers,
    editedInput: {
      ...draft,
      monthly_kwh: useMonthly ? draft.monthly_kwh : undefined,
      annual_consumption_kwh: useMonthly ? undefined : draft.annual_consumption_kwh,
    },
    nextUpdateAt,
    mcpInstructions: mode === "owner" && forecastId ? annoLuceOwnedCopyInstructions(forecastId) : null,
  });

  function toggleAccordion(next: Accordion) {
    setAccordion((current) => {
      if (!next) return null;
      if (!current) return next;
      if (current.kind === "params" && next.kind === "params") return null;
      if (current.kind === "offer" && next.kind === "offer" && current.key === next.key) return null;
      return next;
    });
  }

  function toggleOffer(key: string) {
    setActiveKeys((current) => {
      if (current.includes(key)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== key);
      }
      return [...current, key];
    });
  }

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
      setActiveKeys(defaultActive(collectOffers(data.forecast)));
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

  const openOffer =
    accordion?.kind === "offer" ? offers.find((offer) => offerKey(offer) === accordion.key) ?? null : null;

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
        {mode === "public" || mode === "history" ? null : (
        <button
          type="button"
          onClick={() => toggleAccordion({ kind: "params" })}
          aria-expanded={accordion?.kind === "params"}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
            accordion?.kind === "params"
              ? "border-neutral-900 bg-neutral-900 text-yellow-50 dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
              : "border-neutral-300 text-foreground dark:border-neutral-700"
          }`}
        >
          Parametri
        </button>
        )}
        {offers.map((offer) => {
          const key = offerKey(offer);
          const on = activeKeys.includes(key);
          const tone = offerTone(offer);
          return (
            <div
              key={key}
              className={`flex shrink-0 items-stretch overflow-hidden rounded-full border ${
                on ? tone.pillOnClass : tone.pillOffClass
              }`}
            >
              <button
                type="button"
                onClick={() => toggleOffer(key)}
                aria-pressed={on}
                className={`inline-flex items-center px-3 py-1.5 text-sm ${
                  on ? "hover:bg-white/10" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                {offerLabel(offer)}
              </button>
              <button
                type="button"
                onClick={() => toggleAccordion({ kind: "offer", key })}
                aria-label={`Dettagli ${offerLabel(offer)}`}
                aria-expanded={accordion?.kind === "offer" && accordion.key === key}
                className={`border-l px-2 transition-colors ${
                  on ? tone.pillInfoOnClass : tone.pillInfoOffClass
                }`}
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {accordion?.kind === "params" ? (
        <section className="mt-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
          <ParamsForm
            draft={draft}
            setDraft={setDraft}
            useMonthly={useMonthly}
            setUseMonthly={setUseMonthly}
            busy={busy}
            error={error}
            onSubmit={recalculate}
          />
        </section>
      ) : null}

      {openOffer ? (
        <section className="mt-3 rounded-xl border border-neutral-200 p-4 text-sm dark:border-neutral-800">
          <OfferInfo offer={openOffer} />
        </section>
      ) : null}

      <header className="mt-8">
        <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
          {best ? (
            <>
              <span className="whitespace-nowrap">
                Stima{" "}
                <AnnoLuceBrand className="text-[0.86em] leading-none sm:text-[0.9em]" />
              </span>{" "}
              <span className="whitespace-nowrap tabular-nums">{euroHero(best.annualEur)}</span>
              {" · "}
              <span className="whitespace-nowrap tabular-nums">{kwhHero(forecast.profile.annualKwh)}</span>
            </>
          ) : (
            "Nessuna offerta attiva"
          )}
        </h1>
        <p className="mt-2 text-sm text-neutral-500">{forecast.window.label}</p>
        {nextUpdateLabel ? (
          <p className="mt-1 text-sm text-neutral-500">Prossimo aggiornamento: {nextUpdateLabel}</p>
        ) : null}
        {rankedActiveOffers.length > 0 ? (
          <table className="mt-4 w-full max-w-md divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
            <tbody>
              {rankedActiveOffers.map((offer) => {
                const cheapest = best != null && offerKey(offer) === offerKey(best);
                return (
                  <tr key={offerKey(offer)}>
                    <td className="py-1.5 pr-4 align-middle">
                      <OfferBadge offer={offer} />
                    </td>
                    <td className={`py-1.5 text-right align-middle tabular-nums ${cheapest ? "font-semibold" : ""}`}>
                      {euroHero(offer.annualEur)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}
      </header>

      <div className="mt-6 flex items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch]">
        {forecast.window.months.map((month, index) => (
          <MonthCashCard
            key={month.start}
            monthStart={month.start}
            monthLabel={month.labelLong}
            monthNumber={Number(month.start.slice(5, 7))}
            cardIndex={index}
            kwh={forecast.profile.kwhByMonth[index] ?? 0}
            best={best}
            bestMonth={best?.months[index] ?? null}
            otherOffers={activeOffers.filter((offer) => !best || offerKey(offer) !== offerKey(best))}
            note={monthNote(best, index, 12)}
          />
        ))}
      </div>

      <AnnoLuceChart
        months={forecast.window.months}
        kwhByMonth={forecast.profile.kwhByMonth}
        offers={activeOffers}
      />

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
              <th className="py-2 pr-3 font-medium">Mese</th>
              <th className="py-2 pr-3 font-medium">kWh</th>
              {activeOffers.map((offer) => (
                <th key={offerKey(offer)} className="py-2 pr-3 font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <OfferBadge offer={offer} />
                    <span>€</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {forecast.window.months.map((month, index) => (
              <tr key={month.start} className="border-b border-neutral-100 dark:border-neutral-900">
                <td className="py-2 pr-3">{month.labelLong}</td>
                <td className="py-2 pr-3 tabular-nums">{kwh0.format(forecast.profile.kwhByMonth[index] ?? 0)}</td>
                {activeOffers.map((offer) => (
                  <td key={offerKey(offer)} className="py-2 pr-3 tabular-nums">
                    {euro2.format(offer.months[index]?.eur ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="mt-8 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <summary className="cursor-pointer text-sm font-medium">Metodo, ipotesi e scadenza del link</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-400">
          {forecast.assumptions.map((item) => (
            <li key={item}>{item}</li>
          ))}
          <li>
            {mode === "history"
              ? "Questa versione è in sola lettura."
              : nextUpdateAt
                ? "Questo link resta attivo finché gli aggiornamenti mensili sono attivi."
                : `Questo link anonimo scade il ${expiry}.`}
          </li>
        </ul>
      </details>
    </article>
  );
}

function MonthCashCard({
  monthStart,
  monthLabel,
  monthNumber,
  cardIndex,
  kwh,
  best,
  bestMonth,
  otherOffers,
  note,
}: {
  monthStart: string;
  monthLabel: string;
  monthNumber: number;
  cardIndex: number;
  kwh: number;
  best: AnnoLuceOfferForecast | null;
  bestMonth: AnnoLuceOfferForecast["months"][number] | null;
  otherOffers: AnnoLuceOfferForecast[];
  note: string | null;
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
            <OfferBadge offer={best} />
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
          return (
            <div
              key={offerKey(offer)}
              className={`flex min-w-0 items-center justify-between gap-1.5 ${
                offerIndex === 0 && open ? "mt-2" : "mt-1"
              }`}
            >
              <OfferBadge offer={offer} />
              {delta == null ? null : (
                <span className="shrink-0 text-xs tabular-nums text-neutral-500">
                  {delta >= 0 ? "+" : "−"}
                  {euroHero(Math.abs(delta))}
                </span>
              )}
            </div>
          );
        })}
        {note ? <p className="mt-1 truncate text-xs text-neutral-500">{note}</p> : null}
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

function OfferInfo({ offer }: { offer: AnnoLuceOfferForecast }) {
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      <div>
        <dt className="text-neutral-500">Venditore</dt>
        <dd>{offer.seller ?? "—"}</dd>
      </div>
      <div>
        <dt className="text-neutral-500">Tipo</dt>
        <dd>{offer.priceType === "variable" ? "prezzo variabile" : "prezzo fisso"}</dd>
      </div>
      <div>
        <dt className="text-neutral-500">{offer.priceType === "variable" ? "Spread" : "Prezzo energia"}</dt>
        <dd>
          {offer.priceType === "variable"
            ? offer.spreadEurKwh == null
              ? "—"
              : `${kwhPrice.format(offer.spreadEurKwh)} €/kWh`
            : offer.energyEurKwh == null
              ? "—"
              : `${kwhPrice.format(offer.energyEurKwh)} €/kWh`}
        </dd>
      </div>
      <div>
        <dt className="text-neutral-500">PCV</dt>
        <dd>{offer.pcvEurYear == null ? "—" : `${euro2.format(offer.pcvEurYear)} €/anno`}</dd>
      </div>
      {offer.discountNotes.length > 0 ? (
        <div className="sm:col-span-2">
          <dt className="text-neutral-500">Sconti</dt>
          <dd>{offer.discountNotes.join(" · ")}</dd>
        </div>
      ) : null}
      {offer.highlights.length > 0 ? (
        <div className="sm:col-span-2">
          <dt className="text-neutral-500">Note ARERA</dt>
          <dd>
            <ul className="list-disc pl-5">
              {offer.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </dd>
        </div>
      ) : null}
      {offer.priceType === "variable" ? (
        <div className="sm:col-span-2">
          <dt className="text-neutral-500">Futures</dt>
          <dd>
            Totale {euroHero(offer.annualEur)}
            {offer.annualEurLow != null && offer.annualEurHigh != null
              ? ` · intervallo ${euroHero(offer.annualEurLow)}–${euroHero(offer.annualEurHigh)}`
              : ""}
            . Previsione, non prezzo bloccato.
          </dd>
        </div>
      ) : null}
      {offer.url ? (
        <div className="sm:col-span-2">
          <dt className="text-neutral-500">Scheda</dt>
          <dd>
            <a className="underline" href={offer.url} target="_blank" rel="noreferrer">
              {offer.offerCode ?? "Offerta"}
            </a>
          </dd>
        </div>
      ) : offer.offerCode ? (
        <div>
          <dt className="text-neutral-500">Codice</dt>
          <dd className="font-mono text-xs">{offer.offerCode}</dd>
        </div>
      ) : null}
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
  onSubmit,
}: {
  draft: AnnoLuceInput;
  setDraft: (next: AnnoLuceInput) => void;
  useMonthly: boolean;
  setUseMonthly: (value: boolean) => void;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
}) {
  const monthly = Array.from({ length: 12 }, (_, index) => {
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
        Usa 12 kWh mensili
      </label>
      {useMonthly ? (
        <div className="grid grid-cols-3 gap-2 sm:col-span-2 sm:grid-cols-6">
          {monthly.map((value, index) => (
            <label key={index} className="text-xs text-neutral-500">
              M{index + 1}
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
