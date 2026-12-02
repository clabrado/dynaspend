// Cost center and Product breakdowns: one row per value, with share, daily trend, entities and capability mix.
// Built from a Ledger of ONE cost field (cost center OR product; the two are never aggregated together). The "other"
// dimension of a row (products of a cost center, cost centers of a product) is read from the hosts the row holds.
import { isUnallocatedKey, type AllocSource, type HostCost, type Ledger, type LedgerRow } from "./allocation";

export type GroupKind = "costcenter" | "product";

export interface GroupEntity {
  id: string;
  name: string;
  cost: number;
  /** The other dimension on this host: product for a cost center, cost center for a product. */
  other: string;
  cluster: string;
  topCapability: string;
}

export interface GroupRow {
  key: string;
  label: string;
  source: AllocSource;
  /** Plain label for the allocation source. */
  sourceLabel: string;
  /** True when the value comes from the host because the bill says "not-allowlisted". */
  pending: boolean;
  rule?: string;
  cost: number;
  share: number;
  /** Daily cost aligned to Breakdown.days. All zero when the daily query was not available. */
  daily: number[];
  entities: GroupEntity[];
  /** Products of a cost center (or cost centers of a product), by cost, with their spend inside this row. */
  others: { name: string; cost: number }[];
  byCapability: Record<string, number>;
  topCapability: string;
}

export interface Breakdown {
  kind: GroupKind;
  rows: GroupRow[];
  /** Day buckets of the series, ascending. */
  days: string[];
  hasDaily: boolean;
  allocated: number;
  /** Spend the bill carries by name, plus spend named from the host while the allow list is pending. */
  billedSpend: number;
  pendingSpend: number;
  notAllowlisted: number;
  unassigned: number;
  shared: number;
  sharedByCapability: Record<string, number>;
  sharedDaily: number[];
  total: number;
  /** Unallocated share of the total, 0..1: not allow-listed, unassigned and shared. */
  unallocatedShare: number;
  top: GroupRow | null;
}

export const SOURCE_LABEL: Record<AllocSource, string> = {
  Billed: "Billed", "Entity (pending allow list)": "From host, pending allow list", Smartscape: "Smartscape", "Host tag": "Host tag",
  "Not allow-listed": "Not allow-listed", Unassigned: "Unassigned",
};

const topOf = (m: Record<string, number>): string => Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

export function buildBreakdown(kind: GroupKind, ledger: Ledger, hostCosts: readonly HostCost[]): Breakdown {
  const hostById = new Map(hostCosts.map((h) => [h.host.id, h]));
  const otherOf = (h: HostCost | undefined): string => (h ? ((kind === "costcenter" ? h.product.value : h.costcenter.value) ?? "Unassigned") : "Unassigned");
  const daySet = new Set<string>();
  for (const r of ledger.rows) for (const d of Object.keys(r.daily)) daySet.add(d);
  for (const d of Object.keys(ledger.sharedDaily)) daySet.add(d);
  const days = [...daySet].sort();
  const series = (m: Record<string, number>): number[] => days.map((d) => m[d] ?? 0);
  const keyed = ledger.rows.filter((r) => !isUnallocatedKey(r.key));
  const total = ledger.total;
  const mk = (r: LedgerRow): GroupRow => {
    const others = new Map<string, number>();
    const entities: GroupEntity[] = r.hostIds.map((id) => {
      const h = hostById.get(id);
      const cost = r.hostCost[id] ?? 0;
      const other = otherOf(h);
      others.set(other, (others.get(other) ?? 0) + cost);
      return { id, name: h?.host.name ?? id, cost, other, cluster: h?.host.cluster ?? "", topCapability: topOf(h?.byCapability ?? {}) };
    }).sort((a, b) => b.cost - a.cost);
    return {
      key: r.key, label: r.label, source: r.source, sourceLabel: SOURCE_LABEL[r.source], pending: r.source === "Entity (pending allow list)", rule: r.rule,
      cost: r.total, share: total > 0 ? r.total / total : 0, daily: series(r.daily), entities,
      others: [...others.entries()].map(([name, cost]) => ({ name, cost })).sort((a, b) => b.cost - a.cost),
      byCapability: r.byCapability, topCapability: topOf(r.byCapability),
    };
  };
  const rows = keyed.map(mk).sort((a, b) => b.cost - a.cost);
  const pendingSpend = rows.filter((r) => r.pending).reduce((s, r) => s + r.cost, 0);
  return {
    kind, rows, days, hasDaily: days.length > 1, allocated: ledger.allocated, billedSpend: ledger.allocated - pendingSpend, pendingSpend,
    notAllowlisted: ledger.notAllowlisted, unassigned: ledger.unassigned, shared: ledger.shared, sharedByCapability: ledger.sharedByCapability, sharedDaily: series(ledger.sharedDaily),
    total, unallocatedShare: total > 0 ? (ledger.notAllowlisted + ledger.unassigned + ledger.shared) / total : 0, top: rows[0] ?? null,
  };
}
