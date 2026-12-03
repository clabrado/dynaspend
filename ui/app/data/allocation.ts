// Chargeback allocation. For every billed row, decide which cost center / product / cluster / host / tag it belongs to
// and WHY. Cost center and product are the primary Grail fields dt.cost.costcenter and dt.cost.product. They are
// separate switches and are never combined (research/cost-allocation.md). Resolution order for one row:
//  1. "Billed": the billing event carries a real, allowlisted value.
//  2. "Entity (pending allow list)": the billed value is "not-allowlisted" or missing, and the event has an entity whose own
//     dt.cost.* value Smartscape shows. The bill will carry that value once it is on the account allow list.
//  3. "Not allow-listed" (billed "not-allowlisted", no entity value) or "Unassigned" (nothing set at all), shown honestly.
// Enrichment rules are read only to name the rule that sets an entity value (an annotation, never a source).
// Spend with no host (queries, events, RUM, log ingest, retain, metrics and traces ingest) is the Shared platform pool.
import { capabilityOf, costOf, type RateTable } from "./rates";
import type { EntityRow } from "./model";
import { conditionMatches, ruleLabel, rulesForTarget, type Attrs, type EnrichmentRule } from "./rules";
import { str } from "./format";

export type AllocSource = "Billed" | "Entity (pending allow list)" | "Smartscape" | "Host tag" | "Not allow-listed" | "Unassigned";

export interface HostInfo {
  id: string;
  name: string;
  tags: Record<string, string>;
  costcenter: string;
  product: string;
  cluster: string;
  cloud: string;
  hostGroup: string;
  hostType: string;
}

export function parseHost(r: Record<string, unknown>): HostInfo | null {
  const id = str(r.id);
  if (!id) return null;
  const tags: Record<string, string> = {};
  const t = r.tags;
  if (t && typeof t === "object" && !Array.isArray(t)) for (const [k, v] of Object.entries(t as Record<string, unknown>)) tags[k] = str(v);
  return {
    id, name: str(r.name) || id, tags,
    costcenter: str(r["dt.cost.costcenter"]), product: str(r["dt.cost.product"]),
    cluster: str(r["k8s.cluster.name"]), cloud: str(r["cloud.provider"]), hostGroup: str(r["host.group.name"]) || str(r["dt.host_group.id"]), hostType: str(r["host.type"]),
  };
}

export type CostField = "dt.cost.costcenter" | "dt.cost.product";
export type Dimension =
  | { kind: "costcenter" } | { kind: "product" } | { kind: "cluster" } | { kind: "host" } | { kind: "hostgroup" }
  | { kind: "tag"; tag: string };

export interface DimensionChoice { id: string; label: string; dim: Dimension }

/** Prefix of the tag keys offered as ledger dimensions. The keys themselves are discovered from the hosts. */
export const TAG_PREFIX = "primary_tags.";

/** The ledger dimensions this tenant can offer. Tag dimensions come from the primary_tags.* keys that hosts actually carry. */
export function dimensionsFor(hosts: Iterable<HostInfo>): DimensionChoice[] {
  const counts = new Map<string, number>();
  for (const h of hosts) for (const [k, v] of Object.entries(h.tags)) if (k.startsWith(TAG_PREFIX) && v) counts.set(k, (counts.get(k) ?? 0) + 1);
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]): DimensionChoice => ({ id: `tag:${tag}`, label: `Tag: ${tag.slice(TAG_PREFIX.length)}`, dim: { kind: "tag", tag } }));
  return [
    { id: "costcenter", label: "Cost center", dim: { kind: "costcenter" } },
    { id: "product", label: "Product", dim: { kind: "product" } },
    { id: "hostgroup", label: "Host group", dim: { kind: "hostgroup" } },
    { id: "cluster", label: "K8s cluster", dim: { kind: "cluster" } },
    ...tags,
    { id: "host", label: "Host", dim: { kind: "host" } },
  ];
}

