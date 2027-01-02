"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatBillEurPerKwh, formatBillKwh } from "@/lib/anno-luce/bills";
import {
  collectMatrixPoints,
  visibleMatrixPoints,
  type AnnoLuceMatrixPoint,
} from "@/lib/anno-luce/matrix";
import { formatLinearFitSummary, linearRegression } from "@/lib/anno-luce/regression";
import type {
  AnnoLuceOfferForecast,
  AnnoLucePastMonth,
  AnnoLuceWindowMonth,
} from "@/lib/anno-luce/types";

const PAD = { t: 18, r: 18, b: 40, l: 52 };
const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

const TOOLTIP_W = 140;
const TOOLTIP_H = 96;

function tooltipStyle(px: number, py: number, width: number, height: number) {
  let left = px + 12;
  if (left + TOOLTIP_W > width - 4) left = px - TOOLTIP_W - 12;
  left = Math.max(4, Math.min(left, width - TOOLTIP_W - 4));
  let top = py - TOOLTIP_H / 2;
  top = Math.max(4, Math.min(top, height - TOOLTIP_H - 4));
  return { left, top };
}

function niceMax(value: number) {
  if (!(value > 0)) return 1;
  const padded = value * 1.08;
  const magnitude = 10 ** Math.floor(Math.log10(padded));
  return Math.ceil(padded / magnitude) * magnitude;
}

