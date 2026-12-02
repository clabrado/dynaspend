// Writes the exact DQL the app's builders generate for a period into a directory, so dtctl can run it (see VERIFY.md).
// Usage: node dist/emit-dql.mjs <outDir> <periodId> [nowIso] [earliestIso]
import { writeFileSync, mkdirSync } from "node:fs";
import { periodWindow, splitWindows } from "../ui/app/data/period";
import * as D from "../ui/app/data/dql";

const [out, periodId, nowArg, earliestArg] = process.argv.slice(2);
if (!out || !periodId) { console.error("usage: emit-dql <outDir> <periodId> [nowIso] [earliestIso]"); process.exit(2); }
const now = nowArg ? new Date(nowArg) : new Date();
const earliest = earliestArg ? new Date(earliestArg) : new Date("2026-10-04T19:45:00Z");
const w = periodWindow(periodId, now, earliest);
mkdirSync(out, { recursive: true });
const files: Record<string, string> = {
  "01-base-totals.dql": D.baseTotalsDql(w),
  "02-base-daily.dql": D.baseDailyDql(w),
  "03-entity.dql": D.entityDql(w),
  "03-entity-costcenter.dql": D.entityDql(w, "costcenter"),
  "03-entity-product.dql": D.entityDql(w, "product"),
  "04-workflow-spm.dql": D.workflowSpmDql(w),
};
splitWindows(w.from, w.to).forEach((s, i) => {
  files[`05-metrics-w${String(i + 1).padStart(2, "0")}.dql`] = D.metricsDailyDql(s);
  files[`06-traces-w${String(i + 1).padStart(2, "0")}.dql`] = D.tracesDql(s);
});
for (const [n, t] of Object.entries(files)) writeFileSync(`${out}/${n}`, `${t}\n`);
console.log(JSON.stringify({ from: w.from, to: w.to, days: w.days, clamped: w.clamped, files: Object.keys(files) }));
