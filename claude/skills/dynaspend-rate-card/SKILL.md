---
name: dynaspend-rate-card
description: Apply, preview, verify or remove a customer rate card (.json) in the DynaSpend app (my.dynaspend) on a Dynatrace tenant, as a deployment. Use when asked to "apply the rate card", "load the customer rate card into DynaSpend", "switch DynaSpend to contract rates", "revert DynaSpend to list prices". Default tenant is fhv.
---

# dynaspend-rate-card

Puts a customer rate card into the DynaSpend app's store on a tenant, so every dollar figure uses the contract rate instead of the public list price. The agent (you) does the mapping reasoning. There is no Dynatrace Assist call in this skill. The app's upload panel uses Assist; this skill does not.

## Rules (read first)

- **Default tenant is `fhv`** (the current dtctl context). Never change the dtctl context.
- **Ask Chris before any non-fhv tenant.** The script refuses unless you pass `--context <name> --approved-by-chris`, and you pass that flag only after Chris said yes for that tenant in this conversation.
- **Never read or print token or secret files.** Everything goes through `dtctl`, which holds its own credentials.
- **Never run `dtctl restore`** (its `--dry-run` actually restores). **Never use `dtctl -v`, `-vv` or `--debug`** (they print auth headers).
- Keep the customer card, `seen.json` and `mapping.json` **outside any git repo**. Prices are customer-confidential: do not paste them into commits, tickets, reports or chat.
- Dry run is the default. Nothing is stored until you pass `--apply`.

## Card format

**Two shapes are accepted and normalized to one.** (1) The order form shape below. (2) The output of the `dps-rate-card` pull skill, used directly with no conversion (`examples/acme-bourbon-dps.json`, synthetic): it has `sources[{file, order, order_type, order_effective, rate_rows}]` instead of a `source` string (the skill derives `source` as "Order Form <file> (order <n>, <type>, effective <date>)", joined with "; "), `salesforce_account_id`, `generated`, `rates[].source_file`, `entitled_without_rate_in_order_form` as a plain array of billing type names, and a `dynaspend{}` settings block. The `dynaspend` block is informational: it is never used for the math, and a warning is printed if its commit, currency or term disagree with the card. At least one of `source` / `sources` is required. Other unknown fields are warnings, not errors.

The contract is the structure in `examples/acme-bourbon.json` (synthetic): `customer`, `source`, `currency`, `contract_term{start,end}`, `minimum_annual_commitment`, `pricing_note`, `rates[{category, capability, unit_quantity, unit_of_measure, price_per_block, price_per_unit}]`, optional `entitled_without_rate_in_order_form{note, capabilities[]}`. JSON Schema: `ratecard.schema.json`. The validator also checks `price_per_unit ≈ price_per_block / unit_quantity` (0.5 %), ISO dates with start before end, non-negative prices, and no duplicate capabilities. Errors are addressed like `rates[3].price_per_unit: expected number`.

**Null term, null category, null commit (the `dps-rate-card` text-paste mode writes these; `examples/acme-bourbon-text-paste.json`, synthetic).** `contract_term` may be missing, `null`, or `{start: null, end: null}`; `rates[].category` may be `null` or missing (treated as empty); `minimum_annual_commitment` may be `null` or missing. All three validate. Giving exactly one term bound is an error (`contract_term: only start is given: give both start and end, or neither (null)`). What the app does: with no term the commit forecast uses the calendar year, and the Rate card tab and the commit meter say "The rate card has no contract term; the commit forecast uses the calendar year."; with no commit the commit comes from Settings, and both places say so. Prices map as usual.

**Mapping guard.** In the app, Assist suggestions are dropped in code when confidence is below 60 %, the card unit does not match the billing unit, the operation (Ingest & Process / Retain / Query) differs, a Classic line points at a non-Classic capability, or the target is already mapped by another line. `preview` prints a `SUSPECT:` line for any agent or manual mapping that breaks the same rules. Prefer no mapping to a guess.

## Run it

`S=<this skill dir>/scripts/dynaspend-rate-card.mjs` (Node 20+; self-contained, same validator and matcher as the app). Put the card in its own folder, for example `~/agent-tools/ratecards/<customer>/card.json`; the script writes `seen.json` and `mapping.json` next to it.

1. **Validate:** `node $S validate card.json`. Stop on any error and report the line-addressed messages.
2. **Seen capabilities and units from the tenant:** `node $S seen card.json` (DQL over BILLING_USAGE_EVENT, last 365 days, through `dtctl query`). Writes `seen.json`.
3. **Map:** `node $S map card.json`. It matches exact and normalized names ("- SaaS", "with Insights", "&" vs "and", case, punctuation) and writes `mapping.json`. It prints the lines it could not place.
4. **Reason about the rest yourself.** For each unplaced line, open `mapping.json`, read `candidates` (billing event types with the unit the app uses), and decide:
   - Pick a `billing_type` only when the card line and the billing capability are the same thing **and the units agree** (GiB vs GiB-days vs GiB scanned vs data points vs invocations are different). Set `"method": "agent"` and a one-sentence `"rationale"`.
   - If nothing fits, leave `billing_type` as `null`. Those lines stay at list price. Do not force a match; a wrong mapping prices real usage at the wrong rate.
   - Never map two card lines to one billing type. Never invent a billing type name; it must be in `candidates` or `seen.json`.
5. **Preview (read only):** `node $S preview card.json`. Shows every line (status applied / unmapped / unit-mismatch / conflict), the entitled-without-rate capabilities, the effective commit and contract year, and the diff against what is stored now. Fix `mapping.json` until there is no conflict or unit mismatch.
6. **Dry run, then apply:** `node $S apply card.json` (dry run), then `node $S apply card.json --apply`. It stores the card through the app function (see below), reads it back, checks it is identical, then recomputes one known total.
7. **Verify any time:** `node $S verify` reads the stored card back and recomputes the largest contract-rate capability for the last full UTC day, with the card and at list price, and prints both.
8. **Remove / revert to list prices:** `node $S remove` (dry run) then `node $S remove --apply`. Confirm the read-back says no card is stored.

What the app does with it: contract price replaces list price for each mapped capability; unmapped usage falls back to list price and is flagged "List price, not on rate card"; entitled-without-rate capabilities are flagged "Entitled, rate not in order form" (also list price); the commit forecast uses `minimum_annual_commitment` for the current contract year; labels say "contract rate".

## How the card is stored

Cross-user **app state**, key `dynaspend.ratecard.v1`, per environment (it lives on the tenant, not in the bundle or the repo). The Dynatrace state API needs a `Dt-App-Context` header that neither `dtctl` nor the ad-hoc JavaScript runtime may send, so the app ships a small app function, `my.dynaspend/rate-card` (`api/rate-card.function.ts`), that reads and writes that key inside the app. The skill calls it with `dtctl exec function my.dynaspend/rate-card --method POST --data <file>`. The app must be deployed at 1.3.0 or later on the tenant. If the function is missing (older app), the script says so; deploy the app first (`npx dt-app deploy` from the DynaSpend repo, only after Chris says so for that tenant).

## Verification output to quote

Quote the `read back:` and `recompute` lines. Do not quote prices from the card file.
