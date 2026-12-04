import { describe, expect, it } from "vitest";
import acme from "./fixtures/acme-bourbon.json";
import { validateRateCardValue } from "../data/rateCard";
import { buildAssistPrompt, buildPreview, candidateTypes, entitledTypes, matchDeterministic, normalizeName, parseAssistResponse, pricesFromPreview, stripSaas, unitFit, unmatchedLines } from "../data/rateMatch";
import { suggestMappings, unavailableReason } from "../data/assist";

const card = validateRateCardValue(acme).card!;
const cands = candidateTypes([]);

describe("name matching", () => {
  it("normalizes SaaS suffix, Insights, ampersand, case and punctuation", () => {
    expect(normalizeName("Real User Monitoring with Session Replay & Insights - SaaS")).toBe("real user monitoring with session replay");
    expect(normalizeName("Third-Party Synthetic API Ingestion with Insights - SaaS")).toBe(normalizeName("Third-Party Synthetic API Ingestion"));
    expect(normalizeName("Log Management & Analytics - Ingest & Process - SaaS")).toBe(normalizeName("log management and analytics ingest and process"));
    expect(stripSaas("Metrics - Query - SaaS")).toBe("Metrics - Query");
  });
  it("matches 24 of 30 Acme lines by name (18 exact, 6 normalized) and leaves Metrics - Query plus the 5 Classic lines for the next step", () => {
    const m = matchDeterministic(card, cands);
    expect(m.filter((x) => x.method === "exact")).toHaveLength(18);
    expect(m.filter((x) => x.method === "normalized")).toHaveLength(6);
    expect(unmatchedLines(card, m).map((l) => l.capability)).toEqual(["Metrics - Query - SaaS", "Custom Metrics Classic - SaaS", "Log Monitoring Classic - SaaS", "Custom Traces Classic - SaaS", "Custom Events Classic - SaaS", "Serverless Functions Classic - SaaS"]);
    expect(m.find((x) => x.rate_capability === "Real User Monitoring with Insights - SaaS")).toMatchObject({ billing_type: "Real User Monitoring", method: "normalized" });
    expect(m.find((x) => x.rate_capability === "Full-Stack Monitoring - SaaS")).toMatchObject({ billing_type: "Full-Stack Monitoring", method: "exact" });
  });
  it("never offers Files types as a target", () => { expect(cands.some((t) => t.startsWith("Files - "))).toBe(false); });
  it("maps the entitled-without-rate names to billing types", () => {
    const e = entitledTypes(card, cands);
    expect(e.types).toEqual(expect.arrayContaining(["Traces - Ingest & Process", "AI Units", "Code Monitoring", "Data Egress"]));
    expect(e.unmatched).toEqual([]);
  });
});

describe("units and preview", () => {
  it("accepts matching units and the app's own divisor name", () => {
    expect(unitFit("memory-gibibyte-hours", "Full-Stack Monitoring")).toMatchObject({ ok: true, scale: 1 });
    expect(unitFit("gibibytes", "Log Management & Analytics - Ingest & Process")).toMatchObject({ ok: true, scale: 1 });
    expect(unitFit("gibibyte-days", "Metrics - Retain")).toMatchObject({ ok: true });
    expect(unitFit("property-sessions", "Real User Monitoring Property")).toMatchObject({ ok: true });
  });
  it("converts a different size unit and refuses a different kind", () => {
    const f = unitFit("tebibytes", "Log Management & Analytics - Ingest & Process");
    expect(f.ok && f.scale).toBe(1 / 1024);
    expect(unitFit("mebibytes", "Data Egress")).toMatchObject({ ok: true, scale: 1024 });
    expect(unitFit("host-hours", "Full-Stack Monitoring").ok).toBe(false);
    expect(unitFit("furlongs", "Full-Stack Monitoring").ok).toBe(false);
  });
  it("flags unit mismatch, conflict and unmapped lines, and prices only the applied ones", () => {
    const m = matchDeterministic(card, cands);
    m.find((x) => x.rate_capability === "Custom Metrics Classic - SaaS")!.billing_type = "Metrics - Retain"; // gib-days vs data points
    m.find((x) => x.rate_capability === "Custom Events Classic - SaaS")!.billing_type = "Full-Stack Monitoring"; // conflicts with the exact line
    const p = buildPreview(card, m, ["Full-Stack Monitoring"]);
    expect(p.find((l) => l.capability === "Custom Metrics Classic - SaaS")?.status).toBe("conflict"); // Metrics - Retain also exact-matched
    expect(p.filter((l) => l.billingType === "Full-Stack Monitoring").map((l) => l.status)).toEqual(["conflict", "conflict"]);
    expect(p.find((l) => l.capability === "Log Monitoring Classic - SaaS")?.status).toBe("unmapped");
    const prices = pricesFromPreview(p);
    expect(prices["Full-Stack Monitoring"]).toBeUndefined();
    expect(prices["Infrastructure Monitoring"]).toBeCloseTo(0.0249797, 9);
  });
  it("reports a unit mismatch when the chosen capability is a different kind of unit", () => {
    const m = matchDeterministic(card, cands);
    m.find((x) => x.rate_capability === "Serverless Functions Classic - SaaS")!.billing_type = "Code Monitoring"; // invocations vs container-hours
    m.find((x) => x.rate_capability === "Serverless Functions Classic - SaaS")!.method = "manual";
    const l = buildPreview(card, m, []).find((x) => x.capability === "Serverless Functions Classic - SaaS")!;
    expect(l.status).toBe("unit-mismatch");
    expect(l.appPrice).toBeNull();
    expect(l.note).toMatch(/does not match the billing unit/);
  });
  it("marks a mapped capability this tenant never billed", () => {
    const l = buildPreview(card, matchDeterministic(card, cands), []).find((x) => x.capability === "Automation Workflow - SaaS")!;
    expect(l.status).toBe("applied");
    expect(l.seenInBilling).toBe(false);
    expect(l.note).toMatch(/not billed on this tenant/);
  });
});

