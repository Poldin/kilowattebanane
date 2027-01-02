import { z } from "zod";
import {
  ANNO_LUCE_ESTIMATE_NOTE_MAX,
  ANNO_LUCE_MAX_CUSTOM_OFFERS,
  ANNO_LUCE_MAX_OFFERS,
  ANNO_LUCE_METHOD_NOTE_MAX,
  ANNO_LUCE_NOTE_MAX_COUNT,
  ANNO_LUCE_NOTE_MAX_LENGTH,
  sanitizeEstimateText,
} from "@/lib/anno-luce/selection";
import {
  parseMinFixedDurationMonths,
  parsePreferredPriceType,
  parseToleranceEur,
} from "@/lib/anno-luce/preferences";
import { ANNO_LUCE_PROFILES, type AnnoLuceForecast, type AnnoLuceInput } from "@/lib/anno-luce/types";
import { alignStoredForecastInput, originalMonthlyWindowStart } from "@/lib/anno-luce/update-input";
import { resolveActivation } from "@/lib/anno-luce/window";
import { aliasEnum } from "@/lib/mcp/offers-inputs";

const pastBillBandsSchema = z.union([
  z.strictObject({
    f1: z.number().min(0),
    f2: z.number().min(0),
    f3: z.number().min(0),
  }),
  z.strictObject({
    f1: z.number().min(0),
    f23: z.number().min(0),
  }),
]);

export const PROFILE_ALIASES = {
  standard: "standard",
  famiglia: "standard",
  pompa_di_calore: "pompa_di_calore",
  "pompa di calore": "pompa_di_calore",
  heat_pump: "pompa_di_calore",
  climatizzatore: "climatizzatore",
  ac: "climatizzatore",
  condizionatore: "climatizzatore",
  fotovoltaico: "fotovoltaico",
  photovoltaic: "fotovoltaico",
  fv: "fotovoltaico",
  auto_elettrica: "auto_elettrica",
  ev: "auto_elettrica",
  "auto elettrica": "auto_elettrica",
} as const;

export const CUSTOMER_TYPE_ALIASES = {
  domestico: "household",
  famiglia: "household",
  casa: "household",
  non_domestico: "business",
  azienda: "business",
  impresa: "business",
} as const;

export const PRICE_TYPE_ALIASES = {
  fisso: "fixed",
  fissa: "fixed",
  variabile: "variable",
  indexed: "variable",
  indicizzato: "variable",
  qualsiasi: "any",
} as const;

export const monthlyItem = z.union([
  z.number().min(0),
  z.strictObject({
    kwh: z.number().min(0).optional(),
    f1: z.number().min(0).optional(),
    f2: z.number().min(0).optional(),
    f3: z.number().min(0).optional(),
  }),
]);

export const currentOfferSchema = z.looseObject({
  offer_code: z.string().max(80).optional().describe("ARERA offer code of the current contract, if known."),
  price_type: z.preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable"])).optional(),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica"]).optional(),
  energy_eur_kwh: z.number().optional().describe("Fixed offer: energy price EUR/kWh before network losses."),
  energy_f1_eur_kwh: z.number().optional(),
  energy_f2_eur_kwh: z.number().optional(),
  energy_f3_eur_kwh: z.number().optional(),
  energy_f23_eur_kwh: z.number().optional(),
  spread_eur_kwh: z.number().optional().describe("Variable offer: spread over PUN, EUR/kWh before losses."),
  spread_f1_eur_kwh: z.number().optional(),
  spread_f2_eur_kwh: z.number().optional(),
  spread_f3_eur_kwh: z.number().optional(),
  spread_f23_eur_kwh: z.number().optional(),
  pcv_eur_month: z.number().optional().describe("Seller commercial fixed fee, EUR/month."),
  pcv_eur_year: z.number().optional().describe("Seller commercial fixed fee, EUR/year."),
  discount_eur: z.number().optional(),
  discount_kind: z.enum(["una_tantum", "year", "month"]).optional(),
  discount_expires_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .describe("Last month the current-offer discount applies, YYYY-MM."),
});

