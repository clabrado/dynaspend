// @vitest-environment jsdom
// Every rate / basis badge follows the active card: no "List price estimate" badge with a card, one on every dollar panel without. Also the null-term card in the app.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import acme from "./fixtures/acme-bourbon.json";
import his from "./fixtures/acme-bourbon-text-paste.json";
import type { Row } from "../data/model";
import { defaultSettings, makeStore } from "../data/settings";
import { makeRateCardStore } from "../data/rateCardStore";
import { RATE_CARD_KEY, serializeActiveCard, type ActiveCard } from "../data/rateApply";
import { validateRateCardValue } from "../data/rateCard";
import { candidateTypes, matchDeterministic } from "../data/rateMatch";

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


const PAGES = ["overview", "costcenters", "products", "entities"] as const;
const LIST_BADGE = /list[- ]price estimate/i;
const waitPage = async (tab: (typeof PAGES)[number]) => {
  fireEvent.click(screen.getByTestId(`tab-${tab}`));
  await screen.findByTestId(tab === "overview" ? "overview" : tab === "entities" ? "entities" : `groups-${tab === "costcenters" ? "costcenter" : "product"}`);
};
const badges = () => [...document.querySelectorAll(".cb-tag")].map((e) => e.textContent ?? "");

describe("rate badges with a card active", () => {
  it.each(PAGES)("%s: no 'List-price estimate' badge, and the basis tag says Contract rate", async (tab) => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    await waitPage(tab);
    expect(badges().filter((b) => LIST_BADGE.test(b))).toEqual([]);
    expect(document.body.textContent).not.toMatch(LIST_BADGE);
    if (tab !== "overview") expect(screen.getAllByTestId("rate-tag").map((e) => e.textContent)).toContain("Contract rate");
    if (tab === "entities") expect(screen.getByTestId("sort-cost").textContent).toBe("Cost");
  });
  it("the cost center drill page (Daily trend) says Contract rate too", async () => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    await waitPage("costcenters");
    fireEvent.click((await screen.findAllByTestId("costcenter-table-row"))[0]);
    const trend = await screen.findByTestId("group-trend");
    expect(trend.textContent).toMatch(/Contract rate/);
    expect(trend.textContent).not.toMatch(LIST_BADGE);
  });
  it("lines that fall back are named: 'List price on N' beside the Contract rate tag", async () => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    await waitPage("overview");
    expect((await screen.findAllByTestId("rate-tag-fallback"))[0].textContent).toMatch(/List price on \d/);
  });
});

describe("rate badges without a card", () => {
  it.each(PAGES)("%s: the list-price badge is there", async (tab) => {
    h.cards = makeRateCardStore(mem(), null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    await waitPage(tab);
    expect(badges().some((b) => LIST_BADGE.test(b))).toBe(true);
    if (tab === "entities") expect(screen.getByTestId("sort-cost").textContent).toBe("Est. cost");
  });
});

describe("a card with no contract term (text-paste output)", () => {
  const card = validateRateCardValue(his).card!;
  const text = serializeActiveCard({ version: 1, card, mapping: matchDeterministic(card, candidateTypes(TYPES)), appliedAt: "2026-12-03T15:00:00.000Z", appliedBy: "Example User", via: "app" } satisfies ActiveCard);
  it("applies, and the commit meter and the Rate card tab show the note", async () => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: text }), null);
    render(<App />);
    expect((await screen.findByTestId("kpi-spend")).textContent).toMatch(/contract rate/);
    const meter = await screen.findByTestId("meter-card-notes");
    expect(meter.textContent).toContain("The rate card has no contract term; the commit forecast uses the calendar year.");
    expect(meter.textContent).toMatch(/commit comes from Settings/);
    fireEvent.click(screen.getByTestId("tab-ratecard"));
    expect((await screen.findByTestId("card-null-notes")).textContent).toContain("The rate card has no contract term; the commit forecast uses the calendar year.");
    expect(screen.getByTestId("active-card").textContent).toMatch(/Not on the card/);
  });
  it("the card with a term shows no such note", async () => {
    h.cards = makeRateCardStore(mem({ [RATE_CARD_KEY]: activeText() }), null);
    render(<App />);
    await screen.findByTestId("kpi-spend");
    expect(screen.queryByTestId("meter-card-notes")).toBeNull();
  });
});
