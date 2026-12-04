// @vitest-environment jsdom
// Whole-app tests with the Grail runner, the settings API and the state client replaced by fakes.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Row } from "../data/model";
import { defaultSettings, makeStore, type StateApi } from "../data/settings";

type Answer = (d: string) => Row[] | Error;
const h = vi.hoisted((): { answer: Answer; store: unknown } => ({ answer: () => [], store: null }));
const noCard = { load: () => Promise.resolve({ active: null, where: "none" }), save: () => Promise.resolve("app state"), remove: () => Promise.resolve("app state") };
vi.mock("../data/runner", () => ({ runDql: (d: string) => { const r = h.answer(d); return r instanceof Error ? Promise.reject(r) : Promise.resolve(r); }, clearQueryCache: () => undefined }));
vi.mock("../data/settingsApi", () => ({ loadEnrichmentRules: () => Promise.resolve([]) }));
vi.mock("../data/stateClient", () => ({ get settingsStore() { return h.store; }, rateCardStore: noCard }));

const { App } = await import("../App");

const HOST = "HOST-AAAAAAAAAAAAAAAA";
function billing(d: string, o: { hosts?: Row[]; cc?: string; product?: string } = {}): Row[] | Error {
  if (d.startsWith("fetch dt.system.events, from: now()")) return [{ "event.type": "Full-Stack Monitoring", first_event: "2026-10-04T19:45:00Z", last_event: "2026-12-02T20:00:00Z" }];
  if (d.startsWith("smartscapeNodes HOST")) return o.hosts ?? [{ id: HOST, name: "alpha", "dt.cost.costcenter": "team-x", "dt.cost.product": "prod-y" }];
  if (d.startsWith("smartscapeNodes K8S")) return [];
  if (d.includes("by: {event.type, host, app, dtapp, cc}")) return [{ "event.type": "Full-Stack Monitoring", host: HOST, app: "", dtapp: "", cc: o.cc ?? "not-allowlisted", usage: 10000 }];
  if (d.includes("by: {event.type, host, app, dtapp, product}")) return [{ "event.type": "Full-Stack Monitoring", host: HOST, app: "", dtapp: "", product: o.product ?? "not-allowlisted", usage: 10000 }];
  if (d.includes("by: {event.type, host, app, dtapp}")) return [{ "event.type": "Full-Stack Monitoring", host: HOST, app: "", dtapp: "", usage: 10000 }];
  if (d.includes("by: {event.type, day}")) return [{ "event.type": "Full-Stack Monitoring", day: "2026-12-01T00:00:00Z", usage: 10000 }];
  if (d.includes("summarize usage = sum(toDouble(usage)), events")) return [{ "event.type": "Full-Stack Monitoring", usage: 10000 }];
  return [];
}
const memState = (initial: string | null = null): StateApi & { saved: string | null } => { const s = { saved: initial, get: () => Promise.resolve(s.saved), set: (_k: string, v: string) => { s.saved = v; return Promise.resolve(); } }; return s; };

beforeEach(() => { window.history.pushState({}, "", "/?intro=0"); localStorage.clear(); });
afterEach(cleanup);

