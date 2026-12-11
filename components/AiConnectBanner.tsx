"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ArrowRight } from "lucide-react";
import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";

const STACK = 3;

function shuffle<T>(items: readonly T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    copy[i] = copy[j];
    copy[j] = current;
  }
  return copy;
}

let clientPick: AiMark[] | null = null;

function subscribe() {
  return () => {};
}

function pickOnClient() {
  if (!clientPick) clientPick = shuffle(AI_MARKS).slice(0, STACK);
  return clientPick;
}

function pickOnServer() {
  return null;
}

function Mark({ mark }: { mark: AiMark }) {
  if (mark.monogram) {
    return (
      <span
        role="img"
        aria-label={mark.name}
        className="text-[11px] font-semibold leading-none text-[#111111]"
      >
        {mark.monogram}
      </span>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" role="img" aria-label={mark.name}>
      <path fill={mark.hex} d={mark.path} />
    </svg>
  );
}

export function AiConnectBanner({ className }: { className?: string }) {
  const picked = useSyncExternalStore(subscribe, pickOnClient, pickOnServer);
  const slots = picked ?? Array.from({ length: STACK }, () => null);

  return (
    <Link
      href="/mcp"
      className={`inline-flex w-fit max-w-full items-center gap-2 rounded-full bg-[#165B44] py-1 pl-1 pr-3 text-xs font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#165B44] sm:text-sm dark:bg-[#1F7A58] dark:focus-visible:outline-[#8FD4B4]${className ? ` ${className}` : ""}`}
    >
      <span className="flex items-center">
        {slots.map((mark, index) => (
          <span
            key={mark?.name ?? `slot-${index}`}
            className="-ml-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-[#165B44] first:ml-0 dark:ring-[#1F7A58]"
            style={{ zIndex: STACK - index }}
          >
            {mark ? <Mark mark={mark} /> : null}
          </span>
        ))}
      </span>
      Collegati con la tua AI
      <ArrowRight aria-hidden className="cer-arrow-nudge h-3.5 w-3.5 shrink-0" strokeWidth={2} />
    </Link>
  );
}
