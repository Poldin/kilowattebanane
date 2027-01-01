import type { NotificationDisplayItem } from "@/lib/anno-luce/notifications";
import type { AnnoLuceForecast, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import type { OfferteCompareProfile } from "@/lib/offerte/compare-profile";

/** Local screenshot fixtures. Development only, never on Vercel. */
export function annoLuceFixtureEnabled() {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.ANNO_LUCE_LOCAL_FIXTURE === "1" &&
    !process.env.VERCEL &&
    !process.env.VERCEL_ENV
  );
}

export const FIXTURE_FORECAST_A = "11111111-1111-4111-8111-111111111111";
export const FIXTURE_FORECAST_B = "22222222-2222-4222-8222-222222222222";
export const FIXTURE_SHARE_ID = "fixtureShareId0001";
export const FIXTURE_ACCOUNT_EMAIL = "mario@example.com";

export const FIXTURE_ASSISTANTS = [
  { clientId: "fixture-claude", name: "Claude", grantedAt: "2026-12-20T10:00:00.000Z" },
  { clientId: "fixture-chatgpt", name: "ChatGPT", grantedAt: "2026-12-22T10:00:00.000Z" },
] as const;

export const FIXTURE_PASSKEYS = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    friendlyName: "Questo dispositivo",
    createdAt: "2026-12-20T10:00:00.000Z",
  },
] as const;

export function fixtureNotificationLines(): NotificationDisplayItem[] {
  return [
    { type: "reminder", text: "29 gennaio · Aggiorna la stima con i nuovi consumi" },
    { type: "offer", text: "Avviso se cambia Enel Flex" },
    { type: "variation", text: "Avviso se la stima varia più del 10%" },
  ];
}

export function fixtureVersions() {
  return [
    {
      id: "v1",
      reason: "created" as const,
      annual_eur: 1340,
      annual_kwh: 2700,
      best_offer_name: "Fisso precedente",
      snapshot_id: "fixtureSnapPrev0001",
      created_at: "2026-08-29T08:00:00.000Z",
    },
    {
      id: "v1b",
      reason: "scheduled" as const,
      annual_eur: 1310,
      annual_kwh: 2700,
      best_offer_name: "Fisso precedente",
      snapshot_id: "fixtureSnapPrev0002",
      created_at: "2026-09-29T08:00:00.000Z",
    },
    {
      id: "v1c",
      reason: "recalculated" as const,
      annual_eur: 1290,
      annual_kwh: 2700,
      best_offer_name: "Fisso precedente",
      snapshot_id: "fixtureSnapPrev0003",
      created_at: "2026-10-29T08:00:00.000Z",
    },
    {
      id: "v1d",
      reason: "mcp_update" as const,
      annual_eur: 1280,
      annual_kwh: 2700,
      best_offer_name: "Fisso precedente",
      snapshot_id: "fixtureSnapPrev0004",
      created_at: "2026-11-29T08:00:00.000Z",
    },
    {
      id: "v2",
      reason: "scheduled" as const,
      annual_eur: 1200,
      annual_kwh: 2700,
      best_offer_name: "Fisso",
      snapshot_id: "fixtureSnapNow00001",
      created_at: "2026-12-29T08:00:00.000Z",
    },
  ];
}

const FIXTURE_KWH = [643, 460, 329, 225, 202, 87, 155, 143, 228, 285, 557, 578];
const FIXTURE_MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const FIXTURE_MONTHS_LONG = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];

function fixtureMonths(scale: number) {
  return FIXTURE_KWH.map((kwh, index) => {
    const eur = Math.round((28 + kwh * 0.22) * scale * 100) / 100;
    const energyEur = Math.round(eur * 0.45 * 100) / 100;
    const pcvEur = 8;
    const regulatedEur = Math.round(eur * 0.22 * 100) / 100;
    const taxesEur = Math.round((eur - energyEur - pcvEur - regulatedEur) * 100) / 100;
    return {
      index: index + 1,
      start: `2027-${String(index + 1).padStart(2, "0")}-01`,
      label: `${FIXTURE_MONTHS[index]} 2027`,
      kwh,
      eur,
      punEurKwh: null,
      breakdown: {
        energyEur,
        pcvEur,
        regulatedEur,
        taxesEur,
        discountsEur: 0,
      },
    };
  });
}

