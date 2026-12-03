import { describe, expect, it } from "vitest";
import {
  allowlistJson, allowlistNeed, buildLedger, dimensionsFor, hostCosts, parseHost, resolveCostField, resolveDimension, isUnallocatedKey,
  type Dimension, type HostInfo, type LedgerInput,
} from "../data/allocation";
import { conditionMatches, globMatch, parseCondition, parseRules } from "../data/rules";
import { defaultRates } from "../data/rates";
import type { EntityRow } from "../data/model";

const rates = defaultRates();
const host = (id: string, o: Partial<HostInfo> = {}): HostInfo => ({ id, name: id.toLowerCase(), tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "", ...o });
const row = (o: Partial<EntityRow>): EntityRow => ({ type: "Full-Stack Monitoring", host: "", app: "", dtapp: "", cc: "", product: "", usage: 100, ...o });
const hosts = (...h: HostInfo[]) => new Map(h.map((x) => [x.id, x]));
const base = (o: Partial<LedgerInput> & { dimension: Dimension }): LedgerInput => ({ entityRows: [], extraShared: new Map(), hosts: new Map(), rules: [], rates, proportionalShared: false, ...o });

describe("resolveCostField precedence", () => {
  const h = host("HOST-1", { costcenter: "cc-entity" });
  it("1. uses a real billed value", () => {
    expect(resolveCostField("dt.cost.costcenter", "cc-billed", h, [])).toEqual({ value: "cc-billed", source: "Billed" });
  });
  it("2. not-allowlisted resolves to the entity's own value, labelled pending allow list", () => {
    const r = resolveCostField("dt.cost.costcenter", "not-allowlisted", h, []);
    expect(r.value).toBe("cc-entity");
    expect(r.source).toBe("Entity (pending allow list)");
    expect(r.note).toMatch(/allow list/);
  });
  it("2. a missing billed value also resolves to the entity value", () => {
    expect(resolveCostField("dt.cost.costcenter", "", h, []).source).toBe("Entity (pending allow list)");
    expect(resolveCostField("dt.cost.costcenter", "unassigned", h, []).value).toBe("cc-entity");
  });
  it("reads the entity value from a tag of the same name", () => {
    expect(resolveCostField("dt.cost.product", "not-allowlisted", host("H", { tags: { "dt.cost.product": "prod-x" } }), []).value).toBe("prod-x");
  });
  it("3. no entity value: not-allowlisted and unassigned stay separate and honest", () => {
    expect(resolveCostField("dt.cost.costcenter", "not-allowlisted", host("H"), []).source).toBe("Not allow-listed");
    expect(resolveCostField("dt.cost.costcenter", "", host("H"), []).source).toBe("Unassigned");
    expect(resolveCostField("dt.cost.costcenter", "not-allowlisted", undefined, []).source).toBe("Not allow-listed");
  });
  it("does not treat record-typed values as billed values", () => {
    expect(resolveCostField("dt.cost.costcenter", "[{\"key\":\"a\"}]", h, []).source).toBe("Entity (pending allow list)");
  });
  it("names the enrichment rule that sets the value, as an annotation only", () => {
    const rules = parseRules([{ objectId: "abc123def456", value: { type: "CUSTOM", target: "dt.cost.costcenter", valueSource: "cc-entity", condition: 'matchesValue(host.name, "host-*")' } }]);
    const r = resolveCostField("dt.cost.costcenter", "not-allowlisted", host("HOST-1", { name: "host-1", costcenter: "cc-entity" }), rules);
    expect(r.rule).toContain("cc-entity");
    expect(r.source).toBe("Entity (pending allow list)");
    // a rule alone, with no entity value, allocates nothing
    expect(resolveCostField("dt.cost.costcenter", "not-allowlisted", host("HOST-2", { name: "host-2" }), rules).value).toBeNull();
  });
});

