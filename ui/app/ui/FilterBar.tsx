// Global filter bar used across tabs. One row, clear-all in one click.
import React from "react";
import { EMPTY_FILTER, filterActive, type FilterOptions, type SpendFilter } from "../data/filter";

function Select({ label, value, options, onChange, testId }: { label: string; value: string | null; options: readonly string[]; onChange: (v: string | null) => void; testId: string }) {
  return (
    <label className="cb-filter-field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} data-testid={testId} aria-label={label}>
        <option value="">All</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function FilterBar({ filter, options, onChange }: { filter: SpendFilter; options: FilterOptions; onChange: (f: SpendFilter) => void }) {
  const active = filterActive(filter);
  const set = (p: Partial<SpendFilter>) => onChange({ ...filter, ...p });
  return (
    <div className="cb-filters" data-testid="filter-bar" role="search" aria-label="Filter spend">
      <Select label="Cost center" value={filter.costcenter} options={options.costcenters} onChange={(v) => set({ costcenter: v })} testId="filter-costcenter" />
      <Select label="Product" value={filter.product} options={options.products} onChange={(v) => set({ product: v })} testId="filter-product" />
      <Select label="Capability" value={filter.capability} options={options.capabilities} onChange={(v) => set({ capability: v })} testId="filter-capability" />
      <Select label="Host group" value={filter.hostgroup} options={options.hostgroups} onChange={(v) => set({ hostgroup: v })} testId="filter-hostgroup" />
      <Select label="K8s cluster" value={filter.cluster} options={options.clusters} onChange={(v) => set({ cluster: v })} testId="filter-cluster" />
      <label className="cb-filter-field cb-filter-search">
        <span>Search</span>
        <input type="search" value={filter.q} placeholder="Host, product, name…" onChange={(e) => set({ q: e.target.value })} data-testid="filter-q" aria-label="Search" />
      </label>
      {active && <button type="button" className="cb-btn" onClick={() => onChange(EMPTY_FILTER)} data-testid="filter-clear">Clear filters</button>}
    </div>
  );
}
