import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export type OfferTone = {
  strokeClass: string;
  swatchClass: string;
  badgeClass: string;
  pillOnClass: string;
  pillOffClass: string;
};

const PILL_OFF =
  "border-neutral-300 bg-transparent text-neutral-500 dark:border-neutral-600 dark:text-neutral-400";

const TONES: Record<AnnoLuceOfferForecast["role"], OfferTone> = {
  current: {
    strokeClass: "stroke-slate-700 dark:stroke-slate-300",
    swatchClass: "bg-slate-700 dark:bg-slate-300",
    badgeClass:
      "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100",
    pillOnClass:
      "border-slate-700 bg-slate-100 text-slate-900 dark:border-slate-300 dark:bg-slate-800 dark:text-slate-50",
    pillOffClass: PILL_OFF,
  },
  best_fixed: {
    strokeClass: "stroke-blue-600 dark:stroke-blue-400",
    swatchClass: "bg-blue-600 dark:bg-blue-400",
    badgeClass:
      "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-500 dark:bg-blue-950 dark:text-blue-100",
    pillOnClass:
      "border-blue-600 bg-blue-50 text-blue-950 dark:border-blue-400 dark:bg-blue-950 dark:text-blue-50",
    pillOffClass: PILL_OFF,
  },
  best_variable: {
    strokeClass: "stroke-teal-700 dark:stroke-teal-400",
    swatchClass: "bg-teal-700 dark:bg-teal-400",
    badgeClass:
      "border-teal-300 bg-teal-50 text-teal-950 dark:border-teal-500 dark:bg-teal-950 dark:text-teal-100",
    pillOnClass:
      "border-teal-700 bg-teal-50 text-teal-950 dark:border-teal-400 dark:bg-teal-950 dark:text-teal-50",
    pillOffClass: PILL_OFF,
  },
  best: {
    strokeClass: "stroke-indigo-600 dark:stroke-indigo-400",
    swatchClass: "bg-indigo-600 dark:bg-indigo-400",
    badgeClass:
      "border-indigo-300 bg-indigo-50 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950 dark:text-indigo-100",
    pillOnClass:
      "border-indigo-600 bg-indigo-50 text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-50",
    pillOffClass: PILL_OFF,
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
      className={`inline-flex max-w-full min-w-0 items-center rounded-full border px-1.5 py-0.5 text-[11px] font-medium leading-none ${tone.badgeClass} ${className}`}
    >
      <span className="truncate">{offerLabel(offer)}</span>
    </span>
  );
}
