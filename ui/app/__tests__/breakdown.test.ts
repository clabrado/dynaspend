import { describe, expect, it } from "vitest";
import { buildBreakdown } from "../data/breakdown";
import { buildLedger, type HostInfo } from "../data/allocation";
import { defaultRates } from "../data/rates";
import type { EntityRow } from "../data/model";
import { breakdownLines } from "../pages/Groups";

const rates = defaultRates();
const host = (id: string, o: Partial<HostInfo> = {}): HostInfo => ({ id, name: id.toLowerCase(), tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "", ...o });
const row = (o: Partial<EntityRow>): EntityRow => ({ type: "Full-Stack Monitoring", host: "", app: "", dtapp: "", cc: "", product: "", usage: 100, ...o });
const hs = new Map([host("A", { costcenter: "cc-a", product: "p-1" }), host("B", { costcenter: "cc-a", product: "p-2" }), host("C", { costcenter: "cc-c", product: "p-1" })].map((h) => [h.id, h]));
// Cost center rows and product rows come from separate queries.
const ccRows = [row({ host: "A", cc: "not-allowlisted" }), row({ host: "B", cc: "cc-a", usage: 300 }), row({ host: "C", cc: "not-allowlisted", usage: 50 }), row({ host: "Z", cc: "not-allowlisted", usage: 20 }), row({ type: "Events - Query", usage: 1073741824 })];

function ledger(rows: EntityRow[], kind: "costcenter" | "product", dayRows: EntityRow[] = []) {
  return buildLedger({ entityRows: rows, dayRows, extraShared: new Map(), hosts: hs, rules: [], rates, proportionalShared: false, dimension: { kind } });
}

describe("cost center breakdown", () => {
  const l = ledger(ccRows, "costcenter");
  const b = buildBreakdown("costcenter", l, []);
  it("table lines (cost centers + shared + not allow-listed + unassigned) add up to the period total", () => {
    const lines = breakdownLines(b);
    expect(lines.reduce((s, x) => s + x.cost, 0)).toBeCloseTo(b.total, 9);
    expect(lines.map((x) => x.kind)).toContain("shared");
    expect(lines.map((x) => x.kind)).toContain("notallow");
  });
  it("names spend from the host while the bill says not-allowlisted, and labels it", () => {
    const a = b.rows.find((r) => r.key === "cc-a")!;
    expect(a.source).toBe("Billed");
    expect(a.cost).toBeGreaterThan(0);
    expect(b.pendingSpend).toBeGreaterThan(0);
    expect(b.rows.find((r) => r.key === "cc-c")!.pending).toBe(true);
  });
  it("positive control: the sum check fails when a line is dropped", () => {
    const lines = breakdownLines(b).filter((x) => x.kind !== "shared");
    expect(Math.abs(lines.reduce((s, x) => s + x.cost, 0) - b.total)).toBeGreaterThan(1e-6);
  });
  it("reports no daily series when none was supplied (not a zero trend)", () => {
    expect(b.hasDaily).toBe(false);
  });
  it("builds a daily series per row when day rows exist", () => {
    const d = buildBreakdown("costcenter", ledger(ccRows, "costcenter", [row({ host: "B", cc: "cc-a", day: "2026-12-01", usage: 100 }), row({ host: "B", cc: "cc-a", day: "2026-12-02", usage: 200 })]), []);
    expect(d.hasDaily).toBe(true);
    expect(d.rows.find((r) => r.key === "cc-a")!.daily.length).toBe(2);
  });
});

describe("product breakdown reads its own rows, never the cost center ones", () => {
  it("groups by product and lists the cost centers inside", () => {
    const prodRows = [row({ host: "A", product: "p-1" }), row({ host: "B", product: "p-2", usage: 300 })];
    const l = ledger(prodRows, "product");
    const hc = [{ host: hs.get("A")!, cost: 1, byCapability: {}, costcenter: { value: "cc-a", source: "Billed" as const }, product: { value: "p-1", source: "Billed" as const } }];
    const b = buildBreakdown("product", l, hc);
    expect(b.rows.map((r) => r.key).sort()).toEqual(["p-1", "p-2"]);
    expect(b.rows.find((r) => r.key === "p-1")!.others[0].name).toBe("cc-a");
  });
});
