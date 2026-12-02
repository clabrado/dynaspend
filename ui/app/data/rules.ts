// Ingest enrichment rules (builtin:ingest.enrichment.config), read through the settings API, evaluated here so the
// ledger can say which rule produced a value. Only CUSTOM rules (a fixed value plus a condition) are evaluated.
// Rules that extract a value with a pattern (HOST_PROCESS_PROPERTY) are listed but not evaluated.
import { str } from "./format";

export interface EnrichmentRule {
  objectId: string;
  type: string;
  target: string;
  /** The value a CUSTOM rule writes, or the source field of an extraction rule. */
  value: string;
  condition: string;
}

/** Short, stable label for a rule: its value and the tail of its object id. */
export const ruleLabel = (r: EnrichmentRule): string => `${r.value} (rule …${r.objectId.slice(-6)})`;

/** DQL glob: "*" matches any run of characters. Case-insensitive, like matchesValue. */
export function globMatch(pattern: string, value: string): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i");
  return re.test(value);
}

type Term = { field: string; pattern: string; negate: boolean };
type Parsed = Term[][]; // OR of ANDs

const TERM = /^\s*(not\s+)?matchesValue\(\s*([A-Za-z0-9_.]+)\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)\s*$/i;

/** Splits on a keyword outside double quotes. */
function splitOutsideQuotes(text: string, word: "or" | "and"): string[] {
  const out: string[] = [];
  let cur = "", inQ = false;
  const re = new RegExp(`^\\s${word}\\s`, "i");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && inQ) { cur += ch + (text[i + 1] ?? ""); i++; continue; }
    if (ch === '"') inQ = !inQ;
    if (!inQ && ch === " " && re.test(text.slice(i, i + word.length + 2))) { out.push(cur); cur = ""; i += word.length + 1; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** Parses "matchesValue(a, \"x\") or matchesValue(b, \"y\") and ...". Null when the text uses anything else. */
export function parseCondition(condition: string): Parsed | null {
  if (!condition.trim()) return null;
  const groups: Parsed = [];
  for (const orPart of splitOutsideQuotes(condition, "or")) {
    const terms: Term[] = [];
    for (const andPart of splitOutsideQuotes(orPart, "and")) {
      const m = TERM.exec(andPart);
      if (!m) return null;
      terms.push({ negate: Boolean(m[1]), field: m[2], pattern: m[3].replace(/\\(.)/g, "$1") });
    }
    groups.push(terms);
  }
  return groups;
}

export type Attrs = Record<string, string | undefined>;

export function conditionMatches(condition: string, attrs: Attrs): boolean | null {
  const p = parseCondition(condition);
  if (!p) return null;
  return p.some((all) => all.every((t) => {
    const v = attrs[t.field];
    const hit = v !== undefined && v !== "" && globMatch(t.pattern, v);
    return t.negate ? !hit : hit;
  }));
}

/** Rules in the shape the settings API returns them. Anything malformed is dropped. */
export function parseRules(objects: readonly unknown[]): EnrichmentRule[] {
  const out: EnrichmentRule[] = [];
  for (const o of objects) {
    if (!o || typeof o !== "object") continue;
    const obj = o as { objectId?: unknown; value?: unknown };
    const v = obj.value;
    if (!v || typeof v !== "object") continue;
    const val = v as Record<string, unknown>;
    const target = str(val.target), type = str(val.type);
    if (!target || !type) continue;
    out.push({ objectId: str(obj.objectId), type, target, value: str(val.valueSource), condition: str(val.condition) });
  }
  return out;
}

/** Custom rules that write one target field. */
export const rulesForTarget = (rules: readonly EnrichmentRule[], target: string): EnrichmentRule[] =>
  rules.filter((r) => r.type === "CUSTOM" && r.target === target);
