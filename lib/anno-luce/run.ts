import { currentOfferReady } from "@/lib/anno-luce/current-offer";
import { buildAnnoLuceForecast } from "@/lib/anno-luce/engine";
import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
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

function isVariable(hit: OfferteSearchHit) {
  return hit.tipoOfferta.toLowerCase().includes("variabile");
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

async function bundleFromCode(codOfferta: string): Promise<AnnoLuceOfferBundle | null> {
  const kernel = await loadKernelByCode(codOfferta.trim());
  if (!kernel) return null;
  const [sconti, highlights] = await Promise.all([loadSconti(kernel), loadHighlights(kernel.codOfferta)]);
  return {
    kernel,
    sconti,
    name: kernel.codOfferta,
    seller: null,
    url: null,
    highlights,
    role: "current",
  };
}

export async function runAnnoLuceForecast(
  input: AnnoLuceInput,
  now = new Date(),
): Promise<AnnoLuceForecast> {
  const customerType = input.customer_type === "business" ? "business" : "household";
  const activation = resolveActivation({
    now,
    startMonth: input.start_month,
    customerType,
  });
  const window = buildWindowMonths(activation.startMonth);
  const householdProfile = parseHouseholdProfile(input.household_profile);
  const consumption = distributeConsumption({
    window,
    annualKwh: input.annual_consumption_kwh,
    monthlyKwh: input.monthly_kwh,
    householdProfile,
    consumptionByBand: input.consumption_by_band,
  });
  if (consumption.annualKwh < 500 || consumption.annualKwh > 20000) {
    throw new Error("Il consumo annuo deve essere tra 500 e 20.000 kWh.");
  }
  const powerKw = clampPotenzaKw(
    input.contracted_power_kw ?? (customerType === "business" ? 6 : 3),
    customerType === "business" ? "non domestico" : "domestico",
  );
  const resident = customerType === "household" && input.resident !== false;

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
    queryFor(input, consumption.annualKwh, powerKw, consumption.calendarShares, consumption.fasciaShares),
  );
  const priced = search.hits.filter((hit) => hit.annualEur != null);
  const bestFixedHit = priced.find((hit) => !isVariable(hit)) ?? null;
  const bestVariableHit = priced.find((hit) => isVariable(hit)) ?? null;

  // If the user asked for any price type, also search the other family so we can show both.
  let fixedHit = bestFixedHit;
  let variableHit = bestVariableHit;
  if (!fixedHit && input.price_type !== "fixed") {
    const fixedSearch = await searchOfferte(
      queryFor(input, consumption.annualKwh, powerKw, consumption.calendarShares, consumption.fasciaShares, {
        prezzo: "prezzo fisso",
        limit: 5,
      }),
    );
    fixedHit = fixedSearch.hits.find((hit) => hit.annualEur != null) ?? null;
  }
  if (!variableHit && input.price_type !== "variable") {
    const variableSearch = await searchOfferte(
      queryFor(input, consumption.annualKwh, powerKw, consumption.calendarShares, consumption.fasciaShares, {
        prezzo: "prezzo variabile",
        limit: 5,
      }),
    );
    variableHit = variableSearch.hits.find((hit) => hit.annualEur != null) ?? null;
  }

  const [bestFixed, bestVariable] = await Promise.all([
    fixedHit ? bundleFromHit(fixedHit, "best_fixed") : Promise.resolve(null),
    variableHit ? bundleFromHit(variableHit, "best_variable") : Promise.resolve(null),
  ]);

  let currentBundle: AnnoLuceOfferBundle | null = null;
  const currentCode = input.current_offer?.offer_code?.trim();
  if (currentCode) {
    currentBundle = await bundleFromCode(currentCode);
    if (!currentBundle && !currentOfferReady({ ...input.current_offer, offer_code: undefined })) {
      throw new Error(`Codice offerta attuale ${currentCode} non trovato tra le offerte attive.`);
    }
  }

  return buildAnnoLuceForecast({
    input,
    now,
    regulated,
    forward,
    shape,
    currentBundle,
    bestFixed,
    bestVariable,
  });
}
