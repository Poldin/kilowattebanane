import { romeToday } from "@/lib/day-ahead-query";
import { readDayAheadHistory } from "@/lib/mcp/prices";
import { readBestElectricityOffers, type BestOffersOutput } from "@/lib/mcp/offers";
import { OFFERTE_SEARCH_PAGE_SIZE } from "@/lib/offerte/public-types";
import {
  ANSWER_PROFILE,
  ANSWER_QUESTIONS,
  decimal,
  euro,
  italianDate,
  type AnswerQuestion,
  type AnswerSlug,
} from "@/lib/answers/questions";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";

type EngineOffer = BestOffersOutput["offers"][number];

/** Safety stop for the paging loop (the free market has ~1,700 offers, 40 per page). */
const MAX_PAGES = 120;

function offerOf(o: EngineOffer, compareUrl: string | null): AnswerOffer {
  return {
    rank: o.rank,
    offer_code: o.offer_code,
    name: o.name,
    seller: o.seller,
    price_type: o.price_type,
    band_structure: o.band_structure,
    annual_eur: o.annual_eur,
    monthly_eur: o.monthly_eur,
    annual_eur_with_gas: o.annual_eur_with_gas ?? null,
    with_gas_note: o.with_gas_note ?? null,
    conditions_duration_label: o.conditions_duration_label ?? null,
    seller_offer_url: o.links.seller_offer_url,
    compare_url: compareUrl,
  };
}

/**
 * The whole free-market ranking for the famiglia tipo, page by page, through the same engine as
 * find_best_electricity_offers (same costs, discounts and order as the MCP tool and the site).
 */
