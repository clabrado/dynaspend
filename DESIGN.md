# DynaSpend 1.1 — design plan (no-generic-ui Pass 1, rewritten for the rework)

Chris reviewed 1.0.0 and ruled: the muted "vault ledger" has no pop; it must sit in the same family as Database Ops (`my.oraops`) and
VulnOps (`my.vulnops`). The family look WINS over the 1.0.0 plan. What stays: the name, the money identity, the rules on honesty.

**Subject:** where the money of a Dynatrace Platform Subscription goes. The world is the cash register and the internal
chargeback invoice: who spent it (cost center), on what (product), on which hosts, and whether the commit survives.

**Audience + job:** account owner / FinOps lead / SE in front of a customer. First 5 seconds: "What did we spend, which cost center
is driving it, and are we on track?" Then drill: cost center → its products, hosts, capabilities → one host in Smartscape.

**Family anatomy (read from oraops / vulnops code, not copied):** deep navy page with a soft radial wash and a faint grid; sticky
top bar with logo, pill tab bar (selected pill = gradient fill), glass panels with 14 px radius and a 1 px hairline; KPI tiles with a
3 px accent edge and a big tabular number; dense sortable tables in a rounded wrapper with sticky uppercase headers; DT Flow type;
gradient primary buttons; hairline gradient under the top bar.

**Palette (money on the family base):**
- Night `#050A1C` page, Deep `#0A1330` panels (glass, 62% alpha), line `rgba(120,170,255,.18)`
- Text `#EAF3FF`, muted `#93A9CE` (>= 4.5:1 on the panels)
- Money green `#2EE59D` (spend, under commit, allocated) with its deep partner `#12B886`
- Gold `#FFC83D` (the $ identity; the only fill that carries dark text `#1A1202`, never light text on gold)
- Dynatrace blue `#1496FF` and violet `#8B5CF6` for the brand rhythm (top-bar rule, chart pairs, links)
- Coral `#FF5C70` over commit / not allow-listed; amber `#FFA24A` pending allow list ("from host")

**Type:** DT Flow Light/Medium everywhere (the family face); numbers tabular; the hero numbers are large and medium weight. No
mono-for-everything: mono only for ids and DQL.

**Layout idea:** Overview = KPI strip (6 tiles) over the commit tank, then ledger + capability stack. Cost centers and Products are
first-class tabs: KPI strip, a vivid share donut + share bars beside a dense sortable table with daily sparklines; a row opens a drill
panel in place (VulnOps pattern) with its products/cost centers, entities, capability stack and daily trend; an entity opens the
existing Smartscape drill-in, with a way back to the cost center.

**One memorable moment — the intro (4.6 s):** a giant gold `$` slams in (shake + flash + bass hit), the period's REAL spend counts up
in a fast roll and slams to its final value with a register cha-ching, a coin cascade falls, the DynaSpend wordmark hits with a glitch
split, the Dynatrace mark settles, a final bass hit, and a wipe into the app. Three flashes total, none closer than 1.2 s
(no strobe). Start gesture gates audio; Skip, Esc, Enter, Mute (persisted); reduced motion goes straight in.

**Icon:** bold `$` in 48x48 viewBox with gradient strokes (gold to money green to blue), same file format as oraops.svg / vulnops.svg.

**Honesty rules (unchanged):** estimates are labelled list price; "from host — pending allow list" is labelled and has a legend;
cost center and product are never aggregated in the same query; unmeasured stays unmeasured.

**Anti-defaults check:** almost used cream+terracotta (the 1.0 copper ledger) → dropped; almost used acid green on black → the green
sits on navy glass with a gold partner and blue brand rhythm, and green is only ever the "money" signal; almost used identical SaaS
cards → KPI tiles carry an accent edge and a sparkline, tables are dense, panels differ by job; no fade-up on every section; no hover
glow on cards (only primary buttons and the active pill carry a light shadow, as in the family). Not a reskin of oraops (copper DB
cylinder) or vulnops (shield): the identity is the `$` and the green/gold money pairing.
