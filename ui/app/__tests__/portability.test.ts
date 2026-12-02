// Portability guard (ADDENDUM 1): no tenant URL, entity id, host, cluster or cost-center value may be hard-coded in ui/.
// Fixtures in __tests__ are exempt, so this file and the others may name them.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FORBIDDEN = /fhv|dynatracelabs|linux-sre|cc2210|cc3300|cc4120|easytrade|nascar|gx10|hx170|HOST-[0-9A-F]{16}/i;
const UI = join(__dirname, "..", "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe("no tenant-specific values in ui/", () => {
  const files = walk(UI);
  it("scans the real source tree", () => { expect(files.length).toBeGreaterThan(30); });
  it("the pattern can fire (positive control)", () => {
    expect(FORBIDDEN.test("https://fhv3689d.dev.apps.dynatracelabs.com")).toBe(true);
    expect(FORBIDDEN.test("HOST-AAAAAAAAAAAAAAAA")).toBe(true);
    expect(FORBIDDEN.test("trading-apps-cc2210")).toBe(true);
  });
  it("finds nothing in the sources", () => {
    const hits = files.filter((f) => FORBIDDEN.test(readFileSync(f, "utf8"))).map((f) => f.replace(UI, "ui"));
    expect(hits).toEqual([]);
  });
  it("hard-codes no absolute http(s) URL except the SDK placeholder", () => {
    const urls = files.flatMap((f) => (readFileSync(f, "utf8").match(/https?:\/\/[^\s"'`)]+/g) ?? []).map((u) => `${f.replace(UI, "ui")}: ${u}`));
    expect(urls.filter((u) => !/dynatrace\.com\/$/.test(u) && !/www\.w3\.org/.test(u))).toEqual([]);
  });
});
