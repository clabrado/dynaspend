// Overview: KPI strip, commit meter, where the money goes (capability donut) and when (daily bars), then the chargeback
// ledger beside the capability table and recommendations. A host picked in the ledger opens its drill-in in the right column.
import React, { useMemo } from "react";
import { fmtMoney, fmtPct } from "../data/format";
import { Donut, TrendBars, seriesColor, type Slice } from "../ui/charts";
import { Kpi, KpiStrip } from "../ui/Kpi";
import { CapabilityPanel, QueryAppPanel } from "./CapabilityPanel";
import { DrillIn } from "./DrillIn";
import { Ledger } from "./Ledger";
import { Recommendations } from "./Recommendations";
import { AdminInsights } from "./AdminInsights";
import { NotebookAction } from "../ui/TableTools";
import { baseDailyDql, baseTotalsDql } from "../data/dql";
import { notebookLink } from "../data/deepLinks";
import type { Ctx } from "./types";
import { priceBasis } from "../data/rateApply";
import { RateTag } from "../ui/RateTag";

const STATUS_ACCENT = { Under: "blue", At: "green", Over: "coral" } as const;

export function Overview({ ctx, periodLabel, meter, allow, onOpenGroup }: { ctx: Ctx; periodLabel: string; meter: React.ReactNode; allow: React.ReactNode; onOpenGroup: (kind: "costcenter" | "product") => void }) {
  const { view, settings, win } = ctx;
  const cur = settings.currency;
  const f = view.forecast;
  const perDay = win.days > 0 ? view.total / win.days : 0;
  const cc = view.costCenters, pr = view.products;
  const need = view.allowlist;

  const slices = useMemo<Slice[]>(() => {
    const priced = view.capabilities.filter((c) => (c.cost ?? 0) > 0);
    const out: Slice[] = priced.slice(0, 6).map((c, i) => ({ key: c.capability, label: c.capability, value: c.cost ?? 0, color: seriesColor(i) }));
    const rest = priced.slice(6).reduce((s, c) => s + (c.cost ?? 0), 0);
    if (rest > 0) out.push({ key: "rest", label: `${priced.length - 6} more`, value: rest, color: "#5E7399" });
    return out;
  }, [view.capabilities]);

  return (
    <div className="cb-stack" data-testid="overview">
      {allow}
      <KpiStrip label="Spend summary">
        <Kpi label={`Spend, ${periodLabel.toLowerCase()}`} accent="green" kind="money" value={fmtMoney(view.total, cur)} note={`${fmtMoney(perDay, cur)} a day on average · ${priceBasis(settings)}`} testId="kpi-spend" />
        <Kpi label="Run rate, last 7 days" accent="blue" value={f?.runRate7 != null ? `${fmtMoney(f.runRate7, cur)}` : "n/a"} note={f?.runRate7 != null ? "per day" : "not measured"} testId="kpi-rate" />
        <Kpi label="Commit" accent={f?.status ? STATUS_ACCENT[f.status] : "violet"} kind="text" value={f?.status ? `${f.status} commit` : "No forecast"}
          note={f && f.projected !== null && f.ratio !== null ? `projected ${fmtPct(f.ratio, 0)} at term end` : "set the term in Settings"} testId="kpi-commit" />
        <button type="button" className="cb-kpi-btn" onClick={() => onOpenGroup("costcenter")} data-testid="kpi-open-cc" aria-label="Open cost centers">
          <Kpi label="Top cost center" accent="gold" kind="text" value={cc.top ? cc.top.label : "none"} note={cc.top ? `${fmtMoney(cc.top.cost, cur)} · ${fmtPct(cc.top.share)}` : "no allocated spend"} testId="kpi-top-cc" />
        </button>
        <button type="button" className="cb-kpi-btn" onClick={() => onOpenGroup("product")} data-testid="kpi-open-pr" aria-label="Open products">
          <Kpi label="Top product" accent="violet" kind="text" value={pr.top ? pr.top.label : "none"} note={pr.top ? `${fmtMoney(pr.top.cost, cur)} · ${fmtPct(pr.top.share)}` : "no allocated spend"} testId="kpi-top-pr" />
        </button>
        <Kpi label="Unallocated" accent={need.anyNotAllowlisted ? "amber" : "coral"} value={fmtPct(cc.unallocatedShare)} note={need.anyNotAllowlisted ? `${fmtMoney(need.spend, cur)} awaits the allow list` : "shared, unassigned"} testId="kpi-unalloc" />
      </KpiStrip>
      {meter}
      <AdminInsights ctx={ctx} changes={ctx.changes} />
      <div className="cb-row2">
        <section className="cb-panel" aria-label="Where the money goes" data-testid="cap-donut">
          <div className="cb-panel-head"><h2>Where it goes</h2><RateTag settings={settings} capabilities={view.capabilities.filter((c) => (c.cost ?? 0) > 0).map((c) => c.capability)} /><NotebookAction href={notebookLink(baseTotalsDql(win), "Spend by capability")} /></div>
          <div className="cb-donutwrap">
            <Donut slices={slices} centre={fmtMoney(view.total, cur, { compact: true })} sub={periodLabel.toLowerCase()} caption={`Spend by capability, ${fmtMoney(view.total, cur)}`} size={190} />
            <ul className="cb-donutleg">
              {slices.map((s) => <li key={s.key}><i className="cb-dot" style={{ ["--dot" as string]: s.color }} /><span title={s.label}>{s.label}</span><b>{fmtMoney(s.value, cur)}</b><em>{fmtPct(view.total > 0 ? s.value / view.total : 0)}</em></li>)}
            </ul>
          </div>
        </section>
        <section className="cb-panel" aria-label="Daily spend" data-testid="daily-panel">
          <div className="cb-panel-head"><h2>Daily spend</h2><span className="cb-muted">UTC days, excludes Traces ingest</span><NotebookAction href={notebookLink(baseDailyDql(win), "Daily spend")} /></div>
          <TrendBars days={view.daily} currency={cur} height={170} caption={`Daily estimated spend, ${win.from.slice(0, 10)} to ${win.to.slice(0, 10)}.`} />
        </section>
      </div>
      <div className="cb-ov">
        <div className="cb-ov-l">
          <div className="cb-ov-ledger"><Ledger ctx={ctx} /></div>
          <div className="cb-ov-recs"><Recommendations items={view.recommendations} /></div>
        </div>
        <div className="cb-ov-r">
          <div className="cb-ov-caps">{ctx.target ? <DrillIn ctx={ctx} /> : <CapabilityPanel ctx={ctx} />}</div>
          <div className="cb-ov-apps"><QueryAppPanel ctx={ctx} /></div>
        </div>
      </div>
    </div>
  );
}
