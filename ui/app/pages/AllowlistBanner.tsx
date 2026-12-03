// Compact notice when this window still has spend billed as "not-allowlisted".
// Already-written events are not retagged; only names that have not yet appeared as billed keys are offered for adding.
import React, { useState } from "react";
import { allowlistJson, type AllowlistNeed } from "../data/allocation";
import { fmtMoney } from "../data/format";

export function AllowlistBanner({ need, currency }: { need: AllowlistNeed; currency: string }) {
  const [copied, setCopied] = useState<"yes" | "blocked" | null>(null);
  if (!need.anyNotAllowlisted) return null;
  const missing = need.costcenters.length + need.products.length;
  const json = allowlistJson(need);
  const copy = () => { navigator.clipboard.writeText(json).then(() => setCopied("yes"), () => setCopied("blocked")); };
  return (
    <section className="cb-banner cb-banner-compact" aria-label="Pre-allow-list usage" data-testid="allowlist-banner">
      <p>
        <strong>{fmtMoney(need.spend, currency)}</strong> of this window was recorded before the names were allow-listed. Already-written billing events are not retagged, and Account Management cost reports do not recompute that history.
        {need.unnamedSpend > 0 ? <> {fmtMoney(need.unnamedSpend, currency)} of it has no entity value.</> : null}
        {missing === 0 && need.costcenters.length + need.products.length === 0 && (need.listedCostcenters.length + need.listedProducts.length === 0) ? " No entity carries a value that could name this spend." : null}
        {missing > 0 ? <> {missing} name{missing === 1 ? " has" : "s have"} not yet appeared as a billed key and may still need to be added.</> : null}
      </p>
      {missing > 0 ? (
        <details className="cb-details" data-testid="allowlist-details">
          <summary>Names and JSON to add</summary>
          <p>Add these exact values in Account Management &gt; Subscription &gt; Cost management &gt; Cost allocation, or send this body to the cost allocation settings API of your account (needs account-uac-write):</p>
          <pre data-testid="allowlist-json">{json}</pre>
          <div className="cb-actions">
            <button type="button" className="cb-btn" onClick={copy} data-testid="allowlist-copy">Copy JSON</button>
            {copied === "yes" && <span role="status" className="cb-muted">Copied.</span>}
            {copied === "blocked" && <span role="status" className="cb-muted">The browser blocked the clipboard. Select the text above.</span>}
          </div>
        </details>
      ) : null}
    </section>
  );
}
