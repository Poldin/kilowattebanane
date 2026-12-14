import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OfferTable, WindowTable } from "@/components/answers/AnswerTables";
import { AnswersMcpBlock } from "@/components/answers/AnswersMcpBlock";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import {
  ANSWER_PROFILE,
  ANSWER_SLUGS,
  answerPath,
  answerQuestion,
  decimal,
  euro,
  italianDate,
  isAnswerSlug,
  type AnswerQuestion,
} from "@/lib/answers/questions";
import { answerTextWithKwh, rowKwh } from "@/lib/answers/effective";
import { answerWeekBefore, latestAnswer } from "@/lib/answers/store";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";
import { answerFaq, resultOf, weekDelta } from "@/lib/answers/view";
import { publicSiteUrl } from "@/lib/app-url";
import { loadForPrerender } from "@/lib/build-fallback";
import { romeToday } from "@/lib/day-ahead-query";

export const revalidate = 3600;
export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return ANSWER_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const q = answerQuestion(slug);
  if (!q) return {};
  return {
    title: q.question,
    description: q.description,
    alternates: { canonical: publicSiteUrl() + answerPath(q.slug) },
  };
}

async function loadPage(q: AnswerQuestion) {
  const row = await latestAnswer(q.slug);
  const prev = row ? await answerWeekBefore(row) : null;
  return { row, prev };
}

function AnswerBody({ row, q }: { row: AnswerRow; q: AnswerQuestion }) {
  const r = resultOf(row);
  const vatExcluded = r.vat === "excluded";
  const kwh = rowKwh(row);
  if (q.kind === "cheapest") {
    const top = r.top ?? [];
    if (top.length === 0) return null;
    return (
      <OfferTable
        caption={"Le 5 offerte luce più convenienti: " + q.short}
        offers={top.map((offer) => ({ offer }))}
        vatExcluded={vatExcluded}
        kwh={kwh}
        footnote={vatExcluded ? "Importi IVA esclusa (IVA 22% a parte), utenza non domestica in bassa tensione." : null}
      />
    );
  }
  if (q.kind === "fixed-variable") {
    const rows = [
      r.best_fixed ? { label: "Fisso", offer: r.best_fixed } : null,
      r.best_variable ? { label: "Variabile", offer: r.best_variable } : null,
    ].filter((x): x is { label: string; offer: AnswerOffer } => x != null);
    if (rows.length === 0) return null;
    return (
      <>
        <OfferTable caption="Migliore offerta a prezzo fisso e a prezzo variabile" firstColumn="Tipo" offers={rows} kwh={kwh} />
        {r.difference_eur != null && r.cheaper && r.cheaper !== "equal" ? (
          <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            Differenza: {euro(r.difference_eur)} € l&apos;anno a favore del {r.cheaper === "fixed" ? "fisso" : "variabile"}
            {r.counts ? " (offerte confrontate: " + euro(r.counts.fixed) + " a prezzo fisso, " + euro(r.counts.variable) + " a prezzo variabile)" : ""}.
          </p>
        ) : null}
      </>
    );
  }
  if (q.kind === "washer") {
    const rows = [
      ...(r.cheapest_windows ?? []).map((window, i) => ({ label: i === 0 ? "La più economica" : "Economica", window })),
      ...(r.dearest_windows ?? []).map((window, i) => ({ label: i === 0 ? "La più cara" : "Cara", window })),
    ];
    const bands = (r.bands ?? []).filter((b) => b.id !== "F23");
    return (
      <>
        {rows.length > 0 ? <WindowTable caption="Fasce di 2 ore più economiche e più care di domani" rows={rows} /> : null}
        {r.cheapest_3h_window ? (
          <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            Per un programma lungo (3 ore) la finestra più economica è {r.cheapest_3h_window.from_local}–{r.cheapest_3h_window.to_local} (
            {decimal(r.cheapest_3h_window.avg_cent_per_kwh, 1)} c€/kWh).
          </p>
        ) : null}
        {bands.length > 0 ? (
          <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            Fasce di domani all&apos;ingrosso:{" "}
            {bands.map((b) => b.label + (b.hours_local ? " (" + b.hours_local + ")" : "") + " " + decimal(b.cent_per_kwh, 1) + " c€/kWh").join(" · ")}.
          </p>
        ) : null}
      </>
    );
  }
  const label = r.supplier ?? "";
  const rows: { label: string; offer: AnswerOffer; eur?: number }[] = [];
  if (r.best_supplier_offer) rows.push({ label: "Migliore " + label + " (" + r.best_supplier_offer.rank + "ª)", offer: r.best_supplier_offer });
  if (r.market_best) rows.push({ label: "Più conveniente del mercato", offer: r.market_best });
  const gas = r.best_with_gas?.annual_eur_with_gas != null ? r.best_with_gas : null;
  if (gas) rows.push({ label: label + " con gas", offer: gas, eur: gas.annual_eur_with_gas! });
  const others = (r.supplier_top ?? []).slice(1);
  const notes = [
    gas
      ? "«" + label + " con gas»: prezzo della luce di «" + gas.name + "» se prendi anche il gas da " + label + " (sconti dual fuel), non usato nella classifica."
      : null,
    r.supplier_note ?? null,
  ].filter(Boolean).join(" ");
  return (
    <>
      {rows.length > 0 ? (
        <OfferTable caption={"Migliore offerta " + label + " e più conveniente del mercato"} firstColumn="" offers={rows} footnote={notes || null} kwh={kwh} />
      ) : r.supplier_note ? (
        <p className="mt-3 text-xs text-neutral-500">{r.supplier_note}</p>
      ) : null}
      {others.length > 0 ? (
        <>
          <h2 className="mt-10 text-xl font-semibold tracking-tight">Le altre offerte {label} più convenienti</h2>
          <OfferTable caption={"Altre offerte " + label} offers={others.map((offer) => ({ offer }))} kwh={kwh} />
        </>
      ) : null}
    </>
  );
}

