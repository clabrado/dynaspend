/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
import { describe, expect, it } from "vitest";
import acme from "./fixtures/acme-bourbon.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatIssue, isIsoDate, validateRateCardText, validateRateCardValue } from "../data/rateCard";

const clone = (): Record<string, any> => JSON.parse(JSON.stringify(acme));  
const errs = (v: unknown) => validateRateCardValue(v).errors.map(formatIssue);

describe("rate card validator", () => {
  it("accepts the Acme Bourbon card: 30 rates, 8 entitled without a rate, no warnings", () => {
    const r = validateRateCardValue(acme);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.card?.customer).toBe("Acme Bourbon");
    expect(r.card?.rates).toHaveLength(30);
    expect(r.card?.entitled_without_rate_in_order_form?.capabilities).toHaveLength(8);
    expect(r.card?.minimum_annual_commitment).toBe(362500);
    expect(r.warnings).toEqual([]);
  });
  it("allows a zero price when block and unit are both zero", () => {
    expect(validateRateCardValue(acme).card?.rates.find((l) => l.capability === "Metrics - Query - SaaS")?.price_per_unit).toBe(0);
  });
  it("addresses an error by line and field", () => {
    const c = clone(); c.rates[3].price_per_unit = "x";
    expect(errs(c)).toContain("rates[3].price_per_unit: expected number");
  });
  it("reports every error class", () => {
    const cases: [(c: Record<string, any>) => void, string][] = [  
      [(c) => { delete c.customer; }, "customer: required"],
      [(c) => { c.source = 5; }, "source: expected string"],
      [(c) => { c.currency = "usd"; }, "currency: expected a 3-letter upper-case currency code, for example USD"],
      [(c) => { delete c.contract_term; }, "contract_term: required"],
      [(c) => { c.contract_term.start = "2026-02-31"; }, "contract_term.start: expected a real ISO date (YYYY-MM-DD)"],
      [(c) => { c.contract_term.end = c.contract_term.start; }, "contract_term.end: must be after contract_term.start"],
      [(c) => { c.minimum_annual_commitment = -1; }, "minimum_annual_commitment: must be 0 or more"],
      [(c) => { c.minimum_annual_commitment = "1"; }, "minimum_annual_commitment: expected number"],
      [(c) => { c.rates = {}; }, "rates: expected array"],
      [(c) => { c.rates = []; }, "rates: must contain at least one rate"],
      [(c) => { c.rates[0] = 5; }, "rates[0]: expected object"],
      [(c) => { delete c.rates[1].unit_of_measure; }, "rates[1].unit_of_measure: required"],
      [(c) => { c.rates[2].unit_quantity = 0; }, "rates[2].unit_quantity: must be greater than 0"],
      [(c) => { c.rates[2].price_per_block = -5; }, "rates[2].price_per_block: must be 0 or more"],
      [(c) => { c.rates[4].capability = c.rates[0].capability; }, "rates[4].capability: duplicate of rates[0].capability"],
      [(c) => { c.rates[5].capability = c.rates[0].capability.toUpperCase(); }, "rates[5].capability: duplicate of rates[0].capability"],
      [(c) => { c.entitled_without_rate_in_order_form.capabilities = "x"; }, "entitled_without_rate_in_order_form.capabilities: expected array of strings"],
      [(c) => { c.entitled_without_rate_in_order_form.capabilities.push(c.rates[0].capability); }, "entitled_without_rate_in_order_form.capabilities[8]: also has a rate at rates[0]"],
    ];
    for (const [mutate, want] of cases) { const c = clone(); mutate(c); expect(errs(c), want).toContain(want); }
  });
  it("checks price_per_unit against price_per_block / unit_quantity within 0.5 percent", () => {
    const c = clone();
    c.rates[0].price_per_unit = c.rates[0].price_per_block / c.rates[0].unit_quantity * 1.004;
    expect(validateRateCardValue(c).ok).toBe(true);
    c.rates[0].price_per_unit = c.rates[0].price_per_block / c.rates[0].unit_quantity * 1.02;
    expect(errs(c).join("\n")).toMatch(/rates\[0\]\.price_per_unit: does not match price_per_block \/ unit_quantity/);
    const z = clone(); z.rates[15].price_per_unit = 0.1; // block is 0, unit is not
    expect(errs(z).join("\n")).toMatch(/rates\[15\]\.price_per_unit: does not match/);
  });
  it("warns, does not fail, on unknown properties", () => {
    const c = clone(); c.extra = 1; c.rates[0].note = "x";
    const r = validateRateCardValue(c);
    expect(r.ok).toBe(true);
    expect(r.warnings.map(formatIssue)).toEqual(["extra: unknown property, ignored", "rates[0].note: unknown property, ignored"]);
  });
  it("makes the entitled block and the pricing note optional", () => {
    const c = clone(); delete c.entitled_without_rate_in_order_form; delete c.pricing_note;
    expect(validateRateCardValue(c).ok).toBe(true);
  });
  it("rejects non-objects and bad JSON text without throwing", () => {
    expect(errs([])).toEqual(["$: expected a JSON object"]);
    expect(validateRateCardText("{nope").errors[0].message).toMatch(/^not valid JSON/);
    expect(validateRateCardText(JSON.stringify(acme)).ok).toBe(true);
  });
  it("tells real calendar dates apart", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("2027-2-9")).toBe(false);
  });
  it("ships a JSON Schema whose required fields are the ones the validator requires", () => {
    const schema = JSON.parse(readFileSync(join(__dirname, "../../../claude/skills/dynaspend-rate-card/ratecard.schema.json"), "utf8")) as { required: string[]; properties: { rates: { items: { required: string[] } } } };
    for (const k of schema.required) { const c = clone(); delete c[k]; expect(errs(c), k).toContain(`${k}: required`); }
    for (const k of schema.properties.rates.items.required) { const c = clone(); delete c.rates[0][k]; expect(errs(c), k).toContain(`rates[0].${k}: required`); }
  });
});