/** Billed values that carry no assignment. "not-allowlisted" is a real billing value: the name is not on the account allow list. */
export const NOT_ALLOWLISTED = "not-allowlisted";
export const UNASSIGNED = "unassigned";
export const isBilledValue = (v: string): boolean => v !== "" && v !== NOT_ALLOWLISTED && v !== UNASSIGNED && !v.startsWith("[");

export interface Resolved { value: string | null; source: AllocSource; rule?: string; note?: string }

const hostAttrs = (h: HostInfo): Attrs => ({ "host.name": h.name, "k8s.cluster.name": h.cluster, "cloud.provider": h.cloud, "host.group.name": h.hostGroup });

/** The entity's own value for a cost field: the Smartscape field first, then a tag of the same name. */
export const entityValue = (field: CostField, host: HostInfo | undefined): string => (host ? (field === "dt.cost.costcenter" ? host.costcenter : host.product) || host.tags[field] || "" : "");

/** The rule that sets this value on this host, when the rules could be read. Annotation only. */
function ruleFor(field: CostField, value: string, host: HostInfo, rules: readonly EnrichmentRule[]): string | undefined {
  const r = rulesForTarget(rules, field).find((x) => x.value === value && conditionMatches(x.condition, hostAttrs(host)) === true);
  return r ? ruleLabel(r) : undefined;
}

/** Resolve one cost field for a row. Pure; every branch is unit-tested. */
export function resolveCostField(field: CostField, billed: string, host: HostInfo | undefined, rules: readonly EnrichmentRule[] = []): Resolved {
  if (isBilledValue(billed)) return { value: billed, source: "Billed" };
  const notAllow = billed === NOT_ALLOWLISTED;
  const ev = entityValue(field, host);
  if (host && ev) {
    return { value: ev, source: "Entity (pending allow list)", rule: ruleFor(field, ev, host, rules), note: notAllow ? "Billed as not-allowlisted: this name is not on the account allow list yet." : undefined };
  }
  return notAllow ? { value: null, source: "Not allow-listed", note: "Billed as not-allowlisted and no entity carries a value for it." } : { value: null, source: "Unassigned" };
}

export interface LedgerRow {
  key: string;
  label: string;
  source: AllocSource;
  /** Rule label, when a live enrichment rule is known to set this value. */
  rule?: string;
  /** Direct cost allocated to this key. */
  cost: number;
  /** Share of the shared pool added when the proportional split is on. */
  sharedShare: number;
  total: number;
  byCapability: Record<string, number>;
  hostIds: string[];
  /** Direct cost per host id inside this row. */
  hostCost: Record<string, number>;
  /** Direct cost per day bucket (YYYY-MM-DD), when day rows were supplied. */
  daily: Record<string, number>;
  hints: string[];
}

export interface Ledger {
  rows: LedgerRow[];
  /** Cost of rows that have no host (queries, events, RUM, log ingest...). */
  shared: number;
  sharedByCapability: Record<string, number>;
  /** Hostless spend per day bucket, when day rows were supplied (Metrics and Traces ingest are not in it). */
  sharedDaily: Record<string, number>;
  /** Spend billed as not-allowlisted with no entity value to name it. */
  notAllowlisted: number;
  /** Spend with no value anywhere. */
  unassigned: number;
  /** notAllowlisted plus unassigned. */
  unallocated: number;
  allocated: number;
  total: number;
  /** Raw usage of types that have no rate, so the table can say so. */
  unpricedTypes: string[];
  /** The dimension has no values at all in this tenant (for example no host group is set on any host). */
  empty: boolean;
}

interface Bucket { key: string; label: string; source: AllocSource; rule?: string; cost: number; byCap: Record<string, number>; hosts: Set<string>; hostCost: Record<string, number>; daily: Record<string, number>; hints: Set<string> }

