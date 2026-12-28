"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ANNO_LUCE_CONNECT_PROMPT } from "@/lib/mcp/connect-prompt";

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

export function AnnoLuceCopyPrompt({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  const [showPasteHint, setShowPasteHint] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onCopy = useCallback(async () => {
    const ok = await copyText(ANNO_LUCE_CONNECT_PROMPT);
    if (!ok) return;
    navigator.vibrate?.(30);
    setCopied(true);
    setShowPasteHint(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  return (
    <div className={className}>
      <button
        type="button"
        onClick={onCopy}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition-colors hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98] sm:w-auto ${
          copied
            ? "bg-[#165B44] text-white focus-visible:outline-[#165B44] dark:bg-[#1F7A58]"
            : "bg-neutral-900 text-yellow-50 focus-visible:outline-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 dark:focus-visible:outline-neutral-100"
        }`}
      >
        <span
          key={copied ? "done" : "idle"}
          aria-hidden
          className={`flex shrink-0 ${copied ? "kwb-copy-pop" : ""}`}
        >
          {copied ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <Copy className="h-4 w-4" strokeWidth={2} />}
        </span>
        <span aria-live="polite">{copied ? "Copiato!" : "Calcola il mio anno luce"}</span>
      </button>
      {showPasteHint ? (
        <p className="mt-3 text-pretty text-sm leading-relaxed text-neutral-700 dark:text-neutral-300" aria-live="polite">
          Prompt copiato. Incollalo nel tuo assistente AI.
        </p>
      ) : null}
    </div>
  );
}
