import { currentOfferHasManualPrices } from "@/lib/anno-luce/current-offer";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import {
  ANNO_LUCE_DEFAULT_COMPARED,
  maxOffersForInput,
  normalizeOfferCode,
  normalizeOfferCodes,
  parseHorizonMonths,
  yearlyConsumptionKwh,
} from "@/lib/anno-luce/selection";
import type {
  AnnoLuceForecast,
  AnnoLuceInput,
  AnnoLuceOfferBundle,
} from "@/lib/anno-luce/types";
import { buildWindowMonths, resolveActivation } from "@/lib/anno-luce/window";
import { offerteReadClient } from "@/lib/offerte/db";
import { loadPunForwardBlend } from "@/lib/offerte/forward";
import { kernelFromRow, type OfferKernel } from "@/lib/offerte/kernel";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { loadParametriMap, regulatedStack } from "@/lib/offerte/regulated";
import { searchOfferte, type OfferteSearchHit, type OfferteSearchQuery } from "@/lib/offerte/search";
import { loadLatestPunShape } from "@/lib/offerte/shape";
import type { ScontoInput } from "@/lib/offerte/sconto";

const SEARCH_LIMIT = 20;

function queryFor(
  input: AnnoLuceInput,
  annualKwh: number,
  powerKw: number,
  calendarShares: number[],
  fascia: { f1: number; f2: number; f3: number },
  extra: Partial<OfferteSearchQuery> = {},
): OfferteSearchQuery {
  const cap = (input.cap ?? "").replace(/\D/g, "");
  const nationalOnly = cap.length !== 5;
  const business = input.customer_type === "business";
  return {
    cap: nationalOnly ? "" : cap,
    soloNazionali: nationalOnly ? true : undefined,
    cliente: business ? "non domestico" : "domestico",
    mercato: input.market === "free" ? "ml" : input.market === "placet" ? "placet" : "tutti",
    prezzo:
      input.price_type === "fixed"
        ? "prezzo fisso"
        : input.price_type === "variable"
          ? "prezzo variabile"
          : "tutti",
    fascia: input.band_structure && input.band_structure !== "any" ? input.band_structure : "tutti",
    consumoKwh: annualKwh,
    potenzaKw: powerKw,
    residente: business ? true : input.resident !== false,
    profilo: "standard",
    shareF1: fascia.f1,
    shareF2: fascia.f2,
    shareF3: fascia.f3,
    monthShares: calendarShares,
    verde: input.green_only === true ? true : undefined,
    offset: 0,
    limit: SEARCH_LIMIT,
    ...extra,
  };
}

async function loadKernelByCode(codOfferta: string): Promise<OfferKernel | null> {
  const { data, error } = await offerteReadClient()
    .from("po_offer_kernel")
    .select("*")
    .eq("cod_offerta", codOfferta)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return kernelFromRow(data as Record<string, unknown>);
}

async function loadSconti(kernel: OfferKernel): Promise<ScontoInput[]> {
  if (kernel.source !== "ml") return [];
  const { data, error } = await offerteReadClient()
    .from("kwb_sconti_v")
    .select(
      "offer_id, nome, descrizione, valore, unita_misura, tipologia_prezzo, validita, condizione_applicazione, descrizione_condizione, iva_sconto, norm",
    )
    .eq("offer_id", kernel.offerId);
  if (error) throw new Error(error.message);
  return (data ?? []) as ScontoInput[];
}

async function loadHighlights(codOfferta: string): Promise<string[]> {
  try {
    const { data, error } = await offerteReadClient()
      .from("kwb_offer_highlights_v")
      .select("highlights")
      .eq("cod_offerta", codOfferta)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Array.isArray(data?.highlights) ? (data.highlights as string[]) : [];
  } catch {
    return [];
  }
}

