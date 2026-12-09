// Local-only: renders the ops KPI email to an HTML file. Does not send anything.
import { writeFileSync } from "node:fs";
import { render } from "react-email";
import { OpsKpiEmail } from "@/emails/ops-kpi";
import { formatOpsKpiText, loadOpsKpiReport } from "@/lib/mail/ops-kpis";

async function main() {
  const out = process.argv[2] ?? "/tmp/ops-kpi-preview.html";
  const report = await loadOpsKpiReport();
  const html = await render(OpsKpiEmail({ report }));
  writeFileSync(out, html);
  console.log(formatOpsKpiText(report));
  console.log(`\nhtml: ${out}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
