import { describe, expect, it } from "vitest";
import { computeForecast, statusFor } from "../data/forecast";
import { defaultSettings, type Settings } from "../data/settings";

const NOW = new Date("2026-12-02T12:00:00Z");
const S: Settings = { ...defaultSettings(NOW), commitAmount: 30000, termStart: "2026-10-01", termEnd: "2027-09-30", priorSpend: 0, bandPct: 5, example: false, setupDone: true };

describe("status band", () => {
  it("is At inside the band and Under or Over outside it", () => {
    expect(statusFor(30000, 30000, 5)).toBe("At");
    expect(statusFor(31500, 30000, 5)).toBe("At");
    expect(statusFor(31501, 30000, 5)).toBe("Over");
    expect(statusFor(28500, 30000, 5)).toBe("At");
    expect(statusFor(28499, 30000, 5)).toBe("Under");
  });
  it("honours a configured band", () => {
    expect(statusFor(33000, 30000, 10)).toBe("At");
    expect(statusFor(33001, 30000, 10)).toBe("Over");
  });
});

describe("computeForecast", () => {
  it("projects consumed + run rate * days left", () => {
    const f = computeForecast({ settings: S, now: NOW, measuredSpend: 3000, runRate7: 100, runRatePeriod: 80, dataStart: "2026-10-04T19:45:00Z" })!;
    expect(f.consumed).toBe(3000);
    expect(f.daysLeft).toBeCloseTo(302.5, 1);
    expect(f.projected).toBeCloseTo(3000 + 100 * f.daysLeft, 6);
    expect(f.status).toBe("Over");
    expect(f.exhaustedOn).not.toBeNull();
  });
  it("is Under when the run rate is small", () => {
    const f = computeForecast({ settings: S, now: NOW, measuredSpend: 3000, runRate7: 10, runRatePeriod: null, dataStart: null })!;
    expect(f.status).toBe("Under");
    expect(f.exhaustedOn).toBeNull();
  });
  it("falls back to the period run rate, and has no status without any rate", () => {
    const a = computeForecast({ settings: S, now: NOW, measuredSpend: 0, runRate7: null, runRatePeriod: 50, dataStart: null })!;
    expect(a.projected).toBeCloseTo(50 * a.daysLeft, 6);
    const b = computeForecast({ settings: S, now: NOW, measuredSpend: 0, runRate7: null, runRatePeriod: null, dataStart: null })!;
    expect(b.projected).toBeNull();
    expect(b.status).toBeNull();
  });
  it("adds prior spend and flags an exhausted commit", () => {
    const f = computeForecast({ settings: { ...S, priorSpend: 29000 }, now: NOW, measuredSpend: 2000, runRate7: 10, runRatePeriod: null, dataStart: null })!;
    expect(f.consumed).toBe(31000);
    expect(f.alreadyExhausted).toBe(true);
    expect(f.exhaustedOn).toBeNull();
  });
  it("returns null when spend was not measured", () => {
    expect(computeForecast({ settings: S, now: NOW, measuredSpend: null, runRate7: 1, runRatePeriod: 1, dataStart: null })).toBeNull();
  });
  it("reports days between the term start and the first billing event as unmeasured", () => {
    const f = computeForecast({ settings: S, now: NOW, measuredSpend: 100, runRate7: 1, runRatePeriod: 1, dataStart: "2026-10-04T19:45:00Z" })!;
    expect(f.unmeasuredDays).toBeCloseTo(3.82, 1);
  });
  it("does not project beyond the term end", () => {
    const f = computeForecast({ settings: S, now: new Date("2028-01-01T00:00:00Z"), measuredSpend: 100, runRate7: 5, runRatePeriod: null, dataStart: null })!;
    expect(f.daysLeft).toBe(0);
    expect(f.termPct).toBe(1);
  });
});
