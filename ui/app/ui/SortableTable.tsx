// Dense, sortable line-item table. Rules it enforces:
//  - Every column is sortable: `sort` is required on every column, so a column without a sort value does not compile.
//  - Headers are real buttons (click, Enter, Space) and carry aria-sort.
//  - Empty values sort last in both directions, so a missing value never hides at the top.
//  - Rows that open something are keyboard-focusable (Enter or Space) and keep a visible selected state.
import React, { useMemo, useState } from "react";

export type SortValue = number | string | null | undefined;
export type SortDir = "asc" | "desc";

export interface Column<T> {
  key: string;
  label: string;
  /** The value this column sorts by. Required: every column is sortable. */
  sort: (row: T) => SortValue;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right";
  width?: string;
  /** First direction when the user clicks this header. Default: desc for numbers, asc for text. */
  firstDir?: SortDir;
}

export interface SortState { key: string; dir: SortDir }

const isEmpty = (v: SortValue) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Compare two sort values. Empty values always go last, whatever the direction. Pure; unit-tested. */
export function compareValues(a: SortValue, b: SortValue, dir: SortDir): number {
  const ea = isEmpty(a), eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const m = dir === "asc" ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * m;
  return collator.compare(String(a), String(b)) * m;
}

/** Stable sort of rows by one column. Pure; unit-tested. */
export function sortRows<T>(rows: readonly T[], col: Pick<Column<T>, "sort"> | undefined, dir: SortDir): T[] {
  if (!col) return [...rows];
  return rows
    .map((r, i) => ({ r, i, v: col.sort(r) }))
    .sort((x, y) => compareValues(x.v, y.v, dir) || x.i - y.i)
    .map((x) => x.r);
}

/** Next sort state after a header click. Same column flips; a new column starts at its first direction. */
export function nextSort<T>(cur: SortState, col: Column<T>, sample: T | undefined): SortState {
  if (cur.key === col.key) return { key: col.key, dir: cur.dir === "asc" ? "desc" : "asc" };
  const v = sample === undefined ? undefined : col.sort(sample);
  return { key: col.key, dir: col.firstDir ?? (typeof v === "number" ? "desc" : "asc") };
}

export interface SortableTableProps<T> {
  rows: readonly T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initialSort?: SortState;
  /** Row click opens a drill-in (or follows a deep link). */
  onRowOpen?: (row: T) => void;
  selectedKey?: string | null;
  caption: string;
  testId?: string;
  /** Show the first N rows of the current sort, with a note saying how many exist. */
  max?: number;
  emptyText?: string;
}

export function SortableTable<T>({ rows, columns, rowKey, initialSort, onRowOpen, selectedKey, caption, testId, max, emptyText }: SortableTableProps<T>) {
  const [sort, setSort] = useState<SortState>(initialSort ?? { key: columns[0]?.key ?? "", dir: "asc" });
  const sorted = useMemo(() => sortRows(rows, columns.find((c) => c.key === sort.key), sort.dir), [rows, columns, sort]);
  const shown = max ? sorted.slice(0, max) : sorted;
  return (
    <div className="kit-table-wrap" data-testid={testId}>
      <table className="kit-table">
        <caption className="kit-visually-hidden">{caption}</caption>
        <colgroup>{columns.map((c) => <col key={c.key} style={c.width ? { width: c.width } : undefined} />)}</colgroup>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort.key === c.key;
              return (
                <th key={c.key} scope="col" className={c.align === "right" ? "is-num" : undefined}
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" className="kit-th" onClick={() => setSort((s) => nextSort(s, c, rows[0]))} data-testid={`sort-${c.key}`}>
                    {c.label}
                    <span className={`kit-sort${active ? ` is-${sort.dir}` : ""}`} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} className={`${onRowOpen ? "is-click" : ""}${selectedKey === k ? " is-sel" : ""}`}
                tabIndex={onRowOpen ? 0 : undefined}
                aria-selected={onRowOpen ? selectedKey === k : undefined}
                onClick={onRowOpen ? () => onRowOpen(r) : undefined}
                onKeyDown={onRowOpen ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRowOpen(r); } } : undefined}
                data-testid={testId ? `${testId}-row` : undefined}>
                {columns.map((c) => <td key={c.key} className={c.align === "right" ? "is-num" : undefined}>{c.render(r)}</td>)}
              </tr>
            );
          })}
          {!shown.length && <tr><td colSpan={columns.length} className="kit-empty">{emptyText ?? "No rows match the current filter."}</td></tr>}
        </tbody>
      </table>
      {max && sorted.length > max ? <p className="kit-more">Showing the first {max} of {sorted.length} rows by the current sort.</p> : null}
    </div>
  );
}
