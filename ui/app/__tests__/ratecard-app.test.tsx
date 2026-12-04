// @vitest-environment jsdom
// The rate card through the whole app: contract-rate labels, the intro equals the Overview, the upload and mapping flow, Assist degrading.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import acme from "./fixtures/acme-bourbon.json";
import dpsFixture from "./fixtures/acme-bourbon-dps.json";
import type { Row } from "../data/model";
import { defaultSettings, makeStore } from "../data/settings";
import { makeRateCardStore } from "../data/rateCardStore";
import { RATE_CARD_KEY, serializeActiveCard, type ActiveCard } from "../data/rateApply";
import { validateRateCardValue } from "../data/rateCard";
import { candidateTypes, matchDeterministic } from "../data/rateMatch";
import type { AssistOutcome } from "../data/assist";

const h = vi.hoisted((): { answer: (d: string) => Row[]; store: unknown; cards: unknown; assist: () => Promise<unknown> } => ({ answer: () => [], store: null, cards: null, assist: () => Promise.resolve(null) }));
vi.mock("../data/runner", () => ({ runDql: (d: string) => Promise.resolve(h.answer(d)), clearQueryCache: () => undefined }));
vi.mock("../data/settingsApi", () => ({ loadEnrichmentRules: () => Promise.resolve([]) }));
vi.mock("../data/stateClient", () => ({ get settingsStore() { return h.store; }, get rateCardStore() { return h.cards; } }));
vi.mock("../data/assist", async (orig) => ({ ...(await orig<typeof import("../data/assist")>()), suggestMappings: () => h.assist() }));

const { App } = await import("../App");
const HOST = "HOST-AAAAAAAAAAAAAAAA";
const TYPES = ["Full-Stack Monitoring", "AI Units"];
function billing(d: string): Row[] {
  if (d.startsWith("fetch dt.system.events, from: now()")) return TYPES.map((t) => ({ "event.type": t, first_event: "2026-10-04T19:45:00Z", last_event: "2026-12-02T20:00:00Z" }));
  if (d.startsWith("smartscapeNodes HOST")) return [{ id: HOST, name: "alpha", "dt.cost.costcenter": "team-x", "dt.cost.product": "prod-y" }];
  if (d.startsWith("smartscapeNodes K8S")) return [];
  if (d.includes("by: {event.type, host, app, dtapp, cc}") || d.includes("by: {event.type, host, app, dtapp, product}") || d.includes("by: {event.type, host, app, dtapp}"))
    return [{ "event.type": "Full-Stack Monitoring", host: HOST, app: "", dtapp: "", cc: "team-x", product: "prod-y", usage: 10000 }];
  if (d.includes("by: {event.type, day}")) return [{ "event.type": "Full-Stack Monitoring", day: "2026-12-01T00:00:00Z", usage: 10000 }];
  if (d.includes("summarize usage = sum(toDouble(usage)), events")) return [{ "event.type": "Full-Stack Monitoring", usage: 10000 }, { "event.type": "AI Units", usage: 100 }];
  return [];
}
const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { m, get: (k: string) => Promise.resolve(m.get(k) ?? null), set: (k: string, v: string) => { m.set(k, v); return Promise.resolve(); }, remove: (k: string) => { m.delete(k); return Promise.resolve(); } }; };
const card = validateRateCardValue(acme).card!;
const activeText = (): string => serializeActiveCard({ version: 1, card, mapping: matchDeterministic(card, candidateTypes(TYPES)), appliedAt: "2026-12-03T15:00:00.000Z", appliedBy: "Example User", via: "app" } satisfies ActiveCard);
const settingsStore = () => makeStore(mem({ "dynaspend.settings.v1": JSON.stringify({ ...defaultSettings(), example: false, setupDone: true }) }), null);

beforeEach(() => { window.history.pushState({}, "", "/?intro=0"); localStorage.clear(); h.answer = billing; h.store = settingsStore(); });
afterEach(cleanup);