export function fixtureForecast(bestAnnual = 1225, bestName = "Dolomiti Fisso Luce 120"): AnnoLuceForecast {
  const makeOffer = (
    role: "current" | "best_fixed" | "compared",
    name: string,
    seller: string,
    code: string,
    annual: number,
    scale: number,
    notes: string[],
    highlights: string[],
  ) => ({
    role,
    source: role === "current" ? ("current" as const) : ("ml" as const),
    offerCode: code,
    name,
    seller,
    priceType: "fixed" as const,
    plan: "monoraria" as const,
    url: null,
    annualEur: annual,
    annualEurLow: null,
    annualEurHigh: null,
    months: fixtureMonths(scale),
    highlights,
    discountNotes: [],
    pcvEurYear: role === "current" ? 144 : 120,
    energyEurKwh: role === "current" ? 0.135 : 0.11,
    spreadEurKwh: null,
    notes,
    chosen: role !== "current" && name === bestName,
    conditionsDurationMonths: 12,
    conditionsEndBeforeHorizon: false,
    publishedEarlyTerminationFee: false,
  });
  const chosen = makeOffer(
    "best_fixed",
    bestName,
    "Dolomiti Energia",
    "DOLOMITI120",
    bestAnnual,
    bestAnnual / 1225,
    [
      "Il prezzo è fisso e bloccato per dieci anni.",
      "L'offerta è riservata ai nuovi clienti Dolomiti Energia.",
      "Se recedi prima della scadenza sono previsti degli oneri.",
    ],
    ["Prezzo fisso per 10 anni.", "Riservata ai nuovi clienti."],
  );
  const martelius = makeOffer(
    "compared",
    "Martelius Galattica 2.0",
    "Martelius",
    "MARTELIUS20",
    1245,
    1245 / 1225,
    [
      "Prezzo fisso per 12 mesi.",
      "Quota fissa di 336 € l'anno, con uno sconto di 200 €.",
      "Recesso con preavviso di un mese tramite richiesta scritta.",
    ],
    ["Prezzo fisso 12 mesi."],
  );
  const variabile = {
    ...makeOffer("compared", "Flex Casa", "Octopus Energy", "FLEXCASA01", 1180, 1180 / 1225, [], ["Prezzo variabile."]),
    priceType: "variable" as const,
    energyEurKwh: null,
    spreadEurKwh: 0.012,
    annualEurLow: 1100,
    annualEurHigh: 1280,
    conditionsDurationMonths: 12,
  };
  const custom = {
    ...makeOffer("compared", "Luce Casa Fissa", "Venditore Casa", "CUSTOM_FIXTURE01", 1290, 1290 / 1225, ["Prezzo inserito a mano."], []),
    source: "custom" as const,
    custom: true,
    addedBy: "agent" as const,
    conditionsDurationMonths: null,
    energyEurKwh: 0.12,
    pcvEurYear: 96,
    seller: "Venditore Casa",
  };
  const current = makeOffer("current", "Contratto attuale", "Fornitore attuale", "CURRENT01", 1325, 1325 / 1225, [], []);
  return {
    version: 1,
    computedAt: "2026-12-29T10:00:00.000Z",
    input: {
      monthly_kwh: [...FIXTURE_KWH],
      consumption_by_band: { f1: 30, f2: 30, f3: 40 },
      household_profile: "standard",
      cap: "30030",
      contracted_power_kw: 5,
      resident: true,
      customer_type: "household",
      price_type: "any",
      preferred_price_type: "fixed",
      price_type_tolerance_eur: 50,
      min_fixed_duration_months: 12,
      green_only: true,
      horizon_months: 12,
      compared_offer_codes: ["DOLOMITI120", "FLEXCASA01", "MARTELIUS20"],
      platform_offer_count: 3,
      custom_offers: [
        {
          id: "CUSTOM_FIXTURE01",
          name: "Luce Casa Fissa",
          seller: "Venditore Casa",
          price_type: "fixed",
          band_structure: "monoraria",
          energy_eur_kwh: 0.12,
          pcv_eur_year: 96,
          discount_eur: 20,
          discount_kind: "year",
          discount_expires_month: "2027-06",
        },
      ],
      offer_notes: {
        DOLOMITI120: chosen.notes,
        MARTELIUS20: martelius.notes,
        CUSTOM_FIXTURE01: custom.notes,
      },
      method_note: "Storico 2026 del Portale Consumi, corretto per la nuova auto elettrica.",
      estimate_notes: "Ad agosto la casa resta vuota per due settimane.",
      preference_notes: "Preferisce fornitori senza penali di recesso.",
      current_offer: {
        price_type: "fixed",
        band_structure: "monoraria",
        energy_eur_kwh: 0.135,
        pcv_eur_year: 144,
        discount_eur: 30,
        discount_expires_month: "2027-03",
      },
    },
    window: {
      startMonth: "2027-01",
      endMonth: "2027-12",
      label: "Gennaio 2027 – Dicembre 2027",
      activationDate: "2027-01-01",
      activationRule: "explicit",
      activationNote: "Mese indicato.",
      months: FIXTURE_KWH.map((_, index) => ({
        index: index + 1,
        start: `2027-${String(index + 1).padStart(2, "0")}-01`,
        yearMonth: `2027-${String(index + 1).padStart(2, "0")}`,
        label: FIXTURE_MONTHS[index]!,
        labelLong: `${FIXTURE_MONTHS_LONG[index]} 2027`,
      })),
    },
    profile: {
      annualKwh: 3892,
      kwhByMonth: FIXTURE_KWH,
      householdProfile: "standard",
      fasciaShares: { f1: 0.3, f2: 0.3, f3: 0.4 },
      powerKw: 5,
      resident: true,
      customerType: "household",
      cap: "30030",
      consumptionSource: "monthly",
    },
    current,
    recommended: chosen,
    bestFixed: chosen,
    bestVariable: variabile,
    offers: [current, chosen, variabile, martelius, custom],
    priceTypeGap: {
      cheapestFixedEur: bestAnnual,
      cheapestVariableEur: 1180,
      differenceEur: bestAnnual - 1180,
    },
    chosenOfferCode: "DOLOMITI120",
    horizonMonths: 12,
    verdict: { kind: "switch", title: "Cambia", summary: "Conviene.", savingsEur: 100, savingsPct: 7.5 },
    assumptions: ["Fixture locale."],
    caveats: [],
    disclaimer: "Stima.",
  };
}

