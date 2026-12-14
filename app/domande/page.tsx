import type { Metadata } from "next";
import Link from "next/link";
import { AnswersMcpBanner, AnswersMcpBlock } from "@/components/answers/AnswersMcpBlock";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { ANSWER_GROUPS, ANSWER_QUESTIONS, answerPath, italianDate } from "@/lib/answers/questions";
import { answerTextWithKwh } from "@/lib/answers/effective";
import { latestAnswers } from "@/lib/answers/store";
import { publicSiteUrl } from "@/lib/app-url";
import { loadForPrerender } from "@/lib/build-fallback";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Domande frequenti sulle offerte luce",
  description:
    "Risposte aggiornate ogni giorno alle domande più frequenti sulle offerte luce: la più conveniente oggi per profilo (single, famiglia, pompa di calore, seconda casa, partita IVA), fisso o variabile, conviene Enel, Octopus, Edison, A2A, Hera, Iren o Plenitude, quando usare la lavatrice domani.",
  alternates: { canonical: publicSiteUrl() + "/domande" },
};

export default async function DomandePage() {
  const rows = (await loadForPrerender("domande", latestAnswers)) ?? [];
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Domande frequenti sulle offerte luce</h1>
          <AnswersMcpBanner />
          <p className="mt-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
            Ricalcoliamo le risposte ogni giorno: le offerte ogni notte con i dati ufficiali del Portale Offerte, per
            profili tipo dichiarati in ogni pagina; le ore migliori per consumare ogni pomeriggio, quando escono i prezzi
            di domani. Ogni risposta riporta la data del calcolo.
          </p>
          {ANSWER_GROUPS.map((group) => (
            <section key={group.id} className="mt-10" aria-labelledby={"gruppo-" + group.id}>
              <h2 id={"gruppo-" + group.id} className="text-xl font-semibold tracking-tight">
                {group.title}
              </h2>
              <ul className="mt-4 space-y-4">
                {ANSWER_QUESTIONS.filter((q) => q.group === group.id).map((q) => {
                  const row = bySlug.get(q.slug);
                  return (
                    <li key={q.slug} className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                      <h3 className="text-lg font-semibold tracking-tight">
                        <Link className="underline" href={answerPath(q.slug)}>
                          {q.question}
                        </Link>
                      </h3>
                      {row ? (
                        <>
                          <p className="mt-2 text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                            {answerTextWithKwh(row)}
                          </p>
                          <p className="mt-2 text-xs text-neutral-500">aggiornato al {italianDate(row.answer_date)}</p>
                        </>
                      ) : (
                        <p className="mt-2 text-sm text-neutral-500">Risposta non ancora disponibile.</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <AnswersMcpBlock />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