const consumptionAndPreferenceFields = {
  annual_consumption_kwh: z.number().min(500).max(20000).optional(),
  monthly_kwh: z
    .array(monthlyItem)
    .min(12)
    .max(24)
    .optional()
    .describe("Monthly kWh in window order (first = activation month), or 12 calendar-month values that repeat on longer horizons. Each item can be a number, {kwh, f1, f2, f3} with band kWh that sum to that month, or {f1, f2, f3} shares when kWh come from annual_consumption_kwh. A month without bands uses consumption_by_band or the 33/31/36 default."),
  horizon_months: z
    .number()
    .int()
    .min(12)
    .max(24)
    .optional()
    .describe("Estimate length in months, from 12 to 24. Recommend 12."),
  offer_selection: z
    .enum(["default", "listed"])
    .optional()
    .describe("default restores 3 platform suggestions. listed with compared_offer_codes sets the agent-owned market list. Old listed estimates stay agent-owned."),
  compared_offer_codes: z
    .array(z.string().min(4).max(40))
    .max(ANNO_LUCE_MAX_OFFERS)
    .optional()
    .describe("Replace the agent-owned Portale Offerte codes. Platform suggestions stay unless platform_offer_count is also set. Pass platform_offer_count 0 to compare only these codes. Platform suggestions and agent codes together can be at most 10. The current contract does not count. Custom offers have a separate cap of 50."),
  platform_offer_count: z
    .number()
    .int()
    .min(0)
    .max(ANNO_LUCE_MAX_OFFERS)
    .optional()
    .describe("How many platform suggestions to keep. Default 3. Use 0 to estimate only the agent's own offers. Platform suggestions and agent-added Portale codes together can be at most 10."),
  add_platform_offers: z
    .number()
    .int()
    .min(1)
    .max(ANNO_LUCE_MAX_OFFERS)
    .optional()
    .describe("Ask the platform to add this many more suggestions, following the same preferences and skipping duplicates. Platform suggestions and agent-added Portale codes together can be at most 10."),
  add_custom_offers: z
    .array(currentOfferSchema.extend({
      id: z.string().max(40).optional(),
      name: z.string().min(1).max(80),
      seller: z.string().max(80).optional(),
    }))
    .max(ANNO_LUCE_MAX_CUSTOM_OFFERS)
    .optional()
    .describe("Add custom offers priced like a manual current contract. name is required. Do not pass offer_code. Prices must be in a plausible range. Each gets a stable id for notes, edits and removal. Custom offers do not count toward the 10 Portale Offerte slots; at most 50 custom offers, excluding the current contract. The platform never updates their terms. To keep a frozen copy of a Portale offer, enter it as a custom offer."),
  update_custom_offers: z
    .array(currentOfferSchema.extend({
      id: z.string().min(1).max(40),
      name: z.string().min(1).max(80),
      seller: z.string().max(80).optional(),
    }))
    .max(ANNO_LUCE_MAX_CUSTOM_OFFERS)
    .optional()
    .describe("Update custom offers by id. Omitted fields stay as stored. Do not pass offer_code."),
  remove_custom_offer_ids: z
    .array(z.string().min(1).max(40))
    .max(ANNO_LUCE_MAX_CUSTOM_OFFERS)
    .optional()
    .describe("Remove custom offers by id."),
  add_past_bills: z
    .array(
      z.strictObject({
        id: z.string().max(40).optional(),
        period_from: z.string().describe("Bill start date YYYY-MM-DD."),
        period_to: z.string().describe("Bill end date YYYY-MM-DD."),
        kwh: z.number().positive().describe("Total kWh on the bill."),
        eur: z
          .number()
          .min(0)
          .nullable()
          .optional()
          .describe("Total euro on the bill, excluding canone RAI. Omit it when the bill gives no price. Never invent it."),
        bands: pastBillBandsSchema
          .optional()
          .describe("Optional fascia kWh for the whole bill: either {f1,f2,f3} or {f1,f23} when the bill only reports F2+F3. Values must be >= 0 and sum to the bill kWh."),
        monthly_kwh: z
          .array(
            z.strictObject({
              month: z.string(),
              kwh: z.number().positive(),
              eur: z
                .number()
                .min(0)
                .optional()
                .describe("Optional euro for this month, excluding canone RAI. Use it only when the bill detail lets you compute that month's cost. If every month of the bill has eur, those values are used as given and must add up to the bill euro total. Otherwise the bill euro is split in proportion to kWh."),
              bands: pastBillBandsSchema.optional(),
            }),
          )
          .optional()
          .describe("Optional calendar-month split, month as YYYY-MM. If omitted, kWh are split pro-rata by days. Each month may include optional eur and bands."),
        supplier: z
          .string()
          .max(60)
          .optional()
          .describe("Optional supplier name from the bill, free text, for example Hera. Read it from the bill or ask the user. Never invent it."),
        tariff: z
          .string()
          .max(60)
          .optional()
          .describe("Optional tariff name from the bill, free text, for example Servizio Tutele Graduali. Read it from the bill or ask the user. Never invent it."),
      }),
    )
    .max(36)
    .optional()
    .describe("Add real past bills. Euro is optional: omit it when the bill gives no price, and never invent it. If a euro total is present, ask the user to exclude canone RAI. Optional bands are fascia kWh: {f1,f2,f3} or {f1,f23} if the bill only shows F2+F3. Band kWh must be >= 0 and add up to the bill or month kWh. Omit bands when the bill does not report them. Optional supplier and tariff are free text from the bill: read them from the bill or ask the user, never invent them. A bill spanning more than one month is split into calendar months."),
  remove_past_bill_ids: z
    .array(z.string().min(1).max(40))
    .max(36)
    .optional()
    .describe("Remove past bills by id."),
  chosen_offer_code: z
    .string()
    .max(40)
    .nullable()
    .optional()
    .describe("Ignored. The highlighted contract is always the cheapest after the soft fixed/variable tolerance."),
  offer_notes: z
    .record(z.string(), z.array(z.string().max(ANNO_LUCE_NOTE_MAX_LENGTH)).max(ANNO_LUCE_NOTE_MAX_COUNT))
    .refine((notes) => Object.keys(notes).length <= ANNO_LUCE_MAX_OFFERS + ANNO_LUCE_MAX_CUSTOM_OFFERS + 2, {
      message: "Too many offer_notes keys.",
    })
    .optional()
    .describe("Plain-text notes for each offer, keyed by offer code, custom offer id, or `current`. Up to 20 notes per offer. Each note is capped at 2000 characters as a technical safeguard. Review them with the user after every update."),
  method_note: z
    .string()
    .max(ANNO_LUCE_METHOD_NOTE_MAX)
    .optional()
    .describe("Optional short explanation of where the consumption figures come from or how they were prepared. Shown only on the private estimate page."),
  estimate_notes: z
    .string()
    .max(ANNO_LUCE_ESTIMATE_NOTE_MAX)
    .optional()
    .describe("Optional short notes on the consumption estimate. Shown only on the private estimate page."),
  preference_notes: z
    .string()
    .max(ANNO_LUCE_ESTIMATE_NOTE_MAX)
    .optional()
    .describe("Optional short notes on filters and preferences. Shown only on the private estimate page."),
  consumption_by_band: z
    .strictObject({
      f1: z.number().min(0),
      f2: z.number().min(0),
      f3: z.number().min(0),
    })
    .optional()
    .describe("One F1/F2/F3 split for every month that has no own split. Values can be kWh or shares."),
  household_profile: z
    .preprocess(aliasEnum(PROFILE_ALIASES), z.enum(ANNO_LUCE_PROFILES))
    .optional()
    .describe("Used when monthly_kwh is omitted: standard, pompa_di_calore, climatizzatore, fotovoltaico, auto_elettrica."),
  contracted_power_kw: z.number().min(0.5).optional(),
  resident: z.boolean().optional(),
  customer_type: z.preprocess(aliasEnum(CUSTOMER_TYPE_ALIASES), z.enum(["household", "business"])).optional(),
  cap: z.string().max(40).optional().describe("5-digit CAP of the supply. Omit for national offers only."),
  price_type: z
    .preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable", "any"]))
    .optional()
    .describe("Hard filter. fixed or variable keeps only that type. any or omitted compares both. Prefer preferred_price_type for a soft preference."),
  preferred_price_type: z
    .preprocess(aliasEnum(PRICE_TYPE_ALIASES), z.enum(["fixed", "variable"]).nullable())
    .optional()
    .describe("Soft preference: prefer fixed or variable but still compare the other type. Null clears it. Ignored when price_type is a hard filter."),
  price_type_tolerance_eur: z
    .number()
    .min(0)
    .max(5000)
    .nullable()
    .optional()
    .describe("With preferred_price_type, switch to the other type only if it saves at least this many euro over the estimate period. Ranking uses the adjusted cost; displayed totals stay the real bill. Null clears it."),
  min_fixed_duration_months: z
    .number()
    .int()
    .min(1)
    .max(120)
    .nullable()
    .optional()
    .describe("Hard filter for fixed offers: keep only those whose published economic-condition duration is at least this many months. Unknown duration does not pass. Variable offers are not filtered. Null clears it."),
  avoid_early_termination_fee: z
    .boolean()
    .nullable()
    .optional()
    .describe("Hard filter: drop offers that publish the coded early-termination fee (tipologia 05). Absence of that condition is not proof there is no charge. Null clears it."),
  band_structure: z.enum(["monoraria", "bioraria", "fasce", "dinamica", "any"]).optional(),
  market: z.enum(["free", "placet", "any"]).optional(),
  green_only: z.boolean().optional(),
  current_offer: currentOfferSchema.optional().describe("Legacy current-contract input. Prefer current_offer_id to designate an offer already in the list."),
  current_offer_id: z
    .string()
    .max(40)
    .nullable()
    .optional()
    .describe("Portale Offerte code or custom offer id to treat as the current contract. The offer can already be in the list or be added in the same call. Null clears the designation. The current contract does not count toward the 10 Portale Offerte slots or the 50 custom-offer cap."),
};