/** Development-only sheet built from the same fixture offer already shown on the page. */
export function fixtureOfferSheet(codOfferta: string): {
  ok: true;
  status: "ok";
  profile: OfferteCompareProfile;
  highlights: string[];
} | null {
  const code = codOfferta.trim().toUpperCase();
  const offer = fixtureForecast().offers?.find((item) => item.offerCode?.toUpperCase() === code);
  if (!offer?.offerCode) return null;
  return {
    ok: true,
    status: "ok",
    profile: fixtureProfile(offer),
    highlights: offer.highlights,
  };
}

function fixtureProfile(offer: AnnoLuceOfferForecast): OfferteCompareProfile {
  const energy = offer.energyEurKwh ?? 0;
  return {
    source: "ml",
    codOfferta: offer.offerCode ?? "",
    nome: offer.name,
    venditore: offer.seller ?? "Venditore",
    tipoOfferta: offer.priceType === "variable" ? "prezzo variabile" : "prezzo fisso",
    tipoCliente: "domestico",
    plan: offer.plan,
    monthlyEur: null,
    spreadEurKwh: offer.spreadEurKwh,
    spreadMinEurKwh: null,
    spreadMaxEurKwh: null,
    validFrom: "2027-01-01",
    validTo: "2027-12-31",
    durataMesi: 12,
    urlOfferta: offer.url,
    dettaglio: {
      descrizione: null,
      garanzie: null,
      telefono: null,
      attivazione: [],
      pagamento: [],
      tipologiaContratto: [],
      residente: null,
      offertaSingola: null,
      onnicomprensiva: null,
      consumoMin: null,
      consumoMax: null,
      potenzaMin: null,
      potenzaMax: null,
      indicePrezzo: null,
      coefficiente: null,
      coverage: null,
      sconti: [],
      onereRecesso: null,
    },
    scheda: {
      descrizione: null,
      variabile: offer.priceType === "variable",
      indice: null,
      coefficiente: null,
      quotaFissaEurAnno: offer.pcvEurYear,
      quotaPotenzaEurKw: null,
      unaTantumEur: null,
      energia: offer.priceType === "variable" ? [] : [{ label: null, eurKwh: energy }],
      verde: null,
      dispacciamento: "—",
      sconti: [],
      cliente: "Domestico",
      residente: null,
      consumo: null,
      potenza: null,
      copertura: "—",
      soloAbbinamento: false,
      onnicomprensiva: null,
      pluriennale: null,
      onereRecesso: null,
      garanzie: null,
    },
  };
}
