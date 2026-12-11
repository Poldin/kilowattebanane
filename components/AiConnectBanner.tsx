"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight, Check, ChevronDown, Copy } from "lucide-react";
import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";
import { MCP_CONNECT_PROMPT, MCP_ENDPOINT_URL } from "@/lib/mcp/connect-prompt";

const STACK = 3;

const CLAUDE_CODE_COMMAND = `claude mcp add --transport http kilowattebanane ${MCP_ENDPOINT_URL}`;

type InstallLink = {
  label: string;
  /** Name of a mark in AI_MARKS; omitted when no logo is available (text only). */
  mark?: string;
  href: string;
};

const INSTALL_LINKS: InstallLink[] = [
  {
    label: "Aggiungi a Claude",
    mark: "Claude",
    href: "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kilowatt%20e%20Banane&connectorUrl=https%3A%2F%2Fwww.kilowattebanane.it%2Fapi%2Fmcp",
  },
  {
    label: "Aggiungi a Cursor",
    href: "cursor://anysphere.cursor-deeplink/mcp/install?name=kilowattebanane&config=eyJ1cmwiOiJodHRwczovL3d3dy5raWxvd2F0dGViYW5hbmUuaXQvYXBpL21jcCJ9",
  },
  {
    label: "Aggiungi a VS Code",
    href: "https://vscode.dev/redirect/mcp/install?name=kilowattebanane&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fwww.kilowattebanane.it%2Fapi%2Fmcp%22%7D",
  },
  {
    label: "Aggiungi a LM Studio",
    href: "lmstudio://add_mcp?name=kilowattebanane&config=eyJ1cmwiOiJodHRwczovL3d3dy5raWxvd2F0dGViYW5hbmUuaXQvYXBpL21jcCJ9",
  },
  {
    label: "Aggiungi a Goose",
    href: "goose://extension?url=https%3A%2F%2Fwww.kilowattebanane.it%2Fapi%2Fmcp&type=streamable_http&name=Kilowatt%20e%20Banane",
  },
];

const MANUAL_MARKS = ["ChatGPT", "Gemini", "Grok", "Perplexity", "Mistral"];
const MANUAL_NAMES = "ChatGPT, Gemini, Grok, Perplexity, Mistral e altri";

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

