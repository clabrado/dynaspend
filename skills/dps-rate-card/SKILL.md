---
name: dps-rate-card
description: >-
  Fetch a customer's CONTRACTED Dynatrace Platform Subscription (DPS) rate card and save it as JSON, ready to upload
  into a tool (DynaSpend settings included). Finds the account in Salesforce, locates the fully executed DPS Order
  Form PDF attached to the DPS order (and amendments in the same term), parses its "Product Rate Card" appendix, and
  writes per-capability unit prices, unit of measure, per-unit rate, commit and term. Also lists capabilities on the
  subscription that no attached order form prices. Triggers: "/dps-rate-card", "fetch the rate card for <customer>",
  "get <customer>'s DPS rates", "what are <customer>'s contracted rates", "rate card json for <customer>".
argument-hint: "<customer name> [--account-id 001...] [--out path.json]"
---

# /dps-rate-card: a customer's contracted DPS rates as JSON

Living reference: `dps-rate-card.md` next to this file (read its Current Status first).

## Why this path

The per-unit contracted rates are **not** on Salesforce Order lines (DPS capability lines carry $0; consumption-schedule
objects are not readable with a normal SE profile). They are in **Appendix A: Product Rate Card** of the signed Order
Form PDF, which Order Management attaches to the DPS Order in Salesforce Files. SharePoint RFP "list pricing" docs are
the public list price, not the contract. Do not use them as the customer's rate card.

## Requirements

- Salesforce CLI `sf` logged in to the Dynatrace org (alias `dynatrace-sf`, or set `SF_ORG` / pass `--org`).
  Check with `mcp__salesforce-auth__token_status`. If it is expired, call `mcp__salesforce-auth__browser_login`. Do not ask the user to log in.
- `pdftotext` (poppler) and `curl` on PATH.

## Run

```bash
python3 -I <skill-dir>/fetch_rate_card.py "<customer name>"            # writes ~/Downloads/<account-slug>-rate-card.json
python3 -I <skill-dir>/fetch_rate_card.py x --account-id 001XXXXXXXXXXXXXXX --out ./rates.json
```

`<skill-dir>` is the folder that holds this file (installed copy: `~/.claude/skills/dps-rate-card`).

Exit codes: `0` written · `1` error (message says what is missing) · `2` several accounts match. Show the user the
printed list and ask which one (AskUserQuestion), then re-run with `--account-id`.

## What it does

1. Account: `Name LIKE '%<name>%'`, preferring `Type = 'Customer'`. SOQL literals are escaped.
2. DPS base order: newest `Activated` Order of `Type = 'New'` with product code `DPSSaaS-SN`. Its dates are the term.
3. All activated orders with the same end date (base plus amendments), oldest first. Every PDF in their Salesforce Files is
   downloaded to a temp dir (deleted after the run) through the REST API (`ContentVersion/VersionData`) with curl. The token
   goes in through stdin, never argv. Never use `sf api request` for binaries: it corrupts PDFs.
4. `pdftotext -layout`, NFKC-normalised (fixes ﬂ/ﬁ ligatures), then the Appendix A rows are parsed
   (`Capability | Per N <unit> | <CUR> <price>`; wrapped names are re-joined). A later order form's row overrides an
   earlier one. Every file used is listed in `sources`.
5. Order lines in the term that no rate card prices go into `entitled_without_rate_in_order_form`.

## Output (JSON)

```jsonc
{
  "customer": "...", "salesforce_account_id": "001...", "generated": "YYYY-MM-DD", "currency": "USD",
  "contract_term": {"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}, "minimum_annual_commitment": 0.0,
  "sources": [{"file": "...", "order": "000...", "order_type": "New|Amendment", "order_effective": "...", "rate_rows": 30}],
  "rates": [{"category": "Host Monitoring", "capability": "Full-Stack Monitoring - SaaS", "unit_quantity": 100000,
             "unit_of_measure": "memory-gibibyte-hours", "price_per_block": 0.0, "price_per_unit": 0.0, "source_file": "..."}],
  "entitled_without_rate_in_order_form": ["..."],
  "dynaspend": {"commitAmount": 0.0, "currency": "USD", "termStart": "...", "termEnd": "...",
                "rates": {"Full-Stack Monitoring": 0.0}, "example": false, "setupDone": true}
}
```

`dynaspend` follows the DynaSpend settings shape (`ui/app/data/settings.ts`, key `dynaspend.settings.v1`). Rate keys are
the DynaSpend billing type names (no " - SaaS", no " with Insights"). `parseSettings()` ignores keys it does not know.

## After the run

- Open the file only if asked (`open -a "Visual Studio Code" <path>` for VS Code).
- Report: the file path, number of rates, commit and term, the source order forms, and the unpriced capabilities. For those,
  point the user to the AE or Order Management, since their amendment order forms are not in Salesforce Files.
- If `sources` has more than one file with rate rows, say which file won for which rows. For example, a partner/reseller
  order form can override the direct one, and the user should confirm that is the rate they want.
- The JSON holds customer pricing. Treat it as confidential. Never commit it to a repo or paste it in a public channel.
