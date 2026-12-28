import type { Metadata } from "next";
import { connection } from "next/server";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConnect } from "@/components/anno-luce/AnnoLuceConnect";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { AnnoLucePreview } from "@/components/anno-luce/AnnoLucePreview";
import { landingPreviewWindow } from "@/lib/anno-luce/window";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

const title = "Anno Luce";
const description =
  "Quanto ti costerà la luce nei prossimi 12 mesi? Anno Luce stima la tua spesa mese per mese e ti dice se restare con la tua offerta o cambiarla.";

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

const ASSISTANT_SUPPORT = [
  {
    title: "Gli parli come sempre",
    body: "Racconti la tua casa a parole tue, oppure gli passi una bolletta, e lui raccoglie i dati giusti.",
  },
  {
    title: "Tu hai i consumi, noi i prezzi",
    body: "L'assistente unisce le tue abitudini con i dati di Kilowatt e Banane sulle offerte e sul mercato dell'energia.",
  },
  {
    title: "Puoi chiedergli il perché",
    body: "Ti spiega cosa pesa di più sulla tua spesa e se ti conviene restare con la tua offerta o cambiarla.",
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
              <p>Il prezzo che pagherai per le prossime bollette dipende da:</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>quanto consumerai (lo misuriamo in kWh)</li>
                <li>quanto ti costerà ogni kWh</li>
              </ol>
              <p>Le tue abitudini e l&apos;attenzione anche ai piccoli gesti di risparmio possono incidere sul tuo consumo.</p>
              <p>
                La tua tariffa e le notizie positive o negative che influenzano il costo mondiale
                dell&apos;energia, invece, modificano il costo di ogni kWh.
              </p>
              <p>
                Anno Luce ti aiuta a prevedere quanto consumerai e quanto potrebbe costarti ogni kWh.
                Così puoi decidere consapevolmente.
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
            <ul className="mt-4 space-y-5">
              {ASSISTANT_SUPPORT.map((item) => (
                <li key={item.title}>
                  <h3 className="text-base font-medium tracking-tight">{item.title}</h3>
                  <p className="mt-1 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {item.body}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              Così decidi con qualcuno che parte dal tuo caso, invece di confrontare le tariffe da
              solo.
            </p>
            <p className="mt-6 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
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

          <section className="mt-12" aria-labelledby="anno-luce-method">
            <h2 id="anno-luce-method" className="text-xl font-semibold tracking-tight">
              Come funziona la stima
            </h2>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              Le offerte arrivano dal Portale Offerte di ARERA. I prezzi delle offerte variabili sono
              stimati sui prezzi attesi per i prossimi mesi, quindi possono cambiare. Il link al
              risultato è anonimo e scade dopo 30 giorni.
            </p>
          </section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
