import React from "react";
import type { AppCost, HostCost } from "../data/allocation";
import { fmtCompact, fmtMoney } from "../data/format";
import { SortableTable, type Column } from "../ui/SortableTable";
import { DrillIn } from "./DrillIn";
import type { Ctx } from "./types";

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
  const cols: Column<Ent>[] = [
    { key: "name", label: "Entity", sort: (r) => r.name, render: (r) => <><span className="cb-kind">{r.kind === "host" ? "Host" : "App"}</span> {r.name}</>, width: "26%" },
    { key: "cost", label: "Est. cost", sort: (r) => r.cost, align: "right", render: (r) => <strong>{fmtMoney(r.cost, cur)}</strong> },
    { key: "mix", label: "Capability mix", sort: (r) => r.mix, render: (r) => r.mix },
    { key: "cc", label: "Cost center", sort: (r) => r.costcenter, render: (r) => r.costcenter ? <>{r.costcenter}<small className="cb-sub">{r.ccSource}</small></> : "" },
    { key: "product", label: "Product", sort: (r) => r.product, render: (r) => r.product },
    { key: "cluster", label: "Cluster", sort: (r) => r.cluster, render: (r) => r.cluster },
    { key: "cloud", label: "Cloud", sort: (r) => r.cloud, render: (r) => r.cloud },
  ];
  return (
    <div className="cb-split">
      <section className="cb-ledger" aria-label="Entities" data-testid="entities">
        <div className="cb-ledger-head"><h2>Entities</h2><span className="cb-tag">List-price estimate</span></div>
        <SortableTable caption="Entities billed in this window" rows={rows} columns={cols} rowKey={(r) => `${r.kind}:${r.key}`} initialSort={{ key: "cost", dir: "desc" }}
          onRowOpen={(r) => ctx.select({ kind: r.kind, id: r.id })} selectedKey={ctx.target ? ctx.target.id : null} testId="entity-table" emptyText="No host or application was billed in this window." />
        <p className="cb-muted cb-note">Hosts come from Full-Stack, Runtime Vulnerability Analytics and related events. RUM applications are listed by their entity id.</p>
      </section>
      <div>{ctx.target ? <DrillIn ctx={ctx} /> : <p className="cb-muted cb-empty">Select an entity to open its drill-in here.</p>}</div>
    </div>
  );
}
