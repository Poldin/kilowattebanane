import { comparedOfferState, prepareComparedOfferInput, storedComparedOfferFields } from "@/lib/anno-luce/compared-offers";
import { designatedCurrentId, syncCurrentOfferFromDesignation } from "@/lib/anno-luce/current-designation";
import { currentOfferHasManualPrices, currentOfferSconti, kernelFromCurrentOffer } from "@/lib/anno-luce/current-offer";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import {
  hasPublishedEarlyTerminationFee,
  hitPriceType,
  offerMeetsMarketConstraints,
  pickDefaultComparedCodes,
} from "@/lib/anno-luce/preferences";
import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import {
  maxOffersForInput,
  normalizeOfferCode,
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
import { compareOfferFacts } from "@/lib/offerte/metrics";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { loadParametriMap, regulatedStack } from "@/lib/offerte/regulated";
import {
  enrichScanHitsWithSconti,
  scanOffers,
  vendorLabel,
  type OfferteSearchHit,
  type OfferteSearchQuery,
  type ScannedOffer,
  type SearchDataset,
} from "@/lib/offerte/search";
import { loadLatestPunShape } from "@/lib/offerte/shape";
import type { ScontoInput } from "@/lib/offerte/sconto";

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
    ...extra,
  };
}

function rankScannedHits(hits: ScannedOffer[]) {
  return [...hits].sort((a, b) => {
    if (a.annualEur != null && b.annualEur != null && a.annualEur !== b.annualEur) {
      return a.annualEur - b.annualEur;
    }
    if (a.annualEur != null && b.annualEur == null) return -1;
    if (a.annualEur == null && b.annualEur != null) return 1;
    const byFacts = compareOfferFacts(a, b);
    if (byFacts !== 0) return byFacts;
    return a.nome.localeCompare(b.nome, "it");
  });
}

function feeIdsFromDataset(dataset: SearchDataset | null) {
  const published = new Set<number>();
  if (!dataset) return published;
  for (const [offerId, rows] of dataset.condizioniByOffer) {
    if (hasPublishedEarlyTerminationFee(rows.map((row) => row.tipologia))) published.add(offerId);
  }
  return published;
}

async function offerHasPublishedFee(offerId: number) {
  if (!(offerId > 0)) return false;
  const { data, error } = await offerteReadClient()
    .from("po_ml_e_condizioni")
    .select("tipologia")
    .eq("offer_id", offerId)
    .in("tipologia", ["05", "5"]);
  if (error) throw new Error(error.message);
  return hasPublishedEarlyTerminationFee((data ?? []).map((row) => String((row as { tipologia?: unknown }).tipologia ?? "")));
}

