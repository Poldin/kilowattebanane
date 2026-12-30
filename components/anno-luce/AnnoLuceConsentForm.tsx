"use client";

import { useState } from "react";

export function AnnoLuceConsentForm({ authorizationId }: { authorizationId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approve" | "deny") {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/stima-luce/oauth/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ authorizationId, decision }),
    });
    const data = (await response.json()) as { ok?: boolean; redirectUrl?: string; error?: string };
    if (!data.ok || !data.redirectUrl) {
      setBusy(false);
      setError(data.error ?? "Richiesta non riuscita.");
      return;
    }
    window.location.assign(data.redirectUrl);
  }

  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
      <button
        type="button"
        disabled={busy}
        onClick={() => void decide("approve")}
        className="rounded-md bg-neutral-900 px-4 py-3 text-sm font-medium text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900"
      >
        Consenti
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void decide("deny")}
        className="rounded-md border border-neutral-300 px-4 py-3 text-sm dark:border-neutral-700"
      >
        Rifiuta
      </button>
      {error ? <p className="text-sm text-red-600 sm:basis-full">{error}</p> : null}
    </div>
  );
}
