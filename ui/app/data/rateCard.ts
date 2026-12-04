// Customer rate card: the JSON shape, the strict validator, and the JSON Schema export. Pure: no SDK, no I/O.
// The same file is bundled into the app and into the dynaspend-rate-card skill (claude/skills/dynaspend-rate-card/), so both
// reject the same inputs with the same messages. Errors are addressed like "rates[3].price_per_unit: expected number".

export interface RateLine {
  category: string;
  capability: string;
  unit_quantity: number;
  unit_of_measure: string;
  price_per_block: number;
  price_per_unit: number;
}

export interface RateCard {
  customer: string;
  source: string;
  currency: string;
  contract_term: { start: string; end: string };
  minimum_annual_commitment: number;
  pricing_note?: string;
  rates: RateLine[];
  entitled_without_rate_in_order_form?: { note?: string; capabilities: string[] };
}

export interface CardIssue { path: string; message: string }
export interface CardResult { ok: boolean; card: RateCard | null; errors: CardIssue[]; warnings: CardIssue[] }

/** price_per_unit must equal price_per_block / unit_quantity within this relative tolerance (zero is allowed). */
export const PRICE_TOLERANCE = 0.005;

const TOP_KEYS = new Set(["customer", "source", "currency", "contract_term", "minimum_annual_commitment", "pricing_note", "rates", "entitled_without_rate_in_order_form"]);
const LINE_KEYS = new Set(["category", "capability", "unit_quantity", "unit_of_measure", "price_per_block", "price_per_unit"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date: "2026-02-31" is rejected. */
export const isIsoDate = (s: unknown): s is string => typeof s === "string" && DATE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Validate a parsed value against the rate card shape. Never throws. */
export function validateRateCardValue(raw: unknown): CardResult {
  const errors: CardIssue[] = [];
  const warnings: CardIssue[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  if (!isObj(raw)) return { ok: false, card: null, errors: [{ path: "$", message: "expected a JSON object" }], warnings };

  for (const k of Object.keys(raw)) if (!TOP_KEYS.has(k)) warnings.push({ path: k, message: "unknown property, ignored" });
  const str = (path: string, v: unknown, required = true): string => {
    if (v === undefined) { if (required) err(path, "required"); return ""; }
    if (typeof v !== "string") { err(path, "expected string"); return ""; }
    if (required && v.trim() === "") err(path, "must not be empty");
    return v;
  };
  const customer = str("customer", raw.customer);
  const source = str("source", raw.source);
  let currency = "";
  if (raw.currency === undefined) err("currency", "required");
  else if (typeof raw.currency !== "string") err("currency", "expected string");
  else if (!/^[A-Z]{3}$/.test(raw.currency)) err("currency", "expected a 3-letter upper-case currency code, for example USD");
  else currency = raw.currency;

  let term = { start: "", end: "" };
  if (raw.contract_term === undefined) err("contract_term", "required");
  else if (!isObj(raw.contract_term)) err("contract_term", "expected object with start and end");
  else {
    const t = raw.contract_term;
    let okS = false, okE = false;
    for (const k of ["start", "end"] as const) {
      const v = t[k];
      if (v === undefined) err(`contract_term.${k}`, "required");
      else if (typeof v !== "string") err(`contract_term.${k}`, "expected string (YYYY-MM-DD)");
      else if (!isIsoDate(v)) err(`contract_term.${k}`, "expected a real ISO date (YYYY-MM-DD)");
      else if (k === "start") { okS = true; term.start = v; } else { okE = true; term.end = v; }
    }
    if (okS && okE && Date.parse(term.start) >= Date.parse(term.end)) err("contract_term.end", "must be after contract_term.start");
    if (!okS || !okE) term = { start: term.start, end: term.end };
  }

  let mac = 0;
  if (raw.minimum_annual_commitment === undefined) err("minimum_annual_commitment", "required");
  else if (!isNum(raw.minimum_annual_commitment)) err("minimum_annual_commitment", "expected number");
  else if (raw.minimum_annual_commitment < 0) err("minimum_annual_commitment", "must be 0 or more");
  else mac = raw.minimum_annual_commitment;

  const note = raw.pricing_note === undefined ? undefined : str("pricing_note", raw.pricing_note, false);

  const rates: RateLine[] = [];
  const seen = new Map<string, number>();
  if (raw.rates === undefined) err("rates", "required");
  else if (!Array.isArray(raw.rates)) err("rates", "expected array");
  else {
    if (raw.rates.length === 0) err("rates", "must contain at least one rate");
    raw.rates.forEach((r: unknown, i: number) => {
      const p = `rates[${i}]`;
      if (!isObj(r)) { err(p, "expected object"); return; }
      for (const k of Object.keys(r)) if (!LINE_KEYS.has(k)) warnings.push({ path: `${p}.${k}`, message: "unknown property, ignored" });
      const before = errors.length;
      const category = str(`${p}.category`, r.category);
      const capability = str(`${p}.capability`, r.capability);
      const unit = str(`${p}.unit_of_measure`, r.unit_of_measure);
      const numField = (k: "unit_quantity" | "price_per_block" | "price_per_unit", positive: boolean): number => {
        const v = r[k];
        if (v === undefined) { err(`${p}.${k}`, "required"); return NaN; }
        if (!isNum(v)) { err(`${p}.${k}`, "expected number"); return NaN; }
        if (positive ? v <= 0 : v < 0) { err(`${p}.${k}`, positive ? "must be greater than 0" : "must be 0 or more"); return NaN; }
        return v;
      };
      const qty = numField("unit_quantity", true);
      const block = numField("price_per_block", false);
      const unitPrice = numField("price_per_unit", false);
      if ([qty, block, unitPrice].every(Number.isFinite)) {
        const expected = block / qty;
        const off = expected === 0 ? unitPrice !== 0 : Math.abs(unitPrice - expected) / expected > PRICE_TOLERANCE;
        if (off) err(`${p}.price_per_unit`, `does not match price_per_block / unit_quantity (${expected}) within ${PRICE_TOLERANCE * 100}%`);
      }
      if (capability) {
        const key = capability.trim().toLowerCase();
        const prev = seen.get(key);
        if (prev !== undefined) err(`${p}.capability`, `duplicate of rates[${prev}].capability`);
        else seen.set(key, i);
      }
      if (errors.length === before) rates.push({ category, capability, unit_quantity: qty, unit_of_measure: unit, price_per_block: block, price_per_unit: unitPrice });
    });
  }

  let entitled: RateCard["entitled_without_rate_in_order_form"];
  const e = raw.entitled_without_rate_in_order_form;
  if (e !== undefined) {
    if (!isObj(e)) err("entitled_without_rate_in_order_form", "expected object");
    else if (!Array.isArray(e.capabilities)) err("entitled_without_rate_in_order_form.capabilities", e.capabilities === undefined ? "required" : "expected array of strings");
    else {
      const caps: string[] = [];
      e.capabilities.forEach((c: unknown, i: number) => {
        if (typeof c !== "string" || c.trim() === "") err(`entitled_without_rate_in_order_form.capabilities[${i}]`, "expected non-empty string");
        else {
          caps.push(c);
          if (seen.has(c.trim().toLowerCase())) err(`entitled_without_rate_in_order_form.capabilities[${i}]`, `also has a rate at rates[${seen.get(c.trim().toLowerCase())}]`);
        }
      });
      const n = e.note === undefined ? undefined : str("entitled_without_rate_in_order_form.note", e.note, false);
      entitled = { ...(n !== undefined ? { note: n } : {}), capabilities: caps };
    }
  }

  if (errors.length) return { ok: false, card: null, errors, warnings };
  const card: RateCard = {
    customer, source, currency, contract_term: term, minimum_annual_commitment: mac,
    ...(note !== undefined ? { pricing_note: note } : {}), rates,
    ...(entitled ? { entitled_without_rate_in_order_form: entitled } : {}),
  };
  return { ok: true, card, errors, warnings };
}

/** Parse JSON text, then validate. A syntax error carries the position the parser reports. */
export function validateRateCardText(text: string): CardResult {
  let v: unknown;
  try { v = JSON.parse(text); } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return { ok: false, card: null, errors: [{ path: "$", message: `not valid JSON: ${m}` }], warnings: [] };
  }
  return validateRateCardValue(v);
}

export const formatIssue = (i: CardIssue): string => `${i.path}: ${i.message}`;
