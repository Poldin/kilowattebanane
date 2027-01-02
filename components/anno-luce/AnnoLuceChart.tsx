"use client";

import { useLayoutEffect, useRef } from "react";
import { offerKey, offerTone } from "@/components/anno-luce/offer-style";
import type { AnnoLuceOfferForecast, AnnoLucePastMonth, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";

const KWH = "#F5D547";
const SLOT = 64;

export function AnnoLuceChart({
  months,
  kwhByMonth,
  offers,
  colorOffers,
  pastMonths = [],
  note,
}: {
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  offers: AnnoLuceOfferForecast[];
  colorOffers?: AnnoLuceOfferForecast[];
  pastMonths?: AnnoLucePastMonth[];
  note?: string | null;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const paletteOffers = colorOffers ?? offers;
  const pastCount = pastMonths.length;
  const maxKwh = Math.max(...kwhByMonth, ...pastMonths.map((month) => month.kwh), 1);
  const pastEur = pastMonths.flatMap((month) => (month.eur == null ? [] : [month.eur]));
  const maxEur = Math.max(...offers.flatMap((offer) => offer.months.map((month) => month.eur)), ...pastEur, 1);
  const pastEurPoints = pastMonths.flatMap((month, index) => (month.eur == null ? [] : [{ index, eur: month.eur }]));
  const pastEurSegments: Array<Array<{ index: number; eur: number }>> = [];
  for (const point of pastEurPoints) {
    const last = pastEurSegments[pastEurSegments.length - 1];
    if (last && last[last.length - 1]!.index === point.index - 1) last.push(point);
    else pastEurSegments.push([point]);
  }
  const count = Math.max(months.length + pastCount, 1);
  const firstMonthStart = months[0]?.start;
  const pad = { t: 28, r: 48, b: 42, l: 48 };
  const innerW = count * SLOT;
  const w = pad.l + pad.r + innerW;
  const h = 300;
  const innerH = h - pad.t - pad.b;
  const slot = SLOT;
  const barW = Math.max(14, slot * 0.46);

  function x(index: number) {
    return pad.l + slot * index + slot / 2;
  }
  function yKwh(value: number) {
    return pad.t + innerH - (value / maxKwh) * innerH * 0.92;
  }
  function yEur(value: number) {
    return pad.t + innerH - (value / maxEur) * innerH * 0.92;
  }

  useLayoutEffect(() => {
    const row = scrollRef.current;
    if (!row || pastCount === 0) return;
    const currentX = pad.l + slot * pastCount;
    row.scrollLeft = Math.max(0, currentX - 24);
  }, [pastCount, months.length, firstMonthStart, pad.l, slot]);

  return (
    <figure className="mt-4">
      <div
        ref={scrollRef}
        className="overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]"
      >
        <svg
          viewBox={`0 0 ${w} ${h}`}
          width={w}
          height={h}
          role="img"
          aria-label="Consumo mensile in kWh e flusso di cassa in euro per ciascun mese"
          className="block max-w-none"
        >
          <defs>
            <pattern id="stima-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill={KWH} opacity="0.35" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#c4a000" strokeWidth="2" />
            </pattern>
          </defs>
          {pastMonths.map((month, index) => {
            const y = yKwh(month.kwh);
            return (
              <rect
                key={month.start}
                x={x(index) - barW / 2}
                y={y}
                width={barW}
                height={pad.t + innerH - y}
                rx={3}
                fill={KWH}
                opacity={1}
              />
            );
          })}
          {pastCount > 0 ? (
            <line
              x1={x(pastCount) - slot / 2}
              x2={x(pastCount) - slot / 2}
              y1={pad.t}
              y2={pad.t + innerH}
              className="stroke-neutral-300 dark:stroke-neutral-700"
              strokeWidth={1}
            />
          ) : null}
          {months.map((month, index) => {
            const value = kwhByMonth[index] ?? 0;
            const y = yKwh(value);
            return (
              <rect
                key={month.start}
                x={x(index + pastCount) - barW / 2}
                y={y}
                width={barW}
                height={pad.t + innerH - y}
                rx={3}
                fill={pastCount > 0 ? "url(#stima-hatch)" : KWH}
                opacity={pastCount > 0 ? 1 : 0.9}
              />
            );
          })}
          {pastEurSegments.map((segment) =>
            segment.length > 1 ? (
              <path
                key={`past-eur-${segment[0]!.index}`}
                d={segment.map((point, index) => `${index === 0 ? "M" : "L"} ${x(point.index)} ${yEur(point.eur)}`).join(" ")}
                fill="none"
                className="stroke-neutral-800 dark:stroke-neutral-100"
                strokeWidth={2.2}
              />
            ) : (
              <circle
                key={`past-eur-${segment[0]!.index}`}
                cx={x(segment[0]!.index)}
                cy={yEur(segment[0]!.eur)}
                r={3}
                className="fill-neutral-800 dark:fill-neutral-100"
              />
            ),
          )}
          {offers.map((offer) => {
            const d = offer.months
              .map((month, index) => `${index === 0 ? "M" : "L"} ${x(index + pastCount)} ${yEur(month.eur)}`)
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
          <text x={4} y={pad.t + 4} className="fill-neutral-500" fontSize={11}>
            {Math.round(maxKwh)} kWh
          </text>
          <text x={4} y={pad.t + innerH} className="fill-neutral-500" fontSize={11}>
            0
          </text>
          <text x={w - 4} y={pad.t + 4} textAnchor="end" className="fill-neutral-500" fontSize={11}>
            {Math.round(maxEur)} €
          </text>
          {pastMonths.map((month, index) => (
            <text
              key={`${month.start}-past-label`}
              x={x(index)}
              y={h - 14}
              textAnchor="middle"
              className="fill-neutral-800 dark:fill-neutral-100"
              fontSize={11}
            >
              {month.label.replace(".", "").slice(0, 3)}
            </text>
          ))}
          {months.map((month, index) => (
            <text
              key={`${month.start}-label`}
              x={x(index + pastCount)}
              y={h - 14}
              textAnchor="middle"
              className={pastCount > 0 ? "fill-neutral-400" : "fill-neutral-500"}
              fontSize={11}
              data-stima-chart-current={index === 0 ? "" : undefined}
            >
              {month.label.replace(".", "").slice(0, 3)}
            </text>
          ))}
        </svg>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: KWH }} />
          Consumo mensile (kWh)
        </span>
      </figcaption>
      {note ? <p className="mt-1 text-xs text-neutral-500">{note}</p> : null}
    </figure>
  );
}

export { offerKey };
