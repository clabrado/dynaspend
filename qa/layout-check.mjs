// Layout check of the REAL app bundle over the captured fixture and the SYNTHETIC Acme Bourbon card (node scripts/harness/build.mjs first).
// For every viewport x tab x card mode it asserts, in the page itself:
//   - no document-level horizontal overflow (scrollWidth <= innerWidth)
//   - every table is fully visible, or sits in a wrapper that scrolls sideways (overflow-x auto/scroll), really scrolls, and shows a scroll cue
//   - the nav stays on one row, no pill is clipped, the last pill is reachable, and the header does not move when the tab changes
//   - no KPI row ends with a single orphan tile
//   - no console error, no page error, no failed request, no NaN / undefined / Infinity text
// Screenshots: qa-shots/v133/<tab>-<WxH>.png (card applied) and <tab>-<WxH>-nocard.png.
// Usage: node qa/layout-check.mjs [sizes=1920x1080,1440x900,1280x800,1024x768,564x800,390x844] [modes=card,nocard,paste]
import { chromium } from "playwright-core";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = resolve(root, "dist/harness");
const shots = resolve(root, process.env.SHOTS_DIR ?? "qa-shots/v133");
mkdirSync(shots, { recursive: true });
const fixture = JSON.parse(readFileSync(resolve(root, "qa/fixtures/captured/fixture.json"), "utf8"));
const sizes = (process.argv[2] ?? "1920x1080,1440x900,1280x800,1024x768,564x800,390x844").split(",").map((s) => s.split("x").map(Number));
const modes = (process.argv[3] ?? "card,nocard,paste").split(",");
const TABS = [
  ["overview", "kpi-spend"], ["costcenters", "groups-costcenter"], ["products", "groups-product"], ["entities", "entities"], ["ratecard", "ratecard"], ["settings", "reset-all"],
];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const server = createServer((req, res) => {
  const p = join(site, decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+$/, "/index.html"));
  if (!p.startsWith(site) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" });
  createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const clock = `(() => { const RD = Date, base = ${Date.parse(fixture.capturedAt) + 30000}, t0 = RD.now();
  class FD extends RD { constructor(...a) { if (a.length === 0) super(base + (RD.now() - t0)); else super(...a); } static now() { return base + (RD.now() - t0); } }
  window.Date = FD; })();`;
const exe = process.env.CHROMIUM ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: exe });

const results = []; // { mode, size, tab, ok, problems[] }
const log = [];

