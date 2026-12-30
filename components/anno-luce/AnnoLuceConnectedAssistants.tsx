"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type AssistantItem = {
  clientId: string;
  name: string;
  grantedAt: string;
};

export function AnnoLuceConnectedAssistants({ assistants }: { assistants: AssistantItem[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function disconnect(clientId: string) {
    setBusy(clientId);
    setMessage(null);
    const response = await fetch("/api/stima-luce/oauth/grants", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId }),
    });
    const data = (await response.json()) as { ok?: boolean };
    setBusy(null);
    if (!data.ok) {
      setMessage("Disconnessione non riuscita.");
      return;
    }
    router.refresh();
  }

  return (
    <section className="mt-10">
      <h2 className="text-lg font-medium">Assistenti collegati</h2>
      <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        Un assistente collegato può vedere, creare e aggiornare le stime private e vedere l&apos;email
        dell&apos;account. Il nome mostrato non è verificato.
      </p>
      {assistants.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">Nessun assistente collegato.</p>
      ) : (
        <ul className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {assistants.map((item) => (
            <li key={item.clientId} className="flex items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">{item.name}</p>
                <p className="text-xs text-neutral-500">
                  Collegato il {new Date(item.grantedAt).toLocaleDateString("it-IT")}
                </p>
              </div>
              <button
                type="button"
                disabled={busy === item.clientId}
                onClick={() => void disconnect(item.clientId)}
                className="text-sm underline"
              >
                Disconnetti
              </button>
            </li>
          ))}
        </ul>
      )}
      {message ? <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{message}</p> : null}
    </section>
  );
}