export const forecastParameterFields = {
  start_month: z
    .string()
    .optional()
    .describe("Optional activation month YYYY-MM. Omit to compute it from today in Europe/Rome."),
  ...consumptionAndPreferenceFields,
  add_offer_codes: z
    .array(z.string().min(4).max(40))
    .max(ANNO_LUCE_MAX_OFFERS)
    .optional()
    .describe("Add these Portale Offerte codes as agent-owned offers. Platform suggestions and agent codes together can be at most 10, excluding the current contract."),
  remove_offer_codes: z
    .array(z.string().min(4).max(40))
    .max(ANNO_LUCE_MAX_OFFERS + ANNO_LUCE_MAX_CUSTOM_OFFERS)
    .optional()
    .describe("Remove these compared offers. A removed platform suggestion is not offered again."),
};

const offerEditFields = {
  add_offer_codes: forecastParameterFields.add_offer_codes,
  remove_offer_codes: forecastParameterFields.remove_offer_codes,
};

/** Update inputs reuse create_electricity_forecast validation, without start_month: updates always use the current activation window. */
export const updateForecastParameterFields = {
  ...consumptionAndPreferenceFields,
  ...offerEditFields,
};

export function parseForecastParameters(args: Record<string, unknown>): AnnoLuceInput {
  const capRaw = typeof args.cap === "string" ? args.cap.replace(/\D/g, "") : "";
  return {
    start_month: typeof args.start_month === "string" ? args.start_month : undefined,
    annual_consumption_kwh:
      typeof args.annual_consumption_kwh === "number" ? args.annual_consumption_kwh : undefined,
    monthly_kwh: Array.isArray(args.monthly_kwh) ? (args.monthly_kwh as AnnoLuceInput["monthly_kwh"]) : undefined,
    consumption_by_band: args.consumption_by_band as AnnoLuceInput["consumption_by_band"],
    household_profile: args.household_profile as AnnoLuceInput["household_profile"],
    contracted_power_kw: typeof args.contracted_power_kw === "number" ? args.contracted_power_kw : undefined,
    resident: typeof args.resident === "boolean" ? args.resident : undefined,
    customer_type: args.customer_type === "business" ? "business" : args.customer_type === "household" ? "household" : undefined,
    cap: capRaw.length === 5 ? capRaw : undefined,
    price_type: args.price_type as AnnoLuceInput["price_type"],
    preferred_price_type: parsePreferredPriceType(args.preferred_price_type),
    price_type_tolerance_eur: parseToleranceEur(args.price_type_tolerance_eur),
    min_fixed_duration_months: parseMinFixedDurationMonths(args.min_fixed_duration_months),
    avoid_early_termination_fee:
      typeof args.avoid_early_termination_fee === "boolean" ? args.avoid_early_termination_fee : undefined,
    band_structure: args.band_structure as AnnoLuceInput["band_structure"],
    market: args.market as AnnoLuceInput["market"],
    green_only: typeof args.green_only === "boolean" ? args.green_only : undefined,
    current_offer: args.current_offer as AnnoLuceInput["current_offer"],
    current_offer_id:
      args.current_offer_id === null
        ? null
        : typeof args.current_offer_id === "string"
          ? args.current_offer_id
          : undefined,
    horizon_months: typeof args.horizon_months === "number" ? args.horizon_months : undefined,
    offer_selection: args.offer_selection === "listed" || args.offer_selection === "default" ? args.offer_selection : undefined,
    add_offer_codes: Array.isArray(args.add_offer_codes) ? (args.add_offer_codes as string[]) : undefined,
    remove_offer_codes: Array.isArray(args.remove_offer_codes) ? (args.remove_offer_codes as string[]) : undefined,
    compared_offer_codes: Array.isArray(args.compared_offer_codes)
      ? (args.compared_offer_codes as string[])
      : undefined,
    platform_offer_count: typeof args.platform_offer_count === "number" ? args.platform_offer_count : undefined,
    add_platform_offers: typeof args.add_platform_offers === "number" ? args.add_platform_offers : undefined,
    add_custom_offers: Array.isArray(args.add_custom_offers)
      ? (args.add_custom_offers as AnnoLuceInput["custom_offers"])
      : undefined,
    update_custom_offers: Array.isArray(args.update_custom_offers)
      ? (args.update_custom_offers as AnnoLuceInput["custom_offers"])
      : undefined,
    remove_custom_offer_ids: Array.isArray(args.remove_custom_offer_ids)
      ? (args.remove_custom_offer_ids as string[])
      : undefined,
    add_past_bills: Array.isArray(args.add_past_bills) ? (args.add_past_bills as AnnoLuceInput["past_bills"]) : undefined,
    remove_past_bill_ids: Array.isArray(args.remove_past_bill_ids) ? (args.remove_past_bill_ids as string[]) : undefined,
    offer_notes:
      args.offer_notes && typeof args.offer_notes === "object"
        ? (args.offer_notes as Record<string, string[]>)
        : undefined,
    method_note: typeof args.method_note === "string" ? (sanitizeEstimateText(args.method_note, ANNO_LUCE_METHOD_NOTE_MAX) ?? "") : undefined,
    estimate_notes:
      typeof args.estimate_notes === "string" ? (sanitizeEstimateText(args.estimate_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX) ?? "") : undefined,
    preference_notes:
      typeof args.preference_notes === "string"
        ? (sanitizeEstimateText(args.preference_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX) ?? "")
        : undefined,
  };
}

