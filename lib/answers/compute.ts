import { romeToday } from "@/lib/day-ahead-query";
import { addCalendarDays } from "@/lib/entsoe";
import { readDayAheadHistory, readDayAheadPrices } from "@/lib/mcp/prices";
import { readBestElectricityOffers, type BestOffersOutput } from "@/lib/mcp/offers";
import { OFFERTE_SEARCH_PAGE_SIZE } from "@/lib/offerte/public-types";
import { priceLabel } from "@/lib/answers/labels";
import {
  ANSWER_QUESTIONS,
  decimal,
  euro,
  italianDate,
  italianDayDate,
  type AnswerProfile,
  type AnswerQuestion,
  type AnswerSlug,
} from "@/lib/answers/questions";
import type { AnswerOffer, AnswerRow, PriceWindow } from "@/lib/answers/types";

type EngineOffer = BestOffersOutput["offers"][number];

/** Safety stop for the paging loop (the free market has ~1,700 offers, 40 per page). */
const MAX_PAGES = 120;

function offerOf(o: EngineOffer, compareUrl: string | null): AnswerOffer {
  const months = o.conditions_duration_months ?? null;
  return {
    rank: o.rank,
    offer_code: o.offer_code,
    name: o.name,
    seller: o.seller,
    price_type: o.price_type,
    band_structure: o.band_structure,
    price_label: priceLabel({
      price_type: o.price_type,
      band_structure: o.band_structure,
      conditions_duration_months: months,
      conditions_duration_label: o.conditions_duration_label ?? null,
    }),
    annual_eur: o.annual_eur,
    annual_eur_incl_vat: o.annual_eur_incl_vat,
    monthly_eur: o.monthly_eur,
    annual_eur_with_gas: o.annual_eur_with_gas ?? null,
    with_gas_note: o.with_gas_note ?? null,
    conditions_duration_months: months,
    conditions_duration_label: o.conditions_duration_label ?? null,
    seller_offer_url: o.links.seller_offer_url,
    compare_url: compareUrl,
  };
}

function engineInput(p: AnswerProfile) {
  return {
    cap: p.cap,
    annual_consumption_kwh: p.annual_consumption_kwh,
    contracted_power_kw: p.contracted_power_kw,
    customer_type: p.customer_type,
    market: p.market,
    ...(p.customer_type === "household" ? { resident: p.resident } : {}),
  };
}

/**
 * The whole free-market ranking for one profile, page by page, through the same engine as
 * find_best_electricity_offers (same costs, discounts and order as the MCP tool and the site).
 */
async function rankFreeMarket(p: AnswerProfile) {
  const input = engineInput(p);
  const first = await readBestElectricityOffers(input, { limit: OFFERTE_SEARCH_PAGE_SIZE, offset: 0, enrich: false });
  if (first.invalid || !first.output.available) {
    throw new Error("offer search failed (" + p.key + "): " + (first.output.error ?? "unknown"));
  }
  const meta = first.output;
  const offers: EngineOffer[] = [...meta.offers];
  for (let page = 1; page < MAX_PAGES && page * OFFERTE_SEARCH_PAGE_SIZE < meta.total_matched; page++) {
    const next = await readBestElectricityOffers(input, {
      limit: OFFERTE_SEARCH_PAGE_SIZE,
      offset: page * OFFERTE_SEARCH_PAGE_SIZE,
      enrich: false,
    });
    if (next.output.offers.length === 0) break;
    offers.push(...next.output.offers);
  }
  return { meta, offers };
}

async function dayAheadContext() {
  try {
    const { output } = await readDayAheadHistory({ region: "Lombardia", tariff: "monoraria", days: 30 });
    if (!output.available || !output.window) return null;
    const last7 = output.points.slice(-7);
    const avg7 = last7.length
      ? Math.round((last7.reduce((sum, p) => sum + p.avg_cent_per_kwh, 0) / last7.length) * 100) / 100
      : null;
    return {
      zone: output.zone,
      zone_name: output.zone_name,
      from: output.from,
      to: output.to,
      days: output.days_returned,
      avg_30d_cent_per_kwh: output.window.avg_cent_per_kwh,
      avg_7d_cent_per_kwh: avg7,
      source: output.source,
      note: "Prezzo all'ingrosso day-ahead della zona Nord (media giornaliera), non il PUN e non la bolletta.",
    };
  } catch (error) {
    console.error("answers day-ahead context", error instanceof Error ? error.message : error);
    return null;
  }
}

