// node qa/intro-harness/build.mjs : bundles the intro alone into qa/intro-harness/out/
import { build } from "esbuild";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
mkdirSync(resolve(here, "out/brand"), { recursive: true });
await build({ entryPoints: [resolve(here, "main.tsx")], bundle: true, outfile: resolve(here, "out/bundle.js"), jsx: "automatic", loader: { ".css": "css", ".svg": "dataurl" }, logLevel: "warning", absWorkingDir: root });
copyFileSync(resolve(root, "ui/assets/brand/dt-logo-rev-horizontal.svg"), resolve(here, "out/brand/dt-logo-rev-horizontal.svg"));
writeFileSync(resolve(here, "out/index.html"), `<!doctype html><meta charset=utf-8><link rel=stylesheet href=bundle.css><style>body{margin:0}.cb-btn{font:inherit;color:#fff;background:#14243a;border:1px solid #27405e;border-radius:6px;padding:6px 14px;cursor:pointer}</style><div id=root></div><script src=bundle.js></script>`);
console.log("built");
