import { OfferBadge, offerKey, offerLabel, offerTone } from "@/components/anno-luce/offer-style";
import type { AnnoLuceOfferForecast, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";

const KWH = "#F5D547";

export function AnnoLuceChart({
  months,
  kwhByMonth,
  offers,
  colorOffers,
  note,
}: {
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  offers: AnnoLuceOfferForecast[];
  colorOffers?: AnnoLuceOfferForecast[];
  note?: string | null;
}) {
  const paletteOffers = colorOffers ?? offers;
  const maxKwh = Math.max(...kwhByMonth, 1);
  const maxEur = Math.max(...offers.flatMap((offer) => offer.months.map((month) => month.eur)), 1);
  const count = Math.max(months.length, 1);
  const w = Math.max(358, count * 30);
  const h = 220;
  const pad = { t: 22, r: 12, b: 36, l: 36 };
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;
  const slot = innerW / count;
  const barW = Math.max(8, slot * 0.42);

  function x(index: number) {
    return pad.l + slot * index + slot / 2;
  }
  function yKwh(value: number) {
    return pad.t + innerH - (value / maxKwh) * innerH * 0.92;
  }
  function yEur(value: number) {
    return pad.t + innerH - (value / maxEur) * innerH * 0.92;
  }

  return (
    <figure className="mt-4 overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Consumo mensile in kWh e flusso di cassa in euro per ciascun mese"
        className="h-auto min-h-[220px] w-full"
      >
        {months.map((month, index) => {
          const value = kwhByMonth[index] ?? 0;
          const y = yKwh(value);
          return (
            <rect
              key={month.start}
              x={x(index) - barW / 2}
              y={y}
              width={barW}
              height={pad.t + innerH - y}
              rx={3}
              fill={KWH}
              opacity={0.9}
            />
          );
        })}
        {offers.map((offer) => {
          const d = offer.months
            .map((month, index) => `${index === 0 ? "M" : "L"} ${x(index)} ${yEur(month.eur)}`)
            .join(" ");
          const colorIndex =
            offer.role === "current"
              ? 0
              : Math.max(
                  0,
                  paletteOffers.filter((item) => item.role !== "current").findIndex((item) => offerKey(item) === offerKey(offer)),
                );
          return (
            <path
              key={offerKey(offer)}
              d={d}
              fill="none"
              className={offerTone(offer, colorIndex).strokeClass}
              strokeWidth={2.2}
            />
          );
        })}
        <text x={4} y={pad.t + 4} className="fill-neutral-500" fontSize={10}>
          {Math.round(maxKwh)} kWh
        </text>
        <text x={4} y={pad.t + innerH} className="fill-neutral-500" fontSize={10}>
          0
        </text>
        <text x={w - 4} y={pad.t + 4} textAnchor="end" className="fill-neutral-500" fontSize={10}>
          {Math.round(maxEur)} €
        </text>
        {months.map((month, index) => (
          <text
            key={`${month.start}-label`}
            x={x(index)}
            y={h - 12}
            textAnchor="middle"
            className="fill-neutral-500"
            fontSize={10}
          >
            {month.label.replace(".", "").slice(0, 3)}
          </text>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: KWH }} />
          Consumo mensile (kWh)
        </span>
        {offers.map((offer) => {
          const colorIndex =
            offer.role === "current"
              ? 0
              : Math.max(
                  0,
                  paletteOffers.filter((item) => item.role !== "current").findIndex((item) => offerKey(item) === offerKey(offer)),
                );
          return (
          <span key={offerKey(offer)} className="inline-flex items-center gap-1.5">
            <span className={`inline-block h-0.5 w-3 ${offerTone(offer, colorIndex).swatchClass}`} />
            <OfferBadge offer={offer} index={colorIndex} />
            <span>(€)</span>
          </span>
          );
        })}
      </figcaption>
      {note ? <p className="mt-1 text-xs text-neutral-500">{note}</p> : null}
    </figure>
  );
}

export { offerKey, offerLabel };
