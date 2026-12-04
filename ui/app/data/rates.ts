// Rate card. The seed values are the PUBLIC LIST PRICES from the Dynatrace public rate card (March 2026), taken from
// research/cost-estimations.md "Full Inline Lookup": rate = factor / factorBase, in USD per capability unit.
// They are not the customer's contract. Every dollar figure in the UI is labelled as a list-price estimate.

export interface RateItem {
  type: string;
  unit: string;
  /** Raw billed value divided by this gives the capability unit. */
  divisor: number;
  factor: number;
  base: number;
}

const GIB = 1073741824;
const GIB_DAY = 25769803776;
const R = (type: string, unit: string, divisor: number, factor: number, base: number): RateItem => ({ type, unit, divisor, factor, base });

export const LIST_PRICE_ITEMS: readonly RateItem[] = [
  R("Full-Stack Monitoring", "GiB-hours", 1, 1000, 100000),
  R("Infrastructure Monitoring", "host-hours", 1, 4000, 100000),
  R("Foundation & Discovery", "host-hours", 1, 1000, 100000),
  R("Mainframe Monitoring", "MSU-hours", 1, 1000, 10000),
  R("Code Monitoring", "container-hours", 1, 500, 100000),
  R("Kubernetes Platform Monitoring", "pod-hours", 1, 200, 100000),
  R("Log Management & Analytics - Ingest & Process", "GiB", GIB, 2000, 10000),
  R("Log Management & Analytics - Query", "GiB scanned", GIB, 3500, 1000000),
  R("Log Management & Analytics - Retain", "GiB-days", GIB_DAY, 700, 1000000),
  R("Log Management & Analytics - Retain with Included Queries", "GiB-days", GIB_DAY, 20000, 1000000),
  R("Traces - Ingest & Process", "GiB", GIB, 2000, 10000),
  R("Traces - Query", "GiB scanned", GIB, 3500, 1000000),
  R("Traces - Retain", "GiB-days", GIB_DAY, 700, 1000000),
  R("Metrics - Ingest & Process", "data points", 1, 150, 100000000),
  R("Metrics - Retain", "GiB-days", GIB_DAY, 700, 1000000),
  R("Events - Ingest & Process", "GiB", GIB, 2000, 10000),
  R("Events - Query", "GiB scanned", GIB, 3500, 1000000),
  R("Events - Retain", "GiB-days", GIB_DAY, 700, 1000000),
  R("Files - Ingest & Process", "GiB", GIB, 2000, 10000),
  R("Files - Query", "GiB scanned", GIB, 3500, 1000000),
  R("Files - Retain", "GiB-days", GIB_DAY, 700, 1000000),
  R("Real User Monitoring", "sessions", 1, 225, 100000),
  R("Real User Monitoring with Session Replay", "replay captures", 1, 450, 100000),
  R("Real User Monitoring Property", "properties/session", 1, 10, 100000),
  R("Browser Monitor or Clickpath", "synthetic actions", 1, 450, 100000),
  R("HTTP Monitor", "synthetic requests", 1, 100, 100000),
  R("Third-Party Synthetic API Ingestion", "synthetic results", 1, 100, 100000),
  R("Runtime Application Protection", "GiB-hours", 1, 225, 100000),
  R("Runtime Vulnerability Analytics", "GiB-hours", 1, 225, 100000),
  R("Security Posture Management", "host-hours", 1, 700, 100000),
  R("Automation Workflow", "workflow-hours", 1, 300, 10000),
  R("AppEngine Functions - Small", "invocations", 1, 1000, 1000000),
  R("AI Function Standard Call", "invocations", 1, 1000, 1000000),
  R("AI Units", "units", 1, 1000, 10000),
  R("Data Egress", "GiB", GIB, 1500, 10000),
  R("Database Monitoring", "database-instance-hours", 1, 1100, 10000),
];

/** Units for types the rate card does not price (preview types). Cost stays empty; usage still shows. */
const UNPRICED_UNITS: Record<string, { unit: string; divisor: number }> = {
  "Digital Experience Monitoring - Query": { unit: "GiB scanned", divisor: GIB },
  "Digital Experience Monitoring - Retain": { unit: "GiB-days", divisor: GIB_DAY },
};

/** Every billing event type the app knows a unit for (priced or not). Files types roll up into Events, so they are not offered as targets. */
export const KNOWN_TYPES: readonly string[] = [...LIST_PRICE_ITEMS.map((i) => i.type), ...Object.keys(UNPRICED_UNITS)].filter((t) => !/^Files - /.test(t));

const BY_TYPE = new Map(LIST_PRICE_ITEMS.map((i) => [i.type, i]));

/** Files types roll up into the matching Events capability. */
export function capabilityOf(eventType: string): string {
  if (eventType === "Files - Ingest & Process") return "Events - Ingest & Process";
  if (eventType === "Files - Query") return "Events - Query";
  if (eventType === "Files - Retain") return "Events - Retain";
  return eventType;
}

export interface UnitInfo { unit: string; divisor: number }
export function unitOf(eventType: string): UnitInfo {
  const i = BY_TYPE.get(eventType);
  if (i) return { unit: i.unit, divisor: i.divisor };
  const u = UNPRICED_UNITS[eventType];
  if (u) return u;
  // Same fallback the research file uses for types missing from the rate card.
  if (/Retain( with Included Queries)?$/.test(eventType)) return { unit: "GiB-days", divisor: GIB_DAY };
  if (/- Query$/.test(eventType)) return { unit: "GiB scanned", divisor: GIB };
  if (/- Ingest & Process$/.test(eventType)) return { unit: "GiB", divisor: GIB };
  return { unit: "units", divisor: 1 };
}

/** List price in USD per capability unit, or null when the type has no list price. */
export const listRate = (eventType: string): number | null => {
  const i = BY_TYPE.get(capabilityOf(eventType)) ?? BY_TYPE.get(eventType);
  return i ? i.factor / i.base : null;
};

export type RateTable = Record<string, number>;
export const defaultRates = (): RateTable => Object.fromEntries(LIST_PRICE_ITEMS.map((i) => [i.type, i.factor / i.base]));

/** Rate for a type from the (possibly edited) table. Null when the type has no rate. */
export function rateFor(rates: RateTable, eventType: string): number | null {
  const v = rates[capabilityOf(eventType)] ?? rates[eventType];
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Native capability units from a raw billed total. */
export const nativeUnits = (eventType: string, raw: number): number => raw / unitOf(eventType).divisor;

/** Cost of a raw billed total at the rate table. Null (never 0) when no rate exists. */
export function costOf(rates: RateTable, eventType: string, raw: number): number | null {
  const r = rateFor(rates, eventType);
  return r === null ? null : nativeUnits(eventType, raw) * r;
}
