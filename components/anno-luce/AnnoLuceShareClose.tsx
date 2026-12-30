import { AnnoLuceCopyAiButton } from "@/components/anno-luce/AnnoLuceCopyAiButton";
import { AnnoLuceShareButton } from "@/components/anno-luce/AnnoLuceShareButton";
import { AnnoLuceText } from "@/components/anno-luce/AnnoLuceText";
import { publicSiteUrl } from "@/lib/app-url";

const SHARE_TITLE = "Stima Luce by Kilowatt e Banane";
const SHARE_TEXT =
  "Stima Luce: stimiamo il prezzo che pagherai per la luce nei prossimi 12 mesi e aggiorniamo la stima. Mese dopo mese.";

const COPY_AI_GHOST_CLASS =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100 dark:focus-visible:ring-neutral-600 dark:focus-visible:ring-offset-background";

export function AnnoLuceShareClose({
  className = "mt-12",
  copyText,
}: {
  className?: string;
  copyText?: string;
}) {
  const shareUrl = `${publicSiteUrl()}/stima-luce`;

  return (
    <section className={className} aria-label="Condividi Stima Luce">
      <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
        <AnnoLuceText text="Stima Luce: stimiamo il prezzo che pagherai per la luce nei prossimi 12 mesi e aggiorniamo la stima. Mese dopo mese." />
      </p>
      <p
        id="anno-luce-share-prompt"
        className="mt-6 text-base font-medium tracking-tight text-foreground"
      >
        A chi lo puoi consigliare?
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2 sm:gap-3">
        <AnnoLuceShareButton
          url={shareUrl}
          title={SHARE_TITLE}
          text={SHARE_TEXT}
          className="inline-flex w-auto items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 transition-opacity hover:opacity-90 dark:bg-neutral-100 dark:text-neutral-900"
        />
        {copyText ? <AnnoLuceCopyAiButton text={copyText} className={COPY_AI_GHOST_CLASS} /> : null}
      </div>
    </section>
  );
}
