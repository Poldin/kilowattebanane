"use client";

import { useEffect, useId, useRef } from "react";
import { NEON_BANANA_PATH } from "@/components/anno-luce/neon-banana-path";

const EYE_REST = [
  { cx: 617, cy: 468 },
  { cx: 664, cy: 470 },
] as const;

function ease(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** 0..1 pop with a short overshoot, matching the Shorts preview. */
function popAmount(t: number, start: number, duration: number) {
  const u = (t - start) / duration;
  if (u < 0 || u > 1) return 0;
  if (u < 0.18) {
    const v = u / 0.18;
    return 1.25 * (1 - (1 - v) ** 3);
  }
  if (u < 0.3) return 1.25 - 0.25 * ease((u - 0.18) / 0.12);
  if (u < 0.82) return 1;
  return 1 - ease((u - 0.82) / 0.18);
}

function applyEyes(
  eyes: SVGGElement,
  left: SVGRectElement,
  right: SVGRectElement,
  pop: number,
  look: number,
) {
  const p = Math.max(0, pop);
  eyes.setAttribute("transform", `translate(${look} ${-p * 6})`);
  const shapes = [
    [left, EYE_REST[0].cx - 2 * p, EYE_REST[0].cy + 14 * p],
    [right, EYE_REST[1].cx + 2 * p, EYE_REST[1].cy + 14 * p],
  ] as const;
  for (const [rect, cx, cy] of shapes) {
    const w = 22 + 18 * Math.min(p, 1.25);
    const h = 56 - 10 * Math.min(p, 1);
    rect.setAttribute("x", String(cx - w / 2));
    rect.setAttribute("y", String(cy - h / 2));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    rect.setAttribute("rx", String(w / 2));
    rect.setAttribute("transform", `rotate(${12 * (1 - Math.min(1, p))} ${cx} ${cy})`);
  }
}

export function NeonBanana({ animate }: { animate: boolean }) {
  const glowId = useId().replace(/:/g, "");
  const bodyRef = useRef<SVGGElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const leftRef = useRef<SVGRectElement>(null);
  const rightRef = useRef<SVGRectElement>(null);

  useEffect(() => {
    const body = bodyRef.current;
    const eyes = eyesRef.current;
    const left = leftRef.current;
    const right = rightRef.current;
    if (!body || !eyes || !left || !right) return;

    applyEyes(eyes, left, right, 0, 0);
    body.setAttribute("transform", "translate(0 0)");

    if (!animate) return;

    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const t = (now - started) / 1000;
      const cycle = t % 5.4;
      const pop = Math.max(popAmount(cycle, 0.7, 1.25), popAmount(cycle, 3.15, 1.05) * 0.88);
      const look = cycle > 2.15 && cycle < 2.7 ? Math.sin(((cycle - 2.15) / 0.55) * Math.PI) * 14 : 0;
      body.setAttribute("transform", `translate(0 ${pop * -8})`);
      applyEyes(eyes, left, right, pop, look);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [animate]);

  return (
    <span
      className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#020c09] sm:h-11 sm:w-11 sm:rounded-[12px]"
      aria-hidden
    >
      <svg
        viewBox="270 180 480 600"
        className="h-[32px] w-[32px] overflow-visible sm:h-[36px] sm:w-[36px]"
        aria-hidden
      >
        <defs>
          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="14" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g ref={bodyRef} filter={`url(#${glowId})`}>
          <path
            d={NEON_BANANA_PATH}
            fill="none"
            stroke="#fcd34d"
            strokeWidth="18"
            strokeLinejoin="round"
          />
          <g ref={eyesRef}>
            <rect
              ref={leftRef}
              fill="#fde047"
              x={606}
              y={440}
              width={22}
              height={56}
              rx={11}
              transform="rotate(12 617 468)"
            />
            <rect
              ref={rightRef}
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
