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

const REQ = "rgb(255 255 255/.45)";
const TC = "#f5d547";

/**
 * Daily MCP usage as ONE line chart, server-rendered inline SVG (no chart library), terminal style.
 * Two lines on two scales: requests per day (faint, left axis) and tool calls per day (yellow, right axis).
 * Axis labels, legend and day labels are HTML so they keep their size on mobile.
 */
export function McpDailyChart({ daily }: { daily: PlatformDaily[] }) {
  if (daily.length === 0) return null;
  const n = daily.length;
  const W = 1000;
  const H = 260;
  const pad = 14;
  const maxReq = niceMax(Math.max(...daily.map((d) => d.requests)));
  const maxTc = niceMax(Math.max(...daily.map((d) => d.tool_calls)));
  const x = (i: number) => (n === 1 ? W / 2 : (i + 0.5) * (W / n));
  const y = (v: number, max: number) => H - pad - (v / max) * (H - 2 * pad);
  const pts = (pick: (d: PlatformDaily) => number, max: number) => daily.map((d, i) => x(i) + "," + y(pick(d), max)).join(" ");
  const step = Math.max(1, Math.ceil(n / 6));
  const cols = { gridTemplateColumns: "repeat(" + n + ", minmax(0, 1fr))" };
  const ticks = [1, 0.5, 0];

  const axis = (max: number, color: string, side: "left" | "right") => (
    <div aria-hidden="true" className={"relative w-9 shrink-0 text-[11px] tabular-nums sm:w-11 sm:text-xs " + (side === "left" ? "text-right" : "text-left")} style={{ color }}>
      {ticks.map((f) => (
        <span
          key={f}
          className={"absolute -translate-y-1/2 " + (side === "left" ? "right-1.5" : "left-1.5")}
          style={{ top: (y(max * f, max) / H) * 100 + "%" }}
        >
          {nf.format(max * f)}
        </span>
      ))}
    </div>
  );

  return (
    <figure className="flex flex-col gap-3 text-xs sm:text-sm">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-white/50">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-4" style={{ background: REQ }} />
          richieste
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-4" style={{ background: TC }} />
          chiamate ai tool
        </span>
      </figcaption>

      <div className="flex">
        {axis(maxReq, "rgb(255 255 255/.45)", "left")}
        <div className="relative min-w-0 flex-1">
          <svg viewBox={"0 0 " + W + " " + H} preserveAspectRatio="none" className="block h-[200px] w-full sm:h-[260px]" aria-hidden="true">
            {ticks.map((f) => (
              <line key={f} x1={0} x2={W} y1={y(maxReq * f, maxReq)} y2={y(maxReq * f, maxReq)} stroke="rgb(255 255 255/.1)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {daily.map((d, i) => (
              <line key={d.d} x1={x(i)} x2={x(i)} y1={H - 6} y2={H} stroke="rgb(255 255 255/.3)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            <polyline points={pts((d) => d.requests, maxReq)} fill="none" stroke={REQ} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <polyline points={pts((d) => d.tool_calls, maxTc)} fill="none" stroke={TC} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {/* dots as HTML so the stretched SVG does not turn them into ellipses */}
          {daily.map((d, i) => (
            <span key={"r" + d.d} aria-hidden="true" className="absolute h-[5px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: (x(i) / W) * 100 + "%", top: (y(d.requests, maxReq) / H) * 100 + "%", background: "rgb(255 255 255/.7)" }} />
          ))}
          {daily.map((d, i) => (
            <span key={"t" + d.d} aria-hidden="true" className="absolute h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: (x(i) / W) * 100 + "%", top: (y(d.tool_calls, maxTc) / H) * 100 + "%", background: TC }} />
          ))}
        </div>
        {axis(maxTc, TC, "right")}
      </div>

      <div aria-hidden="true" className="-mt-3 flex">
        <div className="w-9 shrink-0 sm:w-11" />
        <div className="grid min-w-0 flex-1" style={cols}>
          {daily.map((d, i) => (
            <div key={d.d} className="flex justify-center">
              <span className={"whitespace-nowrap tabular-nums text-[11px] text-white/50 sm:text-xs " + ((n - 1 - i) % step === 0 || n <= 8 ? "" : "hidden")}>{shortDate(d.d)}</span>
            </div>
          ))}
        </div>
        <div className="w-9 shrink-0 sm:w-11" />
      </div>

      <table className="sr-only">
        <caption>Richieste MCP e chiamate ai tool per giorno</caption>
        <thead>
          <tr>
            <th>Giorno</th>
            <th>Richieste</th>
            <th>Chiamate ai tool</th>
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
