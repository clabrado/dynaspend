import { describe, expect, it } from "vitest";
import type { HostCost, HostInfo } from "../data/allocation";
import type { Breakdown } from "../data/breakdown";
import { spendDelta } from "../data/delta";

const host = (id: string, o: Partial<HostInfo> = {}): HostInfo => ({ id, name: id, tags: {}, costcenter: "", product: "", cluster: "", cloud: "", hostGroup: "", hostType: "", ...o });
const br = (rows: { key: string; label: string; cost: number }[]): Breakdown => ({ rows } as Breakdown);
const hc = (h: HostInfo, cost: number): HostCost => ({ host: h, cost, byCapability: {}, costcenter: { value: h.costcenter, source: "Billed" }, product: { value: h.product, source: "Billed" } });

const a = host("HOST-A", { name: "alpha", costcenter: "team-x" });
const b = host("HOST-B", { name: "beta", costcenter: "team-z" });
const c = host("HOST-C", { name: "gamma" }); // untagged

describe("spendDelta", () => {
  it("returns only the untagged fix list when there is no previous period", () => {
    const d = spendDelta(br([{ key: "x", label: "team-x", cost: 10 }]), null, [hc(a, 10)], null, [a, c]);
    expect(d.movers).toEqual([]);
    expect(d.appeared).toEqual([]);
    expect(d.untagged.map((h) => h.id)).toEqual(["HOST-C"]);
  });
  it("ranks top movers by absolute delta and lists new and dropped keys", () => {
    const cur = br([{ key: "x", label: "team-x", cost: 30 }, { key: "z", label: "team-z", cost: 5 }]);
    const prev = br([{ key: "x", label: "team-x", cost: 10 }, { key: "old", label: "retired", cost: 8 }]);
    const d = spendDelta(cur, prev, [hc(a, 20), hc(b, 5)], [hc(a, 10)], [a, b, c]);
    expect(d.movers[0]).toMatchObject({ key: "x", delta: 20, previous: 10, current: 30 });
    expect(d.appeared.some((m) => m.key === "z" && m.kind === "costcenter")).toBe(true);
    expect(d.appeared.some((m) => m.key === "HOST-B" && m.kind === "host")).toBe(true);
    expect(d.disappeared.some((m) => m.key === "old" && m.previous === 8)).toBe(true);
    expect(d.untagged.map((h) => h.name)).toEqual(["gamma"]);
  });
  it("treats a host with a dt.cost.costcenter tag as tagged", () => {
    const tagged = host("HOST-D", { name: "delta", tags: { "dt.cost.costcenter": "team-x" } });
    const d = spendDelta(br([]), br([]), [], [], [tagged, c]);
    expect(d.untagged.map((h) => h.id)).toEqual(["HOST-C"]);
  });
});