describe("ledger", () => {
  const hs = hosts(host("HOST-A", { costcenter: "cc-a", product: "p-a", cluster: "k1", hostGroup: "g1", tags: { "primary_tags.env": "prod" } }), host("HOST-B", { cluster: "k1" }));
  const rows = [
    row({ host: "HOST-A", cc: "not-allowlisted", product: "not-allowlisted", usage: 1000 }),
    row({ host: "HOST-B", cc: "not-allowlisted", product: "not-allowlisted", usage: 500 }),
    row({ host: "HOST-B", cc: "", product: "", usage: 200 }),
    row({ type: "Events - Query", usage: 1073741824 }),
  ];
  it("allocates, separates not-allowlisted from unassigned, and keeps a shared pool; totals reconcile", () => {
    const l = buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "costcenter" } }));
    const a = l.rows.find((r) => r.label === "cc-a")!;
    expect(a.cost).toBeCloseTo(10, 6);
    expect(a.source).toBe("Entity (pending allow list)");
    expect(l.notAllowlisted).toBeCloseTo(5, 6);
    expect(l.unassigned).toBeCloseTo(2, 6);
    expect(l.unallocated).toBeCloseTo(7, 6);
    expect(l.shared).toBeGreaterThan(0);
    expect(l.total).toBeCloseTo(a.cost + 7 + l.shared, 6);
    expect(l.rows.slice(-2).every((r) => isUnallocatedKey(r.key))).toBe(true);
  });
  it("product is a separate switch from cost center", () => {
    const l = buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "product" } }));
    expect(l.rows.map((r) => r.label)).toContain("p-a");
    expect(l.rows.map((r) => r.label)).not.toContain("cc-a");
  });
  it("a billed allowlisted value allocates even a row with no entity", () => {
    const l = buildLedger(base({ entityRows: [row({ type: "Real User Monitoring", app: "APPLICATION-1", cc: "cc-billed", usage: 1000 })], dimension: { kind: "costcenter" } }));
    expect(l.rows[0].label).toBe("cc-billed");
    expect(l.rows[0].source).toBe("Billed");
  });
  it("splits the shared pool in proportion when asked", () => {
    const l = buildLedger(base({ entityRows: [row({ host: "HOST-A", usage: 100 }), row({ host: "HOST-B", cc: "cc-b", usage: 300 }), row({ type: "Events - Query", usage: 1073741824 })], hosts: hosts(host("HOST-A", { costcenter: "cc-a" }), host("HOST-B")), dimension: { kind: "costcenter" }, proportionalShared: true }));
    const a = l.rows.find((r) => r.label === "cc-a")!, b = l.rows.find((r) => r.label === "cc-b")!;
    expect(a.sharedShare / b.sharedShare).toBeCloseTo(1 / 3, 6);
    expect(a.sharedShare + b.sharedShare).toBeCloseTo(l.shared, 6);
  });
  it("non-cost dimensions: cluster, host group, tag, host", () => {
    const byCluster = buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "cluster" } }));
    expect(byCluster.rows[0].label).toBe("k1");
    const byGroup = buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "hostgroup" } }));
    expect(byGroup.rows.find((r) => r.label === "g1")).toBeDefined();
    const byTag = buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "tag", tag: "primary_tags.env" } }));
    expect(byTag.rows.find((r) => r.label === "prod")!.source).toBe("Host tag");
    expect(buildLedger(base({ entityRows: rows, hosts: hs, dimension: { kind: "host" } })).rows.length).toBeGreaterThanOrEqual(2);
  });
  it("shows an honest empty state when no host carries the dimension", () => {
    const l = buildLedger(base({ entityRows: [row({ host: "HOST-B", usage: 100 })], hosts: hosts(host("HOST-B")), dimension: { kind: "hostgroup" } }));
    expect(l.empty).toBe(true);
    expect(l.unassigned).toBeGreaterThan(0);
  });
  it("lists types with no rate instead of pricing them at zero", () => {
    const l = buildLedger(base({ entityRows: [row({ type: "Digital Experience Monitoring - Query", host: "H", usage: 5 })], hosts: hosts(host("H")), dimension: { kind: "host" } }));
    expect(l.unpricedTypes).toEqual(["Digital Experience Monitoring - Query"]);
    expect(l.total).toBe(0);
  });
  it("host costs resolve cost center and product per host", () => {
    const hc = hostCosts(rows, hs, [], rates, { cc: rows, product: rows });
    expect(hc[0].host.id).toBe("HOST-A");
    expect(hc[0].costcenter.value).toBe("cc-a");
    expect(hc.find((h) => h.host.id === "HOST-B")!.costcenter.source).toBe("Not allow-listed");
  });
});