function paramsOf(p: AnswerProfile) {
  return {
    profile: p.key,
    cap: p.cap,
    annual_consumption_kwh: p.annual_consumption_kwh,
    contracted_power_kw: p.contracted_power_kw,
    resident: p.customer_type === "business" ? null : p.resident,
    customer_type: p.customer_type,
    market: p.market,
    price_type: "any",
    band_structure: "any",
    green_only: false,
    vat: p.customer_type === "business" ? "excluded" : "included",
    engine: "find_best_electricity_offers",
  };
}

function sourceNoteOf(p: AnswerProfile, meta: BestOffersOutput) {
  const pun = meta.pun_assumption?.eur_per_kwh ?? null;
  const business = p.customer_type === "business";
  const who = business
    ? "una piccola attività (uso non domestico in bassa tensione, CAP " + p.cap + ", " + euro(p.annual_consumption_kwh) + " kWh/anno, " + decimal(p.contracted_power_kw, p.contracted_power_kw % 1 ? 1 : 0) + " kW)"
    : p.text + ", CAP " + p.cap + ", " + (p.resident ? "residente" : "non residente");
  return (
    "Portale Offerte (open data ARERA / Acquirente Unico)" +
    (meta.as_of.offers ? ", offerte del " + italianDate(meta.as_of.offers) : "") +
    ". Stima kilowatt e banane della spesa annua dei primi 12 mesi, " +
    (business ? "IVA esclusa (IVA 22% a parte)" : "IVA inclusa") +
    ", per " + who + ", mercato libero, sconti facili inclusi (domiciliazione, bolletta web). Offerte variabili con PUN futuro stimato " +
    (pun != null ? decimal(pun) + " €/kWh" : "n/d") +
    (meta.as_of.pun ? " (forward del " + italianDate(meta.as_of.pun) + ")" : "") +
    "."
  );
}

function rankLabel(rank: number) {
  return rank + "ª";
}

type Ranked = Awaited<ReturnType<typeof rankFreeMarket>>;