describe("Assist reply parser", () => {
  const lines = ["Log Retention - SaaS", "Other - SaaS"];
  const valid = ["Log Management & Analytics - Retain", "Events - Retain"];
  const body = JSON.stringify({ mappings: [{ rate_capability: "Log Retention - SaaS", billing_capability: "Log Management & Analytics - Retain", confidence: 0.9, rationale: "same thing" }, { rate_capability: "Other - SaaS", billing_capability: null, confidence: 0.1, rationale: "none" }] });
  it("reads plain JSON", () => {
    const r = parseAssistResponse(body, valid, lines);
    expect(r.mappings).toEqual([{ rate_capability: "Log Retention - SaaS", billing_type: "Log Management & Analytics - Retain", method: "assist", confidence: 0.9, rationale: "same thing" }]);
    expect(r.rejected).toEqual([]);
  });
  it("reads fenced JSON and JSON inside prose", () => {
    expect(parseAssistResponse("```json\n" + body + "\n```", valid, lines).mappings).toHaveLength(1);
    expect(parseAssistResponse(`Sure! Here you go: ${body} Hope that helps {not json}`, valid, lines).mappings).toHaveLength(1);
  });
  it("reads a bare array and word confidences", () => {
    const arr = JSON.stringify([{ rate_capability: "Log Retention - SaaS", billing_capability: "Events - Retain", confidence: "high" }]);
    expect(parseAssistResponse(arr, valid, lines).mappings[0]).toMatchObject({ billing_type: "Events - Retain", confidence: 0.9 });
  });
  it("rejects invented capability names and lines nobody asked about", () => {
    const r = parseAssistResponse(JSON.stringify({ mappings: [{ rate_capability: "Log Retention - SaaS", billing_capability: "Made Up Capability" }, { rate_capability: "Surprise", billing_capability: "Events - Retain" }, { rate_capability: "Other - SaaS", billing_capability: "Events - Retain" }, { rate_capability: "Other - SaaS", billing_capability: "Events - Retain" }] }), valid, lines);
    expect(r.mappings.map((m) => m.rate_capability)).toEqual(["Other - SaaS"]);
    expect(r.rejected.map((x) => x.reason)).toEqual([expect.stringMatching(/not a billing capability/), expect.stringMatching(/not one of the lines/), expect.stringMatching(/answered twice/)]);
  });
  it("clamps confidence and tolerates junk", () => {
    expect(parseAssistResponse(JSON.stringify({ mappings: [{ rate_capability: "Other - SaaS", billing_capability: "Events - Retain", confidence: 150 }] }), valid, lines).mappings[0].confidence).toBe(1);
    expect(parseAssistResponse(JSON.stringify({ mappings: [{ rate_capability: "Other - SaaS", billing_capability: "Events - Retain", confidence: 85 }] }), valid, lines).mappings[0].confidence).toBeCloseTo(0.85, 6);
  });
  it("an empty, prose-only or broken reply is an error, never a mapping", () => {
    for (const t of ["", "I cannot help with that.", "{\"mappings\": [", "{\"foo\":1}"]) {
      const r = parseAssistResponse(t, valid, lines);
      expect(r.mappings).toEqual([]);
      expect(r.error).toBeTruthy();
    }
    expect(parseAssistResponse('{"mappings":[]}', valid, lines)).toEqual({ mappings: [], rejected: [] });
  });
  it("the prompt carries names and units only, no prices, no customer", () => {
    const prompt = buildAssistPrompt(card.rates.slice(25), cands);
    expect(prompt).toContain("Custom Metrics Classic - SaaS");
    expect(prompt).not.toMatch(/Acme|Q-100001|0\.0000012|122\.2|\$/i);
    expect(prompt).toContain("Full-Stack Monitoring");
  });
});

describe("Assist availability", () => {
  const line = card.rates[25];
  it("returns parsed suggestions when Assist answers", async () => {
    const r = await suggestMappings([line], cands, () => Promise.resolve(JSON.stringify({ mappings: [{ rate_capability: line.capability, billing_capability: "Metrics - Ingest & Process", confidence: 0.5, rationale: "x" }] })));
    expect(r).toMatchObject({ status: "ok" });
  });
  it("degrades to manual mapping when the scope is missing, the endpoint is 404, the network fails, or the reply is junk", async () => {
    const fail = (e: Error) => suggestMappings([line], cands, () => Promise.reject(e));
    expect(await fail(Object.assign(new Error("Forbidden"), { status: 403 }))).toMatchObject({ status: "unavailable", reason: expect.stringMatching(/scope davis-copilot:conversations:execute/) });
    expect(await fail(new Error("404 Not Found"))).toMatchObject({ status: "unavailable", reason: "Assist is not available on this tenant" });
    expect(await fail(new Error("network error"))).toMatchObject({ status: "unavailable", reason: "Assist could not be reached" });
    expect(await suggestMappings([line], cands, () => Promise.resolve("no json here"))).toMatchObject({ status: "unavailable" });
    expect(unavailableReason("boom")).toBe("Assist did not answer");
  });
  it("asks nothing when there is nothing to ask", async () => {
    let called = false;
    expect(await suggestMappings([], cands, () => { called = true; return Promise.resolve(""); })).toEqual({ status: "ok", result: { mappings: [], rejected: [] } });
    expect(called).toBe(false);
  });
});
