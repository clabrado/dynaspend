// Live verification: runs the app's own orchestration (loadLandscape, loadPeriod, buildView math) against a tenant, with
// `dtctl query` as the runner instead of the AppEngine SDK. It runs the exact DQL strings the app builds.
// Read-only. Usage: npm run verify-live -- <periodId> [markdownOutFile]
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { loadLandscape, loadPeriod, type Run } from "../ui/app/data/load";
import { periodWindow, splitWindows } from "../ui/app/data/period";
import { capabilityRows, dailySeries, totalCost } from "../ui/app/data/model";
import { defaultRates } from "../ui/app/data/rates";
import { buildLedger, dimensionsFor, resolveDimension } from "../ui/app/data/allocation";
import { nonHostTotals } from "../ui/app/data/view";
import type { Row } from "../ui/app/data/model";

const [periodId, outFile] = process.argv.slice(2);
if (!periodId) { console.error("usage: verify-live <periodId> [outFile]"); process.exit(2); }

const log: { rows: number; ms: number; head: string }[] = [];
const run: Run = (dql) => {
  const t0 = Date.now();
  const out = execFileSync("dtctl", ["query", "-f", "-", "-o", "json"], { input: dql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const rows = ((JSON.parse(out) as { records?: Row[] }).records ?? []);
  log.push({ rows: rows.length, ms: Date.now() - t0, head: dql.split("\n")[0].slice(0, 70) + " | " + (dql.split("\n").find((l) => /summarize|makeTimeseries|smartscape/.test(l)) ?? "").slice(0, 60) });
  return Promise.resolve(rows);
};

const now = new Date();
const land = await loadLandscape(run);
const earliest = land.discovery.firstEvent ? new Date(land.discovery.firstEvent) : null;
const win = periodWindow(periodId, now, earliest);
const per = await loadPeriod(run, win);
const rates = defaultRates();
const caps = capabilityRows(per.raw, rates);
const daily = dailySeries(per.baseDaily, per.metricsDaily, rates, win.from, win.to);
const common = { entityRows: per.entityRows, extraShared: nonHostTotals(per.raw, per.entityRows), hosts: land.hosts, rules: [], rates, proportionalShared: false };
const dims = dimensionsFor(land.hosts.values());
const ledger = buildLedger({ ...common, dimension: dims[0].dim });
const productLedger = buildLedger({ ...common, dimension: dims[1].dim });
const chosen = resolveDimension("costcenter", dims, (c) => !buildLedger({ ...common, dimension: c.dim }).empty);

const md: string[] = [];
md.push(`## Period ${win.period.label} (${periodId})`, "", `- Run at ${now.toISOString()}`, `- Window ${win.from} to ${win.to} (${win.days.toFixed(2)} days, clamped=${win.clamped})`,
  `- Ingest windows of 14 days or less: ${splitWindows(win.from, win.to).map((w) => `${w.from}..${w.to}`).join(" | ")}`,
  `- Discovery: ${land.discovery.eventTypes.length} event types, ${land.hosts.size} hosts, ${land.k8sClusters} clusters, data since ${land.discovery.firstEvent}`,
  `- Queries run: ${log.length}, total rows ${log.reduce((s, l) => s + l.rows, 0)}, warnings: ${per.warnings.length ? per.warnings.join("; ") : "none"}`,
  `- Entity rows ${per.entityRows.length}, daily base rows ${per.baseDaily.length}, metrics daily rows ${per.metricsDaily.length}, days in series ${daily.length}`,
  "", "| Capability | Native usage | Unit | List-price est. USD |", "|---|---:|---|---:|");
for (const c of caps) md.push(`| ${c.capability} | ${c.native.toPrecision(6)} | ${c.unit} | ${c.cost === null ? "no rate" : c.cost.toFixed(2)} |`);
md.push("", `**Total list-price estimate: USD ${totalCost(caps).toFixed(2)}** (daily series sums to USD ${daily.reduce((s, d) => s + d.cost, 0).toFixed(2)}, which excludes Traces ingest)`,
  "", `Ledger by cost center (dimension used: ${chosen.used.label}): ${ledger.rows.map((r) => `${r.label}=${r.total.toFixed(2)} [${r.source}]`).join("; ")}; shared ${ledger.shared.toFixed(2)}; unallocated ${ledger.unallocated.toFixed(2)}; total ${ledger.total.toFixed(2)}`,
  `Ledger by product: ${productLedger.rows.map((r) => `${r.label}=${r.total.toFixed(2)} [${r.source}]`).join("; ")}; shared ${productLedger.shared.toFixed(2)}; unallocated ${productLedger.unallocated.toFixed(2)}; total ${productLedger.total.toFixed(2)}`,
  "", "| # | rows | ms | query |", "|--:|--:|--:|---|");
log.forEach((l, i) => md.push(`| ${i + 1} | ${l.rows} | ${l.ms} | \`${l.head}\` |`));
const text = md.join("\n") + "\n";
if (outFile) writeFileSync(outFile, text); else process.stdout.write(text);
