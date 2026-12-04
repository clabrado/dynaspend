// Customer rate card: the JSON shape, the strict validator, and the JSON Schema export. Pure: no SDK, no I/O.
// The same file is bundled into the app and into the dynaspend-rate-card skill (claude/skills/dynaspend-rate-card/), so both
// reject the same inputs with the same messages. Errors are addressed like "rates[3].price_per_unit: expected number".

export interface RateLine {
  /** "" when the card has none (null or missing in the file). */
  category: string;
  capability: string;
  unit_quantity: number;
  unit_of_measure: string;
  price_per_block: number;
  price_per_unit: number;
  /** Which order form file the rate came from (dps-rate-card output). Display only. */
  source_file?: string;
}

/** One order form behind the card (dps-rate-card output). Display only. */
export interface CardSource { file: string; order?: string; order_type?: string; order_effective?: string; rate_rows?: number }

export interface RateCard {
  customer: string;
  /** Given "source", or derived from sources[] ("Order Form <file> (order <n>, <type>, effective <date>)", joined with "; "). */
  source: string;
  sources?: CardSource[];
  currency: string;
  /** null when the card states no term (dps-rate-card text-paste output): the app then uses the calendar year for the commit forecast. */
  contract_term: { start: string; end: string } | null;
  minimum_annual_commitment: number;
  pricing_note?: string;
  rates: RateLine[];
  entitled_without_rate_in_order_form?: { note?: string; capabilities: string[] };
}

export interface CardIssue { path: string; message: string }
export interface CardResult { ok: boolean; card: RateCard | null; errors: CardIssue[]; warnings: CardIssue[] }

/** price_per_unit must equal price_per_block / unit_quantity within this relative tolerance (zero is allowed). */
export const PRICE_TOLERANCE = 0.005;

