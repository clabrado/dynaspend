// Quick text filter and CSV export for one table. Export is the current (quick-filtered) rows plus the period and list-price note.
import React, { useMemo, useState } from "react";
import { csvWithNote, downloadText, toCsv } from "../data/export";
import { DtLink } from "./DtLink";

export interface ExportCol<T> {
  key: string;
  label: string;
  value: (row: T) => string | number | null | undefined;
}

export function TableTools<T>({ title, periodLabel, from, to, columns, rows, filename, testId, children }: {
  title: string;
  periodLabel: string;
  from: string;
  to: string;
  columns: readonly ExportCol<T>[];
  rows: readonly T[];
  filename: string;
  testId?: string;
  children: (visible: readonly T[]) => React.ReactNode;
}) {
  const [q, setQ] = useState("");
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((r) => columns.some((c) => String(c.value(r) ?? "").toLowerCase().includes(needle)));
  }, [rows, columns, q]);
  const exportCsv = () => {
    const body = toCsv(columns.map((c) => c.label), visible.map((r) => columns.map((c) => c.value(r))));
    downloadText(filename, csvWithNote(title, periodLabel, from, to, body));
  };
  return (
    <div className="cb-tabletools" data-testid={testId ?? "table-tools"}>
      <div className="cb-tabletools-bar">
        <label className="cb-filter-field cb-filter-search">
          <span>Quick filter</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter this table" data-testid="table-quick-filter" aria-label={`Quick filter ${title}`} />
        </label>
        {q && <button type="button" className="cb-btn" onClick={() => setQ("")} data-testid="table-quick-clear">Clear</button>}
        <button type="button" className="cb-btn" onClick={exportCsv} data-testid="table-export">Export CSV</button>
      </div>
      {children(visible)}
    </div>
  );
}

export function NotebookAction({ href, label = "Open in Notebooks" }: { href: string | null; label?: string }) {
  return <DtLink href={href} testId="open-notebook">{label}</DtLink>;
}
