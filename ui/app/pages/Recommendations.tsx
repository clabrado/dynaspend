import React from "react";
import { notebookLink } from "../data/deepLinks";
import type { Recommendation } from "../data/recommendations";
import { DtLink } from "../ui/DtLink";

const TONE_LABEL = { headroom: "Headroom", steady: "Steady", overrun: "Overrun", hygiene: "Allocation hygiene" } as const;

export function Recommendations({ items }: { items: readonly Recommendation[] }) {
  return (
    <section className="cb-recs" aria-label="Recommendations" data-testid="recs">
      <h2>Recommendations</h2>
      {items.length === 0 && <p className="cb-muted">Nothing to recommend for this window.</p>}
      <ul>
        {items.map((r) => (
          <li key={r.id} className={`cb-rec cb-tone-${r.tone}`} data-testid="rec">
            <span className="cb-rec-tone">{TONE_LABEL[r.tone]}</span>
            <h3>{r.title}</h3>
            <p className="cb-rec-trigger">{r.trigger}</p>
            <p>{r.action}</p>
            {r.dql && <DtLink href={notebookLink(r.dql, r.dqlTitle)}>Show the DQL in Notebooks</DtLink>}
          </li>
        ))}
      </ul>
    </section>
  );
}