async function rankFreeMarket() {
  const input = { ...ANSWER_PROFILE };
  const first = await readBestElectricityOffers(input, { limit: OFFERTE_SEARCH_PAGE_SIZE, offset: 0, enrich: false });
  if (first.invalid || !first.output.available) {
    throw new Error("offer search failed: " + (first.output.error ?? "unknown"));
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

function profileText() {
  return "una famiglia tipo (2.700 kWh, 3 kW)";
}

function rankLabel(rank: number) {
  return rank + "ª";
}

export type ComputedAnswers = { date: string; rows: AnswerRow[]; ms: number };

/** Computes the four answers for today (Europe/Rome). Pure: the caller stores them. */
export async function computeAnswers(only?: readonly AnswerSlug[]): Promise<ComputedAnswers> {
  const started = Date.now();
  const date = romeToday();
  const day = italianDate(date);
  const { meta, offers } = await rankFreeMarket();
  const compareUrl = meta.page_url;
  const total = meta.total_matched;
  const pun = meta.pun_assumption?.eur_per_kwh ?? null;
  const computedAt = new Date().toISOString();
  const params = {
    ...ANSWER_PROFILE,
    price_type: "any",
    band_structure: "any",
    green_only: false,
    engine: "find_best_electricity_offers",
  };
  const asOf = { offers: meta.as_of.offers, regulated: meta.as_of.regulated, pun: meta.as_of.pun };
  const punText = pun != null ? decimal(pun) + " €/kWh" : "n/d";
  const sourceNote =
    "Portale Offerte (open data ARERA / Acquirente Unico)" +
    (asOf.offers ? ", offerte del " + italianDate(asOf.offers) : "") +
    ". Stima kilowatt e banane della spesa annua dei primi 12 mesi, IVA inclusa, per una famiglia tipo (CAP 30030, 2.700 kWh/anno, 3 kW, residente), mercato libero, sconti facili inclusi (domiciliazione, bolletta web). Offerte variabili con PUN futuro stimato " +
    punText +
    (asOf.pun ? " (forward del " + italianDate(asOf.pun) + ")" : "") +
    ".";
  const best = offers[0] ?? null;
  const rows: AnswerRow[] = [];
  const wanted = (slug: AnswerSlug) => !only || only.includes(slug);

  const row = (q: AnswerQuestion, result: Record<string, unknown>, text: string): AnswerRow => ({
    question_slug: q.slug,
    answer_date: date,
    params,
    result: { ...result, total_matched: total, as_of: asOf, pun_assumption_eur_kwh: pun },
    answer_text: text,
    source_note: sourceNote,
    computed_at: computedAt,
  });

  for (const q of ANSWER_QUESTIONS) {
    if (!wanted(q.slug)) continue;
    if (!best) {
      rows.push(row(q, { available: false }, "Oggi " + day + " non ci sono offerte del mercato libero calcolabili per " + profileText() + " nei dati del Portale Offerte."));
      continue;
    }
    if (q.slug === "offerta-luce-piu-conveniente-oggi") {
      const top = offers.slice(0, 5).map((o) => offerOf(o, compareUrl));
      const last = top[top.length - 1];
      const text =
        "Oggi " + day + " l'offerta luce più conveniente per " + profileText() + " è «" + best.name + "» di " + best.seller +
        ", a " + euro(best.annual_eur) + " €/anno IVA inclusa (circa " + euro(best.monthly_eur) + " €/mese)." +
        (top.length > 1 ? " Le prime " + top.length + " del mercato libero stanno tra " + euro(top[0].annual_eur) + " e " + euro(last.annual_eur) + " €/anno, su " + euro(total) + " offerte confrontate." : "");
      rows.push(row(q, { available: true, headline_eur: best.annual_eur, top }, text));
    } else if (q.slug === "luce-fisso-o-variabile") {
      const fixed = offers.find((o) => o.price_type === "fixed") ?? null;
      const variable = offers.find((o) => o.price_type === "variable") ?? null;
      const context = await dayAheadContext();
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
          "Oggi " + day + ", per " + profileText() + ", la migliore offerta a prezzo fisso costa " + euro(fixed.annual_eur) +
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
          "Oggi " + day + " per " + profileText() + " ci sono solo offerte a prezzo " + (fixed ? "fisso" : "variabile") +
          " calcolabili: la migliore è «" + only1.name + "» di " + only1.seller + " a " + euro(only1.annual_eur) + " €/anno.";
      }
      rows.push(
        row(
          q,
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
        ),
      );
    } else if (q.supplier) {
      const label = q.supplier.label;
      const mine = offers.filter((o) => q.supplier!.match.test(o.seller));
      const top = mine[0] ?? null;
      if (!top) {
        rows.push(
          row(
            q,
            { available: true, supplier: label, supplier_offers: 0, best_supplier_offer: null, market_best: offerOf(best, compareUrl) },
            "Oggi " + day + " non risultano offerte luce " + label + " del mercato libero per " + profileText() + " (CAP 30030) nei dati del Portale Offerte.",
          ),
        );
        continue;
      }
      const difference = Math.round((top.annual_eur - best.annual_eur) * 100) / 100;
      const withGas = mine
        .filter((o) => o.annual_eur_with_gas != null && o.annual_eur_with_gas < o.annual_eur)
        .sort((a, b) => a.annual_eur_with_gas! - b.annual_eur_with_gas!)[0] ?? null;
      let text =
        "Oggi " + day + " la migliore offerta luce " + label + " per " + profileText() + " è «" + top.name + "», a " +
        euro(top.annual_eur) + " €/anno IVA inclusa";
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
      rows.push(
        row(
          q,
          {
            available: true,
            headline_eur: top.annual_eur,
            supplier: label,
            supplier_offers: mine.length,
            supplier_rank: top.rank,
            difference_eur: difference,
            best_supplier_offer: offerOf(top, compareUrl),
            best_with_gas: withGas ? offerOf(withGas, compareUrl) : null,
            supplier_top: mine.slice(0, 5).map((o) => offerOf(o, compareUrl)),
            market_best: offerOf(best, compareUrl),
          },
          text,
        ),
      );
    }
  }
  return { date, rows, ms: Date.now() - started };
}
