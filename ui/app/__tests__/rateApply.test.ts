import { afterEach, describe, expect, it } from "vitest";
import acme from "./fixtures/acme-bourbon.json";
import dpsFixture from "./fixtures/acme-bourbon-dps.json";
import { validateRateCardValue } from "../data/rateCard";
import { candidateTypes, matchDeterministic } from "../data/rateMatch";
import { applyCard, contractYear, parseActiveCard, priceBasis, priceNote, rateSourceOf, serializeActiveCard, RATE_CARD_KEY, type ActiveCard } from "../data/rateApply";
import { defaultSettings } from "../data/settings";
import { capabilityRows, dailySeries, totalCost, type RawTotals } from "../data/model";
import { computeForecast } from "../data/forecast";
import { chargebackCsv, csvWithNote, setPriceNote, type ChargebackSummary } from "../data/export";
import { makeRateCardStore, deleteAppStateKey } from "../data/rateCardStore";
import { costOf } from "../data/rates";

const GIB = 1073741824, GIB_DAY = 25769803776;
const NOW = new Date("2026-12-04T12:00:00Z");
const SEEN = ["Full-Stack Monitoring", "Log Management & Analytics - Ingest & Process", "Log Management & Analytics - Retain", "Events - Ingest & Process", "Traces - Ingest & Process", "AI Units", "Digital Experience Monitoring - Query", "Real User Monitoring", "AI Function Standard Call"];
const card = validateRateCardValue(acme).card!;
const active = (over: Partial<ActiveCard> = {}): ActiveCard => ({ version: 1, card, mapping: matchDeterministic(card, candidateTypes(SEEN)), appliedAt: "2026-12-03T15:00:00.000Z", appliedBy: "Example User", via: "app", ...over });
const base = defaultSettings(NOW);
const eff = applyCard(base, active(), SEEN, NOW);
const rate = (n: string) => card.rates.find((l) => l.capability === n)!.price_per_unit;

afterEach(() => setPriceNote(null));

