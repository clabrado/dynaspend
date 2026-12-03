import { describe, expect, it } from "vitest";
import { chargebackCsv, chargebackMarkdown, csvEscape, csvWithNote, toCsv, type ChargebackSummary } from "../data/export";

const summary = (): ChargebackSummary => ({
  costcenter: "trading-apps-cc2210",
  periodLabel: "1 week",
  from: "2026-11-25T22:00:00Z",
  to: "2026-12-02T22:00:00Z",
  currency: "USD",
  spend: 120.5,
  share: 0.4,
  periodTotal: 301.25,
  products: [{ name: "easytrade", spend: 80 }],
  hosts: [{ name: "alpha", id: "HOST-AAAAAAAAAAAAAAAA", spend: 120.5 }],
  capabilities: [{ name: "Full-Stack Monitoring", spend: 120.5 }],
});

describe("CSV export", () => {
  it("escapes quotes, commas and newlines", () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("a\nb")).toBe('"a\nb"');
    expect(csvEscape(12.5)).toBe("12.5");
    expect(csvEscape(null)).toBe("");
  });
  it("builds a table and prefixes the period and list-price note", () => {
    const body = toCsv(["Name", "Spend"], [["alpha", 10], ["beta,x", 2]]);
    expect(body).toBe("Name,Spend\nalpha,10\n\"beta,x\",2\n");
    const file = csvWithNote("Chargeback ledger", "1 week", "2026-11-25T22:00:00Z", "2026-12-02T22:00:00Z", body);
    expect(file).toMatch(/^# Chargeback ledger\n# Period: 1 week \(2026-11-25T22:00:00Z to 2026-12-02T22:00:00Z UTC\)\n# Amounts are list-price estimates from the public Dynatrace rate card, not a contract or invoice.\nName,Spend\n/);
  });
  it("writes a chargeback summary as CSV and markdown with the same header note", () => {
    const csv = chargebackCsv(summary());
    expect(csv).toMatch(/# DynaSpend chargeback · trading-apps-cc2210/);
    expect(csv).toMatch(/list-price estimates/);
    expect(csv).toMatch(/Host,alpha,HOST-AAAAAAAAAAAAAAAA,120.5/);
    expect(csv).toMatch(/Product,easytrade,,80,/);
    const md = chargebackMarkdown(summary());
    expect(md).toMatch(/^# Chargeback summary: trading-apps-cc2210/);
    expect(md).toMatch(/Spend: \$120.50 \(40.0% of \$301.25 this period\)/);
    expect(md).toMatch(/\| alpha \| \$120.50 \|/);
    expect(md).toMatch(/list-price estimates/);
  });
});
