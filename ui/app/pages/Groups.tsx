// Cost centers and Products: the two first-class chargeback tabs. One component, two kinds (the two fields are never combined:
// each kind reads its own ledger). List view = KPI strip, share donut, dense sortable table with daily sparklines.
// Click a row to open its drill page in place: products (or cost centers), hosts and entities, capability mix, daily trend.
// Click an entity there to open the entity drill-in (Smartscape neighbourhood, deep links), with a way back.
import React, { useMemo, useState } from "react";
import type { Breakdown, GroupEntity, GroupKind, GroupRow } from "../data/breakdown";
import { fmtMoney, fmtPct } from "../data/format";
import type { DayPoint } from "../data/model";
import { SortableTable, type Column } from "../ui/SortableTable";
import { Donut, OTHER_COLOR, ShareBar, Sparkline, TrendBars, seriesColor, type Slice } from "../ui/charts";
import { Kpi, KpiStrip } from "../ui/Kpi";
import { AllowlistBanner } from "./AllowlistBanner";
import { DrillIn } from "./DrillIn";
import type { Ctx } from "./types";
import { EntityName, ClusterName } from "../ui/EntityName";
import { NotebookAction, TableTools, type ExportCol } from "../ui/TableTools";
import { entityDayDql, entityDql } from "../data/dql";
import { notebookLink } from "../data/deepLinks";
import { rateSourceOf, SOURCE_LABEL as SOURCE_LABEL_RATE } from "../data/rateApply";
import { RateTag } from "../ui/RateTag";
import { chargebackCsv, chargebackMarkdown, copyText, downloadText, type ChargebackSummary } from "../data/export";

const COPY = {
  costcenter: { one: "cost center", Many: "Cost centers", Other: "Products", otherOne: "product", field: "dt.cost.costcenter" },
  product: { one: "product", Many: "Products", Other: "Cost centers", otherOne: "cost center", field: "dt.cost.product" },
} as const;

const CORAL = "#FF5C70";
const shortCap = (c: string): string => c.replace(/ - .*/, "").replace("Runtime Vulnerability Analytics", "RVA");

type LineKind = "group" | "shared" | "notallow" | "unassigned";
interface Line {
  key: string; label: string; kind: LineKind; cost: number; share: number; daily: number[]; color: string;
  products: number; hosts: number; top: string; row?: GroupRow;
}

/** Table lines: one per cost center/product, plus the three lines that do not drill. They add up to the period total. */
export function breakdownLines(b: Breakdown): Line[] {
  const lines: Line[] = b.rows.map((r, i) => ({
    key: r.key, label: r.label, kind: "group", cost: r.cost, share: r.share, daily: r.daily, color: seriesColor(i),
    products: r.others.length, hosts: r.entities.length, top: r.topCapability, row: r,
  }));
  const topOf = (m: Record<string, number>) => Object.entries(m).sort((a, c) => c[1] - a[1])[0]?.[0] ?? "";
  const frac = (v: number) => (b.total > 0 ? v / b.total : 0);
  const zero = b.days.map(() => 0);
  if (b.shared > 0) lines.push({ key: "\u0000shared", label: "Shared platform", kind: "shared", cost: b.shared, share: frac(b.shared), daily: b.sharedDaily, color: OTHER_COLOR, products: 0, hosts: 0, top: topOf(b.sharedByCapability) });
  if (b.notAllowlisted > 0) lines.push({ key: "\u0000notallow", label: "Not allow-listed", kind: "notallow", cost: b.notAllowlisted, share: frac(b.notAllowlisted), daily: zero, color: CORAL, products: 0, hosts: 0, top: "" });
  if (b.unassigned > 0) lines.push({ key: "\u0000unassigned", label: "Unassigned", kind: "unassigned", cost: b.unassigned, share: frac(b.unassigned), daily: zero, color: CORAL, products: 0, hosts: 0, top: "" });
  return lines;
}

const dayPoints = (days: readonly string[], daily: readonly number[]): DayPoint[] => days.map((day, i) => ({ day, cost: daily[i] ?? 0, byCapability: {} }));

function SourceBadge({ r }: { r: Pick<GroupRow, "pending" | "source" | "sourceLabel" | "rule"> }) {
  if (r.pending) return <span className="cb-pend" title={r.rule ? `Value set by ${r.rule}` : "Billed as not-allowlisted (pre-allow-list, historical); the value is the one the host carries."}>pre-allow-list (historical)</span>;
  if (r.source === "Billed") return <span className="cb-billed" title="The billing event carries this value">billed</span>;
  return <span className="cb-other">{r.sourceLabel.toLowerCase()}</span>;
}

