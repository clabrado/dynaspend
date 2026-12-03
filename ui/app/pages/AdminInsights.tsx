// Observability-admin strip: top movers vs the previous period, a fix list of untagged hosts, and a short "what changed".
import React from "react";
import { fmtMoney } from "../data/format";
import type { ChangeSet } from "../data/delta";
import { EntityName } from "../ui/EntityName";
import type { Ctx } from "./types";

export function AdminInsights({ ctx, changes }: { ctx: Ctx; changes: ChangeSet }) {
  const cur = ctx.settings.currency;
  const money = (n: number) => fmtMoney(n, cur);
  const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
  return (
    <section className="cb-admin" aria-label="Period changes and untagged hosts" data-testid="admin-insights">
      <div className="cb-admin-col" data-testid="admin-movers">
        <h2>Top movers vs previous period</h2>
        {changes.movers.length === 0 ? <p className="cb-muted">No previous period to compare, or nothing moved.</p> : (
          <ul>
            {changes.movers.map((m) => (
              <li key={`${m.kind}:${m.key}`}>
                <span className="cb-kind">{m.kind === "costcenter" ? "Cost center" : m.kind === "host" ? "Host" : "Product"}</span>
                {m.kind === "host" ? <EntityName type="HOST" id={m.key} name={m.label} /> : <b>{m.label}</b>}
                <strong className={m.delta > 0 ? "is-up" : "is-down"}>{signed(m.delta)}</strong>
                <small className="cb-muted">{money(m.previous)} → {money(m.current)}</small>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cb-admin-col" data-testid="admin-changed">
        <h2>What changed</h2>
        {changes.appeared.length === 0 && changes.disappeared.length === 0 ? <p className="cb-muted">No new or dropped cost centers or hosts in this window.</p> : (
          <ul>
            {changes.appeared.map((m) => <li key={`a-${m.kind}-${m.key}`}><span className="cb-kind">New</span> {m.kind === "host" ? <EntityName type="HOST" id={m.key} name={m.label} /> : m.label} <strong>{money(m.current)}</strong></li>)}
            {changes.disappeared.map((m) => <li key={`d-${m.kind}-${m.key}`}><span className="cb-kind">Gone</span> {m.label} <small className="cb-muted">was {money(m.previous)}</small></li>)}
          </ul>
        )}
      </div>
      <div className="cb-admin-col" data-testid="admin-untagged">
        <h2>Hosts without a cost center</h2>
        {changes.untagged.length === 0 ? <p className="cb-muted">Every known host has a cost center.</p> : (
          <ul>
            {changes.untagged.slice(0, 12).map((h) => (
              <li key={h.id}><EntityName type="HOST" id={h.id} name={h.name} />{h.hostGroup ? <small className="cb-muted"> {h.hostGroup}</small> : null}</li>
            ))}
            {changes.untagged.length > 12 && <li className="cb-muted">{changes.untagged.length - 12} more</li>}
          </ul>
        )}
      </div>
    </section>
  );
}
