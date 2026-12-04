// In-place drill-in (replaces the right column; no modal). Per-capability cost, daily trend, Smartscape neighbourhood
// and deep links for one host or one RUM application.
import React from "react";
import { dayKey, type Row, type DayPoint } from "../data/model";
import { entityDailyDql, neighbourhoodDql } from "../data/dql";
import { entityLink, entityLogsDql, entityLogsLink, notebookLink, topologyLink, intentLink } from "../data/deepLinks";
import { costOf } from "../data/rates";
import { priceBasis } from "../data/rateApply";
import { capabilityOf } from "../data/rates";
import { fmtCompact, fmtMoney, numOrUndef, str } from "../data/format";
import { runDql } from "../data/runner";
import { useLoad } from "../data/useLoad";
import { DtLink } from "../ui/DtLink";
import { ShareBar, TrendBars } from "../ui/charts";
import { Kpi, KpiStrip } from "../ui/Kpi";
import type { HostCost } from "../data/allocation";
import type { Ctx } from "./types";
import { SOURCE_LABEL } from "../data/breakdown";

const NEIGHBOUR_LABEL: Record<string, string> = {
  PROCESS: "processes", CONTAINER: "containers", SERVICE: "services", K8S_NODE: "Kubernetes node", DISK: "disks", NETWORK_INTERFACE: "network interfaces",
  ONEAGENT: "OneAgent", AWS_EC2_INSTANCE: "EC2 instance", HOST: "host calls",
};

