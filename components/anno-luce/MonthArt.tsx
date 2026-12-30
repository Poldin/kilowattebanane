import type { CSSProperties } from "react";
import "./month-art.css";

type Season = "winter" | "mist" | "spring" | "summer" | "autumn";

function seasonFor(month: number): Season {
  if (month === 1 || month === 12) return "winter";
  if (month === 2 || month === 11) return "mist";
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  return "autumn";
}

function monthFile(month: number) {
  return `/stima-luce/months/${String(month).padStart(2, "0")}.webp`;
}

export function MonthArt({
  month,
  label,
  alt,
  cardIndex,
}: {
  month: number;
  label: string;
  alt: string;
  cardIndex: number;
}) {
  const season = seasonFor(month);
  const delay = `${-(cardIndex * 1.7).toFixed(1)}s`;
  return (
    <div className="anno-luce-month select-none" style={{ "--anno-luce-delay": delay } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={monthFile(month)}
        alt={alt}
        width={640}
        height={400}
        loading={cardIndex < 4 ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        className="anno-luce-month-photo pointer-events-none select-none"
      />
      {season === "winter" ? null : (
        <div className={`anno-luce-month-fx anno-luce-month-fx-${season}`} aria-hidden />
      )}
      <div className="anno-luce-month-vignette" aria-hidden />
      <p className="anno-luce-month-label">{label}</p>
    </div>
  );
}
