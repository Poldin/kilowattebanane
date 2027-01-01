"use client";

import { Check, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const SHARE_TITLE = "Stima Luce by Kilowatt e Banane";
const COPIED_MS = 2000;
const DEFAULT_CLASSNAME =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-sm text-neutral-500 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:focus-visible:ring-neutral-600 dark:focus-visible:ring-offset-background";

type AnnoLuceShareButtonProps = {
  url?: string;
  title?: string;
  text?: string;
  className?: string;
  prepareUrl?: () => Promise<string>;
  onShared?: (url: string) => void;
};

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

async function copyUrl(url: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return;
  }
  const area = document.createElement("textarea");
  area.value = url;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(area);
  if (!ok) throw new Error("copy");
}

export function AnnoLuceShareButton({
  url: urlProp,
  title = SHARE_TITLE,
  text,
  className = DEFAULT_CLASSNAME,
  prepareUrl,
  onShared,
}: AnnoLuceShareButtonProps) {
  const [copied, setCopied] = useState(false);
  const [readyUrl, setReadyUrl] = useState(urlProp ?? "");
  const [error, setError] = useState<string | null>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (!prepareUrl) return;
    let cancelled = false;
    void prepareUrl()
      .then((url) => {
        if (!cancelled) setReadyUrl(url);
      })
      .catch(() => {
        if (!cancelled) setError("Link pubblico non pronto.");
      });
    return () => {
      cancelled = true;
    };
  }, [prepareUrl]);

  async function share() {
    setError(null);
    const url = readyUrl || urlProp || window.location.href;
    if (prepareUrl && !readyUrl) {
      setError("Attendi un attimo e riprova a condividere.");
      return;
    }
    const data = text ? { title, text, url } : { title, url };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(data);
        onShared?.(url);
        return;
      } catch (shareError) {
        if (isAbortError(shareError)) return;
      }
    }
    try {
      await copyUrl(url);
      setCopied(true);
      onShared?.(url);
      if (timeoutRef.current != null) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      setError("Condivisione non riuscita.");
    }
  }

  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={() => void share()}
        aria-label={copied ? "Link copiato" : "Condividi Stima Luce"}
        className={className}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
        ) : (
          <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
        )}
        {copied ? "Copiato" : "Condividi"}
      </button>
      {error ? <span className="mt-1 text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
