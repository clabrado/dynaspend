// Period picker math. A period is a rolling window that ends at the last full UTC hour. The start is clamped to the
// earliest billing event the tenant has. Windows over 14 days are split into consecutive windows of at most 14 days,
// because the included-volume deduction queries (Metrics and Traces ingest) use 15-minute timeseries and a longer
// window silently coarsens the interval and inflates the billable volume.

export interface PeriodDef { id: string; label: string; days: number }

export const PERIODS: readonly PeriodDef[] = [
  { id: "1d", label: "1 day", days: 1 },
  { id: "3d", label: "3 days", days: 3 },
  { id: "1w", label: "1 week", days: 7 },
  { id: "1m", label: "1 month", days: 30 },
  { id: "3m", label: "3 months", days: 90 },
  { id: "6m", label: "6 months", days: 180 },
  { id: "1y", label: "1 year", days: 365 },
] as const;

export const DEFAULT_PERIOD = "1w";
export const MAX_WINDOW_DAYS = 14;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const periodById = (id: string): PeriodDef => PERIODS.find((p) => p.id === id) ?? PERIODS.find((p) => p.id === DEFAULT_PERIOD)!;

export interface Win { from: string; to: string }
export interface PeriodWindow extends Win {
  period: PeriodDef;
  /** Length of the (possibly clamped) window in days. */
  days: number;
  /** True when the start was moved forward to the earliest billing event. */
  clamped: boolean;
  /** The start the period asked for, before clamping. */
  requestedFrom: string;
  /** True when the window holds no time at all. */
  empty: boolean;
}

export const floorHour = (d: Date): Date => new Date(Math.floor(d.getTime() / HOUR) * HOUR);
/** ISO string without milliseconds, as DQL timestamp literals want it. */
export const isoZ = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function periodWindow(periodId: string, now: Date, earliest: Date | null): PeriodWindow {
  const period = periodById(periodId);
  const to = floorHour(now);
  const requested = new Date(to.getTime() - period.days * DAY);
  let from = requested;
  let clamped = false;
  if (earliest && earliest.getTime() > requested.getTime()) { from = floorHour(earliest); clamped = true; }
  const empty = to.getTime() <= from.getTime();
  return {
    period, from: isoZ(from), to: isoZ(to), requestedFrom: isoZ(requested), clamped, empty,
    days: empty ? 0 : (to.getTime() - from.getTime()) / DAY,
  };
}

/** Consecutive windows that cover [from, to) with no gap and no overlap, each at most maxDays long. */
export function splitWindows(from: string, to: string, maxDays = MAX_WINDOW_DAYS): Win[] {
  const a = Date.parse(from), b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return [];
  const step = maxDays * DAY;
  const out: Win[] = [];
  for (let t = a; t < b; t += step) out.push({ from: isoZ(new Date(t)), to: isoZ(new Date(Math.min(t + step, b))) });
  return out;
}

export const addHours = (iso: string, h: number): string => isoZ(new Date(Date.parse(iso) + h * HOUR));
export const daysBetween = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / DAY;

/** The window of the same length immediately before `win`, clamped to the earliest event. */
export function previousWindow(win: PeriodWindow, earliest: Date | null): PeriodWindow {
  const ms = Date.parse(win.to) - Date.parse(win.from);
  const to = new Date(Date.parse(win.from));
  const requested = new Date(to.getTime() - ms);
  let from = requested;
  let clamped = false;
  if (earliest && earliest.getTime() > requested.getTime()) { from = floorHour(earliest); clamped = true; }
  const empty = to.getTime() <= from.getTime();
  return {
    period: win.period, from: isoZ(from), to: isoZ(to), requestedFrom: isoZ(requested), clamped, empty,
    days: empty ? 0 : (to.getTime() - from.getTime()) / DAY,
  };
}
