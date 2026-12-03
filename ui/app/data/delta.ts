// Period-over-period movers, appearances/disappearances, and hosts that still lack a cost center.
import type { HostCost, HostInfo } from "./allocation";
import type { Breakdown } from "./breakdown";

export interface Mover {
  key: string;
  label: string;
  kind: "costcenter" | "product" | "host";
  current: number;
  previous: number;
  delta: number;
}

export interface ChangeSet {
  movers: Mover[];
  appeared: Mover[];
  disappeared: Mover[];
  untagged: HostInfo[];
}

const topN = (xs: Mover[], n: number): Mover[] => [...xs].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, n);

function groupMovers(kind: Mover["kind"], current: { key: string; label: string; cost: number }[], previous: { key: string; label: string; cost: number }[]): { movers: Mover[]; appeared: Mover[]; disappeared: Mover[] } {
  const prev = new Map(previous.map((r) => [r.key, r]));
  const seen = new Set<string>();
  const movers: Mover[] = [];
  const appeared: Mover[] = [];
  for (const r of current) {
    seen.add(r.key);
    const p = prev.get(r.key);
    const previousCost = p?.cost ?? 0;
    const row: Mover = { key: r.key, label: r.label, kind, current: r.cost, previous: previousCost, delta: r.cost - previousCost };
    if (!p) appeared.push(row);
    else if (row.delta !== 0) movers.push(row);
  }
  const disappeared: Mover[] = previous.filter((r) => !seen.has(r.key)).map((r) => ({ key: r.key, label: r.label, kind, current: 0, previous: r.cost, delta: -r.cost }));
  return { movers, appeared, disappeared };
}

export function spendDelta(
  currentCc: Breakdown,
  previousCc: Breakdown | null,
  currentHosts: readonly HostCost[],
  previousHosts: readonly HostCost[] | null,
  allHosts: Iterable<HostInfo>,
): ChangeSet {
  const untagged = [...allHosts].filter((h) => !h.costcenter && !h.tags["dt.cost.costcenter"]).sort((a, b) => a.name.localeCompare(b.name));
  if (!previousCc) return { movers: [], appeared: [], disappeared: [], untagged };
  const cc = groupMovers("costcenter", currentCc.rows.map((r) => ({ key: r.key, label: r.label, cost: r.cost })), previousCc.rows.map((r) => ({ key: r.key, label: r.label, cost: r.cost })));
  const hosts = groupMovers(
    "host",
    currentHosts.map((h) => ({ key: h.host.id, label: h.host.name, cost: h.cost })),
    (previousHosts ?? []).map((h) => ({ key: h.host.id, label: h.host.name, cost: h.cost })),
  );
  return {
    movers: topN([...cc.movers, ...hosts.movers], 8),
    appeared: [...cc.appeared, ...hosts.appeared].slice(0, 8),
    disappeared: [...cc.disappeared, ...hosts.disappeared].slice(0, 8),
    untagged,
  };
}
