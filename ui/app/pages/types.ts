import type { HostInfo } from "../data/allocation";
import type { PeriodRaw } from "../data/load";
import type { PeriodWindow } from "../data/period";
import type { EffectiveSettings } from "../data/rateApply";
import type { EnrichmentRule } from "../data/rules";
import type { View } from "../data/view";
import type { SpendFilter } from "../data/filter";
import type { ChangeSet } from "../data/delta";

export type Target = { kind: "host" | "app"; id: string };
/** The cost center or product whose drill page is open. */
export type GroupSel = { kind: "costcenter" | "product"; key: string };

export interface Ctx {
  view: View;
  win: PeriodWindow;
  settings: EffectiveSettings;
  hosts: ReadonlyMap<string, HostInfo>;
  clusterIds: ReadonlyMap<string, string>;
  rules: readonly EnrichmentRule[];
  period: PeriodRaw;
  dimensionId: string;
  setDimensionId: (id: string) => void;
  split: boolean;
  setSplit: (v: boolean) => void;
  target: Target | null;
  select: (t: Target | null) => void;
  group: GroupSel | null;
  setGroup: (g: GroupSel | null) => void;
  filter: SpendFilter;
  setFilter: (f: SpendFilter) => void;
  changes: ChangeSet;
  periodLabel: string;
}
