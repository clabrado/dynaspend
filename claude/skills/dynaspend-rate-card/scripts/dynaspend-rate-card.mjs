#!/usr/bin/env node

// scripts/ratecard-cli.ts
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

// ui/app/data/rateCard.ts
var PRICE_TOLERANCE = 5e-3;
var TOP_KEYS = /* @__PURE__ */ new Set(["salesforce_account_id", "generated", "origin", "sources", "dynaspend", "customer", "source", "currency", "contract_term", "minimum_annual_commitment", "pricing_note", "rates", "entitled_without_rate_in_order_form"]);
var LINE_KEYS = /* @__PURE__ */ new Set(["source_file", "category", "capability", "unit_quantity", "unit_of_measure", "price_per_block", "price_per_unit"]);
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isNum = (v) => typeof v === "number" && Number.isFinite(v);
var DATE = /^\d{4}-\d{2}-\d{2}$/;
var isIsoDate = (s) => typeof s === "string" && DATE.test(s) && (/* @__PURE__ */ new Date(`${s}T00:00:00Z`)).toISOString().slice(0, 10) === s;
function validateRateCardValue(raw) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  if (!isObj(raw)) return { ok: false, card: null, errors: [{ path: "$", message: "expected a JSON object" }], warnings };
  for (const k of Object.keys(raw)) if (!TOP_KEYS.has(k)) warnings.push({ path: k, message: "unknown property, ignored" });
  const str = (path, v, required = true) => {
    if (v === void 0) {
      if (required) err(path, "required");
      return "";
    }
    if (typeof v !== "string") {
      err(path, "expected string");
      return "";
    }
    if (required && v.trim() === "") err(path, "must not be empty");
    return v;
  };
  const customer = str("customer", raw.customer);
  let source = raw.source === void 0 ? "" : str("source", raw.source);
  const sources = [];
  if (raw.sources !== void 0) {
    if (!Array.isArray(raw.sources)) err("sources", "expected array");
    else raw.sources.forEach((s, i) => {
      const p = `sources[${i}]`;
      if (!isObj(s)) {
        err(p, "expected object");
        return;
      }
      if (typeof s.file !== "string" || s.file.trim() === "") {
        err(`${p}.file`, s.file === void 0 ? "required" : "expected non-empty string");
        return;
      }
      const o = { file: s.file };
      for (const k of ["order", "order_type", "order_effective"]) if (typeof s[k] === "string") o[k] = s[k];
      if (isNum(s.rate_rows)) o.rate_rows = s.rate_rows;
      sources.push(o);
    });
  }
  if (raw.source === void 0) {
    if (sources.length) source = sources.map((s) => `Order Form ${s.file}${s.order || s.order_type || s.order_effective ? ` (${[s.order ? `order ${s.order}` : "", s.order_type ?? "", s.order_effective ? `effective ${s.order_effective}` : ""].filter(Boolean).join(", ")})` : ""}`).join("; ");
    else if (raw.sources === void 0) err("source", "required (or sources[])");
  }
  let currency = "";
  if (raw.currency === void 0) err("currency", "required");
  else if (typeof raw.currency !== "string") err("currency", "expected string");
  else if (!/^[A-Z]{3}$/.test(raw.currency)) err("currency", "expected a 3-letter upper-case currency code, for example USD");
  else currency = raw.currency;
  let term = null;
  const t0 = raw.contract_term;
  if (t0 === void 0 || t0 === null) term = null;
  else if (!isObj(t0)) err("contract_term", "expected object with start and end, or null");
  else {
    const given = ["start", "end"].filter((k) => t0[k] !== void 0 && t0[k] !== null);
    if (given.length === 1) err("contract_term", `only ${given[0]} is given: give both start and end, or neither (null)`);
    else if (given.length === 2) {
      let okS = false, okE = false;
      const tt = { start: "", end: "" };
      for (const k of ["start", "end"]) {
        const v = t0[k];
        if (typeof v !== "string") err(`contract_term.${k}`, "expected string (YYYY-MM-DD)");
        else if (!isIsoDate(v)) err(`contract_term.${k}`, "expected a real ISO date (YYYY-MM-DD)");
        else {
          tt[k] = v;
          if (k === "start") okS = true;
          else okE = true;
        }
      }
      if (okS && okE) {
        if (Date.parse(tt.start) >= Date.parse(tt.end)) err("contract_term.end", "must be after contract_term.start");
        else term = tt;
      }
    }
  }
  let mac = 0;
  if (raw.minimum_annual_commitment === null || raw.minimum_annual_commitment === void 0) warnings.push({ path: "minimum_annual_commitment", message: `${raw.minimum_annual_commitment === null ? "null" : "missing"} (the order form states no commit): the commit from Settings is used` });
  else if (!isNum(raw.minimum_annual_commitment)) err("minimum_annual_commitment", "expected number");
  else if (raw.minimum_annual_commitment < 0) err("minimum_annual_commitment", "must be 0 or more");
  else mac = raw.minimum_annual_commitment;
  if (term === null && !errors.some((e2) => e2.path.startsWith("contract_term"))) warnings.push({ path: "contract_term", message: "no contract term on the card: the commit forecast uses the calendar year" });
  const note = raw.pricing_note === void 0 ? void 0 : str("pricing_note", raw.pricing_note, false);
  const rates = [];
  const seen = /* @__PURE__ */ new Map();
  if (raw.rates === void 0) err("rates", "required");
  else if (!Array.isArray(raw.rates)) err("rates", "expected array");
  else {
    if (raw.rates.length === 0) err("rates", "must contain at least one rate");
    raw.rates.forEach((r, i) => {
      const p = `rates[${i}]`;
      if (!isObj(r)) {
        err(p, "expected object");
        return;
      }
      for (const k of Object.keys(r)) if (!LINE_KEYS.has(k)) warnings.push({ path: `${p}.${k}`, message: "unknown property, ignored" });
      const before = errors.length;
      let category = "";
      if (r.category !== void 0 && r.category !== null) category = str(`${p}.category`, r.category, false);
      const capability = str(`${p}.capability`, r.capability);
      const unit = str(`${p}.unit_of_measure`, r.unit_of_measure);
      const numField = (k, positive) => {
        const v = r[k];
        if (v === void 0) {
          err(`${p}.${k}`, "required");
          return NaN;
        }
        if (!isNum(v)) {
          err(`${p}.${k}`, "expected number");
          return NaN;
        }
        if (positive ? v <= 0 : v < 0) {
          err(`${p}.${k}`, positive ? "must be greater than 0" : "must be 0 or more");
          return NaN;
        }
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
        if (prev !== void 0) err(`${p}.capability`, `duplicate of rates[${prev}].capability`);
        else seen.set(key, i);
      }
      if (r.source_file !== void 0 && typeof r.source_file !== "string") err(`${p}.source_file`, "expected string");
      if (errors.length === before) rates.push({ category, capability, unit_quantity: qty, unit_of_measure: unit, price_per_block: block, price_per_unit: unitPrice, ...typeof r.source_file === "string" ? { source_file: r.source_file } : {} });
    });
  }
  let entitled;
  const e0 = raw.entitled_without_rate_in_order_form;
  const e = Array.isArray(e0) ? { capabilities: e0 } : e0;
  if (e !== void 0) {
    if (!isObj(e)) err("entitled_without_rate_in_order_form", "expected object or array of names");
    else if (!Array.isArray(e.capabilities)) err("entitled_without_rate_in_order_form.capabilities", e.capabilities === void 0 ? "required" : "expected array of strings");
    else {
      const caps = [];
      e.capabilities.forEach((c, i) => {
        if (typeof c !== "string" || c.trim() === "") err(`entitled_without_rate_in_order_form${Array.isArray(e0) ? "" : ".capabilities"}[${i}]`, "expected non-empty string");
        else {
          caps.push(c);
          const hit = seen.get(c.trim().toLowerCase()) ?? seen.get(`${c.trim().toLowerCase()} - saas`);
          if (hit !== void 0) err(`entitled_without_rate_in_order_form${Array.isArray(e0) ? "" : ".capabilities"}[${i}]`, `also has a rate at rates[${hit}]`);
        }
      });
      const n = e.note === void 0 ? void 0 : str("entitled_without_rate_in_order_form.note", e.note, false);
      entitled = { ...n !== void 0 ? { note: n } : {}, capabilities: caps };
    }
  }
  if (raw.dynaspend !== void 0) {
    const d = raw.dynaspend;
    if (!isObj(d)) warnings.push({ path: "dynaspend", message: "expected object, ignored" });
    else {
      const dis = (k, a, b) => {
        if (a !== void 0 && a !== null && b !== "" && a !== b) warnings.push({ path: `dynaspend.${k}`, message: `${JSON.stringify(a)} differs from the card (${JSON.stringify(b)}); the card's rates[] are used, this block is ignored` });
      };
      dis("commitAmount", d.commitAmount, raw.minimum_annual_commitment);
      dis("currency", d.currency, currency);
      dis("termStart", d.termStart, term?.start ?? "");
      dis("termEnd", d.termEnd, term?.end ?? "");
    }
  }
  if (errors.length) return { ok: false, card: null, errors, warnings };
  const card = {
    customer,
    source,
    ...sources.length ? { sources } : {},
    currency,
    contract_term: term,
    minimum_annual_commitment: mac,
    ...note !== void 0 ? { pricing_note: note } : {},
    rates,
    ...entitled ? { entitled_without_rate_in_order_form: entitled } : {}
  };
  return { ok: true, card, errors, warnings };
}
function validateRateCardText(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return { ok: false, card: null, errors: [{ path: "$", message: `not valid JSON: ${m}` }], warnings: [] };
  }
  return validateRateCardValue(v);
}
var formatIssue = (i) => `${i.path}: ${i.message}`;