function offersAnswer(q: AnswerQuestion, ranked: Ranked, date: string, computedAt: string, context: Awaited<ReturnType<typeof dayAheadContext>>): AnswerRow {
  const day = italianDate(date);
  const { meta, offers } = ranked;
  const p = q.profile;
  const business = p.customer_type === "business";
  const compareUrl = meta.page_url;
  const total = meta.total_matched;
  const pun = meta.pun_assumption?.eur_per_kwh ?? null;
  const punText = pun != null ? decimal(pun) + " €/kWh" : "n/d";
  const asOf = { offers: meta.as_of.offers, regulated: meta.as_of.regulated, pun: meta.as_of.pun };
  const best = offers[0] ?? null;
  const row = (result: Record<string, unknown>, text: string): AnswerRow => ({
    question_slug: q.slug,
    answer_date: date,
    params: paramsOf(p),
    result: {
      ...result,
      total_matched: total,
      as_of: asOf,
      pun_assumption_eur_kwh: pun,
      vat: business ? "excluded" : "included",
      profile_text: p.text,
    },
    answer_text: text,
    source_note: sourceNoteOf(p, meta),
    computed_at: computedAt,
  });
  if (!best) {
    return row({ available: false }, "Oggi " + day + " non ci sono offerte del mercato libero calcolabili per " + p.text + " nei dati del Portale Offerte.");
  }
  const vat = business ? "IVA esclusa" : "IVA inclusa";

  if (q.kind === "cheapest") {
    const top = offers.slice(0, 5).map((o) => offerOf(o, compareUrl));
    const last = top[top.length - 1];
    const text =
      "Oggi " + day + " l'offerta luce più conveniente per " + p.text + " è «" + best.name + "» di " + best.seller +
      ", a " + euro(best.annual_eur) + " €/anno " + vat +
      (business
        ? " (" + euro(best.annual_eur_incl_vat) + " € con IVA 22%, circa " + euro(best.monthly_eur) + " €/mese IVA esclusa)."
        : " (circa " + euro(best.monthly_eur) + " €/mese).") +
      (top.length > 1
        ? " Le prime " + top.length + " del mercato libero stanno tra " + euro(top[0].annual_eur) + " e " + euro(last.annual_eur) +
          " €/anno" + (business ? " IVA esclusa" : "") + ", su " + euro(total) + " offerte" + (business ? " per utenze non domestiche" : "") + " confrontate."
        : "");
    return row({ available: true, headline_eur: best.annual_eur, top }, text);
  }

  if (q.kind === "fixed-variable") {
    const fixed = offers.find((o) => o.price_type === "fixed") ?? null;
    const variable = offers.find((o) => o.price_type === "variable") ?? null;
    const counts = {
      fixed: offers.filter((o) => o.price_type === "fixed").length,
      variable: offers.filter((o) => o.price_type === "variable").length,
    };
    let text: string;
    let cheaper: "fixed" | "variable" | "equal" | null = null;
    let difference: number | null = null;
    if (fixed && variable) {
      difference = Math.round(Math.abs(fixed.annual_eur - variable.annual_eur) * 100) / 100;
      cheaper = difference < 1 ? "equal" : fixed.annual_eur < variable.annual_eur ? "fixed" : "variable";
      const head =
        "Oggi " + day + ", per " + p.text + ", la migliore offerta a prezzo fisso costa " + euro(fixed.annual_eur) +
        " €/anno («" + fixed.name + "», " + fixed.seller + ") e la migliore a prezzo variabile " + euro(variable.annual_eur) +
        " €/anno («" + variable.name + "», " + variable.seller + ")";
      text =
        cheaper === "equal"
          ? head + ": costano praticamente uguale."
          : head + ": nella nostra stima il " + (cheaper === "fixed" ? "fisso" : "variabile") + " costa " + euro(difference) + " € l'anno in meno.";
      text +=
        " La stima delle variabili usa un PUN futuro di " + punText +
        ": se il PUN cambia, cambia il costo del variabile, mentre il fisso resta bloccato per la durata delle condizioni.";
    } else {
      const only1 = fixed ?? variable!;
      text =
        "Oggi " + day + " per " + p.text + " ci sono solo offerte a prezzo " + (fixed ? "fisso" : "variabile") +
        " calcolabili: la migliore è «" + only1.name + "» di " + only1.seller + " a " + euro(only1.annual_eur) + " €/anno.";
    }
    return row(
      {
        available: true,
        headline_eur: difference,
        best_fixed: fixed ? offerOf(fixed, compareUrl) : null,
        best_variable: variable ? offerOf(variable, compareUrl) : null,
        cheaper,
        difference_eur: difference,
        counts,
        day_ahead: context,
      },
      text,
    );
  }

  // supplier
  const sup = q.supplier!;
  const label = sup.label;
  const mine = offers.filter((o) => sup.match.test(o.seller));
  const top = mine[0] ?? null;
  if (!top) {
    return row(
      { available: true, supplier: label, supplier_note: sup.note ?? null, supplier_offers: 0, best_supplier_offer: null, market_best: offerOf(best, compareUrl) },
      "Oggi " + day + " non risultano offerte luce " + label + " del mercato libero per " + p.text + " (CAP " + p.cap + ") nei dati del Portale Offerte.",
    );
  }
  const difference = Math.round((top.annual_eur - best.annual_eur) * 100) / 100;
  const withGas =
    mine
      .filter((o) => o.annual_eur_with_gas != null && o.annual_eur_with_gas < o.annual_eur)
      .sort((a, b) => a.annual_eur_with_gas! - b.annual_eur_with_gas!)[0] ?? null;
  let text =
    "Oggi " + day + " la migliore offerta luce " + label + " per " + p.text + " è «" + top.name + "», a " +
    euro(top.annual_eur) + " €/anno " + vat;
  if (top.rank === 1) {
    text += ": è anche la più conveniente del mercato libero (1ª su " + euro(total) + " offerte).";
  } else {
    text +=
      ": è " + rankLabel(top.rank) + " su " + euro(total) + " offerte del mercato libero e costa " + euro(difference) +
      " € l'anno in più della più conveniente («" + best.name + "» di " + best.seller + ", " + euro(best.annual_eur) + " €/anno).";
    const pct = best.annual_eur > 0 ? difference / best.annual_eur : 0;
    if (top.rank <= 10 || pct <= 0.05) text += " È tra le offerte più convenienti di oggi.";
    else text += " Per questo profilo oggi ci sono offerte più convenienti.";
  }
  if (withGas) {
    const gasEur = withGas.annual_eur_with_gas!;
    const same = withGas.offer_code === top.offer_code;
    if (gasEur < top.annual_eur) {
      text +=
        " Con anche il gas " + label + ", grazie agli sconti dual fuel, la luce" +
        (same ? "" : " con «" + withGas.name + "»") +
        " scende a " + euro(gasEur) + " €/anno (prezzo «con gas», non usato nella classifica).";
    } else {
      text +=
        " Con anche il gas " + label + " il prezzo luce più basso con gli sconti dual fuel è " + euro(gasEur) +
        " €/anno («" + withGas.name + "»), comunque più di «" + top.name + "».";
    }
  }
  return row(
    {
      available: true,
      headline_eur: top.annual_eur,
      supplier: label,
      supplier_note: sup.note ?? null,
      supplier_offers: mine.length,
      supplier_rank: top.rank,
      difference_eur: difference,
      best_supplier_offer: offerOf(top, compareUrl),
      best_with_gas: withGas ? offerOf(withGas, compareUrl) : null,
      supplier_top: mine.slice(0, 5).map((o) => offerOf(o, compareUrl)),
      market_best: offerOf(best, compareUrl),
    },
    text,
  );
}

