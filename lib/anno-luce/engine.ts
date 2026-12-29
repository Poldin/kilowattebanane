import { estimateOfferBill, kernelBandPrices, type BillMonthBreakdown } from "@/lib/offerte/bill";
import type { PunForwardBlend } from "@/lib/offerte/forward";
import type { RegulatedStack } from "@/lib/offerte/regulated";
import type { PunShape } from "@/lib/offerte/shape";
import { currentOfferReady, currentOfferSconti, kernelFromCurrentOffer } from "@/lib/anno-luce/current-offer";
import { distributeConsumption, parseHouseholdProfile } from "@/lib/anno-luce/profiles";
import type {
  AnnoLuceForecast,
  AnnoLuceInput,
  AnnoLuceMonthBreakdown,
  AnnoLuceOfferBundle,
  AnnoLuceOfferForecast,
  AnnoLuceVerdict,
  AnnoLuceWindowMonth,
} from "@/lib/anno-luce/types";
import { buildWindowMonths, italianDate, resolveActivation, windowLabel } from "@/lib/anno-luce/window";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { forwardSourceShortLabel } from "@/lib/offerte/forward-source";

export const ANNO_LUCE_PUN_LOW = 0.8;
export const ANNO_LUCE_PUN_HIGH = 1.2;
export const ANNO_LUCE_NEGLIGIBLE_EUR = 24;
export const ANNO_LUCE_NEGLIGIBLE_PCT = 0.03;

export const ANNO_LUCE_DISCLAIMER =
  "Stima indicativa sui 12 mesi, non è consulenza e non è un'offerta vincolante. I totali delle offerte variabili sono una previsione sulla curva futures, con un intervallo: non sono una promessa di prezzo. Verifica condizioni e disponibilità sul sito del venditore o sul Portale Offerte prima di sottoscrivere.";

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

/** Round monthly bill parts to cents and nudge the largest part so they sum to `monthEur`. */
function roundMonthBreakdown(raw: BillMonthBreakdown, monthEur: number): AnnoLuceMonthBreakdown {
  const energyEur = round2(raw.energyEur);
  const pcvEur = round2(raw.pcvEur);
  const regulatedEur = round2(raw.regulatedEur);
  const taxesEur = round2(raw.taxesEur);
  let discountsEur = round2(raw.discountsEur);
  if (discountsEur === 0) discountsEur = 0;
  const residual = round2(monthEur - (energyEur + pcvEur + regulatedEur + taxesEur + discountsEur));
  if (residual === 0) {
    return { energyEur, pcvEur, regulatedEur, taxesEur, discountsEur };
  }
  const parts: Array<keyof AnnoLuceMonthBreakdown> = [
    "energyEur",
    "pcvEur",
    "regulatedEur",
    "taxesEur",
    "discountsEur",
  ];
  const rounded = { energyEur, pcvEur, regulatedEur, taxesEur, discountsEur };
  let adjust: keyof AnnoLuceMonthBreakdown = "taxesEur";
  for (const key of parts) {
    if (Math.abs(rounded[key]) > Math.abs(rounded[adjust])) adjust = key;
  }
  rounded[adjust] = round2(rounded[adjust] + residual);
  if (rounded.discountsEur === 0) rounded.discountsEur = 0;
  return rounded;
}

function round0(value: number) {
  return Math.round(value);
}

export function scaleForward(forward: PunForwardBlend, factor: number): PunForwardBlend {
  const scale = (value: number | null) => (value == null ? null : value * factor);
  return {
    ...forward,
    punEurMwh: scale(forward.punEurMwh),
    punEurKwh: scale(forward.punEurKwh),
    quarters: forward.quarters.map((quarter) => ({
      ...quarter,
      baseloadEurMwh: scale(quarter.baseloadEurMwh),
    })),
    months: forward.months.map((month) => ({
      ...month,
      punEurMwh: scale(month.punEurMwh),
      punEurKwh: scale(month.punEurKwh),
    })),
  };
}

