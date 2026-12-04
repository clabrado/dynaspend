// Rate card screenshots of the REAL app bundle over the captured fixture and the SYNTHETIC Acme Bourbon card only (build.mjs first).
// Output: $SHOTS_DIR (default ~/agent-tools/dynaspend-130/shots) and console.txt (must be empty).
// Usage: node scripts/harness/shoot-ratecard.mjs [sizes=1920x1080,1440x900,1280x800,390x844]
import { chromium } from "playwright-core";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const site = resolve(root, "dist/harness");
const shots = resolve(process.env.SHOTS_DIR ?? `${process.env.HOME}/agent-tools/dynaspend-130/shots`);
mkdirSync(shots, { recursive: true });
const fixture = JSON.parse(readFileSync(resolve(root, "qa/fixtures/captured/fixture.json"), "utf8"));
const sizes = (process.argv[2] ?? "1920x1080,1440x900,1280x800,390x844").split(",").map((s) => s.split("x").map(Number));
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

const acme = JSON.parse(readFileSync(resolve(root, "ui/app/__tests__/fixtures/acme-bourbon.json"), "utf8"));
// A copy of the synthetic card with two capability names changed, as a customer card with unfamiliar billing items would look:
// one line Assist can place, one it cannot (chosen by hand). Same prices, units and structure.
const odd = JSON.parse(JSON.stringify(acme));
odd.rates.find((r) => r.capability.startsWith("Log Management & Analytics - Retain with Included Queries")).capability = "Log Retention incl. Queries - SaaS";
odd.rates.find((r) => r.capability.startsWith("Automation Workflow")).capability = "Workflow Automation Hours - SaaS";

for (const [w, h] of sizes) {
  // 1. empty panel
  let { page, ctx } = await open(w, h);
  await page.click("[data-testid=tab-ratecard]"); await page.waitForSelector("[data-testid=no-card]"); await page.waitForTimeout(300);
  await snap(page, "ratecard-empty", w, h);
  // 2. preview: paste, Assist suggests one line, one line mapped by hand
  await page.fill("[data-testid=card-text]", JSON.stringify(odd));
  await page.click("[data-testid=check-card]");
  await page.waitForSelector("[data-testid=preview]");
  await page.waitForFunction(() => /Assist suggested/.test(document.querySelector("[data-testid=assist-note]")?.textContent ?? ""));
  await page.selectOption("tr[data-testid=preview-row]:has-text('Workflow Automation Hours') select", "Automation Workflow");
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap(page, "ratecard-preview", w, h);
  await ctx.close();
  // 3. active card
  ({ page, ctx } = await open(w, h, "?fixture=1&intro=0&card=acme"));
  await page.click("[data-testid=tab-ratecard]"); await page.waitForSelector("[data-testid=active-card]"); await page.waitForTimeout(300);
  await snap(page, "ratecard-active", w, h);
  // 4. Overview with contract-rate labels, and the ledger with list-price fallback flags
  await page.click("[data-testid=tab-overview]"); await page.waitForSelector("[data-testid=kpi-spend]"); await page.waitForTimeout(500);
  await snap(page, "overview-contract", w, h);
  await page.waitForSelector("[data-testid=rate-list-fallback], [data-testid=rate-contract]");
  await page.locator("[data-testid=ledger]").screenshot({ path: `${shots}/ledger-flags-${w}x${h}.png` });
  await page.locator("[data-testid=caps]").screenshot({ path: `${shots}/capabilities-flags-${w}x${h}.png` });
  await ctx.close();
}
await browser.close(); server.close();
writeFileSync(`${shots}/console.txt`, log.length ? log.join("\n") + "\n" : "");
console.log(`shots in ${shots}; console/page/network problems: ${log.length}`);
if (log.length) console.log(log.slice(0, 12).join("\n"));
process.exit(log.length ? 1 : 0);
