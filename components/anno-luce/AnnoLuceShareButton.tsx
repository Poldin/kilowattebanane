"use client";

import { Check, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const SHARE_TITLE = "Stima Anno Luce · Kilowatt e Banane";
const COPIED_MS = 2000;

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export function AnnoLuceShareButton() {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  async function copyCurrentUrl() {
    const url = window.location.href;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  }

  async function share() {
    const url = window.location.href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: SHARE_TITLE, url });
        return;
      } catch (error) {
        if (isAbortError(error)) return;
      }
    }

    try {
      await copyCurrentUrl();
    } catch {
      // Clipboard can be blocked; ignore so the button never throws.
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      aria-label={copied ? "Link copiato" : "Condividi Anno Luce"}
      className="inline-flex min-h-10 min-w-[12.25rem] items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100 dark:focus-visible:ring-neutral-600 dark:focus-visible:ring-offset-background"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
      ) : (
        <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      )}
      {copied ? "Link copiato" : "Condividi Anno Luce"}
    </button>
  );
}