export function alignForwardToWindow(forward: PunForwardBlend, window: AnnoLuceWindowMonth[]): PunForwardBlend {
  const byStart = new Map(forward.months.map((month) => [month.start, month]));
  let last = forward.punEurKwh;
  const months = window.map((month) => {
    const found = byStart.get(month.start);
    if (found?.punEurKwh != null) last = found.punEurKwh;
    const punEurKwh = found?.punEurKwh ?? last;
    return {
      start: month.start,
      punEurMwh: punEurKwh == null ? null : punEurKwh * 1000,
      punEurKwh,
    };
  });
  return { ...forward, months };
}

function priceOffer(
  bundle: AnnoLuceOfferBundle,
  options: {
    annualKwh: number;
    kwhByMonth: number[];
    calendarShares: number[];
    fasciaShares: { f1: number; f2: number; f3: number };
    powerKw: number;
    regulated: RegulatedStack;
    forward: PunForwardBlend;
    shape: PunShape | null;
    window: AnnoLuceWindowMonth[];
  },
): AnnoLuceOfferForecast | null {
  const bill = estimateOfferBill(bundle.kernel, {
    consumoKwh: options.annualKwh,
    potenzaKw: options.powerKw,
    shares: options.fasciaShares,
    profilo: "standard",
    regulated: options.regulated,
    forward: options.forward,
    shape: options.shape,
    sconti: bundle.sconti,
    durataMesi: 12,
    calendarMonthShares: options.calendarShares,
  });
  if (!bill) return null;

  const months = options.window.map((month, index) => {
    const point = bill.months[index];
    const eur = round2(point?.eur ?? 0);
    return {
      index: month.index,
      start: month.start,
      label: month.label,
      kwh: round2(options.kwhByMonth[index] ?? 0),
      eur,
      punEurKwh: point?.punEurKwh ?? null,
      breakdown: point?.breakdown ? roundMonthBreakdown(point.breakdown, eur) : undefined,
    };
  });

  let annualEurLow: number | null = null;
  let annualEurHigh: number | null = null;
  if (bundle.kernel.variabile) {
    const low = estimateOfferBill(bundle.kernel, {
      consumoKwh: options.annualKwh,
      potenzaKw: options.powerKw,
      shares: options.fasciaShares,
      profilo: "standard",
      regulated: options.regulated,
      forward: scaleForward(options.forward, ANNO_LUCE_PUN_LOW),
      shape: options.shape,
      sconti: bundle.sconti,
      durataMesi: 12,
      calendarMonthShares: options.calendarShares,
    });
    const high = estimateOfferBill(bundle.kernel, {
      consumoKwh: options.annualKwh,
      potenzaKw: options.powerKw,
      shares: options.fasciaShares,
      profilo: "standard",
      regulated: options.regulated,
      forward: scaleForward(options.forward, ANNO_LUCE_PUN_HIGH),
      shape: options.shape,
      sconti: bundle.sconti,
      durataMesi: 12,
      calendarMonthShares: options.calendarShares,
    });
    annualEurLow = low ? round2(low.annualEur) : null;
    annualEurHigh = high ? round2(high.annualEur) : null;
  }

  const bands = kernelBandPrices(bundle.kernel);
  const firstBand = bands.f0 ?? bands.f1 ?? bands.f23 ?? bands.f2 ?? bands.f3;
  return {
    role: bundle.role,
    source: bundle.role === "current" ? "current" : bundle.kernel.source,
    offerCode: bundle.kernel.codOfferta === "CURRENT" ? null : bundle.kernel.codOfferta,
    name: bundle.name,
    seller: bundle.seller,
    priceType: bundle.kernel.variabile ? "variable" : "fixed",
    plan: bundle.kernel.plan,
    url: bundle.url,
    annualEur: round2(bill.annualEur),
    annualEurLow,
    annualEurHigh,
    months,
    highlights: bundle.highlights ?? [],
    discountNotes: bundle.discountNotes ?? [],
    pcvEurYear: round2(bundle.kernel.eurYearFixed),
    energyEurKwh: firstBand?.fisso ?? null,
    spreadEurKwh: firstBand?.spread ?? null,
  };
}

function pickRecommended(
  bestFixed: AnnoLuceOfferForecast | null,
  bestVariable: AnnoLuceOfferForecast | null,
  pref: AnnoLuceInput["price_type"],
) {
  if (pref === "fixed") return bestFixed ?? bestVariable;
  if (pref === "variable") return bestVariable ?? bestFixed;
  if (bestFixed && bestVariable) {
    return bestFixed.annualEur <= bestVariable.annualEur ? bestFixed : bestVariable;
  }
  return bestFixed ?? bestVariable;
}