export interface LedgerInput {
  entityRows: readonly EntityRow[];
  /** Optional rows with a `day` bucket (one query per cost field), used only for the daily series of each ledger row. */
  dayRows?: readonly EntityRow[];
  /** Raw billed totals of types that carry no host: Metrics, Traces, Workflow, SPM. Always the shared pool. */
  extraShared: ReadonlyMap<string, number>;
  hosts: ReadonlyMap<string, HostInfo>;
  rules: readonly EnrichmentRule[];
  rates: RateTable;
  dimension: Dimension;
  proportionalShared: boolean;
  /** Names already seen as billed keys in this window (allow-listed now). */
  listed?: { costcenters: ReadonlySet<string>; products: ReadonlySet<string> };
}

const KEY_NOT_ALLOW = "\u0000not-allowlisted";
const KEY_UNASSIGNED = "\u0000unassigned";
export const isUnallocatedKey = (k: string): boolean => k === KEY_NOT_ALLOW || k === KEY_UNASSIGNED;
const blankHost = (id: string): HostInfo => ({ id, name: id, tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "" });

interface Keyed { key: string; label: string; source: AllocSource; rule?: string; hint?: string }

function dimensionKey(dim: Dimension, host: HostInfo, row: EntityRow, rules: readonly EnrichmentRule[], listed?: LedgerInput["listed"]): Keyed {
  switch (dim.kind) {
    case "costcenter":
    case "product": {
      const field: CostField = dim.kind === "costcenter" ? "dt.cost.costcenter" : "dt.cost.product";
      const billed = dim.kind === "costcenter" ? row.cc : row.product;
      const r = resolveCostField(field, billed, host, rules);
      if (r.value) {
        let hint: string | undefined;
        if (billed === NOT_ALLOWLISTED) {
          const already = (dim.kind === "costcenter" ? listed?.costcenters : listed?.products)?.has(r.value);
          hint = already
            ? `Billed as "${NOT_ALLOWLISTED}". This usage of "${r.value}" was recorded before the name was allow-listed. Already-written billing events are not retagged, and Account Management cost reports do not recompute that history.`
            : `Billed as "${NOT_ALLOWLISTED}". Add "${r.value}" to the allow list (Account Management > Subscription > Cost management > Cost allocation).`;
        }
        return { key: r.value, label: r.value, source: r.source, rule: r.rule, hint };
      }
      return r.source === "Not allow-listed" ? { key: KEY_NOT_ALLOW, label: "Not allow-listed", source: "Not allow-listed", hint: r.note } : { key: KEY_UNASSIGNED, label: "Unassigned", source: "Unassigned" };
    }
    case "cluster": return host.cluster ? { key: host.cluster, label: host.cluster, source: "Smartscape" } : { key: KEY_UNASSIGNED, label: "Unassigned", source: "Unassigned" };
    case "host": return { key: host.id, label: host.name, source: "Smartscape" };
    case "hostgroup": return host.hostGroup ? { key: host.hostGroup, label: host.hostGroup, source: "Smartscape" } : { key: KEY_UNASSIGNED, label: "Unassigned", source: "Unassigned" };
    case "tag": { const v = host.tags[dim.tag]; return v ? { key: v, label: v, source: "Host tag" } : { key: KEY_UNASSIGNED, label: "Unassigned", source: "Unassigned" }; }
  }
}

