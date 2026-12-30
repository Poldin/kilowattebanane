import { DEFAULT_FASCIA_SHARES } from "@/lib/offerte/fasce";
import { ANNO_LUCE_PROFILE_LABEL, fasciaSharesVary } from "@/lib/anno-luce/profiles";
import type { AnnoLuceCurrentOfferInput, AnnoLuceForecast } from "@/lib/anno-luce/types";
import { monthCardIt } from "@/lib/anno-luce/window";

const MONTH_SHORT = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"] as const;

export function formatEstimateKwh(value: number) {
  const rounded = Math.round(value * 10) / 10;
  const negative = rounded < 0;
  const [whole, frac] = Math.abs(rounded).toFixed(Number.isInteger(rounded) ? 0 : 1).split(".");
  const grouped = (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const text = frac ? `${grouped},${frac}` : grouped;
  return negative ? `-${text}` : text;
}

function pct(share: number) {
  return `${Math.round(share * 100)}%`;
}

function monthlyHasBands(input: AnnoLuceForecast["input"]) {
  const rows = input?.monthly_kwh;
  if (!rows?.length) return false;
  return rows.some((row) => typeof row !== "number" && row.f1 != null && row.f2 != null && row.f3 != null);
}

function sharesDifferFromDefault(shares: { f1: number; f2: number; f3: number }) {
  return (
    Math.abs(shares.f1 - DEFAULT_FASCIA_SHARES.f1) > 0.005 ||
    Math.abs(shares.f2 - DEFAULT_FASCIA_SHARES.f2) > 0.005 ||
    Math.abs(shares.f3 - DEFAULT_FASCIA_SHARES.f3) > 0.005
  );
}

export function fasciaProvided(forecast: AnnoLuceForecast) {
  if (forecast.input?.consumption_by_band) return true;
  if (monthlyHasBands(forecast.input)) return true;
  if (forecast.profile.fasciaSharesByMonth?.some((shares) => sharesDifferFromDefault(shares))) return true;
  if (!forecast.input) return sharesDifferFromDefault(forecast.profile.fasciaShares);
  return false;
}

export function fasciaSharesByMonth(forecast: AnnoLuceForecast) {
  return forecast.profile.fasciaSharesByMonth?.length
    ? forecast.profile.fasciaSharesByMonth
    : forecast.window.months.map(() => forecast.profile.fasciaShares);
}

export function fasciaVaries(forecast: AnnoLuceForecast) {
  return fasciaSharesVary(fasciaSharesByMonth(forecast));
}

export function calculationSentence(forecast: AnnoLuceForecast) {
  const source = forecast.profile.consumptionSource;
  const profile = ANNO_LUCE_PROFILE_LABEL[forecast.profile.householdProfile] ?? "famiglia tipo";
  if (source === "monthly" && forecast.input?.consumption_from_profile) {
    const origin = forecast.input.consumption_from_profile === "default" ? "Consumo annuo predefinito di 2.700 kWh" : "Consumo annuo";
    return `${origin} distribuito con il modello ${profile}, aggiornato con i consumi reali.`;
  }
  if (source === "monthly") return "Consumi mensili indicati dall'agente AI.";
  if (source === "annual") return `Consumo annuo distribuito con il modello ${profile}.`;
  return `Consumo annuo predefinito di 2.700 kWh, distribuito con il modello ${profile}.`;
}

export function fasciaSplitLabel(shares: { f1: number; f2: number; f3: number }) {
  return `${Math.round(shares.f1 * 100)}/${Math.round(shares.f2 * 100)}/${Math.round(shares.f3 * 100)}`;
}

/**
 * Exceptions stay in the kWh table when one split covers more than half the months
 * and the other months are at most one third of the horizon.
 */
export function fasciaDisplay(forecast: AnnoLuceForecast) {
  const sharesByMonth = fasciaSharesByMonth(forecast);
  const labels = sharesByMonth.map((shares) => fasciaSplitLabel(shares));
  const kind = fasciaProvided(forecast) ? "Ripartizione fornita" : "Ripartizione standard";
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  let prevailing = labels[0] ?? fasciaSplitLabel(forecast.profile.fasciaShares);
  let prevailingCount = 0;
  for (const [label, count] of counts) {
    if (count > prevailingCount) {
      prevailing = label;
      prevailingCount = count;
    }
  }
  const exceptions = labels.length - prevailingCount;
  const exceptionLimit = Math.max(1, Math.floor(labels.length / 3));
  const mode =
    exceptions === 0 ? "constant" : prevailingCount > labels.length / 2 && exceptions <= exceptionLimit ? "exceptions" : "varied";
  const prevailingShares =
    sharesByMonth[labels.findIndex((label) => label === prevailing)] ?? forecast.profile.fasciaShares;
  const sentence =
    mode === "constant"
      ? `${kind}: F1 ${pct(prevailingShares.f1)}, F2 ${pct(prevailingShares.f2)}, F3 ${pct(prevailingShares.f3)}.`
      : mode === "exceptions"
        ? `${kind}: F1 ${pct(prevailingShares.f1)}, F2 ${pct(prevailingShares.f2)}, F3 ${pct(prevailingShares.f3)}. Le eccezioni sono nella tabella, in ordine F1/F2/F3 %.`
        : `${kind}: ripartizione diversa in più mesi, in ordine F1/F2/F3 % sotto ogni mese.`;
  return {
    mode,
    sentence,
    monthSplits: labels.map((label) => (mode === "varied" || (mode === "exceptions" && label !== prevailing) ? label : null)),
  };
}

export function fasciaSentence(forecast: AnnoLuceForecast) {
  return fasciaDisplay(forecast).sentence;
}

export function fasciaMonthCells(forecast: AnnoLuceForecast) {
  return fasciaDisplay(forecast).monthSplits;
}

export function monthGridLabel(start: string, months: AnnoLuceForecast["window"]["months"]) {
  const month = Number(start.slice(5, 7));
  const name = MONTH_SHORT[month - 1] ?? start;
  const years = new Set(months.map((item) => item.start.slice(0, 4)));
  if (months.length > 12 || years.size > 1) return monthCardIt(start);
  return name;
}

function euroKwh(value: number) {
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: 4 })} €/kWh`;
}

function inferPlan(
  plan: string | null | undefined,
  values: { f1?: number | null; f2?: number | null; f3?: number | null; f23?: number | null },
) {
  if (plan && plan !== "monoraria") return plan;
  if (values.f1 != null || values.f2 != null || values.f3 != null) return "fasce";
  if (values.f23 != null) return "bioraria";
  return plan ?? null;
}

function bandPrices(
  plan: string | null | undefined,
  values: { f0?: number | null; f1?: number | null; f2?: number | null; f3?: number | null; f23?: number | null },
  prefix: string,
) {
  const entries: Array<[string, number]> = [];
  if (plan === "fasce") {
    if (values.f1 != null) entries.push(["F1", values.f1]);
    if (values.f2 != null) entries.push(["F2", values.f2]);
    if (values.f3 != null) entries.push(["F3", values.f3]);
  } else if (plan === "bioraria") {
    if (values.f1 != null) entries.push(["F1", values.f1]);
    if (values.f23 != null) entries.push(["F2/F3", values.f23]);
  }
  const distinct = new Set(entries.map(([, value]) => value));
  if (entries.length > 1 && distinct.size > 1) {
    return entries.map(([label, value]) => `${label} ${prefix}${euroKwh(value)}`).join(" · ");
  }
  const single = values.f0 ?? entries[0]?.[1] ?? values.f1 ?? values.f2 ?? values.f3 ?? values.f23;
  if (single == null) return null;
  return `${prefix}${euroKwh(single)}`;
}

function discountLabel(offer: AnnoLuceCurrentOfferInput) {
  if (offer.discount_eur == null || !(offer.discount_eur > 0)) return null;
  const amount = `${offer.discount_eur.toLocaleString("it-IT", { maximumFractionDigits: 2 })} €`;
  const kind =
    offer.discount_kind === "month" ? "/mese" : offer.discount_kind === "year" ? "/anno" : offer.discount_kind === "una_tantum" ? " una tantum" : "";
  const expiry = offer.discount_expires_month ? ` fino a ${monthCardIt(`${offer.discount_expires_month}-01`)}` : "";
  return `${amount}${kind}${expiry}`;
}

export type ParamsRow = { label: string; value: string };

export function currentTariffRows(forecast: AnnoLuceForecast): ParamsRow[] {
  const current = forecast.current;
  if (!current) return [];
  const custom = (forecast.input?.custom_offers ?? []).find(
    (offer) => offer.id && offer.id === (forecast.input?.current_offer_id ?? current.offerCode),
  );
  const input = custom ?? forecast.input?.current_offer;
  const rows: ParamsRow[] = [];
  const code = current.offerCode?.trim();
  if (custom?.name) rows.push({ label: "Offerta", value: custom.name });
  else if (code && current.name && current.name !== "Contratto attuale") {
    rows.push({ label: "Offerta", value: current.name });
  }
  if (custom?.seller) rows.push({ label: "Venditore", value: custom.seller });
  const priceType = input?.price_type ?? current.priceType;
  const bandValues = {
    f1: priceType === "variable" ? input?.spread_f1_eur_kwh : input?.energy_f1_eur_kwh,
    f2: priceType === "variable" ? input?.spread_f2_eur_kwh : input?.energy_f2_eur_kwh,
    f3: priceType === "variable" ? input?.spread_f3_eur_kwh : input?.energy_f3_eur_kwh,
    f23: priceType === "variable" ? input?.spread_f23_eur_kwh : input?.energy_f23_eur_kwh,
  };
  const plan = input?.band_structure ?? inferPlan(current.plan, bandValues);
  if (priceType || plan) {
    const type = priceType === "variable" ? "Variabile" : priceType === "fixed" ? "Fisso" : null;
    rows.push({ label: "Tipo", value: [type, plan].filter(Boolean).join(", ") });
  }
  const price =
    priceType === "variable"
      ? bandPrices(
          plan,
          {
            f0: input?.spread_eur_kwh ?? current.spreadEurKwh,
            f1: input?.spread_f1_eur_kwh,
            f2: input?.spread_f2_eur_kwh,
            f3: input?.spread_f3_eur_kwh,
            f23: input?.spread_f23_eur_kwh,
          },
          "PUN + ",
        )
      : bandPrices(
          plan,
          {
            f0: input?.energy_eur_kwh ?? current.energyEurKwh,
            f1: input?.energy_f1_eur_kwh,
            f2: input?.energy_f2_eur_kwh,
            f3: input?.energy_f3_eur_kwh,
            f23: input?.energy_f23_eur_kwh,
          },
          "",
        );
  if (price) rows.push({ label: "Prezzo energia", value: price });
  const pcv =
    current.pcvEurYear ??
    input?.pcv_eur_year ??
    (input?.pcv_eur_month != null ? input.pcv_eur_month * 12 : null);
  if (pcv != null) {
    rows.push({ label: "Quota fissa", value: `${Math.round(pcv).toLocaleString("it-IT")} €/anno` });
  }
  const discount = input ? discountLabel(input) : null;
  if (discount) rows.push({ label: "Sconto", value: discount });
  return rows;
}

export function preferenceRows(forecast: AnnoLuceForecast): ParamsRow[] {
  const input = forecast.input;
  const customerType = input?.customer_type ?? forecast.profile.customerType;
  const resident = input?.resident ?? forecast.profile.resident;
  const rows: ParamsRow[] = [
    {
      label: "Cliente",
      value:
        customerType === "business"
          ? "Non domestico"
          : resident
            ? "Domestico, residente"
            : "Domestico, non residente",
    },
  ];
  const cap = input?.cap ?? forecast.profile.cap;
  if (cap) rows.push({ label: "CAP", value: cap });
  const power = input?.contracted_power_kw ?? forecast.profile.powerKw;
  if (power != null) {
    rows.push({ label: "Potenza", value: `${power.toLocaleString("it-IT", { maximumFractionDigits: 1 })} kW` });
  }
  const price = input?.price_type;
  const preferred = input?.preferred_price_type;
  if (price === "fixed" || price === "variable") {
    rows.push({
      label: "Prezzo",
      value: price === "fixed" ? "Solo fisso" : "Solo variabile",
    });
  } else if (preferred === "fixed" || preferred === "variable") {
    const kind = preferred === "fixed" ? "Fisso" : "Variabile";
    const tolerance = input?.price_type_tolerance_eur;
    rows.push({
      label: "Prezzo",
      value:
        tolerance != null
          ? `${kind}, fino a ${tolerance.toLocaleString("it-IT", { maximumFractionDigits: 2 })} € in più`
          : `Preferibilmente ${kind.toLowerCase()}`,
    });
  } else {
    rows.push({ label: "Prezzo", value: "Indifferente" });
  }
  if (input?.min_fixed_duration_months != null) {
    rows.push({
      label: "Durata minima fisso",
      value: `${input.min_fixed_duration_months} mesi`,
    });
  }
  if (input?.avoid_early_termination_fee === true) {
    rows.push({
      label: "Oneri di recesso",
      value: "Esclusi se dichiarati",
    });
  }
  if (input?.band_structure && input.band_structure !== "any") {
    const labels = { monoraria: "Monoraria", bioraria: "Bioraria", fasce: "Fasce", dinamica: "Dinamica" } as const;
    rows.push({ label: "Fasce", value: labels[input.band_structure] });
  }
  if (input?.market === "free" || input?.market === "placet") {
    rows.push({ label: "Mercato", value: input.market === "free" ? "Mercato libero" : "PLACET" });
  }
  if (input?.green_only === true) rows.push({ label: "Energia", value: "Solo verde" });
  return rows;
}

export function fasciaLine(forecast: AnnoLuceForecast) {
  const shares = forecast.profile.fasciaShares;
  const source = fasciaProvided(forecast) ? "fornite" : "standard";
  return `${pct(shares.f1)} / ${pct(shares.f2)} / ${pct(shares.f3)} (${source})`;
}