function verdictOf(
  current: AnnoLuceOfferForecast | null,
  recommended: AnnoLuceOfferForecast | null,
  windowLabelText: string,
): AnnoLuceVerdict {
  if (!recommended) {
    return {
      kind: "compare_only",
      title: "Nessuna offerta confrontabile",
      summary: "Non abbiamo trovato offerte attive per questo profilo. Riprova con il CAP o senza filtri.",
      savingsEur: null,
      savingsPct: null,
    };
  }
  if (!current) {
    return {
      kind: "compare_only",
      title: `Nei 12 mesi da ${windowLabelText} la migliore offerta costa ${round0(recommended.annualEur)} €`,
      summary:
        "Manca il contratto attuale: confrontiamo solo le offerte di mercato. Aggiungi prezzo, PCV e tipo (fisso o variabile) per sapere se conviene cambiare.",
      savingsEur: null,
      savingsPct: null,
    };
  }

  const savingsEur = round2(current.annualEur - recommended.annualEur);
  const savingsPct = current.annualEur > 0 ? Math.round((savingsEur / current.annualEur) * 1000) / 10 : 0;
  const negligible = Math.max(ANNO_LUCE_NEGLIGIBLE_EUR, current.annualEur * ANNO_LUCE_NEGLIGIBLE_PCT);
  if (savingsEur < negligible) {
    return {
      kind: "stay",
      title: "Sei già messo bene, non conviene cambiare",
      summary:
        savingsEur <= 0
          ? `Restando dove sei spendi ${round0(current.annualEur)} € in 12 mesi; la migliore alternativa costa ${round0(recommended.annualEur)} €.`
          : `Il risparmio stimato è ${round0(savingsEur)} € in 12 mesi (${String(savingsPct).replace(".", ",")}%), sotto la soglia in cui il cambio vale la pena.`,
      savingsEur,
      savingsPct,
    };
  }
  return {
    kind: "switch",
    title: `Cambiando ora risparmi circa ${round0(savingsEur)} € in 12 mesi`,
    summary: `Se cambi ora, il contratto parte a ${windowLabelText.split(" – ")[0]}. Nei 12 mesi spendi ${round0(recommended.annualEur)} € invece di ${round0(current.annualEur)} € (risparmio ${round0(savingsEur)} €, ${String(savingsPct).replace(".", ",")}%).`,
    savingsEur,
    savingsPct,
  };
}

