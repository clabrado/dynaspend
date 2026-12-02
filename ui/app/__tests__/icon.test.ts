import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..", "..");
describe("app icon", () => {
  const cfg = JSON.parse(readFileSync(join(ROOT, "app.config.json"), "utf8")) as { app: { icon: string; version: string } };
  it("is set in app.config.json and the file exists", () => {
    expect(cfg.app.icon).toBe("./ui/assets/icon/dynaspend.svg");
    expect(existsSync(join(ROOT, cfg.app.icon))).toBe(true);
  });
  it("uses the 48x48 gradient-stroke format and draws a $ (S curve plus vertical bar)", () => {
    const svg = readFileSync(join(ROOT, "ui/assets/icon/dynaspend.svg"), "utf8");
    expect(svg).toMatch(/viewBox="0 0 48 48"/);
    expect(svg).toMatch(/<linearGradient/);
    expect(svg).toMatch(/stroke="url\(#g\)"/);
    expect(svg).toMatch(/M24 5\.5v37/);
    expect(svg).toMatch(/gradientUnits="userSpaceOnUse"/); // a bbox gradient on the zero-width bar renders nothing
  });
  it("version is 1.2.0 in both manifests", () => {
    expect(cfg.app.version).toBe("1.2.0");
    expect((JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version).toBe("1.2.0");
  });
});
