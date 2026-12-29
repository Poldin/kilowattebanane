"use client";

import { useState } from "react";

export function AnnoLuceOwnerSettings({
  forecastId,
  nextUpdateAt,
  frequency,
  notifyEmail,
  hasWebhook,
  publicShareUrl,
}: {
  forecastId: string;
  nextUpdateAt: string;
  frequency: "weekly" | "monthly" | "quarterly";
  notifyEmail: boolean;
  hasWebhook: boolean;
  publicShareUrl: string | null;
}) {
  const [when, setWhen] = useState(toLocalInput(nextUpdateAt));
  const [freq, setFreq] = useState(frequency);
  const [emailOn, setEmailOn] = useState(notifyEmail);
  const [webhook, setWebhook] = useState("");
  const [shareUrl, setShareUrl] = useState(publicShareUrl);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setMessage(null);
    const response = await fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "settings",
        forecastId,
        nextUpdateAt: new Date(when).toISOString(),
        frequency: freq,
        notifyEmail: emailOn,
        webhookUrl: webhook.trim() ? webhook.trim() : hasWebhook ? undefined : null,
      }),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string };
    setMessage(data.ok ? "Impostazioni salvate." : (data.error ?? "Salvataggio non riuscito."));
  }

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
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-base font-medium">Aggiornamenti</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Prossimo aggiornamento
          <input
            type="datetime-local"
            value={when}
            onChange={(event) => setWhen(event.target.value)}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          />
        </label>
        <label className="text-sm">
          Frequenza
          <select
            value={freq}
            onChange={(event) => setFreq(event.target.value as typeof freq)}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          >
            <option value="weekly">settimanale</option>
            <option value="monthly">mensile</option>
            <option value="quarterly">trimestrale</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={emailOn} onChange={(event) => setEmailOn(event.target.checked)} />
          Avviso via email
        </label>
        <label className="text-sm sm:col-span-2">
          Webhook https (facoltativo)
          <input
            value={webhook}
            onChange={(event) => setWebhook(event.target.value)}
            placeholder={hasWebhook ? "Lascia vuoto per non cambiare" : "https://"}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          />
        </label>
      </div>
      <button
        type="button"
        onClick={() => void save()}
        className="mt-4 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900"
      >
        Salva
      </button>
      {shareUrl ? (
        <div className="mt-4 text-sm">
          <p className="break-all text-neutral-600 dark:text-neutral-400">Link pubblico: {shareUrl}</p>
          <button type="button" onClick={() => void revoke()} className="mt-2 underline">
            Revoca link pubblico
          </button>
        </div>
      ) : null}
      {message ? <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{message}</p> : null}
    </section>
  );
}

function toLocalInput(iso: string) {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
