import type { Metadata } from "next";
import { connection } from "next/server";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConnect } from "@/components/anno-luce/AnnoLuceConnect";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { AnnoLucePreview } from "@/components/anno-luce/AnnoLucePreview";
import { AnnoLuceShareButton } from "@/components/anno-luce/AnnoLuceShareButton";
import { landingPreviewWindow } from "@/lib/anno-luce/window";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

const title = "Anno Luce";
const description =
  "Quanto ti costerà la luce nei prossimi 12 mesi? Anno Luce stima la tua spesa mese per mese e ti dice se restare con la tua offerta o cambiarla.";
const shareUrl = `${publicSiteUrl()}/anno-luce`;
const shareTitle = `${title} · kilowatt e banane`;
const shareText =
  "Anno Luce: stimiamo il prezzo che pagherai per la luce nei prossimi 12 mesi e aggiorniamo la stima. Mese dopo mese.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${publicSiteUrl()}/anno-luce` },
  openGraph: {
    title: `${title} · kilowatt e banane`,
    description,
    url: `${publicSiteUrl()}/anno-luce`,
    locale: "it_IT",
    type: "website",
    siteName: "kilowatt e banane",
  },
};

const FAQ = [
  {
    question: "Come funziona la stima?",
    answer:
      "Le offerte arrivano dal Portale Offerte di ARERA. La stima combina i tuoi consumi mese per mese con il costo di ogni offerta. I prezzi delle offerte variabili sono stimati sui prezzi attesi per i prossimi mesi, quindi possono cambiare.",
  },
  {
    question: "Quali dati servono?",
    answer:
      "I tuoi consumi, cosa hai in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), la potenza del contatore e, se la conosci, la tua offerta attuale. Il CAP serve per le offerte della tua zona; senza CAP confrontiamo solo quelle nazionali. Puoi partire anche da una bolletta o dai consumi scaricati dal Portale Consumi. Non servono nome, email, POD o indirizzo.",
  },
  {
    question: "La mia pagina è anonima?",
    answer: "Sì. Il link al risultato non contiene dati personali e scade dopo 30 giorni.",
  },
  {
    question: "Con quali assistenti AI funziona?",
    answer:
      "Con gli assistenti che permettono di aggiungere un connettore MCP, come Claude, ChatGPT o Gemini. Non serve nessuna chiave. In ChatGPT le azioni complete dipendono dal piano.",
  },
] as const;

export default async function AnnoLuceLandingPage() {
  await connection();
  const preview = landingPreviewWindow();

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <header>
            <p className="text-4xl leading-none sm:text-5xl">
              <AnnoLuceBrand />
            </p>
            <h1 className="mt-5 max-w-xl text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
              Quanto ti costerà la luce nei prossimi 12 mesi?
            </h1>
            <div className="mt-4 max-w-xl space-y-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
              <p>Il prezzo che pagherai dipende da:</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>quanto consumerai</li>
                <li>quanto ti costerà ogni kWh</li>
              </ol>
              <p>
                Grazie a <AnnoLuceBrand className="align-baseline text-[0.86em] leading-none" /> ti
                aiutiamo a prevedere quanto pagherai e aggiorniamo i dati di mese in mese. Così sai
                sempre cosa ti conviene fare.
              </p>
            </div>
            <a
              href="#anno-luce-start"
              className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 transition-opacity hover:opacity-90 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
            >
              Inizia
            </a>
          </header>

          <section className="mt-12" aria-labelledby="anno-luce-assistant">
            <h2 id="anno-luce-assistant" className="text-xl font-semibold tracking-tight">
              Fatti supportare da chi ti conosce già
            </h2>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              Il tuo assistente AI sa già come ragioni e cosa ti serve. Collegato ad Anno Luce, ti
              aiuta a gestire anche la luce.
            </p>
            <p className="mt-4 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              Per iniziare, copia queste istruzioni e incollale nel tuo assistente AI.
            </p>
            <div className="mt-6">
              <AnnoLuceCopyPrompt />
            </div>
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-preview">
            <h2 id="anno-luce-preview" className="text-xl font-semibold tracking-tight">
              Esempio
            </h2>
            <AnnoLucePreview preview={preview} />
          </section>

          <section id="anno-luce-start" className="mt-12 scroll-mt-20" aria-labelledby="anno-luce-start-title">
            <h2 id="anno-luce-start-title" className="text-xl font-semibold tracking-tight">
              Come si inizia
            </h2>
            <ol className="mt-4 space-y-4">
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  1
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Copia le istruzioni.
                </p>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  2
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Incollale nel tuo assistente AI e rispondi alle domande, oppure carica una bolletta.
                </p>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  3
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Apri la tua pagina Anno Luce.
                </p>
              </li>
            </ol>
            <div className="mt-6">
              <AnnoLuceCopyPrompt />
            </div>
            <AnnoLuceConnect />
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-faq">
            <h2 id="anno-luce-faq" className="text-xl font-semibold tracking-tight">
              Domande frequenti
            </h2>
            <div className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {FAQ.map((item) => (
                <details key={item.question} className="group py-3">
                  <summary className="cursor-pointer list-none text-base font-medium tracking-tight marker:content-none [&::-webkit-details-marker]:hidden">
                    {item.question}
                  </summary>
                  <p className="mt-2 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section className="mt-12" aria-label="Condividi Anno Luce">
            <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              <AnnoLuceBrand className="align-baseline text-[0.86em] leading-none" />: stimiamo il
              prezzo che pagherai per la luce nei prossimi 12 mesi e aggiorniamo la stima. Mese dopo
              mese.
            </p>
            <p
              id="anno-luce-share-prompt"
              className="mt-6 text-base font-medium tracking-tight text-foreground"
            >
              A chi lo puoi consigliare?
            </p>
            <AnnoLuceShareButton
              url={shareUrl}
              title={shareTitle}
              text={shareText}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 transition-opacity hover:opacity-90 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
            />
          </section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
