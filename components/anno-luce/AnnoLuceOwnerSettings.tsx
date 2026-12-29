"use client";

import { useEffect, useState } from "react";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { annoLuceOwnedUpdatePrompt } from "@/lib/mcp/connect-prompt";

export function AnnoLuceOwnerSettings({
  forecastId,
  nextUpdateDay,
  nextUpdateLabel,
  frequency,
  notifyEmail,
  hasWebhook,
  webhookSecret,
  publicShareUrl,
}: {
  forecastId: string;
  nextUpdateDay: string;
  nextUpdateLabel: string;
  frequency: "weekly" | "monthly" | "quarterly";
  notifyEmail: boolean;
  hasWebhook: boolean;
  webhookSecret: string | null;
  publicShareUrl: string | null;
}) {
  const [day, setDay] = useState(nextUpdateDay);
  const [freq, setFreq] = useState(frequency);
  const [emailOn, setEmailOn] = useState(notifyEmail);
  const [webhook, setWebhook] = useState("");
  const [webhookSaved, setWebhookSaved] = useState(hasWebhook);
  const [secret, setSecret] = useState(webhookSecret);
  const [shareUrl, setShareUrl] = useState(publicShareUrl);
  const [updatePrompt, setUpdatePrompt] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    function onShare(event: Event) {
      const url = (event as CustomEvent<string>).detail;
      if (url) setShareUrl(url);
    }
    window.addEventListener("anno-luce-share", onShare);
    return () => window.removeEventListener("anno-luce-share", onShare);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "update_code", forecastId }),
    })
      .then((response) => response.json())
      .then((data: { ok?: boolean; code?: string }) => {
        if (!cancelled && data.ok && data.code) setUpdatePrompt(annoLuceOwnedUpdatePrompt(data.code));
      })
      .catch(() => {
        if (!cancelled) setMessage("Codice di aggiornamento non disponibile.");
      });
    return () => {
      cancelled = true;
    };
  }, [forecastId]);

  async function save(extra: Record<string, unknown> = {}) {
    setMessage(null);
    const response = await fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "settings",
        forecastId,
        nextUpdateDay: day,
        frequency: freq,
        notifyEmail: emailOn,
        ...extra,
      }),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string; webhookSecret?: string | null };
    if (!data.ok) {
      setMessage(data.error ?? "Salvataggio non riuscito.");
      return;
    }
    if (typeof data.webhookSecret === "string") setSecret(data.webhookSecret);
    if (extra.webhookUrl === null) {
      setWebhookSaved(false);
      setSecret(null);
    } else if (typeof extra.webhookUrl === "string") {
      setWebhookSaved(true);
    }
    setMessage("Impostazioni salvate.");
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
    } else {
      setMessage("Revoca non riuscita.");
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-base font-medium">Aggiornamenti</h2>
      <p className="mt-2 text-sm text-neutral-500">Prossimo aggiornamento: {nextUpdateLabel}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Giorno
          <input
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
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
            placeholder={webhookSaved ? "Lascia vuoto per non cambiare" : "https://"}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
          />
        </label>
      </div>
      {secret ? (
        <p className="mt-3 break-all text-sm text-neutral-600 dark:text-neutral-400">
          Segreto webhook: {secret}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void save(webhook.trim() ? { webhookUrl: webhook.trim() } : {})}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900"
        >
          Salva
        </button>
        {webhookSaved ? (
          <button type="button" onClick={() => void save({ webhookUrl: null })} className="text-sm underline">
            Rimuovi webhook
          </button>
        ) : null}
      </div>
      {shareUrl ? (
        <div className="mt-4 text-sm">
          <p className="break-all text-neutral-600 dark:text-neutral-400">Link pubblico: {shareUrl}</p>
          <button type="button" onClick={() => void revoke()} className="mt-2 underline">
            Revoca link pubblico
          </button>
        </div>
      ) : null}
      <div className="mt-6">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Per aggiornare questa stima con i consumi nuovi, copia le istruzioni.
        </p>
        <div className="mt-3">
          {updatePrompt ? (
            <AnnoLuceCopyPrompt prompt={updatePrompt} />
          ) : (
            <p className="text-sm text-neutral-500">Preparazione delle istruzioni…</p>
          )}
        </div>
      </div>
      {message ? <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{message}</p> : null}
    </section>
  );
}
