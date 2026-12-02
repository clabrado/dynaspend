// Every DQL string the app runs is built here, as a pure function of a time window. Nothing is hard-coded to a tenant.
// Patterns follow research/billing-capabilities.md (dedup, emission lag, included-volume deduction, 14-day windows).
//  - Base usage: fetch to END+2h, then guard on coalesce(usage.start, timestamp) so late events land in the right window.
//  - Metrics ingest: fetch to END+5h (about 4 h emission lag), filter on usage.start, deduct the included volume.
//  - Traces ingest: deduct the included Full-Stack volume. Both ingest queries need windows of 14 days or less.
import { addHours, type Win } from "./period";

export const BILLING = `event.kind == "BILLING_USAGE_EVENT"`;
/** Types the base query leaves to the special queries below. */
export const SPECIAL_TYPES = ["Automation Workflow", "Security Posture Management", "Metrics - Ingest & Process", "Traces - Ingest & Process"] as const;
export const METRICS_TYPE = "Metrics - Ingest & Process";
export const TRACES_TYPE = "Traces - Ingest & Process";

const USAGE_FIELDS = [
  "billed_gibibyte_hours", "billed_host_hours", "billed_msu_hours", "billed_container_hours", "billed_bytes", "billed_sessions",
  "billed_replay_sessions", "billed_property_sessions", "billed_pod_hours", "billed_synthetic_action_count", "billed_http_request_count",
  "billed_test_result_ingestion_count", "billed_invocations", "`usage.quantity.billable`", "`database-instance-hours`",
];

const q = (s: string): string => JSON.stringify(s);
/** A timestamp literal for from/to parameters. Plain strings there are deprecated in DQL. */
const ts = (s: string): string => `toTimestamp(${q(s)})`;
const specialSet = `{${SPECIAL_TYPES.map(q).join(", ")}}`;

/** Common head of the base usage query: window, dedup, effective start guard, one `usage` field. */
function baseHead(w: Win): string {
  return [
    `fetch dt.system.events, from: ${ts(w.from)}, to: ${ts(addHours(w.to, 2))}`,
    `| filter ${BILLING}`,
    `| filter not in(event.type, ${specialSet})`,
    `| fieldsAdd effective_start = coalesce(usage.start, timestamp)`,
    `| filter effective_start >= toTimestamp(${q(w.from)}) and effective_start < toTimestamp(${q(w.to)})`,
    `| fieldsAdd usage = coalesce(${USAGE_FIELDS.join(", ")})`,
    `| dedup {event.id, event.type}`,
  ].join("\n");
}

/** Raw billed total per event type. */
export const baseTotalsDql = (w: Win): string => `${baseHead(w)}\n| summarize usage = sum(toDouble(usage)), events = count(), by: {event.type}`;

/** Raw billed total per event type per UTC day (for the trend). */
export const baseDailyDql = (w: Win): string =>
  `${baseHead(w)}\n| fieldsAdd day = bin(effective_start, 1d)\n| summarize usage = sum(toDouble(usage)), by: {event.type, day}\n| sort day asc`;

/**
 * Raw billed total per event type and attribution fields: host, RUM application, calling Dynatrace app, and at most ONE cost field
 * (cost center or product). Cost center and product are never aggregated in the same query: call this once with no field (entities),
 * once per field (billed values). The result column is `cc` or `product`; the other stays empty.
 * Retain types carry record-typed cost fields (key plus billed_bytes), so they are summed per type only, with no cost fields.
 */
export function entityDql(w: Win, field?: "costcenter" | "product"): string {
  const col = field === "costcenter" ? "cc" : field === "product" ? "product" : "";
  const src = field === "costcenter" ? "dt.cost.costcenter" : "dt.cost.product";
  return [
    baseHead(w),
    `| fieldsAdd retain = contains(event.type, "Retain")`,
    ...(col ? [`| fieldsAdd ${col} = if(retain, "", else: toString(${src}))`] : []),
    `| fieldsAdd host = if(retain, "", else: toString(coalesce(dt.smartscape.host, dt.entity.host))), app = if(retain, "", else: toString(dt.entity.application))`,
    `| fieldsAdd dtapp = client.application_context`,
    `| summarize usage = sum(toDouble(usage)), by: {event.type, host, app, dtapp${col ? `, ${col}` : ""}}`,
  ].join("\n");
}

/** Day bucket size in days for the daily entity queries: one day up to 45 days, then wider so the row count stays bounded. */
export const dayBinDays = (w: Win): number => {
  const days = (Date.parse(w.to) - Date.parse(w.from)) / 86_400_000;
  return Math.max(1, Math.ceil(days / 45));
};

/**
 * Per host and day usage with ONE cost field (cost center or product, never both: they are not aggregated together).
 * Feeds the daily sparkline of each cost center / product. The result column is always named `cc` or `product` as the entity query does.
 */
