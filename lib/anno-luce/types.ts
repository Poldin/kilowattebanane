import type { OfferKernel } from "@/lib/offerte/kernel";
import type { OfferteFasciaPlan } from "@/lib/offerte/metrics";
import type { ScontoInput } from "@/lib/offerte/sconto";

export const ANNO_LUCE_PROFILES = [
  "standard",
  "pompa_di_calore",
  "climatizzatore",
  "fotovoltaico",
  "auto_elettrica",
] as const;

export type AnnoLuceProfile = (typeof ANNO_LUCE_PROFILES)[number];

export type AnnoLuceCustomerType = "household" | "business";
export type AnnoLucePriceType = "fixed" | "variable";
export type AnnoLuceBand = "monoraria" | "bioraria" | "fasce" | "dinamica";
export type AnnoLuceMarket = "free" | "placet" | "any";
export type AnnoLucePricePref = "fixed" | "variable" | "any";
export type AnnoLucePreferredPriceType = "fixed" | "variable";

export type AnnoLuceMonthKwh = {
  /** Monthly kWh. Omit when the item only carries F1/F2/F3 shares and kWh come from the annual total. */
  kwh?: number;
  f1?: number;
  f2?: number;
  f3?: number;
};

export type AnnoLuceCurrentOfferInput = {
  offer_code?: string;
  price_type?: AnnoLucePriceType;
  band_structure?: AnnoLuceBand;
  energy_eur_kwh?: number;
  energy_f1_eur_kwh?: number;
  energy_f2_eur_kwh?: number;
  energy_f3_eur_kwh?: number;
  energy_f23_eur_kwh?: number;
  spread_eur_kwh?: number;
  spread_f1_eur_kwh?: number;
  spread_f2_eur_kwh?: number;
  spread_f3_eur_kwh?: number;
  spread_f23_eur_kwh?: number;
  pcv_eur_month?: number;
  pcv_eur_year?: number;
  discount_eur?: number;
  discount_kind?: "una_tantum" | "year" | "month";
  discount_expires_month?: string;
};

export type AnnoLuceCustomOfferInput = AnnoLuceCurrentOfferInput & {
  id?: string;
  name: string;
  seller?: string;
};

/** Optional fascia kWh on a past bill. Either F1/F2/F3 or F1 plus F2+F3. */
export type AnnoLucePastBillBands =
  | { f1: number; f2: number; f3: number; f23?: undefined }
  | { f1: number; f23: number; f2?: undefined; f3?: undefined };

/** Real past bill. Totals exclude canone RAI. monthly_kwh is an optional calendar-month split. */
export type AnnoLucePastBillInput = {
  id?: string;
  period_from: string;
  period_to: string;
  kwh: number;
  /** Null when the bill gives no price. */
  eur?: number | null;
  bands?: AnnoLucePastBillBands;
  monthly_kwh?: Array<{ month: string; kwh: number; eur?: number; bands?: AnnoLucePastBillBands }>;
  /** Free-text supplier from the bill. Omit when unknown. */
  supplier?: string;
  /** Free-text tariff name from the bill. Omit when unknown. */
  tariff?: string;
};

export type AnnoLucePastMonth = {
  start: string;
  yearMonth: string;
  label: string;
  labelLong: string;
  kwh: number;
  /** Null when any bill touching this month has no euro total. */
  eur: number | null;
  eurPerKwh: number | null;
  /** Fascia kWh for this past month, when every bill touching it reported bands. */
  bands?: AnnoLucePastBillBands | null;
  /** True when this month was split out of a bill that covers more than one calendar month. */
  ripartito: boolean;
  /** Inherited from the bill. Null when missing or when overlapping bills disagree. */
  supplier?: string | null;
  tariff?: string | null;
};

