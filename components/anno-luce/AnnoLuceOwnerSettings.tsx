"use client";

import { useEffect, useState } from "react";
import { AnnoLuceCopyAiButton } from "@/components/anno-luce/AnnoLuceCopyAiButton";
import { annoLuceOwnedNotificationsPrompt } from "@/lib/mcp/connect-prompt";

export function AnnoLuceOwnerSettings({
  forecastId,
  lines,
  publicShareUrl,
}: {
  forecastId: string;
  lines: string[];
  publicShareUrl: string | null;
}) {
  const [shareUrl, setShareUrl] = useState(publicShareUrl);
  const [message, setMessage] = useState<string | null>(null);
  const prompt = annoLuceOwnedNotificationsPrompt(forecastId);

  useEffect(() => {
    function onShare(event: Event) {
      const url = (event as CustomEvent<string>).detail;
      if (url) setShareUrl(url);
    }
    window.addEventListener("anno-luce-share", onShare);
    return () => window.removeEventListener("anno-luce-share", onShare);
  }, []);

  async function revoke() {
    const response = await fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "revoke_share", forecastId }),
    });
    const data = (await response.json()) as { ok?: boolean };
    if (data.ok) {
      setShareUrl(null);
      setMessage("Link pubblico revocato.");
    } else {
      setMessage("Revoca non riuscita.");
    }
  }

  return (
    <section className="mt-10">
      <h2 className="text-xl font-medium text-foreground">Aggiornamenti e notifiche</h2>
      <ul className="mt-4 space-y-2">
        {lines.map((line) => (
          <li key={line} className="text-base leading-relaxed text-neutral-800 dark:text-neutral-200">
            {line}
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <AnnoLuceCopyAiButton
          text={prompt}
          className="inline-flex items-center gap-1.5 text-sm text-neutral-700 underline underline-offset-2 hover:text-foreground dark:text-neutral-300"
        />
      </div>
      {shareUrl ? (
        <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
          Link pubblico attivo.{" "}
          <button type="button" onClick={() => void revoke()} className="underline underline-offset-2">
            Revoca link pubblico
          </button>
        </p>
      ) : null}
      {message ? <p className="mt-3 text-sm text-neutral-700 dark:text-neutral-300">{message}</p> : null}
    </section>
  );
}