export function compactOffer(offer: AnnoLuceForecast["recommended"]) {
  if (!offer) return null;
  return {
    role: offer.role,
    offer_code: offer.offerCode,
    name: offer.name,
    seller: offer.seller,
    price_type: offer.priceType,
    annual_eur: offer.annualEur,
    annual_eur_low: offer.annualEurLow,
    annual_eur_high: offer.annualEurHigh,
    url: offer.url,
    highlights: offer.highlights,
    notes: offer.notes ?? [],
    unavailable: offer.unavailable === true,
    priced: offer.priced !== false,
    unavailable_reason: offer.unavailableReason ?? null,
    chosen: offer.chosen === true,
    added_by: offer.addedBy ?? null,
    custom: offer.custom === true,
    conditions_duration_months: offer.conditionsDurationMonths ?? null,
    conditions_end_before_horizon: offer.conditionsEndBeforeHorizon === true,
    published_early_termination_fee: offer.publishedEarlyTerminationFee === true,
    constraint_flags: offer.constraintFlags ?? [],
    months: offer.months.map((month) => ({
      month: month.start.slice(0, 7),
      kwh: month.kwh,
      eur: month.eur,
    })),
  };
}

export function forecastOutput<T extends Record<string, unknown> = Record<string, never>>(
  forecast: AnnoLuceForecast,
  id: string,
  pageUrl: string,
  expiresAt: string | null,
  extra: T = {} as T,
) {
  return {
    ok: true as const,
    id,
    page_url: pageUrl,
    expires_at: expiresAt,
    verdict: forecast.verdict,
    window: {
      start_month: forecast.window.startMonth,
      end_month: forecast.window.endMonth,
      label: forecast.window.label,
      activation_date: forecast.window.activationDate,
      activation_note: forecast.window.activationNote,
    },
    profile: forecast.profile,
    current: compactOffer(forecast.current),
    recommended: compactOffer(forecast.recommended),
    best_fixed: compactOffer(forecast.bestFixed),
    best_variable: compactOffer(forecast.bestVariable),
    offers: (forecast.offers ?? []).map((offer) => compactOffer(offer)),
    chosen_offer_code: forecast.chosenOfferCode ?? null,
    horizon_months: forecast.horizonMonths ?? forecast.window.months.length,
    preferred_price_type: forecast.input?.preferred_price_type ?? null,
    price_type_tolerance_eur: forecast.input?.price_type_tolerance_eur ?? null,
    min_fixed_duration_months: forecast.input?.min_fixed_duration_months ?? null,
    avoid_early_termination_fee: forecast.input?.avoid_early_termination_fee ?? null,
    price_type_gap: forecast.priceTypeGap
      ? {
          cheapest_fixed_eur: forecast.priceTypeGap.cheapestFixedEur,
          cheapest_variable_eur: forecast.priceTypeGap.cheapestVariableEur,
          difference_eur: forecast.priceTypeGap.differenceEur,
        }
      : null,
    offer_notes: forecast.input?.offer_notes ?? {},
    method_note: forecast.input?.method_note ?? null,
    estimate_notes: forecast.input?.estimate_notes ?? null,
    preference_notes: forecast.input?.preference_notes ?? null,
    ...(Object.values(forecast.input?.offer_notes ?? {}).some((notes) => notes.length > 0)
      ? {
          review_offer_notes:
            "Review the Tieni presente che notes with the user after this estimate. Update offer_notes if a note is stale.",
        }
      : {}),
    assumptions: forecast.assumptions,
    caveats: forecast.caveats,
    disclaimer: forecast.disclaimer,
    ...extra,
  } as {
    ok: true;
    id: string;
    page_url: string;
    expires_at: string | null;
    verdict: AnnoLuceForecast["verdict"];
    window: {
      start_month: string;
      end_month: string;
      label: string;
      activation_date: string;
      activation_note: string;
    };
    profile: AnnoLuceForecast["profile"];
    current: ReturnType<typeof compactOffer>;
    recommended: ReturnType<typeof compactOffer>;
    best_fixed: ReturnType<typeof compactOffer>;
    best_variable: ReturnType<typeof compactOffer>;
    offers: Array<NonNullable<ReturnType<typeof compactOffer>>>;
    chosen_offer_code: string | null;
    horizon_months: number;
    preferred_price_type: "fixed" | "variable" | null;
    price_type_tolerance_eur: number | null;
    min_fixed_duration_months: number | null;
    avoid_early_termination_fee: boolean | null;
    price_type_gap: {
      cheapest_fixed_eur: number | null;
      cheapest_variable_eur: number | null;
      difference_eur: number | null;
    } | null;
    offer_notes: Record<string, string[]>;
    method_note: string | null;
    estimate_notes: string | null;
    preference_notes: string | null;
    review_offer_notes?: string;
    assumptions: string[];
    caveats: string[];
    disclaimer: string;
  } & T;
}

