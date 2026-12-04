// Maps rate card lines to the billing capabilities (BILLING_USAGE_EVENT event.type) the app reads. Pure: no SDK, no I/O.
// Order: exact, then normalized, then (manual upload only) Assist suggestions the user confirms, then manual dropdowns.
// Shared with the dynaspend-rate-card skill, which does the reasoning step itself instead of calling Assist.
import { KNOWN_TYPES, unitOf } from "./rates";
import type { RateCard, RateLine } from "./rateCard";

export type MatchMethod = "exact" | "normalized" | "assist" | "manual" | "agent";

export interface MapEntry {
  rate_capability: string;
  billing_type: string | null;
  method: MatchMethod | "none";
  confidence?: number;
  rationale?: string;
}

// ---- Names ---------------------------------------------------------------------------------------------------------

/** Drop " - SaaS" only. The result equals a billing type character for character, or the line is not an exact match. */
export const stripSaas = (s: string): string => s.replace(/\s+-\s+SaaS\s*$/i, "").trim();

/** Case, "- SaaS", "with Insights", "&" vs "and", punctuation and spacing do not matter. */
export function normalizeName(s: string): string {
  return stripSaas(s)
    .toLowerCase()
    .replace(/\s*(\bwith\b|\band\b|&)\s+insights\b/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Known aliases (normalized form to billing type). Kept short: anything unusual goes to Assist or to the user. */
const ALIASES: Record<string, string> = {
  "browser monitor clickpath": "Browser Monitor or Clickpath",
  "log management and analytics retain with included query": "Log Management & Analytics - Retain with Included Queries",
};

// ---- Units ---------------------------------------------------------------------------------------------------------

interface UnitKind { kind: string; /** canonical units in one card unit */ per: number }
const U = (kind: string, per = 1): UnitKind => ({ kind, per });
const UNIT_ALIASES: Record<string, UnitKind> = {
  "gib-hours": U("gib-hours"), "gibibyte-hours": U("gib-hours"), "memory-gibibyte-hours": U("gib-hours"), "memory gibibyte hours": U("gib-hours"),
  "host-hours": U("host-hours"), "host hours": U("host-hours"),
  "msu-hours": U("msu-hours"), "pod-hours": U("pod-hours"), "container-hours": U("container-hours"),
  sessions: U("sessions"), "replay captures": U("replay"), "session replay captures": U("replay"), "session replays": U("replay"),
  "properties/session": U("property-sessions"), "property-sessions": U("property-sessions"), "property sessions": U("property-sessions"),
  "synthetic actions": U("synthetic-actions"), "synthetic requests": U("synthetic-requests"),
  "synthetic results": U("synthetic-results"), "third-party synthetic results": U("synthetic-results"),
  "data points": U("data-points"), "metric data points": U("data-points"),
  "gib-days": U("gib-days"), "gibibyte-days": U("gib-days"), "gib days": U("gib-days"),
  "gib scanned": U("gib-scanned"), "gibibytes-scanned": U("gib-scanned"), "gibibytes scanned": U("gib-scanned"),
  gib: U("gib"), gibibytes: U("gib"), gibibyte: U("gib"),
  mebibytes: U("gib", 1 / 1024), tebibytes: U("gib", 1024),
  "workflow-hours": U("workflow-hours"), invocations: U("invocations"), units: U("units"),
  "database-instance-hours": U("database-instance-hours"),
};
export const unitKind = (u: string): UnitKind | null => UNIT_ALIASES[u.trim().toLowerCase()] ?? null;

export type UnitFit = { ok: true; /** card price_per_unit times this is the price per app unit */ scale: number; note: string } | { ok: false; note: string };

/** Can a card line priced per `cardUnit` price billing capability `type`? The app prices per native capability unit (unitOf). */
export function unitFit(cardUnit: string, type: string): UnitFit {
  const app = unitOf(type).unit;
  const a = unitKind(app), c = unitKind(cardUnit);
  if (!c) return { ok: false, note: `card unit "${cardUnit}" is not a unit the app knows` };
  if (!a) return { ok: false, note: `billing unit "${app}" has no known equivalent` };
  if (a.kind !== c.kind) return { ok: false, note: `card unit "${cardUnit}" does not match the billing unit "${app}"` };
  // price per app unit = price per card unit / (app units in one card unit)
  const scale = a.per / c.per;
  return { ok: true, scale, note: scale === 1 ? `${cardUnit} = ${app}` : `${cardUnit} converted to ${app} (x${scale})` };
}

// ---- Deterministic matching ------------------------------------------------------------------------------------------

/** Candidate billing types: everything the app knows plus everything seen in the tenant's billing data. */
export const candidateTypes = (seen: readonly string[]): string[] =>
  [...new Set([...KNOWN_TYPES, ...seen.filter((t) => !/^Files - /.test(t))])].sort((a, b) => a.localeCompare(b));

export function matchDeterministic(card: RateCard, candidates: readonly string[]): MapEntry[] {
  const byNorm = new Map<string, string[]>();
  for (const t of candidates) { const n = normalizeName(t); byNorm.set(n, [...(byNorm.get(n) ?? []), t]); }
  const taken = new Set<string>();
  const out: MapEntry[] = [];
  for (const line of card.rates) {
    const stripped = stripSaas(line.capability);
    let entry: MapEntry = { rate_capability: line.capability, billing_type: null, method: "none" };
    if (candidates.includes(stripped)) entry = { rate_capability: line.capability, billing_type: stripped, method: "exact", confidence: 1 };
    else {
      const n = normalizeName(line.capability);
      const hits = byNorm.get(n) ?? (ALIASES[n] && candidates.includes(ALIASES[n]) ? [ALIASES[n]] : []);
      if (hits.length === 1) entry = { rate_capability: line.capability, billing_type: hits[0], method: "normalized", confidence: 1 };
    }
    out.push(entry);
    if (entry.billing_type) taken.add(entry.billing_type);
  }
  return out;
}

export const unmatchedLines = (card: RateCard, mapping: readonly MapEntry[]): RateLine[] =>
  card.rates.filter((l) => !mapping.find((m) => m.rate_capability === l.capability)?.billing_type);

// ---- Preview -------------------------------------------------------------------------------------------------------------

export type LineStatus = "applied" | "unit-mismatch" | "unmapped" | "conflict";

export interface PreviewLine {
  index: number;
  capability: string;
  cardUnit: string;
  billingType: string | null;
  billingUnit: string | null;
  method: MatchMethod | "none";
  confidence?: number;
  rationale?: string;
  status: LineStatus;
  /** Price per app unit once converted. Null unless status is "applied". */
  appPrice: number | null;
  note: string;
  seenInBilling: boolean;
}

export function buildPreview(card: RateCard, mapping: readonly MapEntry[], seen: readonly string[]): PreviewLine[] {
  const seenSet = new Set(seen);
  const counts = new Map<string, number>();
  for (const m of mapping) if (m.billing_type) counts.set(m.billing_type, (counts.get(m.billing_type) ?? 0) + 1);
  return card.rates.map((line, index) => {
    const m = mapping.find((x) => x.rate_capability === line.capability) ?? { rate_capability: line.capability, billing_type: null, method: "none" as const };
    const base = { index, capability: line.capability, cardUnit: line.unit_of_measure, method: m.method, ...(m.confidence !== undefined ? { confidence: m.confidence } : {}), ...(m.rationale ? { rationale: m.rationale } : {}) };
    if (!m.billing_type) return { ...base, billingType: null, billingUnit: null, status: "unmapped" as const, appPrice: null, note: "no billing capability chosen: stays at list price", seenInBilling: false };
    const billingUnit = unitOf(m.billing_type).unit;
    const seenInBilling = seenSet.has(m.billing_type);
    if ((counts.get(m.billing_type) ?? 0) > 1) return { ...base, billingType: m.billing_type, billingUnit, status: "conflict" as const, appPrice: null, note: "two card lines map to this capability: fix one", seenInBilling };
    const fit = unitFit(line.unit_of_measure, m.billing_type);
    if (!fit.ok) return { ...base, billingType: m.billing_type, billingUnit, status: "unit-mismatch" as const, appPrice: null, note: fit.note, seenInBilling };
    return { ...base, billingType: m.billing_type, billingUnit, status: "applied" as const, appPrice: line.price_per_unit * fit.scale, note: fit.note + (seenInBilling ? "" : "; not billed on this tenant in the last year"), seenInBilling };
  });
}

/** Contract price per billing type, from the lines that are applied. */
export function pricesFromPreview(lines: readonly PreviewLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) if (l.status === "applied" && l.billingType && l.appPrice !== null) out[l.billingType] = l.appPrice;
  return out;
}

/** Billing types named by the order form's "entitled without a rate" list, matched by the same normalization. */
export function entitledTypes(card: RateCard, candidates: readonly string[]): { types: string[]; unmatched: string[] } {
  const norm = new Map(candidates.map((t) => [normalizeName(t), t]));
  const types: string[] = [], unmatched: string[] = [];
  for (const c of card.entitled_without_rate_in_order_form?.capabilities ?? []) {
    const hit = norm.get(normalizeName(c)) ?? (candidates.includes(stripSaas(c)) ? stripSaas(c) : undefined);
    if (hit) types.push(hit); else unmatched.push(c);
  }
  return { types, unmatched };
}

// ---- Assist: prompt and defensive parser --------------------------------------------------------------------------------------

/** Capability names and units only. No prices, no customer name, no order form number. */
export function buildAssistPrompt(lines: readonly RateLine[], candidates: readonly string[]): string {
  const rate = lines.map((l) => `- "${l.capability}" (unit: ${l.unit_of_measure})`).join("\n");
  const bill = candidates.map((t) => `- "${t}" (unit: ${unitOf(t).unit})`).join("\n");
  return [
    "Match each rate card line to the Dynatrace billing capability it prices, if one exists.",
    "Rate card lines to match:", rate, "",
    "Billing capabilities (event.type) this tenant can emit:", bill, "",
    "Rules:",
    "1. billing_capability must be copied exactly from the list above, or null when no capability fits. Do not invent names.",
    "2. The unit of the card line must describe the same thing as the unit of the billing capability. Different units (log records vs GiB, spans vs GiB, GiB scanned vs data points) mean null.",
    "3. The operation must match: Ingest & Process, Retain and Query are different. Never map a Query line to an Ingest line, or the reverse.",
    '4. Lines named "Classic" (Custom Metrics Classic, Log Monitoring Classic, Custom Traces Classic, Custom Events Classic, Serverless Functions Classic) are the older licence model. Never map them to a Grail or DPS capability unless that capability\'s own name really corresponds to the same product.',
    "5. A billing capability that an earlier line already uses is not available again.",
    "6. Prefer null over a guess. If your confidence is below 0.6, answer null.",
    'Reply with strict JSON only, no prose: {"mappings":[{"rate_capability":"<line name>","billing_capability":"<name or null>","confidence":<0..1>,"rationale":"<one short sentence>"}]}',
  ].join("\n");
}

export interface AssistParse { mappings: MapEntry[]; rejected: { rate_capability: string; reason: string }[]; error?: string }

/** The first balanced {...} or [...] in the text, ignoring braces inside strings. */
function firstJson(text: string): string | null {
  const t = text.replace(/```[a-zA-Z]*\s*/g, "").replace(/```/g, "");
  const start = t.search(/[{[]/);
  if (start < 0) return null;
  const open = t[start], close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return t.slice(start, i + 1);
  }
  return null;
}

/**
 * Parse an Assist reply. Tolerates code fences and prose around the JSON. A suggestion whose billing name is not in
 * `validTypes`, or whose line name is not in `lineNames`, is rejected (never mapped). null billing names are kept as "no match".
 */
export function parseAssistResponse(text: string, validTypes: readonly string[], lineNames: readonly string[]): AssistParse {
  const out: AssistParse = { mappings: [], rejected: [] };
  const json = firstJson(text ?? "");
  if (!json) return { ...out, error: "the reply held no JSON" };
  let v: unknown;
  try { v = JSON.parse(json); } catch { return { ...out, error: "the reply held JSON that did not parse" }; }
  const list = Array.isArray(v) ? v : typeof v === "object" && v !== null && Array.isArray((v as { mappings?: unknown }).mappings) ? (v as { mappings: unknown[] }).mappings : null;
  if (!list) return { ...out, error: 'the reply had no "mappings" array' };
  const valid = new Set(validTypes), names = new Set(lineNames), done = new Set<string>();
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const o = item as Record<string, unknown>;
    const rc = typeof o.rate_capability === "string" ? o.rate_capability : "";
    if (!names.has(rc)) { out.rejected.push({ rate_capability: rc || "(missing)", reason: "not one of the lines asked about" }); continue; }
    if (done.has(rc)) { out.rejected.push({ rate_capability: rc, reason: "answered twice" }); continue; }
    done.add(rc);
    const bc = o.billing_capability ?? o.billing_type;
    if (bc === null || bc === undefined || bc === "") continue;
    if (typeof bc !== "string" || !valid.has(bc)) { out.rejected.push({ rate_capability: rc, reason: `${JSON.stringify(bc)} is not a billing capability this tenant can emit` }); continue; }
    let conf: number | undefined;
    if (typeof o.confidence === "number" && Number.isFinite(o.confidence)) conf = Math.min(1, Math.max(0, o.confidence > 1 && o.confidence <= 100 ? o.confidence / 100 : o.confidence));
    else if (typeof o.confidence === "string") conf = ({ high: 0.9, medium: 0.6, low: 0.3 } as Record<string, number>)[o.confidence.toLowerCase()];
    const rationale = typeof o.rationale === "string" ? o.rationale.slice(0, 240) : undefined;
    out.mappings.push({ rate_capability: rc, billing_type: bc, method: "assist", ...(conf !== undefined ? { confidence: conf } : {}), ...(rationale ? { rationale } : {}) });
  }
  return out;
}

// ---- Assist guard: the same rules, in code, after the model answers ----------------------------------------------------------------

/** Below this confidence (0..1) a suggestion is dropped. */
export const ASSIST_MIN_CONFIDENCE = 0.6;

export type OpKind = "ingest" | "query" | "retain";
/** Ingest & Process, Query or Retain(tion), read from a capability name. null when the name carries none. "Retain with Included Queries" is retain. */
export function opKind(name: string): OpKind | null {
  const n = name.toLowerCase();
  if (/\bretain\b|\bretention\b/.test(n)) return "retain";
  if (/\bingest\b/.test(n)) return "ingest";
  if (/\bquery\b|\bqueries\b/.test(n)) return "query";
  return null;
}

/**
 * Why a card line must NOT be priced as `billingType`, or null when nothing speaks against it. Pure.
 * `taken`: billing types already used by another line. `confidence` (0..1) is checked only when given.
 */
export function suspectMapping(line: RateLine, billingType: string, taken: ReadonlySet<string>, confidence?: number): string | null {
  if (confidence !== undefined && confidence < ASSIST_MIN_CONFIDENCE) return `confidence ${Math.round(confidence * 100)}% is below ${ASSIST_MIN_CONFIDENCE * 100}%`;
  if (taken.has(billingType)) return "that capability is already mapped by another line";
  if (/classic/i.test(line.capability) && !/classic/i.test(billingType)) return "a Classic line does not map to a non-Classic capability";
  const a = opKind(line.capability), b = opKind(billingType);
  if (a && b && a !== b) return `operation differs (${a} vs ${b})`;
  const fit = unitFit(line.unit_of_measure, billingType);
  if (!fit.ok) return fit.note;
  return null;
}

export interface GuardResult { kept: MapEntry[]; dropped: { rate_capability: string; billing_type: string; reason: string }[] }

/** Drop every Assist suggestion that breaks a rule. A suggestion with no confidence is dropped (prefer no suggestion to a guess). Pure. */
export function guardAssistMappings(mappings: readonly MapEntry[], lines: readonly RateLine[], taken: ReadonlySet<string> = new Set()): GuardResult {
  const byName = new Map(lines.map((l) => [l.capability, l]));
  const kept: MapEntry[] = [], dropped: GuardResult["dropped"] = [];
  const used = new Set(taken);
  // Higher confidence first, so when two lines want one capability the surer one keeps it.
  const order = [...mappings].sort((x, y) => (y.confidence ?? -1) - (x.confidence ?? -1));
  const keep = new Set<MapEntry>();
  for (const m of order) {
    const line = byName.get(m.rate_capability);
    if (!m.billing_type || !line) continue;
    const why = m.confidence === undefined ? "no confidence given" : suspectMapping(line, m.billing_type, used, m.confidence);
    if (why) dropped.push({ rate_capability: m.rate_capability, billing_type: m.billing_type, reason: why });
    else { keep.add(m); used.add(m.billing_type); }
  }
  for (const m of mappings) if (keep.has(m)) kept.push(m);
  return { kept, dropped };
}