const FSM = 10000 * 0.0087616; // 87.616; AI Units (entitled, no rate) stays at list: 100 x 0.1 = 10
describe("with a card active", () => {
  it("the Overview shows the contract rate total, labels it, flags list-price lines, and takes the commit from the card", async () => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    const kpi = await screen.findByTestId("kpi-spend");
    expect(kpi.textContent).toContain("$97.62");
    expect(kpi.textContent).toMatch(/contract rate/);
    expect(screen.getByTestId("foot").textContent).toMatch(/contract rate card from Acme Bourbon \(Order Form Q-100001/);
    expect(screen.getByTestId("meter-card-tag").textContent).toMatch(/Commit from rate card/);
    const caps = within(await screen.findByTestId("cap-table"));
    expect(caps.getAllByTestId("rate-contract").length).toBe(1);
    expect(caps.getAllByTestId("rate-entitled-no-rate").length).toBe(1); // AI Units
    expect(FSM + 10).toBeCloseTo(97.616, 3);
  });
  it("the intro figure equals the Overview figure with a card active", async () => {
    window.history.pushState({}, "", "/");
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    fireEvent.click(await screen.findByTestId("intro-go"));
    const fig = await screen.findByTestId("spend-figure");
    await waitFor(() => expect(fig.textContent).toBe("$97.62"), { timeout: 4000 });
    expect(screen.getAllByText(/Metered spend, .*contract rate/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("intro-skip"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain("$97.62");
  });
  it("without a card the same data is the list price", async () => {
    h.cards = makeRateCardStore(mem(), null);
    render(<App />);
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain("$110.00");
    expect(screen.getByTestId("foot").textContent).toMatch(/list price estimates/);
    expect(screen.queryByTestId("meter-card-tag")).toBeNull();
  });
  it("the Rate card tab shows the active card, the entitled list, and Remove returns to list prices", async () => {
    const st = mem({ [RATE_CARD_KEY]: activeText() });
    h.cards = makeRateCardStore(st, null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    fireEvent.click(screen.getByTestId("tab-ratecard"));
    expect((await screen.findByTestId("card-customer")).textContent).toBe("Acme Bourbon");
    expect(screen.getByTestId("entitled-list").textContent).toMatch(/AI Units/);
    fireEvent.click(screen.getByTestId("remove-card"));
    fireEvent.click(screen.getByTestId("confirm-remove"));
    await screen.findByTestId("no-card");
    expect(st.m.has(RATE_CARD_KEY)).toBe(false);
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain("$110.00");
  });
});

describe("manual upload", () => {
  const paste = async (text: string) => {
    render(<App />);
    await screen.findByTestId("kpi-spend");
    fireEvent.click(screen.getByTestId("tab-ratecard"));
    fireEvent.change(await screen.findByTestId("card-text"), { target: { value: text } });
    fireEvent.click(screen.getByTestId("check-card"));
  };
  it("rejects a bad card with line-addressed errors and applies nothing", async () => {
    h.cards = makeRateCardStore(mem(), null);
    const bad = JSON.parse(JSON.stringify(acme)); bad.rates[3].price_per_unit = "x";
    await paste(JSON.stringify(bad));
    expect((await screen.findByTestId("card-errors")).textContent).toContain("rates[3].price_per_unit: expected number");
    expect(screen.queryByTestId("apply-card")).toBeNull();
  });
  it("maps by name first, asks Assist only for the rest, makes the user confirm, then applies and stores", async () => {
    const st = mem();
    h.cards = makeRateCardStore(st, null);
    let asked: string[] = [];
    h.assist = () => { asked = ["called"]; const o: AssistOutcome = { status: "ok", result: { mappings: [{ rate_capability: "Log Monitoring Classic - SaaS", billing_type: "AI Units", method: "assist", confidence: 0.4, rationale: "a guess" }], rejected: [] } }; return Promise.resolve(o); };
    await paste(JSON.stringify(acme));
    await screen.findByTestId("preview");
    await waitFor(() => expect(screen.getByTestId("assist-note").textContent).toMatch(/Assist suggested 1 of 6/));
    expect(asked).toEqual(["called"]);
    const apply = screen.getByTestId<HTMLButtonElement>("apply-card");
    expect(apply.disabled).toBe(true); // an unconfirmed Assist suggestion blocks Apply
    expect(screen.getByTestId("assist-why").textContent).toMatch(/Suggested by Assist, 40%\. a guess/);
    const row = screen.getAllByTestId("preview-row").find((r) => r.getAttribute("data-method") === "assist")!;
    expect(within(row).getByText("Unit mismatch")).toBeTruthy(); // log records vs units: caught, not applied
    fireEvent.click(within(row).getByTestId("confirm-line"));
    await waitFor(() => expect((screen.getByTestId<HTMLButtonElement>("apply-card")).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("apply-card"));
    await waitFor(() => expect(st.m.has(RATE_CARD_KEY)).toBe(true));
    const stored = JSON.parse(st.m.get(RATE_CARD_KEY)!) as { mapping: { rate_capability: string }[] };
    expect(stored).toMatchObject({ version: 1, via: "app", card: { customer: "Acme Bourbon" } });
    expect(stored.mapping.find((m) => m.rate_capability === "Full-Stack Monitoring - SaaS")).toMatchObject({ billing_type: "Full-Stack Monitoring", method: "exact" });
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain("$97.62");
  });
  it("Assist unavailable: a quiet note, dropdowns still work, and a manual choice applies", async () => {
    const st = mem();
    h.cards = makeRateCardStore(st, null);
    h.assist = () => Promise.resolve({ status: "unavailable", reason: "Assist is not permitted for this app (scope davis-copilot:conversations:execute is missing or not granted)" } satisfies AssistOutcome);
    await paste(JSON.stringify(acme));
    await waitFor(() => expect(screen.getByTestId("assist-note").textContent).toMatch(/not permitted.*Choose the capability/));
    expect(screen.queryByTestId("confirm-line")).toBeNull();
    const row = screen.getAllByTestId("preview-row").find((r) => r.textContent.startsWith("Serverless Functions Classic"))!;
    fireEvent.change(within(row).getByTestId("map-select"), { target: { value: "AI Function Standard Call" } });
    expect(row.getAttribute("data-method")).toBe("manual");
    expect(row.getAttribute("data-status")).toBe("applied");
    fireEvent.click(screen.getByTestId("apply-card"));
    await waitFor(() => expect(st.m.has(RATE_CARD_KEY)).toBe(true));
  });
  it("blocks Apply while two lines map to one capability", async () => {
    h.cards = makeRateCardStore(mem(), null);
    h.assist = () => Promise.resolve({ status: "unavailable", reason: "Assist did not answer" } satisfies AssistOutcome);
    await paste(JSON.stringify(acme));
    await screen.findByTestId("preview");
    const row = screen.getAllByTestId("preview-row").find((r) => r.textContent.startsWith("Custom Events Classic"))!;
    fireEvent.change(within(row).getByTestId("map-select"), { target: { value: "Full-Stack Monitoring" } });
    expect(row.getAttribute("data-status")).toBe("conflict");
    expect((screen.getByTestId<HTMLButtonElement>("apply-card")).disabled).toBe(true);
  });
  it("accepts the dps-rate-card output directly: applies it and shows its order form files", async () => {
    const st = mem();
    h.cards = makeRateCardStore(st, null);
    h.assist = () => Promise.resolve({ status: "unavailable", reason: "Assist did not answer" } satisfies AssistOutcome);
    await paste(JSON.stringify(dpsFixture));
    await screen.findByTestId("preview");
    expect(screen.queryByTestId("card-errors")).toBeNull();
    expect(screen.getByTestId("preview").textContent).toMatch(/Order Form Acme Bourbon DPS Order Form/);
    fireEvent.click(screen.getByTestId("apply-card"));
    await waitFor(() => expect(st.m.has(RATE_CARD_KEY)).toBe(true));
    expect((await screen.findByTestId("card-sources")).textContent).toMatch(/Acme Bourbon DPS Order Form \(fully executed\)\.pdf \(New, order 00000001\), 30 rate rows/);
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain("$97.62");
  });
});
