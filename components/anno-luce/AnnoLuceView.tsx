import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceStudio } from "@/components/anno-luce/AnnoLuceStudio";
import type { AnnoLuceForecast } from "@/lib/anno-luce/types";

export function AnnoLuceView({
  snapshotId = "",
  forecast,
  expiresAt,
  nextUpdateAt = null,
  mode = "anonymous",
  forecastId = null,
  publicShareUrl = null,
}: {
  snapshotId?: string;
  forecast: AnnoLuceForecast;
  expiresAt: string;
  nextUpdateAt?: string | null;
  mode?: "anonymous" | "owner" | "public" | "history";
  forecastId?: string | null;
  publicShareUrl?: string | null;
}) {
  return (
    <AnnoLuceStudio
      snapshotId={snapshotId}
      initialForecast={forecast}
      expiresAt={expiresAt}
      nextUpdateAt={nextUpdateAt}
      mode={mode}
      forecastId={forecastId}
      publicShareUrl={publicShareUrl}
    />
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
      ? (
        <>
          I link di <AnnoLuceBrand className="text-[0.92em]" /> restano attivi 30 giorni e poi scadono. Chiedi
          una nuova previsione.
        </>
      )
      : kind === "unavailable"
        ? "Non riusciamo a leggere questa previsione in questo momento. Riprova tra qualche minuto."
        : (
          <>
            Questo indirizzo non corrisponde a una previsione <AnnoLuceBrand className="text-[0.92em]" />.
            Controlla il link o chiedine uno nuovo.
          </>
        );
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-3 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">{text}</p>
    </div>
  );
}
