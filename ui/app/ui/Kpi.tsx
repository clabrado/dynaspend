import React from "react";

export type Accent = "green" | "gold" | "blue" | "violet" | "coral" | "amber";

/** One KPI tile: a 3 px accent edge, a large tabular value, a label above and a plain-language note below. */
export function Kpi({ label, value, note, accent = "green", testId, title, kind, children }: { label: string; value: React.ReactNode; note?: React.ReactNode; accent?: Accent; testId?: string; title?: string; kind?: "money" | "text"; children?: React.ReactNode }) {
  return (
    <div className={`cb-kpi cb-acc-${accent}`} data-testid={testId} title={title}>
      <span className="cb-kpi-l">{label}</span>
      <b className={`cb-kpi-v${kind ? ` is-${kind}` : ""}`}>{value}</b>
      {note ? <small className="cb-kpi-n">{note}</small> : null}
      {children}
    </div>
  );
}

/** The strip counts its tiles and reflows by that count (3+3, 2+2, 1+2+2) so a row never ends with one orphan tile. */
export const KpiStrip = ({ children, label }: { children: React.ReactNode; label: string }) => (
  <div className="cb-kpiwrap"><div className="cb-kpis" role="group" aria-label={label} data-n={React.Children.toArray(children).length}>{children}</div></div>
);
