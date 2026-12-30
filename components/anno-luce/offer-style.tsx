import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export type OfferTone = {
  badgeClass: string;
  borderClass: string;
  dividerClass: string;
  strokeClass: string;
  swatchClass: string;
};

/** Market-offer colors. Index 0 is never the current-contract slate. */
const PALETTE: OfferTone[] = [
  {
    badgeClass: "bg-[#1d5fd6] text-white",
    borderClass: "border-[#1d5fd6] dark:border-[#6691de]",
    dividerClass: "border-[#1d5fd6]/30 dark:border-[#6691de]/40",
    strokeClass: "stroke-[#1d5fd6] dark:stroke-[#6691de]",
    swatchClass: "bg-[#1d5fd6] dark:bg-[#6691de]",
  },
  {
    badgeClass: "bg-[#c2510c] text-white",
    borderClass: "border-[#c2510c] dark:border-[#e37c3c]",
    dividerClass: "border-[#c2510c]/30 dark:border-[#e37c3c]/40",
    strokeClass: "stroke-[#c2510c] dark:stroke-[#e37c3c]",
    swatchClass: "bg-[#c2510c] dark:bg-[#e37c3c]",
  },
  {
    badgeClass: "bg-[#0b7a75] text-white",
    borderClass: "border-[#0b7a75] dark:border-[#1fb7b1]",
    dividerClass: "border-[#0b7a75]/30 dark:border-[#1fb7b1]/40",
    strokeClass: "stroke-[#0b7a75] dark:stroke-[#1fb7b1]",
    swatchClass: "bg-[#0b7a75] dark:bg-[#1fb7b1]",
  },
  {
    badgeClass: "bg-[#b0247a] text-white",
    borderClass: "border-[#b0247a] dark:border-[#d056a1]",
    dividerClass: "border-[#b0247a]/30 dark:border-[#d056a1]/40",
    strokeClass: "stroke-[#b0247a] dark:stroke-[#d056a1]",
    swatchClass: "bg-[#b0247a] dark:bg-[#d056a1]",
  },
  {
    badgeClass: "bg-[#6b3fc4] text-white",
    borderClass: "border-[#6b3fc4] dark:border-[#9d84d0]",
    dividerClass: "border-[#6b3fc4]/30 dark:border-[#9d84d0]/40",
    strokeClass: "stroke-[#6b3fc4] dark:stroke-[#9d84d0]",
    swatchClass: "bg-[#6b3fc4] dark:bg-[#9d84d0]",
  },
  {
    badgeClass: "bg-[#0b6e99] text-white",
    borderClass: "border-[#0b6e99] dark:border-[#209ed5]",
    dividerClass: "border-[#0b6e99]/30 dark:border-[#209ed5]/40",
    strokeClass: "stroke-[#0b6e99] dark:stroke-[#209ed5]",
    swatchClass: "bg-[#0b6e99] dark:bg-[#209ed5]",
  },
  {
    badgeClass: "bg-[#7a4a2a] text-white",
    borderClass: "border-[#7a4a2a] dark:border-[#ae7148]",
    dividerClass: "border-[#7a4a2a]/30 dark:border-[#ae7148]/40",
    strokeClass: "stroke-[#7a4a2a] dark:stroke-[#ae7148]",
    swatchClass: "bg-[#7a4a2a] dark:bg-[#ae7148]",
  },
  {
    badgeClass: "bg-[#5f6b12] text-white",
    borderClass: "border-[#5f6b12] dark:border-[#95a629]",
    dividerClass: "border-[#5f6b12]/30 dark:border-[#95a629]/40",
    strokeClass: "stroke-[#5f6b12] dark:stroke-[#95a629]",
    swatchClass: "bg-[#5f6b12] dark:bg-[#95a629]",
  },
  {
    badgeClass: "bg-[#7c2d6e] text-white",
    borderClass: "border-[#7c2d6e] dark:border-[#bd5cac]",
    dividerClass: "border-[#7c2d6e]/30 dark:border-[#bd5cac]/40",
    strokeClass: "stroke-[#7c2d6e] dark:stroke-[#bd5cac]",
    swatchClass: "bg-[#7c2d6e] dark:bg-[#bd5cac]",
  },
  {
    badgeClass: "bg-[#c0262d] text-white",
    borderClass: "border-[#c0262d] dark:border-[#d46368]",
    dividerClass: "border-[#c0262d]/30 dark:border-[#d46368]/40",
    strokeClass: "stroke-[#c0262d] dark:stroke-[#d46368]",
    swatchClass: "bg-[#c0262d] dark:bg-[#d46368]",
  },
];

const CURRENT_TONE: OfferTone = {
  badgeClass: "bg-[#314158] text-white dark:bg-slate-300 dark:text-slate-900",
  borderClass: "border-[#314158] dark:border-slate-300",
  dividerClass: "border-[#314158]/30 dark:border-slate-300/40",
  strokeClass: "stroke-[#314158] dark:stroke-slate-300",
  swatchClass: "bg-[#314158] dark:bg-slate-300",
};

export function offerKey(offer: AnnoLuceOfferForecast) {
  return offer.role === "current" ? "current" : (offer.offerCode ?? offer.name);
}

export function offerLabel(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") {
    return offer.custom && offer.name && offer.name !== "Contratto attuale"
      ? `${offer.name} · attuale`
      : "Contratto attuale";
  }
  return offer.name;
}

export function offerShortLabel(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") return "Attuale";
  const first = offer.name.trim().split(/\s+/)[0] ?? offer.name;
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

export function offerTone(offer: AnnoLuceOfferForecast, index = 0): OfferTone {
  if (offer.role === "current") return CURRENT_TONE;
  const safeIndex = Number.isFinite(index) ? Math.abs(Math.trunc(index)) : 0;
  return PALETTE[safeIndex % PALETTE.length]!;
}

export function OfferBadge({
  offer,
  index = 0,
  short = false,
  size = "sm",
  className = "",
}: {
  offer: AnnoLuceOfferForecast;
  index?: number;
  short?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const tone = offerTone(offer, index);
  const sizeClass = size === "md" ? "px-2 py-1 text-sm" : "px-1.5 py-0.5 text-[11px]";
  return (
    <span
      className={`inline-flex max-w-full min-w-0 items-center rounded-full font-medium leading-none ${sizeClass} ${tone.badgeClass} ${className}`}
    >
      <span className="truncate">{short ? offerShortLabel(offer) : offerLabel(offer)}</span>
    </span>
  );
}
