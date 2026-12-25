import { ShareButton } from "@/components/ShareButton";
import { AnnoLuceChart } from "@/components/anno-luce/AnnoLuceChart";
import type { AnnoLuceForecast, AnnoLuceOfferForecast } from "@/lib/anno-luce/types";
import { italianDate } from "@/lib/anno-luce/window";

const euro0 = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const euro2 = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });
const pct1 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

function rangeText(offer: AnnoLuceOfferForecast | null) {
  if (!offer || offer.priceType !== "variable") return null;
  if (offer.annualEurLow == null || offer.annualEurHigh == null) return null;
  return `${euro0.format(offer.annualEurLow)} – ${euro0.format(offer.annualEurHigh)}`;
}

function OfferCard({
  label,
  offer,
}: {
  label: string;
  offer: AnnoLuceOfferForecast | null;
}) {
  if (!offer) return null;
  const range = rangeText(offer);
  return (
    <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <p className="text-xs uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-tight">{offer.name}</p>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        {[offer.seller, offer.priceType === "variable" ? "prezzo variabile" : "prezzo fisso"]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="mt-3 text-2xl font-semibold tabular-nums">{euro0.format(offer.annualEur)}</p>
      <p className="text-sm text-neutral-500">in 12 mesi, IVA inclusa</p>
      {range ? (
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          Intervallo futures: {range}. È una previsione, non un prezzo bloccato.
        </p>
      ) : null}
    </div>
  );
}

export function AnnoLuceView({
  forecast,
  pageUrl,
  expiresAt,
}: {
  forecast: AnnoLuceForecast;
  pageUrl: string;
  expiresAt: string;
}) {
  const expiry = new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(expiresAt));

  return (
    <article>
      <p className="text-sm font-medium text-neutral-500">Anno Luce</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{forecast.verdict.title}</h1>
      <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
        {forecast.verdict.summary}
      </p>
      <p className="mt-4 text-sm text-neutral-500">
        Finestra {forecast.window.label}
        {forecast.window.activationDate ? ` · attivazione ${italianDate(forecast.window.activationDate)}` : ""}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <OfferCard label="Contratto attuale" offer={forecast.current} />
        <OfferCard label="Offerta consigliata" offer={forecast.recommended} />
        {forecast.bestFixed && forecast.bestFixed.offerCode !== forecast.recommended?.offerCode ? (
          <OfferCard label="Miglior fisso" offer={forecast.bestFixed} />
        ) : null}
        {forecast.bestVariable && forecast.bestVariable.offerCode !== forecast.recommended?.offerCode ? (
          <OfferCard label="Miglior variabile" offer={forecast.bestVariable} />
        ) : null}
      </div>

      {forecast.verdict.savingsEur != null ? (
        <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
          Risparmio stimato {euro0.format(forecast.verdict.savingsEur)}
          {forecast.verdict.savingsPct != null ? ` (${pct1.format(forecast.verdict.savingsPct)}%)` : ""} sui 12 mesi.
        </p>
      ) : null}

      {forecast.caveats.length > 0 ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-400">
          {forecast.caveats.map((caveat) => (
            <li key={caveat}>{caveat}</li>
          ))}
        </ul>
      ) : null}

      <h2 className="mt-10 text-xl font-semibold tracking-tight">Mese per mese</h2>
      <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        Flusso energetico (kWh) e flusso di cassa (€) sulla stessa finestra: si vedono i picchi di
        stagione, la quota fissa e, sulle variabili, l&apos;andamento del PUN.
      </p>
      <AnnoLuceChart forecast={forecast} />

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
              <th className="py-2 pr-3 font-medium">Mese</th>
              <th className="py-2 pr-3 font-medium">kWh</th>
              {forecast.current ? <th className="py-2 pr-3 font-medium">Attuale €</th> : null}
              {forecast.recommended ? <th className="py-2 pr-3 font-medium">Consigliata €</th> : null}
              {forecast.bestFixed && forecast.bestFixed.offerCode !== forecast.recommended?.offerCode ? (
                <th className="py-2 pr-3 font-medium">Fisso €</th>
              ) : null}
              {forecast.bestVariable && forecast.bestVariable.offerCode !== forecast.recommended?.offerCode ? (
                <th className="py-2 font-medium">Variabile €</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {forecast.window.months.map((month, index) => (
              <tr key={month.start} className="border-b border-neutral-100 dark:border-neutral-900">
                <td className="py-2 pr-3">{month.labelLong}</td>
                <td className="py-2 pr-3 tabular-nums">{kwh0.format(forecast.profile.kwhByMonth[index] ?? 0)}</td>
                {forecast.current ? (
                  <td className="py-2 pr-3 tabular-nums">{euro2.format(forecast.current.months[index]?.eur ?? 0)}</td>
                ) : null}
                {forecast.recommended ? (
                  <td className="py-2 pr-3 tabular-nums">
                    {euro2.format(forecast.recommended.months[index]?.eur ?? 0)}
                  </td>
                ) : null}
                {forecast.bestFixed && forecast.bestFixed.offerCode !== forecast.recommended?.offerCode ? (
                  <td className="py-2 pr-3 tabular-nums">{euro2.format(forecast.bestFixed.months[index]?.eur ?? 0)}</td>
                ) : null}
                {forecast.bestVariable && forecast.bestVariable.offerCode !== forecast.recommended?.offerCode ? (
                  <td className="py-2 tabular-nums">{euro2.format(forecast.bestVariable.months[index]?.eur ?? 0)}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-8">
        <ShareButton
          url={pageUrl}
          title="Anno Luce · kilowatt e banane"
          text={forecast.verdict.title}
          ariaLabel="Condividi questa previsione Anno Luce"
          className="inline-flex h-10 items-center justify-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900"
        />
      </div>

      <details className="mt-10 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <summary className="cursor-pointer text-sm font-medium">Ipotesi, curva futures e scadenza del link</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-400">
          {forecast.assumptions.map((item) => (
            <li key={item}>{item}</li>
          ))}
          <li>Questo link anonimo scade il {expiry}.</li>
        </ul>
        <p className="mt-3 text-sm text-neutral-500">{forecast.disclaimer}</p>
      </details>
    </article>
  );
}

export function AnnoLuceMissing({ kind }: { kind: "missing" | "expired" | "unavailable" }) {
  const title =
    kind === "expired"
      ? "Questo link è scaduto"
      : kind === "unavailable"
        ? "Previsione non disponibile"
        : "Previsione non trovata";
  const text =
    kind === "expired"
      ? "I link di Anno Luce restano attivi 30 giorni e poi scadono. Chiedi una nuova previsione."
      : kind === "unavailable"
        ? "Non riusciamo a leggere questa previsione in questo momento. Riprova tra qualche minuto."
        : "Questo indirizzo non corrisponde a una previsione Anno Luce. Controlla il link o chiedine uno nuovo.";
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-3 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">{text}</p>
    </div>
  );
}
