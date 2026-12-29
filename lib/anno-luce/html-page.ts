const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function annoLuceHtmlPage(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · kilowatt e banane</title><style>body{font-family:system-ui,sans-serif;margin:0;background:#fafafa;color:#171717}main{max-width:30rem;margin:12vh auto;padding:1.5rem;background:#fff;border:1px solid #e5e5e5;border-radius:12px}h1{font-size:1.25rem;margin:0 0 .75rem}p{line-height:1.5}button{font:inherit;padding:.6rem 1rem;border-radius:8px;border:0;background:#171717;color:#fff;cursor:pointer}a{color:inherit}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: PAGE_HEADERS },
  );
}
