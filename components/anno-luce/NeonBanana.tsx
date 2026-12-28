"use client";

import { useId, type CSSProperties } from "react";
import { NEON_BANANA_PATH } from "@/components/anno-luce/neon-banana-path";
import "./neon-banana.css";

function hashId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash;
}

export function NeonBanana({
  animate,
  timing = "header",
  size = "footer",
}: {
  animate: boolean;
  timing?: "header" | "footer";
  size?: "header" | "footer";
}) {
  const rawId = useId();
  const glowId = `neon-banana-glow-${rawId.replace(/:/g, "")}`;
  const hash = hashId(rawId);
  const cycle = 15 + (hash % 1000) / 100;
  const delay = (timing === "footer" ? 7.2 : 0) + ((hash >> 8) % 240) / 100;

  const tileClass =
    size === "header"
      ? "inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-[#020c09] sm:h-9 sm:w-9 sm:rounded-[10px]"
      : "inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#020c09] sm:h-11 sm:w-11 sm:rounded-[12px]";
  const svgClass =
    size === "header"
      ? "h-[26px] w-[26px] overflow-visible sm:h-[28px] sm:w-[28px]"
      : "h-[32px] w-[32px] overflow-visible sm:h-[36px] sm:w-[36px]";

  return (
    <span
      className={`neon-banana ${tileClass}`}
      style={
        {
          "--nb-cycle": `${cycle}s`,
          "--nb-delay": `${delay}s`,
        } as CSSProperties
      }
      aria-hidden
    >
      <svg viewBox="270 180 480 600" className={svgClass} aria-hidden>
        <defs>
          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="14" result={`${glowId}-blur`} />
            <feMerge>
              <feMergeNode in={`${glowId}-blur`} />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g
          className={animate ? "neon-banana-figure" : undefined}
          filter={`url(#${glowId})`}
        >
          <path
            d={NEON_BANANA_PATH}
            fill="none"
            stroke="#fcd34d"
            strokeWidth="18"
            strokeLinejoin="round"
          />
          <g className={animate ? "neon-banana-eyes" : undefined}>
            <rect
              fill="#fde047"
              x={606}
              y={440}
              width={22}
              height={56}
              rx={11}
              transform="rotate(12 617 468)"
            />
            <rect
              fill="#fde047"
              x={653}
              y={442}
              width={22}
              height={56}
              rx={11}
              transform="rotate(12 664 470)"
            />
          </g>
        </g>
      </svg>
    </span>
  );
}
