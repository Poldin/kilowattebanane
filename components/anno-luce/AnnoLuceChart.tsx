"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { offerKey, offerTone } from "@/components/anno-luce/offer-style";
import { formatBillEurPerKwh, formatBillKwh } from "@/lib/anno-luce/bills";
import { chartMonthsForSelection } from "@/lib/anno-luce/chart-month";
import type { AnnoLuceOfferForecast, AnnoLucePastMonth, AnnoLuceWindowMonth } from "@/lib/anno-luce/types";

const KWH = "#F5D547";
const SLOT = 64;
const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

export function AnnoLuceChart({
  months,
  kwhByMonth,
  offers,
  colorOffers,
  pastMonths = [],
  chosen = null,
  note,
}: {
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  offers: AnnoLuceOfferForecast[];
  colorOffers?: AnnoLuceOfferForecast[];
  pastMonths?: AnnoLucePastMonth[];
  chosen?: AnnoLuceOfferForecast | null;
  note?: string | null;
}) {
  const figureRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [selectedStart, setSelectedStart] = useState<string | null>(null);
  const paletteOffers = colorOffers ?? offers;
  const pastCount = pastMonths.length;
  const rows = useMemo(
    () => chartMonthsForSelection({ pastMonths, months, kwhByMonth, chosen }),
    [pastMonths, months, kwhByMonth, chosen],
  );
  const selected = rows.find((row) => row.start === selectedStart) ?? null;
  const selectedIndex = selected ? rows.findIndex((row) => row.start === selected.start) : -1;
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
  const pad = { t: 28, r: 28, b: 42, l: 20 };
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

  function toggleMonth(start: string) {
    setSelectedStart((current) => (current === start ? null : start));
  }

  useLayoutEffect(() => {
    const row = scrollRef.current;
    if (!row || pastCount === 0) return;
    const currentX = pad.l + slot * pastCount;
    row.scrollLeft = Math.max(0, currentX - 24);
  }, [pastCount, months.length, firstMonthStart, pad.l, slot]);

  useEffect(() => {
    if (!selectedStart) return;
    function onPointerDown(event: PointerEvent) {
      const figure = figureRef.current;
      if (!figure || figure.contains(event.target as Node)) return;
      setSelectedStart(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [selectedStart]);

  const selectedKwhY = selected ? yKwh(selected.kwh) : null;
  const selectedEurY = selected?.eur != null ? yEur(selected.eur) : null;

  return (
    <figure ref={figureRef} className="mt-4" onClick={() => setSelectedStart(null)}>
      <div className="flex items-stretch">
        <div className="relative h-[300px] w-16 shrink-0 text-[11px] text-neutral-500">
          <span className="absolute left-0 top-7">{Math.round(maxKwh)} kWh</span>
          <span className="absolute bottom-[42px] left-0">0</span>
          {selected && selectedKwhY != null ? (
            <span
              className="absolute right-0 -translate-y-1/2 font-medium tabular-nums text-neutral-800 dark:text-neutral-100"
              style={{ top: selectedKwhY }}
            >
              {formatBillKwh(selected.kwh)}
            </span>
          ) : null}
        </div>
        <div
          ref={scrollRef}
          className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch]"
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
            {selected && selectedKwhY != null ? (
              <line
                x1={0}
                x2={w}
                y1={selectedKwhY}
                y2={selectedKwhY}
                className="stroke-neutral-400 dark:stroke-neutral-500"
                strokeDasharray="3 3"
                pointerEvents="none"
              />
            ) : null}
            {selectedEurY != null ? (
              <line
                x1={0}
                x2={w}
                y1={selectedEurY}
                y2={selectedEurY}
                className="stroke-neutral-700 dark:stroke-neutral-200"
                strokeDasharray="3 3"
                pointerEvents="none"
              />
            ) : null}
            {pastMonths.map((month, index) => {
              const y = yKwh(month.kwh);
              const active = selectedStart === month.start;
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
                  stroke={active ? "#525252" : "none"}
                  strokeWidth={active ? 2 : 0}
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
              const active = selectedStart === month.start;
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
                  stroke={active ? "#525252" : "none"}
                  strokeWidth={active ? 2 : 0}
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
                  pointerEvents="none"
                />
              ) : (
                <circle
                  key={`past-eur-${segment[0]!.index}`}
                  cx={x(segment[0]!.index)}
                  cy={yEur(segment[0]!.eur)}
                  r={3}
                  className="fill-neutral-800 dark:fill-neutral-100"
                  pointerEvents="none"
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
                  pointerEvents="none"
                />
              );
            })}
            {rows.map((row, index) => (
              <g key={`${row.start}-hit`}>
                <rect
                  x={pad.l + slot * index}
                  y={pad.t}
                  width={slot}
                  height={innerH}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleMonth(row.start);
                  }}
                />
                <text
                  x={x(index)}
                  y={h - 14}
                  textAnchor="middle"
                  className={
                    selectedIndex === index
                      ? "fill-neutral-900 dark:fill-neutral-50"
                      : row.kind === "reale"
                        ? "fill-neutral-800 dark:fill-neutral-100"
                        : pastCount > 0
                          ? "fill-neutral-400"
                          : "fill-neutral-500"
                  }
                  fontSize={10}
                  data-stima-chart-current={row.kind === "stima" && index === pastCount ? "" : undefined}
                  pointerEvents="none"
                >
                  {row.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <div className="relative h-[300px] w-14 shrink-0 text-[11px] text-neutral-500">
          <span className="absolute right-0 top-7">{Math.round(maxEur)} €</span>
          {selected?.eur != null && selectedEurY != null ? (
            <span
              className="absolute left-0 -translate-y-1/2 font-medium tabular-nums text-neutral-800 dark:text-neutral-100"
              style={{ top: selectedEurY }}
            >
              {euro0.format(Math.round(selected.eur))} €
            </span>
          ) : null}
        </div>
      </div>
      {selected ? (
        <div
          className="mt-2 inline-block rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-950"
          onClick={(event) => event.stopPropagation()}
        >
          <p className="font-medium">{selected.labelLong}</p>
          <p className="text-neutral-500">{selected.kind === "reale" ? "Reale" : "Stima"}</p>
          <p className="tabular-nums">{formatBillKwh(selected.kwh)} kWh</p>
          <p className="tabular-nums">{selected.eur == null ? "n.d." : `€${euro0.format(Math.round(selected.eur))}`}</p>
          <p className="tabular-nums">{formatBillEurPerKwh(selected.eurPerKwh)}</p>
        </div>
      ) : null}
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