// Two input shapes are accepted and normalized to RateCard: the original order form shape, and the dps-rate-card skill output, which adds
// salesforce_account_id, generated, sources[], a dynaspend{} settings block and rates[].source_file, has no "source" string, and writes
// entitled_without_rate_in_order_form as a plain array of billing type names. Those known extras are accepted and ignored for the math
// (origin and a null salesforce_account_id / minimum_annual_commitment, written when the input was a file, are accepted too.)
// (dynaspend{} is only compared with the card and warned about). Any other unknown field is a warning, not an error.
const TOP_KEYS = new Set(["salesforce_account_id", "generated", "origin", "sources", "dynaspend", "customer", "source", "currency", "contract_term", "minimum_annual_commitment", "pricing_note", "rates", "entitled_without_rate_in_order_form"]);
const LINE_KEYS = new Set(["source_file", "category", "capability", "unit_quantity", "unit_of_measure", "price_per_block", "price_per_unit"]);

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
  let source = raw.source === undefined ? "" : str("source", raw.source);
  const sources: CardSource[] = [];
  if (raw.sources !== undefined) {
    if (!Array.isArray(raw.sources)) err("sources", "expected array");
    else raw.sources.forEach((s: unknown, i: number) => {
      const p = `sources[${i}]`;
      if (!isObj(s)) { err(p, "expected object"); return; }
      if (typeof s.file !== "string" || s.file.trim() === "") { err(`${p}.file`, s.file === undefined ? "required" : "expected non-empty string"); return; }
      const o: CardSource = { file: s.file };
      for (const k of ["order", "order_type", "order_effective"] as const) if (typeof s[k] === "string") o[k] = s[k];
      if (isNum(s.rate_rows)) o.rate_rows = s.rate_rows;
      sources.push(o);
    });
  }
  if (raw.source === undefined) {
    if (sources.length) source = sources.map((s) => `Order Form ${s.file}${s.order || s.order_type || s.order_effective ? ` (${[s.order ? `order ${s.order}` : "", s.order_type ?? "", s.order_effective ? `effective ${s.order_effective}` : ""].filter(Boolean).join(", ")})` : ""}`).join("; ");
    else if (raw.sources === undefined) err("source", "required (or sources[])");
  }
  let currency = "";
  if (raw.currency === undefined) err("currency", "required");
  else if (typeof raw.currency !== "string") err("currency", "expected string");
  else if (!/^[A-Z]{3}$/.test(raw.currency)) err("currency", "expected a 3-letter upper-case currency code, for example USD");
  else currency = raw.currency;

  // contract_term: missing, null, or both bounds null/missing = no term (accepted). Exactly one bound given is an error.
  let term: { start: string; end: string } | null = null;
  const t0 = raw.contract_term;
  if (t0 === undefined || t0 === null) term = null;
  else if (!isObj(t0)) err("contract_term", "expected object with start and end, or null");
  else {
    const given = (["start", "end"] as const).filter((k) => t0[k] !== undefined && t0[k] !== null);
    if (given.length === 1) err("contract_term", `only ${given[0]} is given: give both start and end, or neither (null)`);
    else if (given.length === 2) {
      let okS = false, okE = false;
      const tt = { start: "", end: "" };
      for (const k of ["start", "end"] as const) {
        const v = t0[k];
        if (typeof v !== "string") err(`contract_term.${k}`, "expected string (YYYY-MM-DD)");
        else if (!isIsoDate(v)) err(`contract_term.${k}`, "expected a real ISO date (YYYY-MM-DD)");
        else { tt[k] = v; if (k === "start") okS = true; else okE = true; }
      }
      if (okS && okE) {
        if (Date.parse(tt.start) >= Date.parse(tt.end)) err("contract_term.end", "must be after contract_term.start");
        else term = tt;
      }
    }
  }

  let mac = 0;
  if (raw.minimum_annual_commitment === null || raw.minimum_annual_commitment === undefined) warnings.push({ path: "minimum_annual_commitment", message: `${raw.minimum_annual_commitment === null ? "null" : "missing"} (the order form states no commit): the commit from Settings is used` });
  else if (!isNum(raw.minimum_annual_commitment)) err("minimum_annual_commitment", "expected number");
  else if (raw.minimum_annual_commitment < 0) err("minimum_annual_commitment", "must be 0 or more");
  else mac = raw.minimum_annual_commitment;

  if (term === null && !errors.some((e) => e.path.startsWith("contract_term"))) warnings.push({ path: "contract_term", message: "no contract term on the card: the commit forecast uses the calendar year" });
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
      let category = "";
      if (r.category !== undefined && r.category !== null) category = str(`${p}.category`, r.category, false);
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
      if (r.source_file !== undefined && typeof r.source_file !== "string") err(`${p}.source_file`, "expected string");
      if (errors.length === before) rates.push({ category, capability, unit_quantity: qty, unit_of_measure: unit, price_per_block: block, price_per_unit: unitPrice, ...(typeof r.source_file === "string" ? { source_file: r.source_file } : {}) });
    });
  }

  let entitled: RateCard["entitled_without_rate_in_order_form"];
  const e0 = raw.entitled_without_rate_in_order_form;
  const e = Array.isArray(e0) ? { capabilities: e0 as unknown[] } : e0;
  if (e !== undefined) {
    if (!isObj(e)) err("entitled_without_rate_in_order_form", "expected object or array of names");
    else if (!Array.isArray(e.capabilities)) err("entitled_without_rate_in_order_form.capabilities", e.capabilities === undefined ? "required" : "expected array of strings");
    else {
      const caps: string[] = [];
      e.capabilities.forEach((c: unknown, i: number) => {
        if (typeof c !== "string" || c.trim() === "") err(`entitled_without_rate_in_order_form${Array.isArray(e0) ? "" : ".capabilities"}[${i}]`, "expected non-empty string");
        else {
          caps.push(c);
          const hit = seen.get(c.trim().toLowerCase()) ?? seen.get(`${c.trim().toLowerCase()} - saas`);
          if (hit !== undefined) err(`entitled_without_rate_in_order_form${Array.isArray(e0) ? "" : ".capabilities"}[${i}]`, `also has a rate at rates[${hit}]`);
        }
      });
      const n = e.note === undefined ? undefined : str("entitled_without_rate_in_order_form.note", e.note, false);
      entitled = { ...(n !== undefined ? { note: n } : {}), capabilities: caps };
    }
  }

  if (raw.dynaspend !== undefined) {
    const d = raw.dynaspend;
    if (!isObj(d)) warnings.push({ path: "dynaspend", message: "expected object, ignored" });
    else {
      const dis = (k: string, a: unknown, b: unknown) => { if (a !== undefined && a !== null && b !== "" && a !== b) warnings.push({ path: `dynaspend.${k}`, message: `${JSON.stringify(a)} differs from the card (${JSON.stringify(b)}); the card's rates[] are used, this block is ignored` }); };
      dis("commitAmount", d.commitAmount, raw.minimum_annual_commitment);
      dis("currency", d.currency, currency);
      dis("termStart", d.termStart, term?.start ?? "");
      dis("termEnd", d.termEnd, term?.end ?? "");
    }
  }
  if (errors.length) return { ok: false, card: null, errors, warnings };
  const card: RateCard = {
    customer, source, ...(sources.length ? { sources } : {}), currency, contract_term: term, minimum_annual_commitment: mac,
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
