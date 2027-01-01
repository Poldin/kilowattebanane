"use client";

import { useState } from "react";
import type { AnnoLucePastBillInput } from "@/lib/anno-luce/types";

export function AnnoLuceBillsForm({
  forecastId,
  bills,
}: {
  forecastId: string;
  bills: AnnoLucePastBillInput[];
}) {
  const [rows, setRows] = useState(bills);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kwh, setKwh] = useState("");
  const [eur, setEur] = useState("");
  const [split, setSplit] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(next: AnnoLucePastBillInput[]) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/stima-luce/account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "save_past_bills", forecastId, past_bills: next }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error ?? "Salvataggio non riuscito.");
      setRows(next);
      window.location.reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Salvataggio non riuscito.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-neutral-200 p-3.5 dark:border-neutral-800">
      <h2 className="text-sm font-semibold">Bollette reali</h2>
      <p className="mt-1 text-sm leading-snug text-neutral-500">
        Aggiungi le bollette già pagate. Nel totale in euro escludi il canone RAI. Se non conosci il prezzo, lascia vuoto il totale in euro. Se la bolletta copre più mesi, puoi indicare i kWh di ogni mese.
      </p>
      {rows.length > 0 ? (
        <ul className="mt-3 space-y-1.5 text-sm">
          {rows.map((bill) => (
            <li key={bill.id ?? `${bill.period_from}-${bill.period_to}`} className="flex items-baseline justify-between gap-3">
              <span>
                {bill.period_from} – {bill.period_to}: {bill.kwh.toLocaleString("it-IT")} kWh,{" "}
                {bill.eur == null
                  ? "n.d."
                  : `${bill.eur.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`}
              </span>
              <button
                type="button"
                className="text-sm text-neutral-500 underline-offset-2 hover:underline"
                disabled={saving}
                onClick={() => save(rows.filter((item) => item.id !== bill.id))}
              >
                Togli
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="mt-3 grid gap-2 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const monthly = split
            .split(/[,\n]/)
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
              const [month, value] = part.split(":");
              return { month: month?.trim() ?? "", kwh: Number(String(value ?? "").replace(",", ".")) };
            });
          const euro = eur.trim() ? Number(eur.replace(",", ".")) : null;
          void save([
            ...rows,
            {
              period_from: from,
              period_to: to,
              kwh: Number(kwh.replace(",", ".")),
              eur: euro,
              monthly_kwh: monthly.length > 0 ? monthly : undefined,
            },
          ]);
        }}
      >
        <label className="text-sm">
          Dal
          <input className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950" type="date" value={from} onChange={(event) => setFrom(event.target.value)} required />
        </label>
        <label className="text-sm">
          Al
          <input className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950" type="date" value={to} onChange={(event) => setTo(event.target.value)} required />
        </label>
        <label className="text-sm">
          kWh totali
          <input className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950" inputMode="decimal" value={kwh} onChange={(event) => setKwh(event.target.value)} required />
        </label>
        <label className="text-sm">
          Totale € senza canone RAI, facoltativo
          <input className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950" inputMode="decimal" value={eur} onChange={(event) => setEur(event.target.value)} />
        </label>
        <label className="text-sm sm:col-span-2">
          kWh per mese, facoltativo (es. 2026-10:285,333)
          <input className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950" value={split} onChange={(event) => setSplit(event.target.value)} />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900"
        >
          Aggiungi bolletta
        </button>
      </form>
      {error ? <p className="mt-2 text-sm text-amber-800">{error}</p> : null}
    </section>
  );
}
