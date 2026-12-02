// WCAG contrast check for the text / background pairs the stylesheet renders. The colours are READ from the :root custom properties
// of ui/app/styles/app.css, so the check tests what is shipped, not a copy. Panels are translucent navy over the page, so the
// check uses the page colour and the solid panel colour (the panel over the page is between them).
// Run: npm run contrast. Exit 1 when a pair is below its minimum (4.5:1 text, 3:1 large text or non-text marks).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../ui/app/styles/app.css"), "utf8");
const root = css.slice(css.indexOf(":root"), css.indexOf("}", css.indexOf(":root")));
const C = {};
for (const m of root.matchAll(/--ds-([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\b/g)) C[m[1]] = m[2];
C.greenInk = "#04140D"; // text on the selected period pill (green fill)
const need = ["bg", "panel-solid", "panel2", "fg", "muted", "green", "gold", "gold-ink", "blue", "violet", "cyan", "coral", "amber", "green2"];
for (const n of need) if (!C[n]) { console.log(`MISSING custom property --ds-${n} in app.css`); process.exit(1); }
// [text, background, where, minimum]
const PAIRS = [
  ["fg", "bg", "body text on the page"], ["fg", "panel-solid", "panel text"], ["fg", "panel2", "button text"],
  ["muted", "bg", "notes and header lines on the page"], ["muted", "panel-solid", "muted text and table headers in panels"], ["muted", "panel2", "muted text on buttons"],
  ["green", "bg", "money numbers, section labels"], ["green", "panel-solid", "money numbers in panels, At status"],
  ["gold", "panel-solid", "commit label"], ["blue", "panel-solid", "run-rate accent (non-text mark)", 3],
  ["cyan", "panel-solid", "links, Under status, headroom label"], ["cyan", "bg", "links on the page"],
  ["coral", "panel-solid", "Over status, unallocated, error text"], ["coral", "bg", "error text on the page"],
  ["amber", "panel-solid", "pending-allow-list badge, hints, warnings"], ["amber", "bg", "clamp note on the page"], ["violet", "panel-solid", "chart colour (non-text mark)", 3],
  ["gold-ink", "gold", "active tab, primary button, EXAMPLE tag: dark text on the gold fill"],
  ["greenInk", "green", "selected period pill: dark text on the green fill"], ["greenInk", "green2", "selected period pill, darker end of the fill"],
];
const lum = (hex) => {
  const v = hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
let bad = 0;
for (const [t, b, where, min = 4.5] of PAIRS) {
  const r = ratio(C[t], C[b]); const ok = r >= min;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${r.toFixed(2).padStart(5)}:1  (min ${min})  ${t} on ${b}  ${where}`);
}
// Positive control: the checker must be able to fail. Light text on the gold fill is the known-bad pair the design forbids.
const control = ratio(C.fg, C.gold);
if (control >= 4.5) { console.log("CONTROL BROKEN: light text on gold should fail small-text AA"); process.exit(2); }
console.log(`control: fg on gold = ${control.toFixed(2)}:1 (expected below 4.5, so the checker can fail)`);
process.exit(bad ? 1 : 0);