describe("cost math with a card", () => {
  it("prices a mapped capability at the card rate, per capability unit", () => {
    expect(costOf(eff.rates, "Full-Stack Monitoring", 1000)).toBeCloseTo(1000 * rate("Full-Stack Monitoring - SaaS"), 9);
    expect(costOf(base.rates, "Full-Stack Monitoring", 1000)).toBeCloseTo(10, 9); // list price, for contrast
  });
  it("keeps the unit divisors: bytes to GiB, GiB-days", () => {
    expect(costOf(eff.rates, "Log Management & Analytics - Ingest & Process", 10 * GIB)).toBeCloseTo(10 * rate("Log Management & Analytics - Ingest & Process - SaaS"), 9);
    expect(costOf(eff.rates, "Log Management & Analytics - Retain", 4 * GIB_DAY)).toBeCloseTo(4 * rate("Log Management & Analytics - Retain - SaaS") * 1, 9);
  });
  it("rolls Files into the Events contract rate", () => {
    expect(costOf(eff.rates, "Files - Ingest & Process", 2 * GIB)).toBeCloseTo(2 * rate("Events - Ingest & Process - SaaS"), 9);
    expect(rateSourceOf(eff, "Files - Ingest & Process")).toBe("contract");
  });
  it("falls back to list price and flags it: entitled-without-rate, billed-but-not-on-card, and unpriced", () => {
    expect(rateSourceOf(eff, "Full-Stack Monitoring")).toBe("contract");
    expect(rateSourceOf(eff, "Traces - Ingest & Process")).toBe("entitled-no-rate");
    expect(rateSourceOf(eff, "AI Units")).toBe("entitled-no-rate");
    expect(rateSourceOf(eff, "AI Function Standard Call")).toBe("list-fallback");
    expect(costOf(eff.rates, "Traces - Ingest & Process", 5 * GIB)).toBeCloseTo(5 * 0.2, 9); // list price
    expect(costOf(eff.rates, "Digital Experience Monitoring - Query", GIB)).toBeNull();
    expect(rateSourceOf(base, "Full-Stack Monitoring")).toBe("list");
  });
  it("totals a mixed window with and without the card", () => {
    const raw: RawTotals = new Map([["Full-Stack Monitoring", 1000], ["Traces - Ingest & Process", 5 * GIB]]);
    expect(totalCost(capabilityRows(raw, base.rates))).toBeCloseTo(10 + 1, 9);
    expect(totalCost(capabilityRows(raw, eff.rates))).toBeCloseTo(1000 * rate("Full-Stack Monitoring - SaaS") + 1, 9);
  });
  it("daily series uses the same rates", () => {
    const d = dailySeries([{ day: "2026-12-01T00:00:00Z", "event.type": "Full-Stack Monitoring", usage: 1000 }], [], eff.rates, "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z");
    expect(d[0].cost).toBeCloseTo(1000 * rate("Full-Stack Monitoring - SaaS"), 9);
  });
  it("no card: the settings come back untouched and the labels say list price", () => {
    expect(applyCard(base, null, SEEN, NOW)).toBe(base);
    expect(priceBasis(base)).toBe("list price estimate");
    expect(priceBasis(eff)).toBe("contract rate");
    expect(priceNote(base)).toMatch(/list-price estimates/);
    expect(priceNote(eff)).toMatch(/contract rate card from Acme Bourbon \(Order Form Q-100001/);
  });
  it("a card in another currency warns that fallback prices are USD", () => {
    const eur = applyCard(base, active({ card: { ...card, currency: "EUR" } }), SEEN, NOW);
    expect(eur.currency).toBe("EUR");
    expect(eur.rateInfo?.currencyNote).toMatch(/USD/);
    expect(eff.rateInfo?.currencyNote).toBeNull();
  });
});

describe("commit and term from the card", () => {
  it("uses the minimum annual commitment and the current contract year", () => {
    expect(eff.commitAmount).toBe(362500);
    expect(eff.currency).toBe("USD");
    expect([eff.termStart, eff.termEnd]).toEqual(["2026-03-15", "2027-03-14"]);
    expect([eff.rateInfo?.termStart, eff.rateInfo?.termEnd]).toEqual(["2025-03-15", "2028-03-14"]);
    expect(eff.example).toBe(false);
  });
  it("contract year rolls over, and clamps before and after the term", () => {
    const t = { start: "2025-03-15", end: "2028-03-14" };
    expect(contractYear(t, new Date("2025-03-14T00:00:00Z"))).toEqual({ start: "2025-03-15", end: "2026-03-14" });
    expect(contractYear(t, new Date("2026-03-14T23:00:00Z"))).toEqual({ start: "2025-03-15", end: "2026-03-14" });
    expect(contractYear(t, new Date("2026-03-15T00:00:00Z"))).toEqual({ start: "2026-03-15", end: "2027-03-14" });
    expect(contractYear(t, new Date("2030-01-01T00:00:00Z"))).toEqual({ start: "2027-03-15", end: "2028-03-14" });
  });
  it("the forecast runs against the card's commit and year, not the manual settings", () => {
    const f = computeForecast({ settings: eff, now: NOW, measuredSpend: 100000, runRate7: 500, runRatePeriod: 480, dataStart: null })!;
    expect(f.commit).toBe(362500);
    expect(f.termDays).toBe(365);
    expect(f.consumed).toBe(100000);
    expect(f.daysLeft).toBeCloseTo(100.5, 1); // 2026-12-04T12:00 to 2027-03-15T00:00
    expect(f.projected).toBeCloseTo(100000 + 500 * f.daysLeft, 3);
    const manual = computeForecast({ settings: base, now: NOW, measuredSpend: 100000, runRate7: 500, runRatePeriod: 480, dataStart: null })!;
    expect(manual.commit).toBe(30000);
  });
});

describe("exports", () => {
  const sum = (): ChargebackSummary => ({ costcenter: "cc", periodLabel: "1 week", from: "2026-11-25T00:00:00Z", to: "2026-12-02T00:00:00Z", currency: "USD", spend: 10, share: 1, periodTotal: 10, products: [], hosts: [],
    capabilities: [{ name: "Full-Stack Monitoring", spend: 6, rateSource: "Contract rate" }, { name: "Traces - Ingest & Process", spend: 4, rateSource: "Entitled, rate not in order form" }] });
  it("chargeback CSV carries a Rate source column", () => {
    const csv = chargebackCsv(sum());
    expect(csv).toMatch(/Section,Name,Id,Spend,Share of cost center,Rate source/);
    expect(csv).toMatch(/Capability,Full-Stack Monitoring,,6,0\.6,Contract rate/);
    expect(csv).toMatch(/Capability,Traces - Ingest & Process,,4,0\.4,"?Entitled, rate not in order form"?/);
  });
  it("every CSV header names the price source", () => {
    expect(csvWithNote("t", "p", "a", "b", "x\n")).toMatch(/list-price estimates/);
    setPriceNote(priceNote(eff));
    expect(csvWithNote("t", "p", "a", "b", "x\n")).toMatch(/# Amounts use the contract rate card from Acme Bourbon/);
  });
});

describe("stored value and store", () => {
  it("round-trips an active card", () => {
    const back = parseActiveCard(serializeActiveCard(active()));
    expect(back?.card.customer).toBe("Acme Bourbon");
    expect(back?.mapping).toHaveLength(30);
    expect(back?.via).toBe("app");
  });
  it("treats malformed storage as no card", () => {
    for (const t of [null, "", "{", "[]", JSON.stringify({ version: 2 }), JSON.stringify({ version: 1, card: { customer: "x" }, mapping: [] }), JSON.stringify({ version: 1, card, mapping: "no" })]) expect(parseActiveCard(t)).toBeNull();
  });
  it("saves, loads and removes through app state", async () => {
    const m = new Map<string, string>();
    const st = { get: (k: string) => Promise.resolve(m.get(k) ?? null), set: (k: string, v: string) => { m.set(k, v); return Promise.resolve(); }, remove: (k: string) => { m.delete(k); return Promise.resolve(); } };
    const store = makeRateCardStore(st, null);
    expect(await store.load()).toEqual({ active: null, where: "none" });
    expect(await store.save(active())).toBe("app state");
    expect(m.has(RATE_CARD_KEY)).toBe(true);
    expect((await store.load()).active?.card.customer).toBe("Acme Bourbon");
    expect(await store.remove()).toBe("app state");
    expect((await store.load()).active).toBeNull();
  });
  it("falls back to browser storage for save, and a failed app-state remove is an error, not silence", async () => {
    const m = new Map<string, string>();
    const local = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    const bad = { get: () => Promise.reject(new Error("403")), set: () => Promise.reject(new Error("403")), remove: () => Promise.reject(new Error("403")) };
    const store = makeRateCardStore(bad, local);
    expect(await store.save(active())).toBe("browser storage");
    expect((await store.load()).where).toBe("browser storage");
    await expect(store.remove()).rejects.toThrow("403");
  });
  it("deleting a card that is already gone is fine", async () => {
    await expect(deleteAppStateKey(() => Promise.reject(new Error("Not found")))).resolves.toBeUndefined();
    await expect(deleteAppStateKey(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});

describe("dps-rate-card shape end to end", () => {
  const dpsCard = validateRateCardValue(dpsFixture).card!;
  it("maps and prices the same as the order form shape, and entitled names without - SaaS still match", () => {
    const a = applyCard(base, { ...active(), card: dpsCard, mapping: matchDeterministic(dpsCard, candidateTypes(SEEN)) }, SEEN, NOW);
    expect(a.rates).toEqual(eff.rates);
    expect(a.rateInfo?.entitledTypes).toEqual(eff.rateInfo?.entitledTypes);
    expect(a.rateInfo?.entitledTypes).toEqual(expect.arrayContaining(["Traces - Ingest & Process", "AI Units"]));
    expect(a.rateInfo?.source).toMatch(/^Order Form Acme Bourbon DPS Order Form/);
    expect(rateSourceOf(a, "Traces - Query")).toBe("entitled-no-rate");
  });
  it("round-trips through the stored value with sources kept", () => {
    const back = parseActiveCard(serializeActiveCard({ ...active(), card: dpsCard }));
    expect(back?.card.sources?.[0]?.file).toMatch(/Acme Bourbon DPS Order Form/);
  });
});
