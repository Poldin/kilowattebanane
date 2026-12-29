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

export function fixtureForecast(bestAnnual = 1200, bestName = "Fisso"): AnnoLuceForecast {
  const month = {
    index: 1,
    start: "2027-02-01",
    label: "feb 2027",
    kwh: 200,
    eur: 40,
    punEurKwh: null,
    breakdown: { energyEur: 20, pcvEur: 8, regulatedEur: 7, taxesEur: 5, discountsEur: 0 },
  };
  const offer = (role: "current" | "best_fixed", name: string, annual: number) => ({
    role,
    source: "current" as const,
    offerCode: role === "current" ? "CUR" : "FIX",
    name,
    seller: "Venditore",
    priceType: "fixed" as const,
    plan: null,
    url: null,
    annualEur: annual,
    annualEurLow: null,
    annualEurHigh: null,
    months: Array.from({ length: 12 }, (_, i) => ({ ...month, index: i + 1 })),
    highlights: [],
    discountNotes: [],
    pcvEurYear: 96,
    energyEurKwh: 0.12,
    spreadEurKwh: null,
  });
  return {
    version: 1,
    computedAt: "2026-12-29T10:00:00.000Z",
    input: { annual_consumption_kwh: 2700, household_profile: "standard", cap: "20121" },
    window: {
      startMonth: "2027-02",
      endMonth: "2028-01",
      label: "Febbraio 2027 – Gennaio 2028",
      activationDate: "2027-02-01",
      activationRule: "explicit",
      activationNote: "Mese indicato.",
      months: Array.from({ length: 12 }, (_, i) => {
        const monthIndex = (1 + i) % 12;
        const year = i < 11 ? 2027 : 2028;
        const label = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"][monthIndex];
        const labelLong = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"][monthIndex];
        return {
          index: i + 1,
          start: `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`,
          yearMonth: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
          label,
          labelLong: `${labelLong} ${year}`,
        };
      }),
    },
    profile: {
      annualKwh: 2700,
      kwhByMonth: Array.from({ length: 12 }, () => 225),
      householdProfile: "standard",
      fasciaShares: { f1: 0.3, f2: 0.3, f3: 0.4 },
      powerKw: 3,
      resident: true,
      customerType: "household",
      cap: "20121",
      consumptionSource: "annual",
    },
    current: offer("current", "Attuale", 1400),
    recommended: offer("best_fixed", bestName, bestAnnual),
    bestFixed: offer("best_fixed", bestName, bestAnnual),
    bestVariable: null,
    verdict: { kind: "switch", title: "Cambia", summary: "Conviene.", savingsEur: 200, savingsPct: 14 },
    assumptions: ["Fixture locale."],
    caveats: [],
    disclaimer: "Stima.",
  };
}
