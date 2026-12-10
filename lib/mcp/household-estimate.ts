/**
 * Household electricity estimate (kWh/year) used by find_best_electricity_offers when the user has
 * no kWh from the bill or the Portale Consumi.
 *
 * Source: ARERA/Acquirente Unico Portale Offerte estimator (ilportaleofferte.it), values derived
 * from its public form outputs, Dec 2026 (step 2 "Conosci il tuo consumo annuo?" = No, field
 * consumoStimatoEE). The server model is additive: the sum of the selected items, each with a
 * kWh/year value per household size (1..6, 6 = 6 or more), times a period factor. It does not
 * return F1/F2/F3: the Portale Offerte then applies the conventional domestic split 33/31/36.
 *
 * Every table cell was measured on the live form (10 Dec 2026), none is interpolated. Cells that a
 * first pass left unknown were queried one by one: fluorescent lighting (3 people 86, 5 and 6
 * people 100), electric hob (5 people 520, 6 people 580), PC (3 and 5 people 200). Items without
 * size dependence (fridge, oven, freezer, dishwasher, tumble dryer, electric water heater,
 * electric heater) were checked at 3, 5 and 6 people. Period factors were checked on combined
 * profiles: the server rounds each item (e.g. 1 person, winter, LED+TV+washing machine = 90).
 */

export type HouseholdPeople = 1 | 2 | 3 | 4 | 5 | 6;
export type UsagePeriod = "all_year" | "weekend" | "summer" | "winter";
export type CookingType = "gas" | "electric_induction";
export type HotWaterType = "gas_or_other" | "electric_water_heater" | "heat_pump_water_heater";
export type LightingType = "led" | "fluorescent";

export type HouseholdProfile = {
  people?: number;
  usage_period?: UsagePeriod;
  cooking?: CookingType;
  electric_oven?: boolean;
  hot_water?: HotWaterType;
  air_conditioners?: number;
  electric_heater?: boolean;
  dishwasher?: boolean;
  tumble_dryer?: boolean;
  freezer?: boolean;
  lighting?: LightingType;
  /** Assumed present unless set to false. */
  fridge?: boolean;
  washing_machine?: boolean;
  television?: boolean;
  personal_computer?: boolean;
};

type PerPerson = readonly [number, number, number, number, number, number];

/** kWh/year, all year, for 1..6 people. */
export const HOUSEHOLD_ITEMS = {
  lighting_led: [24, 24, 35, 35, 45, 45],
  lighting_fluorescent: [60, 60, 86, 86, 100, 100],
  cooking_electric_induction: [200, 330, 450, 450, 520, 580],
  fridge: [400, 400, 400, 400, 400, 400],
  electric_oven: [400, 400, 400, 400, 400, 400],
  freezer: [400, 400, 400, 400, 400, 400],
  dishwasher: [210, 210, 210, 210, 210, 210],
  washing_machine: [200, 210, 220, 230, 240, 250],
  tumble_dryer: [80, 80, 80, 80, 80, 80],
  electric_water_heater: [1000, 1000, 1000, 1000, 1000, 1000],
  electric_heater: [300, 300, 300, 300, 300, 300],
  heat_pump_water_heater: [245, 455, 665, 875, 1085, 1295],
  television: [150, 150, 200, 200, 200, 300],
  personal_computer: [150, 150, 200, 200, 200, 300],
} as const satisfies Record<string, PerPerson>;

/** kWh/year per air conditioner (1..5 units), independent of household size. */
export const AIR_CONDITIONER_KWH = 240;

/** Share of the all-year value used in the period: weekend 28%, summer-only or winter-only 24%. */
export const PERIOD_FACTOR: Record<UsagePeriod, number> = {
  all_year: 1,
  weekend: 0.28,
  summer: 0.24,
  winter: 0.24,
};

export const DEFAULT_PEOPLE = 3;

export type HouseholdEstimate = {
  annual_kwh: number;
  people: number;
  people_assumed: boolean;
  usage_period: UsagePeriod;
  period_factor: number;
  /** item -> kWh/year after the period factor. They add up to annual_kwh. */
  items: { item: string; kwh: number }[];
};

function clampPeople(value: number | undefined): HouseholdPeople {
  const n = Math.round(value ?? DEFAULT_PEOPLE);
  return Math.min(6, Math.max(1, n)) as HouseholdPeople;
}

/** Pure: no I/O. Same inputs, same output. */
export function estimateHousehold(profile: HouseholdProfile = {}): HouseholdEstimate {
  const people = clampPeople(profile.people);
  const index = people - 1;
  const period = profile.usage_period ?? "all_year";
  const factor = PERIOD_FACTOR[period];
  const items: { item: string; kwh: number }[] = [];
  const add = (item: string, allYear: number) => {
    items.push({ item, kwh: Math.round(allYear * factor) });
  };
  const perPerson = (key: keyof typeof HOUSEHOLD_ITEMS) => HOUSEHOLD_ITEMS[key][index]!;

  add(profile.lighting === "fluorescent" ? "lighting (fluorescent)" : "lighting (LED)", perPerson(profile.lighting === "fluorescent" ? "lighting_fluorescent" : "lighting_led"));
  if (profile.fridge !== false) add("fridge", perPerson("fridge"));
  if (profile.washing_machine !== false) add("washing machine", perPerson("washing_machine"));
  if (profile.television !== false) add("television", perPerson("television"));
  if (profile.personal_computer !== false) add("personal computer", perPerson("personal_computer"));
  if (profile.cooking === "electric_induction") add("electric/induction hob", perPerson("cooking_electric_induction"));
  if (profile.electric_oven) add("electric oven", perPerson("electric_oven"));
  if (profile.hot_water === "electric_water_heater") add("electric water heater", perPerson("electric_water_heater"));
  if (profile.hot_water === "heat_pump_water_heater") add("heat pump water heater", perPerson("heat_pump_water_heater"));
  const acCount = Math.min(5, Math.max(0, Math.round(profile.air_conditioners ?? 0)));
  if (acCount > 0) add(`air conditioner x${acCount}`, AIR_CONDITIONER_KWH * acCount);
  if (profile.electric_heater) add("electric heater", perPerson("electric_heater"));
  if (profile.dishwasher) add("dishwasher", perPerson("dishwasher"));
  if (profile.tumble_dryer) add("tumble dryer", perPerson("tumble_dryer"));
  if (profile.freezer) add("freezer", perPerson("freezer"));

  const annual = items.reduce((sum, entry) => sum + entry.kwh, 0);
  return {
    annual_kwh: annual,
    people,
    people_assumed: profile.people == null,
    usage_period: period,
    period_factor: factor,
    items,
  };
}
