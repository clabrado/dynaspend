# dps-rate-card: Living Reference

**Purpose:** runbook and context for the `/dps-rate-card` skill (`fetch_rate_card.py`). Update after every fix or new finding.

---

## Current Status

> **Working, 2026-12-04.** Tested on three DPS customers in the Dynatrace Salesforce org:
> - Customer A: 30 rates. They match a hand-built rate card exactly (all 30 capabilities, all prices).
> - Customer B: 45 rates from two order forms, one of them a partner order form.
> - Customer C: 29 rates.
>
> No wrapped-name or missing-category rows. Error paths checked: no match (exit 1) and several matches (exit 2 with an Id list).
> Not yet tested: customers whose order form is not attached to the Order (for example, only on the Opportunity or Contract), and non-USD order forms.

## What it is

A one-shot CLI plus skill. It turns "fetch the rate card for <customer>" into a JSON file you can upload into a tool, including a
block that DynaSpend reads directly.

## Design

- Source of truth: the "Product Rate Card" appendix of the fully executed Order Form PDF in Salesforce Files on the DPS Order.
- Salesforce access goes through REST, using the token from `sf org display` (held in memory). PDFs are fetched with curl, with the
  token passed through stdin.
- Parsing: `pdftotext -layout`, then NFKC, then regex rows. A category is the text line before each `Capability | Unit of Measure | Unit Price` header.

## Data sources tried (and why not)

| Source | Result |
|---|---|
| SharePoint / Outlook search | Only RFP list-price templates. Not contract rates. |
| `OrderItem` UnitPrice / ListPrice | DPS capability lines are $0. `SBQQ__QuotedListPrice__c` is CPQ annual placeholders, not unit rates. |
| `SBQQ__Quote__c`, `SBQQ__OrderItemConsumptionSchedule__c` | "sObject type not supported" for an SE profile. |
| `ContentDocumentLink` on the Order, then the PDF | **Works.** |

## Gotchas

- `sf api request rest` returns binaries as text, which corrupts PDFs. Use curl to `ContentVersion/{id}/VersionData`.
- `sf ... --json` output can contain control characters. Parse with `json.loads(strict=False)` and `FORCE_COLOR=0`.
- PDF text has ligatures ("Workﬂow"). Normalise with NFKC before matching names.
- Salesforce product names differ from rate-card names: "Standard Function Calls" = "AppEngine Functions - Small".
- "Digital Experience Monitoring - SaaS - With Insights" is a bundle line, not a priced capability.
- Some PDFs on an order are not order forms (for example, vendor POs). They produce 0 rows and are listed in `sources`.

## Usage

See SKILL.md. `python3 -I fetch_rate_card.py "<name>" [--account-id] [--out] [--org]`.

## Open items

- Look for order forms on the Opportunity / Contract when the Order has none.
- Report non-USD currency explicitly in the DynaSpend block (`currency` is already taken from the PDF).
- Optional: an import button in DynaSpend Settings that takes this JSON.

## Changelog

- 2026-12-04: v1. Account match, DPS order discovery, multi-PDF merge, DynaSpend settings block, unpriced-capability list.