export function Groups({ ctx, kind }: { ctx: Ctx; kind: GroupKind }) {
  const b = kind === "costcenter" ? ctx.view.costCenters : ctx.view.products;
  const rows = b.rows;
  const open = ctx.group && ctx.group.kind === kind ? rows.find((r) => r.key === ctx.group!.key) : undefined;
  const setGroup = (key: string | null) => { ctx.select(null); ctx.setGroup(key === null ? null : { kind, key }); };

  if (open) return <GroupDrill ctx={ctx} kind={kind} b={b} row={open} color={seriesColor(rows.indexOf(open))} onBack={() => setGroup(null)} />;
  return <GroupList ctx={ctx} kind={kind} b={b} onOpen={(k) => setGroup(k)} />;
}

function GroupList({ ctx, kind, b, onOpen }: { ctx: Ctx; kind: GroupKind; b: Breakdown; onOpen: (key: string) => void }) {
  const cur = ctx.settings.currency;
  const copy = COPY[kind];
  const lines = useMemo(() => breakdownLines(b), [b]);
  const need = ctx.view.allowlist;
  const pendingNames = kind === "costcenter" ? need.costcenters.length : need.products.length;

  const slices = useMemo<Slice[]>(() => {
    const out: Slice[] = b.rows.slice(0, 7).map((r, i) => ({ key: r.key, label: r.label, value: r.cost, color: seriesColor(i) }));
    const rest = b.rows.slice(7).reduce((s, r) => s + r.cost, 0);
    if (rest > 0) out.push({ key: "rest", label: `${b.rows.length - 7} more`, value: rest, color: "#5E7399" });
    if (b.shared > 0) out.push({ key: "shared", label: "Shared platform", value: b.shared, color: "#3A4A73" });
    if (b.notAllowlisted + b.unassigned > 0) out.push({ key: "un", label: "Not allow-listed / unassigned", value: b.notAllowlisted + b.unassigned, color: CORAL });
    return out;
  }, [b]);

  const cols: Column<Line>[] = [
    { key: "name", label: copy.one === "product" ? "Product" : "Cost center", sort: (r) => r.label, width: "24%",
      render: (r) => <span className="cb-name"><i className="cb-dot" style={{ ["--dot" as string]: r.color }} />{r.kind === "group" ? r.label : <span className={r.kind === "shared" ? "cb-pool" : "cb-unalloc"}>{r.label}</span>}</span> },
    { key: "source", label: "Value from", sort: (r) => (r.row ? r.row.sourceLabel : r.kind), width: "17%",
      render: (r) => (r.row ? <SourceBadge r={r.row} /> : <span className="cb-other">{r.kind === "shared" ? "no host: queries, ingest, RUM" : r.kind === "notallow" ? "billed, no host value" : "nothing set"}</span>) },
    { key: "spend", label: "Spend", sort: (r) => r.cost, align: "right", render: (r) => <strong>{fmtMoney(r.cost, cur)}</strong> },
    { key: "share", label: "Share", sort: (r) => r.share, align: "right", render: (r) => <span className="cb-sharecell"><ShareBar share={r.share} color={r.color} />{fmtPct(r.share)}</span> },
    { key: "trend", label: "Daily trend", sort: (r) => r.daily.reduce((s, v) => s + v, 0), align: "right",
      render: (r) => (!b.hasDaily ? <span className="cb-spark-none" title="The daily query did not return, so no trend is shown (not zero).">not measured</span> : <Sparkline values={r.daily} color={r.color} label={r.label} />) },
    { key: "others", label: copy.Other, sort: (r) => r.products, align: "right", render: (r) => (r.row ? r.products : "") },
    { key: "hosts", label: "Hosts", sort: (r) => r.hosts, align: "right", render: (r) => (r.row ? r.hosts : "") },
    { key: "top", label: "Top capability", sort: (r) => r.top, render: (r) => (r.top ? shortCap(r.top) : "") },
  ];

  const listExport: ExportCol<Line>[] = [
    { key: "name", label: copy.one === "product" ? "Product" : "Cost center", value: (r) => r.label },
    { key: "source", label: "Value from", value: (r) => (r.row ? r.row.sourceLabel : r.kind) },
    { key: "spend", label: "Spend", value: (r) => r.cost },
    { key: "share", label: "Share", value: (r) => r.share },
    { key: "others", label: copy.Other, value: (r) => (r.row ? r.products : "") },
    { key: "hosts", label: "Hosts", value: (r) => (r.row ? r.hosts : "") },
    { key: "top", label: "Top capability", value: (r) => r.top },
  ];

  return (
    <div className="cb-stack" data-testid={`groups-${kind}`}>
      <AllowlistBanner need={need} currency={cur} />
      <KpiStrip label={`${copy.Many} summary`}>
        <Kpi label="Allocated spend" accent="green" kind="money" value={fmtMoney(b.allocated, cur)} note={`${b.total > 0 ? fmtPct(b.allocated / b.total, 0) : "0%"} of ${fmtMoney(b.total, cur)} this period`} testId="kpi-allocated" />
        <Kpi label={copy.Many} accent="blue" value={String(b.rows.length)} note={b.pendingSpend > 0 ? `${b.rows.filter((r) => r.pending).length} named from hosts, pre-allow-list (historical)` : "all named by the bill"} testId="kpi-count" />
        <Kpi label={`Top ${copy.one}`} accent="gold" kind="text" value={b.top ? b.top.label : "none"} note={b.top ? `${fmtMoney(b.top.cost, cur)} · ${fmtPct(b.top.share)} of spend` : "no allocated spend"} testId="kpi-top" />
        <Kpi label="Unallocated" accent="coral" value={fmtPct(b.unallocatedShare)} note={`${fmtMoney(b.shared, cur)} shared platform · ${fmtMoney(b.notAllowlisted + b.unassigned, cur)} unassigned`} testId="kpi-unalloc" />
        <Kpi label="Allow list" accent={need.anyNotAllowlisted ? "amber" : "green"} kind="text" value={need.anyNotAllowlisted ? `${pendingNames} historical` : "Nothing pending"}
          note={need.anyNotAllowlisted ? `${fmtMoney(b.pendingSpend, cur)} placed from host values` : "every billed value is on the list"} testId="kpi-allow" />
      </KpiStrip>

      <div className="cb-row2 is-groups">
        <section className="cb-panel" aria-label={`${copy.Many} share of spend`} data-testid="share-panel">
          <div className="cb-panel-head"><h2>Share of spend</h2><RateTag settings={ctx.settings} capabilities={ctx.view.capabilities.filter((c) => (c.cost ?? 0) > 0).map((c) => c.capability)} /></div>
          <div className="cb-donutwrap">
            <Donut slices={slices} centre={fmtMoney(b.total, cur, { compact: true })} sub="this period" caption={`${copy.Many} share of ${fmtMoney(b.total, cur)}`} size={200} />
            <ul className="cb-donutleg">
              {slices.map((s) => <li key={s.key}><i className="cb-dot" style={{ ["--dot" as string]: s.color }} /><span title={s.label}>{s.label}</span><b>{fmtMoney(s.value, cur)}</b><em>{fmtPct(b.total > 0 ? s.value / b.total : 0)}</em></li>)}
            </ul>
          </div>
        </section>
        <section className="cb-panel" aria-label={`${copy.Many} table`} data-testid="groups-table-panel">
          <div className="cb-panel-head"><h2>{copy.Many} · line items</h2><span className="cb-muted">Click a row to drill in</span><NotebookAction href={notebookLink(entityDql(ctx.win, kind), copy.Many)} /></div>
          <div className="cb-legend" data-testid="source-legend">
            <span><i className="cb-dot" style={{ ["--dot" as string]: "var(--ds-green)" }} />billed: the bill carries the name</span>
            <span><i className="cb-dot" style={{ ["--dot" as string]: "var(--ds-amber)" }} />pre-allow-list (historical): the bill says "not-allowlisted"; the host's own value is used</span>
            <span><i className="cb-dot" style={{ ["--dot" as string]: "#3A4A73" }} />shared platform: spend with no host</span>
          </div>
          {b.rows.length === 0 && <p className="cb-empty" data-testid="groups-empty">No {copy.one} value was found on any billed host in this window. Set {copy.field} on the hosts, then add the names to the allow list.</p>}
          <TableTools title={copy.Many} periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
            columns={listExport} rows={lines} filename={`dynaspend-${kind}s-${ctx.win.from.slice(0, 10)}.csv`} testId="groups-tools">
            {(visible) => <SortableTable caption={`${copy.Many} for this period`} rows={visible} columns={cols} rowKey={(r) => r.key} initialSort={{ key: "spend", dir: "desc" }}
              onRowOpen={(r) => { if (r.row) onOpen(r.key); }} testId={`${kind}-table`} emptyText="No billed usage in this window." />}
          </TableTools>
          <p className="cb-muted cb-note cb-phone-only" data-testid="phone-cols-note">On a narrow screen the table shows name, spend and share. Open a row for its source, daily trend, {copy.Other.toLowerCase()}, hosts and top capability.</p>
          <div className="cb-ledger-total" data-testid="groups-total">
            <span>Named {fmtMoney(b.allocated, cur)}</span><span>Shared platform {fmtMoney(b.shared, cur)}</span><span>Not allow-listed {fmtMoney(b.notAllowlisted, cur)}</span><span>Unassigned {fmtMoney(b.unassigned, cur)}</span>
            <strong data-testid="groups-total-value">Total {fmtMoney(b.total, cur)}</strong>
          </div>
          <p className="cb-muted cb-note">{b.hasDaily ? "Daily trend per row. Shared platform leaves out Metrics and Traces ingest, whose included-volume deduction is computed per window." : ""} Cost center and product are read by separate queries and are never combined.</p>
        </section>
      </div>
    </div>
  );
}


