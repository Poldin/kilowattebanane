import type { Metadata } from "next";
import Link from "next/link";
import { NumeriHero } from "@/components/numeri/NumeriHero";
import { AiConnectBanner } from "@/components/AiConnectBanner";
import { Footer } from "@/components/Footer";
import { SignupProvider } from "@/components/SignupForm";
import { loadForPrerender } from "@/lib/build-fallback";
import { publicSiteUrl } from "@/lib/app-url";
import { getPlatformStats, italianLongDate, type PlatformStats } from "@/lib/stats/platform";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "Numeri della piattaforma",
  description: "I numeri di kilowatt e banane, pubblici e aggiornati ogni giorno: offerte monitorate, risposte calcolate, uso dell'MCP.",
  alternates: { canonical: publicSiteUrl() + "/numeri" },
};


const nf = new Intl.NumberFormat("it-IT");

type Row = { label: string; value: string };

function sections(s: PlatformStats): { title: string; rows: Row[] }[] {
  return [
    {
      title: "Copertura",
      rows: [
        { label: "Offerte luce monitorate oggi", value: nf.format(s.offers_live) },
        { label: "Fornitori", value: nf.format(s.suppliers) },
        { label: "Ultimo import ARERA", value: s.last_import_date ? italianLongDate(s.last_import_date + "T12:00:00Z") : "—" },
      ],
    },
    {
      title: "Lavoro fatto",
      rows: [
        { label: "Risposte calcolate", value: nf.format(s.answers_total) },
        { label: "Giorni coperti", value: nf.format(s.answers_days) },
        { label: "Sconti analizzati", value: nf.format(s.discounts_analyzed) },
        { label: "Giorni di aggiornamento consecutivi", value: nf.format(s.update_streak_days) },
      ],
    },
    {
      title: "Uso MCP · 30 giorni",
      rows: [
        { label: "Richieste (test nostri esclusi)", value: nf.format(s.mcp_requests_30d) },
        { label: "Chiamate agli strumenti", value: nf.format(s.mcp_tool_calls_30d) },
        { label: "Client AI che li usano", value: nf.format(s.mcp_clients_30d) },
        { label: "Avvisi attivi", value: nf.format(s.active_alerts) },
      ],
    },
  ];
}

/** Terminal look: pure black, monospace, 14px, white at 30/50% for lines and secondary text, 8px grid. CSS-only motion, off with prefers-reduced-motion. */
const CSS = `
.nm-off{fill:rgb(255 255 255/.14)}
.nm-dot{fill:#f5d547;animation-fill-mode:both}
.nm-bolt{animation:nm-bolt-in .25s ease-out both,nm-bolt-flash 5s ease-in-out 2.8s infinite;animation-delay:var(--d),2.8s;filter:drop-shadow(0 0 1.2px rgb(245 213 71/.55))}
.nm-banana{animation:nm-on .5s ease-out both;animation-delay:var(--d)}
@keyframes nm-on{from{opacity:0}to{opacity:1}}
@keyframes nm-bolt-in{from{opacity:0}to{opacity:1}}
@keyframes nm-bolt-flash{0%,86%,100%{opacity:1}89%{opacity:.15}92%{opacity:1}94%{opacity:.35}96%{opacity:1}}
.nm-sweep{animation:nm-sweep 2200ms linear infinite alternate}
.nm-cursor{animation:nm-blink 1.1s steps(1) infinite}
@keyframes nm-sweep{from{width:0}to{width:100%}}
@keyframes nm-blink{50%{opacity:0}}
@media (prefers-reduced-motion:reduce){.nm-sweep{animation:none;width:100%}.nm-cursor{animation:none}.nm-dot{animation:none;opacity:1}}
`;

export default async function NumeriPage() {
  const stats = await loadForPrerender("numeri", getPlatformStats);

  return (
    <SignupProvider>
    <div className="flex min-h-dvh flex-1 flex-col bg-background">
    <div className="-mx-1 flex flex-1 flex-col bg-black font-mono text-sm leading-4 text-white selection:bg-white/30 selection:text-black sm:mx-0">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <header className="flex flex-row justify-between bg-white/30 pl-2 text-black">
        <div className="py-1.5">kilowatt e banane · numeri</div>
        <Link href="/" className="flex items-center whitespace-nowrap bg-white px-2 text-black hover:bg-black hover:text-white focus-visible:bg-black focus-visible:text-white focus-visible:outline-none">
          Vai al sito
        </Link>
      </header>

      <main className="mt-4 flex flex-1 flex-col gap-8 px-2 pb-4">
        <AiConnectBanner variant="terminal" />
        {stats ? (
          <>
            <div className="grid grid-cols-2 gap-x-2 gap-y-8 md:grid-cols-8 md:gap-y-2">
              <div className="relative col-span-2 overflow-hidden before:block before:pt-[75%] md:col-span-2">
                <NumeriHero className="absolute inset-0 h-full w-full" />
              </div>
              {sections(stats).map((section, i) => (
                <section key={section.title} aria-label={section.title} className={"col-span-2 grid content-start gap-y-4 " + (i === 0 ? "md:col-start-3" : "")}>
                  <h2 className="flex flex-row items-center gap-1 font-normal text-white/50">
                    <span aria-hidden="true" className="size-2 translate-y-px bg-current" />
                    {section.title}
                  </h2>
                  <dl className="grid grid-cols-2 gap-x-2 gap-y-2">
                    {section.rows.map((row) => (
                      <div key={row.label} className="col-span-2 grid grid-cols-subgrid">
                        <dt>{row.label}</dt>
                        <dd className="tabular-nums">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>

            <div aria-hidden="true" className="flex flex-col gap-3">
              <div className="relative h-2 text-white">
                <div className="nm-sweep absolute inset-y-0 left-0">
                  <div className="absolute inset-x-0 top-1/2 right-1 h-px -translate-y-1/2 bg-current" />
                  <div className="absolute right-0 top-0 size-2 translate-x-1/2 bg-current" />
                </div>
              </div>
              <div className="relative h-2.5 border-b border-white/50">
                {[0, 25, 50, 75].map((p) => (
                  <div key={p} className="absolute bottom-0 h-full border-l border-white/50" style={{ left: p + "%" }} />
                ))}
                <div className="absolute bottom-0 h-full border-l border-white/50" style={{ left: "calc(100% - 1px)" }} />
              </div>
            </div>

            <p className="text-white/50 tabular-nums">
              aggiornato al {italianLongDate(stats.generated_at)}
              <span aria-hidden="true" className="nm-cursor"> _</span>
            </p>
          </>
        ) : (
          <p className="text-white/50">Numeri non disponibili al momento.</p>
        )}
      </main>
    </div>
    <Footer />
    </div>
    </SignupProvider>
  );
}
