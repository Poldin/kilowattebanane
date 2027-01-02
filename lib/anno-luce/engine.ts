import { estimateOfferBill, kernelBandPrices, type BillMonthBreakdown } from "@/lib/offerte/bill";
import type { PunForwardBlend } from "@/lib/offerte/forward";
import type { RegulatedStack } from "@/lib/offerte/regulated";
import type { PunShape } from "@/lib/offerte/shape";
import { pastMonthsFromBills, sanitizePastBills } from "@/lib/anno-luce/bills";
import { currentOfferHasManualPrices, currentOfferSconti, kernelFromCurrentOffer } from "@/lib/anno-luce/current-offer";
import {
  distributeConsumption,
  fasciaSharesFromPastBills,
  fasciaSharesVary,
  monthlyKwhWithBandTotals,
  parseHouseholdProfile,
  weightedFasciaShares,
} from "@/lib/anno-luce/profiles";
import type {
  AnnoLuceForecast,
  AnnoLuceInput,
  AnnoLuceMonthBreakdown,
  AnnoLuceMonthKwh,
  AnnoLuceOfferBundle,
  AnnoLuceOfferForecast,
  AnnoLuceVerdict,
  AnnoLuceWindowMonth,
} from "@/lib/anno-luce/types";

function monthlyRowsHaveBands(monthly: Array<number | AnnoLuceMonthKwh> | undefined) {
  return Boolean(
    monthly?.some((item) => typeof item !== "number" && (item.f1 != null || item.f2 != null || item.f3 != null)),
  );
}
import { buildWindowMonths, italianDate, resolveActivation, windowLabel } from "@/lib/anno-luce/window";
import {
  ANNO_LUCE_CURRENT_KEY,
  notesForOffer,
  ANNO_LUCE_ESTIMATE_NOTE_MAX,
  ANNO_LUCE_METHOD_NOTE_MAX,
  parseHorizonMonths,
  sanitizeEstimateText,
  sanitizeOfferNotes,
} from "@/lib/anno-luce/selection";
import { clampPotenzaKw } from "@/lib/offerte/potenza";
import { forwardSourceShortLabel } from "@/lib/offerte/forward-source";
import {
  ANNO_LUCE_FEE_DISCLAIMER,
  conditionsEndBeforeHorizon,
  constraintFlagsForOffer,
  pickChosenByPreference,
  priceTypeGapFromOffers,
  softPricePreferenceActive,
} from "@/lib/anno-luce/preferences";

export const ANNO_LUCE_PUN_LOW = 0.8;
export const ANNO_LUCE_PUN_HIGH = 1.2;
export const ANNO_LUCE_NEGLIGIBLE_EUR = 24;
export const ANNO_LUCE_NEGLIGIBLE_PCT = 0.03;

export const ANNO_LUCE_DISCLAIMER =
  "Stima indicativa sul periodo scelto, non è consulenza e non è un'offerta vincolante. I totali delle offerte variabili sono una previsione sulla curva futures, con un intervallo: non sono una promessa di prezzo. Verifica condizioni e disponibilità sul sito del venditore o sul Portale Offerte prima di sottoscrivere.";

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
  return alignForwardToWindowDetailed(forward, window).forward;
}

export function alignForwardToWindowDetailed(
  forward: PunForwardBlend,
  window: AnnoLuceWindowMonth[],
): { forward: PunForwardBlend; filledMonths: string[]; publishedMonths: string[] } {
  const byStart = new Map(forward.months.map((month) => [month.start, month]));
  const published = new Set(
    forward.months
      .filter((month) => month.punEurKwh != null && month.quoted !== false)
      .map((month) => month.start),
  );
  let last = forward.punEurKwh;
  const filledMonths: string[] = [];
  const publishedMonths: string[] = [];
  const months = window.map((month) => {
    const found = byStart.get(month.start);
    if (found?.punEurKwh != null && published.has(month.start)) {
      last = found.punEurKwh;
      publishedMonths.push(month.yearMonth);
    } else {
      filledMonths.push(month.yearMonth);
    }
    const punEurKwh = found?.punEurKwh ?? last;
    return {
      start: month.start,
      punEurMwh: punEurKwh == null ? null : punEurKwh * 1000,
      punEurKwh,
    };
  });
  return { forward: { ...forward, months }, filledMonths, publishedMonths };
}

