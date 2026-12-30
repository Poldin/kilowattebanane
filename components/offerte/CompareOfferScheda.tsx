"use client";

import type { ReactNode } from "react";
import {
  conGasShift,
  offerPotenzaKw,
} from "@/lib/offerte/sconto-axis";
import type { CompareScheda } from "@/lib/offerte/compare-scheda";
import type { OfferteHitDettaglio } from "@/lib/offerte/public-types";

export function CompareOfferScheda({
  scheda,
  dettaglio,
  className,
}: {
  scheda: CompareScheda;
  dettaglio: OfferteHitDettaglio;
  className?: string;
}) {
  const priceRows = priceLines(scheda);
  const audience = audienceLines(scheda);
  const vincoli = vincoloLines(scheda);
  const contatti = contattoLines(dettaglio);

  return (
    <div className={className ?? "mt-4 space-y-5 border-t border-neutral-200 pt-4 dark:border-neutral-800"}>
      {scheda.descrizione ? (
        <p className="whitespace-pre-wrap text-sm text-foreground">{scheda.descrizione}</p>
      ) : null}

      {priceRows.length > 0 ? (
        <SchedaBlock title="Prezzo">
          <SchedaRows rows={priceRows} />
        </SchedaBlock>
      ) : null}

      <SchedaBlock title="Sconti">
        {scheda.sconti.length === 0 ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Nessuno sconto</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {scheda.sconti.map((sconto, index) => (
              <li key={`${sconto.nome}-${index}`}>
                <p className="text-sm font-medium text-foreground">
                  {sconto.nome}
                  {sconto.valore ? (
                    <span className="font-normal text-neutral-500 dark:text-neutral-400">
                      {" · "}
                      {sconto.valore}
                    </span>
                  ) : null}
                </p>
                {sconto.meta ? (
                  <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">{sconto.meta}</p>
                ) : null}
                {sconto.nota ? (
                  <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">{sconto.nota}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SchedaBlock>

      {audience.length > 0 ? (
        <SchedaBlock title="A chi è rivolta">
          <SchedaRows rows={audience} columns />
        </SchedaBlock>
      ) : null}

      {vincoli.length > 0 ? (
        <SchedaBlock title="Vincoli">
          <SchedaRows rows={vincoli} />
        </SchedaBlock>
      ) : null}

      {contatti.length > 0 ? (
        <SchedaBlock title="Contatti e attivazione">
          <SchedaRows rows={contatti} columns />
        </SchedaBlock>
      ) : null}
    </div>
  );
}

function SchedaBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="text-xs font-medium uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
        {title}
      </h4>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function SchedaRows({
  rows,
  columns = false,
}: {
  rows: { label: string; value: ReactNode }[];
  columns?: boolean;
}) {
  return (
    <dl className={columns ? "grid gap-2 sm:grid-cols-2" : "flex flex-col gap-2"}>
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-xs text-neutral-500 dark:text-neutral-400">{row.label}</dt>
          <dd className="mt-0.5 text-sm text-foreground">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function priceLines(scheda: CompareScheda) {
  const rows: { label: string; value: ReactNode }[] = [];
  if (scheda.quotaFissaEurAnno != null) {
    rows.push({ label: "Quota fissa", value: `${formatAmount(scheda.quotaFissaEurAnno)} €/anno` });
  }
  if (scheda.quotaPotenzaEurKw != null) {
    rows.push({ label: "Quota potenza", value: `${formatAmount(scheda.quotaPotenzaEurKw)} €/kW` });
  }
  if (scheda.unaTantumEur != null) {
    rows.push({ label: "Una tantum", value: `${formatAmount(scheda.unaTantumEur)} €` });
  }
  const bands =
    scheda.energia.length > 0
      ? scheda.energia
      : scheda.variabile && scheda.indice
        ? [{ label: null, eurKwh: 0 }]
        : [];
  if (bands.length > 0) {
    rows.push({
      label: "Energia",
      value: (
        <span className="flex flex-col gap-0.5">
          {bands.map((band, index) => (
            <span key={`${band.label ?? "mono"}-${index}`}>
              {band.label ? (
                <span className="text-neutral-500 dark:text-neutral-400">{band.label} · </span>
              ) : null}
              {formatEnergyPhrase(band.eurKwh, scheda)}
            </span>
          ))}
        </span>
      ),
    });
  }
  const conGas = conGasLine(scheda);
  if (conGas) rows.push({ label: "Con gas dallo stesso venditore (primo anno)", value: conGas });
  rows.push({ label: "Dispacciamento", value: scheda.dispacciamento });
  if (scheda.verde) rows.push({ label: "Energia verde", value: scheda.verde });
  return rows;
}

function audienceLines(scheda: CompareScheda) {
  const rows: { label: string; value: ReactNode }[] = [];
  if (scheda.cliente) rows.push({ label: "Cliente", value: scheda.cliente });
  if (scheda.residente) rows.push({ label: "Residenza", value: scheda.residente });
  if (scheda.consumo) rows.push({ label: "Consumo ammesso", value: scheda.consumo });
  if (scheda.potenza) rows.push({ label: "Potenza ammessa", value: scheda.potenza });
  rows.push({ label: "Copertura", value: scheda.copertura });
  if (scheda.soloAbbinamento) {
    rows.push({ label: "Sottoscrizione", value: "Solo insieme a un’altra fornitura" });
  }
  if (scheda.onnicomprensiva) rows.push({ label: "Struttura", value: scheda.onnicomprensiva });
  return rows;
}

function vincoloLines(scheda: CompareScheda) {
  const rows: { label: string; value: ReactNode }[] = [];
  if (scheda.pluriennale) rows.push({ label: "Offerta pluriennale", value: scheda.pluriennale });
  if (scheda.onereRecesso) rows.push({ label: "Onere di recesso", value: scheda.onereRecesso });
  if (scheda.garanzie) rows.push({ label: "Deposito", value: scheda.garanzie });
  return rows;
}

function contattoLines(dettaglio: OfferteHitDettaglio) {
  const rows: { label: string; value: ReactNode }[] = [];
  if (dettaglio.telefono) {
    rows.push({
      label: "Telefono",
      value: (
        <a
          href={`tel:${dettaglio.telefono.replace(/[^\d+]/g, "")}`}
          className="underline underline-offset-2"
        >
          {dettaglio.telefono}
        </a>
      ),
    });
  }
  if (dettaglio.attivazione.length > 0) {
    rows.push({ label: "Attivazione", value: dettaglio.attivazione.join(", ") });
  }
  if (dettaglio.pagamento.length > 0) {
    rows.push({ label: "Pagamento", value: dettaglio.pagamento.join(", ") });
  }
  if (dettaglio.tipologiaContratto.length > 0) {
    rows.push({ label: "Quando si attiva", value: dettaglio.tipologiaContratto.join(", ") });
  }
  return rows;
}

/** Price with the discounts that need a gas supply from the same seller (dual fuel): shown apart, never ranked. */
function conGasLine(scheda: CompareScheda) {
  const spread = scheda.variabile ? (scheda.energia[0]?.eurKwh ?? null) : null;
  const gas = conGasShift(scheda.scontiRighe, offerPotenzaKw(scheda.cliente), spread);
  if (!gas) return null;
  const { shift, names } = gas;
  const parts: string[] = [];
  const pct = shift.energyPct ?? 0;
  if (!scheda.variabile && scheda.energia.length > 0 && (pct > 0 || shift.energyEurKwh > 0)) {
    parts.push(
      "energia " +
        scheda.energia
          .map((band) => (band.label ? band.label + " " : "") + formatEnergyPhrase(Math.max(0, band.eurKwh * (1 - pct) - shift.energyEurKwh), scheda))
          .join(", "),
    );
  } else {
    if (pct > 0) parts.push("energia −" + formatAmount(pct * 100) + "%");
    if (shift.energyEurKwh > 0) parts.push("energia −" + formatCentesimi(shift.energyEurKwh));
  }
  if ((shift.fixedPct ?? 0) > 0) parts.push("quota fissa −" + formatAmount((shift.fixedPct ?? 0) * 100) + "%");
  if (shift.monthlyEur > 0) parts.push("sconti −" + formatAmount(shift.monthlyEur * 12) + " €/anno");
  if (parts.length === 0) return null;
  return parts.join(" · ") + " (" + names.join(", ") + "). Non usato per la classifica.";
}

function formatEnergyPhrase(eurKwh: number, scheda: CompareScheda) {
  const spread = Math.abs(eurKwh) < 1e-8 ? null : formatCentesimi(Math.abs(eurKwh));
  if (!scheda.variabile || !scheda.indice) return spread ?? "—";
  const coeff = scheda.coefficiente;
  const base =
    coeff != null && Math.abs(coeff - 1) > 0.001
      ? `${formatAmount(coeff)} × ${scheda.indice}`
      : scheda.indice;
  if (!spread) return base;
  return eurKwh < 0 ? `${base} − ${spread}` : `${base} + ${spread}`;
}


function formatAmount(value: number) {
  return new Intl.NumberFormat("it-IT", {
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2,
  }).format(value);
}

function formatCentesimi(eurKwh: number) {
  const cent = eurKwh * 100;
  return `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: cent >= 10 ? 1 : 2 }).format(cent)} c€/kWh`;
}