export function summaryText(
  forecast: AnnoLuceForecast,
  pageUrl: string,
  pageKind: "shareable" | "private" = "shareable",
) {
  const rec = forecast.recommended;
  const range =
    rec?.priceType === "variable" && rec.annualEurLow != null && rec.annualEurHigh != null
      ? ` Variable range ${Math.round(rec.annualEurLow)}–${Math.round(rec.annualEurHigh)} €.`
      : "";
  return [
    forecast.verdict.title + ".",
    forecast.verdict.summary,
    `Window ${forecast.window.label}.`,
    rec
      ? `Chosen offer ${rec.name}: ${Math.round(rec.annualEur)} € / ${forecast.horizonMonths ?? forecast.window.months.length} months.${range}`
      : "",
    forecast.priceTypeGap?.differenceEur != null
      ? `Cheapest fixed ${Math.round(forecast.priceTypeGap.cheapestFixedEur ?? 0)} € vs cheapest variable ${Math.round(forecast.priceTypeGap.cheapestVariableEur ?? 0)} €.`
      : "",
    forecast.current ? `Current: ${Math.round(forecast.current.annualEur)} €.` : "",
    pageKind === "private" ? `Private page: ${pageUrl}` : `Shareable page: ${pageUrl}`,
    forecast.disclaimer,
  ]
    .filter(Boolean)
    .join(" ");
}

