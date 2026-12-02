// Turns query rows into the numbers the UI shows. Pure functions: rows in, rows out, no I/O.
import { capabilityOf, costOf, nativeUnits, unitOf, type RateTable } from "./rates";
import { numOrUndef, str } from "./format";

export type Row = Record<string, unknown>;

/** Sum of raw billed usage per event type, across any number of windows and queries. */
export type RawTotals = Map<string, number>;

export function addRaw(into: RawTotals, type: string, raw: number | undefined): void {
  if (raw === undefined || !type) return;
  into.set(type, (into.get(type) ?? 0) + raw);
}

/** Rows with event.type and usage (base totals, workflow/SPM, traces). */
export function totalsFromRows(rows: readonly Row[], into: RawTotals = new Map()): RawTotals {
  for (const r of rows) addRaw(into, str(r["event.type"]), numOrUndef(r.usage));
  return into;
}

export interface CapabilityRow {
  /** Capability = event type after the Files to Events remap. */
  capability: string;
  unit: string;
  /** Usage in the capability's native unit. */
  native: number;
  /** Estimated cost at the rate table, or null when the type has no rate. */
  cost: number | null;
  /** Share of the priced total, 0..1. Null when unpriced. */
  share: number | null;
}

export function capabilityRows(raw: RawTotals, rates: RateTable): CapabilityRow[] {
  const acc = new Map<string, { native: number; cost: number | null; unit: string }>();
  for (const [type, value] of raw) {
    const cap = capabilityOf(type);
    const cur = acc.get(cap) ?? { native: 0, cost: null, unit: unitOf(cap).unit };
    cur.native += nativeUnits(type, value);
    const c = costOf(rates, type, value);
    if (c !== null) cur.cost = (cur.cost ?? 0) + c;
    acc.set(cap, cur);
  }
  const total = [...acc.values()].reduce((s, v) => s + (v.cost ?? 0), 0);
  return [...acc.entries()]
    .map(([capability, v]) => ({ capability, unit: v.unit, native: v.native, cost: v.cost, share: v.cost === null || total <= 0 ? null : v.cost / total }))
    .sort((a, b) => (a.cost === null ? 1 : 0) - (b.cost === null ? 1 : 0) || (b.cost ?? 0) - (a.cost ?? 0) || a.capability.localeCompare(b.capability));
}

export const totalCost = (rows: readonly CapabilityRow[]): number => rows.reduce((s, r) => s + (r.cost ?? 0), 0);

export interface DayPoint { day: string; cost: number; byCapability: Record<string, number> }

/** "2026-11-25T00:00:00.000000000Z" to "2026-11-25". */
export const dayKey = (v: unknown): string => str(v).slice(0, 10);

/** Cost per UTC day from the base daily rows plus the Metrics ingest per-day rows. Days with no rows are filled with zero. */
export function dailySeries(base: readonly Row[], metricsDaily: readonly Row[], rates: RateTable, fromIso: string, toIso: string): DayPoint[] {
  const days = new Map<string, DayPoint>();
  const touch = (d: string): DayPoint => {
    let p = days.get(d);
    if (!p) { p = { day: d, cost: 0, byCapability: {} }; days.set(d, p); }
    return p;
  };
  const add = (d: string, type: string, raw: number | undefined) => {
    if (!d || raw === undefined) return;
    const c = costOf(rates, type, raw);
    const p = touch(d);
    if (c === null) return;
    const cap = capabilityOf(type);
    p.cost += c;
    p.byCapability[cap] = (p.byCapability[cap] ?? 0) + c;
  };
  for (const r of base) add(dayKey(r.day), str(r["event.type"]), numOrUndef(r.usage));
  for (const r of metricsDaily) add(dayKey(r.day), "Metrics - Ingest & Process", numOrUndef(r.usage));
  // Fill every UTC day of the window so the chart has no silent gaps.
  const start = Date.parse(fromIso.slice(0, 10)), end = Date.parse(toIso);
  for (let t = start; t < end; t += 86_400_000) touch(new Date(t).toISOString().slice(0, 10));
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// ---- Entity rows ------------------------------------------------------------------------------------------------

export interface EntityRow {
  type: string;
  host: string;
  app: string;
  dtapp: string;
  cc: string;
  product: string;
  usage: number;
  /** UTC day bucket (YYYY-MM-DD), only on rows from the daily entity queries. */
  day?: string;
}

export function parseEntityRows(rows: readonly Row[]): EntityRow[] {
  const out: EntityRow[] = [];
  for (const r of rows) {
    const usage = numOrUndef(r.usage);
    const type = str(r["event.type"]);
    if (usage === undefined || !type) continue;
    const day = str(r.day).slice(0, 10);
    out.push({ type, host: str(r.host), app: str(r.app), dtapp: str(r.dtapp), cc: str(r.cc), product: str(r.product), usage, ...(day ? { day } : {}) });
  }
  return out;
}

/** Spend per Dynatrace app that ran queries (client.application_context), in the query capabilities. */
export interface QueryAppRow { app: string; cost: number; byCapability: Record<string, number>; unpricedNative: number }
export function queryCostByApp(rows: readonly EntityRow[], rates: RateTable): QueryAppRow[] {
  const acc = new Map<string, QueryAppRow>();
  for (const r of rows) {
    if (!/- Query$/.test(r.type)) continue;
    const app = r.dtapp || "(no calling app recorded)";
    const cur = acc.get(app) ?? { app, cost: 0, byCapability: {}, unpricedNative: 0 };
    const c = costOf(rates, r.type, r.usage);
    if (c === null) cur.unpricedNative += nativeUnits(r.type, r.usage);
    else { cur.cost += c; const cap = capabilityOf(r.type); cur.byCapability[cap] = (cur.byCapability[cap] ?? 0) + c; }
    acc.set(app, cur);
  }
  return [...acc.values()].sort((a, b) => b.cost - a.cost);
}

// ---- Discovery ----------------------------------------------------------------------------------------------------

export interface Discovery {
  eventTypes: string[];
  firstEvent: string | null;
  lastEvent: string | null;
}
export function parseDiscovery(rows: readonly Row[]): Discovery {
  const types: string[] = [];
  let first: string | null = null, last: string | null = null;
  for (const r of rows) {
    const t = str(r["event.type"]);
    if (t) types.push(t);
    const f = str(r.first_event), l = str(r.last_event);
    if (f && (first === null || Date.parse(f) < Date.parse(first))) first = f;
    if (l && (last === null || Date.parse(l) > Date.parse(last))) last = l;
  }
  return { eventTypes: types, firstEvent: first, lastEvent: last };
}
