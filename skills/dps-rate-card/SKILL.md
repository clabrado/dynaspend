---
name: dps-rate-card
description: >-
  Fetch a customer's CONTRACTED Dynatrace Platform Subscription (DPS) rate card and save it as JSON, ready to upload
  into a tool (DynaSpend settings included). Finds the account in Salesforce, locates the fully executed DPS Order
  Form PDF attached to the DPS order (and amendments in the same term), parses its "Product Rate Card" appendix, and
  writes per-capability unit prices, unit of measure, per-unit rate, commit and term. Also lists capabilities on the
  subscription that no attached order form prices. Triggers: "/dps-rate-card", "fetch the rate card for <customer>",
  "get <customer>'s DPS rates", "what are <customer>'s contracted rates", "rate card json for <customer>". With no input it asks:
  type a file path, or fetch from Salesforce (then asks for the customer name).
argument-hint: "[<path> | <customer name> | pasted rate card]"
---

# /dps-rate-card: a customer's contracted DPS rates as JSON

Living reference: `dps-rate-card.md` next to this file (read its Current Status first).

## Why the Order Form

The per-unit contracted rates are **not** on Salesforce Order lines (DPS capability lines carry $0; consumption-schedule
objects are not readable with a normal SE profile). They are in **Appendix A: Product Rate Card** of the signed Order
Form PDF, which Order Management attaches to the DPS Order in Salesforce Files. SharePoint RFP "list pricing" docs are
the public list price, not the contract. Do not use them as the customer's rate card.

## Step 1: get the input (always first)

Look at what came with the invocation:

| The user gave | Do |
|---|---|
| A file path (PDF Order Form, `.txt`/`.md` paste, or a rate-card `.json`) | Go to **Path mode**. |
| Pasted rate-card text or JSON in the message | Write it to a new file in the session scratchpad (`rate-card-paste.txt` or `.json`), then **Path mode** on that file. |
| A customer name (for example, `/dps-rate-card Acme`) | Go to **Salesforce mode** with that name. |
| **Nothing** | **Ask.** Do not guess and do not search on your own. |

When asking, use AskUserQuestion with one question:

- question: "Where should I get the rate card from?"  header: "Rate card"
- option 1: **Type a file path**: "A signed Order Form PDF, a text file with the rate card, or a rate-card JSON on this machine."
- option 2: **Fetch from Salesforce**: "Find the customer's signed DPS Order Form in Salesforce and read its rate card."

Then:

- **Type a file path:** reply only "Type the full path to the rate card file." and end the turn. Wait for the path.
- **Fetch from Salesforce:** reply only "Type the customer name." and end the turn. Wait for the name.
- If the user picked "Other" and typed text, read it as a path when it looks like one (starts with `/`, `~` or `./`, or
  has a file extension). Otherwise read it as a customer name.

## Path mode

```bash
python3 -I <skill-dir>/fetch_rate_card.py file "<path>" [--customer "<name>"] [--out <path.json>]
```

Accepted: `.pdf` (Order Form; customer, term and commit come from page 1), `.txt`/`.md`/no extension (rate-card rows
like `Full-Stack Monitoring - SaaS   Per 100,000 memory-gibibyte-hours   USD 775.00`; tabs or 2+ spaces between
columns), and `.json` in this skill's own format (re-validated and re-written). Paths with `..` are refused. If a text paste
has no customer name, ask for it and pass `--customer`. If the file is missing, unsupported, or has no rows, show the error
and ask for another path.

## Salesforce mode (Salesforce MCP)

Use the Salesforce MCP for every lookup (`mcp__salesforce__run_soql_query`, `usernameOrAlias: "dynatrace-sf"`, `directory`: the
current working directory). Escape `'` and `\` in the name before putting it in SOQL.

1. Auth: `mcp__salesforce-auth__token_status`. If it reports unauthenticated, call `mcp__salesforce-auth__browser_login`. Never ask the user to log in.
2. Account: `SELECT Id, Name, Type FROM Account WHERE Name LIKE '%<name>%' ORDER BY Name LIMIT 25`. Prefer `Type = 'Customer'`.
   - 0 matches: say so and ask the user to type the name again.
   - 2 to 4 matches: AskUserQuestion with one option per account (label = account name, description = Type and Id).
   - More than 4: show the list and ask the user to type a more exact name.
3. DPS order: `SELECT Order.Id, Order.OrderNumber, Order.EffectiveDate, Order.EndDate FROM OrderItem WHERE Order.AccountId = '<id>'
   AND Product2.ProductCode = 'DPSSaaS-SN' AND Order.Status = 'Activated' AND Order.Type = 'New' ORDER BY Order.EffectiveDate DESC LIMIT 1`.
   None: tell the user the account has no DPS order, and offer Path mode instead.
4. Order forms: list the activated orders with the same `EndDate`, then
   `SELECT ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension FROM ContentDocumentLink WHERE LinkedEntityId IN (<order ids>)`.
   If there is no PDF, say so and offer Path mode instead (the user may have the signed PDF).
5. Read the rate card: run
   ```bash
   python3 -I <skill-dir>/fetch_rate_card.py salesforce --account-id <id> [--out <path.json>]
   ```
   The MCP returns query results only, not file bytes. So the script downloads the PDFs through the Salesforce REST API using
   the logged-in `sf` CLI session, and parses them. The token is kept in memory and passed to curl through stdin.

`<skill-dir>` is the folder holding this file (installed: `~/.claude/skills/dps-rate-card`). Script exit codes: `0` written,
`1` error (the message says what is missing), `2` several accounts match (only with `--name`).

Requirements: `sf` CLI logged in to the org (alias `dynatrace-sf`, or `SF_ORG` / `--org`), `pdftotext` (poppler), `curl`.

## What the script does (Salesforce mode)

1. Finds the DPS base order (newest activated `New` order with `DPSSaaS-SN`). Its dates are the term.
2. Takes every activated order with the same end date (base plus amendments), oldest first, and downloads each PDF in their
   Salesforce Files to a temp dir (deleted after the run) via `ContentVersion/VersionData`. Never use `sf api request` for
   binaries: it corrupts PDFs.
3. Runs `pdftotext -layout` and NFKC-normalises the text (fixes ﬂ/ﬁ ligatures), then parses the Appendix A rows and re-joins
   wrapped names. A later order form's row overrides an earlier one. Every file is listed in `sources`.
4. Puts order lines that no rate card prices in `entitled_without_rate_in_order_form`.

## Output (JSON)

```jsonc
{
  "customer": "...", "salesforce_account_id": "001... | null", "generated": "YYYY-MM-DD", "origin": "salesforce | file", "currency": "USD",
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
