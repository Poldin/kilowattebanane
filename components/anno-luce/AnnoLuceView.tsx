import { AnnoLuceStudio } from "@/components/anno-luce/AnnoLuceStudio";
import type { AnnoLuceForecast } from "@/lib/anno-luce/types";

export function AnnoLuceView({
  snapshotId,
  forecast,
  pageUrl,
  expiresAt,
}: {
  snapshotId: string;
  forecast: AnnoLuceForecast;
  pageUrl: string;
  expiresAt: string;
}) {
  return (
    <AnnoLuceStudio
      snapshotId={snapshotId}
      initialForecast={forecast}
      pageUrl={pageUrl}
      expiresAt={expiresAt}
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
