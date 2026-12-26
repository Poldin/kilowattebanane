import { OfferBadge, offerKey, offerLabel, offerTone } from "@/components/anno-luce/offer-style";
import type { AnnoLuceOfferForecast, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";

const KWH = "#F5D547";

export function AnnoLuceChart({
  months,
  kwhByMonth,
  offers,
}: {
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  offers: AnnoLuceOfferForecast[];
}) {
  const maxKwh = Math.max(...kwhByMonth, 1);
  const maxEur = Math.max(...offers.flatMap((offer) => offer.months.map((month) => month.eur)), 1);
  const w = 640;
  const h = 220;
  const pad = { t: 22, r: 12, b: 36, l: 36 };
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;
  const slot = innerW / 12;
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
    <figure className="mt-8 overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Flusso energetico in kWh e flusso di cassa in euro per ciascun mese"
        className="h-auto min-h-[220px] w-full min-w-[560px]"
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
          return (
            <path
              key={offerKey(offer)}
              d={d}
              fill="none"
              className={offerTone(offer).strokeClass}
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
            {month.label.replace(".", "")}
          </text>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: KWH }} />
          Flusso energetico (kWh)
        </span>
        {offers.map((offer) => (
          <span key={offerKey(offer)} className="inline-flex items-center gap-1.5">
            <span className={`inline-block h-0.5 w-3 ${offerTone(offer).swatchClass}`} />
            <OfferBadge offer={offer} />
            <span>(€)</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export { offerKey, offerLabel };