export function storedParameters(
  input: AnnoLuceInput,
  options: { snapshotStartMonth?: string | null; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const originalStart = originalMonthlyWindowStart(input, options.snapshotStartMonth);
  const aligned = alignStoredForecastInput(input, {
    snapshotStartMonth: options.snapshotStartMonth,
    now,
  });
  const customerType = aligned.customer_type === "business" ? "business" : "household";
  const canAlign =
    Boolean(aligned.monthly_kwh?.length) &&
    (aligned.monthly_kwh!.length === 12 || aligned.monthly_kwh!.length === (input.horizon_months ?? 12)) &&
    Boolean(originalStart);
  const firstMonth = canAlign ? resolveActivation({ now, customerType }).startMonth : (originalStart ?? null);
  return {
    monthly_kwh_first_month: firstMonth,
    annual_consumption_kwh: aligned.annual_consumption_kwh ?? null,
    monthly_kwh: aligned.monthly_kwh ?? null,
    consumption_by_band: input.consumption_by_band ?? null,
    current_offer_id: input.current_offer_id ?? input.current_offer?.offer_code ?? null,
    household_profile: input.household_profile ?? null,
    contracted_power_kw: input.contracted_power_kw ?? null,
    resident: input.resident ?? null,
    customer_type: input.customer_type ?? null,
    cap: input.cap ?? null,
    price_type: input.price_type ?? null,
    preferred_price_type: input.preferred_price_type ?? null,
    price_type_tolerance_eur: input.price_type_tolerance_eur ?? null,
    min_fixed_duration_months: input.min_fixed_duration_months ?? null,
    avoid_early_termination_fee: input.avoid_early_termination_fee ?? null,
    band_structure: input.band_structure ?? null,
    market: input.market ?? null,
    green_only: input.green_only ?? null,
    current_offer: input.current_offer ?? null,
    horizon_months: input.horizon_months ?? 12,
    compared_offer_codes: input.compared_offer_codes ?? null,
    platform_offer_count: input.platform_offer_count ?? null,
    agent_offer_codes: input.agent_offer_codes ?? null,
    custom_offers: input.custom_offers ?? null,
    past_bills: input.past_bills ?? null,
    excluded_offer_codes: input.excluded_offer_codes ?? null,
    offer_notes: input.offer_notes ?? null,
    method_note: input.method_note ?? null,
    estimate_notes: input.estimate_notes ?? null,
    preference_notes: input.preference_notes ?? null,
  };
}
