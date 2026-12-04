import React from "react";
import { fmtCompact, fmtMoney, fmtPct } from "../data/format";
import { SortableTable, type Column } from "../ui/SortableTable";
import { ShareBar } from "../ui/charts";
import type { CapabilityRow, QueryAppRow } from "../data/model";
import type { Ctx } from "./types";
import { NotebookAction, TableTools, type ExportCol } from "../ui/TableTools";
import { AppName } from "../ui/EntityName";
import { baseTotalsDql, entityDql } from "../data/dql";
import { notebookLink } from "../data/deepLinks";
import { costLabel, priceBasis, rateSourceOf, SOURCE_LABEL, type RateSource } from "../data/rateApply";

export function RateChip({ source }: { source: RateSource }) {
  return <span className={`cb-rate cb-rate-${source}`} title={SOURCE_LABEL[source]} data-testid={`rate-${source}`}>{source === "contract" ? "Contract" : source === "entitled-no-rate" ? "Entitled, no rate" : source === "list-fallback" ? "List price" : "List"}</span>;
}

export function CapabilityPanel({ ctx }: { ctx: Ctx }) {
  const { view, settings } = ctx;
  const cur = settings.currency;
  const basis = priceBasis(settings);
  const capExport: ExportCol<CapabilityRow>[] = [
    { key: "cap", label: "Capability", value: (r) => r.capability },
    { key: "usage", label: "Usage", value: (r) => r.native },
    { key: "unit", label: "Unit", value: (r) => r.unit },
    { key: "cost", label: basis === "contract rate" ? "Cost" : "Est. cost", value: (r) => r.cost },
    { key: "src", label: "Rate source", value: (r) => SOURCE_LABEL[rateSourceOf(settings, r.capability)] },
    { key: "share", label: "Share", value: (r) => r.share },
  ];
  const cols: Column<CapabilityRow>[] = [
    { key: "cap", label: "Capability", sort: (r) => r.capability, render: (r) => r.capability, width: "34%" },
    { key: "usage", label: "Usage", sort: (r) => r.native, align: "right", render: (r) => <>{fmtCompact(r.native)} <small className="cb-unit">{r.unit}</small></> },
    { key: "cost", label: basis === "contract rate" ? "Cost" : "Est. cost", sort: (r) => r.cost, align: "right", render: (r) => (r.cost === null ? <span className="cb-muted" title="No rate for this capability">no rate</span> : <strong>{fmtMoney(r.cost, cur)}</strong>) },
    ...(settings.rateInfo ? [{ key: "src", label: "Rate", sort: (r: CapabilityRow) => rateSourceOf(settings, r.capability), render: (r: CapabilityRow) => <RateChip source={rateSourceOf(settings, r.capability)} /> }] : []),
    { key: "share", label: "Share", sort: (r) => r.share, align: "right", render: (r) => (r.share === null ? "" : <span className="cb-sharecell"><ShareBar share={r.share} />{fmtPct(r.share)}</span>) },
  ];
  return (
    <section className="cb-caps" aria-label="Spend by capability" data-testid="caps">
      <div className="cb-ledger-head"><h2>Spend by capability</h2><NotebookAction href={notebookLink(baseTotalsDql(ctx.win), "Spend by capability")} /></div>
      <TableTools title="Spend by capability" periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
        columns={capExport} rows={view.capabilities} filename={`dynaspend-capabilities-${ctx.win.from.slice(0, 10)}.csv`} testId="cap-tools">
        {(visible) => <SortableTable caption="Spend by capability" rows={visible} columns={cols} rowKey={(r) => r.capability} initialSort={{ key: "cost", dir: "desc" }} testId="cap-table" emptyText="No billing usage in this window." />}
      </TableTools>
    </section>
  );
}

export function QueryAppPanel({ ctx }: { ctx: Ctx }) {
  const { view, settings } = ctx;
  const cur = settings.currency;
  const qExport: ExportCol<QueryAppRow>[] = [
    { key: "app", label: "Dynatrace app", value: (r) => r.app },
    { key: "cost", label: costLabel(settings), value: (r) => r.cost },
  ];
  const qcols: Column<QueryAppRow>[] = [
    { key: "app", label: "Dynatrace app", sort: (r) => r.app, render: (r) => <AppName id={r.app} /> },
    { key: "cap", label: "Query capabilities", sort: (r) => Object.keys(r.byCapability).length, render: (r) => Object.keys(r.byCapability).map((c) => c.replace(" - Query", "")).join(", ") || "native units only" },
    { key: "cost", label: costLabel(settings), sort: (r) => r.cost, align: "right", render: (r) => fmtMoney(r.cost, cur) },
  ];
  return (
    <section className="cb-caps" aria-label="Spend by Dynatrace app" data-testid="queryapps">
      <div className="cb-ledger-head"><h2>Spend by Dynatrace app (query cost)</h2><NotebookAction href={notebookLink(entityDql(ctx.win), "Query cost by Dynatrace app")} /></div>
      <TableTools title="Query cost by Dynatrace app" periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
        columns={qExport} rows={view.queryApps} filename={`dynaspend-query-apps-${ctx.win.from.slice(0, 10)}.csv`} testId="queryapp-tools">
        {(visible) => <SortableTable caption="Query cost by Dynatrace app" rows={visible} columns={qcols} rowKey={(r) => r.app} initialSort={{ key: "cost", dir: "desc" }} testId="queryapp-table" emptyText="No query usage in this window." max={8} />}
      </TableTools>
    </section>
  );
}
