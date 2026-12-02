// Dynatrace brand font (DT Flow, Light + Medium), registered at runtime because the AppEngine bundler has no loader
// for font files in CSS. The woff2 files are copied by build.ui.assets in app.config.json. A missing file falls back to
// the system stack in app.css, and fails quietly.
export const FONT_FAMILY = "DT Flow";
const FACES: [number, string][] = [[300, "DTFlow-Light"], [500, "DTFlow-Medium"]];

export function installFonts(): void {
  if (typeof document === "undefined" || document.getElementById("cb-fonts")) return;
  const el = document.createElement("style");
  el.id = "cb-fonts";
  el.textContent = FACES.map(([w, f]) =>
    `@font-face{font-family:"${FONT_FAMILY}";font-weight:${w};font-style:normal;font-display:swap;src:url("./fonts/${f}.woff2") format("woff2");}`).join("\n");
  document.head.appendChild(el);
}
