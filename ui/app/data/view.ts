// Assembles the dashboard view from loaded raw data and settings. Pure: same inputs, same view.
import { buildBreakdown, type Breakdown } from "./breakdown";
import { allowlistNeed, billedKeys, appCosts, buildLedger, dimensionsFor, hostCosts, resolveDimension, type AllowlistNeed, type AppCost, type DimensionChoice, type FallbackResult, type HostCost, type HostInfo, type Ledger } from "./allocation";
import { computeForecast, type Forecast } from "./forecast";
import { capabilityRows, dailySeries, queryCostByApp, totalCost, type CapabilityRow, type DayPoint, type QueryAppRow, type RawTotals } from "./model";
import type { PeriodRaw, Totals } from "./load";
import { floorHour, isoZ, type PeriodWindow, type Win } from "./period";
import { recommend, type Recommendation } from "./recommendations";
import type { EnrichmentRule } from "./rules";
import type { Settings } from "./settings";
import { costOf, type RateTable } from "./rates";

export interface View {
  capabilities: CapabilityRow[];
  total: number;
  daily: DayPoint[];
  ledger: Ledger;
  costCenterLedger: Ledger;
  /** Cost center and product breakdowns (separate ledgers: the two fields are never combined). */
  costCenters: Breakdown;
  products: Breakdown;
  /** Dimensions this tenant can offer, discovered from the hosts. */
  dimensions: DimensionChoice[];
  /** The dimension actually shown, and why it differs from the requested one (no value found). */
  dimension: FallbackResult;
  allowlist: AllowlistNeed;
  hostCosts: HostCost[];
  appCosts: AppCost[];
  queryApps: QueryAppRow[];
  forecast: Forecast | null;
  recommendations: Recommendation[];
  warnings: string[];
  /** Capabilities that have no rate (native units only). */
  unpriced: string[];
}

/** The window from the term start (or the first billing event, if later) to now. Null before the term starts. */
export function termWindow(termStartIso: string, now: Date, earliest: Date | null): Win | null {
  let from = new Date(`${termStartIso}T00:00:00Z`);
  if (earliest && earliest.getTime() > from.getTime()) from = floorHour(earliest);
  const to = floorHour(now);
  return to.getTime() > from.getTime() ? { from: isoZ(from), to: isoZ(to) } : null;
}

/** Raw billed totals of the types that carry no host, which always sit in the shared pool. */
export function nonHostTotals(raw: RawTotals, entityRows: PeriodRaw["entityRows"]): Map<string, number> {
  const out = new Map<string, number>();
  const fromEntities = new Map<string, number>();
  for (const r of entityRows) fromEntities.set(r.type, (fromEntities.get(r.type) ?? 0) + r.usage);
  for (const [t, v] of raw) if (!fromEntities.has(t)) out.set(t, v);
  return out;
}

export interface ViewInput {
  win: PeriodWindow;
  period: PeriodRaw;
  hosts: ReadonlyMap<string, HostInfo>;
  k8sClusters: number;
  rules: readonly EnrichmentRule[];
  settings: Settings;
  dimensionId: string;
  proportionalShared: boolean;
  week: Totals | null;
  weekDays: number;
  term: Totals | null;
  dataStart: string | null;
  now: Date;
}

export function buildView(i: ViewInput): View {
  const rates: RateTable = i.settings.rates;
  const capabilities = capabilityRows(i.period.raw, rates);
  const total = totalCost(capabilities);
  const daily = dailySeries(i.period.baseDaily, i.period.metricsDaily, rates, i.win.from, i.win.to);
  const extra = nonHostTotals(i.period.raw, i.period.entityRows);
  const listed = billedKeys(i.period.entityCostCenter, i.period.entityProduct);
  const common = { entityRows: i.period.entityRows, extraShared: extra, hosts: i.hosts, rules: i.rules, rates, proportionalShared: false, listed };
  const dimensions = dimensionsFor(i.hosts.values());
  // Cost center and product each read their own query (billed value of that field only); every other dimension reads the base rows.
  const rowsFor = (kind: string) => (kind === "costcenter" ? i.period.entityCostCenter : kind === "product" ? i.period.entityProduct : i.period.entityRows);
  const dimension = resolveDimension(i.dimensionId, dimensions, (c) => !buildLedger({ ...common, entityRows: rowsFor(c.dim.kind), dimension: c.dim }).empty);
  const ledger = buildLedger({ ...common, entityRows: rowsFor(dimension.used.dim.kind), proportionalShared: i.proportionalShared, dimension: dimension.used.dim });
  const costCenterLedger = buildLedger({ ...common, entityRows: i.period.entityCostCenter, dayRows: i.period.dayCostCenter, dimension: { kind: "costcenter" } });
  const productLedger = buildLedger({ ...common, entityRows: i.period.entityProduct, dayRows: i.period.dayProduct, dimension: { kind: "product" } });
  const allowlist = allowlistNeed(i.period.entityCostCenter, i.period.entityProduct, i.hosts, rates);

  const hostCostList = hostCosts(i.period.entityRows, i.hosts, i.rules, rates, { cc: i.period.entityCostCenter, product: i.period.entityProduct });
  const typesByHost = new Map<string, Set<string>>();
  for (const r of i.period.entityRows) if (r.host) (typesByHost.get(r.host) ?? typesByHost.set(r.host, new Set()).get(r.host)!).add(r.type);

  const rawCost = (t: Totals): number => [...t.raw].reduce((s, [type, v]) => s + (costOf(rates, type, v) ?? 0), 0);
  const runRate7 = i.week && i.weekDays > 0 ? rawCost(i.week) / i.weekDays : null;
  const runRatePeriod = i.win.days > 0 ? total / i.win.days : null;
  const measured = i.term ? rawCost(i.term) : null;
  const forecast = computeForecast({ settings: i.settings, now: i.now, measuredSpend: measured ?? (termWindow(i.settings.termStart, i.now, i.dataStart ? new Date(i.dataStart) : null) ? null : 0), runRate7, runRatePeriod, dataStart: i.dataStart });

  const hostList = [...i.hosts.values()];
  const recommendations = recommend({
    win: i.win, status: forecast?.status ?? null, capabilities, ledger, costCenterLedger, hosts: hostList, typesByHost, k8sClusters: i.k8sClusters,
    currency: i.settings.currency, allowlist, total,
  });
  const warnings = [...i.period.warnings, ...(i.week?.warnings ?? []), ...(i.term?.warnings ?? [])];
  return {
    capabilities, total, daily, ledger, costCenterLedger, costCenters: buildBreakdown("costcenter", costCenterLedger, hostCostList), products: buildBreakdown("product", productLedger, hostCostList), dimensions, dimension, allowlist,
    hostCosts: hostCostList, appCosts: appCosts(i.period.entityRows, rates),
    queryApps: queryCostByApp(i.period.entityRows, rates), forecast, recommendations,
    warnings: [...new Set(warnings)], unpriced: capabilities.filter((c) => c.cost === null).map((c) => c.capability),
  };
}
