# DynaSpend

A Dynatrace AppEngine app that shows where your Dynatrace Platform Subscription (DPS) money goes, who caused it, and whether you
are on track against your commit. App id `my.dynaspend`. It runs on any tenant: nothing about a specific environment is built in.

## What it does

* **Period picker**: 1 day, 3 days, 1 week, 1 month (30 d), 3 months, 6 months, 1 year. The window is rolling and ends at the last
  full UTC hour. Every query re-runs on change. The start is clamped to the first billing event the tenant has, and the page says so.
* **Discovery first**: the app asks what exists (billing event types, hosts, clusters, first billing event) and then plans queries.
  A "discovery" line shows the counts.
* **Spend by capability**: native units (GiB-hours, sessions, GiB scanned, ...) plus an estimated cost, share, daily trend, and
  query cost by calling Dynatrace app.
* **Chargeback ledger**: charge spend back by cost center (`dt.cost.costcenter`), product (`dt.cost.product`), host group, K8s cluster,
  any `primary_tags.*` tag the hosts carry, or host. Each row says where its value came from (see "Allocation" below). Spend with no
  host (queries, events, RUM, log ingest, metrics and traces ingest) is a separate *Shared platform* pool, with an optional
  proportional split.
* **Commit meter and forecast**: consumed since the term start, trailing 7-day run rate, projected spend at term end,
  Under / At / Over (band is configurable) and the date the commit runs out.
* **Recommendations**: rule-based, each card shows the data that fired it and a "show the DQL" link to Notebooks. Absence of billing
  events is read as "not consumed", never as "not entitled".
* **Entities and drill-in**: sortable host and RUM application table; click for per-capability cost, daily trend, Smartscape
  neighbourhood, and deep links (host, Smartscape, Kubernetes, logs, Notebooks).
* **Rate card (1.3.0)**: upload or paste a customer rate card (.json); the app maps each line to the billing capability it prices
  (exact, normalized, Assist suggestion you confirm, or a dropdown), shows unit compatibility, then applies it. Contract rates replace
  list prices everywhere (Overview, ledger, cost centers, products, entities, forecast, exports, intro); usage with no rate stays at list
  price and is flagged; the minimum annual commitment and contract term drive the commit forecast. Stored per environment as app state,
  never in the bundle. Format: `claude/skills/dynaspend-rate-card/ratecard.schema.json` and `examples/acme-bourbon.json` (synthetic).
  The upload (and the skill) also accept the JSON written by the `dps-rate-card` pull skill directly (`examples/acme-bourbon-dps.json`: `sources[]`, an
  entitled name array, and an informational `dynaspend` block that is ignored for the math). The `dynaspend-rate-card` Claude skill (`claude/skills/dynaspend-rate-card/`) applies a card programmatically with `dtctl`.
* **Settings**: commit, currency, contract dates, prior spend, status band, per-capability rates (reset to list price).
* **Intro**: an odometer rolls up the real spend of the period, the "DynaSpend" wordmark assembles, an ALLOCATED stamp lands.
  Original WebAudio sounds (mute toggle, persisted). Skip button, Esc / Enter, and `prefers-reduced-motion` skips it.
  `?intro=0` opens the app directly.

## Deploy to your tenant

Requires Node 24 and a platform token or SSO login for `dt-app` (see the Dynatrace App Toolkit docs).

```bash
git clone <this repo> dynaspend && cd dynaspend
npm ci
# 1. Point the app at your environment. Either edit the single line in app.config.json:
#      "environmentUrl": "https://<your-env-id>.apps.dynatrace.com"
#    or pass it on the command line (npx dt-app deploy --help lists --environment-url):
npx dt-app deploy --environment-url https://<your-env-id>.apps.dynatrace.com
```

`npm run check` runs typecheck, lint, the unit tests and the colour-contrast check before you deploy.

## Permissions

The app uses its own platform scopes (declared in `app.config.json`, each with a comment). No external token is stored.

| Scope | Used for |
|---|---|
| `storage:system:read` | `dt.system.events`: billing usage events (`BILLING_USAGE_EVENT`) |
| `storage:billing:read` | billing data read |
| `storage:buckets:read` | Grail bucket access for every query |
| `storage:smartscape:read` | `smartscapeNodes` / `smartscapeEdges`: hosts, clusters, neighbourhood |
| `storage:entities:read` | entity reads behind Smartscape nodes |
| `storage:metrics:read` | `dt.billing.*` included-volume metrics (Metrics and Traces ingest deduction) |
| `settings:objects:read` | read ingest enrichment rules to name the rule that sets a value (optional; skipped silently if refused) |
| `state:app-states:read`, `state:app-states:write`, `state:app-states:delete` | save your commit, term and rates (key `dynaspend.settings.v1`) and the customer rate card (key `dynaspend.ratecard.v1`, removed on Remove) |
| `davis-copilot:conversations:execute` | Dynatrace Assist suggests a billing capability for rate card lines that name matching cannot place (names and units only, never prices). Optional |

**Your user** also needs an IAM policy that allows reading billing usage events and Smartscape. If a read is refused the app does not
break: it names the missing scope on the page (a 403 on billing stops the load with an explanation; a 403 on Smartscape,
metrics or settings becomes a warning and the rest keeps working).

