import { formatAverageEurPerKwh } from "@/lib/anno-luce/average-price";
import { formatBillKwh, pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { inputFromForecast } from "@/lib/anno-luce/input";
import { fasciaDisplay } from "@/lib/anno-luce/params-panel";
import { ANNO_LUCE_PROFILE_LABEL } from "@/lib/anno-luce/profiles";
import type {
  AnnoLuceForecast,
  AnnoLuceInput,
  AnnoLuceMonthBreakdown,
  AnnoLuceOfferForecast,
} from "@/lib/anno-luce/types";

const euro2 = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kwh1 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

export function annoLuceCopyMarkdown(options: {
  pageUrl: string;
  forecast: AnnoLuceForecast;
  selectedOffers: AnnoLuceOfferForecast[];
  editedInput?: AnnoLuceInput;
  nextUpdateAt?: string | null;
  mcpInstructions?: string | null;
  includeNotes?: boolean;
}) {
  const input = options.editedInput ?? inputFromForecast(options.forecast);
  const lines: string[] = ["# Stima Luce by Kilowatt e Banane", options.pageUrl];
  if (options.mcpInstructions) {
    lines.push("", options.mcpInstructions);
  }
  lines.push(
    "",
    "## Parametri",
    ...parameterLines(input, options.forecast, options.includeNotes === true),
    "",
    "## Periodo",
    options.forecast.window.label,
    `Attivazione: ${options.forecast.window.activationDate}`,
  );
  if (options.nextUpdateAt) {
    lines.push(`Prossimo aggiornamento: ${formatDay(options.nextUpdateAt)}`);
  }
  lines.push("", "## Offerte selezionate");
  if (options.selectedOffers.length === 0) {
    lines.push("Nessuna offerta selezionata.");
  }
  for (const offer of options.selectedOffers) {
    lines.push(`### ${offerTitle(offer)}`);
    lines.push(`- Totale ${options.forecast.window.months.length} mesi: ${euro2.format(offer.annualEur)} €`);
    const average =
      offer.priced === false || offer.months.length === 0
        ? null
        : formatAverageEurPerKwh(offer.annualEur, options.forecast.profile.annualKwh);
    if (average) lines.push(`- Prezzo medio: ${average}`);
    if (offer.offerCode) lines.push(`- Codice: ${offer.offerCode}`);
    if (offer.custom) lines.push("- Inserita dall'agente");
    else if (offer.addedBy === "agent") lines.push("- Aggiunta dall'agente");
    else if (offer.addedBy === "platform") lines.push("- Suggerita dalla piattaforma");
    if (offer.unavailable) lines.push(`- Non più sul mercato: ${offer.unavailableReason ?? "sì"}`);
    if (options.includeNotes && offer.notes?.length) {
      lines.push("- Tieni presente che:");
      for (const note of offer.notes) lines.push(`  - ${note}`);
    }
    if (offer.annualEurLow != null && offer.annualEurHigh != null) {
      lines.push(`- Intervallo: ${euro2.format(offer.annualEurLow)}–${euro2.format(offer.annualEurHigh)} €`);
    }
    if (offer.seller) lines.push(`- Venditore: ${offer.seller}`);
    lines.push(`- Tipo: ${offer.priceType === "variable" ? "prezzo variabile" : "prezzo fisso"}`);
  }

  const pastMonths =
    options.forecast.pastMonths ??
    pastMonthsFromBills(options.forecast.input?.past_bills, options.forecast.window.startMonth);
  if (pastMonths.length > 0) {
    lines.push("", "## Mesi reali");
    for (const month of pastMonths) {
      lines.push(`### ${month.labelLong}`);
      lines.push(`- kWh consumati: ${formatBillKwh(month.kwh)}`);
      lines.push(
        `- €/kWh: ${
          month.eurPerKwh == null
            ? "n.d."
            : month.eurPerKwh.toLocaleString("it-IT", { minimumFractionDigits: 3, maximumFractionDigits: 3 })
        }`,
      );
      lines.push(`- Totale: ${month.eur == null ? "n.d." : `${euro2.format(month.eur)} €`}`);
      lines.push("");
    }
  }

  lines.push("", "## Mese per mese");
  for (const [index, month] of options.forecast.window.months.entries()) {
    lines.push(`### ${month.labelLong}`);
    lines.push(`- kWh: ${kwh1.format(options.forecast.profile.kwhByMonth[index] ?? 0)}`);
    for (const offer of options.selectedOffers) {
      const cash = offer.months[index];
      lines.push(`- ${offerTitle(offer)}: ${euro2.format(cash?.eur ?? 0)} €`);
      if (cash?.breakdown) lines.push(...breakdownLines(cash.breakdown));
    }
    lines.push("");
  }

  lines.push(options.forecast.disclaimer);
  return lines.join("\n").trim() + "\n";
}

function parameterLines(input: AnnoLuceInput, forecast: AnnoLuceForecast, includeNotes: boolean) {
  const monthly = input.monthly_kwh;
  const lines = [
    monthly?.length
      ? `- Consumo mensile (kWh): ${monthly
          .map((item) => {
            if (typeof item === "number") return item;
            if (item.kwh != null) return item.kwh;
            return "—";
          })
          .join(", ")}`
      : `- Consumo annuo: ${input.annual_consumption_kwh ?? yearlyFromPeriod(forecast.profile.annualKwh, forecast.window.months.length)} kWh`,
    `- Consumo del periodo: ${forecast.profile.annualKwh} kWh`,
    `- Periodo: ${forecast.window.months.length} mesi`,
    `- Profilo: ${ANNO_LUCE_PROFILE_LABEL[input.household_profile ?? forecast.profile.householdProfile]}`,
    `- Potenza: ${input.contracted_power_kw ?? forecast.profile.powerKw} kW`,
    `- Residente: ${(input.resident ?? forecast.profile.resident) ? "sì" : "no"}`,
    `- Tipo cliente: ${(input.customer_type ?? forecast.profile.customerType) === "business" ? "non domestico" : "domestico"}`,
    `- CAP: ${input.cap ?? forecast.profile.cap ?? "non indicato"}`,
  ];
  if (input.consumption_by_band) {
    const band = input.consumption_by_band;
    lines.push(`- Fasce F1/F2/F3: ${band.f1} / ${band.f2} / ${band.f3} kWh`);
  }
  const fascia = fasciaDisplay(forecast);
  if (fascia.mode !== "constant") {
    lines.push(`- ${fascia.sentence}`);
    lines.push(
      `- Fasce per mese: ${forecast.window.months
        .map((month, index) => (fascia.monthSplits[index] ? `${month.label} ${fascia.monthSplits[index]}` : null))
        .filter(Boolean)
        .join(", ")}`,
    );
  }
  if (input.price_type === "fixed" || input.price_type === "variable") {
    lines.push(`- Prezzo: ${input.price_type === "fixed" ? "solo fisso" : "solo variabile"}`);
  } else if (input.preferred_price_type === "fixed" || input.preferred_price_type === "variable") {
    const kind = input.preferred_price_type === "fixed" ? "fisso" : "variabile";
    lines.push(
      input.price_type_tolerance_eur != null
        ? `- Prezzo: ${kind}, fino a ${input.price_type_tolerance_eur} € in più`
        : `- Prezzo: preferibilmente ${kind}`,
    );
  } else {
    lines.push("- Prezzo: indifferente");
  }
  if (input.min_fixed_duration_months != null) {
    lines.push(`- Durata minima fisso: ${input.min_fixed_duration_months} mesi`);
  }
  if (input.avoid_early_termination_fee === true) {
    lines.push("- Oneri di recesso: esclusi se dichiarati");
  }
  if (includeNotes) {
    if (input.method_note) lines.push(`- Modalità di calcolo: ${input.method_note}`);
    if (input.estimate_notes) lines.push(`- Note sui consumi: ${input.estimate_notes}`);
    if (input.preference_notes) lines.push(`- Note sulle preferenze: ${input.preference_notes}`);
  }
  if (input.current_offer_id || input.current_offer) {
    const custom = (input.custom_offers ?? []).find((offer) => offer.id && offer.id === input.current_offer_id);
    const offer = custom ?? input.current_offer;
    const bits = [
      custom?.name ? custom.name : null,
      custom?.seller ? custom.seller : null,
      offer?.offer_code ? `codice ${offer.offer_code}` : input.current_offer_id ? `codice ${input.current_offer_id}` : null,
      offer?.price_type ? offer.price_type : null,
      offer?.energy_eur_kwh != null ? `energia ${offer.energy_eur_kwh} €/kWh` : null,
      offer?.spread_eur_kwh != null ? `spread ${offer.spread_eur_kwh} €/kWh` : null,
      offer?.pcv_eur_year != null ? `PCV ${offer.pcv_eur_year} €/anno` : null,
      offer?.pcv_eur_month != null ? `PCV ${offer.pcv_eur_month} €/mese` : null,
    ].filter(Boolean);
    lines.push(`- Offerta attuale: ${bits.join(", ") || "indicata"}`);
  }
  return lines;
}

function yearlyFromPeriod(periodKwh: number, months: number) {
  if (!(months > 0)) return periodKwh;
  return Math.round(((periodKwh * 12) / months) * 100) / 100;
}

function offerTitle(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") return "Contratto attuale";
  return offer.name;
}

function breakdownLines(breakdown: AnnoLuceMonthBreakdown) {
  const rows = [
    `  - Energia: ${euro2.format(breakdown.energyEur)} €`,
    `  - Quota fissa (PCV): ${euro2.format(breakdown.pcvEur)} €`,
    `  - Rete e oneri ARERA: ${euro2.format(breakdown.regulatedEur)} €`,
    `  - Imposte e IVA: ${euro2.format(breakdown.taxesEur)} €`,
  ];
  if (breakdown.discountsEur !== 0) {
    rows.push(`  - Sconti: ${euro2.format(breakdown.discountsEur)} €`);
  }
  return rows;
}

function formatDay(iso: string) {
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(iso));
}