function ChargebackActions({ ctx, row, periodTotal }: { ctx: Ctx; row: GroupRow; periodTotal: number }) {
  const [note, setNote] = useState<string | null>(null);
  const summary = (): ChargebackSummary => ({
    costcenter: row.label,
    periodLabel: ctx.periodLabel,
    from: ctx.win.from,
    to: ctx.win.to,
    currency: ctx.settings.currency,
    spend: row.cost,
    share: row.share,
    periodTotal,
    products: row.others.map((p) => ({ name: p.name, spend: p.cost })),
    hosts: row.entities.map((e) => ({ name: e.name, id: e.id, spend: e.cost })),
    capabilities: Object.entries(row.byCapability).sort((a, b) => b[1] - a[1]).map(([name, spend]) => ({ name, spend, rateSource: SOURCE_LABEL_RATE[rateSourceOf(ctx.settings, name)] })),
  });
  const slug = row.label.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "costcenter";
  const onCopy = async (fmt: "md" | "csv") => {
    const s = summary();
    const text = fmt === "md" ? chargebackMarkdown(s) : chargebackCsv(s);
    const ok = await copyText(text);
    if (ok === "yes") setNote(fmt === "md" ? "Copied markdown" : "Copied CSV");
    else {
      downloadText(`dynaspend-chargeback-${slug}.${fmt === "md" ? "md" : "csv"}`, text, fmt === "md" ? "text/markdown;charset=utf-8" : "text/csv;charset=utf-8");
      setNote("Clipboard blocked; downloaded instead");
    }
  };
  return (
    <div className="cb-export-actions" data-testid="chargeback-export">
      <button type="button" className="cb-btn" onClick={() => { void onCopy("md"); }} data-testid="chargeback-copy-md">Copy chargeback summary</button>
      <button type="button" className="cb-btn" onClick={() => { void onCopy("csv"); }} data-testid="chargeback-copy-csv">Download chargeback CSV</button>
      {note && <span className="cb-muted" data-testid="chargeback-copied">{note}</span>}
    </div>
  );
}

