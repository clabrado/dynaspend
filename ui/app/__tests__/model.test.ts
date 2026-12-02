import { describe, expect, it } from "vitest";
import { capabilityOf, costOf, defaultRates, listRate, nativeUnits, rateFor, unitOf } from "../data/rates";
import { capabilityRows, dailySeries, parseDiscovery, parseEntityRows, queryCostByApp, totalCost, totalsFromRows } from "../data/model";
import { fmtMoney, numOrUndef } from "../data/format";

const rates = defaultRates();
const GIB = 1073741824;

describe("units and cost math", () => {
  it("prices Full-Stack at the list rate per GiB-hour", () => {
    expect(listRate("Full-Stack Monitoring")).toBeCloseTo(0.01, 6);
    expect(costOf(rates, "Full-Stack Monitoring", 1000)).toBeCloseTo(10, 6);
  });
  it("converts bytes to GiB for log ingest", () => {
    expect(nativeUnits("Log Management & Analytics - Ingest & Process", 2 * GIB)).toBe(2);
    expect(costOf(rates, "Log Management & Analytics - Ingest & Process", 10 * GIB)).toBeCloseTo(10 * 0.2, 6);
  });
  it("rolls Files types into the Events capability", () => {
    expect(capabilityOf("Files - Query")).toBe("Events - Query");
    expect(rateFor(rates, "Files - Query")).toBe(rateFor(rates, "Events - Query"));
  });
  it("returns null, never 0, for a type with no rate", () => {
    expect(costOf(rates, "Digital Experience Monitoring - Query", GIB)).toBeNull();
    expect(unitOf("Digital Experience Monitoring - Query").unit).toBe("GiB scanned");
    expect(rateFor({ ...rates, "Full-Stack Monitoring": -1 }, "Full-Stack Monitoring")).toBeNull();
  });
  it("falls back to a unit by naming pattern for unknown types", () => {
    expect(unitOf("Something New - Query").unit).toBe("GiB scanned");
    expect(unitOf("Something New").unit).toBe("units");
  });
  it("honours edited rates", () => {
    expect(costOf({ ...rates, "Full-Stack Monitoring": 0.02 }, "Full-Stack Monitoring", 100)).toBeCloseTo(2, 6);
  });
});

describe("capability rows", () => {
  const raw = totalsFromRows([
    { "event.type": "Full-Stack Monitoring", usage: "1000" }, { "event.type": "Real User Monitoring", usage: 4000 },
    { "event.type": "Digital Experience Monitoring - Query", usage: GIB }, { "event.type": "Full-Stack Monitoring", usage: 500 },
  ]);
  it("sums per type, sorts by cost and keeps unpriced rows last with no cost", () => {
    const rows = capabilityRows(raw, rates);
    expect(rows.map((r) => r.capability)).toEqual(["Full-Stack Monitoring", "Real User Monitoring", "Digital Experience Monitoring - Query"]);
    expect(rows[0].cost).toBeCloseTo(15, 6);
    expect(rows[2].cost).toBeNull();
    expect(rows[2].share).toBeNull();
    expect(rows[0].share! + rows[1].share!).toBeCloseTo(1, 6);
    expect(totalCost(rows)).toBeCloseTo(15 + 9, 6);
  });
  it("ignores rows without a finite usage", () => {
    expect(totalsFromRows([{ "event.type": "X", usage: null }, { "event.type": "", usage: 3 }]).size).toBe(0);
  });
  it("numOrUndef never turns a missing value into 0", () => {
    expect(numOrUndef(null)).toBeUndefined();
    expect(numOrUndef("")).toBeUndefined();
    expect(numOrUndef("12")).toBe(12);
  });
});

describe("daily series", () => {
  it("fills every UTC day of the window and adds the Metrics rows", () => {
    const d = dailySeries(
      [{ day: "2026-11-26T00:00:00.000000000Z", "event.type": "Full-Stack Monitoring", usage: "100" }],
      [{ day: "2026-11-27T00:00:00Z", usage: 1e8 }], rates, "2026-11-25T22:00:00Z", "2026-11-28T22:00:00Z");
    expect(d.map((x) => x.day)).toEqual(["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"]);
    expect(d[1].cost).toBeCloseTo(1, 6);
    expect(d[2].cost).toBeCloseTo(150, 6);
    expect(d[0].cost).toBe(0);
  });
});

describe("entity rows and query apps", () => {
  it("parses attribution fields and skips rows without usage or type", () => {
    const rows = parseEntityRows([
      { "event.type": "Log Management & Analytics - Query", usage: GIB, dtapp: "my.app", host: "", cc: "", product: "" },
      { "event.type": "Full-Stack Monitoring", usage: undefined }, { usage: 3 },
    ]);
    expect(rows).toHaveLength(1);
    const q = queryCostByApp(rows, rates);
    expect(q[0].app).toBe("my.app");
    expect(q[0].cost).toBeCloseTo(0.0035, 6);
  });
  it("labels query usage with no calling app", () => {
    const q = queryCostByApp(parseEntityRows([{ "event.type": "Events - Query", usage: GIB }]), rates);
    expect(q[0].app).toMatch(/no calling app/);
  });
  it("parses discovery rows into types and the data start", () => {
    const d = parseDiscovery([
      { "event.type": "A", first_event: "2026-10-05T00:00:00Z", last_event: "2026-12-01T00:00:00Z" },
      { "event.type": "B", first_event: "2026-10-04T19:45:00Z", last_event: "2026-12-02T00:00:00Z" },
    ]);
    expect(d.eventTypes).toEqual(["A", "B"]);
    expect(d.firstEvent).toBe("2026-10-04T19:45:00Z");
    expect(d.lastEvent).toBe("2026-12-02T00:00:00Z");
  });
});

describe("money format", () => {
  it("never rounds a non-zero amount to 0.00", () => {
    expect(fmtMoney(0.004)).toBe("$<0.01");
    expect(fmtMoney(0)).toBe("$0.00");
    expect(fmtMoney(1234.5)).toBe("$1,235");
    expect(fmtMoney(12, "SEK")).toBe("SEK 12.00");
  });
});