// ui/app/data/rates.ts
var GIB = 1073741824;
var GIB_DAY = 25769803776;
var R = (type, unit, divisor, factor, base) => ({ type, unit, divisor, factor, base });
var LIST_PRICE_ITEMS = [
  R("Full-Stack Monitoring", "GiB-hours", 1, 1e3, 1e5),
  R("Infrastructure Monitoring", "host-hours", 1, 4e3, 1e5),
  R("Foundation & Discovery", "host-hours", 1, 1e3, 1e5),
  R("Mainframe Monitoring", "MSU-hours", 1, 1e3, 1e4),
  R("Code Monitoring", "container-hours", 1, 500, 1e5),
  R("Kubernetes Platform Monitoring", "pod-hours", 1, 200, 1e5),
  R("Log Management & Analytics - Ingest & Process", "GiB", GIB, 2e3, 1e4),
  R("Log Management & Analytics - Query", "GiB scanned", GIB, 3500, 1e6),
  R("Log Management & Analytics - Retain", "GiB-days", GIB_DAY, 700, 1e6),
  R("Log Management & Analytics - Retain with Included Queries", "GiB-days", GIB_DAY, 2e4, 1e6),
  R("Traces - Ingest & Process", "GiB", GIB, 2e3, 1e4),
  R("Traces - Query", "GiB scanned", GIB, 3500, 1e6),
  R("Traces - Retain", "GiB-days", GIB_DAY, 700, 1e6),
  R("Metrics - Ingest & Process", "data points", 1, 150, 1e8),
  R("Metrics - Retain", "GiB-days", GIB_DAY, 700, 1e6),
  R("Events - Ingest & Process", "GiB", GIB, 2e3, 1e4),
  R("Events - Query", "GiB scanned", GIB, 3500, 1e6),
  R("Events - Retain", "GiB-days", GIB_DAY, 700, 1e6),
  R("Files - Ingest & Process", "GiB", GIB, 2e3, 1e4),
  R("Files - Query", "GiB scanned", GIB, 3500, 1e6),
  R("Files - Retain", "GiB-days", GIB_DAY, 700, 1e6),
  R("Real User Monitoring", "sessions", 1, 225, 1e5),
  R("Real User Monitoring with Session Replay", "replay captures", 1, 450, 1e5),
  R("Real User Monitoring Property", "properties/session", 1, 10, 1e5),
  R("Browser Monitor or Clickpath", "synthetic actions", 1, 450, 1e5),
  R("HTTP Monitor", "synthetic requests", 1, 100, 1e5),
  R("Third-Party Synthetic API Ingestion", "synthetic results", 1, 100, 1e5),
  R("Runtime Application Protection", "GiB-hours", 1, 225, 1e5),
  R("Runtime Vulnerability Analytics", "GiB-hours", 1, 225, 1e5),
  R("Security Posture Management", "host-hours", 1, 700, 1e5),
  R("Automation Workflow", "workflow-hours", 1, 300, 1e4),
  R("AppEngine Functions - Small", "invocations", 1, 1e3, 1e6),
  R("AI Function Standard Call", "invocations", 1, 1e3, 1e6),
  R("AI Units", "units", 1, 1e3, 1e4),
  R("Data Egress", "GiB", GIB, 1500, 1e4),
  R("Database Monitoring", "database-instance-hours", 1, 1100, 1e4)
];
var UNPRICED_UNITS = {
  "Digital Experience Monitoring - Query": { unit: "GiB scanned", divisor: GIB },
  "Digital Experience Monitoring - Retain": { unit: "GiB-days", divisor: GIB_DAY }
};
var KNOWN_TYPES = [...LIST_PRICE_ITEMS.map((i) => i.type), ...Object.keys(UNPRICED_UNITS)].filter((t) => !/^Files - /.test(t));
var BY_TYPE = new Map(LIST_PRICE_ITEMS.map((i) => [i.type, i]));
function capabilityOf(eventType) {
  if (eventType === "Files - Ingest & Process") return "Events - Ingest & Process";
  if (eventType === "Files - Query") return "Events - Query";
  if (eventType === "Files - Retain") return "Events - Retain";
  return eventType;
}
function unitOf(eventType) {
  const i = BY_TYPE.get(eventType);
  if (i) return { unit: i.unit, divisor: i.divisor };
  const u = UNPRICED_UNITS[eventType];
  if (u) return u;
  if (/Retain( with Included Queries)?$/.test(eventType)) return { unit: "GiB-days", divisor: GIB_DAY };
  if (/- Query$/.test(eventType)) return { unit: "GiB scanned", divisor: GIB };
  if (/- Ingest & Process$/.test(eventType)) return { unit: "GiB", divisor: GIB };
  return { unit: "units", divisor: 1 };
}
var defaultRates = () => Object.fromEntries(LIST_PRICE_ITEMS.map((i) => [i.type, i.factor / i.base]));
function rateFor(rates, eventType) {
  const v = rates[capabilityOf(eventType)] ?? rates[eventType];
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}
var nativeUnits = (eventType, raw) => raw / unitOf(eventType).divisor;
function costOf(rates, eventType, raw) {
  const r = rateFor(rates, eventType);
  return r === null ? null : nativeUnits(eventType, raw) * r;
}

