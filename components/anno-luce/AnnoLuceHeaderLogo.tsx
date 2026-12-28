"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NeonBanana } from "@/components/anno-luce/NeonBanana";
import { useSyncedTick } from "@/lib/use-synced-tick";
import "./anno-luce-header-logo.css";

const LOGO_TEXT = "kilowatt e banane";
const MS_PER_CHAR = 55;

function subscribeNoop() {
  return () => {};
}

function clientTrue() {
  return true;
}

function serverFalse() {
  return false;
}

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function reducedMotionSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function AnnoLuceHeaderLogo() {
  const logoReady = useSyncExternalStore(subscribeNoop, clientTrue, serverFalse);
  const reduceMotion = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    serverFalse,
  );
  const tick = useSyncedTick(10_000);
  const bananaPhase = logoReady && !reduceMotion && tick % 2 === 1;
  const [charCount, setCharCount] = useState(LOGO_TEXT.length);
  const charCountRef = useRef(LOGO_TEXT.length);

  useEffect(() => {
    charCountRef.current = charCount;
  }, [charCount]);

  useEffect(() => {
    if (!logoReady || reduceMotion) return;

    let intervalId: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      if (bananaPhase) {
        if (charCountRef.current === 0) return;
        intervalId = window.setInterval(() => {
          const next = Math.max(0, charCountRef.current - 1);
          charCountRef.current = next;
          setCharCount(next);
          if (next === 0 && intervalId != null) window.clearInterval(intervalId);
        }, MS_PER_CHAR);
        return;
      }

      if (charCountRef.current >= LOGO_TEXT.length) return;
      intervalId = window.setInterval(() => {
        const next = Math.min(LOGO_TEXT.length, charCountRef.current + 1);
        charCountRef.current = next;
        setCharCount(next);
        if (next >= LOGO_TEXT.length && intervalId != null) {
          window.clearInterval(intervalId);
        }
      }, MS_PER_CHAR);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (intervalId != null) window.clearInterval(intervalId);
    };
  }, [bananaPhase, logoReady, reduceMotion]);

  const visibleChars = reduceMotion || !logoReady ? LOGO_TEXT.length : charCount;
  const bananaVisible = bananaPhase && visibleChars === 0;
  const typed = LOGO_TEXT.slice(0, visibleChars);
  const isTyping =
    logoReady &&
    !reduceMotion &&
    ((bananaPhase && visibleChars > 0) || (!bananaPhase && visibleChars < LOGO_TEXT.length));

  return (
    <Link
      href="/"
      className="relative inline-grid h-10 min-w-0 shrink-0 items-center font-medium tracking-tight text-foreground sm:h-11"
      aria-label="kilowatt e banane🍌🍌🍌"
    >
      <span className="invisible col-start-1 row-start-1 whitespace-nowrap text-sm sm:text-base">
        {LOGO_TEXT}
      </span>
      {bananaVisible ? (
        <span className="anno-luce-banana-in col-start-1 row-start-1">
          <NeonBanana animate={!reduceMotion} />
        </span>
      ) : (
        <span
          className="col-start-1 row-start-1 truncate whitespace-nowrap text-sm sm:text-base"
          aria-live={logoReady ? "polite" : "off"}
          suppressHydrationWarning
        >
          {typed}
          {isTyping ? (
            <span
              className="ml-px inline-block h-[1em] w-px translate-y-[0.1em] bg-current align-baseline opacity-70"
              aria-hidden
            />
          ) : null}
        </span>
      )}
    </Link>
  );
}