function priceOffer(
  bundle: AnnoLuceOfferBundle,
  options: {
    annualKwh: number;
    kwhByMonth: number[];
    calendarShares: number[];
    fasciaShares: { f1: number; f2: number; f3: number };
    fasciaSharesByMonth: Array<{ f1: number; f2: number; f3: number }>;
    powerKw: number;
    regulated: RegulatedStack;
    forward: PunForwardBlend;
    shape: PunShape | null;
    window: AnnoLuceWindowMonth[];
  },
): AnnoLuceOfferForecast | null {
  if (bundle.priced === false) {
    return {
      role: bundle.role,
      source: bundle.custom ? "custom" : bundle.role === "current" ? "current" : bundle.kernel.source,
      addedBy: bundle.addedBy,
      custom: bundle.custom === true,
      offerCode: bundle.kernel.codOfferta,
      name: bundle.name,
      seller: bundle.seller,
      priceType: bundle.kernel.variabile ? "variable" : "fixed",
      plan: bundle.kernel.plan,
      url: bundle.url,
      annualEur: 0,
      annualEurLow: null,
      annualEurHigh: null,
      months: [],
      highlights: bundle.highlights ?? [],
      discountNotes: [],
      pcvEurYear: null,
      energyEurKwh: null,
      spreadEurKwh: null,
      unavailable: true,
      unavailableReason: bundle.unavailableReason ?? "Questa offerta non è più sul mercato.",
      priced: false,
      conditionsDurationMonths: bundle.conditionsDurationMonths ?? null,
      publishedEarlyTerminationFee: bundle.publishedEarlyTerminationFee === true,
    };
  }
  const yearKwh =
    options.kwhByMonth.slice(0, Math.min(12, options.kwhByMonth.length)).reduce((sum, value) => sum + value, 0) ||
    options.annualKwh;
  const bill = estimateOfferBill(bundle.kernel, {
    consumoKwh: yearKwh,
    potenzaKw: options.powerKw,
    shares: options.fasciaShares,
    profilo: "standard",
    regulated: options.regulated,
    forward: options.forward,
    shape: options.shape,
    sconti: bundle.sconti,
    durataMesi: 12,
    calendarMonthShares: options.calendarShares,
    horizonMonths: options.window.length,
    kwhByMonth: options.kwhByMonth,
    sharesByMonth: options.fasciaSharesByMonth,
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
  const periodEur = round2(months.reduce((sum, month) => sum + month.eur, 0));

  let annualEurLow: number | null = null;
  let annualEurHigh: number | null = null;
  if (bundle.kernel.variabile) {
    const low = estimateOfferBill(bundle.kernel, {
      consumoKwh: yearKwh,
      potenzaKw: options.powerKw,
      shares: options.fasciaShares,
      profilo: "standard",
      regulated: options.regulated,
      forward: scaleForward(options.forward, ANNO_LUCE_PUN_LOW),
      shape: options.shape,
      sconti: bundle.sconti,
      durataMesi: 12,
      calendarMonthShares: options.calendarShares,
      horizonMonths: options.window.length,
      kwhByMonth: options.kwhByMonth,
      sharesByMonth: options.fasciaSharesByMonth,
    });
    const high = estimateOfferBill(bundle.kernel, {
      consumoKwh: yearKwh,
      potenzaKw: options.powerKw,
      shares: options.fasciaShares,
      profilo: "standard",
      regulated: options.regulated,
      forward: scaleForward(options.forward, ANNO_LUCE_PUN_HIGH),
      shape: options.shape,
      sconti: bundle.sconti,
      durataMesi: 12,
      calendarMonthShares: options.calendarShares,
      horizonMonths: options.window.length,
      kwhByMonth: options.kwhByMonth,
      sharesByMonth: options.fasciaSharesByMonth,
    });
    annualEurLow = low ? round2(low.months.reduce((sum, month) => sum + month.eur, 0)) : null;
    annualEurHigh = high ? round2(high.months.reduce((sum, month) => sum + month.eur, 0)) : null;
  }

  const bands = kernelBandPrices(bundle.kernel);
  const firstBand = bands.f0 ?? bands.f1 ?? bands.f23 ?? bands.f2 ?? bands.f3;
  return {
    role: bundle.role,
    source: bundle.custom ? "custom" : bundle.role === "current" ? "current" : bundle.kernel.source,
    addedBy: bundle.addedBy,
    custom: bundle.custom === true,
    offerCode: bundle.kernel.codOfferta === "CURRENT" ? null : bundle.kernel.codOfferta,
    name: bundle.name,
    seller: bundle.seller,
    priceType: bundle.kernel.variabile ? "variable" : "fixed",
    plan: bundle.kernel.plan,
    url: bundle.url,
    annualEur: periodEur,
    unavailable: bundle.unavailable === true,
    unavailableReason: bundle.unavailableReason ?? null,
    priced: true,
    annualEurLow,
    annualEurHigh,
    months,
    highlights: bundle.highlights ?? [],
    discountNotes: bundle.discountNotes ?? [],
    pcvEurYear: round2(bundle.kernel.eurYearFixed),
    energyEurKwh: firstBand?.fisso ?? null,
    spreadEurKwh: firstBand?.spread ?? null,
    conditionsDurationMonths: bundle.conditionsDurationMonths ?? null,
    publishedEarlyTerminationFee: bundle.publishedEarlyTerminationFee === true,
  };
}

function withPreferenceFlags(
  offer: AnnoLuceOfferForecast,
  input: AnnoLuceInput,
  horizonMonths: number,
): AnnoLuceOfferForecast {
  if (offer.custom || offer.source === "custom") {
    return { ...offer, conditionsDurationMonths: null, publishedEarlyTerminationFee: false, constraintFlags: undefined };
  }
  const currentContract = offer.role === "current";
  const flags = constraintFlagsForOffer(
    {
      priceType: offer.priceType,
      conditionsDurationMonths: offer.conditionsDurationMonths ?? null,
      publishedEarlyTerminationFee: offer.publishedEarlyTerminationFee === true,
    },
    currentContract ? {} : input,
    horizonMonths,
    { currentContract },
  );
  return {
    ...offer,
    conditionsEndBeforeHorizon: currentContract
      ? false
      : conditionsEndBeforeHorizon(offer.conditionsDurationMonths, horizonMonths),
    constraintFlags: flags.length > 0 ? flags : undefined,
  };
}

function verdictOf(
  current: AnnoLuceOfferForecast | null,
  recommended: AnnoLuceOfferForecast | null,
  windowLabelText: string,
  horizonMonths: number,
): AnnoLuceVerdict {
  const period = horizonMonths === 12 ? "12 mesi" : `${horizonMonths} mesi`;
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
      title: `Nei ${period} da ${windowLabelText} la migliore offerta costa ${round0(recommended.annualEur)} €`,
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
          ? `Restando dove sei spendi ${round0(current.annualEur)} € in ${period}; la migliore alternativa costa ${round0(recommended.annualEur)} €.`
          : `Il risparmio stimato è ${round0(savingsEur)} € in ${period} (${String(savingsPct).replace(".", ",")}%), sotto la soglia in cui il cambio vale la pena.`,
      savingsEur,
      savingsPct,
    };
  }
  return {
    kind: "switch",
    title: `Cambiando ora risparmi circa ${round0(savingsEur)} € in ${period}`,
    summary: `Se cambi ora, il contratto parte a ${windowLabelText.split(" – ")[0]}. Nei ${period} spendi ${round0(recommended.annualEur)} € invece di ${round0(current.annualEur)} € (risparmio ${round0(savingsEur)} €, ${String(savingsPct).replace(".", ",")}%).`,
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
  comparedBundles?: AnnoLuceOfferBundle[] | null;
}): AnnoLuceForecast {
  const customerType = options.input.customer_type === "business" ? "business" : "household";
  const horizonMonths = parseHorizonMonths(options.input.horizon_months);
  const activation = resolveActivation({
    now: options.now,
    startMonth: options.input.start_month,
    customerType,
  });
  const window = buildWindowMonths(activation.startMonth, horizonMonths);
  const householdProfile = parseHouseholdProfile(options.input.household_profile);
  const consumption = distributeConsumption({
    window,
    annualKwh: options.input.annual_consumption_kwh,
    monthlyKwh: options.input.monthly_kwh,
    householdProfile,
    consumptionByBand: options.input.consumption_by_band,
  });
  const billFasce = fasciaSharesFromPastBills(options.input.past_bills, window);
  const explicitMonthBands = monthlyRowsHaveBands(options.input.monthly_kwh);
  if (billFasce.source !== "standard" && !explicitMonthBands && !options.input.consumption_by_band) {
    consumption.fasciaSharesByMonth = billFasce.sharesByMonth;
    consumption.fasciaShares = weightedFasciaShares(consumption.kwhByMonth, consumption.fasciaSharesByMonth);
  }
  const powerKw = clampPotenzaKw(
    options.input.contracted_power_kw ?? (customerType === "business" ? 6 : 3),
    customerType === "business" ? "non domestico" : "domestico",
  );
  const resident = customerType === "household" && options.input.resident !== false;
  const aligned = alignForwardToWindowDetailed(options.forward, window);
  const forward = aligned.forward;
  const priceOpts = {
    annualKwh: consumption.annualKwh,
    kwhByMonth: consumption.kwhByMonth,
    calendarShares: consumption.calendarShares,
    fasciaShares: consumption.fasciaShares,
    fasciaSharesByMonth: consumption.fasciaSharesByMonth,
    powerKw,
    regulated: options.regulated,
    forward,
    shape: options.shape,
    window,
  };

  let currentBundle = options.currentBundle ?? null;
  if (!currentBundle && currentOfferHasManualPrices(options.input.current_offer)) {
    const current = options.input.current_offer!;
    const custom = (options.input.custom_offers ?? []).find(
      (offer) => offer.id && offer.id === (options.input.current_offer_id ?? current.offer_code),
    );
    currentBundle = {
      kernel: kernelFromCurrentOffer({
        ...(custom ?? current),
        offer_code: custom?.id ?? current.offer_code,
      }),
      sconti: currentOfferSconti(custom ?? current, window),
      name: custom?.name ?? "Contratto attuale",
      seller: custom?.seller ?? null,
      url: null,
      role: "current",
      addedBy: custom ? "agent" : undefined,
      custom: custom ? true : undefined,
      discountNotes:
        current.discount_eur && current.discount_expires_month
          ? [`Sconto fino a ${current.discount_expires_month}`]
          : current.discount_eur
            ? ["Sconto sul contratto attuale incluso"]
            : [],
    };
  }

  const notes = sanitizeOfferNotes(options.input.offer_notes);
  const attachNotes = (offer: AnnoLuceOfferForecast | null): AnnoLuceOfferForecast | null =>
    offer ? { ...offer, notes: notesForOffer(notes, offer) } : null;

  const currentPriced = currentBundle ? priceOffer({ ...currentBundle, role: "current" }, priceOpts) : null;
  const current = attachNotes(currentPriced ? withPreferenceFlags(currentPriced, options.input, horizonMonths) : null);

  const comparedBundles =
    options.comparedBundles && options.comparedBundles.length > 0
      ? options.comparedBundles
      : [options.bestFixed, options.bestVariable].filter((bundle): bundle is AnnoLuceOfferBundle => Boolean(bundle));

  const compared = comparedBundles
    .map((bundle) => {
      const priced = priceOffer({ ...bundle, role: bundle.role === "current" ? "compared" : bundle.role }, priceOpts);
      return attachNotes(priced ? withPreferenceFlags(priced, options.input, horizonMonths) : null);
    })
    .filter((offer): offer is AnnoLuceOfferForecast => Boolean(offer));

  const availableCompared = compared.filter((offer) => offer.priced !== false && !offer.unavailable);
  const bestFixedOffer =
    availableCompared.filter((offer) => offer.priceType === "fixed").sort((a, b) => a.annualEur - b.annualEur)[0] ?? null;
  const bestVariableOffer =
    availableCompared.filter((offer) => offer.priceType === "variable").sort((a, b) => a.annualEur - b.annualEur)[0] ??
    null;
  const bestFixed = bestFixedOffer ? { ...bestFixedOffer, role: "best_fixed" as const } : null;
  const bestVariable = bestVariableOffer ? { ...bestVariableOffer, role: "best_variable" as const } : null;

  const pool = [current, ...compared].filter((offer): offer is AnnoLuceOfferForecast => Boolean(offer));
  const availablePool = pool.filter((offer) => offer.priced !== false && !offer.unavailable && offer.months.length > 0);
  const cheapest = pickChosenByPreference(availablePool, options.input);
  const recommended = cheapest ? { ...cheapest, role: "best" as const, chosen: true } : null;
  const label = windowLabel(window[0]!.start, window[window.length - 1]!.start);

  const offers: AnnoLuceOfferForecast[] = pool.map((offer) => ({
    ...offer,
    chosen:
      recommended != null &&
      ((offer.role === "current" && recommended.name === offer.name && recommended.annualEur === offer.annualEur) ||
        (offer.offerCode != null && offer.offerCode === recommended.offerCode)),
  }));

  const assumptions = [
    activation.note,
    `Finestra: ${label}. ${horizonMonths} mesi di calendario, ciascuno contato per intero.`,
    consumption.consumptionSource === "monthly"
      ? `Consumi mensili espliciti sulla finestra di ${horizonMonths} mesi.`
      : `Consumi distribuiti con il profilo ${householdProfile.replaceAll("_", " ")}. Il consumo annuo è ripetuto sui mesi oltre i primi 12.`,
    fasciaSharesVary(consumption.fasciaSharesByMonth)
      ? "Ogni mese usa la propria ripartizione F1/F2/F3. La ricerca iniziale delle offerte usa la media pesata sui kWh."
      : "La ripartizione F1/F2/F3 è la stessa in ogni mese.",
    billFasce.source !== "standard" && !explicitMonthBands && !options.input.consumption_by_band
      ? billFasce.source === "reali"
        ? "Fasce orarie: percentuali reali dalle bollette, stesso mese di calendario."
        : "Fasce orarie: percentuali reali dalle bollette dove disponibili, altrimenti la media pesata delle bollette con fasce."
      : options.input.consumption_by_band || explicitMonthBands
        ? "Fasce orarie: ripartizione indicata nei parametri."
        : "Fasce orarie: ripartizione standard 33/31/36.",
    "Componenti regolate ARERA (rete, oneri, accise, IVA) e perdite di rete come nel motore offerte del sito.",
    "PCV qui è la quota fissa commerciale del venditore, non il corrispettivo di maggior tutela.",
    options.forward.asOf
      ? `Curva futures PUN al ${italianDate(options.forward.asOf)}${forwardSourceShortLabel(options.forward.source) ? ` (${forwardSourceShortLabel(options.forward.source)})` : ""}.`
      : "Curva futures PUN: media disponibile.",
    `Offerte variabili: scenario basso/alto = PUN futures −${Math.round((1 - ANNO_LUCE_PUN_LOW) * 100)}% / +${Math.round((ANNO_LUCE_PUN_HIGH - 1) * 100)}%.`,
    "Lo snapshot della pagina non contiene nome, email, POD o indirizzo. Senza aggiornamenti mensili il link scade dopo 30 giorni.",
  ];
  if (aligned.filledMonths.length > 0) {
    assumptions.push(
      `Per i mesi senza prezzo futures quotato (${aligned.filledMonths.join(", ")}) si usa l'ultimo PUN mensile disponibile, senza inventare una nuova curva. È un'ipotesi dichiarata, non un prezzo di mercato.`,
    );
  }

  const caveats: string[] = [];
  if (current?.discountNotes.length) caveats.push(...current.discountNotes);
  if (recommended?.priceType === "variable") {
    caveats.push("L'offerta consigliata è variabile: il totale è una previsione con intervallo, non un prezzo bloccato.");
  }
  const priceTypeGap = priceTypeGapFromOffers(compared);
  if (bestFixed && bestVariable) {
    caveats.push(
      `Miglior fisso ${round0(bestFixed.annualEur)} € · miglior variabile ${round0(bestVariable.annualEur)} €` +
        (bestVariable.annualEurLow != null && bestVariable.annualEurHigh != null
          ? ` (variabile ${round0(bestVariable.annualEurLow)}–${round0(bestVariable.annualEurHigh)} €)`
          : ""),
    );
  }
  if (options.input.avoid_early_termination_fee === true) {
    caveats.push(ANNO_LUCE_FEE_DISCLAIMER);
  }
  if (options.input.current_offer_notice) {
    caveats.push(options.input.current_offer_notice);
  }
  if (!options.input.cap) {
    caveats.push("Senza CAP confrontiamo solo le offerte valide in tutta Italia.");
  }
  for (const offer of compared) {
    if (offer.unavailable) {
      caveats.push(
        `${offer.name} (${offer.offerCode ?? "codice sconosciuto"}) non è più sul mercato. Resta nel confronto, segnalata, e non viene tolta in silenzio.`,
      );
    }
  }
  const storedInput: AnnoLuceInput = {
    ...options.input,
    add_offer_codes: undefined,
    remove_offer_codes: undefined,
    add_custom_offers: undefined,
    update_custom_offers: undefined,
    remove_custom_offer_ids: undefined,
    add_platform_offers: undefined,
    add_past_bills: undefined,
    remove_past_bill_ids: undefined,
    past_bills: sanitizePastBills(options.input.past_bills),
    horizon_months: horizonMonths,
    chosen_offer_code: undefined,
    offer_notes: Object.keys(notes).length > 0 ? notes : options.input.offer_notes,
    method_note: sanitizeEstimateText(options.input.method_note, ANNO_LUCE_METHOD_NOTE_MAX),
    estimate_notes: sanitizeEstimateText(options.input.estimate_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX),
    preference_notes: sanitizeEstimateText(options.input.preference_notes, ANNO_LUCE_ESTIMATE_NOTE_MAX),
    current_offer_notice: undefined,
    monthly_kwh: options.input.monthly_kwh
      ? monthlyKwhWithBandTotals(options.input.monthly_kwh, options.input.annual_consumption_kwh)
      : options.input.monthly_kwh,
  };

  return {
    version: 1,
    computedAt: new Date(options.now ?? Date.now()).toISOString(),
    input: storedInput,
    window: {
      startMonth: activation.startMonth,
      endMonth: window[window.length - 1]!.yearMonth,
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
      fasciaSharesByMonth: consumption.fasciaSharesByMonth,
      powerKw,
      resident,
      customerType,
      cap: options.input.cap?.trim() || null,
      consumptionSource: consumption.consumptionSource,
    },
    current: current ? { ...current, chosen: recommended?.name === current.name && recommended.annualEur === current.annualEur } : null,
    recommended,
    bestFixed,
    bestVariable,
    offers,
    pastMonths: pastMonthsFromBills(options.input.past_bills, window[0]?.yearMonth),
    chosenOfferCode:
      recommended?.role === "best" && recommended.name === current?.name && recommended.annualEur === current.annualEur
        ? ANNO_LUCE_CURRENT_KEY
        : (recommended?.offerCode ?? null),
    horizonMonths,
    priceTypeGap: softPricePreferenceActive(options.input) ? priceTypeGap : undefined,
    verdict: verdictOf(current, recommended, label, horizonMonths),
    assumptions,
    caveats,
    disclaimer: ANNO_LUCE_DISCLAIMER,
  };
}