// ui/app/data/rateMatch.ts
var stripSaas = (s) => s.replace(/\s+-\s+SaaS\s*$/i, "").trim();
function normalizeName(s) {
  return stripSaas(s).toLowerCase().replace(/\s*(\bwith\b|\band\b|&)\s+insights\b/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}
var ALIASES = {
  "browser monitor clickpath": "Browser Monitor or Clickpath",
  "log management and analytics retain with included query": "Log Management & Analytics - Retain with Included Queries"
};
var U = (kind, per = 1) => ({ kind, per });
var UNIT_ALIASES = {
  "gib-hours": U("gib-hours"),
  "gibibyte-hours": U("gib-hours"),
  "memory-gibibyte-hours": U("gib-hours"),
  "memory gibibyte hours": U("gib-hours"),
  "host-hours": U("host-hours"),
  "host hours": U("host-hours"),
  "msu-hours": U("msu-hours"),
  "pod-hours": U("pod-hours"),
  "container-hours": U("container-hours"),
  sessions: U("sessions"),
  "replay captures": U("replay"),
  "session replay captures": U("replay"),
  "session replays": U("replay"),
  "properties/session": U("property-sessions"),
  "property-sessions": U("property-sessions"),
  "property sessions": U("property-sessions"),
  "synthetic actions": U("synthetic-actions"),
  "synthetic requests": U("synthetic-requests"),
  "synthetic results": U("synthetic-results"),
  "third-party synthetic results": U("synthetic-results"),
  "data points": U("data-points"),
  "metric data points": U("data-points"),
  "gib-days": U("gib-days"),
  "gibibyte-days": U("gib-days"),
  "gib days": U("gib-days"),
  "gib scanned": U("gib-scanned"),
  "gibibytes-scanned": U("gib-scanned"),
  "gibibytes scanned": U("gib-scanned"),
  gib: U("gib"),
  gibibytes: U("gib"),
  gibibyte: U("gib"),
  mebibytes: U("gib", 1 / 1024),
  tebibytes: U("gib", 1024),
  "workflow-hours": U("workflow-hours"),
  invocations: U("invocations"),
  units: U("units"),
  "database-instance-hours": U("database-instance-hours")
};
var unitKind = (u) => UNIT_ALIASES[u.trim().toLowerCase()] ?? null;
function unitFit(cardUnit, type) {
  const app = unitOf(type).unit;
  const a = unitKind(app), c = unitKind(cardUnit);
  if (!c) return { ok: false, note: `card unit "${cardUnit}" is not a unit the app knows` };
  if (!a) return { ok: false, note: `billing unit "${app}" has no known equivalent` };
  if (a.kind !== c.kind) return { ok: false, note: `card unit "${cardUnit}" does not match the billing unit "${app}"` };
  const scale = a.per / c.per;
  return { ok: true, scale, note: scale === 1 ? `${cardUnit} = ${app}` : `${cardUnit} converted to ${app} (x${scale})` };
}
var candidateTypes = (seen) => [.../* @__PURE__ */ new Set([...KNOWN_TYPES, ...seen.filter((t) => !/^Files - /.test(t))])].sort((a, b) => a.localeCompare(b));
function matchDeterministic(card, candidates) {
  const byNorm = /* @__PURE__ */ new Map();
  for (const t of candidates) {
    const n = normalizeName(t);
    byNorm.set(n, [...byNorm.get(n) ?? [], t]);
  }
  const taken = /* @__PURE__ */ new Set();
  const out = [];
  for (const line of card.rates) {
    const stripped = stripSaas(line.capability);
    let entry = { rate_capability: line.capability, billing_type: null, method: "none" };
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
var unmatchedLines = (card, mapping) => card.rates.filter((l) => !mapping.find((m) => m.rate_capability === l.capability)?.billing_type);
function buildPreview(card, mapping, seen) {
  const seenSet = new Set(seen);
  const counts = /* @__PURE__ */ new Map();
  for (const m of mapping) if (m.billing_type) counts.set(m.billing_type, (counts.get(m.billing_type) ?? 0) + 1);
  return card.rates.map((line, index) => {
    const m = mapping.find((x) => x.rate_capability === line.capability) ?? { rate_capability: line.capability, billing_type: null, method: "none" };
    const base = { index, capability: line.capability, cardUnit: line.unit_of_measure, method: m.method, ...m.confidence !== void 0 ? { confidence: m.confidence } : {}, ...m.rationale ? { rationale: m.rationale } : {} };
    if (!m.billing_type) return { ...base, billingType: null, billingUnit: null, status: "unmapped", appPrice: null, note: "no billing capability chosen: stays at list price", seenInBilling: false };
    const billingUnit = unitOf(m.billing_type).unit;
    const seenInBilling = seenSet.has(m.billing_type);
    if ((counts.get(m.billing_type) ?? 0) > 1) return { ...base, billingType: m.billing_type, billingUnit, status: "conflict", appPrice: null, note: "two card lines map to this capability: fix one", seenInBilling };
    const fit = unitFit(line.unit_of_measure, m.billing_type);
    if (!fit.ok) return { ...base, billingType: m.billing_type, billingUnit, status: "unit-mismatch", appPrice: null, note: fit.note, seenInBilling };
    return { ...base, billingType: m.billing_type, billingUnit, status: "applied", appPrice: line.price_per_unit * fit.scale, note: fit.note + (seenInBilling ? "" : "; not billed on this tenant in the last year"), seenInBilling };
  });
}
function pricesFromPreview(lines) {
  const out = {};
  for (const l of lines) if (l.status === "applied" && l.billingType && l.appPrice !== null) out[l.billingType] = l.appPrice;
  return out;
}
function entitledTypes(card, candidates) {
  const norm = new Map(candidates.map((t) => [normalizeName(t), t]));
  const types = [], unmatched = [];
  for (const c of card.entitled_without_rate_in_order_form?.capabilities ?? []) {
    const hit = norm.get(normalizeName(c)) ?? (candidates.includes(stripSaas(c)) ? stripSaas(c) : void 0);
    if (hit) types.push(hit);
    else unmatched.push(c);
  }
  return { types, unmatched };
}
var ASSIST_MIN_CONFIDENCE = 0.6;
function opKind(name) {
  const n = name.toLowerCase();
  if (/\bretain\b|\bretention\b/.test(n)) return "retain";
  if (/\bingest\b/.test(n)) return "ingest";
  if (/\bquery\b|\bqueries\b/.test(n)) return "query";
  return null;
}
function suspectMapping(line, billingType, taken, confidence) {
  if (confidence !== void 0 && confidence < ASSIST_MIN_CONFIDENCE) return `confidence ${Math.round(confidence * 100)}% is below ${ASSIST_MIN_CONFIDENCE * 100}%`;
  if (taken.has(billingType)) return "that capability is already mapped by another line";
  if (/classic/i.test(line.capability) && !/classic/i.test(billingType)) return "a Classic line does not map to a non-Classic capability";
  const a = opKind(line.capability), b = opKind(billingType);
  if (a && b && a !== b) return `operation differs (${a} vs ${b})`;
  const fit = unitFit(line.unit_of_measure, billingType);
  if (!fit.ok) return fit.note;
  return null;
}

// ui/app/data/rateApply.ts
function parseActiveCard(text) {
  if (!text) return null;
  try {
    const o = JSON.parse(text);
    if (!o || o.version !== 1) return null;
    const v = validateRateCardValue(o.card);
    if (!v.ok || !v.card || !Array.isArray(o.mapping)) return null;
    const mapping = [];
    for (const m of o.mapping) {
      const e = m;
      if (typeof e?.rate_capability !== "string") continue;
      mapping.push({ rate_capability: e.rate_capability, billing_type: typeof e.billing_type === "string" ? e.billing_type : null, method: typeof e.method === "string" ? e.method : "manual", ...typeof e.confidence === "number" ? { confidence: e.confidence } : {}, ...typeof e.rationale === "string" ? { rationale: e.rationale } : {} });
    }
    return { version: 1, card: v.card, mapping, appliedAt: typeof o.appliedAt === "string" ? o.appliedAt : "", appliedBy: typeof o.appliedBy === "string" ? o.appliedBy : "unknown", via: o.via === "skill" ? "skill" : "app" };
  } catch {
    return null;
  }
}
var serializeActiveCard = (a) => JSON.stringify(a);
var addYears = (ymd2, n) => {
  const d = /* @__PURE__ */ new Date(`${ymd2}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + n);
  return d.toISOString().slice(0, 10);
};
var addDays = (ymd2, n) => new Date(Date.parse(`${ymd2}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
function contractYear(term, now) {
  const today = now.toISOString().slice(0, 10);
  if (!term) {
    const y = today.slice(0, 4);
    return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
  if (today < term.start) return { start: term.start, end: minDate(addDays(addYears(term.start, 1), -1), term.end) };
  if (today > term.end) {
    let s = term.start;
    while (addYears(s, 1) <= term.end) s = addYears(s, 1);
    return { start: s, end: term.end };
  }
  let n = 0;
  while (addYears(term.start, n + 1) <= today) n++;
  return { start: addYears(term.start, n), end: minDate(addDays(addYears(term.start, n + 1), -1), term.end) };
}
var minDate = (a, b) => a < b ? a : b;
function applyCard(s, active, seen, now = /* @__PURE__ */ new Date()) {
  if (!active) return s;
  const preview = buildPreview(active.card, active.mapping, seen);
  const prices = pricesFromPreview(preview);
  const rates = defaultRates();
  for (const [t, p] of Object.entries(prices)) rates[t] = p;
  const cands = candidateTypes(seen);
  const ent = entitledTypes(active.card, cands).types.filter((t) => !(t in prices));
  const yr = contractYear(active.card.contract_term, now);
  const info = {
    customer: active.card.customer,
    source: active.card.source,
    currency: active.card.currency,
    termStart: active.card.contract_term?.start ?? null,
    termEnd: active.card.contract_term?.end ?? null,
    noTerm: active.card.contract_term === null,
    noCommit: !(active.card.minimum_annual_commitment > 0),
    yearStart: yr.start,
    yearEnd: yr.end,
    mac: active.card.minimum_annual_commitment,
    appliedAt: active.appliedAt,
    appliedBy: active.appliedBy,
    via: active.via,
    contractTypes: Object.keys(prices),
    entitledTypes: ent,
    currencyNote: active.card.currency === "USD" ? null : `The card is in ${active.card.currency}. Usage with no contract rate falls back to the public list price, which is in USD.`
  };
  return {
    ...s,
    rates,
    commitAmount: active.card.minimum_annual_commitment > 0 ? active.card.minimum_annual_commitment : s.commitAmount,
    currency: active.card.currency,
    termStart: yr.start,
    termEnd: yr.end,
    example: false,
    setupDone: true,
    rateInfo: info
  };
}
var NO_TERM_NOTE = "The rate card has no contract term; the commit forecast uses the calendar year.";
var NO_COMMIT_NOTE = "The rate card states no minimum annual commitment; the commit comes from Settings.";

// ui/app/data/settings.ts
var DAY_MS = 864e5;
var ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
var defaultSettings = (now = /* @__PURE__ */ new Date()) => {
  const start = Date.parse(`${ymd(now.getTime() - 90 * DAY_MS)}T00:00:00Z`);
  return { commitAmount: 3e4, currency: "USD", termStart: ymd(start), termEnd: ymd(start + 364 * DAY_MS), priorSpend: 0, bandPct: 5, rates: defaultRates(), example: true, setupDone: false };
};

// ui/app/data/period.ts
var HOUR = 36e5;
var DAY = 24 * HOUR;
var isoZ = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
var addHours = (iso, h) => isoZ(new Date(Date.parse(iso) + h * HOUR));

// ui/app/data/dql.ts
var BILLING = `event.kind == "BILLING_USAGE_EVENT"`;
var SPECIAL_TYPES = ["Automation Workflow", "Security Posture Management", "Metrics - Ingest & Process", "Traces - Ingest & Process"];
var USAGE_FIELDS = [
  "billed_gibibyte_hours",
  "billed_host_hours",
  "billed_msu_hours",
  "billed_container_hours",
  "billed_bytes",
  "billed_sessions",
  "billed_replay_sessions",
  "billed_property_sessions",
  "billed_pod_hours",
  "billed_synthetic_action_count",
  "billed_http_request_count",
  "billed_test_result_ingestion_count",
  "billed_invocations",
  "`usage.quantity.billable`",
  "`database-instance-hours`"
];
var q = (s) => JSON.stringify(s);
var ts = (s) => `toTimestamp(${q(s)})`;
var specialSet = `{${SPECIAL_TYPES.map(q).join(", ")}}`;
function baseHead(w) {
  return [
    `fetch dt.system.events, from: ${ts(w.from)}, to: ${ts(addHours(w.to, 2))}`,
    `| filter ${BILLING}`,
    `| filter not in(event.type, ${specialSet})`,
    `| fieldsAdd effective_start = coalesce(usage.start, timestamp)`,
    `| filter effective_start >= toTimestamp(${q(w.from)}) and effective_start < toTimestamp(${q(w.to)})`,
    `| fieldsAdd usage = coalesce(${USAGE_FIELDS.join(", ")})`,
    `| dedup {event.id, event.type}`
  ].join("\n");
}
var baseTotalsDql = (w) => `${baseHead(w)}
| summarize usage = sum(toDouble(usage)), events = count(), by: {event.type}`;

// scripts/ratecard-cli.ts
var HOUSE_TENANT = "fhv";
var FN = "my.dynaspend/rate-card";
var args = process.argv.slice(2);
var cmd = args.shift() ?? "help";
var flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : void 0;
};
var has = (n) => args.includes(`--${n}`);
var VALUE_FLAGS = /* @__PURE__ */ new Set(["--context", "--seen", "--mapping"]);
var pos = () => args.filter((a, i) => !a.startsWith("--") && !VALUE_FLAGS.has(args[i - 1] ?? ""));
var die = (m) => {
  console.error(`dynaspend-rate-card: ${m}`);
  process.exit(1);
};
var dtctl = (a, ctx) => {
  const full = [...ctx ? ["--context", ctx] : [], ...a];
  try {
    return execFileSync("dtctl", full, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    const x = e;
    return die(`dtctl ${a[0]} failed: ${(x.stderr || x.stdout || x.message).slice(0, 600)}`);
  }
};
function resolveContext() {
  const requested = flag("context");
  const current = dtctl(["config", "current-context"]).trim();
  const target = requested ?? current;
  if (target !== HOUSE_TENANT && !has("approved-by-chris")) die(`target tenant is "${target}". Only ${HOUSE_TENANT} is allowed by default. Ask Chris first, then pass --context ${target} --approved-by-chris.`);
  if (!requested && current !== HOUSE_TENANT) die(`the current dtctl context is "${current}", not ${HOUSE_TENANT}. Pass --context explicitly (and ask Chris if it is not ${HOUSE_TENANT}).`);
  return requested ?? "";
}
var query = (dql, ctx) => JSON.parse(dtctl(["query", dql, "-o", "json"], ctx)).records ?? [];
function callFn(payload, ctx) {
  const dir = mkdtempSync(join(tmpdir(), "dynaspend-rc-"));
  const f = join(dir, "payload.json");
  writeFileSync(f, JSON.stringify(payload), { mode: 384 });
  const out = dtctl(["exec", "function", FN, "--method", "POST", "--data", f, "-o", "json"], ctx);
  const found = (function walk(v) {
    if (v && typeof v === "object") {
      const o = v;
      if (typeof o.ok === "boolean" && ("value" in o || "error" in o || Object.keys(o).length === 1)) return o;
      for (const k of Object.keys(o)) {
        const r = walk(o[k]);
        if (r) return r;
      }
    }
    if (typeof v === "string") {
      try {
        return walk(JSON.parse(v));
      } catch {
        return null;
      }
    }
    return null;
  })(JSON.parse(out));
  return found ?? die(`unexpected function reply: ${out.slice(0, 300)}`);
}
var readCard = (p) => {
  const r = validateRateCardText(readFileSync(p, "utf8"));
  if (!r.ok || !r.card) {
    for (const e of r.errors) console.error(`  ${formatIssue(e)}`);
    return die(`${p}: ${r.errors.length} problem(s). Nothing was applied.`);
  }
  for (const w of r.warnings) console.error(`  warning ${formatIssue(w)}`);
  return r.card;
};
var seenFile = (cardPath) => join(dirname(resolve(cardPath)), "seen.json");
var mappingFile = (cardPath) => flag("mapping") ?? join(dirname(resolve(cardPath)), "mapping.json");
var loadSeen = (cardPath) => {
  try {
    return JSON.parse(readFileSync(flag("seen") ?? seenFile(cardPath), "utf8")).eventTypes;
  } catch {
    return [];
  }
};
var loadMapping = (cardPath) => {
  try {
    return JSON.parse(readFileSync(mappingFile(cardPath), "utf8")).mappings;
  } catch {
    return die(`no mapping file at ${mappingFile(cardPath)}. Run: map <card.json>`);
  }
};
var termText = (c) => c.contract_term ? `term ${c.contract_term.start} to ${c.contract_term.end}` : "no contract term";
function printPreview(card, mapping, seen) {
  const p = buildPreview(card, mapping, seen);
  for (const l of p) console.log(`  [${l.status.padEnd(13)}] ${l.capability}  ->  ${l.billingType ?? "(none: list price)"}  (${l.method}; card unit ${l.cardUnit}${l.billingUnit ? `, billing unit ${l.billingUnit}` : ""})  ${l.note}`);
  const n = (s) => p.filter((l) => l.status === s).length;
  console.log(`
  ${n("applied")} applied, ${n("unmapped")} unmapped, ${n("unit-mismatch")} unit mismatch, ${n("conflict")} conflict, of ${p.length} lines`);
  const ent = entitledTypes(card, candidateTypes(seen));
  console.log(`  entitled without a rate: ${ent.types.length} map to billing types (${ent.types.join(", ") || "none"}); unmatched names: ${ent.unmatched.join(", ") || "none"}`);
  const exactTaken = (self) => new Set(mapping.filter((m) => m.billing_type && (m.method === "exact" || m.method === "normalized") && m.rate_capability !== self).map((m) => m.billing_type));
  for (const m of mapping) {
    if (!m.billing_type || m.method === "exact" || m.method === "normalized") continue;
    const line = card.rates.find((r) => r.capability === m.rate_capability);
    const why = line ? suspectMapping(line, m.billing_type, exactTaken(m.rate_capability), m.confidence) : null;
    if (why) console.log(`  SUSPECT: "${m.rate_capability}" -> ${m.billing_type}: ${why}. Prefer no mapping (list price) to a guess.`);
  }
  const blocking = p.filter((l) => l.status === "conflict" || l.status === "unit-mismatch");
  if (blocking.length) console.log(`  NOTE: ${blocking.length} line(s) will NOT price usage until fixed in mapping.json`);
}
function main() {
  if (cmd === "help" || has("help")) {
    console.log(`usage: dynaspend-rate-card.mjs <command> ...
  validate <card.json>                         check the card (same validator as the app)
  seen <card.json> [--context c]              read billing event types from the tenant -> seen.json next to the card
  map <card.json>                              exact + normalized matching -> mapping.json next to the card; prints the lines YOU must reason about
  preview <card.json> [--context c]           show the mapping, the effective commit/term, and the diff against what is stored (read only)
  apply <card.json> [--apply] [--context c]   dry run unless --apply; stores the card in the app, reads it back, recomputes one known total
  verify [<card.json>] [--context c]          read back the stored card and recompute one capability's cost for the last full UTC day, card vs list
  remove [--apply] [--context c]              revert to list prices (dry run unless --apply)
  non-fhv tenants need --context <name> --approved-by-chris (ask Chris first)`);
    return;
  }
  if (cmd === "validate") {
    const c = readCard(pos()[0] ?? die("card path required"));
    console.log(`OK: ${c.customer}, ${c.source}, ${c.rates.length} rates, ${c.entitled_without_rate_in_order_form?.capabilities.length ?? 0} entitled without a rate, ${termText(c)}${c.contract_term ? "" : " (the app uses the calendar year for the commit forecast)"}`);
    return;
  }
  const cardPath = pos()[0];
  if (cmd === "map") {
    const c = readCard(cardPath ?? die("card path required"));
    const seen = loadSeen(cardPath);
    const mappings = matchDeterministic(c, candidateTypes(seen));
    writeFileSync(mappingFile(cardPath), JSON.stringify({ note: 'Edit billing_type for lines with method "none" (use method "agent" and a short rationale). Names must be billing event.type values.', candidates: candidateTypes(seen).map((t) => ({ type: t, unit: unitOf(t).unit })), mappings }, null, 2) + "\n");
    const rest = unmatchedLines(c, mappings);
    console.log(`mapping written to ${mappingFile(cardPath)}: ${mappings.filter((m) => m.method === "exact").length} exact, ${mappings.filter((m) => m.method === "normalized").length} normalized, ${rest.length} need your reasoning${seen.length ? "" : " (no seen.json: run `seen` first so candidates include tenant types)"}`);
    for (const l of rest) console.log(`  - "${l.capability}" (card unit: ${l.unit_of_measure})`);
    return;
  }
  const ctx = resolveContext();
  if (cmd === "seen") {
    const rows = query('fetch dt.system.events, from: now()-365d | filter event.kind == "BILLING_USAGE_EVENT" | summarize n = count(), by: {event.type}', ctx);
    const eventTypes = rows.map((r) => String(r["event.type"])).filter(Boolean).sort();
    writeFileSync(seenFile(cardPath ?? "."), JSON.stringify({ eventTypes, units: Object.fromEntries(eventTypes.map((t) => [t, unitOf(t).unit])) }, null, 2) + "\n");
    console.log(`${eventTypes.length} billing event types seen on this tenant in the last year:
${eventTypes.map((t) => `  ${t}  [${unitOf(t).unit}]`).join("\n")}`);
    return;
  }
  const current = () => {
    const r = callFn({ action: "get" }, ctx);
    return r.ok && r.value ? parseActiveCard(r.value) : null;
  };
  if (cmd === "remove") {
    const cur = current();
    console.log(cur ? `stored card: ${cur.card.customer}, ${cur.card.source} (applied ${cur.appliedAt} by ${cur.appliedBy})` : "no card is stored: the app is already on list prices");
    if (!has("apply")) {
      console.log("dry run: nothing changed. Add --apply to remove.");
      return;
    }
    const r = callFn({ action: "remove" }, ctx);
    if (!r.ok) die(`remove failed: ${r.error}`);
    console.log(current() ? die("the card is still stored after remove") : "removed. Read back: no card stored, the app is on list prices.");
    return;
  }
  if (cmd === "preview" || cmd === "apply") {
    const c = readCard(cardPath ?? die("card path required"));
    const seen = loadSeen(cardPath);
    const mapping = loadMapping(cardPath);
    console.log(`card: ${c.customer}, ${c.source}, ${c.currency}, ${termText(c)}${c.contract_term ? "" : ": " + NO_TERM_NOTE}${c.minimum_annual_commitment > 0 ? "" : ". " + NO_COMMIT_NOTE}`);
    printPreview(c, mapping, seen);
    const active = { version: 1, card: c, mapping, appliedAt: (/* @__PURE__ */ new Date()).toISOString(), appliedBy: "dynaspend-rate-card skill", via: "skill" };
    const eff = applyCard(defaultSettings(), active, seen);
    console.log(`
  effective commit ${eff.commitAmount} ${eff.currency}, contract year ${eff.termStart} to ${eff.termEnd}`);
    const cur = current();
    if (!cur) console.log("  stored now: no card (list prices)");
    else {
      const was = new Map(cur.mapping.map((m) => [m.rate_capability, m.billing_type]));
      const diffs = mapping.filter((m) => was.get(m.rate_capability) !== m.billing_type).length;
      console.log(`  stored now: ${cur.card.customer}, ${cur.card.source}; ${diffs} line mapping(s) differ; commit ${cur.card.minimum_annual_commitment} -> ${c.minimum_annual_commitment}; term ${cur.card.contract_term ? `${cur.card.contract_term.start}..${cur.card.contract_term.end}` : "none"} -> ${c.contract_term ? `${c.contract_term.start}..${c.contract_term.end}` : "none"}`);
    }
    if (cmd === "preview" || !has("apply")) {
      console.log(cmd === "apply" ? "\ndry run: nothing stored. Add --apply to store." : "\nread only: nothing stored.");
      return;
    }
    const bad = buildPreview(c, mapping, seen).filter((l) => l.status === "conflict" || l.status === "unit-mismatch");
    if (bad.length) die(`${bad.length} line(s) in conflict or with a unit mismatch. Fix mapping.json first.`);
    const text = serializeActiveCard(active);
    const r = callFn({ action: "set", value: text }, ctx);
    if (!r.ok) die(`store failed: ${r.error}`);
    verify(ctx, active);
    return;
  }
  if (cmd === "verify") {
    verify(ctx, cardPath ? void 0 : void 0);
    return;
  }
  die(`unknown command "${cmd}". Run with help.`);
}
function verify(ctx, sent) {
  const stored = callFn({ action: "get" }, ctx);
  const back = stored.value ? parseActiveCard(stored.value) : null;
  if (!back) {
    console.log("read back: no card stored (the app is on list prices)");
    return;
  }
  const same = sent ? JSON.stringify(back.card) === JSON.stringify(sent.card) && JSON.stringify(back.mapping) === JSON.stringify(sent.mapping) : true;
  console.log(`read back: ${back.card.customer}, ${back.card.source}, ${back.mapping.length} mapping lines, via ${back.via}${sent ? `; identical to what was sent: ${same ? "yes" : "NO"}` : ""}`);
  if (!same) die("the stored card differs from the one sent");
  const day = new Date(Date.UTC((/* @__PURE__ */ new Date()).getUTCFullYear(), (/* @__PURE__ */ new Date()).getUTCMonth(), (/* @__PURE__ */ new Date()).getUTCDate()));
  const from = new Date(day.getTime() - 864e5).toISOString(), to = day.toISOString();
  const rows = query(baseTotalsDql({ from, to }), ctx);
  const seen = rows.map((r) => String(r["event.type"]));
  const eff = applyCard(defaultSettings(), back, seen);
  const list = defaultRates();
  const rank = rows.map((r) => ({ type: String(r["event.type"]), raw: Number(r.usage) })).filter((r) => Number.isFinite(r.raw) && r.raw > 0 && eff.rateInfo?.contractTypes.includes(r.type)).map((r) => ({ ...r, cost: costOf(eff.rates, r.type, r.raw) ?? 0 })).sort((a, b) => b.cost - a.cost);
  const top = rank[0];
  if (!top) {
    console.log(`no capability with a contract rate had usage on ${from.slice(0, 10)} (UTC): nothing to recompute for that day`);
    return;
  }
  const withCard = costOf(eff.rates, top.type, top.raw), atList = costOf(list, top.type, top.raw);
  console.log(`recompute (${from.slice(0, 10)} UTC, ${top.type}): ${nativeUnits(top.type, top.raw).toFixed(2)} ${unitOf(top.type).unit}; with card ${withCard?.toFixed(4)} ${eff.currency}; at list price ${atList?.toFixed(4)} USD`);
}
main();