function GroupDrill({ ctx, kind, b, row, color, onBack }: { ctx: Ctx; kind: GroupKind; b: Breakdown; row: GroupRow; color: string; onBack: () => void }) {
  const cur = ctx.settings.currency;
  const copy = COPY[kind];
  const days = useMemo(() => dayPoints(b.days, row.daily), [b.days, row.daily]);
  const caps = useMemo(() => Object.entries(row.byCapability).sort((a, c) => c[1] - a[1]), [row]);
  const capMax = caps[0]?.[1] ?? 0;
  const target = ctx.target;

  if (target) {
    return (
      <div className="cb-stack" data-testid="group-drill-entity">
        <nav className="cb-crumbs" aria-label="Where you are">
          <button type="button" onClick={() => { ctx.select(null); onBack(); }} data-testid="crumb-root">{copy.Many}</button><span>›</span>
          <button type="button" onClick={() => ctx.select(null)} data-testid="crumb-group">{row.label}</button><span>›</span><b>{ctx.hosts.get(target.id)?.name ?? target.id}</b>
        </nav>
        <DrillIn ctx={ctx} back={{ label: `Back to ${row.label}`, onClick: () => ctx.select(null) }} />
      </div>
    );
  }

  const entCols: Column<GroupEntity>[] = [
    { key: "name", label: "Host / entity", sort: (r) => r.name, width: "30%", render: (r) => <span className="cb-name"><span className="cb-kind">Host</span><EntityName type="HOST" id={r.id} name={r.name} /></span> },
    { key: "cost", label: "Spend", sort: (r) => r.cost, align: "right", render: (r) => <strong>{fmtMoney(r.cost, cur)}</strong> },
    { key: "share", label: `Share of ${row.label}`, sort: (r) => r.cost, align: "right", render: (r) => <span className="cb-sharecell"><ShareBar share={row.cost > 0 ? r.cost / row.cost : 0} color={color} />{fmtPct(row.cost > 0 ? r.cost / row.cost : 0, 0)}</span> },
    { key: "other", label: copy.otherOne === "product" ? "Product" : "Cost center", sort: (r) => r.other, render: (r) => r.other },
    { key: "cluster", label: "Cluster", sort: (r) => r.cluster, render: (r) => r.cluster ? <ClusterName name={r.cluster} id={ctx.clusterIds.get(r.cluster)} /> : "" },
    { key: "top", label: "Top capability", sort: (r) => r.topCapability, render: (r) => shortCap(r.topCapability) },
  ];
  const otherCols: Column<{ name: string; cost: number }>[] = [
    { key: "name", label: copy.Other === "Products" ? "Product" : "Cost center", sort: (r) => r.name, render: (r) => <span className="cb-name"><i className="cb-dot" style={{ ["--dot" as string]: color }} />{r.name}</span> },
    { key: "cost", label: "Spend here", sort: (r) => r.cost, align: "right", render: (r) => <strong>{fmtMoney(r.cost, cur)}</strong> },
    { key: "share", label: "Share", sort: (r) => r.cost, align: "right", render: (r) => <span className="cb-sharecell"><ShareBar share={row.cost > 0 ? r.cost / row.cost : 0} color={color} />{fmtPct(row.cost > 0 ? r.cost / row.cost : 0, 0)}</span> },
  ];
  const otherExport: ExportCol<{ name: string; cost: number }>[] = [
    { key: "name", label: copy.Other === "Products" ? "Product" : "Cost center", value: (r) => r.name },
    { key: "cost", label: "Spend here", value: (r) => r.cost },
    { key: "share", label: "Share", value: (r) => (row.cost > 0 ? r.cost / row.cost : 0) },
  ];
  const entExport: ExportCol<GroupEntity>[] = [
    { key: "name", label: "Host / entity", value: (r) => r.name },
    { key: "id", label: "Id", value: (r) => r.id },
    { key: "cost", label: "Spend", value: (r) => r.cost },
    { key: "other", label: copy.otherOne === "product" ? "Product" : "Cost center", value: (r) => r.other },
    { key: "cluster", label: "Cluster", value: (r) => r.cluster },
    { key: "top", label: "Top capability", value: (r) => r.topCapability },
  ];

  return (
    <div className="cb-gdrill" data-testid="group-drill" data-group={row.key}>
      <nav className="cb-crumbs" aria-label="Where you are">
        <button type="button" onClick={onBack} data-testid="crumb-root">{copy.Many}</button><span>›</span><b>{row.label}</b>
      </nav>
      <section className="cb-drill" aria-label={`${copy.one} ${row.label}`}>
        <div className="cb-drill-head">
          <div><h2>{row.label}</h2><span className="cb-muted">{copy.one === "product" ? "Product" : "Cost center"} · <SourceBadge r={row} /></span></div>
          <div className="cb-drill-actions">
            {kind === "costcenter" && <ChargebackActions ctx={ctx} row={row} periodTotal={b.total} />}
            <button type="button" className="cb-btn" onClick={onBack} data-testid="group-back">Back to all {copy.Many.toLowerCase()}</button>
          </div>
        </div>
        <KpiStrip label={`${row.label} summary`}>
          <Kpi label="Spend, this period" accent="green" kind="money" value={fmtMoney(row.cost, cur)} note={`${fmtPct(row.share)} of ${fmtMoney(b.total, cur)}`} testId="group-cost" />
          <Kpi label="Hosts / entities" accent="blue" value={String(row.entities.length)} note={row.entities[0] ? `largest ${row.entities[0].name}` : "none billed"} />
          <Kpi label={copy.Other} accent="violet" value={String(row.others.length)} note={row.others[0] ? `largest ${row.others[0].name}` : "none"} />
          <Kpi label="Top capability" accent="gold" kind="text" value={row.topCapability ? shortCap(row.topCapability) : "none"} note={row.topCapability ? fmtMoney(row.byCapability[row.topCapability] ?? 0, cur) : ""} />
        </KpiStrip>
        {row.pending && <p className="cb-fallback" data-testid="group-pending-note">This name comes from the hosts: the bill says "not-allowlisted". Already-written billing events are not retagged, so this row is historical usage. New usage is billed under the name once it appears as a billed key.{row.rule ? ` Set by ${row.rule}.` : ""}</p>}
      </section>

      <div className="cb-gcols">
        <section className="cb-panel" aria-label="Daily trend" data-testid="group-trend">
          <div className="cb-panel-head"><h2>Daily trend</h2><RateTag settings={ctx.settings} capabilities={Object.entries(row.byCapability).filter(([, v]) => v > 0).map(([c]) => c)} /><NotebookAction href={notebookLink(entityDayDql(ctx.win, kind), `Daily trend · ${row.label}`)} /></div>
          {b.hasDaily ? <TrendBars days={days} currency={cur} color={color} height={120} caption={`Daily estimated spend of ${row.label}, ${b.days[0] ?? ""} to ${b.days[b.days.length - 1] ?? ""}`} /> : <p className="cb-muted">The daily query did not return, so the trend is not measured.</p>}
        </section>
        <section className="cb-panel" aria-label="Capability breakdown" data-testid="group-caps">
          <div className="cb-panel-head"><h2>Capability breakdown</h2><NotebookAction href={notebookLink(entityDql(ctx.win, kind), `Capabilities · ${row.label}`)} /></div>
          <ul className="cb-capbars">
            {caps.map(([c, v]) => <li key={c}><span title={c}>{shortCap(c)}</span><ShareBar share={capMax > 0 ? v / capMax : 0} color={color} /><b>{fmtMoney(v, cur)}</b></li>)}
            {caps.length === 0 && <li className="cb-muted">No priced usage.</li>}
          </ul>
        </section>
      </div>

      <div className="cb-gcols is-wide">
        <section className="cb-panel" aria-label={`${copy.Other} in this ${copy.one}`} data-testid="group-others">
          <div className="cb-panel-head"><h2>{copy.Other} inside {row.label}</h2></div>
          <TableTools title={`${copy.Other} inside ${row.label}`} periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
            columns={otherExport} rows={row.others} filename={`dynaspend-${kind}-others-${ctx.win.from.slice(0, 10)}.csv`} testId="group-others-tools">
            {(visible) => <SortableTable caption={`${copy.Other} inside ${row.label}`} rows={visible} columns={otherCols} rowKey={(r) => r.name} initialSort={{ key: "cost", dir: "desc" }} testId="group-others-table" emptyText={`No ${copy.Other.toLowerCase()} on the billed hosts.`} />}
          </TableTools>
          <p className="cb-muted cb-note">Read from the hosts this {copy.one} holds. Spend billed without a host is not split by {copy.otherOne}.</p>
        </section>
        <section className="cb-panel" aria-label="Hosts and entities" data-testid="group-entities">
          <div className="cb-panel-head"><h2>Hosts &amp; entities</h2><span className="cb-muted">Click a host to open it</span><NotebookAction href={notebookLink(entityDql(ctx.win, kind), `Hosts in ${row.label}`)} /></div>
          <TableTools title={`Hosts in ${row.label}`} periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
            columns={entExport} rows={row.entities} filename={`dynaspend-${kind}-entities-${ctx.win.from.slice(0, 10)}.csv`} testId="group-entity-tools">
            {(visible) => <SortableTable caption={`Hosts and entities in ${row.label}`} rows={visible} columns={entCols} rowKey={(r) => r.id} initialSort={{ key: "cost", dir: "desc" }}
              onRowOpen={(r) => ctx.select({ kind: "host", id: r.id })} testId="group-entity-table" emptyText="No host was billed in this window; this value is billed without a host." />}
          </TableTools>
        </section>
      </div>
    </div>
  );
}
