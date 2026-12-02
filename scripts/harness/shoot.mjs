// Screenshots of the REAL app bundle, fed by the captured fixture (scripts/harness/build.mjs first).
// Output: qa-shots/*.png and qa-shots/console.txt (every console error, page error and failed request; must be empty).
// Usage: node scripts/harness/shoot.mjs [pages=home,cc,ccdrill,entity,products,productdrill,entities,settings,intro] [sizes=1920x1080,1440x900,390x844]
import { chromium } from "playwright-core";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const site = resolve(root, "dist/harness");
const shots = resolve(root, "qa-shots");
mkdirSync(shots, { recursive: true });
const fixture = JSON.parse(readFileSync(resolve(root, "qa/fixtures/captured/fixture.json"), "utf8"));
const wantPages = (process.argv[2] ?? "home,cc,ccdrill,entity,products,productdrill,entities,settings,intro").split(",");
const sizes = (process.argv[3] ?? "1920x1080,1440x900,390x844").split(",").map((s) => s.split("x").map(Number));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };

const server = createServer((req, res) => {
  const p = join(site, decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+$/, "/index.html"));
  if (!p.startsWith(site) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" });
  createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// A ticking clock that starts 30 s after the capture, so every hour-floored query window matches a captured DQL string.
const clock = `(() => { const RD = Date, base = ${Date.parse(fixture.capturedAt) + 30000}, t0 = RD.now();
  class FD extends RD { constructor(...a) { if (a.length === 0) super(base + (RD.now() - t0)); else super(...a); } static now() { return base + (RD.now() - t0); } }
  window.Date = FD; })();`;

const exe = process.env.CHROMIUM ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: exe });
const log = [];
const warn = new Set(); // runtime warnings from the platform web runtime that a plain browser lacks (getTheme, getIntentLink...)
const open = async (w, h, query = "?fixture=1&intro=0") => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(clock);
  const page = await ctx.newPage();
  const tag = `${w}x${h}`;
  page.on("console", (m) => { if (m.type() === "error") log.push(`[${tag}] console.error: ${m.text()}`); else if (m.type() === "warning") warn.add(m.text()); });
  page.on("pageerror", (e) => log.push(`[${tag}] pageerror: ${e}`));
  page.on("requestfailed", (r) => log.push(`[${tag}] requestfailed: ${r.url()}`));
  page.on("response", (r) => { if (r.status() >= 400) log.push(`[${tag}] http ${r.status()}: ${r.url()}`); });
  await page.goto(base + "/" + query);
  await page.waitForSelector("[data-testid=kpi-spend]", { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  return { page, ctx };
};
const snap = async (page, name, w, h) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 0) log.push(`[${w}x${h}] ${name}: horizontal overflow of ${over}px`);
  await page.screenshot({ path: `${shots}/${name}-${w}x${h}.png`, fullPage: true });
};

if (wantPages.includes("intro")) {
  // The REAL intro in the real app, over fixture data: start gate, mid-slam, the real spend number, wordmark, final frame.
  for (const [w, h] of sizes) {
    const { page, ctx } = await open(w, h, "?fixture=1");
    await page.waitForSelector("[data-testid=intro-go]", { timeout: 20000 });
    await snap(page, "intro-start", w, h);
    await page.click("[data-testid=intro-go]");
    const t0 = Date.now();
    for (const t of [200, 1000, 2000, 3200, 4300, 5200]) {
      const wait = t - (Date.now() - t0); if (wait > 0) await page.waitForTimeout(wait);
      await page.screenshot({ path: `${shots}/intro-${String(t).padStart(4, "0")}ms-${w}x${h}.png` });
    }
    await page.waitForSelector("[data-testid=intro]", { state: "detached", timeout: 10000 });
    await snap(page, "intro-after", w, h);
    await ctx.close();
  }
}
for (const [w, h] of sizes) {
  if (!wantPages.some((p) => p !== "intro")) break;
  const { page, ctx } = await open(w, h);
  const go = async (tab) => { await page.click(`[data-testid=tab-${tab}]`); await page.waitForTimeout(350); };
  if (wantPages.includes("home")) await snap(page, "home", w, h);
  if (wantPages.some((p) => ["cc", "ccdrill", "entity"].includes(p))) {
    await go("costcenters");
    if (wantPages.includes("cc")) await snap(page, "costcenters", w, h);
    if (wantPages.some((p) => ["ccdrill", "entity"].includes(p))) {
      await page.click("[data-testid=costcenter-table-row]"); await page.waitForSelector("[data-testid=group-drill]"); await page.waitForTimeout(300);
      if (wantPages.includes("ccdrill")) await snap(page, "costcenter-drill", w, h);
      if (wantPages.includes("entity")) {
        await page.click("[data-testid=group-entity-table-row]"); await page.waitForSelector("[data-testid=drill]");
        await page.waitForFunction(() => !document.body.innerText.includes("Reading Smartscape") && !document.body.innerText.includes("Loading the daily trend"), null, { timeout: 15000 });
        await page.waitForTimeout(300); await snap(page, "entity-drill", w, h);
      }
    }
  }
  if (wantPages.some((p) => ["products", "productdrill"].includes(p))) {
    await go("products");
    if (wantPages.includes("products")) await snap(page, "products", w, h);
    if (wantPages.includes("productdrill")) { await page.click("[data-testid=product-table-row]"); await page.waitForSelector("[data-testid=group-drill]"); await page.waitForTimeout(300); await snap(page, "product-drill", w, h); }
  }
  if (wantPages.includes("entities")) { await go("entities"); await snap(page, "entities", w, h); }
  if (wantPages.includes("settings")) { await go("settings"); await snap(page, "settings", w, h); }
  await ctx.close();
}
await browser.close(); server.close();
const misses = log.filter((l) => l.includes("FIXTURE MISS")).length;
writeFileSync(`${shots}/console.txt`, log.length ? log.join("\n") + "\n" : "");
writeFileSync(`${shots}/console-warnings.txt`, [...warn].join("\n") + "\n");
console.log(`shots in ${shots}; console/page/network problems: ${log.length} (fixture misses: ${misses})`);
if (log.length) console.log(log.slice(0, 12).join("\n"));
process.exit(log.length ? 1 : 0);
