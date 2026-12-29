"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { annoLuceLinkedConnectPrompt } from "@/lib/mcp/connect-prompt";
import { createClient } from "@/lib/supabase/client";

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

type ForecastItem = {
  id: string;
  label: string | null;
  annualEur: number | null;
};

export function AnnoLuceAccountHome({
  forecasts,
}: {
  forecasts: ForecastItem[];
}) {
  const router = useRouter();
  const [labels, setLabels] = useState<Record<string, string>>(
    Object.fromEntries(forecasts.map((item) => [item.id, item.label ?? ""])),
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut({ scope: "local" });
    router.replace("/anno-luce");
    router.refresh();
  }

  async function saveLabel(forecastId: string) {
    await fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "settings", forecastId, label: labels[forecastId] ?? "" }),
    });
    setRenaming(null);
    router.refresh();
  }

  async function loadPrompt() {
    const response = await fetch("/api/anno-luce/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "link_code" }),
    });
    const data = (await response.json()) as { ok?: boolean; code?: string };
    if (!data.ok || !data.code) throw new Error("link");
    return annoLuceLinkedConnectPrompt(data.code);
  }

  async function registerPasskey() {
    setPasskeyMessage(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.registerPasskey();
      setPasskeyMessage(error ? "Passkey non attivata." : "Passkey attivata su questo dispositivo.");
    } catch {
      setPasskeyMessage("Passkey non attivata.");
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-3xl leading-none">
          <AnnoLuceBrand />
        </h1>
        <button
          type="button"
          onClick={() => void signOut()}
          className="text-sm text-neutral-700 underline dark:text-neutral-300"
        >
          Esci
        </button>
      </div>

      <div className="mt-4">
        <button type="button" onClick={() => void registerPasskey()} className="text-sm underline">
          Attiva la passkey su questo dispositivo
        </button>
        {passkeyMessage ? <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">{passkeyMessage}</p> : null}
      </div>

      {forecasts.length === 0 ? (
        <div className="mt-8">
          <p className="text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            Non hai ancora una stima. Parla con l&apos;assistente AI che preferisci, tramite MCP, e
            copia le istruzioni qui sotto.
          </p>
          <div className="mt-6">
            <AnnoLuceCopyPrompt loadPrompt={loadPrompt} />
          </div>
        </div>
      ) : (
        <ul className="mt-8 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {forecasts.map((item) => (
            <li key={item.id} className="py-4">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/anno-luce/f/${item.id}`} className="text-base font-medium underline">
                  {item.label?.trim() || "Stima senza etichetta"}
                </Link>
                <span className="shrink-0 text-sm tabular-nums text-neutral-600 dark:text-neutral-400">
                  {item.annualEur == null ? "—" : `€${euro0.format(Math.round(item.annualEur))}`}
                </span>
              </div>
              {renaming === item.id ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={labels[item.id] ?? ""}
                    maxLength={40}
                    onChange={(event) =>
                      setLabels((current) => ({ ...current, [item.id]: event.target.value }))
                    }
                    placeholder="Etichetta"
                    className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm dark:border-neutral-700"
                  />
                  <button
                    type="button"
                    onClick={() => void saveLabel(item.id)}
                    className="rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700"
                  >
                    Salva
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRenaming(item.id)}
                  className="mt-2 text-sm text-neutral-600 underline dark:text-neutral-400"
                >
                  Rinomina
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {forecasts.length > 0 ? (
        <div className="mt-8">
          <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Per aggiungere un&apos;altra stima, copia le istruzioni e incollale nel tuo assistente AI.
          </p>
          <div className="mt-4">
            <AnnoLuceCopyPrompt loadPrompt={loadPrompt} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
