"use client";

import { useEffect, useState } from "react";

export function AnnoLuceRevokeShare({
  forecastId,
  publicShareUrl,
}: {
  forecastId: string;
  publicShareUrl: string | null;
}) {
  const [shareUrl, setShareUrl] = useState(publicShareUrl);
  const [message, setMessage] = useState<string | null>(null);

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

  if (!shareUrl && !message) return null;

  return (
    <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
      {shareUrl ? (
        <>
          Link pubblico attivo.{" "}
          <button type="button" onClick={() => void revoke()} className="underline underline-offset-2">
            Revoca link pubblico
          </button>
        </>
      ) : (
        message
      )}
    </p>
  );
}
