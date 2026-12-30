import type { AnnoLuceOfferForecast } from "@/lib/anno-luce/types";

export type OfferTone = {
  stroke: string;
  swatch: string;
  badgeClass: string;
  dot: string;
};

/** Market-offer colors. Index 0 is never the current-contract slate. */
const PALETTE: OfferTone[] = [
  { stroke: "#155dfc", swatch: "#155dfc", badgeClass: "bg-[#155dfc] text-white", dot: "#155dfc" },
  { stroke: "#4f39f6", swatch: "#4f39f6", badgeClass: "bg-[#4f39f6] text-white", dot: "#4f39f6" },
  { stroke: "#0f766e", swatch: "#0f766e", badgeClass: "bg-[#0f766e] text-white", dot: "#0f766e" },
  { stroke: "#c2410c", swatch: "#c2410c", badgeClass: "bg-[#c2410c] text-white", dot: "#c2410c" },
  { stroke: "#a21caf", swatch: "#a21caf", badgeClass: "bg-[#a21caf] text-white", dot: "#a21caf" },
  { stroke: "#b45309", swatch: "#b45309", badgeClass: "bg-[#b45309] text-white", dot: "#b45309" },
  { stroke: "#be123c", swatch: "#be123c", badgeClass: "bg-[#be123c] text-white", dot: "#be123c" },
  { stroke: "#0369a1", swatch: "#0369a1", badgeClass: "bg-[#0369a1] text-white", dot: "#0369a1" },
  { stroke: "#3f6212", swatch: "#3f6212", badgeClass: "bg-[#3f6212] text-white", dot: "#3f6212" },
];

const CURRENT_TONE: OfferTone = {
  stroke: "#314158",
  swatch: "#314158",
  badgeClass: "bg-[#314158] text-white dark:bg-slate-300 dark:text-slate-900",
  dot: "#314158",
};

export function offerKey(offer: AnnoLuceOfferForecast) {
  return offer.role === "current" ? "current" : (offer.offerCode ?? offer.name);
}

export function offerLabel(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") return "Contratto attuale";
  return offer.name;
}

export function offerShortLabel(offer: AnnoLuceOfferForecast) {
  if (offer.role === "current") return "Attuale";
  const first = offer.name.trim().split(/\s+/)[0] ?? offer.name;
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

export function offerTone(offer: AnnoLuceOfferForecast, index = 0): OfferTone {
  if (offer.role === "current") return CURRENT_TONE;
  return PALETTE[index % PALETTE.length]!;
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
