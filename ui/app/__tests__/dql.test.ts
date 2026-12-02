import { describe, expect, it } from "vitest";
import * as D from "../data/dql";

const W = { from: "2026-11-25T22:00:00Z", to: "2026-12-02T22:00:00Z" };
const all = [D.baseTotalsDql(W), D.baseDailyDql(W), D.entityDql(W), D.workflowSpmDql(W), D.metricsDailyDql(W), D.tracesDql(W), D.discoveryDql(), D.hostsDql(), D.clustersDql(), D.neighbourhoodDql("HOST-AAAAAAAAAAAAAAAA"), D.entityDailyDql(W, "host", "HOST-AAAAAAAAAAAAAAAA")];

describe("DQL builders", () => {
  it("base queries filter billing events, dedup and read to end+2h", () => {
    const q = D.baseTotalsDql(W);
    expect(q).toContain('event.kind == "BILLING_USAGE_EVENT"');
    expect(q).toContain("dedup {event.id, event.type}");
    expect(q).toContain('to: toTimestamp("2026-12-03T00:00:00Z")');
    expect(q).toContain("coalesce(usage.start, timestamp)");
    expect(q).toContain('toTimestamp("2026-11-25T22:00:00Z")');
  });
  it("leaves special types to the special queries", () => {
    for (const t of D.SPECIAL_TYPES) expect(D.baseTotalsDql(W)).toContain(JSON.stringify(t));
  });
  it("metrics ingest reads to end+5h, filters usage.start, bounds both timeseries and deducts included volume", () => {
    const q = D.metricsDailyDql(W);
    expect(q).toContain('to: toTimestamp("2026-12-03T03:00:00Z")');
    expect(q).toContain("usage.start >= toTimestamp");
    expect(q).toContain("dt.billing.full_stack_monitoring.usage");
    expect(q).toContain("dt.billing.infrastructure_monitoring.usage");
    // makeTimeseries and both timeseries carry explicit from/to
    expect((q.match(/from: toTimestamp/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
  it("traces ingest bounds the timeseries and uses the included Full-Stack volume", () => {
    const q = D.tracesDql(W);
    expect(q).toContain("dt.billing.traces.maximum_included_fullstack_volume_per_minute");
    expect((q.match(/from: toTimestamp\("2026-11-25T22:00:00Z"\), to: toTimestamp\("2026-12-02T22:00:00Z"\)/g) ?? []).length).toBe(3);
  });
  it("never passes a plain string as a time bound", () => {
    for (const q of all) expect(q).not.toMatch(/(from|to): "/);
  });
  it("entity query reads the host from either field and blanks the record-typed Retain fields", () => {
    const q = D.entityDql(W);
    expect(q).toContain("coalesce(dt.smartscape.host, dt.entity.host)");
    expect(q).toContain('contains(event.type, "Retain")');
    expect(q).toContain("client.application_context");
  });
  it("never aggregates cost center and product in one query (positive control included)", () => {
    const both = (q: string) => /by: \{[^}]*\bcc\b[^}]*\}/.test(q) && /by: \{[^}]*\bproduct\b[^}]*\}/.test(q);
    expect(both("| summarize usage = sum(usage), by: {event.type, host, cc, product}")).toBe(true);
    const qs = [D.entityDql(W), D.entityDql(W, "costcenter"), D.entityDql(W, "product"), D.entityDayDql(W, "costcenter"), D.entityDayDql(W, "product")];
    for (const q of qs) expect(both(q)).toBe(false);
    expect(D.entityDql(W)).not.toMatch(/dt\.cost\./);
    expect(D.entityDql(W, "costcenter")).toContain("dt.cost.costcenter");
    expect(D.entityDql(W, "costcenter")).not.toContain("dt.cost.product");
    expect(D.entityDql(W, "product")).toContain("by: {event.type, host, app, dtapp, product}");
  });
  it("drill-in filters escape the id", () => {
    const q = D.entityDailyDql(W, "host", 'HOST-"; drop');
    expect(q).toContain(JSON.stringify('HOST-"; drop'));
  });
  it("neighbourhood and host queries use Smartscape, not classic entity tables", () => {
    expect(D.hostsDql()).toContain("smartscapeNodes HOST");
    expect(D.neighbourhoodDql("HOST-AAAAAAAAAAAAAAAA")).toContain("smartscapeEdges");
    for (const q of all) expect(q).not.toContain("fetch dt.entity.");
  });
});