export function buildLedger(input: LedgerInput): Ledger {
  const { entityRows, extraShared, hosts, rules, rates, dimension } = input;
  const buckets = new Map<string, Bucket>();
  const sharedByCap: Record<string, number> = {};
  const sharedDaily: Record<string, number> = {};
  let shared = 0, notAllowlisted = 0, unassigned = 0;
  const unpriced = new Set<string>();
  const addShared = (type: string, raw: number) => {
    const c = costOf(rates, type, raw);
    if (c === null) { unpriced.add(capabilityOf(type)); return; }
    shared += c;
    const cap = capabilityOf(type);
    sharedByCap[cap] = (sharedByCap[cap] ?? 0) + c;
  };
  const bucketFor = (k: Keyed): Bucket => {
    let b = buckets.get(k.key);
    if (!b) { b = { key: k.key, label: k.label, source: k.source, rule: k.rule, cost: 0, byCap: {}, hosts: new Set(), hostCost: {}, daily: {}, hints: new Set() }; buckets.set(k.key, b); }
    return b;
  };
  const isCostDim = dimension.kind === "costcenter" || dimension.kind === "product";
  /** Which ledger row a usage row belongs to, or null when it is hostless shared spend. */
  const classify = (r: EntityRow): { k: Keyed; host: HostInfo | undefined } | null => {
    const known = r.host ? hosts.get(r.host) : undefined;
    const host = r.host ? known ?? blankHost(r.host) : undefined;
    if (!host) {
      // No entity. A billed value still allocates it (and "not-allowlisted" is shown as such). Anything else is shared.
      const billed = dimension.kind === "costcenter" ? r.cc : dimension.kind === "product" ? r.product : "";
      if (isCostDim && isBilledValue(billed)) return { k: { key: billed, label: billed, source: "Billed" }, host };
      if (isCostDim && billed === NOT_ALLOWLISTED) return { k: { key: KEY_NOT_ALLOW, label: "Not allow-listed", source: "Not allow-listed" }, host };
      return null;
    }
    return { k: dimensionKey(dimension, host, r, rules, input.listed), host };
  };

  for (const r of entityRows) {
    const c = costOf(rates, r.type, r.usage);
    if (c === null) { unpriced.add(capabilityOf(r.type)); continue; }
    const cap = capabilityOf(r.type);
    const cl = classify(r);
    if (!cl) { addShared(r.type, r.usage); continue; }
    const { k, host } = cl;
    const b = bucketFor(k);
    if (k.key === KEY_NOT_ALLOW) notAllowlisted += c; else if (k.key === KEY_UNASSIGNED) unassigned += c;
    // A key reached by two routes keeps the strongest source.
    if (rank(k.source) < rank(b.source)) { b.source = k.source; b.rule = k.rule; }
    b.cost += c; b.byCap[cap] = (b.byCap[cap] ?? 0) + c;
    if (host) { b.hosts.add(host.id); b.hostCost[host.id] = (b.hostCost[host.id] ?? 0) + c; }
    if (k.hint) b.hints.add(k.hint);
  }
  for (const r of input.dayRows ?? []) {
    const c = costOf(rates, r.type, r.usage);
    const day = (r.day ?? "").slice(0, 10);
    if (c === null || !day) continue;
    const cl = classify(r);
    if (!cl) { sharedDaily[day] = (sharedDaily[day] ?? 0) + c; continue; }
    const b = bucketFor(cl.k);
    b.daily[day] = (b.daily[day] ?? 0) + c;
  }
  for (const [type, raw] of extraShared) addShared(type, raw);

  const keyed = [...buckets.values()].filter((b) => !isUnallocatedKey(b.key));
  const keyedTotal = keyed.reduce((s, b) => s + b.cost, 0);
  const rows: LedgerRow[] = [...buckets.values()].map((b) => {
    const isUn = isUnallocatedKey(b.key);
    const sharedShare = input.proportionalShared && !isUn && keyedTotal > 0 ? shared * (b.cost / keyedTotal) : 0;
    return { key: b.key, label: b.label, source: b.source, rule: b.rule, cost: b.cost, sharedShare, total: b.cost + sharedShare, byCapability: b.byCap, hostIds: [...b.hosts], hostCost: b.hostCost, daily: b.daily, hints: [...b.hints] };
  }).sort((a, b) => Number(isUnallocatedKey(a.key)) - Number(isUnallocatedKey(b.key)) || b.total - a.total);

  const unallocated = notAllowlisted + unassigned;
  return { rows, shared, sharedByCapability: sharedByCap, sharedDaily, notAllowlisted, unassigned, unallocated, allocated: keyedTotal, total: keyedTotal + unallocated + shared, unpricedTypes: [...unpriced].sort(), empty: keyed.length === 0 };
}

