"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";
import { MCP_CONNECT_PROMPT } from "@/lib/mcp/connect-prompt";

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

function Mark({ mark, decorative = false }: { mark: AiMark; decorative?: boolean }) {
  if (mark.monogram) {
    return (
      <span
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : mark.name}
        aria-hidden={decorative || undefined}
        className="text-[13px] font-semibold leading-none text-[#111111]"
      >
        {mark.monogram}
      </span>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px]"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : mark.name}
      aria-hidden={decorative || undefined}
    >
      <path fill={mark.hex} d={mark.path} />
    </svg>
  );
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function AiConnectBanner({
  className,
  linkToMcp = true,
  variant = "default",
}: {
  className?: string;
  /** Set false on /mcp itself: row 1 is then a plain, non-interactive heading row. */
  linkToMcp?: boolean;
  /** "terminal": dark, thin borders, square corners, monospace (used on /numeri); same brand green and copy logic. */
  variant?: "default" | "terminal";
}) {
  const t = variant === "terminal";
  const picked = useSyncExternalStore(subscribe, pickOnClient, pickOnServer);
  const slots = picked ?? Array.from({ length: STACK }, () => null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onCopy = useCallback(async () => {
    const ok = await copyText(MCP_CONNECT_PROMPT);
    if (!ok) return;
    navigator.vibrate?.(30);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  const row1 = (
    <>
      <span className="flex items-center">
        {slots.map((mark, index) => (
          <span
            key={mark?.name ?? `slot-${index}`}
            className={`-ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white ring-2 first:ml-0 ${t ? "ring-[#1F7A58]" : "ring-[#165B44] dark:ring-[#1F7A58]"}`}
            style={{ zIndex: STACK - index }}
          >
            {mark ? <Mark mark={mark} /> : null}
          </span>
        ))}
      </span>
      Collega KWB al tuo agente
    </>
  );

  return (
    <div
      className={`flex w-full flex-col gap-2 p-2 text-white sm:w-fit sm:min-w-[22rem] sm:max-w-md ${
        t ? "border border-white/30 bg-black font-mono" : "rounded-2xl bg-[#165B44] dark:bg-[#1F7A58]"
      }${className ? ` ${className}` : ""}`}
    >
      {linkToMcp ? (
        <Link
          href="/mcp"
          className={`flex items-center gap-2.5 py-0.5 pl-0.5 pr-2 transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${t ? "text-sm" : "rounded-xl text-sm font-semibold sm:text-base"}`}
        >
          {row1}
          <ArrowRight
            aria-hidden
            className="cer-arrow-nudge ml-auto h-4 w-4 shrink-0"
            strokeWidth={2}
          />
        </Link>
      ) : (
        <div className={`flex items-center gap-2.5 py-0.5 pl-0.5 pr-2 ${t ? "text-sm" : "text-sm font-semibold sm:text-base"}`}>
          {row1}
        </div>
      )}

      <button
        type="button"
        onClick={onCopy}
        className={`flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm transition-colors ${t ? "" : "rounded-xl font-semibold"} duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.98] motion-reduce:transition-none ${
          copied
            ? "bg-[#D6F3E4] text-[#0E3D2D]"
            : t
              ? "bg-[#1F7A58] text-white hover:bg-[#165B44]"
              : "bg-white text-[#165B44] hover:bg-neutral-100"
        }`}
      >
        <span
          key={copied ? "done" : "idle"}
          aria-hidden
          className={`flex shrink-0 ${copied ? "kwb-copy-pop" : ""}`}
        >
          {copied ? (
            <Check className="h-4 w-4" strokeWidth={2.5} />
          ) : (
            <Copy className="h-4 w-4" strokeWidth={2} />
          )}
        </span>
        <span aria-live="polite" className="text-center">
          {copied ? (
            "Copiato!"
          ) : (
            "Copia istruzioni per la tua\u00A0AI"
          )}
        </span>
      </button>

      <p className="sr-only">{MCP_CONNECT_PROMPT}</p>
    </div>
  );
}