export default async function AnswerPage({ params }: Props) {
  const { slug } = await params;
  if (!isAnswerSlug(slug)) notFound();
  const q = answerQuestion(slug)!;
  const data = await loadForPrerender("domande/" + slug, () => loadPage(q));
  const row = data?.row ?? null;
  const prev = data?.prev ?? null;
  const url = publicSiteUrl() + answerPath(q.slug);
  const faq = row ? answerFaq(row) : [];
  const delta = row ? weekDelta(row, prev) : null;
  const stale = row != null && row.answer_date !== romeToday();
  const compareUrl = "/offer-compare?cap=" + ANSWER_PROFILE.cap;

  const jsonLd = row
    ? {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebPage",
            "@id": url,
            url,
            name: q.question,
            description: q.description,
            inLanguage: "it-IT",
            dateModified: row.computed_at,
            isPartOf: { "@type": "WebSite", name: "kilowatt e banane", url: publicSiteUrl() },
            publisher: { "@type": "Organization", name: "kilowatt e banane", url: publicSiteUrl() },
          },
          {
            "@type": "FAQPage",
            "@id": url + "#faq",
            dateModified: row.computed_at,
            mainEntity: [{ q: q.question, a: answerTextWithKwh(row) }, ...faq].map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: { "@type": "Answer", text: item.a },
            })),
          },
        ],
      }
    : null;

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {jsonLd ? (
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
          ) : null}
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            <Link className="underline" href="/domande">
              Domande frequenti
            </Link>
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{q.question}</h1>
          {row ? (
            <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
              aggiornato al <time dateTime={row.computed_at}>{italianDate(row.answer_date)}</time>
              {stale ? " · il calcolo di oggi non è ancora disponibile, questo è l'ultimo" : ""}
            </p>
          ) : null}

          {row ? (
            <>
              <p className="mt-6 text-pretty text-lg leading-relaxed text-foreground sm:text-xl">{answerTextWithKwh(row)}</p>
              {delta ? <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{delta}</p> : null}
              <AnswerBody row={row} q={q} />
              {q.kind === "washer" ? (
                <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
                  Abiti in un&apos;altra zona?{" "}
                  <Link className="text-foreground underline" href="/">
                    Guarda i prezzi ora per ora della tua regione
                  </Link>
                  .
                </p>
              ) : (
                <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
                  I tuoi consumi sono diversi?{" "}
                  <Link className="text-foreground underline" href={compareUrl}>
                    Confronta le offerte con i tuoi kWh e il tuo CAP
                  </Link>
                  .
                </p>
              )}

              <h2 className="mt-10 text-xl font-semibold tracking-tight">Come calcoliamo</h2>
              <p className="mt-3 text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                {row.source_note}{" "}
                {q.kind === "washer"
                  ? "Stessi dati della home e del server MCP di kilowatt e banane."
                  : "Stesso calcolo del confronto offerte e del server MCP di kilowatt e banane. È una stima, non una consulenza."}
              </p>

              {faq.length > 0 ? (
                <section aria-labelledby="faq-heading" className="mt-10 border-t border-neutral-200 pt-8 dark:border-neutral-800">
                  <h2 id="faq-heading" className="text-xl font-semibold tracking-tight">
                    Domande
                  </h2>
                  <dl className="mt-6 space-y-6">
                    {faq.map((item) => (
                      <div key={item.q}>
                        <dt className="text-sm font-medium text-foreground">{item.q}</dt>
                        <dd className="mt-1.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{item.a}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
            </>
          ) : (
            <p className="mt-6 text-base text-neutral-600 dark:text-neutral-400">
              La risposta non è ancora disponibile. Intanto puoi{" "}
              <Link className="text-foreground underline" href={compareUrl}>
                confrontare le offerte
              </Link>
              .
            </p>
          )}

          <AnswersMcpBlock />

          <section className="mt-10 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
            <h2 className="text-lg font-semibold tracking-tight">Ricevi i prezzi della luce ogni giorno</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Una mail al giorno con i prezzi all&apos;ingrosso di domani per la tua zona e le ore in cui conviene consumare.
              Oppure attiva un avviso quando esce un&apos;offerta migliore della tua.
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link className="rounded-full bg-foreground px-4 py-2 font-medium text-background" href="/#iscriviti">
                Iscriviti alla mail quotidiana
              </Link>
              <Link className="rounded-full border border-neutral-300 px-4 py-2 font-medium dark:border-neutral-700" href={compareUrl}>
                Avvisami per un&apos;offerta migliore
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
