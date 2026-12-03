// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { termWindow } from "../data/view";
import { bucketDays } from "../ui/charts";
import { meterGeometry } from "../ui/CommitMeter";
import { computeForecast } from "../data/forecast";
import { defaultSettings, type Settings } from "../data/settings";
import { Setup } from "../pages/Setup";
import { AllowlistBanner } from "../pages/AllowlistBanner";
import { DtLink } from "../ui/DtLink";

afterEach(cleanup);

describe("term window", () => {
  const now = new Date("2026-12-02T12:30:00Z");
  it("runs from the term start, or the first billing event when later", () => {
    expect(termWindow("2026-10-01", now, null)).toEqual({ from: "2026-10-01T00:00:00Z", to: "2026-12-02T12:00:00Z" });
    expect(termWindow("2026-10-01", now, new Date("2026-10-04T19:45:00Z"))!.from).toBe("2026-10-04T19:00:00Z");
  });
  it("is null before the term starts", () => { expect(termWindow("2027-01-01", now, null)).toBeNull(); });
});

describe("charts and meter", () => {
  it("buckets long windows into at most 60 bars", () => {
    const days = Array.from({ length: 365 }, (_, i) => ({ day: `d${i}`, cost: 1, byCapability: {} }));
    const bars = bucketDays(days);
    expect(bars.length).toBeLessThanOrEqual(60);
    expect(bars.reduce((s, b) => s + b.value, 0)).toBe(365);
    expect(bucketDays([])).toEqual([]);
  });
  it("keeps commit, consumed and projection on one scale", () => {
    const f = computeForecast({ settings: { ...defaultSettings(new Date("2026-12-02T00:00:00Z")), commitAmount: 1000 }, now: new Date("2026-12-02T00:00:00Z"), measuredSpend: 400, runRate7: 10, runRatePeriod: null, dataStart: null })!;
    const g = meterGeometry(f);
    expect(g.commit).toBeLessThan(100);
    expect(g.consumed).toBeLessThan(g.commit);
    expect(g.scaleMax).toBeGreaterThanOrEqual(f.commit * 1.2);
  });
});

describe("Setup", () => {
  it("blocks saving invalid values and saves valid ones as real, non-example settings", () => {
    const saved: Settings[] = [];
    render(<Setup initial={defaultSettings()} onSave={(s) => { saved.push(s); return Promise.resolve(); }} onUseExample={() => undefined} />);
    fireEvent.change(screen.getByLabelText("Commit amount"), { target: { value: "0" } });
    expect(screen.getByTestId("setup-save").hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Commit amount"), { target: { value: "50000" } });
    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "eur" } });
    fireEvent.click(screen.getByTestId("setup-save"));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ commitAmount: 50000, currency: "EUR", example: false, setupDone: true });
  });
});

describe("AllowlistBanner", () => {
  const need = { costcenters: ["cc-a"], products: ["p-a"], listedCostcenters: [], listedProducts: [], spend: 12.5, unnamedSpend: 0, anyNotAllowlisted: true };
  it("renders nothing without not-allowlisted spend", () => {
    const { container } = render(<AllowlistBanner need={{ ...need, anyNotAllowlisted: false }} currency="USD" />);
    expect(container.textContent).toBe("");
  });
  it("shows the JSON in the page and survives a blocked clipboard", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) }, configurable: true });
    render(<AllowlistBanner need={need} currency="USD" />);
    expect(JSON.parse(screen.getByTestId("allowlist-json").textContent)).toEqual({ costcenters: { values: [{ key: "cc-a" }] }, products: { values: [{ key: "p-a" }] } });
    expect(screen.getByTestId("allowlist-banner").textContent).toMatch(/not retagged/);
    expect(screen.getByTestId("allowlist-banner").textContent).toMatch(/may still need to be added/);
    fireEvent.click(screen.getByText(/Names and JSON/));
    expect(screen.getByTestId("allowlist-json")).toBeTruthy();
    fireEvent.click(screen.getByTestId("allowlist-copy"));
    expect(await screen.findByText(/blocked the clipboard/)).toBeTruthy();
  });
  it("says so when no entity carries a value", () => {
    render(<AllowlistBanner need={{ ...need, costcenters: [], products: [] }} currency="USD" />);
    expect(screen.getByTestId("allowlist-banner").textContent).toMatch(/No entity carries a value/);
  });
});

describe("DtLink", () => {
  it("renders a disabled label, never a dead link, when there is no href", () => {
    render(<DtLink href={null} testId="x">Open</DtLink>);
    expect(screen.getByTestId("x-na").getAttribute("href")).toBeNull();
    cleanup();
    render(<DtLink href="https://example.invalid/" testId="y">Open</DtLink>);
    const a = screen.getByTestId("y");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a.getAttribute("target")).toBe("_blank");
  });
});