export function buildAnnoLuceForecast(options: {
  input: AnnoLuceInput;
  now?: Date;
  regulated: RegulatedStack;
  forward: PunForwardBlend;
  shape: PunShape | null;
  currentBundle?: AnnoLuceOfferBundle | null;
  bestFixed?: AnnoLuceOfferBundle | null;
  bestVariable?: AnnoLuceOfferBundle | null;
}): AnnoLuceForecast {
  const customerType = options.input.customer_type === "business" ? "business" : "household";
  const activation = resolveActivation({
    now: options.now,
    startMonth: options.input.start_month,
    customerType,
  });
  const window = buildWindowMonths(activation.startMonth);
  const householdProfile = parseHouseholdProfile(options.input.household_profile);
  const consumption = distributeConsumption({
    window,
    annualKwh: options.input.annual_consumption_kwh,
    monthlyKwh: options.input.monthly_kwh,
    householdProfile,
    consumptionByBand: options.input.consumption_by_band,
  });
  const powerKw = clampPotenzaKw(
    options.input.contracted_power_kw ?? (customerType === "business" ? 6 : 3),
    customerType === "business" ? "non domestico" : "domestico",
  );
  const resident = customerType === "household" && options.input.resident !== false;
  const forward = alignForwardToWindow(options.forward, window);
  const priceOpts = {
    annualKwh: consumption.annualKwh,
    kwhByMonth: consumption.kwhByMonth,
    calendarShares: consumption.calendarShares,
    fasciaShares: consumption.fasciaShares,
    powerKw,
    regulated: options.regulated,
    forward,
    shape: options.shape,
    window,
  };

  let currentBundle = options.currentBundle ?? null;
  if (!currentBundle && currentOfferReady(options.input.current_offer) && !options.input.current_offer?.offer_code) {
    const current = options.input.current_offer!;
    currentBundle = {
      kernel: kernelFromCurrentOffer(current),
      sconti: currentOfferSconti(current, window),
      name: "Contratto attuale",
      seller: null,
      url: null,
      role: "current",
      discountNotes:
        current.discount_eur && current.discount_expires_month
          ? [`Sconto fino a ${current.discount_expires_month}`]
          : current.discount_eur
            ? ["Sconto sul contratto attuale incluso"]
            : [],
    };
  }

  const current = currentBundle ? priceOffer({ ...currentBundle, role: "current" }, priceOpts) : null;
  const bestFixed = options.bestFixed ? priceOffer({ ...options.bestFixed, role: "best_fixed" }, priceOpts) : null;
  const bestVariable = options.bestVariable
    ? priceOffer({ ...options.bestVariable, role: "best_variable" }, priceOpts)
    : null;
  const recommendedRaw = pickRecommended(bestFixed, bestVariable, options.input.price_type ?? "any");
  const recommended = recommendedRaw ? { ...recommendedRaw, role: "best" as const } : null;
  const label = windowLabel(window[0]!.start, window[11]!.start);

  const assumptions = [
    activation.note,
    `Finestra: ${label}. Dodici mesi di calendario, ciascuno contato per intero.`,
    consumption.consumptionSource === "monthly"
      ? "Consumi mensili espliciti sulla finestra di 12 mesi."
      : `Consumi distribuiti con il profilo ${householdProfile.replaceAll("_", " ")}.`,
    "Componenti regolate ARERA (rete, oneri, accise, IVA) e perdite di rete come nel motore offerte del sito.",
    "PCV qui è la quota fissa commerciale del venditore, non il corrispettivo di maggior tutela.",
    options.forward.asOf
      ? `Curva futures PUN al ${italianDate(options.forward.asOf)}${forwardSourceShortLabel(options.forward.source) ? ` (${forwardSourceShortLabel(options.forward.source)})` : ""}.`
      : "Curva futures PUN: media disponibile.",
    `Offerte variabili: scenario basso/alto = PUN futures −${Math.round((1 - ANNO_LUCE_PUN_LOW) * 100)}% / +${Math.round((ANNO_LUCE_PUN_HIGH - 1) * 100)}%.`,
    "Lo snapshot della pagina non contiene nome, email, POD o indirizzo. Senza aggiornamenti mensili il link scade dopo 30 giorni.",
  ];

  const caveats: string[] = [];
  if (current?.discountNotes.length) caveats.push(...current.discountNotes);
  if (recommended?.priceType === "variable") {
    caveats.push("L'offerta consigliata è variabile: il totale è una previsione con intervallo, non un prezzo bloccato.");
  }
  if (bestFixed && bestVariable) {
    caveats.push(
      `Miglior fisso ${round0(bestFixed.annualEur)} € · miglior variabile ${round0(bestVariable.annualEur)} €` +
        (bestVariable.annualEurLow != null && bestVariable.annualEurHigh != null
          ? ` (variabile ${round0(bestVariable.annualEurLow)}–${round0(bestVariable.annualEurHigh)} €)`
          : ""),
    );
  }
  if (!options.input.cap) {
    caveats.push("Senza CAP confrontiamo solo le offerte valide in tutta Italia.");
  }

  return {
    version: 1,
    computedAt: new Date(options.now ?? Date.now()).toISOString(),
    input: options.input,
    window: {
      startMonth: activation.startMonth,
      endMonth: window[11]!.yearMonth,
      label,
      activationDate: activation.activationDate,
      activationRule: activation.rule,
      activationNote: activation.note,
      months: window,
    },
    profile: {
      annualKwh: round2(consumption.annualKwh),
      kwhByMonth: consumption.kwhByMonth.map(round2),
      householdProfile,
      fasciaShares: consumption.fasciaShares,
      powerKw,
      resident,
      customerType,
      cap: options.input.cap?.trim() || null,
      consumptionSource: consumption.consumptionSource,
    },
    current,
    recommended,
    bestFixed,
    bestVariable,
    verdict: verdictOf(current, recommended, label),
    assumptions,
    caveats,
    disclaimer: ANNO_LUCE_DISCLAIMER,
  };
}
