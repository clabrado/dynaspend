// Orchestration: "agentic discovery", then planned queries. The app first asks what exists (event types, hosts, rules,
// earliest billing event), then plans the queries for the chosen window. Windows over 14 days split for the two
// included-volume queries. Everything takes a `run` function, so tests can drive it without Grail.
import { baseDailyDql, baseTotalsDql, clustersDql, discoveryDql, entityDayDql, entityDql, hostsDql, metricsDailyDql, tracesDql, workflowSpmDql } from "./dql";
import { splitWindows, type Win } from "./period";
import { addRaw, parseDiscovery, parseEntityRows, totalsFromRows, type Discovery, type EntityRow, type RawTotals, type Row } from "./model";
import { parseHost, type HostInfo } from "./allocation";
import { numOrUndef } from "./format";
import { guard, NEED_SCOPES, SourceError } from "./errors";

export type Run = (dql: string) => Promise<Row[]>;

export interface Totals {
  raw: RawTotals;
  /** Metrics ingest billable data points per UTC day, summed over the windows. */
  metricsDaily: Row[];
  /** What could not be measured, in plain words. A part that failed is never shown as zero. */
  warnings: string[];
  windows: number;
}

/** Concurrency-limited map. Order of results matches the input. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Raw billed totals per event type for a window: base + workflow/SPM + Metrics ingest + Traces ingest (multi-window). */
export async function loadTotals(run: Run, win: Win): Promise<Totals> {
  const raw: RawTotals = new Map();
  const warnings: string[] = [];
  const windows = splitWindows(win.from, win.to);
  const [base, wf] = await Promise.allSettled([guard("billing", () => run(baseTotalsDql(win))), guard("billing", () => run(workflowSpmDql(win)))]);
  if (base.status === "rejected") throw base.reason instanceof Error ? base.reason : new Error(String(base.reason));
  totalsFromRows(base.value, raw);
  if (wf.status === "fulfilled") totalsFromRows(wf.value, raw); else warnings.push("Automation Workflow and Security Posture Management could not be measured.");

  const metricsDaily: Row[] = [];
  const parts = await mapLimit(windows, 3, async (w) => {
    const [m, t] = await Promise.allSettled([guard("metrics", () => run(metricsDailyDql(w))), guard("billing", () => run(tracesDql(w)))]);
    return { m, t };
  });
  let mFail = 0, tFail = 0, mPerm = false;
  for (const p of parts) {
    if (p.m.status === "fulfilled") { metricsDaily.push(...p.m.value); for (const r of p.m.value) addRaw(raw, "Metrics - Ingest & Process", numOrUndef(r.usage)); } else { mFail++; if (p.m.reason instanceof SourceError && p.m.reason.permission) mPerm = true; }
    if (p.t.status === "fulfilled") totalsFromRows(p.t.value, raw); else tFail++;
  }
  if (mFail) warnings.push(`Metrics ingest could not be measured in ${mFail} of ${windows.length} window${windows.length === 1 ? "" : "s"}${mPerm ? ` (missing scope ${NEED_SCOPES.metrics.join(", ")})` : ""}.`);
  if (tFail) warnings.push(`Traces ingest could not be measured in ${tFail} of ${windows.length} window${windows.length === 1 ? "" : "s"}.`);
  return { raw, metricsDaily, warnings, windows: windows.length };
}

export interface PeriodRaw extends Totals {
  baseDaily: Row[];
  /** Per host / app / calling app rows with NO cost field. */
  entityRows: EntityRow[];
  /** The same grain with the billed cost center only (`cc`), and with the billed product only (`product`): never both in one query. */
  entityCostCenter: EntityRow[];
  entityProduct: EntityRow[];
  /** Per host and day rows, one list per cost field. Empty when that query failed (see warnings). */
  dayCostCenter: EntityRow[];
  dayProduct: EntityRow[];
}

/** Everything the dashboard needs for one period window. */
export async function loadPeriod(run: Run, win: Win): Promise<PeriodRaw> {
  const soft = <T,>(fn: () => Promise<T>) => Promise.allSettled([guard("billing", fn)]).then((r) => r[0]);
  const [totals, daily, entity, entCc, entProduct, dayCc, dayProduct] = await Promise.all([
    loadTotals(run, win), guard("billing", () => run(baseDailyDql(win))), guard("billing", () => run(entityDql(win))),
    soft(() => run(entityDql(win, "costcenter"))), soft(() => run(entityDql(win, "product"))),
    soft(() => run(entityDayDql(win, "costcenter"))), soft(() => run(entityDayDql(win, "product"))),
  ]);
  const warnings = [...totals.warnings];
  if (entCc.status === "rejected" || entProduct.status === "rejected") warnings.push("The billed cost center and product could not be measured; spend is placed from the host values instead.");
  if (dayCc.status === "rejected" || dayProduct.status === "rejected") warnings.push("The daily trend per cost center and product could not be measured; the totals are unaffected.");
  const rowsOf = (r: PromiseSettledResult<Row[]>): EntityRow[] => (r.status === "fulfilled" ? parseEntityRows(r.value) : []);
  return {
    ...totals, warnings, baseDaily: daily, entityRows: parseEntityRows(entity),
    entityCostCenter: rowsOf(entCc), entityProduct: rowsOf(entProduct), dayCostCenter: rowsOf(dayCc), dayProduct: rowsOf(dayProduct),
  };
}

export interface Landscape {
  discovery: Discovery;
  hosts: Map<string, HostInfo>;
  k8sClusters: number;
  /** Cluster name to Smartscape id, for deep links. */
  clusterIds: Map<string, string>;
  /** Sources that could not be read, in plain words. Only a billing failure stops the app. */
  warnings: string[];
}

/** First step: what exists on this tenant. Billing discovery must work; hosts and clusters degrade to a warning. */
export async function loadLandscape(run: Run): Promise<Landscape> {
  const [d, h, c] = await Promise.allSettled([guard("billing", () => run(discoveryDql())), guard("smartscape", () => run(hostsDql())), guard("smartscape", () => run(clustersDql()))]);
  if (d.status === "rejected") throw d.reason instanceof Error ? d.reason : new Error(String(d.reason));
  const warnings: string[] = [];
  const hosts = new Map<string, HostInfo>();
  if (h.status === "fulfilled") for (const r of h.value) { const x = parseHost(r); if (x) hosts.set(x.id, x); }
  else warnings.push(`Hosts could not be read, so spend cannot be tied to named hosts. ${h.reason instanceof Error ? h.reason.message : ""}`.trim());
  const clusterIds = new Map<string, string>();
  if (c.status === "fulfilled") for (const r of c.value) if (typeof r.id === "string" && typeof r.name === "string") clusterIds.set(r.name, r.id);
  const clusters = new Set<string>();
  for (const x of hosts.values()) if (x.cluster) clusters.add(x.cluster);
  return { discovery: parseDiscovery(d.value), hosts, k8sClusters: Math.max(clusters.size, clusterIds.size), clusterIds, warnings };
}
