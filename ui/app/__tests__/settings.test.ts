import { describe, expect, it } from "vitest";
import { defaultSettings, makeStore, parseSettings, SETTINGS_KEY, validateSettings, type Settings } from "../data/settings";

const NOW = new Date("2026-12-02T12:00:00Z");

describe("settings", () => {
  it("keeps the app-state key for DynaSpend", () => {
    expect(SETTINGS_KEY).toBe("dynaspend.settings.v1");
  });
  it("derives the EXAMPLE term from today instead of fixed dates", () => {
    const a = defaultSettings(NOW), b = defaultSettings(new Date("2030-06-01T00:00:00Z"));
    expect(a.example).toBe(true);
    expect(a.setupDone).toBe(false);
    expect(a.termStart).toBe("2026-09-03");
    expect(a.termEnd).toBe("2027-09-02");
    expect(b.termStart).not.toBe(a.termStart);
    expect(validateSettings(a)).toEqual([]);
  });
  it("validates every field", () => {
    const s: Settings = { ...defaultSettings(NOW), commitAmount: 0, currency: "usd", termStart: "x", termEnd: "2020-01-01", priorSpend: -1, bandPct: 80 };
    const f = validateSettings(s).map((i) => i.field);
    expect(f).toEqual(expect.arrayContaining(["commitAmount", "currency", "termStart", "priorSpend", "bandPct"]));
    expect(validateSettings({ ...defaultSettings(NOW), termEnd: "2020-01-01" }).map((i) => i.field)).toContain("termEnd");
    expect(validateSettings({ ...defaultSettings(NOW), rates: { "Full-Stack Monitoring": -2 } }).map((i) => i.field)).toContain("rate:Full-Stack Monitoring");
  });
  it("merges a stored value over the defaults and ignores garbage", () => {
    const s = parseSettings(JSON.stringify({ commitAmount: 5000, currency: "EUR", rates: { "Full-Stack Monitoring": 0.5, bogus: 3 }, example: false }), NOW);
    expect(s.commitAmount).toBe(5000);
    expect(s.rates["Full-Stack Monitoring"]).toBe(0.5);
    expect("bogus" in s.rates).toBe(false);
    expect(s.setupDone).toBe(true);
    expect(parseSettings("not json", NOW)).toEqual(defaultSettings(NOW));
    expect(parseSettings(JSON.stringify({ commitAmount: -5 }), NOW)).toEqual(defaultSettings(NOW));
    expect(parseSettings(null, NOW).example).toBe(true);
  });
});

describe("settings store: first run and fallbacks", () => {
  const mem = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it("reports defaults on a first run, which is the signal for the setup step", async () => {
    const r = await makeStore({ get: () => Promise.resolve(null), set: () => Promise.resolve() }, mem()).load();
    expect(r.where).toBe("defaults");
    expect(r.settings.setupDone).toBe(false);
  });
  it("reads app state first, then browser storage", async () => {
    const local = mem(); local.setItem(SETTINGS_KEY, JSON.stringify({ commitAmount: 7 }));
    expect((await makeStore({ get: () => Promise.resolve(JSON.stringify({ commitAmount: 9 })), set: () => Promise.resolve() }, local).load()).settings.commitAmount).toBe(9);
    const r = await makeStore({ get: () => Promise.reject(new Error("403")), set: () => Promise.resolve() }, local).load();
    expect(r.where).toBe("browser storage");
    expect(r.settings.commitAmount).toBe(7);
  });
  it("saves to app state, falls back to browser storage on a 403, and errors when there is nowhere", async () => {
    const s = { ...defaultSettings(NOW), setupDone: true, example: false };
    const state = { get: () => Promise.resolve(null), set: () => Promise.resolve() };
    expect(await makeStore(state, mem()).save(s)).toBe("app state");
    const local = mem();
    expect(await makeStore({ ...state, set: () => Promise.reject(new Error("403 forbidden")) }, local).save(s)).toBe("browser storage");
    expect(local.m.has(SETTINGS_KEY)).toBe(true);
    await expect(makeStore(null, null).save(s)).rejects.toThrow(/Nowhere to save/);
  });
});
