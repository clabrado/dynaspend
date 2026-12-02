import { describe, expect, it } from "vitest";
import { loadLandscape, loadPeriod, loadTotals, mapLimit, type Run } from "../data/load";
import { guard, isPermissionError, NEED_SCOPES, SourceError, errorText } from "../data/errors";
import { baseTotalsDql, discoveryDql, hostsDql, metricsDailyDql, tracesDql, clustersDql } from "../data/dql";
import { periodWindow } from "../data/period";

const forbidden = () => Object.assign(new Error("Forbidden"), { status: 403 });
const NOW = new Date("2026-12-02T22:12:00Z");

/** A fake Grail: answers by the shape of the DQL, so it exercises the real query builders. */
function fake(over: { fail?: (dql: string) => Error | null } = {}): { run: Run; seen: string[] } {
  const seen: string[] = [];
  const run: Run = (dql) => {
    seen.push(dql);
    const e = over.fail?.(dql);
    if (e) return Promise.reject(e);
    if (dql === discoveryDql()) return Promise.resolve([{ "event.type": "Full-Stack Monitoring", first_event: "2026-10-04T19:45:00Z", last_event: "2026-12-02T20:00:00Z" }]);
    if (dql === hostsDql()) return Promise.resolve([{ id: "HOST-AAAAAAAAAAAAAAAA", name: "h1", "k8s.cluster.name": "c1" }]);
    if (dql === clustersDql()) return Promise.resolve([{ id: "K8S_CLUSTER-AAAAAAAAAAAAAAAA", name: "c1" }]);
    if (dql.includes("makeTimeseries {total_usage")) return Promise.resolve([{ day: "2026-11-30T00:00:00Z", usage: 1e8 }]);
    if (dql.includes("ingested_bytes")) return Promise.resolve([{ "event.type": "Traces - Ingest & Process", usage: 1073741824 }]);
    if (dql.includes("summarize usage = sum(toDouble(usage)), events")) return Promise.resolve([{ "event.type": "Full-Stack Monitoring", usage: "1000" }]);
    return Promise.resolve([]);
  };
  return { run, seen };
}

describe("permission handling", () => {
  it("recognises 401/403 by status and by text", () => {
    expect(isPermissionError(forbidden())).toBe(true);
    expect(isPermissionError({ response: { status: 403 } })).toBe(true);
    expect(isPermissionError(new Error("Insufficient permissions to execute the query"))).toBe(true);
    expect(isPermissionError(new Error("syntax error near x"))).toBe(false);
  });
  it("names the scope at the call site", async () => {
    const e = await guard("smartscape", () => Promise.reject(forbidden())).catch((x: unknown) => x as SourceError);
    expect(e).toBeInstanceOf(SourceError);
    expect(e.permission).toBe(true);
    expect(e.message).toContain(NEED_SCOPES.smartscape[0]);
    expect(errorText(e)).toContain("storage:smartscape:read");
    const plain = await guard("billing", () => Promise.reject(new Error("boom"))).catch((x: unknown) => x as SourceError);
    expect(plain.permission).toBe(false);
    expect(plain.message).toContain("boom");
  });
  it("maps each source to its least-privilege scope", () => {
    expect(NEED_SCOPES.billing).toEqual(["storage:system:read", "storage:buckets:read"]);
    expect(NEED_SCOPES.metrics).toEqual(["storage:metrics:read"]);
    expect(NEED_SCOPES.rules).toEqual(["settings:objects:read"]);
    expect(NEED_SCOPES.state).toEqual(["state:app-states:read", "state:app-states:write"]);
  });
});

describe("landscape discovery", () => {
  it("discovers event types, hosts, clusters and the data start", async () => {
    const l = await loadLandscape(fake().run);
    expect(l.discovery.eventTypes).toEqual(["Full-Stack Monitoring"]);
    expect(l.hosts.size).toBe(1);
    expect(l.k8sClusters).toBe(1);
    expect(l.clusterIds.get("c1")).toBe("K8S_CLUSTER-AAAAAAAAAAAAAAAA");
    expect(l.discovery.firstEvent).toBe("2026-10-04T19:45:00Z");
    expect(l.warnings).toEqual([]);
  });
  it("a Smartscape 403 becomes a warning that names the scope, not a failure", async () => {
    const l = await loadLandscape(fake({ fail: (d) => (d.startsWith("smartscape") ? forbidden() : null) }).run);
    expect(l.hosts.size).toBe(0);
    expect(l.discovery.eventTypes).toHaveLength(1);
    expect(l.warnings.join(" ")).toContain("storage:smartscape:read");
  });
  it("a billing 403 stops the app and names the billing scopes", async () => {
    await expect(loadLandscape(fake({ fail: (d) => (d.includes("BILLING_USAGE_EVENT") ? forbidden() : null) }).run)).rejects.toThrow(/storage:system:read/);
  });
  it("no billing events at all yields an empty discovery, which the UI explains", async () => {
    const l = await loadLandscape(() => Promise.resolve([]));
    expect(l.discovery.eventTypes).toEqual([]);
    expect(l.discovery.firstEvent).toBeNull();
  });
});

describe("period loading", () => {
  it("runs the ingest queries once per 14-day window and sums the windows", async () => {
    const win = periodWindow("1m", NOW, null);
    const { run, seen } = fake();
    const t = await loadTotals(run, win);
    expect(t.windows).toBe(3);
    expect(seen.filter((q) => q.includes("makeTimeseries {total_usage"))).toHaveLength(3);
    expect(seen.filter((q) => q.includes("ingested_bytes"))).toHaveLength(3);
    expect(t.raw.get("Metrics - Ingest & Process")).toBe(3e8);
    expect(t.raw.get("Traces - Ingest & Process")).toBe(3 * 1073741824);
    expect(t.warnings).toEqual([]);
  });
  it("a failed Metrics window is a warning and is left out, never counted as zero", async () => {
    const win = periodWindow("1m", NOW, null);
    const t = await loadTotals(fake({ fail: (d) => (d.includes("makeTimeseries {total_usage") ? forbidden() : null) }).run, win);
    expect(t.raw.has("Metrics - Ingest & Process")).toBe(false);
    expect(t.warnings.join(" ")).toMatch(/Metrics ingest could not be measured in 3 of 3 windows.*storage:metrics:read/);
  });
  it("a failed base query fails the load", async () => {
    await expect(loadTotals(fake({ fail: (d) => (d === baseTotalsDql(periodWindow("1w", NOW, null)) ? new Error("down") : null) }).run, periodWindow("1w", NOW, null))).rejects.toThrow(/down/);
  });
  it("loadPeriod returns base daily, entity rows and totals", async () => {
    const p = await loadPeriod(fake().run, periodWindow("1w", NOW, null));
    expect(p.raw.get("Full-Stack Monitoring")).toBe(1000);
    expect(p.windows).toBe(1);
  });
  it("uses explicit bounds in the ingest queries it runs", async () => {
    const win = periodWindow("1w", NOW, null);
    const { run, seen } = fake();
    await loadTotals(run, win);
    expect(seen).toContain(metricsDailyDql(win));
    expect(seen).toContain(tracesDql(win));
  });
});

describe("mapLimit", () => {
  it("keeps order and never exceeds the limit", async () => {
    let live = 0, peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return n * 2; });
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});
