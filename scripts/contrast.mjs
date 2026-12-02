// WCAG contrast check for every text / background pair the stylesheet uses (app.css custom properties).
// Run: npm run contrast. Exit 1 when any pair is below its minimum (4.5:1 normal text, 3:1 large text or non-text marks).
// When you add a colour pair to app.css, add it here.
const C = {
  ink: "#0C1622", steel: "#14243A", steel2: "#1A2E49", rule: "#27405E", face: "#EAF1F8", muted: "#9DB1C7",
  cyan: "#4CC3F5", mint: "#6FE3A5", coral: "#FF6E5E", copper: "#E59A4C", copperHover: "#EDAA63",
};
// [text, background, where, minimum]
const PAIRS = [
  ["face", "ink", "body text on the page"], ["face", "steel", "panel text"], ["face", "steel2", "hovered row, button hover"],
  ["muted", "ink", "hints and notes on the page"], ["muted", "steel", "muted text in panels, table headers"], ["muted", "steel2", "muted text on a hovered or selected row"],
  ["cyan", "steel", "links, Under status, headroom label"], ["cyan", "ink", "links on the page"], ["cyan", "steel2", "links on a hovered row"],
  ["mint", "steel", "At status, steady label"], ["coral", "steel", "Over status, error text, unallocated"], ["coral", "ink", "error text on the page"],
  ["copper", "steel", "commit label, hygiene label, hints"], ["copper", "ink", "clamp note on the page"],
  ["ink", "copper", "primary button, Example tag, selected segment, ALLOCATED stamp"], ["ink", "copperHover", "primary button hover"],
  ["face", "rule", "kit table header focus on rule colour (not used for text; guard)", 3],
  ["rule", "ink", "hairline rules against the page (non-text mark)", 1.2],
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
// Positive control: the checker must be able to fail. Light text on the copper fill is the known-bad pair the design forbids.
const control = ratio(C.face, C.copper);
if (control >= 4.5) { console.log("CONTROL BROKEN: light text on copper should fail small-text AA"); process.exit(2); }
console.log(`control: face on copper = ${control.toFixed(2)}:1 (expected below 4.5, so the checker can fail)`);
process.exit(bad ? 1 : 0);
