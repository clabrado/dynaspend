import React from "react";
import { fmtCompact, fmtMoney, fmtPct } from "../data/format";
import { SortableTable, type Column } from "../ui/SortableTable";
import { ShareBar } from "../ui/charts";
import type { CapabilityRow, QueryAppRow } from "../data/model";
import type { Ctx } from "./types";

export function CapabilityPanel({ ctx }: { ctx: Ctx }) {
  const { view, settings } = ctx;
  const cur = settings.currency;
  const cols: Column<CapabilityRow>[] = [
    { key: "cap", label: "Capability", sort: (r) => r.capability, render: (r) => r.capability, width: "40%" },
    { key: "usage", label: "Usage", sort: (r) => r.native, align: "right", render: (r) => <>{fmtCompact(r.native)} <small className="cb-unit">{r.unit}</small></> },
    { key: "cost", label: "Est. cost", sort: (r) => r.cost, align: "right", render: (r) => (r.cost === null ? <span className="cb-muted" title="No rate for this capability">no rate</span> : <strong>{fmtMoney(r.cost, cur)}</strong>) },
    { key: "share", label: "Share", sort: (r) => r.share, align: "right", render: (r) => (r.share === null ? "" : <span className="cb-sharecell"><ShareBar share={r.share} />{fmtPct(r.share)}</span>) },
  ];
  return (
    <section className="cb-caps" aria-label="Spend by capability" data-testid="caps">
      <h2>Spend by capability</h2>
      <SortableTable caption="Spend by capability" rows={view.capabilities} columns={cols} rowKey={(r) => r.capability} initialSort={{ key: "cost", dir: "desc" }} testId="cap-table" emptyText="No billing usage in this window." />
    </section>
  );
}

export function QueryAppPanel({ ctx }: { ctx: Ctx }) {
  const { view, settings } = ctx;
  const cur = settings.currency;
  const qcols: Column<QueryAppRow>[] = [
    { key: "app", label: "Dynatrace app", sort: (r) => r.app, render: (r) => r.app },
    { key: "cap", label: "Query capabilities", sort: (r) => Object.keys(r.byCapability).length, render: (r) => Object.keys(r.byCapability).map((c) => c.replace(" - Query", "")).join(", ") || "native units only" },
    { key: "cost", label: "Est. cost", sort: (r) => r.cost, align: "right", render: (r) => fmtMoney(r.cost, cur) },
  ];
  return (
    <section className="cb-caps" aria-label="Spend by Dynatrace app" data-testid="queryapps">
      <h2>Spend by Dynatrace app (query cost)</h2>
      <SortableTable caption="Query cost by Dynatrace app" rows={view.queryApps} columns={qcols} rowKey={(r) => r.app} initialSort={{ key: "cost", dir: "desc" }} testId="queryapp-table" emptyText="No query usage in this window." max={8} />
    </section>
  );
}
