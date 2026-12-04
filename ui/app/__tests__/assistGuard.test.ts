// The Assist guard: rules enforced in code after the model answers. The wrong picks are the ones seen live on a real tenant
// (names and units only; no prices). The two good picks must survive.
import { describe, expect, it } from "vitest";
import acme from "./fixtures/acme-bourbon.json";
import { validateRateCardValue, type RateLine } from "../data/rateCard";
import { ASSIST_MIN_CONFIDENCE, buildAssistPrompt, candidateTypes, guardAssistMappings, matchDeterministic, opKind, parseAssistResponse, suspectMapping, type MapEntry } from "../data/rateMatch";
import { suggestMappings } from "../data/assist";

const card = validateRateCardValue(acme).card!;
const cands = candidateTypes([]);
const line = (capability: string, unit: string): RateLine => ({ category: "", capability, unit_quantity: 1, unit_of_measure: unit, price_per_block: 1, price_per_unit: 1 });
const exactTaken = new Set(matchDeterministic(card, cands).flatMap((m) => (m.billing_type ? [m.billing_type] : [])));
// On the tenant where the two good picks were made, those two targets were not yet mapped by name.
const freeTaken = new Set([...exactTaken].filter((t) => t !== "Events - Retain" && t !== "Automation Workflow"));
const pick = (rate_capability: string, billing_type: string, confidence: number): MapEntry => ({ rate_capability, billing_type, method: "assist", confidence });

const WRONG: [string, string, string, number][] = [
  ["Metrics - Query - SaaS", "gibibytes-scanned", "Metrics - Ingest & Process", 0.3],
  ["Custom Metrics Classic - SaaS", "metric data points", "Metrics - Ingest & Process", 0.85],
  ["Log Monitoring Classic - SaaS", "log records", "Log Management & Analytics - Ingest & Process", 0.7],
  ["Serverless Functions Classic - SaaS", "invocations", "AppEngine Functions - Small", 0.75],
  ["Custom Traces Classic - SaaS", "spans", "Traces - Ingest & Process", 0.6],
];
const GOOD: [string, string, string, number][] = [
  ["Event Storage Retention Gibibyte-Days - SaaS", "gibibyte-days", "Events - Retain", 0.9],
  ["Workflow Automation Execution Hours - SaaS", "workflow-hours", "Automation Workflow", 0.95],
];

describe("Assist guard", () => {
  it.each(WRONG)("drops the live wrong pick %s (%s) -> %s at %f", (name, unit, target, conf) => {
    const l = line(name, unit);
    const g = guardAssistMappings([pick(name, target, conf)], [l], exactTaken);
    expect(g.kept).toEqual([]);
    expect(g.dropped).toHaveLength(1);
    expect(g.dropped[0].reason.length).toBeGreaterThan(5);
    // Also with nothing taken: the rule that fires on its own is unit / operation / Classic / confidence, not only "already mapped".
    expect(suspectMapping(l, target, new Set(), conf)).not.toBeNull();
  });
  it.each(GOOD)("keeps the good pick %s (%s) -> %s", (name, unit, target, conf) => {
    const g = guardAssistMappings([pick(name, target, conf)], [line(name, unit)], freeTaken);
    expect(g.dropped).toEqual([]);
    expect(g.kept).toHaveLength(1);
    expect(g.kept[0].billing_type).toBe(target);
  });
  it("all five wrong picks together produce no suggestion, both good picks survive", () => {
    const lines = [...WRONG, ...GOOD].map(([n, u]) => line(n, u));
    const g = guardAssistMappings([...WRONG, ...GOOD].map(([n, , t, c]) => pick(n, t, c)), lines, freeTaken);
    expect(g.kept.map((m) => m.billing_type).sort()).toEqual(["Automation Workflow", "Events - Retain"]);
    expect(g.dropped).toHaveLength(5);
  });
  it("drops by confidence below 60% and by a missing confidence, keeps exactly 60%", () => {
    const l = line("Event Storage Retention Gibibyte-Days - SaaS", "gibibyte-days");
    expect(ASSIST_MIN_CONFIDENCE).toBe(0.6);
    expect(guardAssistMappings([pick(l.capability, "Events - Retain", 0.59)], [l]).kept).toEqual([]);
    expect(guardAssistMappings([pick(l.capability, "Events - Retain", 0.6)], [l]).kept).toHaveLength(1);
    expect(guardAssistMappings([{ rate_capability: l.capability, billing_type: "Events - Retain", method: "assist" }], [l]).kept).toEqual([]);
  });
  it("drops an operation mismatch (Query to Ingest, Retain to Query) and keeps a same-operation pick", () => {
    expect(suspectMapping(line("Events - Query - SaaS", "gibibytes-scanned"), "Events - Ingest & Process", new Set(), 0.9)).toMatch(/operation differs|does not match/);
    expect(suspectMapping(line("Foo Retention - SaaS", "gibibyte-days"), "Events - Query", new Set(), 0.9)).toMatch(/operation differs|does not match/);
    expect(opKind("Log Management & Analytics - Retain with Included Queries")).toBe("retain");
    expect(opKind("Events - Ingest & Process")).toBe("ingest");
    expect(opKind("Metrics - Query")).toBe("query");
    expect(opKind("Automation Workflow")).toBeNull();
  });
  it("gives a capability to one line only: the surer line keeps it", () => {
    const a = line("Event Storage Retention Gibibyte-Days - SaaS", "gibibyte-days"), b = line("Event Retention Days - SaaS", "gibibyte-days");
    const g = guardAssistMappings([pick(b.capability, "Events - Retain", 0.7), pick(a.capability, "Events - Retain", 0.9)], [a, b]);
    expect(g.kept.map((m) => m.rate_capability)).toEqual([a.capability]);
  });
  it("end to end: suggestMappings returns no suggestion for a model answer made of the five wrong picks", async () => {
    const lines = WRONG.map(([n, u]) => line(n, u));
    const reply = JSON.stringify({ mappings: WRONG.map(([n, , t, c]) => ({ rate_capability: n, billing_capability: t, confidence: Math.round(c * 100), rationale: "x" })) });
    const out = await suggestMappings(lines, cands, () => Promise.resolve(reply), exactTaken);
    expect(out.status).toBe("ok");
    if (out.status === "ok") { expect(out.result.mappings).toEqual([]); expect(out.result.rejected).toHaveLength(5); }
  });
  it("the parser reads a 0-100 confidence as a percent, not as 1", () => {
    const r = parseAssistResponse(JSON.stringify({ mappings: [{ rate_capability: "A", billing_capability: "Events - Retain", confidence: 30 }] }), cands, ["A"]);
    expect(r.mappings[0].confidence).toBeCloseTo(0.3, 6);
  });
  it("the prompt states the rules", () => {
    const p = buildAssistPrompt([line("Custom Metrics Classic - SaaS", "metric data points")], cands);
    expect(p).toMatch(/Classic/); expect(p).toMatch(/Query line to an Ingest/); expect(p).toMatch(/below 0\.6/); expect(p).toMatch(/same thing as the unit/);
  });
});