## First run

The first time the app opens in an environment with no saved settings, it shows a setup step in place at the top of the page: commit
amount, currency, contract start and end. The values are clearly labelled EXAMPLE until you save your own, and there is a
"Use example values for now" button. Rates start at the public **LIST PRICE** (Dynatrace public rate card, March 2026) and are labelled
"not your contract". Edit them in Settings. Commit and contract dates cannot be read from the platform, which is why you enter them.

## Load a customer's contracted rates

Settings start at list price. To load the rates from a customer's signed Order Form, use the Claude Code skill in
[`skills/dps-rate-card`](skills/dps-rate-card/SKILL.md). It reads the "Product Rate Card" appendix of the fully executed DPS
Order Form (from Salesforce, or from a PDF, pasted text or JSON file you point it at) and writes a JSON file. Its `dynaspend` block has the shape of the app's settings (`commitAmount`,
`termStart`, `termEnd`, `rates` keyed by billing type). The file holds customer pricing: keep it out of this repo.

## Data sources: real versus settings

| Shown | Source |
|---|---|
| Usage in native units, daily trend, entities, query cost by app | **Real**: billing usage events in Grail |
| Hosts, clusters, host groups, tags, cost center/product on entities, neighbourhood | **Real**: Smartscape |
| Which rule sets a value | **Real**: `builtin:ingest.enrichment.config` (if readable) |
| Money amounts | **Estimate**: native usage times your rate table (default LIST PRICE) |
| Commit, term, currency, prior spend, band | **Settings** you enter (EXAMPLE until saved) |
| Forecast | **Computed** from the two rows above |

Metrics and Traces ingest use the official included-volume deduction (14-day windows; longer periods are split and summed).
Billing events arrive up to about 80 minutes late (Metrics up to about 4 hours), so the newest hours can be low.

## Allocation

Cost center and product are the primary Grail fields `dt.cost.costcenter` and `dt.cost.product`. They are separate switches and are
never combined. For one row the value is resolved in this order:

1. **Billed**: the billing event carries a real, allow-listed value.
2. **Entity (pending allow list)**: the billed value is `not-allowlisted` (or missing) and the event has a host. The host's own
   `dt.cost.*` value from Smartscape is used.
3. **Not allow-listed** / **Unassigned**: shown as separate rows, with a hint. Nothing is hidden.

When any spend is billed as `not-allowlisted`, a compact banner explains that this is historical usage. If a name has not yet
appeared as a billed key, the banner offers the JSON to add it. Names that already appear as billed keys on later events are
not suggested for adding again.

**Allow lists and host tags are not retroactive.** Already-written `BILLING_USAGE_EVENT` records keep the `dt.cost.*` values they
were stored with; they are not rewritten when a name is later added to the allow list or a host is later tagged. Account Management
cost reports are generated daily from those stored values and do not recompute history after an allow-list change. Events that
are first written later (for example Metrics ingest, which can land hours after the usage window) are stamped at write time, so
they can carry a real key even when the usage window started before the change.

If no cost center is found anywhere, the ledger falls back automatically: host group, then K8s cluster, then the first discovered
tag, then host. The page says which dimension is used and why. Kubernetes namespace is not offered, because billing events and host
nodes carry no namespace.

### Setting up cost allocation (optional guide)

1. Decide the names. Put them on the **allow lists** (Account Management > Subscription > Cost management > Cost allocation), or send them
   to the account API `POST /v1/accounts/{accountUuid}/settings/costcenters` and `/products` with an OAuth client that has
   `account-uac-write`.
2. Get the values onto the usage: **host properties** (OneAgent `--set-host-property`), **ingest enrichment**
   (`builtin:ingest.enrichment.config`), **OpenPipeline** cost allocation, or K8s namespace mapping.
3. Wait for new billing events. Earlier events keep their old values (not retroactive; see above).

## Seeding tool (demo data only, not part of the app)

`scripts/seed-cost-allocation/seed.py` creates demo cost-allocation enrichment rules on a tenant so an empty environment has
something to show. It is **not** used at runtime. It is parameterised by the `dtctl` context and a rules file
(`examples/template.json`), validates only by default, and writes a rollback script when you pass `--apply`. Read `seed.py --help` first; it changes tenant settings when applied.

## Development

```bash
npm ci
npm run check        # typecheck + lint + tests + contrast
npm run emit-dql -- out/1w 1w        # write the exact DQL the app builds for a period
npm run verify-live -- 1w            # run that DQL against the dtctl context and print totals (read-only)
npx dt-app build
```

Layout: `ui/app/data` (pure logic: period math, DQL builders, rates, allocation, forecast, recommendations), `ui/app/pages` and `ui/app/ui`
(components), `ui/app/intro` and `ui/app/sound` (intro machine and synthesized audio), `ui/app/__tests__` (vitest).
Design notes: `DESIGN.md`.

## Known gaps

* Spend before the first billing event the tenant holds cannot be measured; enter it as "prior spend" in Settings.
* Rates are list price. Contract rates are not readable from the environment; edit them in Settings.
* Kubernetes namespace allocation is not offered (no namespace on the billing events).
* The app has not been exercised with a user lacking each scope; the 403 paths are covered by unit tests with injected errors.