function factsFromHit(hit: ScannedOffer, feeIds: Set<number>) {
  return {
    priceType: hitPriceType(hit.tipoOfferta),
    conditionsDurationMonths: hit.durataMesi,
    publishedEarlyTerminationFee: hit.mlOfferId != null && feeIds.has(hit.mlOfferId),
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
  source: "ml" | "placet";
  offerId: number;
  conditionsDurationMonths: number | null;
} | null> {
  const client = offerteReadClient();
  const code = codOfferta.trim();
  const pick = async (table: string, columns: string) => {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .eq("cod_offerta", code)
      .order("is_current", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as Record<string, unknown> | null;
  };
  const ml = await pick(
    "po_ml_offerte_e",
    "id, nome_offerta, p_iva, url_sito_venditore, url_offerta, is_current, is_listed, valid_from, valid_to, durata",
  );
  const row =
    ml ??
    (await pick(
      "po_placet_offerte_e",
      "id, nome_offerta, denominazione, url_offerta, is_current, is_listed, valid_from, valid_to",
    ));
  if (!row) return null;
  const today = new Date().toISOString().slice(0, 10);
  const active =
    row.is_current === true &&
    row.is_listed === true &&
    String(row.valid_from ?? "") <= today &&
    String(row.valid_to ?? "9999-12-31") >= today;
  const source = ml ? "ml" : "placet";
  const rawDurata = typeof row.durata === "number" ? row.durata : row.durata == null ? null : Number(row.durata);
  const conditionsDurationMonths =
    source === "placet" ? 12 : rawDurata != null && Number.isFinite(rawDurata) && rawDurata > 0 ? rawDurata : null;
  const seller =
    source === "ml"
      ? vendorLabel(
          String(row.url_sito_venditore ?? "").trim() || null,
          String(row.p_iva ?? "").trim() || null,
        )
      : String(row.denominazione ?? "").trim() || null;
  return {
    name: String(row.nome_offerta ?? "").trim() || code,
    seller,
    url: String(row.url_offerta ?? "").trim() || null,
    active,
    source,
    offerId: Number(row.id) || 0,
    conditionsDurationMonths,
  };
}

async function bundleFromHit(
  hit: OfferteSearchHit,
  role: AnnoLuceOfferBundle["role"],
  feeIds: Set<number>,
): Promise<AnnoLuceOfferBundle | null> {
  const kernel = await loadKernelByCode(hit.codOfferta);
  if (!kernel) return null;
  const [sconti, highlights] = await Promise.all([loadSconti(kernel), loadHighlights(hit.codOfferta)]);
  const discountNotes = (hit.dettaglio.sconti ?? [])
    .filter((sconto) => sconto.conteggiato)
    .slice(0, 3)
    .map((sconto) => sconto.nome);
  const scanned = hit as ScannedOffer;
  return {
    kernel,
    sconti,
    name: hit.nome,
    seller: hit.venditore,
    url: hit.urlOfferta,
    highlights,
    discountNotes,
    role,
    conditionsDurationMonths: hit.durataMesi,
    publishedEarlyTerminationFee: scanned.mlOfferId != null && feeIds.has(scanned.mlOfferId),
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
  const [sconti, highlights, publishedFee] = await Promise.all([
    loadSconti(kernel),
    loadHighlights(kernel.codOfferta),
    listing?.source === "ml" ? offerHasPublishedFee(listing.offerId) : Promise.resolve(false),
  ]);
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
    conditionsDurationMonths: listing?.conditionsDurationMonths ?? null,
    publishedEarlyTerminationFee: publishedFee,
  };
}

async function comparedBundlesFor(
  input: AnnoLuceInput,
  searchHits: ScannedOffer[],
  feeIds: Set<number>,
  dataset: SearchDataset | null,
  profile: { consumoKwh: number; potenzaKw: number },
  window: ReturnType<typeof buildWindowMonths>,
): Promise<{ bundles: AnnoLuceOfferBundle[]; platformCodes: string[]; requestedPlatformCount: number }> {
  const currentCode = designatedCurrentId(input);
  const state = comparedOfferState(input);
  const excluded = new Set([
    ...state.excludedOfferCodes,
    ...state.agentOfferCodes,
    ...state.customOffers.map((offer) => offer.id ?? ""),
    currentCode ?? "",
  ]);
  const priced = searchHits.filter((hit) => {
    const code = normalizeOfferCode(hit.codOfferta);
    if (hit.annualEur == null || !code || excluded.has(code)) return false;
    return offerMeetsMarketConstraints(factsFromHit(hit, feeIds), input);
  });
  const platformCodes = pickDefaultComparedCodes(
    priced
      .map((hit) => ({
        code: normalizeOfferCode(hit.codOfferta)!,
        priceType: hitPriceType(hit.tipoOfferta),
        annualEur: hit.annualEur!,
      }))
      .filter((item) => item.code),
    input,
    maxOffersForInput(),
    state.platformOfferCount,
  );

  const selectedHits = platformCodes
    .map((code) => searchHits.find((hit) => normalizeOfferCode(hit.codOfferta) === code))
    .filter((hit): hit is ScannedOffer => Boolean(hit));
  const enriched = dataset ? enrichScanHitsWithSconti(selectedHits, dataset, profile) : selectedHits;
  const byCode = new Map(enriched.map((hit) => [normalizeOfferCode(hit.codOfferta), hit]));
  const platformBundles = (
    await Promise.all(
      platformCodes.map(async (code) => {
        const hit = byCode.get(code);
        const bundle = hit ? await bundleFromHit(hit, "compared", feeIds) : await bundleFromCode(code, "compared");
        return bundle ? { ...bundle, addedBy: "platform" as const } : null;
      }),
    )
  ).filter((bundle): bundle is NonNullable<typeof bundle> => bundle != null);

  const agentBundles = (
    await Promise.all(
      state.agentOfferCodes
        .filter((code) => code !== (currentCode ?? ""))
        .map(async (code) => {
        const bundle = await bundleFromCode(code, "compared");
        return bundle ? { ...bundle, addedBy: "agent" as const } : null;
      }),
    )
  ).filter((bundle): bundle is NonNullable<typeof bundle> => bundle != null);

  const customBundles: AnnoLuceOfferBundle[] = state.customOffers
    .filter((offer) => (offer.id ?? "") !== (currentCode ?? ""))
    .map((offer) => ({
    kernel: { ...kernelFromCurrentOffer(offer), codOfferta: offer.id ?? "CUSTOM" },
    sconti: currentOfferSconti(offer, window),
    name: offer.name,
    seller: offer.seller ?? null,
    url: null,
    highlights: [],
    discountNotes: offer.discount_eur ? ["Sconto indicato dall'agente"] : [],
    role: "compared",
    addedBy: "agent",
    custom: true,
    priced: true,
  }));

  return {
    bundles: [...platformBundles, ...agentBundles, ...customBundles],
    platformCodes,
    requestedPlatformCount: state.platformOfferCount,
  };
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

  const scan = await scanOffers(
    queryFor(input, yearKwh, powerKw, consumption.calendarShares, consumption.fasciaShares),
  );
  const rankedHits = rankScannedHits(scan.hits);
  const feeIds = feeIdsFromDataset(scan.dataset);
  const resolvedInput = syncCurrentOfferFromDesignation(prepareComparedOfferInput(input));
  const compared = await comparedBundlesFor(resolvedInput, rankedHits, feeIds, scan.dataset, {
    consumoKwh: yearKwh,
    potenzaKw: powerKw,
  }, window);
  const comparedBundles = compared.bundles;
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
  const currentId = designatedCurrentId(resolvedInput);
  const currentCustom = (resolvedInput.custom_offers ?? []).find((offer) => offer.id === currentId);
  const currentCode = currentCustom ? undefined : resolvedInput.current_offer?.offer_code?.trim() || currentId || undefined;
  const manualCurrent = currentOfferHasManualPrices(resolvedInput.current_offer);
  if (currentCustom) {
    currentBundle = {
      kernel: { ...kernelFromCurrentOffer(currentCustom), codOfferta: currentCustom.id ?? "CUSTOM" },
      sconti: currentOfferSconti(currentCustom, window),
      name: currentCustom.name,
      seller: currentCustom.seller ?? null,
      url: null,
      highlights: [],
      discountNotes: currentCustom.discount_eur ? ["Sconto indicato dall'agente"] : [],
      role: "current",
      addedBy: "agent",
      custom: true,
      priced: true,
    };
  } else if (currentCode && !currentCode.toUpperCase().startsWith("CUSTOM_")) {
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
    input: {
      ...resolvedInput,
      horizon_months: horizonMonths,
      ...storedComparedOfferFields(comparedOfferState(resolvedInput), compared.platformCodes),
    },
    now,
    regulated,
    forward,
    shape,
    currentBundle,
    bestFixed: bestFixed ? { ...bestFixed, role: "best_fixed" } : null,
    bestVariable: bestVariable ? { ...bestVariable, role: "best_variable" } : null,
    comparedBundles,
  });

  if (compared.platformCodes.length < compared.requestedPlatformCount) {
    forecast.caveats = [
      ...forecast.caveats,
      `La piattaforma ha trovato solo ${compared.platformCodes.length} suggerimenti, non ${compared.requestedPlatformCount}.`,
    ];
  }
  if (
    input.add_platform_offers != null &&
    compared.platformCodes.length < compared.requestedPlatformCount
  ) {
    throw new Error(
      `La piattaforma ha trovato solo ${compared.platformCodes.length} suggerimenti, non ${compared.requestedPlatformCount}.`,
    );
  }

  return forecast;
}
