import type { PlatformDaily } from "@/lib/stats/platform";

const nf = new Intl.NumberFormat("it-IT");
const shortDate = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);

/** Round a max value up to a "nice" axis top (1, 2, 5 x 10^n). */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/**
 * Daily MCP usage, server-rendered inline SVG (no chart library), terminal style. Two panels sharing the day axis:
 * requests per day (faint bars) on top, tool calls per day (yellow) below, each with its own scale,
 * because requests are mostly handshakes and probes and dwarf the tool calls.
 * Labels are HTML, not SVG text, so they keep their size on mobile.
 */
export function McpDailyChart({ daily }: { daily: PlatformDaily[] }) {
  if (daily.length === 0) return null;
  const n = daily.length;
  const W = 1000;
  const maxReq = niceMax(Math.max(...daily.map((d) => d.requests)));
  const maxTc = niceMax(Math.max(...daily.map((d) => d.tool_calls)));
  const step = Math.max(1, Math.ceil(n / 6));
  const cols = { gridTemplateColumns: "repeat(" + n + ", minmax(0, 1fr))" };

  const panel = (pick: (d: PlatformDaily) => number, max: number, h: number, fill: string) => {
    const slot = W / n;
    const bw = Math.max(2, Math.min(slot * 0.62, 46));
    return (
      <svg viewBox={"0 0 " + W + " " + h} preserveAspectRatio="none" className="block w-full" style={{ height: h }} aria-hidden="true">
        {[0, 0.5].map((f) => (
          <line key={f} x1={0} x2={W} y1={h * f + 0.5} y2={h * f + 0.5} stroke="rgb(255 255 255/.12)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {daily.map((d, i) => {
          const bh = (pick(d) / max) * h;
          return bh > 0 ? <rect key={d.d} x={slot * i + (slot - bw) / 2} y={h - bh} width={bw} height={bh} fill={fill} /> : null;
        })}
        <line x1={0} x2={W} y1={h - 0.5} y2={h - 0.5} stroke="rgb(255 255 255/.3)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  };

  return (
    <figure className="flex flex-col gap-3 text-xs sm:text-sm">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-white/50">
        <span>Richieste MCP al giorno, dal {shortDate(daily[0].d)}</span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-3 bg-white/25" />
          richieste
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-3 bg-[#f5d547]" />
          chiamate agli strumenti
        </span>
      </figcaption>

      <div className="text-white/50">richieste · max {nf.format(maxReq)}</div>
      <div className="-mt-1">{panel((d) => d.requests, maxReq, 140, "rgb(255 255 255/.22)")}</div>

      <div className="mt-2 text-[#f5d547]">chiamate agli strumenti · max {nf.format(maxTc)}</div>
      <div className="-mt-1">{panel((d) => d.tool_calls, maxTc, 76, "#f5d547")}</div>

      <div aria-hidden="true" className="-mt-3 grid" style={cols}>
        {daily.map((d, i) => (
          <div key={d.d} className="flex flex-col items-center">
            <span className="h-1.5 border-l border-white/35" />
            <span className={"mt-1 whitespace-nowrap tabular-nums text-white/50 " + ((n - 1 - i) % step === 0 || n <= 8 ? "" : "hidden")}>
              {shortDate(d.d)}
            </span>
          </div>
        ))}
      </div>

      <table className="sr-only">
        <caption>Richieste MCP e chiamate agli strumenti per giorno</caption>
        <thead>
          <tr>
            <th>Giorno</th>
            <th>Richieste</th>
            <th>Chiamate agli strumenti</th>
          </tr>
        </thead>
        <tbody>
          {daily.map((d) => (
            <tr key={d.d}>
              <td>{shortDate(d.d)}</td>
              <td>{d.requests}</td>
              <td>{d.tool_calls}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