function clock(hour: number) {
  return String(hour).padStart(2, "0") + ":00";
}

/** Non-overlapping windows of 'len' hours, cheapest (or dearest) first. */
function pickWindows(hours: { hour_index: number; cent_per_kwh: number }[], len: number, count: number, dearest: boolean): PriceWindow[] {
  const candidates: { start: number; avg: number }[] = [];
  for (let i = 0; i + len <= hours.length; i++) {
    const slice = hours.slice(i, i + len);
    candidates.push({ start: i, avg: slice.reduce((s, h) => s + h.cent_per_kwh, 0) / len });
  }
  candidates.sort((a, b) => (dearest ? b.avg - a.avg : a.avg - b.avg) || a.start - b.start);
  const taken: number[] = [];
  const out: PriceWindow[] = [];
  for (const c of candidates) {
    if (out.length >= count) break;
    if (taken.some((t) => Math.abs(t - c.start) < len)) continue;
    taken.push(c.start);
    out.push({
      from_local: clock(hours[c.start].hour_index),
      to_local: clock(hours[c.start].hour_index + len),
      avg_cent_per_kwh: Math.round(c.avg * 100) / 100,
    });
  }
  return out;
}

function windowText(w: PriceWindow) {
  return w.from_local + "–" + w.to_local;
}

/**
 * "Quando conviene usare la lavatrice domani?": from tomorrow's stored day-ahead prices, zone Nord
 * (Lombardia, the MCP default). Returns null when tomorrow's prices are not stored yet: never a fake date.
 */