describe("dimension fallback chain", () => {
  const has = (ids: string[]) => (c: { id: string }) => ids.includes(c.id);
  const none: HostInfo[] = [host("A"), host("B")];
  it("keeps cost center when it has values", () => {
    const r = resolveDimension("costcenter", dimensionsFor(none), has(["costcenter"]));
    expect(r.fellBack).toBe(false);
    expect(r.used.id).toBe("costcenter");
  });
  it("falls back to host group, then cluster, then tag, then host, and says why", () => {
    const withTag = [host("A", { tags: { "primary_tags.team": "x" } })];
    const d = dimensionsFor(withTag);
    expect(resolveDimension("costcenter", d, has(["hostgroup", "cluster", "tag:primary_tags.team", "host"])).used.id).toBe("hostgroup");
    expect(resolveDimension("costcenter", d, has(["cluster", "tag:primary_tags.team", "host"])).used.id).toBe("cluster");
    expect(resolveDimension("costcenter", d, has(["tag:primary_tags.team", "host"])).used.id).toBe("tag:primary_tags.team");
    const last = resolveDimension("product", d, has(["host"]));
    expect(last.used.id).toBe("host");
    expect(last.reason).toMatch(/product/);
    expect(last.reason).toMatch(/host/i);
  });
  it("does not fall back for an explicit host group request", () => {
    const r = resolveDimension("hostgroup", dimensionsFor(none), () => false);
    expect(r.fellBack).toBe(false);
    expect(r.used.id).toBe("hostgroup");
  });
  it("discovers tag dimensions from the hosts, most common first", () => {
    const d = dimensionsFor([host("A", { tags: { "primary_tags.b": "1", "primary_tags.a": "1", other: "z" } }), host("B", { tags: { "primary_tags.b": "2" } })]);
    expect(d.filter((x) => x.id.startsWith("tag:")).map((x) => x.id)).toEqual(["tag:primary_tags.b", "tag:primary_tags.a"]);
    expect(dimensionsFor([host("A")]).some((x) => x.id.startsWith("tag:"))).toBe(false);
  });
  it("end to end: a tenant with no cost centers charges back by host group", () => {
    const hs = hosts(host("A", { hostGroup: "grp" }));
    const rows = [row({ host: "A", usage: 100 })];
    const choices = dimensionsFor(hs.values());
    const r = resolveDimension("costcenter", choices, (c) => !buildLedger(base({ entityRows: rows, hosts: hs, dimension: c.dim })).empty);
    expect(r.used.id).toBe("hostgroup");
  });
});

describe("allow list need", () => {
  const hs = hosts(host("A", { costcenter: "cc-a", product: "p-a" }), host("B", { costcenter: "cc-b" }), host("C"));
  const rows = [row({ host: "A", cc: "not-allowlisted", product: "not-allowlisted" }), row({ host: "B", cc: "not-allowlisted", product: "p-real" }), row({ host: "C", cc: "not-allowlisted" }), row({ host: "A", cc: "cc-a" })];
  it("lists the exact entity values and the spend that carries no name", () => {
    const n = allowlistNeed(rows, rows, hs, rates);
    expect(n.anyNotAllowlisted).toBe(true);
    // cc-a also appears as a billed key on host A, so it is already allow-listed.
    expect(n.costcenters).toEqual(["cc-b"]);
    expect(n.listedCostcenters).toEqual(["cc-a"]);
    expect(n.products).toEqual(["p-a"]);
    expect(n.listedProducts).toEqual([]);
    expect(n.unnamedSpend).toBeGreaterThan(0);
  });
  it("is quiet when nothing is not-allowlisted", () => {
    expect(allowlistNeed([row({ host: "A", cc: "cc-a" })], [], hs, rates).anyNotAllowlisted).toBe(false);
  });
  it("builds the JSON body", () => {
    expect(JSON.parse(allowlistJson({ costcenters: ["a"], products: ["p"] }))).toEqual({ costcenters: { values: [{ key: "a" }] }, products: { values: [{ key: "p" }] } });
  });
});

describe("hosts and enrichment rules", () => {
  it("parses a Smartscape host row", () => {
    const h = parseHost({ id: "HOST-1", name: "n", tags: { a: "b", n: 1 }, "dt.cost.costcenter": "c", "k8s.cluster.name": "k" })!;
    expect(h.tags).toEqual({ a: "b", n: "1" });
    expect(h.costcenter).toBe("c");
    expect(parseHost({ name: "x" })).toBeNull();
  });
  it("matches glob conditions with or, and, not", () => {
    expect(globMatch("ip-172-*", "IP-172-31-1")).toBe(true);
    expect(globMatch("a.b", "axb")).toBe(false);
    const c = 'matchesValue(host.name, "a*") and not matchesValue(k8s.cluster.name, "x*") or matchesValue(host.name, "zz")';
    expect(conditionMatches(c, { "host.name": "abc", "k8s.cluster.name": "y" })).toBe(true);
    expect(conditionMatches(c, { "host.name": "abc", "k8s.cluster.name": "xy" })).toBe(false);
    expect(conditionMatches(c, { "host.name": "zz" })).toBe(true);
  });
  it("returns null for a condition it cannot evaluate", () => {
    expect(parseCondition("contains(host.name, \"a\")")).toBeNull();
    expect(conditionMatches("", {})).toBeNull();
  });
  it("drops malformed rule objects", () => {
    expect(parseRules([null, {}, { value: {} }, { objectId: "o", value: { type: "CUSTOM", target: "t", valueSource: "v", condition: "" } }])).toHaveLength(1);
  });
});
