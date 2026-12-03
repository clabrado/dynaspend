// node qa/intro-harness/shots.mjs : plays the intro in Chromium and saves frames to qa-shots/intro-*.png.
import { chromium } from "playwright-core";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const out = resolve(root, "qa-shots"); mkdirSync(out, { recursive: true });
const url = "file://" + resolve(here, "out/index.html");
const introFile = resolve(root, "qa/fixtures/captured/intro.json");
if (!existsSync(introFile)) throw new Error("qa/fixtures/captured/intro.json is missing. Run npm run capture-fixtures first; do not invent a spend figure.");
const intro = JSON.parse(readFileSync(introFile, "utf8"));
if (!(intro.total > 0) || !intro.periodLabel) throw new Error("intro.json must have a real total and periodLabel");
const qs = `?total=${encodeURIComponent(String(intro.total))}&period=${encodeURIComponent(intro.periodLabel)}&currency=${encodeURIComponent(intro.currency ?? "USD")}`;
console.log("intro harness using", intro);
const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const run = async (name, size, query, times) => {
  const p = await b.newPage({ viewport: size });
  const errs = []; p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(url + (query || qs));
  await p.screenshot({ path: `${out}/intro-${name}-start.png` });
  await p.click("[data-testid=intro-go]");
  const t0 = Date.now();
  for (const t of times) {
    const wait = t - (Date.now() - t0); if (wait > 0) await p.waitForTimeout(wait);
    await p.screenshot({ path: `${out}/intro-${name}-${String(t).padStart(4, "0")}.png` });
  }
  await p.waitForFunction(() => window.__done === true, null, { timeout: 8000 });
  const total = Date.now() - t0;
  console.log(name, "finished after ms:", total, "errors:", errs.length ? errs : "none");
  await p.close();
};
await run("desktop", { width: 1280, height: 720 }, "", [200, 700, 1200, 1700, 2100, 2500, 3000, 3500]);
await run("phone", { width: 390, height: 780 }, "", [300, 1500, 2100, 2900]);
// skip with Esc
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(url + qs); await p.click("[data-testid=intro-go]"); await p.waitForTimeout(500); await p.keyboard.press("Escape");
await p.waitForSelector("#app", { timeout: 2000 }); console.log("Esc skip -> app shown");
// reduced motion
const r = await b.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
await r.goto(url + qs); await r.waitForSelector("#app", { timeout: 2000 }); console.log("reduced-motion -> straight in");
await b.close();
