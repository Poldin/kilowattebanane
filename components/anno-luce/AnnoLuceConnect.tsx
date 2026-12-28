import { AI_MARKS, type AiMark } from "@/components/ai-assistant-marks";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { MCP_INSTALL_LINKS, MCP_MANUAL_MARKS } from "@/lib/mcp/connect-install";
import { MCP_ENDPOINT_URL } from "@/lib/mcp/connect-prompt";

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

export function AnnoLuceConnect() {
  const stack = AI_MARKS.slice(0, 5);

  return (
    <section className="mt-6" aria-labelledby="anno-luce-connect">
      <h2 id="anno-luce-connect" className="text-base font-semibold tracking-tight">
        Collega il tuo assistente
      </h2>
      <p className="mt-2 text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        Aggiungi il server MCP di Kilowatt e Banane, poi incolla il prompt. Non serve una chiave.
      </p>

      <div className="mt-3 flex items-center">
        {stack.map((mark, index) => (
          <span
            key={mark.name}
            className="-ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-neutral-200 first:ml-0 dark:bg-neutral-900 dark:ring-neutral-700"
            style={{ zIndex: stack.length - index }}
          >
            <Mark mark={mark} />
          </span>
        ))}
      </div>

      <p className="mt-4 text-sm font-medium">Installazione con un clic</p>
      <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {MCP_INSTALL_LINKS.map((item) => {
          const mark = item.mark ? AI_MARKS.find((entry) => entry.name === item.mark) : undefined;
          return (
            <li key={item.label}>
              <a
                href={item.href}
                className="flex items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900"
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
      <p className="mt-2 text-xs text-neutral-500">
        I link di installazione funzionano da computer, non da telefono.
      </p>

      <div className="mt-4">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          <span className="flex items-center">
            {MCP_MANUAL_MARKS.map((name) => AI_MARKS.find((mark) => mark.name === name))
              .filter((mark): mark is AiMark => !!mark)
              .map((mark, index) => (
                <span
                  key={mark.name}
                  className="-ml-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white ring-2 ring-neutral-200 first:ml-0 dark:bg-neutral-900 dark:ring-neutral-700"
                  style={{ zIndex: MCP_MANUAL_MARKS.length - index }}
                >
                  <Mark mark={mark} decorative />
                </span>
              ))}
          </span>
          ChatGPT, Gemini, Grok, Perplexity, Mistral e altri
        </p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          <li>Apri le impostazioni e cerca Connettori, App o MCP.</li>
          <li>
            Aggiungi un connettore personalizzato con{" "}
            <a className="break-all text-foreground underline" href={MCP_ENDPOINT_URL}>
              {MCP_ENDPOINT_URL}
            </a>
            .
          </li>
          <li>Lascia l&apos;autenticazione vuota, salva e incolla il prompt Anno Luce.</li>
        </ol>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          In Claude, da computer, puoi anche usare il link qui sopra. In ChatGPT, da Plugins aggiungi un
          server MCP personalizzato e lascia l&apos;autenticazione vuota.
        </p>
      </div>

      <div className="mt-4">
        <AnnoLuceCopyPrompt idleLabel="Copia il prompt Anno Luce" />
      </div>
    </section>
  );
}
