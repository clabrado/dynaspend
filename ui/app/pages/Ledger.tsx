// The chargeback ledger: an internal invoice. One row per cost center / product / cluster / host / tag value, with the
// allocation source of each row, plus the shared platform pool and the unallocated line.
import React, { useMemo } from "react";
import type { LedgerRow } from "../data/allocation";
import { isUnallocatedKey } from "../data/allocation";
import { fmtMoney, fmtPct } from "../data/format";
import { Segmented, Switch } from "../ui/Toggle";
import { SortableTable, type Column } from "../ui/SortableTable";
import { ShareBar } from "../ui/charts";
import type { Ctx } from "./types";
import { SOURCE_LABEL } from "../data/breakdown";
import { entityDql } from "../data/dql";
import { notebookLink } from "../data/deepLinks";
import { rateSourceOf, tagLabel, type EffectiveSettings } from "../data/rateApply";
import { EntityName, ClusterName } from "../ui/EntityName";
import { NotebookAction, TableTools, type ExportCol } from "../ui/TableTools";

type Line = LedgerRow & { pool?: boolean };

/** Capabilities in a row that are NOT priced from the card (list-price fallback or entitled without a rate), with their cost. */
export function fallbackIn(settings: EffectiveSettings, byCapability: Record<string, number>): string[] {
  return Object.entries(byCapability).filter(([c, v]) => v > 0 && rateSourceOf(settings, c) !== "contract").map(([c]) => c);
}