export function AnnoLuceMatrixChart({
  pastMonths,
  months,
  kwhByMonth,
  chosen,
}: {
  pastMonths: AnnoLucePastMonth[];
  months: AnnoLuceWindowMonth[];
  kwhByMonth: number[];
  chosen: AnnoLuceOfferForecast | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"all" | "reale">("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [width, setWidth] = useState(360);
  useLayoutEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(280, Math.round(node.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const W = width;
  const H = width < 480 ? 280 : 320;
  const allPoints = useMemo(
    () => collectMatrixPoints({ pastMonths, months, kwhByMonth, chosen }),
    [pastMonths, months, kwhByMonth, chosen],
  );
  const points = visibleMatrixPoints(allPoints, mode);
  const fit = linearRegression(points.map((point) => ({ x: point.kwh, y: point.eur })));
  const maxKwh = niceMax(Math.max(...points.map((point) => point.kwh), 1));
  const maxEur = niceMax(Math.max(...points.map((point) => point.eur), 1));
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const active = points.find((point) => point.id === activeId) ?? null;

  function x(kwh: number) {
    return PAD.l + (kwh / maxKwh) * innerW;
  }
  function y(eur: number) {
    return PAD.t + innerH - (eur / maxEur) * innerH;
  }

  const line =
    fit && points.length >= 2
      ? {
          x1: x(0),
          y1: y(fit.intercept),
          x2: x(maxKwh),
          y2: y(fit.intercept + fit.slope * maxKwh),
        }
      : null;

  return (
    <figure className="mt-4">
      <div className="mb-3 flex flex-wrap gap-2">
        <ModeButton pressed={mode === "all"} onClick={() => { setMode("all"); setActiveId(null); }}>
          Tutto
        </ModeButton>
        <ModeButton pressed={mode === "reale"} onClick={() => { setMode("reale"); setActiveId(null); }}>
          Solo reale
        </ModeButton>
      </div>
      <div ref={wrapRef} className="relative">
      {points.length === 0 ? (
        <p className="text-sm text-neutral-500">Nessun mese con euro da mostrare.</p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            role="img"
            aria-label="Matrice dei kWh e degli euro di ciascun mese"
            className="block h-auto w-full"
          >
            <defs>
              <clipPath id="matrice-kwh-eur-plot">
                <rect x={PAD.l} y={PAD.t} width={innerW} height={innerH} />
              </clipPath>
            </defs>
            <line
              x1={PAD.l}
              x2={PAD.l}
              y1={PAD.t}
              y2={PAD.t + innerH}
              className="stroke-neutral-300 dark:stroke-neutral-700"
            />
            <line
              x1={PAD.l}
              x2={PAD.l + innerW}
              y1={PAD.t + innerH}
              y2={PAD.t + innerH}
              className="stroke-neutral-300 dark:stroke-neutral-700"
            />
            <text x={PAD.l - 6} y={PAD.t + 4} textAnchor="end" className="fill-neutral-500" fontSize={12}>
              {Math.round(maxEur)} €
            </text>
            <text x={PAD.l - 6} y={PAD.t + innerH} textAnchor="end" className="fill-neutral-500" fontSize={12}>
              0
            </text>
            <text x={PAD.l} y={H - 12} className="fill-neutral-500" fontSize={12}>
              0
            </text>
            <text x={PAD.l + innerW} y={H - 12} textAnchor="end" className="fill-neutral-500" fontSize={12}>
              {Math.round(maxKwh)} kWh
            </text>
            {line ? (
              <line
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                clipPath="url(#matrice-kwh-eur-plot)"
                className="stroke-neutral-500 dark:stroke-neutral-400"
                strokeWidth={1.6}
                strokeDasharray="5 4"
              />
            ) : null}
            {points.map((point) => (
              <MatrixDot
                key={point.id}
                point={point}
                cx={x(point.kwh)}
                cy={y(point.eur)}
                active={point.id === activeId}
                onActivate={() => setActiveId(point.id)}
                onClear={() => setActiveId((current) => (current === point.id ? null : current))}
              />
            ))}
          </svg>
          {active ? (
            <div
              className="pointer-events-none absolute z-10 w-[8.75rem] whitespace-nowrap rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs shadow-sm dark:border-neutral-700 dark:bg-neutral-950"
              style={tooltipStyle(x(active.kwh), y(active.eur), W, H)}
            >
              <p className="font-medium">{active.label}</p>
              <p className="text-neutral-500">{active.kind === "reale" ? "Reale" : "Stima"}</p>
              <p className="tabular-nums">{formatBillKwh(active.kwh)} kWh</p>
              <p className="tabular-nums">€{euro0.format(Math.round(active.eur))}</p>
              <p className="tabular-nums">{formatBillEurPerKwh(active.eurPerKwh)}</p>
            </div>
          ) : null}
        </>
      )}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-neutral-800 dark:bg-neutral-100" />
          Reale
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-neutral-800 dark:border-neutral-100" />
          Stima
        </span>
      </figcaption>
      {fit ? <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{formatLinearFitSummary(fit)}</p> : null}
    </figure>
  );
}

function ModeButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-xs ${
        pressed
          ? "border-neutral-800 bg-neutral-800 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
          : "border-neutral-300 bg-neutral-50 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
      }`}
    >
      {children}
    </button>
  );
}

function MatrixDot({
  point,
  cx,
  cy,
  active,
  onActivate,
  onClear,
}: {
  point: AnnoLuceMatrixPoint;
  cx: number;
  cy: number;
  active: boolean;
  onActivate: () => void;
  onClear: () => void;
}) {
  const reale = point.kind === "reale";
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={14}
        fill="transparent"
        onMouseEnter={onActivate}
        onMouseLeave={onClear}
        onFocus={onActivate}
        onBlur={onClear}
        onClick={onActivate}
        tabIndex={0}
        role="img"
        aria-label={`${point.label}, ${formatBillKwh(point.kwh)} kWh, €${euro0.format(Math.round(point.eur))}, ${formatBillEurPerKwh(point.eurPerKwh)}`}
      />
      <circle
        cx={cx}
        cy={cy}
        r={active ? 7 : 6}
        pointerEvents="none"
        className={
          reale
            ? "fill-neutral-800 dark:fill-neutral-100"
            : "fill-white stroke-neutral-800 dark:fill-neutral-950 dark:stroke-neutral-100"
        }
        strokeWidth={reale ? 0 : 2}
      />
    </g>
  );
}
