// Rule-based recommendations. Each card carries the data that fired it and the DQL behind that data.
// Absence of billing events means "not consumed in this window", never "not entitled": the wording says so.
import { baseTotalsDql, entityDql } from "./dql";
import type { Win } from "./period";
import type { CommitStatus } from "./forecast";
import type { CapabilityRow } from "./model";
import { type AllowlistNeed, type HostInfo, type Ledger } from "./allocation";
import { fmtMoney, fmtPct } from "./format";

export type Tone = "headroom" | "steady" | "overrun" | "hygiene";

export interface Recommendation {
  id: string;
  tone: Tone;
  title: string;
  /** The measured facts that fired the rule. */
  trigger: string;
  action: string;
  dql: string | null;
  dqlTitle: string;
}

/** Capabilities worth raising when a customer is under commit and has not consumed them in the window. */
export const ADOPTION: readonly { types: string[]; label: string; idea: string }[] = [
  { types: ["Runtime Application Protection"], label: "Runtime Application Protection (AppSec)", idea: "Consider Runtime Application Protection (AppSec) for attack detection and blocking on Full-Stack hosts." },
  { types: ["Browser Monitor or Clickpath", "HTTP Monitor", "Third-Party Synthetic API Ingestion"], label: "Synthetic monitoring", idea: "No synthetic monitors consumed. Availability checks from outside would cover the apps that RUM already sees." },
  { types: ["Automation Workflow"], label: "Automation Workflow", idea: "No workflow runs consumed. Workflows can turn problems and cost alerts into tickets or notifications." },
  { types: ["Kubernetes Platform Monitoring"], label: "Kubernetes Platform Monitoring", idea: "Kubernetes clusters are present but no Kubernetes Platform Monitoring is consumed. Pod-level health would be visible." },
  { types: ["Security Posture Management"], label: "Security Posture Management", idea: "No Security Posture Management consumed. Posture checks would cover cluster configuration." },
];

export interface RecInput {
  win: Win;
  status: CommitStatus | null;
  capabilities: readonly CapabilityRow[];
  ledger: Ledger;
  /** Same ledger split by cost center, for the hygiene cards. */
  costCenterLedger: Ledger;
  hosts: readonly HostInfo[];
  /** Event types seen in the window per host (host id to set of types). */
  typesByHost: ReadonlyMap<string, ReadonlySet<string>>;
  k8sClusters: number;
  currency: string;
  /** Names the billing events carried as not-allowlisted, as the entities carry them. */
  allowlist: AllowlistNeed;
  total: number;
}

const has = (caps: readonly CapabilityRow[], types: readonly string[]) => caps.some((c) => types.includes(c.capability) && c.native > 0);