describe("App", () => {
  it("first run: shows the in-place setup with EXAMPLE values, and 'use example' saves and dismisses it", async () => {
    const st = memState();
    h.store = makeStore(st, null);
    h.answer = (d) => billing(d);
    render(<App />);
    const setup = await screen.findByTestId("setup");
    expect(setup.textContent).toMatch(/EXAMPLE/);
    expect(setup.closest("dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("setup-example"));
    await waitFor(() => expect(screen.queryByTestId("setup")).toBeNull());
    expect(JSON.parse(st.saved!)).toMatchObject({ example: true, setupDone: true });
    expect(await screen.findByTestId("example-tag")).toBeTruthy();
  });
  it("first run: saving real values clears the EXAMPLE label", async () => {
    const st = memState();
    h.store = makeStore(st, null);
    h.answer = (d) => billing(d);
    render(<App />);
    await screen.findByTestId("setup");
    fireEvent.change(screen.getByLabelText("Commit amount"), { target: { value: "12345" } });
    fireEvent.click(screen.getByTestId("setup-save"));
    await waitFor(() => expect(screen.queryByTestId("setup")).toBeNull());
    expect(JSON.parse(st.saved!)).toMatchObject({ commitAmount: 12345, example: false, setupDone: true });
    await screen.findByTestId("meter");
    expect(screen.queryByTestId("example-tag")).toBeNull();
  });
  it("does not prompt again once settings are saved", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d);
    render(<App />);
    await screen.findByTestId("ledger");
    expect(screen.queryByTestId("setup")).toBeNull();
  });
  it("discovers the tenant and shows the allow-list banner with the exact entity values", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d);
    render(<App />);
    const banner = await screen.findByTestId("allowlist-banner");
    expect(banner.textContent).toMatch(/not retagged/);
    expect(banner.textContent).toMatch(/may still need to be added/);
    fireEvent.click(screen.getByText(/Names and JSON/));
    expect(screen.getByTestId("allowlist-json").textContent).toContain("team-x");
    expect(screen.getByTestId("allowlist-json").textContent).toContain("prod-y");
    expect(screen.getByTestId("discovery").textContent).toMatch(/Discovered 1 billing event types, 1 hosts/);
    const rows = await screen.findAllByTestId("ledger-table-row");
    expect(rows[0].textContent).toContain("team-x");
    expect(rows[0].textContent).toContain("Pre-allow-list (historical)");
  });
  it("no cost centers anywhere: the ledger falls back and says which dimension and why", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d, { cc: "", hosts: [{ id: HOST, name: "alpha", "host.group.name": "grp-1" }] });
    render(<App />);
    const note = await screen.findByTestId("ledger-fallback");
    expect(note.textContent).toMatch(/host group/);
    expect((await screen.findAllByTestId("ledger-table-row"))[0].textContent).toContain("grp-1");
  });
  it("403 on billing events: names the scopes instead of breaking", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => (d.includes("BILLING_USAGE_EVENT") ? Object.assign(new Error("Forbidden"), { status: 403 }) : []);
    render(<App />);
    const err = await screen.findByTestId("load-error");
    expect(err.textContent).toContain("storage:system:read");
    expect(err.textContent).toMatch(/Permission missing/);
  });
  it("403 on Smartscape only: the app still loads and warns, naming the scope", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => (d.startsWith("smartscape") ? Object.assign(new Error("Forbidden"), { status: 403 }) : billing(d));
    render(<App />);
    const w = await screen.findByTestId("landscape-warning");
    expect(w.textContent).toContain("storage:smartscape:read");
    await screen.findByTestId("ledger");
  });
  it("a tenant with no billing events gets an explanation, not an empty page", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = () => [];
    render(<App />);
    expect((await screen.findByTestId("no-billing")).textContent).toContain("No billing usage events");
  });
  it("intro spend figure equals the overview total for the same period", async () => {
    window.history.pushState({}, "", "/");
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d);
    render(<App />);
    fireEvent.click(await screen.findByTestId("intro-go"));
    const fig = await screen.findByTestId("spend-figure");
    await waitFor(() => expect(fig.textContent).toMatch(/\$/), { timeout: 4000 });
    await waitFor(() => expect(fig.textContent).toBe("$100.00"), { timeout: 4000 });
    const introFigure = fig.textContent;
    fireEvent.click(screen.getByTestId("intro-skip"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain(introFigure);
  });
  it("a billed cost-center key is labelled billed, not from host", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d, { cc: "team-x", product: "prod-y" });
    render(<App />);
    const rows = await screen.findAllByTestId("ledger-table-row");
    expect(rows[0].textContent).toContain("team-x");
    expect(rows[0].textContent).toMatch(/Billed/);
    expect(rows[0].textContent).not.toMatch(/pre-allow-list|from host|pending allow list/i);
    expect(screen.queryByTestId("allowlist-banner")).toBeNull();
    fireEvent.click(screen.getByTestId("tab-costcenters"));
    const table = await screen.findByTestId("costcenter-table");
    expect(table.textContent).toMatch(/billed/i);
    expect(table.textContent).not.toMatch(/pre-allow-list \(historical\)/);
  });
  it("changing the period re-runs the queries, and an empty capability shows an empty state", async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    const seen: string[] = [];
    h.answer = (d) => { seen.push(d); return billing(d); };
    render(<App />);
    await screen.findByTestId("ledger");
    const before = seen.filter((q) => q.includes("by: {event.type, host, app")).length;
    fireEvent.click(screen.getByTestId("period-1d"));
    await waitFor(() => expect(seen.filter((q) => q.includes("by: {event.type, host, app")).length).toBe(before + 6));
    expect(await screen.findByTestId("queryapp-table")).toBeTruthy();
    expect(screen.getByText("No query usage in this window.")).toBeTruthy();
  });
});

describe("Cost centers and Products tabs", () => {
  const open = async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = (d) => billing(d);
    render(<App />);
    await screen.findByTestId("ledger");
  };
  it("lists cost centers with a total that equals the period total, and labels the allow-list state", async () => {
    await open();
    fireEvent.click(screen.getByTestId("tab-costcenters"));
    const table = await screen.findByTestId("costcenter-table");
    expect(table.textContent).toMatch(/team-x/);
    expect(table.textContent).toMatch(/pre-allow-list \(historical\)/);
    expect(screen.getByTestId("source-legend").textContent).toMatch(/pre-allow-list \(historical\)/);
    expect(screen.getByTestId("kpi-allow").textContent).toMatch(/historical/);
    const total = screen.getByTestId("groups-total-value").textContent;
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect((await screen.findByTestId("kpi-spend")).textContent).toContain((total ?? "").replace("Total ", ""));
  });
  it("drills from a cost center to its hosts, then to the entity, and back", async () => {
    await open();
    fireEvent.click(screen.getByTestId("tab-costcenters"));
    fireEvent.click((await screen.findAllByTestId("costcenter-table-row"))[0]);
    const drill = await screen.findByTestId("group-drill");
    expect(drill.getAttribute("data-group")).toBe("team-x");
    expect(screen.getByTestId("group-others").textContent).toMatch(/prod-y/);
    fireEvent.click(screen.getByTestId("group-entity-table-row"));
    expect(await screen.findByTestId("drill")).toBeTruthy();
    expect(screen.getByTestId("drill-close").textContent).toMatch(/Back to team-x/);
    fireEvent.click(screen.getByTestId("drill-close"));
    expect(await screen.findByTestId("group-drill")).toBeTruthy();
    fireEvent.click(screen.getByTestId("group-back"));
    expect(await screen.findByTestId("costcenter-table")).toBeTruthy();
  });
  it("products tab reads its own ledger and drills to the cost centers inside", async () => {
    await open();
    fireEvent.click(screen.getByTestId("tab-products"));
    fireEvent.click((await screen.findAllByTestId("product-table-row"))[0]);
    const drill = await screen.findByTestId("group-drill");
    expect(drill.getAttribute("data-group")).toBe("prod-y");
    expect(screen.getByTestId("group-others").textContent).toMatch(/team-x/);
  });
  it("shows 'not measured', not a flat zero, when the daily query returned nothing", async () => {
    await open();
    fireEvent.click(screen.getByTestId("tab-costcenters"));
    const table = await screen.findByTestId("costcenter-table");
    expect(table.textContent).toMatch(/not measured/);
  });
});

