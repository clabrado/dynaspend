// dps-rate-card text-paste output: null contract term, null category, null commit.
import { describe, expect, it } from "vitest";
import his from "./fixtures/acme-bourbon-text-paste.json";
import acme from "./fixtures/acme-bourbon.json";
import { validateRateCardValue } from "../data/rateCard";
import { applyCard, contractYear, NO_COMMIT_NOTE, NO_TERM_NOTE, type ActiveCard } from "../data/rateApply";
import { candidateTypes, matchDeterministic } from "../data/rateMatch";
import { defaultSettings } from "../data/settings";
import { computeForecast } from "../data/forecast";

const NOW = new Date("2026-12-04T12:00:00Z");
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const SEEN = ["Full-Stack Monitoring"];

describe("null term, category and commit", () => {
  it("the text-paste card validates: category null is empty, term and commit are null", () => {
    const r = validateRateCardValue(his);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.card!.contract_term).toBeNull();
    expect(r.card!.minimum_annual_commitment).toBe(0);
    expect(r.card!.rates.every((l) => l.category === "")).toBe(true);
    expect(r.warnings.map((w) => w.path)).toEqual(expect.arrayContaining(["contract_term", "minimum_annual_commitment"]));
  });
  it("accepts a missing contract_term, a null contract_term and missing category", () => {
    for (const mut of [(c: Record<string, unknown>) => { delete c.contract_term; }, (c: Record<string, unknown>) => { c.contract_term = null; }, (c: Record<string, unknown>) => { c.contract_term = {}; }]) {
      const c = clone(his) as unknown as Record<string, unknown>; mut(c);
      delete (c.rates as Record<string, unknown>[])[0].category;
      expect(validateRateCardValue(c).ok).toBe(true);
    }
  });
  it("rejects exactly one term bound, with a clear message", () => {
    for (const [k, other] of [["start", "end"], ["end", "start"]] as const) {
      const c = clone(his) as unknown as { contract_term: Record<string, string | null> }; c.contract_term = { [k]: "2026-03-15", [other]: null };
      const r = validateRateCardValue(c);
      expect(r.ok).toBe(false);
      expect(r.errors).toEqual([{ path: "contract_term", message: `only ${k} is given: give both start and end, or neither (null)` }]);
    }
  });
  it("still rejects a bad date, end before start, a non-string category and a negative price", () => {
    const bad = (f: (c: any) => void) => { const c = clone(his) as any; f(c); return validateRateCardValue(c); }; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(bad((c) => { c.contract_term = { start: "2026-02-31", end: "2027-01-01" }; }).ok).toBe(false);
    expect(bad((c) => { c.contract_term = { start: "2027-01-01", end: "2026-01-01" }; }).errors[0].path).toBe("contract_term.end");
    expect(bad((c) => { c.rates[0].category = 5; }).errors[0].message).toBe("expected string");
    expect(bad((c) => { c.rates[0].price_per_block = -1; }).ok).toBe(false);
  });
  it("the card with a term is unchanged: same shape, same contract year", () => {
    const r = validateRateCardValue(acme);
    expect(r.ok).toBe(true);
    expect(r.card!.contract_term).toEqual({ start: "2025-03-15", end: "2028-03-14" });
  });
  const card = validateRateCardValue(his).card!;
  const active: ActiveCard = { version: 1, card, mapping: matchDeterministic(card, candidateTypes(SEEN)), appliedAt: "2026-12-03T15:00:00.000Z", appliedBy: "Example User", via: "app" };
  it("the app applies it: prices map, the year is the calendar year, the commit comes from Settings", () => {
    const base = { ...defaultSettings(NOW), commitAmount: 40000, example: false };
    const eff = applyCard(base, active, SEEN, NOW);
    expect(eff.rateInfo).toMatchObject({ noTerm: true, noCommit: true, termStart: null, termEnd: null, yearStart: "2026-01-01", yearEnd: "2026-12-31", contractTypes: expect.arrayContaining(["Full-Stack Monitoring"]) });
    expect(eff.rates["Full-Stack Monitoring"]).toBeCloseTo(0.0087616, 9);
    expect(eff.commitAmount).toBe(40000);
    expect([eff.termStart, eff.termEnd]).toEqual(["2026-01-01", "2026-12-31"]);
    expect(contractYear(null, new Date("2027-06-01T00:00:00Z"))).toEqual({ start: "2027-01-01", end: "2027-12-31" });
  });
  it("the forecast uses the calendar year", () => {
    const eff = applyCard({ ...defaultSettings(NOW), commitAmount: 36500 }, active, SEEN, NOW);
    const f = computeForecast({ settings: eff, now: NOW, measuredSpend: 12000, runRate7: 100, runRatePeriod: 100, dataStart: "2026-01-01T00:00:00Z" });
    expect(f).not.toBeNull();
    expect(f!.commit).toBe(36500);
    expect(Math.round(f!.daysLeft)).toBe(28); // 4 Dec 12:00 to the end of 31 Dec UTC (27.5 days)
  });
  it("the notes say what happens", () => {
    expect(NO_TERM_NOTE).toBe("The rate card has no contract term; the commit forecast uses the calendar year.");
    expect(NO_COMMIT_NOTE).toMatch(/commit comes from Settings/);
  });
});
