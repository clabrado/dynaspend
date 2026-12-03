import { describe, expect, it } from "vitest";
import type { HostInfo } from "../data/allocation";
import { EMPTY_FILTER, applySpendFilter, filterActive, filterOptions, rowMatches, type SpendFilter } from "../data/filter";
import type { PeriodRaw } from "../data/load";
import type { EntityRow } from "../data/model";

const host = (id: string, o: Partial<HostInfo> = {}): HostInfo => ({ id, name: id.toLowerCase(), tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "", ...o });
const er = (o: Partial<EntityRow> & Pick<EntityRow, "host" | "usage">): EntityRow => ({ type: "Full-Stack Monitoring", app: "", dtapp: "", cc: "", product: "", ...o });
const period = (rows: EntityRow[], extra: Partial<PeriodRaw> = {}): PeriodRaw => {
  const raw = new Map<string, number>();
  for (const r of rows) raw.set(r.type, (raw.get(r.type) ?? 0) + r.usage);
  return { raw, metricsDaily: [], warnings: [], windows: 1, baseDaily: [], entityRows: rows, entityCostCenter: rows, entityProduct: rows, dayCostCenter: [], dayProduct: [], ...extra };
};

const A = "HOST-AAAAAAAAAAAAAAAA";
const B = "HOST-BBBBBBBBBBBBBBBB";
const ha = host(A, { name: "alpha", costcenter: "team-x", product: "prod-y", hostGroup: "g1", cluster: "c1" });
const hb = host(B, { name: "beta", costcenter: "team-z", product: "prod-y", hostGroup: "g2", cluster: "c2" });
const hosts = new Map([[A, ha], [B, hb]]);
const rows = [
  er({ host: A, cc: "team-x", product: "prod-y", usage: 10000 }),
  er({ host: B, cc: "team-z", product: "prod-y", usage: 5000 }),
  er({ host: "", type: "Events - Query", usage: 100, cc: "", product: "" }),
];

describe("spend filter", () => {
  it("is inactive when every field is empty", () => {
    expect(filterActive(EMPTY_FILTER)).toBe(false);
    expect(filterActive({ ...EMPTY_FILTER, q: "  " })).toBe(false);
    expect(filterActive({ ...EMPTY_FILTER, costcenter: "team-x" })).toBe(true);
  });
  it("matches a row on cost center, product, host group, cluster, capability and text", () => {
    const f = (p: Partial<SpendFilter>): SpendFilter => ({ ...EMPTY_FILTER, ...p });
    expect(rowMatches(rows[0], ha, f({ costcenter: "team-x" }))).toBe(true);
    expect(rowMatches(rows[0], ha, f({ costcenter: "team-z" }))).toBe(false);
    expect(rowMatches(rows[0], ha, f({ product: "prod-y", hostgroup: "g1" }))).toBe(true);
    expect(rowMatches(rows[0], ha, f({ cluster: "c2" }))).toBe(false);
    expect(rowMatches(rows[0], ha, f({ capability: "Full-Stack Monitoring" }))).toBe(true);
    expect(rowMatches(rows[0], ha, f({ q: "alp" }))).toBe(true);
    expect(rowMatches(rows[0], ha, f({ q: "nope" }))).toBe(false);
  });
  it("leaves the period alone when the filter is empty, and rebuilds raw totals when it is not", () => {
    const p = period(rows);
    expect(applySpendFilter(p, hosts, EMPTY_FILTER).period).toBe(p);
    const next = applySpendFilter(p, hosts, { ...EMPTY_FILTER, costcenter: "team-z" });
    expect(next.period.entityRows.map((r) => r.host)).toEqual([B]);
    expect(next.hosts.has(A)).toBe(false);
    expect(next.hosts.has(B)).toBe(true);
    expect(next.period.raw.get("Full-Stack Monitoring")).toBe(5000);
    expect(next.period.raw.has("Events - Query")).toBe(false);
  });
  it("keeps shared no-host totals unless the filter is host-scoped", () => {
    const p = period(rows);
    const byCap = applySpendFilter(p, hosts, { ...EMPTY_FILTER, capability: "Events - Query" });
    expect(byCap.period.entityRows).toHaveLength(1);
    expect(byCap.period.raw.get("Events - Query")).toBe(100);
    const byQ = applySpendFilter(p, hosts, { ...EMPTY_FILTER, q: "query" });
    expect(byQ.period.entityRows.map((r) => r.type)).toEqual(["Events - Query"]);
  });
  it("collects unique sorted filter options from hosts and labels", () => {
    const o = filterOptions(hosts.values(), ["team-z", "team-x", "team-x"], ["prod-y"], ["Full-Stack Monitoring", "Events - Query"]);
    expect(o.costcenters).toEqual(["team-x", "team-z"]);
    expect(o.hostgroups).toEqual(["g1", "g2"]);
    expect(o.clusters).toEqual(["c1", "c2"]);
    expect(o.capabilities).toEqual(["Events - Query", "Full-Stack Monitoring"]);
  });
});
