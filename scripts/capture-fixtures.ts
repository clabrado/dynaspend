// Captures REAL results for the visual-QA harness: runs the app's own loaders (the exact DQL the app builds) for one week against
// the dtctl context (read-only) and records every query result by its DQL string, plus the drill-in queries of the top hosts.
// The harness replays them with the clock frozen at `capturedAt`, so the DQL strings match exactly. Output is gitignored.
// Usage: npm run capture-fixtures -- [outFile]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadLandscape, loadPeriod, loadTotals, type Run } from "../ui/app/data/load";
import { periodWindow } from "../ui/app/data/period";
import { termWindow } from "../ui/app/data/view";
import { defaultSettings } from "../ui/app/data/settings";
import { hostCosts } from "../ui/app/data/allocation";
import { entityDailyDql, neighbourhoodDql } from "../ui/app/data/dql";
import type { Row } from "../ui/app/data/model";

const out = process.argv[2] ?? "qa/fixtures/captured/fixture.json";
const results: Record<string, Row[]> = {};
const run: Run = (dql) => {
  if (dql in results) return Promise.resolve(results[dql]);
  const text = execFileSync("dtctl", ["query", "-f", "-", "-o", "json"], { input: dql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const rows = (JSON.parse(text) as { records?: Row[] }).records ?? [];
  results[dql] = rows;
  return Promise.resolve(rows);
};

const now = new Date();
const settings = { ...defaultSettings(now), commitAmount: 25000, example: false, setupDone: true };
const land = await loadLandscape(run);
const earliest = land.discovery.firstEvent ? new Date(land.discovery.firstEvent) : null;
const win = periodWindow("1w", now, earliest);
const period = await loadPeriod(run, win);
await loadTotals(run, win);
const tw = termWindow(settings.termStart, now, earliest);
if (tw) await loadTotals(run, tw);
const top = hostCosts(period.entityRows, land.hosts, [], settings.rates).slice(0, 8);
for (const h of top) { await run(entityDailyDql(win, "host", h.host.id)); await run(neighbourhoodDql(h.host.id)); }

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ capturedAt: now.toISOString(), period: "1w", settings, queries: Object.keys(results).length, results }));
console.log(JSON.stringify({ out, capturedAt: now.toISOString(), queries: Object.keys(results).length, rows: Object.values(results).reduce((s, r) => s + r.length, 0), topHosts: top.map((h) => h.host.name) }));
