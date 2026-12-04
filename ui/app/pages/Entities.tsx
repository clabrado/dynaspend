import React from "react";
import type { AppCost, HostCost } from "../data/allocation";
import { fmtCompact, fmtMoney } from "../data/format";
import { SortableTable, type Column } from "../ui/SortableTable";
import { DrillIn } from "./DrillIn";
import type { Ctx } from "./types";
import { EntityName, ClusterName, AppName } from "../ui/EntityName";
import { NotebookAction, TableTools, type ExportCol } from "../ui/TableTools";
import { RateTag } from "../ui/RateTag";
import { costLabel } from "../data/rateApply";
import { entityDql } from "../data/dql";
import { notebookLink } from "../data/deepLinks";

type Ent = { key: string; kind: "host" | "app"; name: string; id: string; cost: number; mix: string; costcenter: string; ccSource: string; product: string; cluster: string; cloud: string; hc?: HostCost; ac?: AppCost };

export function Entities({ ctx }: { ctx: Ctx }) {
  const { view, settings } = ctx;
  const cur = settings.currency;
  const rows: Ent[] = [
    ...view.hostCosts.map((h): Ent => ({
      key: h.host.id, kind: "host", name: h.host.name, id: h.host.id, cost: h.cost,
      mix: Object.entries(h.byCapability).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c.replace(/ - .*/, "").replace("Runtime Vulnerability Analytics", "RVA")).join(", "),
      costcenter: h.costcenter.value ?? "Unassigned", ccSource: h.costcenter.source + (h.costcenter.rule ? ` · ${h.costcenter.rule}` : ""), product: h.product.value ?? "Unassigned", cluster: h.host.cluster, cloud: h.host.cloud, hc: h,
    })),
    ...view.appCosts.map((a): Ent => ({ key: a.id, kind: "app", name: a.id, id: a.id, cost: a.cost, mix: `Real User Monitoring, ${fmtCompact(a.sessions)} sessions`, costcenter: "", ccSource: "", product: "", cluster: "", cloud: "", ac: a })),
  ];
  const exportCols: ExportCol<Ent>[] = [
    { key: "kind", label: "Kind", value: (r) => r.kind },
    { key: "name", label: "Entity", value: (r) => r.name },
    { key: "id", label: "Id", value: (r) => r.id },
    { key: "cost", label: costLabel(settings), value: (r) => r.cost },
    { key: "mix", label: "Capability mix", value: (r) => r.mix },
    { key: "cc", label: "Cost center", value: (r) => r.costcenter },
    { key: "product", label: "Product", value: (r) => r.product },
    { key: "cluster", label: "Cluster", value: (r) => r.cluster },
    { key: "cloud", label: "Cloud", value: (r) => r.cloud },
  ];
  const cols: Column<Ent>[] = [
    { key: "name", label: "Entity", sort: (r) => r.name, render: (r) => <><span className="cb-kind">{r.kind === "host" ? "Host" : "App"}</span> {r.kind === "host" ? <EntityName type="HOST" id={r.id} name={r.name} /> : <AppName id={r.id} />}</>, width: "26%" },
    { key: "cost", label: costLabel(settings), sort: (r) => r.cost, align: "right", render: (r) => <strong>{fmtMoney(r.cost, cur)}</strong> },
    { key: "mix", label: "Capability mix", sort: (r) => r.mix, render: (r) => r.mix },
    { key: "cc", label: "Cost center", sort: (r) => r.costcenter, render: (r) => r.costcenter ? <>{r.costcenter}<small className="cb-sub">{r.ccSource}</small></> : "" },
    { key: "product", label: "Product", sort: (r) => r.product, render: (r) => r.product },
    { key: "cluster", label: "Cluster", sort: (r) => r.cluster, render: (r) => r.cluster ? <ClusterName name={r.cluster} id={ctx.clusterIds.get(r.cluster)} /> : "" },
    { key: "cloud", label: "Cloud", sort: (r) => r.cloud, render: (r) => r.cloud },
  ];
  return (
    <div className="cb-entities-split">
      {ctx.target && <DrillIn ctx={ctx} />}
      <section className="cb-ledger" aria-label="Entities" data-testid="entities">
        <div className="cb-ledger-head"><h2>Entities</h2><RateTag settings={settings} capabilities={[...new Set(view.hostCosts.flatMap((h) => Object.keys(h.byCapability)))]} />{!ctx.target && <span className="cb-muted">Click a row to open its drill-in</span>}<NotebookAction href={notebookLink(entityDql(ctx.win), "Billed entities")} /></div>
        <TableTools title="Entities" periodLabel={ctx.periodLabel} from={ctx.win.from} to={ctx.win.to}
          columns={exportCols} rows={rows} filename={`dynaspend-entities-${ctx.win.from.slice(0, 10)}.csv`} testId="entity-tools">
          {(visible) => <SortableTable caption="Entities billed in this window" rows={visible} columns={cols} rowKey={(r) => `${r.kind}:${r.key}`} initialSort={{ key: "cost", dir: "desc" }}
            onRowOpen={(r) => ctx.select({ kind: r.kind, id: r.id })} selectedKey={ctx.target ? ctx.target.id : null} testId="entity-table" emptyText="No host or application was billed in this window." />}
        </TableTools>
        <p className="cb-muted cb-note">Hosts come from Full-Stack, Runtime Vulnerability Analytics and related events. RUM applications are listed by their entity id.</p>
      </section>
    </div>
  );
}
