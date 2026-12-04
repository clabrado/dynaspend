// dynaspend-rate-card: apply a customer rate card to the DynaSpend app on a tenant, as a deployment. Bundled by
// `npm run build-skill` into claude/skills/dynaspend-rate-card/scripts/dynaspend-rate-card.mjs (self-contained, shares the app's validator and matcher).
// Everything goes through dtctl: DQL with `dtctl query`, the app's store through the app function `dtctl exec function my.dynaspend/rate-card`.
// It never reads a token or a credential file, never calls `dtctl restore`, never uses -v/-vv/--debug, and never changes the dtctl context.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { validateRateCardText, formatIssue, type RateCard } from "../ui/app/data/rateCard";
import { suspectMapping, buildPreview, candidateTypes, entitledTypes, matchDeterministic, unmatchedLines, type MapEntry } from "../ui/app/data/rateMatch";
import { NO_COMMIT_NOTE, NO_TERM_NOTE, applyCard, parseActiveCard, serializeActiveCard, type ActiveCard } from "../ui/app/data/rateApply";
import { defaultSettings } from "../ui/app/data/settings";
import { costOf, defaultRates, nativeUnits, unitOf } from "../ui/app/data/rates";
import { baseTotalsDql } from "../ui/app/data/dql";

const HOUSE_TENANT = "fhv";
const FN = "my.dynaspend/rate-card";
const args = process.argv.slice(2);
const cmd = args.shift() ?? "help";
const flag = (n: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const has = (n: string): boolean => args.includes(`--${n}`);
const VALUE_FLAGS = new Set(["--context", "--seen", "--mapping"]);
const pos = (): string[] => args.filter((a, i) => !a.startsWith("--") && !VALUE_FLAGS.has(args[i - 1] ?? ""));
const die = (m: string): never => { console.error(`dynaspend-rate-card: ${m}`); process.exit(1); };

// ---- dtctl ---------------------------------------------------------------------------------------------------------------
const dtctl = (a: string[], ctx?: string): string => {
  const full = [...(ctx ? ["--context", ctx] : []), ...a];
  try { return execFileSync("dtctl", full, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { const x = e as { stdout?: string; stderr?: string; message: string }; return die(`dtctl ${a[0]} failed: ${(x.stderr || x.stdout || x.message).slice(0, 600)}`); }
};
function resolveContext(): string {
  const requested = flag("context");
  const current = dtctl(["config", "current-context"]).trim();
  const target = requested ?? current;
  if (target !== HOUSE_TENANT && !has("approved-by-chris")) die(`target tenant is "${target}". Only ${HOUSE_TENANT} is allowed by default. Ask Chris first, then pass --context ${target} --approved-by-chris.`);
  if (!requested && current !== HOUSE_TENANT) die(`the current dtctl context is "${current}", not ${HOUSE_TENANT}. Pass --context explicitly (and ask Chris if it is not ${HOUSE_TENANT}).`);
  return requested ?? "";
}
const query = (dql: string, ctx: string): Record<string, unknown>[] => (JSON.parse(dtctl(["query", dql, "-o", "json"], ctx)) as { records?: Record<string, unknown>[] }).records ?? [];

function callFn(payload: { action: "get" | "set" | "remove"; value?: string }, ctx: string): { ok: boolean; value?: string | null; error?: string } {
  const dir = mkdtempSync(join(tmpdir(), "dynaspend-rc-"));
  const f = join(dir, "payload.json");
  writeFileSync(f, JSON.stringify(payload), { mode: 0o600 });
  const out = dtctl(["exec", "function", FN, "--method", "POST", "--data", f, "-o", "json"], ctx);
  const found = (function walk(v: unknown): { ok: boolean; value?: string | null; error?: string } | null {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.ok === "boolean" && ("value" in o || "error" in o || Object.keys(o).length === 1)) return o as { ok: boolean };
      for (const k of Object.keys(o)) { const r = walk(o[k]); if (r) return r; }
    }
    if (typeof v === "string") { try { return walk(JSON.parse(v)); } catch { return null; } }
    return null;
  })(JSON.parse(out));
  return found ?? die(`unexpected function reply: ${out.slice(0, 300)}`);
}

// ---- helpers -------------------------------------------------------------------------------------------------------------
const readCard = (p: string): RateCard => {
  const r = validateRateCardText(readFileSync(p, "utf8"));
  if (!r.ok || !r.card) { for (const e of r.errors) console.error(`  ${formatIssue(e)}`); return die(`${p}: ${r.errors.length} problem(s). Nothing was applied.`); }
  for (const w of r.warnings) console.error(`  warning ${formatIssue(w)}`);
  return r.card;
};
const seenFile = (cardPath: string): string => join(dirname(resolve(cardPath)), "seen.json");
const mappingFile = (cardPath: string): string => flag("mapping") ?? join(dirname(resolve(cardPath)), "mapping.json");
const loadSeen = (cardPath: string): string[] => { try { return (JSON.parse(readFileSync(flag("seen") ?? seenFile(cardPath), "utf8")) as { eventTypes: string[] }).eventTypes; } catch { return []; } };
const loadMapping = (cardPath: string): MapEntry[] => { try { return (JSON.parse(readFileSync(mappingFile(cardPath), "utf8")) as { mappings: MapEntry[] }).mappings; } catch { return die(`no mapping file at ${mappingFile(cardPath)}. Run: map <card.json>`); } };

const termText = (c: RateCard): string => (c.contract_term ? `term ${c.contract_term.start} to ${c.contract_term.end}` : "no contract term");

function printPreview(card: RateCard, mapping: MapEntry[], seen: string[]): void {
  const p = buildPreview(card, mapping, seen);
  for (const l of p) console.log(`  [${l.status.padEnd(13)}] ${l.capability}  ->  ${l.billingType ?? "(none: list price)"}  (${l.method}; card unit ${l.cardUnit}${l.billingUnit ? `, billing unit ${l.billingUnit}` : ""})  ${l.note}`);
  const n = (s: string) => p.filter((l) => l.status === s).length;
  console.log(`\n  ${n("applied")} applied, ${n("unmapped")} unmapped, ${n("unit-mismatch")} unit mismatch, ${n("conflict")} conflict, of ${p.length} lines`);
  const ent = entitledTypes(card, candidateTypes(seen));
  console.log(`  entitled without a rate: ${ent.types.length} map to billing types (${ent.types.join(", ") || "none"}); unmatched names: ${ent.unmatched.join(", ") || "none"}`);
  // The same rules the app enforces on Assist suggestions, applied to every non-exact mapping (agent, assist, manual).
  const exactTaken = (self: string) => new Set(mapping.filter((m) => m.billing_type && (m.method === "exact" || m.method === "normalized") && m.rate_capability !== self).map((m) => m.billing_type as string));
  for (const m of mapping) {
    if (!m.billing_type || m.method === "exact" || m.method === "normalized") continue;
    const line = card.rates.find((r) => r.capability === m.rate_capability);
    const why = line ? suspectMapping(line, m.billing_type, exactTaken(m.rate_capability), m.confidence) : null;
    if (why) console.log(`  SUSPECT: "${m.rate_capability}" -> ${m.billing_type}: ${why}. Prefer no mapping (list price) to a guess.`);
  }
  const blocking = p.filter((l) => l.status === "conflict" || l.status === "unit-mismatch");
  if (blocking.length) console.log(`  NOTE: ${blocking.length} line(s) will NOT price usage until fixed in mapping.json`);
}

// ---- commands ------------------------------------------------------------------------------------------------------------
function main(): void {
  if (cmd === "help" || has("help")) {
    console.log(`usage: dynaspend-rate-card.mjs <command> ...
  validate <card.json>                         check the card (same validator as the app)
  seen <card.json> [--context c]              read billing event types from the tenant -> seen.json next to the card
  map <card.json>                              exact + normalized matching -> mapping.json next to the card; prints the lines YOU must reason about
  preview <card.json> [--context c]           show the mapping, the effective commit/term, and the diff against what is stored (read only)
  apply <card.json> [--apply] [--context c]   dry run unless --apply; stores the card in the app, reads it back, recomputes one known total
  verify [<card.json>] [--context c]          read back the stored card and recompute one capability's cost for the last full UTC day, card vs list
  remove [--apply] [--context c]              revert to list prices (dry run unless --apply)
  non-fhv tenants need --context <name> --approved-by-chris (ask Chris first)`);
    return;
  }
  if (cmd === "validate") { const c = readCard(pos()[0] ?? die("card path required")); console.log(`OK: ${c.customer}, ${c.source}, ${c.rates.length} rates, ${c.entitled_without_rate_in_order_form?.capabilities.length ?? 0} entitled without a rate, ${termText(c)}${c.contract_term ? "" : " (the app uses the calendar year for the commit forecast)"}`); return; }
  const cardPath = pos()[0];
  if (cmd === "map") {
    const c = readCard(cardPath ?? die("card path required"));
    const seen = loadSeen(cardPath);
    const mappings = matchDeterministic(c, candidateTypes(seen));
    writeFileSync(mappingFile(cardPath), JSON.stringify({ note: "Edit billing_type for lines with method \"none\" (use method \"agent\" and a short rationale). Names must be billing event.type values.", candidates: candidateTypes(seen).map((t) => ({ type: t, unit: unitOf(t).unit })), mappings }, null, 2) + "\n");
    const rest = unmatchedLines(c, mappings);
    console.log(`mapping written to ${mappingFile(cardPath)}: ${mappings.filter((m) => m.method === "exact").length} exact, ${mappings.filter((m) => m.method === "normalized").length} normalized, ${rest.length} need your reasoning${seen.length ? "" : " (no seen.json: run `seen` first so candidates include tenant types)"}`);
    for (const l of rest) console.log(`  - "${l.capability}" (card unit: ${l.unit_of_measure})`);
    return;
  }
  const ctx = resolveContext();
  if (cmd === "seen") {
    const rows = query('fetch dt.system.events, from: now()-365d | filter event.kind == "BILLING_USAGE_EVENT" | summarize n = count(), by: {event.type}', ctx);
    const eventTypes = rows.map((r) => String(r["event.type"])).filter(Boolean).sort();
    writeFileSync(seenFile(cardPath ?? "."), JSON.stringify({ eventTypes, units: Object.fromEntries(eventTypes.map((t) => [t, unitOf(t).unit])) }, null, 2) + "\n");
    console.log(`${eventTypes.length} billing event types seen on this tenant in the last year:\n${eventTypes.map((t) => `  ${t}  [${unitOf(t).unit}]`).join("\n")}`);
    return;
  }
  const current = (): ActiveCard | null => { const r = callFn({ action: "get" }, ctx); return r.ok && r.value ? parseActiveCard(r.value) : null; };
  if (cmd === "remove") {
    const cur = current();
    console.log(cur ? `stored card: ${cur.card.customer}, ${cur.card.source} (applied ${cur.appliedAt} by ${cur.appliedBy})` : "no card is stored: the app is already on list prices");
    if (!has("apply")) { console.log("dry run: nothing changed. Add --apply to remove."); return; }
    const r = callFn({ action: "remove" }, ctx);
    if (!r.ok) die(`remove failed: ${r.error}`);
    console.log(current() ? die("the card is still stored after remove") : "removed. Read back: no card stored, the app is on list prices.");
    return;
  }
  if (cmd === "preview" || cmd === "apply") {
    const c = readCard(cardPath ?? die("card path required"));
    const seen = loadSeen(cardPath);
    const mapping = loadMapping(cardPath);
    console.log(`card: ${c.customer}, ${c.source}, ${c.currency}, ${termText(c)}${c.contract_term ? "" : ": " + NO_TERM_NOTE}${c.minimum_annual_commitment > 0 ? "" : ". " + NO_COMMIT_NOTE}`);
    printPreview(c, mapping, seen);
    const active: ActiveCard = { version: 1, card: c, mapping, appliedAt: new Date().toISOString(), appliedBy: "dynaspend-rate-card skill", via: "skill" };
    const eff = applyCard(defaultSettings(), active, seen);
    console.log(`\n  effective commit ${eff.commitAmount} ${eff.currency}, contract year ${eff.termStart} to ${eff.termEnd}`);
    const cur = current();
    if (!cur) console.log("  stored now: no card (list prices)");
    else {
      const was = new Map(cur.mapping.map((m) => [m.rate_capability, m.billing_type]));
      const diffs = mapping.filter((m) => was.get(m.rate_capability) !== m.billing_type).length;
      console.log(`  stored now: ${cur.card.customer}, ${cur.card.source}; ${diffs} line mapping(s) differ; commit ${cur.card.minimum_annual_commitment} -> ${c.minimum_annual_commitment}; term ${cur.card.contract_term ? `${cur.card.contract_term.start}..${cur.card.contract_term.end}` : "none"} -> ${c.contract_term ? `${c.contract_term.start}..${c.contract_term.end}` : "none"}`);
    }
    if (cmd === "preview" || !has("apply")) { console.log(cmd === "apply" ? "\ndry run: nothing stored. Add --apply to store." : "\nread only: nothing stored."); return; }
    const bad = buildPreview(c, mapping, seen).filter((l) => l.status === "conflict" || l.status === "unit-mismatch");
    if (bad.length) die(`${bad.length} line(s) in conflict or with a unit mismatch. Fix mapping.json first.`);
    const text = serializeActiveCard(active);
    const r = callFn({ action: "set", value: text }, ctx);
    if (!r.ok) die(`store failed: ${r.error}`);
    verify(ctx, active);
    return;
  }
  if (cmd === "verify") { verify(ctx, cardPath ? undefined : undefined); return; }
  die(`unknown command "${cmd}". Run with help.`);
}

/** Read the stored value back and recompute one known total (the largest base capability, last full UTC day): with the card, and at list price. */
function verify(ctx: string, sent?: ActiveCard): void {
  const stored = callFn({ action: "get" }, ctx);
  const back = stored.value ? parseActiveCard(stored.value) : null;
  if (!back) { console.log("read back: no card stored (the app is on list prices)"); return; }
  const same = sent ? JSON.stringify(back.card) === JSON.stringify(sent.card) && JSON.stringify(back.mapping) === JSON.stringify(sent.mapping) : true;
  console.log(`read back: ${back.card.customer}, ${back.card.source}, ${back.mapping.length} mapping lines, via ${back.via}${sent ? `; identical to what was sent: ${same ? "yes" : "NO"}` : ""}`);
  if (!same) die("the stored card differs from the one sent");
  const day = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
  const from = new Date(day.getTime() - 86_400_000).toISOString(), to = day.toISOString();
  const rows = query(baseTotalsDql({ from, to }), ctx);
  const seen = rows.map((r) => String(r["event.type"]));
  const eff = applyCard(defaultSettings(), back, seen);
  const list = defaultRates();
  const rank = rows.map((r) => ({ type: String(r["event.type"]), raw: Number(r.usage) })).filter((r) => Number.isFinite(r.raw) && r.raw > 0 && eff.rateInfo?.contractTypes.includes(r.type))
    .map((r) => ({ ...r, cost: costOf(eff.rates, r.type, r.raw) ?? 0 })).sort((a, b) => b.cost - a.cost);
  const top = rank[0];
  if (!top) { console.log(`no capability with a contract rate had usage on ${from.slice(0, 10)} (UTC): nothing to recompute for that day`); return; }
  const withCard = costOf(eff.rates, top.type, top.raw), atList = costOf(list, top.type, top.raw);
  console.log(`recompute (${from.slice(0, 10)} UTC, ${top.type}): ${nativeUnits(top.type, top.raw).toFixed(2)} ${unitOf(top.type).unit}; with card ${withCard?.toFixed(4)} ${eff.currency}; at list price ${atList?.toFixed(4)} USD`);
}
main();