export function recommend(i: RecInput): Recommendation[] {
  const out: Recommendation[] = [];
  const capDql = baseTotalsDql(i.win);
  const entDql = entityDql(i.win);

  if (i.status === "Under") {
    for (const a of ADOPTION) {
      if (has(i.capabilities, a.types)) continue;
      if (a.types[0] === "Kubernetes Platform Monitoring" && i.k8sClusters === 0) continue;
      out.push({
        id: `adopt:${a.types[0]}`, tone: "headroom", title: `Headroom: ${a.label}`,
        trigger: `Under commit. No ${a.types.join(" / ")} billing events in this window. Absent from the billing events means not consumed, not that it is missing from your contract.`,
        action: a.idea, dql: capDql, dqlTitle: "Billing usage by capability",
      });
    }
  }

  // Full-Stack hosts that have no Runtime Vulnerability Analytics events.
  const noRva: HostInfo[] = [];
  for (const h of i.hosts) {
    const t = i.typesByHost.get(h.id);
    if (t?.has("Full-Stack Monitoring") && !t.has("Runtime Vulnerability Analytics")) noRva.push(h);
  }
  if (noRva.length > 0 && i.status !== "Over") {
    out.push({
      id: "rva-coverage", tone: "headroom", title: `Enable Runtime Vulnerability Analytics on ${noRva.length} host${noRva.length === 1 ? "" : "s"}`,
      trigger: `${noRva.map((h) => h.name).slice(0, 5).join(", ")}${noRva.length > 5 ? ` and ${noRva.length - 5} more` : ""} have Full-Stack Monitoring billing events and no Runtime Vulnerability Analytics events in this window.`,
      action: "Turn on vulnerability analytics for those hosts to see vulnerable libraries, at the Runtime Vulnerability Analytics rate.", dql: entDql, dqlTitle: "Billing usage by host and capability",
    });
  }

  if (i.status === "Over") {
    const top = i.capabilities.filter((c) => c.cost !== null).slice(0, 3);
    if (top.length) {
      out.push({
        id: "over-drivers", tone: "overrun", title: "Over commit: the top cost drivers",
        trigger: top.map((c) => `${c.capability} ${fmtMoney(c.cost ?? 0, i.currency)} (${fmtPct(c.share ?? 0)})`).join("; "),
        action: "Start with the first line: that capability moves the forecast most. Check the entities behind it in the ledger.", dql: capDql, dqlTitle: "Billing usage by capability",
      });
    }
    const logs = i.capabilities.filter((c) => c.capability.startsWith("Log Management") && c.cost !== null);
    const logShare = logs.reduce((s, c) => s + (c.share ?? 0), 0);
    if (logShare >= 0.1) out.push({ id: "over-logs", tone: "overrun", title: "Review log retention and ingest", trigger: `Log Management is ${fmtPct(logShare)} of estimated spend.`, action: "Shorten retention on noisy buckets, drop debug logs at ingest, or route low-value logs to a cheaper bucket.", dql: capDql, dqlTitle: "Billing usage by capability" });
    const rum = i.capabilities.find((c) => c.capability === "Real User Monitoring");
    if (rum?.share && rum.share >= 0.1) out.push({ id: "over-rum", tone: "overrun", title: "Review RUM session volume", trigger: `Real User Monitoring is ${fmtPct(rum.share)} of estimated spend.`, action: "Lower the sampling rate on high-traffic applications, or exclude bot and health-check traffic.", dql: entDql, dqlTitle: "Billing usage by application" });
    const met = i.capabilities.find((c) => c.capability === "Metrics - Ingest & Process");
    if (met?.share && met.share >= 0.1) out.push({ id: "over-metrics", tone: "overrun", title: "Review metric ingest", trigger: `Metrics ingest is ${fmtPct(met.share)} of estimated spend, after the included volume.`, action: "Find high-cardinality metrics and drop dimensions you do not chart.", dql: capDql, dqlTitle: "Billing usage by capability" });
  }

  if (i.status === "At") {
    out.push({ id: "steady", tone: "steady", title: "On track: hold steady", trigger: "The forecast is inside the commit band.", action: "No change needed. Keep watching the daily trend for a step up before the term ends.", dql: capDql, dqlTitle: "Billing usage by capability" });
  }

  // Cost allocation hygiene.
  const al = i.allowlist;
  const missing = [...(al.costcenters ?? []), ...(al.products ?? [])];
  const already = [...(al.listedCostcenters ?? []), ...(al.listedProducts ?? [])];
  if (missing.length > 0) {
    const names = missing.map((n) => `"${n}"`).join(", ");
    out.push({
      id: "allowlist", tone: "hygiene", title: "Add cost centers and products to the allow lists",
      trigger: `${fmtMoney(al.spend, i.currency)} of spend is billed as "not-allowlisted". These names have not yet appeared as billed keys: ${names}.`,
      action: `In Account Management > Subscription > Cost management > Cost allocation, add ${names}. Already-written billing events are not retagged, and Account Management cost reports do not recompute that history. New usage is billed under a name only after it is on the list.`,
      dql: entDql, dqlTitle: "Billing usage by cost center",
    });
  } else if (al.anyNotAllowlisted) {
    const names = already.map((n) => `"${n}"`).join(", ");
    out.push({
      id: "allowlist-historical", tone: "hygiene", title: "Some spend was recorded before the allow lists were filled",
      trigger: `${fmtMoney(al.spend, i.currency)} of this window is billed as "not-allowlisted". ${names ? `The names ${names} now appear as billed keys on later events.` : "No entity carries a value that could name it."}`,
      action: "Already-written billing events are not retagged, and Account Management cost reports do not recompute that history. New usage is billed under those names. No allow-list change is needed.",
      dql: entDql, dqlTitle: "Billing usage by cost center",
    });
  }
  const unShare = i.total > 0 ? (i.costCenterLedger.unallocated) / i.total : 0;
  if (unShare >= 0.05) {
    out.push({ id: "unassigned", tone: "hygiene", title: `${fmtPct(unShare)} of spend has no cost center`, trigger: `${fmtMoney(i.costCenterLedger.unallocated, i.currency)} of ${fmtMoney(i.total, i.currency)} has no billed value and no value on the entity.`, action: "Set dt.cost.costcenter on those hosts (host property, ingest enrichment or OpenPipeline), then add the name to the allow list.", dql: entDql, dqlTitle: "Billing usage by cost center" });
  }
  const noCc = i.hosts.filter((h) => !h.tags["dt.cost.costcenter"] && !h.costcenter);
  if (noCc.length > 0) {
    out.push({ id: "hosts-no-cc", tone: "hygiene", title: `${noCc.length} host${noCc.length === 1 ? " has" : "s have"} no cost center`, trigger: noCc.slice(0, 6).map((h) => h.name).join(", ") + (noCc.length > 6 ? ` and ${noCc.length - 6} more` : ""), action: "Tag these hosts or add an enrichment rule so their spend is charged back.", dql: `smartscapeNodes HOST\n| filter isNull(dt.cost.costcenter)\n| fields id, name, tags\n| limit 100`, dqlTitle: "Hosts without a cost center" });
  }
  return out;
}
