"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";
import { ANNO_LUCE_CONNECT_PROMPT } from "@/lib/mcp/connect-prompt";

const CTA_MARKS = AI_MARKS.slice(0, 3);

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

function Mark({ mark }: { mark: AiMark }) {
  if (mark.monogram) {
    return <span className="text-[11px] font-semibold leading-none text-[#111111]">{mark.monogram}</span>;
  }
  return (
    <svg viewBox="0 0 24 24" className="h-[14px] w-[14px]" aria-hidden>
      <path fill={mark.hex} d={mark.path} />
    </svg>
  );
}

function AssistantMarks() {
  return (
    <span className="flex items-center" aria-hidden>
      {CTA_MARKS.map((mark, index) => (
        <span
          key={mark.name}
          className="-ml-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-neutral-900 first:ml-0 dark:ring-neutral-100"
          style={{ zIndex: CTA_MARKS.length - index }}
        >
          <Mark mark={mark} />
        </span>
      ))}
    </span>
  );
}

export function AnnoLuceCopyPrompt({
  className = "",
  prompt,
  loadPrompt,
}: {
  className?: string;
  prompt?: string;
  loadPrompt?: () => Promise<string>;
}) {
  const [copied, setCopied] = useState(false);
  const [showPasteHint, setShowPasteHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readyText, setReadyText] = useState(prompt ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!loadPrompt) return;
    let cancelled = false;
    void loadPrompt()
      .then((text) => {
        if (!cancelled) setReadyText(text);
      })
      .catch(() => {
        if (!cancelled) setError("Istruzioni non pronte. Riprova.");
      });
    return () => {
      cancelled = true;
    };
  }, [loadPrompt]);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onCopy = useCallback(async () => {
    setError(null);
    const text = readyText || prompt || ANNO_LUCE_CONNECT_PROMPT;
    if (loadPrompt && !readyText) {
      setError("Attendi un attimo e riprova a copiare.");
      return;
    }
    const ok = await copyText(text);
    if (!ok) {
      setError("Copia non riuscita.");
      return;
    }
    navigator.vibrate?.(30);
    setCopied(true);
    setShowPasteHint(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, [loadPrompt, prompt, readyText]);

  return (
    <div className={className}>
      <button
        type="button"
        onClick={onCopy}
        className={`inline-flex w-full max-w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-3 text-sm font-semibold transition-colors hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98] sm:w-auto sm:px-5 ${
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
          {copied ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <AssistantMarks />}
        </span>
        <span aria-live="polite">{copied ? "Copiato!" : "Copia le istruzioni per l'AI"}</span>
      </button>
      {error ? (
        <p className="mt-3 text-sm text-red-600" aria-live="polite">
          {error}
        </p>
      ) : null}
      {showPasteHint ? (
        <p className="mt-3 text-pretty text-sm leading-relaxed text-neutral-700 dark:text-neutral-300" aria-live="polite">
          Istruzioni copiate. Incollale nel tuo assistente AI.
        </p>
      ) : null}
    </div>
  );
}
