"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CompareOfferScheda } from "@/components/offerte/CompareOfferScheda";
import { CurrentContractBadge, offerLabel, showCurrentContractBadge } from "@/components/anno-luce/offer-style";
import { customOfferSheetRows, isCustomOffer } from "@/lib/anno-luce/offer-sheet";
import type { AnnoLuceCustomOfferInput, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import type { OfferteCompareProfile } from "@/lib/offerte/compare-profile";

type SheetState =
  | { status: "loading" }
  | { status: "ok"; profile: OfferteCompareProfile; highlights: string[] }
  | { status: "unavailable"; name: string; seller: string | null; highlights: string[] }
  | { status: "error"; message: string };

export function AnnoLuceOfferSheet({
  offer,
  customOffer = null,
  notes = [],
  onClose,
}: {
  offer: AnnoLuceOfferForecast;
  customOffer?: AnnoLuceCustomOfferInput | null;
  notes?: string[];
  onClose: () => void;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const custom = isCustomOffer(offer);
  const [sheet, setSheet] = useState<SheetState>({ status: "loading" });
  const code = custom ? "" : (offer.offerCode?.trim() ?? "");

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (custom || !code) return;
    const controller = new AbortController();
    fetch(`/api/stima-luce/offer-sheet?cod=${encodeURIComponent(code)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json()) as {
          ok?: boolean;
          status?: string;
          profile?: OfferteCompareProfile;
          highlights?: string[];
          name?: string;
          seller?: string | null;
          error?: string;
        };
        if (response.ok && data.profile) {
          setSheet({
            status: "ok",
            profile: data.profile,
            highlights: data.highlights?.length ? data.highlights : offer.highlights,
          });
          return;
        }
        if (data.status === "unavailable") {
          setSheet({
            status: "unavailable",
            name: data.name ?? offer.name,
            seller: data.seller ?? offer.seller,
            highlights: data.highlights?.length ? data.highlights : offer.highlights,
          });
          return;
        }
        setSheet({
          status: "error",
          message: "Non riesco a caricare la scheda di questa offerta.",
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSheet({ status: "error", message: "Non riesco a caricare la scheda di questa offerta." });
      });
    return () => controller.abort();
  }, [code, custom, offer.highlights, offer.name, offer.seller, offer.unavailable]);

  const highlights =
    sheet.status === "ok" || sheet.status === "unavailable" ? sheet.highlights : offer.highlights;
  const title = custom
    ? offer.name
    : sheet.status === "ok"
      ? sheet.profile.nome
      : sheet.status === "unavailable"
        ? sheet.name
        : offerLabel(offer);
  const seller = custom
    ? (customOffer?.seller ?? offer.seller)
    : sheet.status === "ok"
      ? sheet.profile.venditore
      : sheet.status === "unavailable"
        ? sheet.seller
        : offer.seller;
  const customRows = custom ? customOfferSheetRows(offer, customOffer) : [];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col"
      >
        <header className="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.12em] text-neutral-500">Scheda offerta</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="text-xl font-semibold tracking-tight">
                {title}
              </h2>
              {showCurrentContractBadge(offer, title) ? <CurrentContractBadge /> : null}
            </div>
            {seller ? <p className="mt-0.5 text-sm text-neutral-500">{seller}</p> : null}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full border border-neutral-300 px-3 py-1 text-sm dark:border-neutral-700"
          >
            Chiudi
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {custom ? (
            <>
              <p className="mb-4 text-sm text-neutral-500">Inserita dall&apos;agente</p>
              {customRows.length > 0 ? (
                <dl className="space-y-2 text-sm">
                  {customRows.map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-3">
                      <dt className="text-neutral-500">{row.label}</dt>
                      <dd className="text-right font-medium">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {notes.length > 0 ? (
                <section className="mt-5">
                  <h3 className="text-xs font-medium uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
                    Tieni presente che
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-snug">
                    {notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          ) : (
            <>
              {sheet.status === "unavailable" || (offer.unavailable && sheet.status !== "ok" && sheet.status !== "error") ? (
                <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  {offer.unavailableReason ?? "Questa offerta non è più sul mercato."}
                </p>
              ) : null}
              {sheet.status === "loading" ? (
                <p className="text-sm text-neutral-500">Carico la scheda…</p>
              ) : null}
              {sheet.status === "error" ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">{sheet.message}</p>
              ) : null}
              {highlights.length > 0 ? (
                <section className="mb-5">
                  <h3 className="text-xs font-medium uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
                    Highlights di Kilowatt e Banane
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-snug">
                    {highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {sheet.status === "ok" ? (
                <CompareOfferScheda
                  scheda={sheet.profile.scheda}
                  dettaglio={sheet.profile.dettaglio}
                  className="space-y-5"
                />
              ) : null}
              {sheet.status === "unavailable" || sheet.status === "error" ? (
                <StoredOfferFacts offer={offer} />
              ) : null}
              {code ? (
                <p className="mt-8 border-t border-neutral-200 pt-4 text-xs break-all text-neutral-400 dark:border-neutral-800">
                  Codice offerta {code}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StoredOfferFacts({ offer }: { offer: AnnoLuceOfferForecast }) {
  const rows = [
    offer.priceType === "variable" ? "Prezzo variabile" : "Prezzo fisso",
    offer.energyEurKwh == null ? null : `${offer.energyEurKwh.toLocaleString("it-IT")} €/kWh`,
    offer.spreadEurKwh == null ? null : `spread ${offer.spreadEurKwh.toLocaleString("it-IT")} €/kWh`,
    offer.pcvEurYear == null ? null : `quota fissa ${Math.round(offer.pcvEurYear)} €/anno`,
  ].filter(Boolean);
  if (rows.length === 0) return null;
  return (
    <section className="mt-4">
      <h3 className="text-xs font-medium uppercase tracking-[0.12em] text-neutral-500">Dati già nella stima</h3>
      <p className="mt-2 text-sm">{rows.join(" · ")}</p>
    </section>
  );
}
