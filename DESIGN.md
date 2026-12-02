# DynaSpend — design plan (no-generic-ui Pass 1)

**Name (Chris, 2026-12-02 17:07 ET):** DynaSpend, id `my.dynaspend`. "Dyna" in meter-face white, "Spend" in minted copper. The wordmark assembles letter by letter on the intro while the odometer rolls, and a copper needle sweeps under "Spend" before the ALLOCATED stamp lands. Page palette and rules below are unchanged. The word "chargeback" survives only as a feature label ("Chargeback ledger").

**Subject:** Dynatrace Platform Subscription (DPS) metering and chargeback. The world of this product is the
utility meter, the commit "tank" that drains, and the internal invoice a FinOps lead sends to each cost center.

**Audience + job:** a Dynatrace account owner / FinOps lead / SE (John Kelly) in front of a customer. In the first
5 seconds: "Are we under, at or over our commit, who is consuming it, and what should we do next?"

**Palette (vault & meter):**
- Vault ink `#0C1622` (page) and Ledger steel `#14243A` (ruled panels), rule line `#27405E`
- Meter face `#EAF1F8` (primary text, numerals), Muted graphite `#9DB1C7` (secondary text, >= 4.5:1 on ink)
- Headroom cyan `#4CC3F5` (under commit), Even-keel mint `#6FE3A5` (at commit), Overrun coral `#FF6E5E` (over)
- Minted copper `#E59A4C` (the one brand accent: meter needle, odometer frame, the allocation stamp)
- Dynatrace purple `#6F2DA8` / blue `#1496FF` only inside the Dynatrace mark area
- Rule: never light text on yellow/copper fills; copper fills carry ink `#0C1622` text.

**Type:** DT Flow (Dynatrace brand font, Light + Medium) everywhere; numerals use tabular figures in an
odometer treatment (digit wheels) for the hero amount; no mono-for-every-label.

**Layout idea:** a full-width *Commit meter* strip across the top (a horizontal tank: consumed, forecast ghost,
commit line, today marker) with the status word and run rate; below, a dense two-column ledger: left the
chargeback ledger (perforated-edge, ruled rows like an internal invoice), right the capability stack and
recommendations. Drill-in replaces the right column in place (no floating modal). Dense by design.

**One memorable moment:** the intro — a mechanical odometer rolls up the period's real metered spend, each
digit wheel landing with an original synthesized "tick", then a copper ALLOCATED stamp hits the ledger with a
bright two-note "coin" chime and a rising major-third reward arpeggio. Original WebAudio synthesis (no reused
Tech Talk / AAA files). Everything else stays quiet.

**Anti-defaults check:** almost used rounded SaaS KPI cards with soft shadows → chose ruled ledger rows and a single
meter strip. Almost used tracked ALL-CAPS eyebrows → sentence-case labels with a hairline rule. Almost used acid-green
on black for "money" → three-state status colours on a blue-ink vault with one copper accent. No fade-up on every
section, no hover glow, no trailing arrows on buttons (only the ↗ external-link marker on Dynatrace deep links).
Not a reskin of VulnOps (red cube), Cloud Scope (sky), Tech Talk (kiosk team flash) or Server Wiring (glitch).
