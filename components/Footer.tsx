"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { NeonBanana } from "@/components/anno-luce/NeonBanana";
import { ShareButton } from "@/components/ShareButton";
import { useSignup } from "@/components/SignupForm";
import { PRICES_SECTION_ID, SHOW_TODAY_PRICES_EVENT } from "@/lib/market-zones";

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function reducedMotionSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function serverFalse() {
  return false;
}

const SHARE_TITLE = "kilowatt e banane🍌🍌🍌";
const SHARE_TEXT =
  "Ricevi ogni giorno i prezzi dell'energia nella tua zona. Sai già al mattino quando conviene consumare. Gratis.";

const itemClass =
  "text-left text-sm text-neutral-500 transition-colors hover:text-foreground dark:text-neutral-400 dark:hover:text-neutral-200";

export function Footer() {
  const { openSignup } = useSignup();
  const [risorseOpen, setRisorseOpen] = useState(false);
  const reduceMotion = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    serverFalse,
  );

  function showTodayPrices() {
    const el = document.getElementById(PRICES_SECTION_ID);
    if (el) {
      window.dispatchEvent(new Event(SHOW_TODAY_PRICES_EVENT));
      el.scrollIntoView({ behavior: "smooth" });
      return;
    }
    window.location.href = `/#${PRICES_SECTION_ID}`;
  }

  return (
    <footer className="mt-auto border-t border-neutral-200 dark:border-neutral-800">
      <div className="mx-auto grid w-full max-w-3xl gap-8 px-1 py-8 sm:px-6 md:grid-cols-3 md:items-start md:gap-6 md:py-10">
        <div>
          <div className="flex items-center gap-2.5">
            <NeonBanana animate={!reduceMotion} timing="footer" size="footer" />
            <div>
              <Link
                href="/"
                className="inline-block font-medium tracking-tight text-foreground text-sm sm:text-base"
              >
                kilowatt e banane
              </Link>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                consuma meglio l&apos;energia
              </p>
            </div>
          </div>
        </div>

        <nav aria-labelledby="footer-risorse">
          <h2
            id="footer-risorse"
            className="text-sm font-medium text-foreground"
          >
            <button
              type="button"
              id="footer-risorse-toggle"
              className="inline-flex items-center gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 md:hidden dark:focus-visible:ring-neutral-500"
              aria-expanded={risorseOpen}
              aria-controls="footer-risorse-items"
              onClick={() => setRisorseOpen((open) => !open)}
            >
              Risorse
              <ChevronDown
                aria-hidden
                className={`h-4 w-4 shrink-0 text-neutral-400 transition-transform dark:text-neutral-500 ${
                  risorseOpen ? "rotate-180" : ""
                } ${reduceMotion ? "transition-none" : "duration-200"}`}
                strokeWidth={1.75}
              />
            </button>
            <span className="hidden md:inline">Risorse</span>
          </h2>
          <ul
            id="footer-risorse-items"
            className={`mt-3 flex-col items-start gap-2 ${
              risorseOpen ? "flex" : "hidden md:flex"
            }`}
          >
            <li>
              <button type="button" onClick={openSignup} className={itemClass}>
                Iscriviti gratis
              </button>
            </li>
            <li className="hidden">
              <Link href="/offer-compare" className={itemClass}>
                offerte
              </Link>
            </li>
            <li>
              <Link href="/offer-stats" className={itemClass}>
                statistiche offerte
              </Link>
            </li>
            <li>
              <Link href="/comunita-energetiche" className={itemClass}>
                comunità energetiche
              </Link>
            </li>
            <li>
              <Link href="/campagne" className={itemClass}>
                campagne in corso
              </Link>
            </li>
            <li>
              <Link href="/cer-stats" className={itemClass}>
                statistiche CER
              </Link>
            </li>
            <li>
              <button
                type="button"
                onClick={showTodayPrices}
                className={itemClass}
              >
                Vedi prezzi di oggi
              </button>
            </li>
            <li>
              <Link href="/learn" className={itemClass}>
                Studia il mercato elettrico
              </Link>
            </li>
            <li>
              <Link href="/mcp" className={itemClass}>
                Assistenti AI
              </Link>
            </li>
            <li>
              <Link href="/home-assistant" className={itemClass}>
                Home Assistant
              </Link>
            </li>
            <li>
              <Link href="/numeri" className={itemClass}>
                Numeri
              </Link>
            </li>
          </ul>
          <ul
            className={`flex flex-col items-start gap-2 ${
              risorseOpen ? "mt-2" : "mt-3 md:mt-2"
            }`}
          >
            <li>
              <span className="text-sm text-neutral-500 dark:text-neutral-400">
                Privacy
              </span>
            </li>
            <li>
              <span className="text-sm text-neutral-500 dark:text-neutral-400">
                Termini e condizioni
              </span>
            </li>
          </ul>
        </nav>

        <section aria-labelledby="footer-aiutaci">
          <h2
            id="footer-aiutaci"
            className="text-sm font-medium text-foreground"
          >
            Aiutaci
          </h2>
          <ul className="mt-3 flex flex-col gap-3">
            <li className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-neutral-500 dark:text-neutral-400">
                Condividi a chi è utile
              </span>
              <ShareButton
                getUrl={() => new URL("/", window.location.origin).toString()}
                title={SHARE_TITLE}
                text={SHARE_TEXT}
                ariaLabel="Condividi kilowatt e banane"
              />
            </li>
            <li className="text-sm text-neutral-500 dark:text-neutral-400">
              Come miglioriamo? Scrivici a{" "}
              <a
                href="mailto:oloapiccoli@gmail.com"
                className="break-all text-foreground underline decoration-neutral-300 underline-offset-2 transition-colors hover:decoration-neutral-500 dark:decoration-neutral-700 dark:hover:decoration-neutral-500"
              >
                oloapiccoli@gmail.com
              </a>
            </li>
          </ul>
        </section>
      </div>
      <p className="mx-auto w-full max-w-3xl px-1 pb-8 text-xs leading-relaxed text-neutral-500 sm:px-6 dark:text-neutral-400">
        Le informazioni su questo sito hanno scopo puramente informativo e non costituiscono consulenza né raccomandazione di acquisto o di investimento. Prezzi, offerte e stime provengono da fonti pubbliche e calcoli automatici e possono contenere errori o essere temporaneamente non aggiornati: verifica sempre le condizioni direttamente con il venditore.
      </p>
    </footer>
  );
}
