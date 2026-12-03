// Global spend filter: cost center, product, capability, host group, K8s cluster, and free-text search.
// Applied to period rows before the view is built, so KPIs, charts and tables all agree.
import { isBilledValue, resolveCostField, type HostInfo } from "./allocation";
import type { PeriodRaw } from "./load";
import type { EntityRow } from "./model";
import { capabilityOf } from "./rates";

export interface SpendFilter {
  costcenter: string | null;
  product: string | null;
  capability: string | null;
  hostgroup: string | null;
  cluster: string | null;
  q: string;
}

export const EMPTY_FILTER: SpendFilter = { costcenter: null, product: null, capability: null, hostgroup: null, cluster: null, q: "" };

export const filterActive = (f: SpendFilter): boolean =>
  Boolean(f.costcenter || f.product || f.capability || f.hostgroup || f.cluster || f.q.trim());

export function rowMatches(row: EntityRow, host: HostInfo | undefined, f: SpendFilter): boolean {
  if (f.capability && capabilityOf(row.type) !== f.capability) return false;
  if (f.hostgroup && (!host || host.hostGroup !== f.hostgroup)) return false;
  if (f.cluster && (!host || host.cluster !== f.cluster)) return false;
  if (f.costcenter) {
    const r = resolveCostField("dt.cost.costcenter", row.cc, host);
    if ((r.value ?? "") !== f.costcenter) return false;
  }
  if (f.product) {
    const r = resolveCostField("dt.cost.product", row.product, host);
    if ((r.value ?? "") !== f.product) return false;
  }
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = [host?.name, host?.id, host?.costcenter, host?.product, host?.hostGroup, host?.cluster, host?.cloud, row.cc, row.product, row.app, row.dtapp, row.type, row.host]
      .filter((x): x is string => Boolean(x)).join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/** Keep only rows (and hosts) that match the filter. Unchanged when the filter is empty. */
export function applySpendFilter(period: PeriodRaw, hosts: ReadonlyMap<string, HostInfo>, filter: SpendFilter): { period: PeriodRaw; hosts: ReadonlyMap<string, HostInfo> } {
  if (!filterActive(filter)) return { period, hosts };
  const keep = (rows: readonly EntityRow[]) => rows.filter((r) => rowMatches(r, r.host ? hosts.get(r.host) : undefined, filter));
  const entityRows = keep(period.entityRows);
  const entityCostCenter = keep(period.entityCostCenter);
  const entityProduct = keep(period.entityProduct);
  const dayCostCenter = keep(period.dayCostCenter);
  const dayProduct = keep(period.dayProduct);
  const dailyFrom = (rows: readonly EntityRow[]) => {
    const m = new Map<string, { "event.type": string; day: string; usage: number }>();
    for (const r of rows) {
      if (!r.day) continue;
      const k = `${r.type}|${r.day}`;
      const cur = m.get(k) ?? { "event.type": r.type, day: r.day, usage: 0 };
      cur.usage += r.usage;
      m.set(k, cur);
    }
    return [...m.values()];
  };
  const baseDaily = dailyFrom(dayCostCenter.length ? dayCostCenter : dayProduct);
  const keepHosts = new Set<string>();
  for (const r of entityRows) if (r.host) keepHosts.add(r.host);
  const nextHosts = new Map<string, HostInfo>();
  for (const [id, h] of hosts) if (keepHosts.has(id)) nextHosts.set(id, h);
  // Rebuild raw totals from the rows that remain, so capability KPIs follow the filter.
  // Shared (no-host) capabilities drop out when the filter is host-scoped.
  const raw = new Map<string, number>();
  const hostScoped = Boolean(filter.costcenter || filter.product || filter.hostgroup || filter.cluster);
  if (!hostScoped && !filter.capability && !filter.q.trim()) {
    /* unreachable: filterActive would be false */
  }
  for (const r of entityRows) raw.set(r.type, (raw.get(r.type) ?? 0) + r.usage);
  if (!hostScoped) {
    for (const [t, v] of period.raw) {
      if (filter.capability && capabilityOf(t) !== filter.capability) continue;
      if (entityRows.some((r) => r.type === t && r.host)) continue;
      if (!entityRows.some((r) => r.type === t) && !period.entityRows.some((r) => r.type === t && r.host)) raw.set(t, v);
    }
  }
  return {
    period: { ...period, entityRows, entityCostCenter, entityProduct, baseDaily, dayCostCenter, dayProduct, raw, metricsDaily: hostScoped ? [] : period.metricsDaily },
    hosts: nextHosts,
  };
}

export interface FilterOptions {
  costcenters: string[];
  products: string[];
  capabilities: string[];
  hostgroups: string[];
  clusters: string[];
}

export function filterOptions(hosts: Iterable<HostInfo>, costcenters: readonly string[], products: readonly string[], capabilities: readonly string[]): FilterOptions {
  const hg = new Set<string>(), cl = new Set<string>();
  for (const h of hosts) { if (h.hostGroup) hg.add(h.hostGroup); if (h.cluster) cl.add(h.cluster); }
  const uniq = (xs: readonly string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return { costcenters: uniq(costcenters), products: uniq(products), capabilities: uniq(capabilities), hostgroups: [...hg].sort(), clusters: [...cl].sort() };
}

/** Re-export so tests can see billed-value handling without a circular worry. */
export { isBilledValue };
