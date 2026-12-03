import { describe, expect, it } from "vitest";
import { PERIODS, periodWindow, previousWindow, splitWindows, MAX_WINDOW_DAYS, floorHour } from "../data/period";

const NOW = new Date("2026-12-02T22:12:33Z");

describe("period window math", () => {
  it("offers 1d, 3d, 1w, 1m, 3m, 6m, 1y", () => {
    expect(PERIODS.map((p) => p.days)).toEqual([1, 3, 7, 30, 90, 180, 365]);
  });
  it("ends at the last full UTC hour and starts N days earlier", () => {
    const w = periodWindow("1w", NOW, null);
    expect(w.to).toBe("2026-12-02T22:00:00Z");
    expect(w.from).toBe("2026-11-25T22:00:00Z");
    expect(w.days).toBe(7);
    expect(w.clamped).toBe(false);
  });
  it("clamps the start to the earliest billing event and says so", () => {
    const w = periodWindow("1y", NOW, new Date("2026-10-04T19:45:00Z"));
    expect(w.clamped).toBe(true);
    expect(w.from).toBe("2026-10-04T19:00:00Z");
    expect(w.requestedFrom).toBe("2025-12-02T22:00:00Z");
    expect(w.days).toBeCloseTo(59.1, 1);
  });
  it("does not clamp when the data starts before the window", () => {
    expect(periodWindow("1d", NOW, new Date("2020-01-01T00:00:00Z")).clamped).toBe(false);
  });
  it("is empty when data starts in the future of the window end", () => {
    const w = periodWindow("1d", NOW, new Date("2026-12-03T00:00:00Z"));
    expect(w.empty).toBe(true);
    expect(w.days).toBe(0);
  });
  it("falls back to the default period for an unknown id", () => {
    expect(periodWindow("nope", NOW, null).period.id).toBe("1w");
  });
  it("floors to the hour", () => {
    expect(floorHour(NOW).toISOString()).toBe("2026-12-02T22:00:00.000Z");
  });
});

describe("splitWindows (14-day ingest windows)", () => {
  it("keeps a short window whole", () => {
    expect(splitWindows("2026-11-25T22:00:00Z", "2026-12-02T22:00:00Z")).toHaveLength(1);
  });
  it("splits 30 days into 14 + 14 + 2 with no gap and no overlap", () => {
    const w = splitWindows("2026-11-02T22:00:00Z", "2026-12-02T22:00:00Z");
    expect(w).toHaveLength(3);
    expect(w[0].from).toBe("2026-11-02T22:00:00Z");
    expect(w[2].to).toBe("2026-12-02T22:00:00Z");
    for (let i = 1; i < w.length; i++) expect(w[i].from).toBe(w[i - 1].to);
    for (const x of w) expect((Date.parse(x.to) - Date.parse(x.from)) / 86_400_000).toBeLessThanOrEqual(MAX_WINDOW_DAYS);
  });
  it("splits a year into 27 windows", () => {
    const w = periodWindow("1y", NOW, null);
    expect(splitWindows(w.from, w.to)).toHaveLength(27);
  });
  it("returns nothing for an empty or inverted range", () => {
    expect(splitWindows("2026-12-02T00:00:00Z", "2026-12-02T00:00:00Z")).toEqual([]);
    expect(splitWindows("2026-12-03T00:00:00Z", "2026-12-02T00:00:00Z")).toEqual([]);
    expect(splitWindows("bad", "worse")).toEqual([]);
  });
});

describe("previousWindow", () => {
  it("is the same length immediately before the current window", () => {
    const w = periodWindow("1w", NOW, null);
    const p = previousWindow(w, null);
    expect(p.to).toBe(w.from);
    expect(p.from).toBe("2026-11-18T22:00:00Z");
    expect(p.days).toBe(7);
    expect(p.empty).toBe(false);
    expect(p.period.id).toBe("1w");
  });
  it("clamps to the earliest event and is empty when there is no earlier data", () => {
    const w = periodWindow("1w", NOW, new Date("2026-11-25T22:00:00Z"));
    const p = previousWindow(w, new Date("2026-11-25T22:00:00Z"));
    expect(p.empty).toBe(true);
    expect(p.days).toBe(0);
    const later = previousWindow(w, new Date("2026-11-20T10:30:00Z"));
    expect(later.clamped).toBe(true);
    expect(later.empty).toBe(false);
    expect(later.from).toBe("2026-11-20T10:00:00Z");
  });
});