async function washerAnswer(q: AnswerQuestion, date: string, computedAt: string): Promise<AnswerRow | null> {
  const tomorrow = addCalendarDays(date, 1);
  const [dyn, fasce, bior] = await Promise.all([
    readDayAheadPrices({ region: "Lombardia", tariff: "dinamica", date: tomorrow }),
    readDayAheadPrices({ region: "Lombardia", tariff: "fasce", date: tomorrow }),
    readDayAheadPrices({ region: "Lombardia", tariff: "bioraria", date: tomorrow }),
  ]);
  const out = dyn.output;
  if (dyn.invalid || !out.available || out.delivery_date !== tomorrow || out.hours.length < 20) return null;
  const hours = out.hours;
  const cheap = pickWindows(hours, 2, 3, false);
  const dear = pickWindows(hours, 2, 2, true);
  const cheap3 = pickWindows(hours, 3, 1, false)[0] ?? null;
  const avg = out.wholesale?.avg_cent_per_kwh ?? null;
  const bands = [...(fasce.output.available ? fasce.output.bands : []), ...(bior.output.available ? bior.output.bands.filter((b) => b.id === "F23") : [])]
    .filter((b) => b.cent_per_kwh != null)
    .map((b) => ({ id: b.id, label: b.label, hours_local: b.hours_local, cent_per_kwh: b.cent_per_kwh as number }));
  const cheapestBand = bands.filter((b) => b.id !== "F23").sort((a, b) => a.cent_per_kwh - b.cent_per_kwh)[0] ?? null;
  const day = italianDayDate(tomorrow);
  let text =
    "Per domani, " + day + ", in zona Nord le 2 ore più economiche per la lavatrice sono " + windowText(cheap[0]) +
    " (in media " + decimal(cheap[0].avg_cent_per_kwh, 1) + " c€/kWh all'ingrosso)" +
    (cheap.length > 1 ? ", poi " + cheap.slice(1).map(windowText).join(" e ") : "") +
    "; le più care sono " + dear.map((w) => windowText(w) + " (" + decimal(w.avg_cent_per_kwh, 1) + " c€/kWh)").join(" e ") + ".";
  if (cheapestBand) {
    text +=
      " Con la bioraria o la tariffa a fasce conta la fascia: domani la più economica all'ingrosso è " + cheapestBand.label +
      " (" + decimal(cheapestBand.cent_per_kwh, 1) + " c€/kWh).";
  }
  return {
    question_slug: q.slug,
    answer_date: date,
    params: { zone: out.zone, region: "Lombardia", delivery_date: tomorrow, window_hours: 2, engine: "get_day_ahead_prices" },
    result: {
      available: true,
      delivery_date: tomorrow,
      zone: out.zone,
      zone_name: out.zone_name,
      avg_cent_per_kwh: avg,
      cheapest_windows: cheap,
      dearest_windows: dear,
      cheapest_3h_window: cheap3,
      bands,
      hours: hours.map((h) => ({ hour: h.label, cent_per_kwh: h.cent_per_kwh })),
      as_of: out.as_of,
      fetched_at: out.fetched_at,
    },
    answer_text: text,
    source_note:
      "Prezzi day-ahead all'ingrosso della zona Nord (regione predefinita Lombardia) per il " + italianDate(tomorrow) +
      ", fonte " + out.source + ", pubblicati il giorno prima verso le 13. Finestre di 2 ore consecutive con la media oraria più bassa e più alta. Sono prezzi all'ingrosso, non la bolletta: contano per chi ha un'offerta variabile oraria (dinamica); con la bioraria o a fasce conta la fascia.",
    computed_at: computedAt,
  };
}

export type ComputedAnswers = { date: string; rows: AnswerRow[]; skipped: { slug: AnswerSlug; reason: string }[]; ms: number };

/** Computes the requested answers for today (Europe/Rome). Pure: the caller stores them. */
export async function computeAnswers(only?: readonly AnswerSlug[]): Promise<ComputedAnswers> {
  const started = Date.now();
  const date = romeToday();
  const computedAt = new Date().toISOString();
  const wanted = ANSWER_QUESTIONS.filter((q) => !only || only.includes(q.slug));
  const rankings = new Map<string, Promise<Ranked>>();
  const ranking = (p: AnswerProfile) => {
    if (!rankings.has(p.key)) rankings.set(p.key, rankFreeMarket(p));
    return rankings.get(p.key)!;
  };
  const needsContext = wanted.some((q) => q.kind === "fixed-variable");
  const context = needsContext ? await dayAheadContext() : null;
  const rows: AnswerRow[] = [];
  const skipped: ComputedAnswers["skipped"] = [];
  // Sequential per profile keeps memory and DB load low.
  for (const q of wanted) {
    if (q.kind === "washer") {
      const row = await washerAnswer(q, date, computedAt);
      if (row) rows.push(row);
      else skipped.push({ slug: q.slug, reason: "tomorrow's day-ahead prices are not stored yet" });
      continue;
    }
    rows.push(offersAnswer(q, await ranking(q.profile), date, computedAt, context));
  }
  return { date, rows, skipped, ms: Date.now() - started };
}
