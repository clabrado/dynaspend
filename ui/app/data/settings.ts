// Settings: commit, term, rates, status band. Saved as app state (key dynaspend.settings.v1) through the state client.
// Outside AppEngine (or when the state service refuses) it falls back to localStorage, and says so.
import { defaultRates, type RateTable } from "./rates";

export const SETTINGS_KEY = "dynaspend.settings.v1";

export interface Settings {
  commitAmount: number;
  currency: string;
  termStart: string; // YYYY-MM-DD, UTC
  termEnd: string;   // YYYY-MM-DD, UTC, inclusive
  /** Spend before the first billing event the tenant holds, in the same currency. */
  priorSpend: number;
  /** "At commit" band, in percent either side of the commit. */
  bandPct: number;
  rates: RateTable;
  /** True until the user saves the commit fields: the seed is an EXAMPLE, not a contract. */
  example: boolean;
  /** True once the first-run setup step was answered (saved values, or "use example values for now"). */
  setupDone: boolean;
}

const DAY_MS = 86_400_000;
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The EXAMPLE seed. The term is derived from today (a year that began 90 days ago) so no calendar date is hard-coded. */
export const defaultSettings = (now: Date = new Date()): Settings => {
  const start = Date.parse(`${ymd(now.getTime() - 90 * DAY_MS)}T00:00:00Z`);
  return { commitAmount: 30000, currency: "USD", termStart: ymd(start), termEnd: ymd(start + 364 * DAY_MS), priorSpend: 0, bandPct: 5, rates: defaultRates(), example: true, setupDone: false };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string): boolean => DATE.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`));

export interface SettingsIssue { field: string; message: string }

export function validateSettings(s: Settings): SettingsIssue[] {
  const out: SettingsIssue[] = [];
  if (!Number.isFinite(s.commitAmount) || s.commitAmount <= 0) out.push({ field: "commitAmount", message: "Commit must be greater than 0." });
  if (!/^[A-Z]{3}$/.test(s.currency)) out.push({ field: "currency", message: "Use a 3-letter currency code, for example USD." });
  if (!validDate(s.termStart)) out.push({ field: "termStart", message: "Term start must be a date (YYYY-MM-DD)." });
  if (!validDate(s.termEnd)) out.push({ field: "termEnd", message: "Term end must be a date (YYYY-MM-DD)." });
  if (validDate(s.termStart) && validDate(s.termEnd) && Date.parse(s.termEnd) <= Date.parse(s.termStart)) out.push({ field: "termEnd", message: "Term end must be after term start." });
  if (!Number.isFinite(s.priorSpend) || s.priorSpend < 0) out.push({ field: "priorSpend", message: "Prior spend must be 0 or more." });
  if (!Number.isFinite(s.bandPct) || s.bandPct < 0 || s.bandPct > 50) out.push({ field: "bandPct", message: "Band must be between 0 and 50 percent." });
  for (const [k, v] of Object.entries(s.rates)) if (!Number.isFinite(v) || v < 0) out.push({ field: `rate:${k}`, message: `Rate for ${k} must be 0 or more.` });
  return out;
}

/** Merge a stored value over the defaults. Unknown or malformed fields are ignored, so an old save never breaks the app. */
export function parseSettings(text: string | null | undefined, now: Date = new Date()): Settings {
  const base = defaultSettings(now);
  if (!text) return base;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return base; }
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const s = (v: unknown, d: string) => (typeof v === "string" ? v : d);
  const rates = { ...base.rates };
  if (o.rates && typeof o.rates === "object") for (const [k, v] of Object.entries(o.rates as Record<string, unknown>)) if (k in rates && typeof v === "number" && Number.isFinite(v) && v >= 0) rates[k] = v;
  const merged: Settings = {
    commitAmount: num(o.commitAmount, base.commitAmount), currency: s(o.currency, base.currency),
    termStart: s(o.termStart, base.termStart), termEnd: s(o.termEnd, base.termEnd),
    priorSpend: num(o.priorSpend, base.priorSpend), bandPct: num(o.bandPct, base.bandPct), rates,
    example: typeof o.example === "boolean" ? o.example : base.example,
    setupDone: typeof o.setupDone === "boolean" ? o.setupDone : true,
  };
  return validateSettings(merged).length ? base : merged;
}

export interface SettingsStore {
  load(): Promise<{ settings: Settings; where: "app state" | "browser storage" | "defaults" }>;
  save(s: Settings): Promise<"app state" | "browser storage">;
}

export interface StateApi {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}
export interface LocalApi { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function makeStore(state: StateApi | null, local: LocalApi | null): SettingsStore {
  return {
    async load() {
      if (state) {
        try {
          const v = await state.get(SETTINGS_KEY);
          if (v !== null) return { settings: parseSettings(v), where: "app state" };
        } catch { /* fall through to browser storage */ }
      }
      try { const v = local?.getItem(SETTINGS_KEY) ?? null; if (v !== null) return { settings: parseSettings(v), where: "browser storage" }; } catch { /* blocked storage */ }
      return { settings: defaultSettings(), where: "defaults" };
    },
    async save(s) {
      const text = JSON.stringify(s);
      if (state) {
        try { await state.set(SETTINGS_KEY, text); return "app state"; } catch { /* fall back */ }
      }
      if (!local) throw new Error("Nowhere to save settings (no app state, no browser storage).");
      local.setItem(SETTINGS_KEY, text);
      return "browser storage";
    },
  };
}
