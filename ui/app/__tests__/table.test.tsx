// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { compareValues, nextSort, SortableTable, sortRows, type Column } from "../ui/SortableTable";

afterEach(cleanup);
interface R { name: string; n: number | null }
const rows: R[] = [{ name: "b", n: 2 }, { name: "a", n: null }, { name: "c", n: 10 }];
const cols: Column<R>[] = [{ key: "name", label: "Name", sort: (r) => r.name, render: (r) => r.name }, { key: "n", label: "N", sort: (r) => r.n, render: (r) => String(r.n ?? ""), align: "right" }];

describe("sorting rules", () => {
  it("sorts numbers numerically and text naturally, empties last in both directions", () => {
    expect(compareValues(2, 10, "asc")).toBeLessThan(0);
    expect(compareValues("a2", "a10", "asc")).toBeLessThan(0);
    expect(compareValues(null, 5, "asc")).toBeGreaterThan(0);
    expect(compareValues(null, 5, "desc")).toBeGreaterThan(0);
    expect(sortRows(rows, cols[1], "asc").map((r) => r.n)).toEqual([2, 10, null]);
    expect(sortRows(rows, cols[1], "desc").map((r) => r.n)).toEqual([10, 2, null]);
  });
  it("is stable and does not mutate", () => {
    const same = [{ name: "x", n: 1 }, { name: "y", n: 1 }];
    expect(sortRows(same, cols[1], "desc").map((r) => r.name)).toEqual(["x", "y"]);
    expect(sortRows(rows, undefined, "asc")).toEqual(rows);
  });
  it("starts numbers descending and text ascending, and flips on a second click", () => {
    expect(nextSort({ key: "name", dir: "asc" }, cols[1], rows[0])).toEqual({ key: "n", dir: "desc" });
    expect(nextSort({ key: "n", dir: "desc" }, cols[0], rows[0])).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "n", dir: "desc" }, cols[1], rows[0])).toEqual({ key: "n", dir: "asc" });
  });
});

describe("SortableTable", () => {
  const body = () => within(screen.getByTestId("t")).getAllByTestId("t-row").map((r) => r.textContent);
  it("every column header is a button with aria-sort that updates on click", () => {
    render(<SortableTable rows={rows} columns={cols} rowKey={(r) => r.name} caption="c" testId="t" initialSort={{ key: "name", dir: "asc" }} />);
    expect(body()).toEqual(["b2", "a", "c10"].sort((x, y) => x.localeCompare(y)));
    const th = screen.getByTestId("sort-n").closest("th")!;
    expect(th.getAttribute("aria-sort")).toBe("none");
    fireEvent.click(screen.getByTestId("sort-n"));
    expect(th.getAttribute("aria-sort")).toBe("descending");
    expect(body()).toEqual(["c10", "b2", "a"]);
    fireEvent.click(screen.getByTestId("sort-n"));
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    expect(screen.getAllByRole("columnheader").every((h) => h.querySelector("button"))).toBe(true);
  });
  it("opens a row with Enter or Space and shows the empty text", () => {
    const open = vi.fn();
    render(<SortableTable rows={rows} columns={cols} rowKey={(r) => r.name} caption="c" testId="t" onRowOpen={open} />);
    const first = screen.getAllByTestId("t-row")[0];
    expect(first.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.keyDown(first, { key: " " });
    expect(open).toHaveBeenCalledTimes(2);
    cleanup();
    render(<SortableTable rows={[]} columns={cols} rowKey={(r) => r.name} caption="c" emptyText="Nothing here" />);
    expect(screen.getByText("Nothing here")).toBeTruthy();
  });
  it("caps the rows shown and says how many exist", () => {
    render(<SortableTable rows={rows} columns={cols} rowKey={(r) => r.name} caption="c" testId="t" max={2} />);
    expect(body()).toHaveLength(2);
    expect(screen.getByText(/first 2 of 3/)).toBeTruthy();
  });
});