const SOURCE_RANK: Record<AllocSource, number> = { Billed: 0, "Entity (pending allow list)": 1, Smartscape: 2, "Host tag": 3, "Not allow-listed": 4, Unassigned: 5 };
const rank = (s: AllocSource): number => SOURCE_RANK[s];

export interface FallbackResult { used: DimensionChoice; requested: DimensionChoice; fellBack: boolean; reason: string | null }

/**
 * Pick the dimension to show. A cost center or product request with no value on any billed entity falls back, in order, to
 * host group, K8s cluster, the first discovered tag, then host. Other requests are honoured, with an honest empty state.
 * `hasValues` says whether a dimension yields at least one keyed row; the caller builds it from the live ledger.
 */
export function resolveDimension(requestedId: string, choices: readonly DimensionChoice[], hasValues: (c: DimensionChoice) => boolean): FallbackResult {
  const requested = choices.find((c) => c.id === requestedId) ?? choices[0];
  if ((requested.dim.kind !== "costcenter" && requested.dim.kind !== "product") || hasValues(requested)) return { used: requested, requested, fellBack: false, reason: null };
  const chain = [
    choices.find((c) => c.dim.kind === "hostgroup"), choices.find((c) => c.dim.kind === "cluster"),
    choices.find((c) => c.dim.kind === "tag"), choices.find((c) => c.dim.kind === "host"),
  ].filter((c): c is DimensionChoice => Boolean(c));
  const used = chain.find(hasValues) ?? chain[chain.length - 1] ?? requested;
  const what = requested.dim.kind === "costcenter" ? "cost center" : "product";
  return { used, requested, fellBack: used.id !== requested.id, reason: used.id === requested.id ? null : `No ${what} (dt.cost.${requested.dim.kind === "costcenter" ? "costcenter" : "product"}) value was found on any billed entity in this window, so the ledger charges back by ${used.label.toLowerCase()} instead.` };
}

/** Names seen as a real billed dt.cost.* value (not "not-allowlisted") in this window: treated as currently allow-listed. */
export function billedKeys(ccRows: readonly EntityRow[], productRows: readonly EntityRow[]): { costcenters: Set<string>; products: Set<string> } {
  const costcenters = new Set<string>(), products = new Set<string>();
  for (const r of ccRows) if (isBilledValue(r.cc)) costcenters.add(r.cc);
  for (const r of productRows) if (isBilledValue(r.product)) products.add(r.product);
  return { costcenters, products };
}

/** Names behind not-allowlisted spend, split into those still missing from the list vs those already seen as billed keys. */
export interface AllowlistNeed {
  /** Names that have not yet appeared as a billed key and may still need adding to the allow list. */
  costcenters: string[];
  products: string[];
  /** Names already seen as billed keys; remaining not-allowlisted spend under them is historical. */
  listedCostcenters: string[];
  listedProducts: string[];
  spend: number;
  unnamedSpend: number;
  anyNotAllowlisted: boolean;
}

export function allowlistNeed(ccRows: readonly EntityRow[], productRows: readonly EntityRow[], hosts: ReadonlyMap<string, HostInfo>, rates: RateTable): AllowlistNeed {
  const listed = billedKeys(ccRows, productRows);
  const cc = new Set<string>(), pr = new Set<string>();
  // The two fields come from two separate queries, so their spend is measured apart. `spend` is the larger of the two (the
  // same dollars can be behind both); summing would count a host's usage twice.
  let ccSpend = 0, prSpend = 0, ccUnnamed = 0, prUnnamed = 0;
  for (const r of ccRows) {
    if (r.cc !== NOT_ALLOWLISTED) continue;
    const c = costOf(rates, r.type, r.usage);
    if (c === null) continue;
    ccSpend += c;
    const a = entityValue("dt.cost.costcenter", r.host ? hosts.get(r.host) : undefined);
    if (a) cc.add(a); else ccUnnamed += c;
  }
  for (const r of productRows) {
    if (r.product !== NOT_ALLOWLISTED) continue;
    const c = costOf(rates, r.type, r.usage);
    if (c === null) continue;
    prSpend += c;
    const b = entityValue("dt.cost.product", r.host ? hosts.get(r.host) : undefined);
    if (b) pr.add(b); else prUnnamed += c;
  }
  const spend = Math.max(ccSpend, prSpend);
  const split = (names: Set<string>, listedSet: Set<string>) => {
    const missing = [...names].filter((n) => !listedSet.has(n)).sort();
    const already = [...names].filter((n) => listedSet.has(n)).sort();
    return { missing, already };
  };
  const ccs = split(cc, listed.costcenters);
  const prs = split(pr, listed.products);
  return { costcenters: ccs.missing, products: prs.missing, listedCostcenters: ccs.already, listedProducts: prs.already, spend, unnamedSpend: Math.max(ccUnnamed, prUnnamed), anyNotAllowlisted: spend > 0 };
}

