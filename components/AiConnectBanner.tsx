"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";
import type { HomeAnswerSlide } from "@/lib/answers/home-slides";
import { MCP_CONNECT_PROMPT } from "@/lib/mcp/connect-prompt";

const STACK = 3;
const CAROUSEL_INTERVAL_MS = 7000;
const CAROUSEL_SLIDE_HEIGHT_PX = 120;

/** Official Model Context Protocol mark (Simple Icons, from the MCP logo). */
const MCP_LOGO_PATH =
  "M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245";
const HOME_HEADING = "MCP di Kilowatt e Banane";

function shuffle<T>(items: readonly T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    copy[i] = copy[j];
    copy[j] = current;
  }
  return copy;
}

let clientPick: AiMark[] | null = null;

function subscribe() {
  return () => {};
}

function pickOnClient() {
  if (!clientPick) clientPick = shuffle(AI_MARKS).slice(0, STACK);
  return clientPick;
}

function pickOnServer() {
  return null;
}

function Mark({ mark, decorative = false }: { mark: AiMark; decorative?: boolean }) {
  if (mark.monogram) {
    return (
      <span
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : mark.name}
        aria-hidden={decorative || undefined}
        className="text-[13px] font-semibold leading-none text-[#111111]"
      >
        {mark.monogram}
      </span>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px]"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : mark.name}
      aria-hidden={decorative || undefined}
    >
      <path fill={mark.hex} d={mark.path} />
    </svg>
  );
}

function McpIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="currentColor" d={MCP_LOGO_PATH} />
    </svg>
  );
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function HomeQuestionCarousel({ slides }: { slides: readonly HomeAnswerSlide[] }) {
  const count = slides.length;
  const loop = count > 0 ? [...slides, slides[0]] : [];
  const [index, setIndex] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const visibleIndex = count === 0 ? 0 : index % count;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (paused || reduced || count < 2) return;
    const timer = window.setInterval(() => {
      setAnimate(true);
      setIndex((current) => current + 1);
    }, CAROUSEL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused, reduced, count]);

  useEffect(() => {
    if (index !== count) return;
    const jump = window.setTimeout(() => {
      setAnimate(false);
      setIndex(0);
    }, reduced ? 0 : 520);
    return () => window.clearTimeout(jump);
  }, [index, count, reduced]);

  useEffect(() => {
    if (animate || index !== 0) return;
    const frame = window.requestAnimationFrame(() => setAnimate(true));
    return () => window.cancelAnimationFrame(frame);
  }, [animate, index]);

  if (count === 0) return null;

  return (
    <div
      aria-roledescription="carosello"
      aria-label="Domande frequenti"
      className="flex w-full flex-col gap-1.5 text-left"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
    >
      <div
        data-home-carousel-track=""
        className="relative w-full overflow-hidden"
        style={{ height: CAROUSEL_SLIDE_HEIGHT_PX }}
      >
        <div
          className={`flex ${animate && !reduced ? "transition-transform duration-500 ease-in-out" : ""}`}
          style={{
            height: CAROUSEL_SLIDE_HEIGHT_PX,
            transform: `translateX(-${index * 100}%)`,
          }}
        >
          {loop.map((slide, slideIndex) => {
            const active = slideIndex === index || (index === count && slideIndex === 0);
            return (
              <Link
                key={`${slide.slug}-${slideIndex}`}
                href={`/domande/${slide.slug}`}
                data-home-slide={slide.slug}
                tabIndex={active ? undefined : -1}
                aria-hidden={!active}
                className="flex w-full shrink-0 flex-col justify-center gap-1 px-0.5 text-left text-white transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white"
                style={{ height: CAROUSEL_SLIDE_HEIGHT_PX }}
              >
                <span
                  data-home-slide-prompt=""
                  className="line-clamp-2 h-12 overflow-hidden text-sm font-medium leading-snug"
                >
                  Hey,{" "}
                  <span className="mx-0.5 inline-flex translate-y-px items-center gap-1 rounded-full bg-white/15 px-1.5 py-0.5 align-middle text-[11px] font-semibold leading-none text-white">
                    <McpIcon className="h-3 w-3 shrink-0" />
                    {slide.provider}
                  </span>
                  ! {slide.question}
                </span>
                <span
                  data-home-slide-headline-row=""
                  className="flex h-9 min-w-0 items-baseline gap-1.5 overflow-hidden whitespace-nowrap"
                >
                  <span
                    data-home-slide-headline=""
                    className="shrink-0 text-[1.55rem] font-extrabold leading-none tracking-tight"
                  >
                    {slide.headline ?? "\u00a0"}
                  </span>
                  <span
                    data-home-slide-metric=""
                    className="min-w-0 text-[11px] font-medium leading-none text-white/80"
                  >
                    {slide.metric ?? "\u00a0"}
                  </span>
                </span>
                <span
                  data-home-slide-detail=""
                  className="block h-4 truncate text-xs font-medium leading-none text-white/85"
                >
                  {slide.detail ?? "\u00a0"}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
      <span
        aria-hidden
        className="block h-0.5 overflow-hidden rounded-full bg-white/20"
      >
        <span
          className="block h-full rounded-full bg-white/70 transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${((visibleIndex + 1) / count) * 100}%` }}
        />
      </span>
    </div>
  );
}

export function AiConnectBanner({
  className,
  linkToMcp = true,
  variant = "default",
  homeCarousel = false,
  slides = [],
}: {
  className?: string;
  /** Set false on /mcp itself: row 1 is then a plain, non-interactive heading row. */
  linkToMcp?: boolean;
  /** "terminal": dark, thin borders, square corners, monospace (used on /numeri); same brand green and copy logic. */
  variant?: "default" | "terminal";
  /** Homepage: MCP heading, no /mcp link or arrow, question carousel. Other pages stay unchanged. */
  homeCarousel?: boolean;
  slides?: readonly HomeAnswerSlide[];
}) {
  const t = variant === "terminal";
  const picked = useSyncExternalStore(subscribe, pickOnClient, pickOnServer);
  const slots = picked ?? Array.from({ length: STACK }, () => null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onCopy = useCallback(async () => {
    const ok = await copyText(MCP_CONNECT_PROMPT);
    if (!ok) return;
    navigator.vibrate?.(30);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  const marks = (
    <span className="flex items-center">
      {slots.map((mark, index) => (
        <span
          key={mark?.name ?? `slot-${index}`}
          className={`-ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white ring-2 first:ml-0 ${t ? "ring-[#1F7A58]" : "ring-[#165B44] dark:ring-[#1F7A58]"}`}
          style={{ zIndex: STACK - index }}
        >
          {mark ? <Mark mark={mark} /> : null}
        </span>
      ))}
    </span>
  );

  const row1 = (
    <>
      {marks}
      Collega KWB al tuo agente
    </>
  );

  return (
    <div
      data-ai-connect-banner=""
      className={`flex w-full flex-col gap-2 p-2 text-white sm:w-fit sm:min-w-[22rem] ${
        homeCarousel ? "sm:max-w-lg text-left" : "sm:max-w-md"
      } ${
        t ? "border border-white/30 bg-black font-mono" : "rounded-2xl bg-[#165B44] dark:bg-[#1F7A58]"
      }${className ? ` ${className}` : ""}`}
    >
      {homeCarousel ? (
        <>
          <div className="flex items-center gap-2.5 px-0.5 py-1 text-left text-sm font-semibold leading-snug sm:text-base">
            {marks}
            <p className="flex min-w-0 items-center gap-1.5 text-pretty">
              {HOME_HEADING}
              <McpIcon className="h-4 w-4 shrink-0" />
            </p>
          </div>
          <HomeQuestionCarousel slides={slides} />
        </>
      ) : linkToMcp ? (
        <Link
          href="/mcp"
          className={`flex items-center gap-2.5 py-0.5 pl-0.5 pr-2 transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${t ? "text-sm" : "rounded-xl text-sm font-semibold sm:text-base"}`}
        >
          {row1}
          <ArrowRight
            aria-hidden
            className="cer-arrow-nudge ml-auto h-4 w-4 shrink-0"
            strokeWidth={2}
          />
        </Link>
      ) : (
        <div className={`flex items-center gap-2.5 py-0.5 pl-0.5 pr-2 ${t ? "text-sm" : "text-sm font-semibold sm:text-base"}`}>
          {row1}
        </div>
      )}

      <button
        type="button"
        onClick={onCopy}
        className={`flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm transition-colors ${t ? "" : "rounded-xl font-semibold"} duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.98] motion-reduce:transition-none ${
          copied
            ? "bg-[#D6F3E4] text-[#0E3D2D]"
            : t
              ? "bg-[#1F7A58] text-white hover:bg-[#165B44]"
              : "bg-white text-[#165B44] hover:bg-neutral-100"
        }`}
      >
        <span
          key={copied ? "done" : "idle"}
          aria-hidden
          className={`flex shrink-0 ${copied ? "kwb-copy-pop" : ""}`}
        >
          {copied ? (
            <Check className="h-4 w-4" strokeWidth={2.5} />
          ) : (
            <Copy className="h-4 w-4" strokeWidth={2} />
          )}
        </span>
        <span aria-live="polite" className="text-center">
          {copied ? (
            "Copiato!"
          ) : (
            "Copia istruzioni per la tua\u00A0AI"
          )}
        </span>
      </button>

      <p className="sr-only">{MCP_CONNECT_PROMPT}</p>
    </div>
  );
}