async function loadOfferListing(codOfferta: string): Promise<{
  name: string;
  seller: string | null;
  url: string | null;
  active: boolean;
} | null> {
  const client = offerteReadClient();
  const code = codOfferta.trim();
  const pick = async (table: string) => {
    const { data, error } = await client
      .from(table)
      .select("nome_offerta, denominazione, url_offerta, is_current, is_listed, valid_from, valid_to")
      .eq("cod_offerta", code)
      .order("is_current", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as Record<string, unknown> | null;
  };
  const row = (await pick("po_ml_offerte_e")) ?? (await pick("po_placet_offerte_e"));
  if (!row) return null;
  const today = new Date().toISOString().slice(0, 10);
  const active =
    row.is_current === true &&
    row.is_listed === true &&
    String(row.valid_from ?? "") <= today &&
    String(row.valid_to ?? "9999-12-31") >= today;
  return {
    name: String(row.nome_offerta ?? "").trim() || code,
    seller: String(row.denominazione ?? "").trim() || null,
    url: String(row.url_offerta ?? "").trim() || null,
    active,
  };
}

async function bundleFromHit(
  hit: OfferteSearchHit,
  role: AnnoLuceOfferBundle["role"],
): Promise<AnnoLuceOfferBundle | null> {
  const kernel = await loadKernelByCode(hit.codOfferta);
  if (!kernel) return null;
  const [sconti, highlights] = await Promise.all([loadSconti(kernel), loadHighlights(hit.codOfferta)]);
  const discountNotes = (hit.dettaglio.sconti ?? [])
    .filter((sconto) => sconto.conteggiato)
    .slice(0, 3)
    .map((sconto) => sconto.nome);
  return {
    kernel,
    sconti,
    name: hit.nome,
    seller: hit.venditore,
    url: hit.urlOfferta,
    highlights,
    discountNotes,
    role,
  };
}

async function bundleFromCode(
  codOfferta: string,
  role: AnnoLuceOfferBundle["role"],
): Promise<AnnoLuceOfferBundle | null> {
  const code = codOfferta.trim();
  const kernel = await loadKernelByCode(code);
  const listing = await loadOfferListing(code);
  if (!kernel) {
    if (!listing) {
      throw new Error(`Codice offerta ${code} non trovato.`);
    }
    return {
      kernel: {
        source: "ml",
        offerId: 0,
        codOfferta: code,
        cliente: null,
        variabile: false,
        plan: null,
        idxPrezzo: null,
        coefficiente: null,
        needsForward: false,
        eurYearFixed: 0,
        eurKwYear: 0,
        spreadF0: null,
        spreadF1: null,
        spreadF2: null,
        spreadF3: null,
        spreadF23: null,
        energyFissoF0: null,
        energyFissoF1: null,
        energyFissoF2: null,
        energyFissoF3: null,
        energyFissoF23: null,
        punCoeff: 1,
        applyLambdaOnForward: false,
        scontoEurYear: 0,
        scontoEurKwh: 0,
        scontoEurKw: 0,
        scontoIva: null,
        dispacciamentoEurKwh: 0,
      },
      name: listing.name,
      seller: listing.seller,
      url: listing.url,
      highlights: [],
      role,
      unavailable: true,
      unavailableReason: "Questa offerta non è più sul mercato e non può essere ricalcolata.",
      priced: false,
    };
  }
  const [sconti, highlights] = await Promise.all([loadSconti(kernel), loadHighlights(kernel.codOfferta)]);
  const unavailable = role !== "current" && listing != null && !listing.active;
  return {
    kernel,
    sconti,
    name: listing?.name ?? kernel.codOfferta,
    seller: listing?.seller ?? null,
    url: listing?.url ?? null,
    highlights,
    role,
    unavailable,
    unavailableReason: unavailable ? "Questa offerta non è più sul mercato." : null,
    priced: true,
  };
}

async function comparedBundlesFor(
  input: AnnoLuceInput,
  searchHits: OfferteSearchHit[],
): Promise<AnnoLuceOfferBundle[]> {
  const currentCode = normalizeOfferCode(input.current_offer?.offer_code);
  const limit = maxOffersForInput(input);
  const priced = searchHits.filter((hit) => hit.annualEur != null && normalizeOfferCode(hit.codOfferta) !== currentCode);
  const defaultCodes = priced
    .slice(0, Math.min(ANNO_LUCE_DEFAULT_COMPARED, limit))
    .map((hit) => normalizeOfferCode(hit.codOfferta)!)
    .filter(Boolean);

  let codes =
    input.offer_selection === "listed"
      ? normalizeOfferCodes(input.compared_offer_codes).filter((code) => code !== currentCode)
      : defaultCodes;
  if (input.add_offer_codes?.length || input.remove_offer_codes?.length) {
    if (input.offer_selection !== "listed") codes = [...defaultCodes];
    for (const code of normalizeOfferCodes(input.add_offer_codes)) {
      if (code !== currentCode && !codes.includes(code)) codes.push(code);
    }
    const remove = new Set(normalizeOfferCodes(input.remove_offer_codes));
    codes = codes.filter((code) => !remove.has(code));
  }

  const chosen = normalizeOfferCode(input.chosen_offer_code);
  const removedChosen = new Set(normalizeOfferCodes(input.remove_offer_codes));
  if (
    chosen &&
    chosen !== currentCode &&
    input.chosen_offer_code?.trim().toLowerCase() !== "current" &&
    !codes.includes(chosen) &&
    !removedChosen.has(chosen)
  ) {
    codes.push(chosen);
  }
  if (codes.length > limit) {
    throw new Error("Si possono confrontare al massimo 10 offerte in totale.");
  }

  const byCode = new Map(searchHits.map((hit) => [normalizeOfferCode(hit.codOfferta), hit]));
  const bundles = await Promise.all(
    codes.map(async (code) => {
      const hit = byCode.get(code);
      if (hit && input.offer_selection !== "listed" && !input.add_offer_codes?.length) {
        return bundleFromHit(hit, "compared");
      }
      return bundleFromCode(code, "compared");
    }),
  );
  return bundles.filter((bundle): bundle is AnnoLuceOfferBundle => Boolean(bundle));
}

export async function runAnnoLuceForecast(
  input: AnnoLuceInput,
  now = new Date(),
): Promise<AnnoLuceForecast> {
  const customerType = input.customer_type === "business" ? "business" : "household";
  const horizonMonths = parseHorizonMonths(input.horizon_months);
  const activation = resolveActivation({
    now,
    startMonth: input.start_month,
    customerType,
  });
  const window = buildWindowMonths(activation.startMonth, horizonMonths);
  const householdProfile = parseHouseholdProfile(input.household_profile);
  const consumption = distributeConsumption({
    window,
    annualKwh: input.annual_consumption_kwh,
    monthlyKwh: input.monthly_kwh,
    householdProfile,
    consumptionByBand: input.consumption_by_band,
  });
  const yearlyKwhCheck =
    input.annual_consumption_kwh ?? yearlyConsumptionKwh(consumption.annualKwh, horizonMonths);
  if (yearlyKwhCheck < 500 || yearlyKwhCheck > 20000) {
    throw new Error("Il consumo annuo deve essere tra 500 e 20.000 kWh.");
  }
  const powerKw = clampPotenzaKw(
    input.contracted_power_kw ?? (customerType === "business" ? 6 : 3),
    customerType === "business" ? "non domestico" : "domestico",
  );
  const resident = customerType === "household" && input.resident !== false;
  const yearKwh =
    consumption.kwhByMonth.slice(0, Math.min(12, consumption.kwhByMonth.length)).reduce((sum, value) => sum + value, 0) ||
    consumption.annualKwh;

  const [params, forward, shape] = await Promise.all([
    loadParametriMap(),
    loadPunForwardBlend(`${activation.startMonth}-01`),
    loadLatestPunShape(),
  ]);
  const regulated = regulatedStack(params, {
    cliente: customerType === "business" ? "non domestico" : "domestico",
    residente: resident,
    potenzaKw: powerKw,
  });

  const search = await searchOfferte(
    queryFor(input, yearKwh, powerKw, consumption.calendarShares, consumption.fasciaShares),
  );
  const comparedBundles = await comparedBundlesFor(input, search.hits);
  const comparedPriced = comparedBundles;
  const bestFixed =
    comparedPriced.find((bundle) => !bundle.kernel.variabile && !bundle.unavailable) ??
    comparedPriced.find((bundle) => !bundle.kernel.variabile) ??
    null;
  const bestVariable =
    comparedPriced.find((bundle) => bundle.kernel.variabile && !bundle.unavailable) ??
    comparedPriced.find((bundle) => bundle.kernel.variabile) ??
    null;

  let currentBundle: AnnoLuceOfferBundle | null = null;
  const currentCode = input.current_offer?.offer_code?.trim();
  const manualCurrent = currentOfferHasManualPrices(input.current_offer);
  if (currentCode) {
    try {
      currentBundle = await bundleFromCode(currentCode, "current");
    } catch {
      currentBundle = null;
    }
    if ((!currentBundle || currentBundle.priced === false) && manualCurrent) {
      currentBundle = null;
    } else if (!currentBundle || currentBundle.priced === false) {
      throw new Error(`Codice offerta attuale ${currentCode} non trovato tra le offerte attive.`);
    } else {
      currentBundle = { ...currentBundle, unavailable: false, unavailableReason: null };
    }
  }

  const forecast = buildAnnoLuceForecast({
    input: { ...input, horizon_months: horizonMonths },
    now,
    regulated,
    forward,
    shape,
    currentBundle,
    bestFixed: bestFixed ? { ...bestFixed, role: "best_fixed" } : null,
    bestVariable: bestVariable ? { ...bestVariable, role: "best_variable" } : null,
    comparedBundles,
  });

  return forecast;
}