export type AnnoLuceInput = {
  start_month?: string;
  annual_consumption_kwh?: number;
  monthly_kwh?: Array<number | AnnoLuceMonthKwh>;
  consumption_by_band?: { f1: number; f2: number; f3: number };
  household_profile?: AnnoLuceProfile;
  contracted_power_kw?: number;
  resident?: boolean;
  customer_type?: AnnoLuceCustomerType;
  cap?: string;
  /** Hard filter: keep only this price type. `any` or omitted compares both. */
  price_type?: AnnoLucePricePref;
  /** Soft preference: still compare the other type. Ignored when `price_type` is a hard filter. */
  preferred_price_type?: AnnoLucePreferredPriceType;
  /**
   * Euro tolerance over the estimate period. With a preferred type, the other type
   * is chosen only if it saves at least this amount. Ranking uses the adjusted cost;
   * displayed totals stay the real bill.
   */
  price_type_tolerance_eur?: number;
  /** Hard filter for fixed offers: keep only those whose published conditions last at least this many months. */
  min_fixed_duration_months?: number;
  /**
   * Hard filter: drop offers that publish the coded early-termination fee (tipologia 05).
   * Absence of that condition is not proof there is no charge.
   */
  avoid_early_termination_fee?: boolean;
  band_structure?: AnnoLuceBand | "any";
  market?: AnnoLuceMarket;
  green_only?: boolean;
  current_offer?: AnnoLuceCurrentOfferInput;
  /**
   * Portale Offerte code or custom offer id designated as the current contract.
   * Null clears the designation. Absent on older estimates that only stored current_offer.
   */
  current_offer_id?: string | null;
  /** Short note about what happened to the previous current contract. Private to the estimate. */
  current_offer_notice?: string;
  /** Estimate length in months. Default 12, hard maximum 24. */
  horizon_months?: number;
  /**
   * Market offers to compare, by Portale Offerte code.
   * Omitted: keep the 3 cheapest. Empty after an explicit "only these" list is allowed.
   */
  compared_offer_codes?: string[];
  /** `listed` means compared_offer_codes is the full market set, not the default cheapest 3. */
  offer_selection?: "default" | "listed";
  /** Ignored. The highlighted contract is always chosen automatically. Kept so old snapshots still parse. */
  chosen_offer_code?: string;
  /** How many platform-suggested offers to keep. Default 3. 0 means agent offers only. */
  platform_offer_count?: number;
  /** Portale Offerte codes added by the agent. */
  agent_offer_codes?: string[];
  /** Offers entered by the agent, priced like a manual current contract. */
  custom_offers?: AnnoLuceCustomOfferInput[];
  /** Real past bills. Totals exclude canone RAI. */
  past_bills?: AnnoLucePastBillInput[];
  /** Codes the agent removed. The platform does not suggest them again. */
  excluded_offer_codes?: string[];
  /** Platform suggestion codes from the last compute. Not an agent list. */
  platform_offer_codes?: string[];
  /** "Tieni presente che" notes keyed by offer code or `current`. Up to 20 per offer. */
  offer_notes?: Record<string, string[]>;
  /** Short agent explanation of the consumption source or method. Private, like offer notes. */
  method_note?: string;
  /** Short notes on the estimate itself. Private, like offer notes. */
  estimate_notes?: string;
  /** Short notes on filters and preferences. Private, like offer notes. */
  preference_notes?: string;
  /**
   * Set when a monthly update replaced an annual or default profile.
   * Cleared when the agent later supplies a full monthly_kwh series.
   */
  consumption_from_profile?: "annual" | "default";
  /** Transient MCP patch. Not stored. */
  add_offer_codes?: string[];
  remove_offer_codes?: string[];
  add_custom_offers?: AnnoLuceCustomOfferInput[];
  update_custom_offers?: AnnoLuceCustomOfferInput[];
  remove_custom_offer_ids?: string[];
  add_platform_offers?: number;
  add_past_bills?: AnnoLucePastBillInput[];
  remove_past_bill_ids?: string[];
};

export type AnnoLuceWindowMonth = {
  index: number;
  start: string;
  yearMonth: string;
  label: string;
  labelLong: string;
};

export type AnnoLuceActivation = {
  startMonth: string;
  activationDate: string;
  rule: "explicit" | "household_rapid" | "monthly_switch";
  note: string;
};

export type AnnoLuceMonthBreakdown = {
  energyEur: number;
  pcvEur: number;
  regulatedEur: number;
  taxesEur: number;
  /** Negative when a discount reduces the bill, otherwise 0. */
  discountsEur: number;
};

export type AnnoLuceCashMonth = {
  index: number;
  start: string;
  label: string;
  kwh: number;
  eur: number;
  punEurKwh: number | null;
  /** Absent on snapshots stored before monthly breakdowns were added. */
  breakdown?: AnnoLuceMonthBreakdown;
};