describe("filters, export and admin insights", () => {
  const HOST2 = "HOST-BBBBBBBBBBBBBBBB";
  const two = (d: string) => {
    if (d.startsWith("smartscapeNodes HOST")) return [
      { id: HOST, name: "alpha", "dt.cost.costcenter": "team-x", "dt.cost.product": "prod-y" },
      { id: HOST2, name: "beta", "dt.cost.costcenter": "team-z", "dt.cost.product": "prod-y" },
      { id: "HOST-CCCCCCCCCCCCCCCC", name: "gamma" },
    ];
    const row = (host: string, cc: string, usage: number) => ({ "event.type": "Full-Stack Monitoring", host, app: "", dtapp: "", cc, product: "prod-y", usage });
    if (d.includes("by: {event.type, host, app, dtapp, cc}")) return [row(HOST, "team-x", 10000), row(HOST2, "team-z", 5000)];
    if (d.includes("by: {event.type, host, app, dtapp, product}")) return [row(HOST, "team-x", 10000), row(HOST2, "team-z", 5000)];
    if (d.includes("by: {event.type, host, app, dtapp}")) return [row(HOST, "team-x", 10000), row(HOST2, "team-z", 5000)];
    if (d.includes("summarize usage = sum(toDouble(usage)), events")) return [{ "event.type": "Full-Stack Monitoring", usage: 15000 }];
    if (d.includes("by: {event.type, day}")) return [{ "event.type": "Full-Stack Monitoring", day: "2026-12-01T00:00:00Z", usage: 15000 }];
    return billing(d, { cc: "team-x", product: "prod-y" });
  };
  const ready = async () => {
    h.store = makeStore(memState(JSON.stringify({ ...defaultSettings(), example: false, setupDone: true })), null);
    h.answer = two;
    render(<App />);
    await screen.findByTestId("ledger");
  };
  it("applies a cost-center filter to the ledger and KPIs, then clears it in one click", async () => {
    await ready();
    const before = (await screen.findByTestId("kpi-spend")).textContent;
    expect(screen.getByTestId("ledger-table").textContent).toMatch(/team-x/);
    expect(screen.getByTestId("ledger-table").textContent).toMatch(/team-z/);
    fireEvent.change(screen.getByTestId("filter-costcenter"), { target: { value: "team-z" } });
    await waitFor(() => expect(screen.getByTestId("kpi-spend").textContent).not.toBe(before));
    expect(screen.getByTestId("ledger-table").textContent).toMatch(/team-z/);
    expect(screen.getByTestId("ledger-table").textContent).not.toMatch(/team-x/);
    fireEvent.click(screen.getByTestId("filter-clear"));
    await waitFor(() => expect(screen.getByTestId("kpi-spend").textContent).toBe(before));
    expect(screen.getByTestId("ledger-table").textContent).toMatch(/team-x/);
  });
  it("exports the ledger, links entity names, and offers a chargeback summary on the cost-center drill", async () => {
    await ready();
    expect(screen.getAllByTestId("table-export").length).toBeGreaterThan(0);
    expect(screen.getByTestId("admin-insights")).toBeTruthy();
    expect(screen.getByTestId("admin-untagged").textContent).toMatch(/gamma/);
    fireEvent.click(screen.getByTestId("tab-entities"));
    expect(await screen.findByTestId("entity-link-HOST-AAAAAAAAAAAAAAAA-na")).toBeTruthy();
    expect(screen.getByTestId("entity-tools")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tab-costcenters"));
    const rows = await screen.findAllByTestId("costcenter-table-row");
    fireEvent.click(rows.find((r) => r.textContent?.includes("team-x")) ?? rows[0]);
    expect(await screen.findByTestId("chargeback-export")).toBeTruthy();
    expect(screen.getByTestId("group-entity-table").querySelector("[data-testid^='entity-link-']")).toBeTruthy();
  });
});
