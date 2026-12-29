export const ANNO_LUCE_PAGE_DISCLAIMER =
  "Stima indicativa, non vincolante. Le offerte variabili sono una previsione. Verifica le condizioni dal venditore prima di sottoscrivere.";

export function AnnoLuceDisclaimer() {
  return (
    <p className="mt-6 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">{ANNO_LUCE_PAGE_DISCLAIMER}</p>
  );
}
