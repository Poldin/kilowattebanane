import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export type OfferTone = {
  strokeClass: string;
  swatchClass: string;
  badgeClass: string;
  pillOnClass: string;
  pillOffClass: string;
  pillInfoOnClass: string;
  pillInfoOffClass: string;
};

const PILL_OFF =
  "border-neutral-300 bg-neutral-50 text-neutral-600 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-400";

const PILL_INFO_OFF =
  "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800";

const PILL_INFO_ON = "border-white/35 hover:bg-white/15";

const TONES: Record<AnnoLuceOfferForecast["role"], OfferTone> = {
  current: {
    strokeClass: "stroke-slate-700 dark:stroke-slate-300",
    swatchClass: "bg-slate-700 dark:bg-slate-300",
    badgeClass: "bg-slate-700 text-white",
    pillOnClass: "border-slate-700 bg-slate-700 text-white",
    pillOffClass: PILL_OFF,
    pillInfoOnClass: PILL_INFO_ON,
    pillInfoOffClass: PILL_INFO_OFF,
  },
  best_fixed: {
    strokeClass: "stroke-blue-600 dark:stroke-blue-400",
    swatchClass: "bg-blue-600 dark:bg-blue-400",
    badgeClass: "bg-blue-600 text-white",
    pillOnClass: "border-blue-600 bg-blue-600 text-white",
    pillOffClass: PILL_OFF,
    pillInfoOnClass: PILL_INFO_ON,
    pillInfoOffClass: PILL_INFO_OFF,
  },
  best_variable: {
    strokeClass: "stroke-teal-700 dark:stroke-teal-400",
    swatchClass: "bg-teal-700 dark:bg-teal-400",
    badgeClass: "bg-teal-700 text-white",
    pillOnClass: "border-teal-700 bg-teal-700 text-white",
    pillOffClass: PILL_OFF,
    pillInfoOnClass: PILL_INFO_ON,
    pillInfoOffClass: PILL_INFO_OFF,
  },
  best: {
    strokeClass: "stroke-indigo-600 dark:stroke-indigo-400",
    swatchClass: "bg-indigo-600 dark:bg-indigo-400",
    badgeClass: "bg-indigo-600 text-white",
    pillOnClass: "border-indigo-600 bg-indigo-600 text-white",
    pillOffClass: PILL_OFF,
    pillInfoOnClass: PILL_INFO_ON,
    pillInfoOffClass: PILL_INFO_OFF,
  },
};

export function offerKey(offer: AnnoLuceOfferForecast) {
  return `${offer.role}:${offer.offerCode ?? offer.name}`;
}

export function offerLabel(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") return "Contratto attuale";
  return offer.name;
}

export function offerTone(offer: AnnoLuceOfferForecast): OfferTone {
  return TONES[offer.role] ?? TONES.best;
}

export function OfferBadge({
  offer,
  className = "",
}: {
  offer: AnnoLuceOfferForecast;
  className?: string;
}) {
  const tone = offerTone(offer);
  return (
    <span
      className={`inline-flex max-w-full min-w-0 items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none ${tone.badgeClass} ${className}`}
    >
      <span className="truncate">{offerLabel(offer)}</span>
    </span>
  );
}
