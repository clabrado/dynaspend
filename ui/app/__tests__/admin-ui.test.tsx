// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EMPTY_FILTER, type SpendFilter } from "../data/filter";
import { FilterBar } from "../ui/FilterBar";
import { TableTools } from "../ui/TableTools";
import { EntityName, AppName } from "../ui/EntityName";
import * as exp from "../data/export";

afterEach(cleanup);

describe("FilterBar", () => {
  it("sets each filter and clears them all in one click", () => {
    function Harness() {
      const [filter, setFilter] = useState<SpendFilter>(EMPTY_FILTER);
      return <FilterBar filter={filter} onChange={setFilter} options={{ costcenters: ["team-x", "team-z"], products: ["prod-y"], capabilities: ["Full-Stack Monitoring"], hostgroups: ["g1"], clusters: ["c1"] }} />;
    }
    render(<Harness />);
    expect(screen.queryByTestId("filter-clear")).toBeNull();
    fireEvent.change(screen.getByTestId("filter-costcenter"), { target: { value: "team-z" } });
    fireEvent.change(screen.getByTestId("filter-q"), { target: { value: "alpha" } });
    expect(screen.getByTestId("filter-costcenter")).toHaveProperty("value", "team-z");
    fireEvent.click(screen.getByTestId("filter-clear"));
    expect(screen.getByTestId("filter-costcenter")).toHaveProperty("value", "");
    expect(screen.getByTestId("filter-q")).toHaveProperty("value", "");
    expect(screen.queryByTestId("filter-clear")).toBeNull();
  });
});

describe("TableTools", () => {
  it("quick-filters rows, clears the quick filter, and exports the visible rows with the period note", () => {
    const spy = vi.spyOn(exp, "downloadText").mockImplementation(() => undefined);
    const rows = [{ name: "alpha", cost: 10 }, { name: "beta", cost: 5 }];
    render(
      <TableTools title="Entities" periodLabel="1 week" from="2026-11-25T22:00:00Z" to="2026-12-02T22:00:00Z"
        columns={[{ key: "name", label: "Entity", value: (r) => r.name }, { key: "cost", label: "Est. cost", value: (r) => r.cost }]}
        rows={rows} filename="dynaspend-entities.csv">
        {(visible) => <ul>{visible.map((r) => <li key={r.name}>{r.name}</li>)}</ul>}
      </TableTools>,
    );
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByText("beta")).toBeTruthy();
    fireEvent.change(screen.getByTestId("table-quick-filter"), { target: { value: "alp" } });
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.queryByText("beta")).toBeNull();
    fireEvent.click(screen.getByTestId("table-export"));
    expect(spy).toHaveBeenCalledTimes(1);
    const [filename, text] = spy.mock.calls[0] as [string, string];
    expect(filename).toBe("dynaspend-entities.csv");
    expect(text).toMatch(/# Entities/);
    expect(text).toMatch(/Period: 1 week/);
    expect(text).toMatch(/list-price estimates/);
    expect(text).toMatch(/Entity,Est. cost/);
    expect(text).toMatch(/alpha,10/);
    expect(text).not.toMatch(/beta/);
    fireEvent.click(screen.getByTestId("table-quick-clear"));
    expect(screen.getByText("beta")).toBeTruthy();
    spy.mockRestore();
  });
});

describe("entity click-through", () => {
  it("renders a host name as a Dynatrace link slot (disabled outside AppEngine)", () => {
    render(<EntityName type="HOST" id="HOST-AAAAAAAAAAAAAAAA" name="alpha" />);
    const el = screen.getByTestId("entity-link-HOST-AAAAAAAAAAAAAAAA-na");
    expect(el.textContent).toContain("alpha");
    expect(el.getAttribute("href")).toBeNull();
  });
  it("renders a Dynatrace app id as a link slot", () => {
    render(<AppName id="dynatrace.notebooks" />);
    expect(screen.getByTestId("entity-link-dynatrace.notebooks-na").textContent).toContain("dynatrace.notebooks");
  });
});
