// The active rate card: what is stored, and how it changes the numbers. Pure.
// The card is turned into an effective Settings: contract prices replace list prices where a mapping exists, and the
// commit, term and currency come from the card. Every consumer already reads Settings, so cost math stays in one place.
import { capabilityOf, defaultRates, KNOWN_TYPES } from "./rates";
import { validateRateCardValue, type RateCard } from "./rateCard";
import { buildPreview, entitledTypes, pricesFromPreview, candidateTypes, type MapEntry } from "./rateMatch";
import type { Settings } from "./settings";

export const RATE_CARD_KEY = "dynaspend.ratecard.v1";

export interface ActiveCard {
  version: 1;
  card: RateCard;
  mapping: MapEntry[];
  appliedAt: string;
  appliedBy: string;
  via: "app" | "skill";
}

export type RateSource = "contract" | "entitled-no-rate" | "list-fallback" | "list";

export interface RateInfo {
  customer: string;
  source: string;
  currency: string;
  /** The term on the card, or null when the card states none (the forecast then uses the calendar year). */
  termStart: string | null;
  termEnd: string | null;
  /** True when the card has no contract term. */
  noTerm: boolean;
  /** True when the card states no minimum annual commitment: the commit comes from Settings. */
  noCommit: boolean;
  /** The contract year the forecast uses. */
  yearStart: string;
  yearEnd: string;
  mac: number;
  appliedAt: string;
  appliedBy: string;
  via: "app" | "skill";
  contractTypes: string[];
  entitledTypes: string[];
  /** The card currency differs from USD, so list-price fallbacks (USD) are not in the same currency. */
  currencyNote: string | null;
}

export type EffectiveSettings = Settings & { rateInfo?: RateInfo };

/** Parse the stored value. Anything malformed means "no card": the app then runs on list prices. */
export function parseActiveCard(text: string | null | undefined): ActiveCard | null {
  if (!text) return null;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    if (!o || o.version !== 1) return null;
    const v = validateRateCardValue(o.card);
    if (!v.ok || !v.card || !Array.isArray(o.mapping)) return null;
    const mapping: MapEntry[] = [];
    for (const m of o.mapping as unknown[]) {
      const e = m as Record<string, unknown>;
      if (typeof e?.rate_capability !== "string") continue;
      mapping.push({ rate_capability: e.rate_capability, billing_type: typeof e.billing_type === "string" ? e.billing_type : null, method: (typeof e.method === "string" ? e.method : "manual") as MapEntry["method"], ...(typeof e.confidence === "number" ? { confidence: e.confidence } : {}), ...(typeof e.rationale === "string" ? { rationale: e.rationale } : {}) });
    }
    return { version: 1, card: v.card, mapping, appliedAt: typeof o.appliedAt === "string" ? o.appliedAt : "", appliedBy: typeof o.appliedBy === "string" ? o.appliedBy : "unknown", via: o.via === "skill" ? "skill" : "app" };
  } catch { return null; }
}

export const serializeActiveCard = (a: ActiveCard): string => JSON.stringify(a);

const addYears = (ymd: string, n: number): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + n);
  return d.toISOString().slice(0, 10);
};
const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The contract year (start inclusive, end inclusive) that holds `now`, clamped to the contract term. */
export function contractYear(term: { start: string; end: string } | null, now: Date): { start: string; end: string } {
  const today = now.toISOString().slice(0, 10);
  if (!term) { const y = today.slice(0, 4); return { start: `${y}-01-01`, end: `${y}-12-31` }; }
  if (today < term.start) return { start: term.start, end: minDate(addDays(addYears(term.start, 1), -1), term.end) };
  if (today > term.end) {
    // After the term: show the last contract year.
    let s = term.start;
    while (addYears(s, 1) <= term.end) s = addYears(s, 1);
    return { start: s, end: term.end };
  }
  let n = 0;
  while (addYears(term.start, n + 1) <= today) n++;
  return { start: addYears(term.start, n), end: minDate(addDays(addYears(term.start, n + 1), -1), term.end) };
}
const minDate = (a: string, b: string): string => (a < b ? a : b);