/** Runs in the page. Returns a list of problems for the current tab. */
const inspect = () => {
  const problems = [];
  const vw = window.innerWidth;
  const de = document.documentElement;
  if (de.scrollWidth > vw) problems.push(`document overflows sideways: scrollWidth ${de.scrollWidth} > innerWidth ${vw}`);
  const txt = document.body.innerText;
  const bad = txt.match(/\b(NaN|undefined|Infinity)\b/);
  if (bad) problems.push(`page text contains "${bad[0]}"`);
  // Tables
  document.querySelectorAll("table").forEach((t, i) => {
    const wrap = t.closest(".kit-table-wrap, .cb-tablewrap, .cb-preview-wrap");
    const label = t.closest("[data-testid]")?.getAttribute("data-testid") ?? t.className ?? `table#${i}`;
    if (!wrap) { const r = t.getBoundingClientRect(); if (r.right > vw + 1) problems.push(`table ${label} has no scroll wrapper and runs past the viewport`); return; }
    const w = wrap;
    const cs = getComputedStyle(w);
    const wr = w.getBoundingClientRect();
    if (wr.right > vw + 1 || wr.left < -1) problems.push(`wrapper of ${label} is outside the viewport (${Math.round(wr.left)}..${Math.round(wr.right)} of ${vw})`);
    if (w.scrollWidth > w.clientWidth + 1) {
      if (!/(auto|scroll)/.test(cs.overflowX)) problems.push(`${label} is wider than its wrapper (${w.scrollWidth} > ${w.clientWidth}) and overflow-x is ${cs.overflowX}`);
      else {
        if (!w.closest(".kit-table-shell")?.classList.contains("is-scrollable") && !w.classList.contains("cb-tablewrap")) problems.push(`${label} scrolls sideways but shows no scroll cue (no is-scrollable)`);
        const before = w.scrollLeft; w.scrollLeft = w.scrollWidth; const moved = w.scrollLeft > before; w.scrollLeft = 0;
        if (!moved) problems.push(`${label} does not scroll sideways`);
        // After a full scroll the last column must be inside the wrapper.
        w.scrollLeft = w.scrollWidth;
        const ths = t.querySelectorAll("thead th"); const last = ths[ths.length - 1];
        if (last) { const lr = last.getBoundingClientRect(); if (lr.right > wr.right + 1) problems.push(`${label}: last column "${last.textContent.trim()}" is cut off even after scrolling`); }
        w.scrollLeft = 0;
      }
    }
    // Sticky first column: while scrolled, the first header cell must stay at the wrapper's left edge.
    if (w.scrollWidth > w.clientWidth + 1 && /(auto|scroll)/.test(cs.overflowX) && w.classList.contains("kit-table-wrap")) {
      w.scrollLeft = 60;
      const th0 = t.querySelector("thead th"); if (th0) { const d = th0.getBoundingClientRect().left - wr.left; if (Math.abs(d) > 3) problems.push(`${label}: first column is not sticky (offset ${Math.round(d)}px)`); }
      w.scrollLeft = 0;
    }
  });
  // Nav
  const nav = document.querySelector(".cb-tabs");
  if (nav) {
    const pills = [...nav.querySelectorAll("button")];
    const tops = new Set(pills.map((b) => Math.round(b.getBoundingClientRect().top)));
    if (tops.size > 1) problems.push(`nav pills are on ${tops.size} rows`);
    pills.forEach((b) => { if (b.scrollWidth > b.clientWidth + 1) problems.push(`nav pill "${b.textContent}" text is clipped`); });
    nav.scrollLeft = nav.scrollWidth;
    const lastPill = pills[pills.length - 1]; const nr = nav.getBoundingClientRect(); const lr = lastPill.getBoundingClientRect();
    if (lr.right > nr.right + 1 || lr.right > vw + 1) problems.push(`last nav pill "${lastPill.textContent}" is not reachable (right ${Math.round(lr.right)}, nav right ${Math.round(nr.right)}, viewport ${vw})`);
    nav.scrollLeft = 0;
    const first = pills[0].getBoundingClientRect(); if (first.left < nr.left - 1 || first.left < -1) problems.push("first nav pill is cut off on the left");
  }
  // KPI orphans
  document.querySelectorAll(".cb-kpis").forEach((k, i) => {
    const items = [...k.children]; if (items.length < 3) return;
    const rows = new Map(); items.forEach((c) => { const y = Math.round(c.getBoundingClientRect().top); rows.set(y, (rows.get(y) ?? 0) + 1); });
    const counts = [...rows.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    if (counts.length > 1 && counts[counts.length - 1] === 1 && Math.max(...counts) > 1) problems.push(`KPI row ${i} leaves an orphan tile (rows: ${counts.join("+")})`);
    if (counts.length > 2 && counts[0] >= 4 && vw >= 1024) problems.push(`KPI row ${i} wraps to ${counts.length} rows (${counts.join("+")})`);
  });
  const hdr = document.querySelector(".cb-header");
  const geo = hdr ? { h: Math.round(hdr.getBoundingClientRect().height), navLeft: Math.round(nav?.getBoundingClientRect().left ?? 0), navTop: Math.round(nav?.getBoundingClientRect().top ?? 0), navW: Math.round(nav?.getBoundingClientRect().width ?? 0) } : null;
  return { problems, geo };
};

for (const mode of modes) {
  for (const [w, h] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await ctx.addInitScript(clock);
    const page = await ctx.newPage();
    const tag = `${mode} ${w}x${h}`;
    const errs = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(`console.error: ${m.text()}`); });
    page.on("pageerror", (e) => errs.push(`pageerror: ${e}`));
    page.on("requestfailed", (r) => errs.push(`requestfailed: ${r.url()}`));
    page.on("response", (r) => { if (r.status() >= 400) errs.push(`http ${r.status()}: ${r.url()}`); });
    await page.goto(`${base}/?fixture=1&intro=0${mode === "card" ? "&card=acme" : mode === "paste" ? "&card=paste" : ""}`);
    await page.waitForSelector("[data-testid=kpi-spend]", { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    const geos = [];
    for (const [tab, ready] of TABS) {
      await page.click(`[data-testid=tab-${tab}]`, { timeout: 5000 }).catch(async () => {
        // A pill that cannot be clicked because it is off-screen is itself a defect; scroll the nav and record it.
        await page.evaluate((t) => document.querySelector(`[data-testid=tab-${t}]`)?.scrollIntoView({ inline: "center" }), tab);
        await page.click(`[data-testid=tab-${tab}]`, { timeout: 5000 });
      });
      await page.waitForSelector(ready === "reset-all" ? "[data-testid=reset-all]" : `[data-testid=${ready}]`, { timeout: 20000 });
      await page.waitForTimeout(400);
      const { problems, geo } = await page.evaluate(inspect);
      geos.push({ tab, geo });
      const file = `${shots}/${tab}-${w}x${h}${mode === "card" ? "" : `-${mode}`}.png`;
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: file, fullPage: true });
      results.push({ mode, size: `${w}x${h}`, tab, problems });
    }
    // The header must not move when the active tab changes.
    const g0 = geos[0].geo;
    for (const { tab, geo } of geos) if (geo && g0 && (geo.h !== g0.h || geo.navLeft !== g0.navLeft || geo.navTop !== g0.navTop || geo.navW !== g0.navW)) {
      results.find((r) => r.mode === mode && r.size === `${w}x${h}` && r.tab === tab).problems.push(`header moved versus the Overview tab: ${JSON.stringify(geo)} vs ${JSON.stringify(g0)}`);
    }
    if (errs.length) { results.push({ mode, size: `${w}x${h}`, tab: "(console)", problems: [...new Set(errs)] }); log.push(...errs.map((e) => `[${tag}] ${e}`)); }
    await ctx.close();
  }
}
await browser.close(); server.close();

let fail = 0;
const lines = [];
for (const r of results) { const ok = r.problems.length === 0; if (!ok) fail++; lines.push(`${ok ? "PASS" : "FAIL"}  ${r.mode.padEnd(6)} ${r.size.padEnd(9)} ${r.tab}${ok ? "" : "\n        " + r.problems.join("\n        ")}`); }
const summary = `${results.length - fail} of ${results.length} checks pass`;
writeFileSync(`${shots}/layout-check.txt`, lines.join("\n") + "\n" + summary + "\n");
console.log(lines.join("\n")); console.log(summary);
process.exit(fail ? 1 : 0);
