"use client";

import { Check, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const SHARE_TITLE = "Stima Anno Luce · Kilowatt e Banane";
const COPIED_MS = 2000;
const DEFAULT_CLASSNAME =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 dark:border-neutral-700 dark:hover:bg-neutral-900 dark:focus-visible:ring-neutral-600 dark:focus-visible:ring-offset-background";

type AnnoLuceShareButtonProps = {
  url?: string;
  title?: string;
  text?: string;
  className?: string;
  resolveUrl?: () => Promise<string>;
};

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export function AnnoLuceShareButton({
  url: urlProp,
  title = SHARE_TITLE,
  text,
  className = DEFAULT_CLASSNAME,
  resolveUrl,
}: AnnoLuceShareButtonProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  async function copyUrl(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  }

  async function share() {
    const url = resolveUrl ? await resolveUrl() : (urlProp ?? window.location.href);
    const data = text ? { title, text, url } : { title, url };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        if (isAbortError(error)) return;
      }
    }

    try {
      await copyUrl(url);
    } catch {
      // Clipboard can be blocked; ignore so the button never throws.
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      aria-label={copied ? "Link copiato" : "Condividi Anno Luce"}
      className={className}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
      ) : (
        <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      )}
      {copied ? "Copiato" : "Condividi"}
    </button>
  );
}
