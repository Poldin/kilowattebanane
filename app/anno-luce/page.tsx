import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConnect } from "@/components/anno-luce/AnnoLuceConnect";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { AnnoLuceLandingVideo } from "@/components/anno-luce/AnnoLuceLandingVideo";
import { AnnoLucePreview } from "@/components/anno-luce/AnnoLucePreview";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceText } from "@/components/anno-luce/AnnoLuceText";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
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

const FAQ = [
  {
    question: "Quanto costa Anno Luce?",
    answer:
      "Anno Luce costa 28 € all'anno, poco più di 2 € al mese. Include la stima di quanto spenderai di luce nei prossimi 12 mesi, aggiornata ogni mese. I primi 100 profili registrati lo hanno gratis per sempre.",
  },
  {
    question: "Se esistono già comparatori gratis, perché dovrei pagare per Anno Luce?",
    answer:
      "Molti comparatori gratuiti guadagnano dai fornitori partner a cui ti indirizzano. Per questo non sempre ti mostrano tutto il mercato e si fermano al confronto di oggi. Anno Luce lo paghi tu, quindi lavora solo per te: parte dai tuoi consumi, ti mostra quanto spenderai nei prossimi 12 mesi e aggiorna l'analisi ogni mese.",
  },
  {
    question: "Come funziona la stima?",
    answer:
      "Le offerte arrivano dal Portale Offerte di ARERA. La stima combina i tuoi consumi mese per mese con il costo di ogni offerta. I prezzi delle offerte variabili sono stimati sui prezzi attesi per i prossimi mesi, quindi possono cambiare.",
  },
  {
    question: "Quali dati servono?",
    answer:
      "I tuoi consumi, cosa hai in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), la potenza del contatore e, se la conosci, la tua offerta attuale. Il CAP serve per le offerte della tua zona; senza CAP confrontiamo solo quelle nazionali. Puoi partire anche da una bolletta o dai consumi scaricati dal Portale Consumi. Non servono nome, POD o indirizzo. L'email serve solo se vuoi il promemoria mensile per aggiornare la stima.",
  },
  {
    question: "La mia pagina è anonima?",
    answer:
      "Sì. Il link al risultato non contiene dati personali. Senza aggiornamenti mensili scade dopo 30 giorni. Se attivi il promemoria, l'email resta privata e il link dell'ultima stima resta disponibile finché gli aggiornamenti sono attivi.",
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
  const user = await getAnnoLuceUser();
  const bannerHref = user ? "/anno-luce/account" : "/anno-luce/accedi?tab=registrati";

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <Link
          href={bannerHref}
          className="block w-full bg-[#F5D547] px-4 py-2 text-center text-sm font-medium leading-snug text-[#111111] transition-opacity hover:opacity-90 sm:py-2.5"
        >
          <AnnoLuceText text="I primi 100 profili registrati hanno Anno Luce gratis per sempre." />{" "}
          <span className="font-semibold underline decoration-[#111111]/60 underline-offset-2">
            Registrati!
          </span>
        </Link>
        <AnnoLuceLandingVideo />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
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
                <AnnoLuceText text="Grazie a Anno Luce ti aiutiamo a prevedere quanto pagherai e aggiorniamo i dati di mese in mese. Così sai sempre cosa ti conviene fare." />
              </p>
            </div>
            <Link
              href={bannerHref}
              className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 transition-opacity hover:opacity-90 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
            >
              Registrati e inizia
            </Link>
          </header>

          <section className="mt-12" aria-labelledby="anno-luce-assistant">
            <h2 id="anno-luce-assistant" className="text-xl font-semibold tracking-tight">
              Fatti supportare da chi ti conosce già
            </h2>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              <AnnoLuceText text="Il tuo assistente AI sa già come ragioni e cosa ti serve. Collegato ad Anno Luce, ti aiuta a gestire anche la luce." />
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
                  <AnnoLuceText text="Apri la tua pagina Anno Luce." />
                </p>
              </li>
            </ol>
            <div className="mt-6">
              <AnnoLuceCopyPrompt />
            </div>
            <AnnoLuceConnect />
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-price">
            <h2 id="anno-luce-price" className="text-xl font-semibold tracking-tight">
              Prezzo
            </h2>
            <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">
              <AnnoLuceText text="€28 all'anno" />
            </p>
            <p className="mt-2 text-pretty text-base font-medium tracking-tight">
              <AnnoLuceText text="I primi 100 profili registrati lo hanno gratis per sempre." />
            </p>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              <AnnoLuceText text="Include la stima di quanto spenderai di luce nei prossimi 12 mesi, aggiornata ogni mese." />
            </p>
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-faq">
            <h2 id="anno-luce-faq" className="text-xl font-semibold tracking-tight">
              Domande frequenti
            </h2>
            <div className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {FAQ.map((item) => (
                <details key={item.question} className="group py-3">
                  <summary className="cursor-pointer list-none text-base font-medium tracking-tight marker:content-none [&::-webkit-details-marker]:hidden">
                    <AnnoLuceText text={item.question} />
                  </summary>
                  <p className="mt-2 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                    <AnnoLuceText text={item.answer} />
                  </p>
                </details>
              ))}
            </div>
          </section>

          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