/** The JSON body shape the seeding tool uses for the Account Management cost allocation allow lists. */
export function allowlistJson(n: Pick<AllowlistNeed, "costcenters" | "products">): string {
  const vals = (xs: readonly string[]) => ({ values: xs.map((key) => ({ key })) });
  return JSON.stringify({ costcenters: vals(n.costcenters), products: vals(n.products) }, null, 2);
}

/** Per-host cost, for the entity table: total, by capability, and the resolved cost center and product. */
export interface HostCost {
  host: HostInfo;
  cost: number;
  byCapability: Record<string, number>;
  costcenter: Resolved;
  product: Resolved;
}

export function hostCosts(entityRows: readonly EntityRow[], hosts: ReadonlyMap<string, HostInfo>, rules: readonly EnrichmentRule[], rates: RateTable, billed?: { cc: readonly EntityRow[]; product: readonly EntityRow[] }): HostCost[] {
  const acc = new Map<string, { cost: number; byCap: Record<string, number>; cc: string; product: string }>();
  for (const r of entityRows) {
    if (!r.host) continue;
    const c = costOf(rates, r.type, r.usage);
    if (c === null) continue;
    const cur = acc.get(r.host) ?? { cost: 0, byCap: {}, cc: "", product: "" };
    cur.cost += c;
    const cap = capabilityOf(r.type);
    cur.byCap[cap] = (cur.byCap[cap] ?? 0) + c;
    acc.set(r.host, cur);
  }
  // The billed cost center and product of a host come from their own queries (never one query for both).
  const pick = (rows: readonly EntityRow[] | undefined, field: "cc" | "product") => {
    for (const r of rows ?? []) {
      const cur = r.host ? acc.get(r.host) : undefined;
      const v = r[field];
      if (cur && (isBilledValue(v) || (!cur[field] && v))) cur[field] = v;
    }
  };
  pick(billed?.cc, "cc");
  pick(billed?.product, "product");
  return [...acc.entries()].map(([id, v]) => {
    const host = hosts.get(id) ?? blankHost(id);
    return {
      host, cost: v.cost, byCapability: v.byCap,
      costcenter: resolveCostField("dt.cost.costcenter", v.cc, hosts.get(id), rules),
      product: resolveCostField("dt.cost.product", v.product, hosts.get(id), rules),
    };
  }).sort((a, b) => b.cost - a.cost);
}

/** Per RUM application cost. Applications have no host, cost center or product on the event. */
export interface AppCost { id: string; cost: number; sessions: number }
export function appCosts(entityRows: readonly EntityRow[], rates: RateTable): AppCost[] {
  const acc = new Map<string, AppCost>();
  for (const r of entityRows) {
    if (!r.app || !r.type.startsWith("Real User Monitoring")) continue;
    const c = costOf(rates, r.type, r.usage);
    const cur = acc.get(r.app) ?? { id: r.app, cost: 0, sessions: 0 };
    if (c !== null) cur.cost += c;
    if (r.type === "Real User Monitoring") cur.sessions += r.usage;
    acc.set(r.app, cur);
  }
  return [...acc.values()].sort((a, b) => b.cost - a.cost);
}