export function entityDayDql(w: Win, field: "costcenter" | "product"): string {
  const col = field === "costcenter" ? "cc" : "product";
  const src = field === "costcenter" ? "dt.cost.costcenter" : "dt.cost.product";
  return [
    baseHead(w),
    `| fieldsAdd retain = contains(event.type, "Retain")`,
    `| fieldsAdd ${col} = if(retain, "", else: toString(${src})), host = if(retain, "", else: toString(coalesce(dt.smartscape.host, dt.entity.host)))`,
    `| fieldsAdd day = bin(effective_start, ${dayBinDays(w)}d)`,
    `| summarize usage = sum(toDouble(usage)), by: {event.type, host, ${col}, day}`,
  ].join("\n");
}

/** Per-day usage of one entity, split by event type (drill-in). Field is the BUE field that holds the entity id. */
export function entityDailyDql(w: Win, field: "host" | "application", id: string): string {
  return [
    baseHead(w),
    `| filter toString(${field === "host" ? "coalesce(dt.smartscape.host, dt.entity.host)" : "dt.entity.application"}) == ${q(id)}`,
    `| fieldsAdd day = bin(effective_start, 1d)`,
    `| summarize usage = sum(toDouble(usage)), by: {event.type, day}`,
    `| sort day asc`,
  ].join("\n");
}

/** Distinct workflow-hours (Automation Workflow) and node-hours (Security Posture Management). Count based, no billed field. */
export const workflowSpmDql = (w: Win): string => [
  `fetch dt.system.events, from: ${ts(w.from)}, to: ${ts(w.to)}`,
  `| filter ${BILLING}`,
  `| filter in(event.type, {"Automation Workflow", "Security Posture Management"})`,
  `| fieldsAdd utc_hour = bin(timestamp, 1h)`,
  `| fieldsAdd dedup_key = if(event.type == "Automation Workflow", record(utc_hour, workflow.id))`,
  `| fieldsAdd dedup_key = if(event.type == "Security Posture Management", record(utc_hour, dt.entity.kubernetes_node), else: dedup_key)`,
  `| dedup dedup_key`,
  `| summarize usage = toDouble(count()), by: {event.type}`,
].join("\n");

/** Metrics ingest, billable data points per UTC day, after the included-volume deduction. Window must be 14 days or less. */
export function metricsDailyDql(w: Win): string {
  const end5 = addHours(w.to, 5);
  return [
    `fetch dt.system.events, from: ${ts(w.from)}, to: ${ts(end5)}`,
    `| filter ${BILLING} and event.type == ${q(METRICS_TYPE)}`,
    `| filter usage.start >= toTimestamp(${q(w.from)}) and usage.start < toTimestamp(${q(w.to)})`,
    `| dedup event.id`,
    `| summarize total_data_points = toLong(sum(data_points)), by: {event.type, usage.start, monitoring_source}`,
    `| fieldsAdd monitoring_source = if(monitoring_source == "fullstack" or monitoring_source == "infrastructure", monitoring_source, else: "other")`,
    `| fieldsAdd utc_day = bin(usage.start, 24h)`,
    `| fieldsAdd utc_hour = bin(usage.start, 1h)`,
    `| makeTimeseries {total_usage = sum(total_data_points, default: 0)}, interval: 15m, time: usage.start, from: ${ts(w.from)}, to: ${ts(end5)}, by: {event.type, utc_day, utc_hour, monitoring_source}`,
    `| join [`,
    `    timeseries {included_usage = sum(dt.billing.full_stack_monitoring.usage, default: 0)}, interval: 15m, from: ${ts(w.from)}, to: ${ts(end5)}, nonempty: true`,
    `    | fields monitoring_source = "fullstack", included_usage = 4 * 900 * included_usage[]`,
    `    | append [`,
    `        timeseries {included_usage = sum(dt.billing.infrastructure_monitoring.usage, default: 0)}, interval: 15m, from: ${ts(w.from)}, to: ${ts(end5)}, nonempty: true`,
    `        | fields monitoring_source = "infrastructure", included_usage = 4 * 1500 * included_usage[]`,
    `    ]`,
    `  ], on: {monitoring_source}, fields: {included_usage}, kind: leftOuter`,
    `| fieldsAdd billable = if(isNotNull(included_usage) and total_usage[] > included_usage[], total_usage[] - included_usage[], else: 0)`,
    `| fieldsAdd billable = if(isNull(included_usage), total_usage, else: billable)`,
    `| fieldsAdd billable = arraySum(billable)`,
    `| summarize usage = sum(billable), by: {day = utc_day}`,
    `| sort day asc`,
  ].join("\n");
}

