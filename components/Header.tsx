"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { NeonBanana } from "@/components/anno-luce/NeonBanana";
import { AnnoLuceAccountButton } from "@/components/anno-luce/AnnoLuceAccountButton";
import { CER_SIGNUP_BUTTON_CLASS } from "@/components/cer/CerPodCta";
import { useCerSignupOptional } from "@/components/cer/CerSignupProvider";
import { useSignup } from "@/components/SignupForm";

const LOGO_TEXT = "kilowatt e banane";
const CER_HEADER_PATHS = new Set(["/comunita-energetiche", "/cer-stats"]);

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

export type HeaderPartner = {
  name: string;
  logoSrc: string;
  href?: string;
};

export function Header({
  partner,
  logoHref,
  hideAccountButton = false,
  accountSignedIn,
}: {
  partner?: HeaderPartner;
  logoHref?: string;
  hideAccountButton?: boolean;
  accountSignedIn?: boolean;
} = {}) {
  const pathname = usePathname();
  const isCerPage = CER_HEADER_PATHS.has(pathname);
  const isAnnoLucePage = pathname.startsWith("/stima-luce") || pathname.startsWith("/anno-luce");
  const { openSignup } = useSignup();
  const cerSignup = useCerSignupOptional();
  const reduceMotion = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    serverFalse,
  );

  const wordmark = <KilowattWordmark animate={!reduceMotion} href={logoHref} />;

  return (
    <header className="sticky top-0 z-50 border-b border-neutral-200/80 bg-background/80 backdrop-blur-md dark:border-neutral-800/80">
      {partner ? (
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-center px-1 sm:h-16 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            {wordmark}
            <span
              aria-hidden
              className="shrink-0 select-none text-sm text-neutral-400 sm:text-base"
            >
              ×
            </span>
            {partner.href ? (
              <a
                href={partner.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={partner.name}
                className="min-w-0 shrink"
              >
                <PartnerMark name={partner.name} src={partner.logoSrc} />
              </a>
            ) : (
              <PartnerMark name={partner.name} src={partner.logoSrc} />
            )}
          </div>
        </div>
      ) : (
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-2 px-1 sm:h-16 sm:px-6">
          {wordmark}
          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
            <Link
              href="/offer-compare"
              className="hidden text-sm text-neutral-700 transition-colors hover:text-foreground dark:text-neutral-300 dark:hover:text-neutral-200"
            >
              offerte
            </Link>
            {isAnnoLucePage && !hideAccountButton ? (
              <AnnoLuceAccountButton initialSignedIn={accountSignedIn} />
            ) : null}
            {isAnnoLucePage ? null : (
              <button
                type="button"
                onClick={() => {
                  if (isCerPage && cerSignup) {
                    cerSignup.openSignup();
                    return;
                  }
                  openSignup();
                }}
                className={
                  isCerPage
                    ? `${CER_SIGNUP_BUTTON_CLASS} max-sm:px-2 max-sm:text-sm`
                    : "rounded-md border border-neutral-200 bg-transparent px-2.5 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 sm:px-3 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                }
              >
                {isCerPage ? "Iscriviti a una CER" : "Iscriviti gratis"}
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function KilowattWordmark({ animate, href = "/" }: { animate: boolean; href?: string }) {
  return (
    <Link
      href={href}
      className="flex shrink-0 items-center gap-1.5 font-medium tracking-tight text-foreground sm:gap-2"
      aria-label="kilowatt e banane🍌🍌🍌"
    >
      <NeonBanana animate={animate} timing="header" size="header" />
      <span className="whitespace-nowrap text-sm sm:text-base">{LOGO_TEXT}</span>
    </Link>
  );
}

function PartnerMark({ name, src }: { name: string; src: string }) {
  return (
    <span className="relative inline-block h-6 w-[6.4rem] shrink sm:h-8 sm:w-[12.45rem]">
      <img
        src={src}
        alt={name}
        width={1300}
        height={209}
        className="h-full w-full object-contain object-left dark:invert"
      />
    </span>
  );
}
