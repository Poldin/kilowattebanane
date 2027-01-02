"use client";

import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { analyzePastHistory, type HistorySentence } from "@/lib/anno-luce/history-analysis";
import type { AnnoLucePastBillInput, AnnoLucePastMonth } from "@/lib/anno-luce/types";

const DOT: Record<"green" | "yellow" | "red", string> = {
  green: "bg-emerald-600",
  yellow: "bg-amber-500",
  red: "bg-red-600",
};

export function AnnoLuceHistoryAnalysis({
  pastMonths,
  pastBills,
}: {
  pastMonths: AnnoLucePastMonth[];
  pastBills?: AnnoLucePastBillInput[];
}) {
  const [open, setOpen] = useState(false);
  const analysis = useMemo(() => analyzePastHistory(pastMonths, pastBills), [pastMonths, pastBills]);
  if (!analysis) return null;

  return (
    <div className="mt-4">
      <p className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[analysis.quality.level]}`} aria-hidden />
        <span>{analysis.quality.label}</span>
      </p>
      <SentenceList sentences={analysis.preview} />
      {analysis.full.length > 0 || analysis.quality.details.length > 0 ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-expanded={open}
            className="inline-flex items-center gap-1 text-sm text-neutral-600 dark:text-neutral-300"
          >
            Mostra tutta l&apos;analisi
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open ? (
            <div className="mt-2">
              <SentenceList sentences={analysis.full} />
              {analysis.quality.details.length > 0 ? (
                <div className="mt-3">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-neutral-400">Dati</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-snug text-neutral-600 dark:text-neutral-300">
                    {analysis.quality.details.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SentenceList({ sentences }: { sentences: HistorySentence[] }) {
  if (sentences.length === 0) return null;
  return (
    <ul className="mt-3 space-y-2">
      {sentences.map((sentence) => (
        <li key={`${sentence.tag}-${sentence.text}`} className="text-sm leading-snug text-neutral-700 dark:text-neutral-300">
          <span className="mr-2 text-[11px] uppercase tracking-[0.12em] text-neutral-400">{sentence.tag}</span>
          {sentence.text}
        </li>
      ))}
    </ul>
  );
}