/** Settings with the card applied. With no card the settings come back unchanged (list prices, the user's own commit). */
export function applyCard(s: Settings, active: ActiveCard | null, seen: readonly string[], now: Date = new Date()): EffectiveSettings {
  if (!active) return s;
  const preview = buildPreview(active.card, active.mapping, seen);
  const prices = pricesFromPreview(preview);
  const rates = defaultRates();
  for (const [t, p] of Object.entries(prices)) rates[t] = p;
  const cands = candidateTypes(seen);
  const ent = entitledTypes(active.card, cands).types.filter((t) => !(t in prices));
  const yr = contractYear(active.card.contract_term, now);
  const info: RateInfo = {
    customer: active.card.customer, source: active.card.source, currency: active.card.currency,
    termStart: active.card.contract_term?.start ?? null, termEnd: active.card.contract_term?.end ?? null, noTerm: active.card.contract_term === null, noCommit: !(active.card.minimum_annual_commitment > 0), yearStart: yr.start, yearEnd: yr.end,
    mac: active.card.minimum_annual_commitment, appliedAt: active.appliedAt, appliedBy: active.appliedBy, via: active.via,
    contractTypes: Object.keys(prices), entitledTypes: ent,
    currencyNote: active.card.currency === "USD" ? null : `The card is in ${active.card.currency}. Usage with no contract rate falls back to the public list price, which is in USD.`,
  };
  return {
    ...s, rates, commitAmount: active.card.minimum_annual_commitment > 0 ? active.card.minimum_annual_commitment : s.commitAmount,
    currency: active.card.currency, termStart: yr.start, termEnd: yr.end, example: false, setupDone: true, rateInfo: info,
  };
}

/** Where a capability's price comes from under these settings. */
export function rateSourceOf(s: EffectiveSettings, capability: string): RateSource {
  const info = s.rateInfo;
  if (!info) return "list";
  const cap = capabilityOf(capability);
  if (info.contractTypes.includes(cap)) return "contract";
  if (info.entitledTypes.includes(cap)) return "entitled-no-rate";
  return "list-fallback";
}

export const SOURCE_LABEL: Record<RateSource, string> = {
  contract: "Contract rate",
  "entitled-no-rate": "Entitled, rate not in order form",
  "list-fallback": "List price, not on rate card",
  list: "List price estimate",
};

/** What the dollar figures are called on screen. */
export const priceBasis = (s: EffectiveSettings): "contract rate" | "list price estimate" => (s.rateInfo ? "contract rate" : "list price estimate");

/** Short note for exports and footers. */
export function priceNote(s: EffectiveSettings): string {
  const i = s.rateInfo;
  return i
    ? `Amounts use the contract rate card from ${i.customer} (${i.source}) where a rate is mapped; other usage is at the public list price and is flagged. Not an invoice.`
    : "Amounts are list-price estimates from the public Dynatrace rate card, not a contract or invoice.";
}

/** Types a card could ever price: used for the "not on rate card" count in the panel. */
export const PRICEABLE_TYPES = KNOWN_TYPES;

/** The small tag beside a dollar figure. */
export const tagLabel = (s: EffectiveSettings): string =>
  s.rateInfo ? "Contract rate" : "List price estimate";

/** Column and label wording for a dollar figure: "Cost" under a contract rate card, "Est. cost" at list price. */
export const costLabel = (s: EffectiveSettings): string => (s.rateInfo ? "Cost" : "Est. cost");

/** Hover text for the basis tag. Same wording on every page. */
export const tagTitle = (s: EffectiveSettings): string =>
  s.rateInfo
    ? `Contract rates from ${s.rateInfo.customer}, ${s.rateInfo.source}. Usage with no rate on the card is at list price and flagged.`
    : "Rates are the public Dynatrace list price, not a contract. Edit them in Settings.";

/** Capabilities with spend that the card does not price (list-price fallback, or entitled with no rate). Empty without a card. */
export const fallbackAmong = (s: EffectiveSettings, capabilities: readonly string[]): string[] =>
  s.rateInfo ? capabilities.filter((c) => rateSourceOf(s, c) !== "contract") : [];

export const NO_TERM_NOTE = "The rate card has no contract term; the commit forecast uses the calendar year.";
export const NO_COMMIT_NOTE = "The rate card states no minimum annual commitment; the commit comes from Settings.";
