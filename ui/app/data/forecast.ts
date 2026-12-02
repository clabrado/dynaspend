// Commit meter and burn-down forecast. All inputs are measured spend plus the settings; nothing is invented.
//  consumed   = prior spend (settings) + spend measured since the term start (data, clamped to the first billing event)
//  run rate   = trailing 7-day average daily spend (primary) and the selected period's average (shown beside it)
//  projected  = consumed + run rate * days left in the term
//  status     = Under / At / Over, where "At" is the band (default plus or minus 5 percent) around the commit
import type { Settings } from "./settings";

export type CommitStatus = "Under" | "At" | "Over";
const DAY = 86_400_000;

export interface Forecast {
  commit: number;
  consumed: number;
  measured: number;
  prior: number;
  runRate7: number | null;
  runRatePeriod: number | null;
  daysElapsed: number;
  daysLeft: number;
  termDays: number;
  projected: number | null;
  ratio: number | null;
  status: CommitStatus | null;
  /** When the commit runs out at the 7-day run rate. Null when it does not run out inside the term or no rate exists. */
  exhaustedOn: string | null;
  alreadyExhausted: boolean;
  /** Share of the commit consumed so far, 0..1+. */
  consumedPct: number;
  /** Share of the term elapsed, 0..1. */
  termPct: number;
  /** Days between the term start and the first billing event: spend in that gap is not measured. */
  unmeasuredDays: number;
}

export interface ForecastInput {
  settings: Settings;
  now: Date;
  /** Measured spend from max(term start, first billing event) to now. Null when it is not measured. */
  measuredSpend: number | null;
  runRate7: number | null;
  runRatePeriod: number | null;
  dataStart: string | null;
}

export const termStartMs = (s: Settings): number => Date.parse(`${s.termStart}T00:00:00Z`);
/** The end date is inclusive, so the term ends at the start of the next day. */
export const termEndMs = (s: Settings): number => Date.parse(`${s.termEnd}T00:00:00Z`) + DAY;

export function statusFor(projected: number, commit: number, bandPct: number): CommitStatus {
  const band = bandPct / 100;
  const ratio = projected / commit;
  if (ratio > 1 + band) return "Over";
  if (ratio < 1 - band) return "Under";
  return "At";
}

export function computeForecast(i: ForecastInput): Forecast | null {
  const { settings: s, now } = i;
  if (i.measuredSpend === null) return null;
  const start = termStartMs(s), end = termEndMs(s), t = now.getTime();
  const termDays = (end - start) / DAY;
  const daysElapsed = Math.min(Math.max((t - start) / DAY, 0), termDays);
  const daysLeft = Math.max((end - t) / DAY, 0);
  const consumed = s.priorSpend + i.measuredSpend;
  const rate = i.runRate7 ?? i.runRatePeriod;
  const projected = rate === null ? null : consumed + rate * daysLeft;
  const ratio = projected === null ? null : projected / s.commitAmount;
  const alreadyExhausted = consumed >= s.commitAmount;
  let exhaustedOn: string | null = null;
  if (!alreadyExhausted && rate !== null && rate > 0) {
    const days = (s.commitAmount - consumed) / rate;
    if (t + days * DAY <= end) exhaustedOn = new Date(t + days * DAY).toISOString().slice(0, 10);
  }
  const dataStartMs = i.dataStart ? Date.parse(i.dataStart) : NaN;
  const unmeasuredDays = Number.isFinite(dataStartMs) && dataStartMs > start ? Math.min((dataStartMs - start) / DAY, daysElapsed) : 0;
  return {
    commit: s.commitAmount, consumed, measured: i.measuredSpend, prior: s.priorSpend,
    runRate7: i.runRate7, runRatePeriod: i.runRatePeriod, daysElapsed, daysLeft, termDays, projected, ratio,
    status: projected === null ? null : statusFor(projected, s.commitAmount, s.bandPct),
    exhaustedOn, alreadyExhausted, consumedPct: consumed / s.commitAmount, termPct: termDays > 0 ? daysElapsed / termDays : 0, unmeasuredDays,
  };
}