export type AnnoLuceOfferForecast = {
  role: "current" | "best" | "best_fixed" | "best_variable" | "compared";
  source: "current" | "placet" | "ml" | "custom";
  offerCode: string | null;
  name: string;
  seller: string | null;
  priceType: AnnoLucePriceType;
  plan: OfferteFasciaPlan | null;
  url: string | null;
  annualEur: number;
  annualEurLow: number | null;
  annualEurHigh: number | null;
  months: AnnoLuceCashMonth[];
  highlights: string[];
  discountNotes: string[];
  pcvEurYear: number | null;
  energyEurKwh: number | null;
  spreadEurKwh: number | null;
  /** True when a chosen or listed offer is no longer on the market. */
  unavailable?: boolean;
  unavailableReason?: string | null;
  /** False when the offer cannot be priced, for example it left the market and has no kernel. */
  priced?: boolean;
  notes?: string[];
  chosen?: boolean;
  /** Months the economic conditions last, from Portale Offerte DURATA. PLACET = 12. Null = not stated or indeterminata. */
  conditionsDurationMonths?: number | null;
  /** True when a published duration is shorter than the estimate horizon. */
  conditionsEndBeforeHorizon?: boolean;
  /** True when Portale Offerte publishes tipologia 05. False is not proof there is no charge. */
  publishedEarlyTerminationFee?: boolean;
  /** Short Italian flags for duration, listed-offer constraint misses, and published fees. */
  constraintFlags?: string[];
  /** Who put this compared offer on the list. Absent on older snapshots. */
  addedBy?: "platform" | "agent";
  /** True when the agent entered prices by hand. */
  custom?: boolean;
};

export type AnnoLuceVerdictKind = "switch" | "stay" | "compare_only";

export type AnnoLuceVerdict = {
  kind: AnnoLuceVerdictKind;
  title: string;
  summary: string;
  savingsEur: number | null;
  savingsPct: number | null;
};

export type AnnoLuceForecast = {
  version: 1;
  computedAt: string;
  /** Original simulation inputs, used to edit and recalculate on the page. Absent on older snapshots. */
  input?: AnnoLuceInput;
  window: {
    startMonth: string;
    endMonth: string;
    label: string;
    activationDate: string;
    activationRule: AnnoLuceActivation["rule"];
    activationNote: string;
    months: AnnoLuceWindowMonth[];
  };
  profile: {
    annualKwh: number;
    kwhByMonth: number[];
    householdProfile: AnnoLuceProfile;
    fasciaShares: { f1: number; f2: number; f3: number };
    /** Per-window-month F1/F2/F3 shares. Absent on snapshots stored before monthly splits. */
    fasciaSharesByMonth?: Array<{ f1: number; f2: number; f3: number }>;
    powerKw: number;
    resident: boolean;
    customerType: AnnoLuceCustomerType;
    cap: string | null;
    consumptionSource: "monthly" | "annual" | "default";
  };
  current: AnnoLuceOfferForecast | null;
  recommended: AnnoLuceOfferForecast | null;
  bestFixed: AnnoLuceOfferForecast | null;
  bestVariable: AnnoLuceOfferForecast | null;
  /** Compared offers, including the current contract when present. Absent on older snapshots. */
  offers?: AnnoLuceOfferForecast[];
  /** Real past months from bills, shown before the estimate window. Absent when no bills were entered. */
  pastMonths?: AnnoLucePastMonth[];
  chosenOfferCode?: string | null;
  horizonMonths?: number;
  /** Cheapest fixed vs cheapest variable among compared market offers. Absent on older snapshots. */
  priceTypeGap?: {
    cheapestFixedEur: number | null;
    cheapestVariableEur: number | null;
    differenceEur: number | null;
  };
  verdict: AnnoLuceVerdict;
  assumptions: string[];
  caveats: string[];
  disclaimer: string;
};

export type AnnoLuceOfferBundle = {
  kernel: OfferKernel;
  sconti?: ScontoInput[];
  name: string;
  seller: string | null;
  url: string | null;
  highlights?: string[];
  discountNotes?: string[];
  role: AnnoLuceOfferForecast["role"];
  unavailable?: boolean;
  unavailableReason?: string | null;
  priced?: boolean;
  conditionsDurationMonths?: number | null;
  publishedEarlyTerminationFee?: boolean;
  addedBy?: "platform" | "agent";
  custom?: boolean;
};

export type AnnoLuceSnapshotRow = {
  id: string;
  created_at: string;
  expires_at: string;
  payload: AnnoLuceForecast;
};
