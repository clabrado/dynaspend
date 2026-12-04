// Bundles the REAL ui/main.tsx for a plain browser. Only the four modules that talk to the platform are swapped for fixture readers
// (runner, settingsApi, stateClient, assist); no fixture code is part of the shipped app. Output: dist/harness/ (gitignored).
// Usage: node scripts/harness/build.mjs
import { build } from "esbuild";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = resolve(root, "dist/harness");
const swap = { runner: "fixture-runner.ts", settingsApi: "fixture-settings-api.ts", stateClient: "fixture-state.ts", assist: "fixture-assist.ts" };
const plugin = {
  name: "fixture-swap",
  setup(b) {
    b.onResolve({ filter: /\/data\/(runner|settingsApi|stateClient|assist)$/ }, (a) => ({ path: resolve(root, "scripts/harness", swap[a.path.split("/").pop()]) }));
  },
};
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [resolve(root, "ui/main.tsx")], bundle: true, outfile: resolve(out, "bundle.js"), format: "iife", target: "es2022",
  loader: { ".css": "css", ".svg": "dataurl", ".png": "dataurl", ".json": "json" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [plugin], logLevel: "warning", absWorkingDir: root,
});
for (const d of ["brand", "fonts", "icon"]) cpSync(resolve(root, "ui/assets", d), resolve(out, d), { recursive: true });
writeFileSync(resolve(out, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DynaSpend (fixture harness)</title><link rel="icon" href="./icon/dynaspend.svg"><link rel="stylesheet" href="bundle.css"></head><body><div id="root"></div><script src="bundle.js"></script></body></html>`);
console.log("harness built:", out);
