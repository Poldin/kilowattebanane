import type { NotificationDisplayItem } from "@/lib/anno-luce/notifications";
import type { AnnoLuceForecast } from "@/lib/anno-luce/types";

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
    return {
      index: index + 1,
      start: `2027-${String(index + 1).padStart(2, "0")}-01`,
      label: `${FIXTURE_MONTHS[index]} 2027`,
      kwh,
      eur,
      punEurKwh: null,
      breakdown: {
        energyEur: Math.round(eur * 0.45 * 100) / 100,
        pcvEur: 8,
        regulatedEur: Math.round(eur * 0.22 * 100) / 100,
        taxesEur: Math.round(eur * 0.18 * 100) / 100,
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
  const nen = makeOffer("compared", "NeN Dieci Luce", "NeN", "NENDIECI01", 1271, 1271 / 1225, [], ["Prezzo fisso."]);
  const current = makeOffer("current", "Contratto attuale", "Fornitore attuale", "CURRENT01", 1325, 1325 / 1225, [], []);
  return {
    version: 1,
    computedAt: "2026-12-29T10:00:00.000Z",
    input: {
      annual_consumption_kwh: 3892,
      household_profile: "standard",
      cap: "30030",
      contracted_power_kw: 5,
      horizon_months: 12,
      compared_offer_codes: ["DOLOMITI120", "MARTELIUS20", "NENDIECI01"],
      chosen_offer_code: "DOLOMITI120",
      offer_notes: {
        DOLOMITI120: chosen.notes,
        MARTELIUS20: martelius.notes,
      },
      current_offer: { price_type: "fixed", energy_eur_kwh: 0.135, pcv_eur_year: 144 },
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
    bestVariable: null,
    offers: [current, chosen, martelius, nen],
    chosenOfferCode: "DOLOMITI120",
    horizonMonths: 12,
    verdict: { kind: "switch", title: "Cambia", summary: "Conviene.", savingsEur: 100, savingsPct: 7.5 },
    assumptions: ["Fixture locale."],
    caveats: [],
    disclaimer: "Stima.",
  };
}