export function AiConnectBanner({
  className,
  linkToMcp = true,
}: {
  className?: string;
  /** Set false on /mcp itself: row 1 is then a plain, non-interactive heading row. */
  linkToMcp?: boolean;
}) {
  const picked = useSyncExternalStore(subscribe, pickOnClient, pickOnServer);
  const slots = picked ?? Array.from({ length: STACK }, () => null);
  const [copied, setCopied] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"command" | "url" | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (keyTimer.current) clearTimeout(keyTimer.current);
    };
  }, []);

  const onCopyKey = useCallback(async (key: "command" | "url") => {
    const ok = await copyText(
      key === "command" ? CLAUDE_CODE_COMMAND : MCP_ENDPOINT_URL,
    );
    if (!ok) return;
    navigator.vibrate?.(30);
    setCopiedKey(key);
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => setCopiedKey(null), 2000);
  }, []);

  const onCopy = useCallback(async () => {
    const ok = await copyText(MCP_CONNECT_PROMPT);
    if (!ok) return;
    navigator.vibrate?.(30);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  const row1 = (
    <>
      <span className="flex items-center">
        {slots.map((mark, index) => (
          <span
            key={mark?.name ?? `slot-${index}`}
            className="-ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-[#165B44] first:ml-0 dark:ring-[#1F7A58]"
            style={{ zIndex: STACK - index }}
          >
            {mark ? <Mark mark={mark} /> : null}
          </span>
        ))}
      </span>
      Collega la tua AI
    </>
  );

  return (
    <div
      className={`flex w-full flex-col gap-2 rounded-2xl bg-[#165B44] p-2 text-white sm:w-fit sm:min-w-[22rem] sm:max-w-md dark:bg-[#1F7A58]${className ? ` ${className}` : ""}`}
    >
      {linkToMcp ? (
        <Link
          href="/mcp"
          className="flex items-center gap-2.5 rounded-xl py-0.5 pl-0.5 pr-2 text-sm font-semibold transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-base"
        >
          {row1}
          <ArrowRight
            aria-hidden
            className="cer-arrow-nudge ml-auto h-4 w-4 shrink-0"
            strokeWidth={2}
          />
        </Link>
      ) : (
        <div className="flex items-center gap-2.5 py-0.5 pl-0.5 pr-2 text-sm font-semibold sm:text-base">
          {row1}
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-[#165B44] transition-colors duration-200 hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.98] motion-reduce:transition-none"
      >
        <span className="text-left">Collega KWB al tuo assistente AI</span>
        <ChevronDown
          aria-hidden
          className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          strokeWidth={2.5}
        />
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="flex flex-col gap-3 rounded-xl bg-white/10 p-3 text-sm"
      >
        <div>
          <p className="mb-2 font-semibold">Installa con un clic</p>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {INSTALL_LINKS.map((item) => {
              const mark = item.mark
                ? AI_MARKS.find((m) => m.name === item.mark)
                : undefined;
              return (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-2 font-medium text-[#165B44] transition-colors hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    {mark ? (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <Mark mark={mark} decorative />
                      </span>
                    ) : null}
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-white/80">
            I link di installazione funzionano da computer, non da telefono.
          </p>
        </div>

        <div>
          <p className="mb-2 font-semibold">Claude Code</p>
          <button
            type="button"
            onClick={() => onCopyKey("command")}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-2.5 py-2 font-medium text-[#165B44] transition-colors hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {copiedKey === "command" ? (
              <Check aria-hidden className="h-4 w-4" strokeWidth={2.5} />
            ) : (
              <Copy aria-hidden className="h-4 w-4" strokeWidth={2} />
            )}
            <span aria-live="polite">
              {copiedKey === "command" ? "Copiato!" : "Copia comando"}
            </span>
          </button>
        </div>

        <div>
          <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            <span className="flex items-center">
              {MANUAL_MARKS.map((name) => AI_MARKS.find((m) => m.name === name))
                .filter((m): m is AiMark => !!m && !m.monogram)
                .map((mark, index) => (
                  <span
                    key={mark.name}
                    className="-ml-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-[#165B44] first:ml-0 dark:ring-[#1F7A58]"
                    style={{ zIndex: MANUAL_MARKS.length - index }}
                  >
                    <span className="flex h-4 w-4 items-center justify-center">
                      <Mark mark={mark} decorative />
                    </span>
                  </span>
                ))}
            </span>
            {MANUAL_NAMES}
          </p>
          <ol className="list-decimal space-y-0.5 pl-5 text-white/90">
            <li>Apri le impostazioni e cerca Connettori, App o MCP.</li>
            <li>Aggiungi un connettore personalizzato e incolla l&apos;URL.</li>
            <li>Non serve nessuna chiave: salva e inizia a chiedere.</li>
          </ol>
          <button
            type="button"
            onClick={() => onCopyKey("url")}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-white px-2.5 py-2 font-medium text-[#165B44] transition-colors hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {copiedKey === "url" ? (
              <Check aria-hidden className="h-4 w-4" strokeWidth={2.5} />
            ) : (
              <Copy aria-hidden className="h-4 w-4" strokeWidth={2} />
            )}
            <span aria-live="polite">
              {copiedKey === "url" ? "Copiato!" : "Copia URL"}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCopy}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border border-white/40 px-2.5 py-2 font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none ${
            copied ? "bg-[#D6F3E4] text-[#0E3D2D]" : "text-white hover:bg-white/10"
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
          <span aria-live="polite" className="text-left">
            {copied
              ? "Copiato!"
              : "Copia le istruzioni e incollale al tuo agente AI"}
          </span>
        </button>
      </div>

      <p className="sr-only">{MCP_CONNECT_PROMPT}</p>
    </div>
  );
}