/** Traces ingest, billable bytes after the included Full-Stack volume. Window must be 14 days or less. */
export function tracesDql(w: Win): string {
  return [
    `fetch dt.system.events, from: ${ts(w.from)}, to: ${ts(w.to)}`,
    `| filter ${BILLING} and event.type == ${q(TRACES_TYPE)}`,
    `| dedup event.id`,
    `| makeTimeseries {ingested_bytes = sum(ingested_bytes, default: 0)}, interval: 15m, time: usage.start, from: ${ts(w.from)}, to: ${ts(w.to)}, by: {event.type, licensing_type}, nonempty: true`,
    `| append [`,
    `    timeseries {`,
    `      license_limit = max(dt.billing.traces.maximum_included_fullstack_volume_per_minute),`,
    `      configured_volume = max(dt.billing.traces.maximum_configured_fullstack_volume_per_minute)`,
    `    }, interval: 15m, from: ${ts(w.from)}, to: ${ts(w.to)}, nonempty: true`,
    `    | fieldsAdd license_limit = license_limit[] * 15`,
    `    | fieldsAdd configured_volume = configured_volume[] * 15`,
    `    | fields license_limit, configured_volume, helper_zeroes = license_limit[] * 0, timeframe`,
    `  ]`,
    `| summarize {`,
    `    adaptive_volume = takeFirst(if(licensing_type == "fullstack-adaptive", ingested_bytes)),`,
    `    fixed_rate_volume = takeFirst(if(licensing_type == "fullstack-fixed-rate", ingested_bytes)),`,
    `    otlp_volume = takeFirst(if(licensing_type == "otlp-trace-ingest", ingested_bytes)),`,
    `    serverless_volume = takeFirst(if(licensing_type == "serverless", ingested_bytes)),`,
    `    license_limit = takeFirst(license_limit),`,
    `    configured_volume = takeFirst(configured_volume),`,
    `    helper_zeroes = takeFirst(helper_zeroes),`,
    `    event.type = takeFirst(event.type)`,
    `  }`,
    `| fieldsAdd adaptive_volume = coalesce(adaptive_volume, helper_zeroes),`,
    `    fixed_rate_volume = coalesce(fixed_rate_volume, helper_zeroes),`,
    `    otlp_volume = coalesce(otlp_volume, helper_zeroes),`,
    `    serverless_volume = coalesce(serverless_volume, helper_zeroes)`,
    `| fieldsAdd adaptive_volume_charged = if(configured_volume[] > license_limit[] AND adaptive_volume[] > license_limit[], adaptive_volume[] - license_limit[], else: 0)`,
    `| fieldsAdd lic_remain = if(license_limit[] - adaptive_volume[] > 0, license_limit[] - adaptive_volume[], else: 0)`,
    `| fieldsAdd fixed_rate_volume_charged = if(fixed_rate_volume[] - lic_remain[] > 0 AND isNotNull(license_limit[]), fixed_rate_volume[] - lic_remain[], else: 0)`,
    `| fieldsAdd fullstack = adaptive_volume_charged[] + fixed_rate_volume_charged[]`,
    `| fields event.type, usage = arraySum(fullstack) + arraySum(otlp_volume) + arraySum(serverless_volume)`,
  ].join("\n");
}

// ---- Discovery and entities -------------------------------------------------------------------------------------

/** What the tenant has: event types, first and last billing event. Looks back one year at most. */
export const discoveryDql = (): string => [
  `fetch dt.system.events, from: now()-366d`,
  `| filter ${BILLING}`,
  `| summarize first_event = min(timestamp), last_event = max(timestamp), events = count(), by: {event.type}`,
  `| sort event.type asc`,
].join("\n");

/** Hosts with the attributes allocation needs. Smartscape only: classic entity tables do not exist on this tenant. */
export const hostsDql = (): string => [
  `smartscapeNodes HOST`,
  `| fields id, name, tags, dt.cost.costcenter, dt.cost.product, k8s.cluster.name, cloud.provider, host.type, host.group.name, dt.host_group.id, os.type`,
  `| limit 5000`,
].join("\n");

export const clustersDql = (): string => `smartscapeNodes K8S_CLUSTER\n| fields id, name\n| limit 1000`;

/** What is wired to one host in Smartscape: processes, containers, services, the Kubernetes node, disks, NICs. */
export function neighbourhoodDql(hostId: string): string {
  const id = `toSmartscapeId(${q(hostId)})`;
  return [
    `smartscapeEdges "*"`,
    `| filter source_id == ${id} or target_id == ${id}`,
    `| fieldsAdd s = arrayFirst(splitString(toString(source_id), "-")), d = arrayFirst(splitString(toString(target_id), "-"))`,
    `| fieldsAdd other = if(source_id == ${id}, toString(target_id), else: toString(source_id)), other_type = if(source_id == ${id}, d, else: s)`,
    `| summarize n = count(), sample = takeFirst(other), by: {type, other_type}`,
    `| sort n desc`,
  ].join("\n");
}