function daysFrom(rows: readonly Row[], rates: Ctx["settings"]["rates"], fromIso: string, toIso: string): DayPoint[] {
  const m = new Map<string, DayPoint>();
  for (const r of rows) {
    const d = dayKey(r.day), type = str(r["event.type"]), raw = numOrUndef(r.usage);
    if (!d || raw === undefined) continue;
    const c = costOf(rates, type, raw);
    const p = m.get(d) ?? { day: d, cost: 0, byCapability: {} };
    if (c !== null) { p.cost += c; p.byCapability[capabilityOf(type)] = (p.byCapability[capabilityOf(type)] ?? 0) + c; }
    m.set(d, p);
  }
  const start = Date.parse(fromIso.slice(0, 10)), end = Date.parse(toIso);
  for (let t = start; t < end; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10); if (!m.has(d)) m.set(d, { day: d, cost: 0, byCapability: {} }); }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function DrillIn({ ctx, back }: { ctx: Ctx; back?: { label: string; onClick: () => void } }) {
  const t = ctx.target;
  const { win, settings } = ctx;
  const cur = settings.currency;
  const field = t?.kind === "app" ? "application" : "host";
  const dailyDql = t ? entityDailyDql(win, field, t.id) : "";
  const daily = useLoad(t ? `drill-daily:${t.id}:${win.from}:${win.to}` : null, () => runDql(dailyDql));
  const hoodDql = t?.kind === "host" ? neighbourhoodDql(t.id) : "";
  const hood = useLoad(t?.kind === "host" ? `drill-hood:${t.id}` : null, () => runDql(hoodDql));
  if (!t) return null;

  const host = t.kind === "host" ? ctx.hosts.get(t.id) : undefined;
  const hc = t.kind === "host" ? ctx.view.hostCosts.find((h) => h.host.id === t.id) : undefined;
  const app = t.kind === "app" ? ctx.view.appCosts.find((a) => a.id === t.id) : undefined;
  const cost = hc?.cost ?? app?.cost ?? 0;
  const byCap = Object.entries(hc?.byCapability ?? {}).sort((a, b) => b[1] - a[1]);
  const title = host?.name ?? t.id;
  const type = t.kind === "host" ? "HOST" : "APPLICATION";
  const clusterId = host?.cluster ? ctx.clusterIds.get(host.cluster) : undefined;
  const hoodRows = hood.status === "ready" ? hood.data : [];
  const k8sNode = hoodRows.find((r) => str(r.other_type) === "K8S_NODE");

  const siblings = (label: string, value: string | null | undefined, pick: (h: HostCost) => string | null | undefined) => {
    if (!hc || !value) return null;
    const rows = ctx.view.hostCosts.filter((h) => h.host.id !== t.id && pick(h) === value).sort((a, b) => b.cost - a.cost).slice(0, 8);
    if (rows.length === 0) return null;
    return (
      <section className="cb-dpanel" aria-label={`Other hosts in ${label} ${value}`} data-testid={`siblings-${label.replace(" ", "-")}`}>
        <h3>Same {label}: {value}</h3>
        <ul className="cb-sib">{rows.map((h) => <li key={h.host.id}><button type="button" onClick={() => ctx.select({ kind: "host", id: h.host.id })}>{h.host.name}</button><b className="is-num">{fmtMoney(h.cost, cur)}</b></li>)}</ul>
      </section>
    );
  };
  const capMax = byCap[0]?.[1] ?? 0;

  return (
    <section className="cb-drill" aria-label={`Drill-in: ${title}`} data-testid="drill">
      <div className="cb-drill-head">
        <div><h2>{title}</h2><span className="cb-muted">{t.kind === "host" ? "Host" : "RUM application"} · {t.id}</span></div>
        <button type="button" className="cb-btn" onClick={back ? back.onClick : () => ctx.select(null)} data-testid="drill-close">{back ? back.label : "Back to overview"}</button>
      </div>
      <KpiStrip label="Entity summary">
        <Kpi label="Estimated cost, this window" accent="green" kind="money" value={<span data-testid="drill-cost">{fmtMoney(cost, cur)}</span>} note={priceBasis(settings)} />
        {hc && <Kpi label="Cost center" accent="gold" kind="text" value={hc.costcenter.value ?? "Unassigned"} note={`${SOURCE_LABEL[hc.costcenter.source] ?? hc.costcenter.source}${hc.costcenter.rule ? ` · ${hc.costcenter.rule}` : ""}`} />}
        {hc && <Kpi label="Product" accent="violet" kind="text" value={hc.product.value ?? "Unassigned"} note={`${SOURCE_LABEL[hc.product.source] ?? hc.product.source}${hc.product.rule ? ` · ${hc.product.rule}` : ""}`} />}
        {host?.cluster && <Kpi label="K8s cluster" accent="blue" kind="text" value={host.cluster} />}
        {host?.cloud && <Kpi label="Cloud" accent="blue" kind="text" value={host.cloud} note={host.hostType || undefined} />}
        {app && <Kpi label="RUM sessions" accent="blue" value={fmtCompact(app.sessions)} />}
      </KpiStrip>
      <div className="cb-dgrid">
        <section className="cb-dpanel" aria-label="Cost by capability">
          <h3>Cost by capability</h3>
          {byCap.length > 0 ? (
            <ul className="cb-capbars">{byCap.map(([cap, c]) => <li key={cap}><span title={cap}>{cap}</span><ShareBar share={capMax > 0 ? c / capMax : 0} /><b>{fmtMoney(c, cur)}</b></li>)}</ul>
          ) : <p className="cb-muted">{t.kind === "app" ? "This application is billed under Real User Monitoring only." : "No priced usage on this host in the window."}</p>}
        </section>
        <section className="cb-dpanel" aria-label="Daily spend">
          <h3>Daily spend</h3>
          {daily.status === "loading" && <p className="cb-muted">Loading the daily trend…</p>}
          {daily.status === "error" && <p className="cb-error" role="alert">Daily trend failed: {daily.error}</p>}
          {daily.status === "ready" && <TrendBars days={daysFrom(daily.data, settings.rates, win.from, win.to)} currency={cur} height={130} caption={`Daily estimated spend of ${title}`} />}
        </section>
        {t.kind === "host" && (
          <section className="cb-dpanel" aria-label="Smartscape neighbourhood">
            <h3>Smartscape neighbourhood</h3>
            {hood.status === "loading" && <p className="cb-muted">Reading Smartscape…</p>}
            {hood.status === "error" && <p className="cb-error" role="alert">Smartscape read failed: {hood.error}</p>}
            {hood.status === "ready" && (hoodRows.length === 0 ? <p className="cb-muted">No Smartscape relationships found for this host.</p> : (
              <ul className="cb-hood" data-testid="hood">
                {hoodRows.filter((r) => str(r.type) !== "calls").map((r) => (
                  <li key={`${str(r.type)}:${str(r.other_type)}`}><strong>{fmtCompact(numOrUndef(r.n) ?? 0)}</strong> {NEIGHBOUR_LABEL[str(r.other_type)] ?? str(r.other_type).toLowerCase()} <small>{str(r.type).replace("_", " ")}</small></li>
                ))}
              </ul>
            ))}
          </section>
        )}
        <section className="cb-dpanel" aria-label="Open in Dynatrace">
          <h3>Open in Dynatrace</h3>
          <ul className="cb-links">
            {t.kind === "host" && <li><DtLink href={entityLink(type, t.id)} testId="link-entity">Host in Infrastructure &amp; Operations</DtLink></li>}
            {t.kind === "app" && <li><DtLink href={topologyLink(t.id)} testId="link-entity">Application in Smartscape</DtLink></li>}
            {t.kind === "host" && <li><DtLink href={topologyLink(t.id)} testId="link-topology">Smartscape topology</DtLink></li>}
            {clusterId && <li><DtLink href={entityLink("K8S_CLUSTER", clusterId)} testId="link-k8s">Cluster {host?.cluster} in Kubernetes</DtLink></li>}
            {k8sNode && <li><DtLink href={entityLink("K8S_NODE", str(k8sNode.sample))} testId="link-node">Kubernetes node</DtLink></li>}
            {t.kind === "host" && entityLogsDql(t.id, host?.name) && <li><DtLink href={entityLogsLink(t.id, host?.name)} testId="link-logs">Logs for this host</DtLink></li>}
            <li><DtLink href={notebookLink(dailyDql, `Billing usage of ${title}`)} testId="link-dql">Show the DQL in Notebooks</DtLink></li>
            {t.kind === "host" && <li><DtLink href={intentLink({ nodeId: t.id }, "dynatrace.infraops", "view_host")} testId="link-host2">Host overview</DtLink></li>}
          </ul>
        </section>
        {siblings("cost center", hc?.costcenter.value, (h) => h.costcenter.value)}
        {siblings("product", hc?.product.value, (h) => h.product.value)}
      </div>
    </section>
  );
}