export function Ledger({ ctx }: { ctx: Ctx }) {
  const { view, settings, dimensionId } = ctx;
  const cur = settings.currency;
  const dims = view.dimensions;
  const kindOf = (id: string) => (id.startsWith("tag:") ? "tag" : id);
  const kindChoices = dims.filter((d, i) => !d.id.startsWith("tag:") || dims.findIndex((x) => x.id.startsWith("tag:")) === i)
    .map((d) => (d.id.startsWith("tag:") ? { id: "tag", label: "Tag" } : { id: d.id, label: d.label }));
  const tagChoices = dims.filter((d) => d.id.startsWith("tag:")).map((d) => ({ id: d.id, label: d.label.replace("Tag: ", "") }));
  const kind = kindOf(dimensionId);
  const ledger = view.ledger;
  const lines = useMemo<Line[]>(() => {
    const pool: Line[] = !ctx.split && ledger.shared > 0
      ? [{ key: "\u0000pool", label: "Shared platform", source: "Unassigned", cost: ledger.shared, sharedShare: 0, total: ledger.shared, byCapability: ledger.sharedByCapability, hostIds: [], hostCost: {}, daily: {}, hints: [], pool: true }] : [];
    return [...ledger.rows, ...pool];
  }, [ledger, ctx.split]);
  const total = ledger.total;

  const cols: Column<Line>[] = [
    { key: "name", label: "Charge to", sort: (r) => r.label, render: (r) => {
      const cls = r.pool ? "cb-pool" : isUnallocatedKey(r.key) ? "cb-unalloc" : undefined;
      const dim = view.dimension.used.dim.kind;
      if (r.pool || isUnallocatedKey(r.key)) return <span className={cls}>{r.label}</span>;
      if (dim === "host") return <span className={cls}><EntityName type="HOST" id={r.key} name={r.label} /></span>;
      if (dim === "cluster") return <span className={cls}><ClusterName name={r.label} id={ctx.clusterIds.get(r.label) ?? ctx.clusterIds.get(r.key)} /></span>;
      return <span className={cls}>{r.label}</span>;
    }, width: "26%" },
    { key: "source", label: "Allocation source", sort: (r) => (r.pool ? "Shared" : r.source), render: (r) => (
      <span className="cb-src" data-src={r.pool ? "Shared" : r.source}>{r.pool ? "Shared pool" : (SOURCE_LABEL[r.source] ?? r.source)}{r.rule ? <small title={r.rule}>{r.rule}</small> : null}</span>), width: "22%" },
    { key: "direct", label: "Direct", sort: (r) => r.cost, align: "right", render: (r) => fmtMoney(r.cost, cur) },
    ...(ctx.split ? [{ key: "shared", label: "+ Shared", sort: (r: Line) => r.sharedShare, align: "right" as const, render: (r: Line) => fmtMoney(r.sharedShare, cur) }] : []),
    { key: "total", label: "Total", sort: (r) => r.total, align: "right", render: (r) => {
      const fb = settings.rateInfo ? fallbackIn(settings, r.byCapability) : [];
      return <><strong>{fmtMoney(r.total, cur)}</strong>{fb.length > 0 && <span className="cb-rate cb-rate-list-fallback cb-rate-inline" title={`List price, not on rate card: ${fb.join(", ")}`} data-testid="rate-list-fallback">List price on {fb.length}</span>}</>;
    } },
    { key: "share", label: "Share", sort: (r) => (total > 0 ? r.total / total : 0), align: "right", render: (r) => <span className="cb-sharecell"><ShareBar share={total > 0 ? r.total / total : 0} />{fmtPct(total > 0 ? r.total / total : 0)}</span> },
    { key: "hosts", label: "Hosts", sort: (r) => r.hostIds.length, align: "right", render: (r) => (r.hostIds.length ? r.hostIds.length : "") },
  ];
  const exportCols: ExportCol<Line>[] = [
    { key: "name", label: "Charge to", value: (r) => r.label },
    { key: "source", label: "Allocation source", value: (r) => (r.pool ? "Shared pool" : (SOURCE_LABEL[r.source] ?? r.source)) },
    { key: "direct", label: "Direct", value: (r) => r.cost },
    ...(ctx.split ? [{ key: "shared", label: "+ Shared", value: (r: Line) => r.sharedShare }] : []),
    { key: "total", label: "Total", value: (r) => r.total },
    { key: "share", label: "Share", value: (r) => (total > 0 ? r.total / total : 0) },
    { key: "hosts", label: "Hosts", value: (r) => r.hostIds.length },
    { key: "rate", label: "Rate source", value: (r) => {
      if (!settings.rateInfo) return "List price estimate";
      const fb = fallbackIn(settings, r.byCapability);
      return fb.length === 0 ? "Contract rate" : `Contract rate; list price, not on rate card: ${fb.join("; ")}`;
    } },
  ];
  const dimKind = view.dimension.used.dim.kind;
  const ledgerDql = dimKind === "costcenter" || dimKind === "product" ? entityDql(ctx.win, dimKind) : entityDql(ctx.win);
  const hints = [...new Set(lines.flatMap((l) => l.hints))];
  const open = view.dimension.used.dim.kind === "host" ? (r: Line) => { if (!r.pool && !isUnallocatedKey(r.key)) ctx.select({ kind: "host", id: r.key }); } : undefined;

  return (
    <section className="cb-ledger" aria-label="Chargeback ledger" data-testid="ledger">
      <div className="cb-ledger-head">
        <h2>Chargeback ledger</h2>
        <span className="cb-tag" title={settings.rateInfo ? `Contract rates from ${settings.rateInfo.customer}, ${settings.rateInfo.source}. Usage with no rate on the card is at list price and flagged.` : "Rates are the public Dynatrace list price, not a contract. Edit them in Settings."}>{tagLabel(settings)}</span>
        <NotebookAction href={notebookLink(ledgerDql, "Chargeback ledger")} />
      </div>
      <div className="cb-ledger-controls">
        <Segmented label="Charge back by" choices={kindChoices} value={kind} onChange={(k) => ctx.setDimensionId(k === "tag" ? tagChoices[0].id : k)} testId="dim" />
        {kind === "tag" && <Segmented label="Tag" choices={tagChoices} value={dimensionId} onChange={ctx.setDimensionId} testId="tag" />}
        <Switch label="Split the shared pool in proportion to direct spend" checked={ctx.split} onChange={ctx.setSplit} testId="split" />
      </div>
      {view.dimension.fellBack && <p className="cb-fallback" data-testid="ledger-fallback">{view.dimension.reason}</p>}
      {ledger.empty && !view.dimension.fellBack && (
        <p className="cb-empty" data-testid="ledger-empty">
          {view.dimension.used.dim.kind === "hostgroup" ? "No host has a host group set, so there is nothing to charge back by host group. Set a host group on the OneAgent to use this view." : "No value is set for this dimension on any host that was billed in this window."}
          {ledger.unallocated > 0 ? ` The ${fmtMoney(ledger.unallocated, cur)} on hosts is shown as Unassigned or Not allow-listed.` : ""}
        </p>
      )}
      <TableTools title="Chargeback ledger" periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
        columns={exportCols} rows={lines} filename={`dynaspend-ledger-${ctx.win.from.slice(0, 10)}.csv`} testId="ledger-tools">
        {(visible) => <SortableTable caption="Chargeback ledger" rows={visible} columns={cols} rowKey={(r) => r.key} initialSort={{ key: "total", dir: "desc" }} onRowOpen={open} selectedKey={ctx.target?.kind === "host" ? ctx.target.id : null} testId="ledger-table" emptyText="No billed usage in this window." />}
      </TableTools>
      <div className="cb-ledger-total" data-testid="ledger-total">
        <span>Allocated {fmtMoney(ledger.allocated, cur)}</span>
        <span>Not allow-listed {fmtMoney(ledger.notAllowlisted, cur)}</span>
        <span>Unassigned {fmtMoney(ledger.unassigned, cur)}</span>
        <span>Shared platform {fmtMoney(ledger.shared, cur)}{ctx.split ? " (split above)" : ""}</span>
        <strong>Total {fmtMoney(total, cur)}</strong>
      </div>
      {hints.length > 0 && <ul className="cb-hints" data-testid="ledger-hints">{hints.map((h) => <li key={h}>{h}</li>)}</ul>}
      <p className="cb-muted cb-note">Shared platform holds spend with no host: queries, events, RUM, log ingest and retention, metrics and traces ingest.
        {ctx.rules.length ? ` ${ctx.rules.length} ingest enrichment rule${ctx.rules.length === 1 ? "" : "s"} read live; a row names the rule that sets its value.` : ""}
        {ledger.unpricedTypes.length ? ` No rate for: ${ledger.unpricedTypes.join(", ")} (native units only).` : ""}</p>
    </section>
  );
}
