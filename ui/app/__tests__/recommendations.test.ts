import { describe, expect, it } from "vitest";
import { recommend, ADOPTION, type RecInput } from "../data/recommendations";
import type { Ledger, HostInfo } from "../data/allocation";
import type { CapabilityRow } from "../data/model";

const W = { from: "2026-11-25T22:00:00Z", to: "2026-12-02T22:00:00Z" };
const emptyLedger = (o: Partial<Ledger> = {}): Ledger => ({ rows: [], shared: 0, sharedByCapability: {}, sharedDaily: {}, notAllowlisted: 0, unassigned: 0, unallocated: 0, allocated: 0, total: 0, unpricedTypes: [], empty: true, ...o });
const cap = (capability: string, cost: number, share: number): CapabilityRow => ({ capability, unit: "u", native: 1, cost, share });
const host = (id: string, o: Partial<HostInfo> = {}): HostInfo => ({ id, name: id, tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "", ...o });
const input = (o: Partial<RecInput> = {}): RecInput => ({
  win: W, status: null, capabilities: [], ledger: emptyLedger(), costCenterLedger: emptyLedger(), hosts: [], typesByHost: new Map(), k8sClusters: 0, currency: "USD",
  allowlist: { costcenters: [], products: [], listedCostcenters: [], listedProducts: [], spend: 0, unnamedSpend: 0, anyNotAllowlisted: false }, total: 0, ...o,
});
const ids = (i: RecInput) => recommend(i).map((r) => r.id);

describe("recommendation rules", () => {
  it("under commit: suggests every capability that was not consumed, and says absence is not entitlement", () => {
    const rs = recommend(input({ status: "Under", capabilities: [cap("Full-Stack Monitoring", 10, 1)] }));
    expect(rs.map((r) => r.id)).toContain("adopt:Runtime Application Protection");
    expect(rs.find((r) => r.id === "adopt:Runtime Application Protection")!.trigger).toMatch(/not consumed/);
    expect(rs.every((r) => r.dql === null || r.dql.includes("fetch dt.system.events"))).toBe(true);
  });
  it("under commit: skips a capability that was consumed, and Kubernetes ideas when no cluster exists", () => {
    const i = input({ status: "Under", capabilities: [{ ...cap("Runtime Application Protection", 1, 1), native: 5 }] });
    expect(ids(i)).not.toContain("adopt:Runtime Application Protection");
    expect(ids(i)).not.toContain("adopt:Kubernetes Platform Monitoring");
    expect(ids({ ...i, k8sClusters: 2 })).toContain("adopt:Kubernetes Platform Monitoring");
  });
  it("flags hosts with Full-Stack and no Runtime Vulnerability Analytics", () => {
    const i = input({ status: "Under", hosts: [host("H1"), host("H2")], typesByHost: new Map([["H1", new Set(["Full-Stack Monitoring"])], ["H2", new Set(["Full-Stack Monitoring", "Runtime Vulnerability Analytics"])]]) });
    const r = recommend(i).find((x) => x.id === "rva-coverage")!;
    expect(r.title).toContain("1 host");
    expect(r.trigger).toContain("H1");
    expect(ids({ ...i, status: "Over" })).not.toContain("rva-coverage");
  });
  it("over commit: names the top drivers and the log, RUM and metrics levers above 10 percent", () => {
    const caps = [cap("Full-Stack Monitoring", 50, 0.5), cap("Log Management & Analytics - Ingest & Process", 20, 0.2), cap("Real User Monitoring", 15, 0.15), cap("Metrics - Ingest & Process", 15, 0.15)];
    expect(ids(input({ status: "Over", capabilities: caps }))).toEqual(expect.arrayContaining(["over-drivers", "over-logs", "over-rum", "over-metrics"]));
    expect(ids(input({ status: "Over", capabilities: [cap("Full-Stack Monitoring", 98, 0.98), cap("Real User Monitoring", 2, 0.02)] }))).toEqual(["over-drivers"]);
  });
  it("at commit: says hold steady", () => {
    expect(ids(input({ status: "At" }))).toEqual(["steady"]);
  });
  it("hygiene: names the exact allow-list values, unassigned share and hosts without a cost center", () => {
    const rs = recommend(input({
      allowlist: { costcenters: ["cc-a"], products: ["p-a"], listedCostcenters: [], listedProducts: [], spend: 12, unnamedSpend: 0, anyNotAllowlisted: true },
      costCenterLedger: emptyLedger({ unallocated: 20 }), total: 100, hosts: [host("H1"), host("H2", { costcenter: "x" })],
    }));
    expect(rs.find((r) => r.id === "allowlist")!.trigger).toContain('"cc-a"');
    expect(rs.find((r) => r.id === "allowlist")!.action).toMatch(/not retagged/);
    expect(rs.find((r) => r.id === "allowlist")!.action).toMatch(/do not recompute/);
    expect(rs.find((r) => r.id === "unassigned")!.title).toContain("20.0%");
    expect(rs.find((r) => r.id === "hosts-no-cc")!.title).toContain("1 host");
  });
  it("hygiene: already-listed names get a historical note, not an add-to-list action", () => {
    const rs = recommend(input({
      allowlist: { costcenters: [], products: [], listedCostcenters: ["cc-a"], listedProducts: ["p-a"], spend: 12, unnamedSpend: 0, anyNotAllowlisted: true },
      hosts: [host("H", { costcenter: "cc-a" })],
    }));
    expect(rs.find((r) => r.id === "allowlist")).toBeUndefined();
    expect(rs.find((r) => r.id === "allowlist-historical")!.action).toMatch(/No allow-list change is needed/);
  });
  it("is silent about hygiene when nothing is wrong", () => {
    expect(ids(input({ hosts: [host("H", { costcenter: "x" })] }))).toEqual([]);
  });
  it("every adoption idea lists at least one event type", () => {
    for (const a of ADOPTION) expect(a.types.length).toBeGreaterThan(0);
  });
});
