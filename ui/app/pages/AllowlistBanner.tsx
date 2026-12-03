// Compact one-line notice when this window still has spend billed as "not-allowlisted".
// That is pre-allow-list (historical) usage: the lists are not retroactive.
import React, { useState } from "react";
import { allowlistJson, type AllowlistNeed } from "../data/allocation";
import { fmtMoney } from "../data/format";

export function AllowlistBanner({ need, currency }: { need: AllowlistNeed; currency: string }) {
  const [copied, setCopied] = useState<"yes" | "blocked" | null>(null);
  if (!need.anyNotAllowlisted) return null;
  const json = allowlistJson(need);
  const hasNames = need.costcenters.length + need.products.length > 0;
  const copy = () => { navigator.clipboard.writeText(json).then(() => setCopied("yes"), () => setCopied("blocked")); };
  return (
    <section className="cb-banner cb-banner-compact" aria-label="Pre-allow-list usage" data-testid="allowlist-banner">
      <p>
        <strong>{fmtMoney(need.spend, currency)}</strong> of this window is pre-allow-list (historical) usage, billed before the names were on the account allow list.
        {need.unnamedSpend > 0 && hasNames ? <> {fmtMoney(need.unnamedSpend, currency)} of it has no entity value.</> : null}
        {!hasNames ? " No entity carries a value that could name this spend." : null}
      </p>
      {hasNames ? (
        <details className="cb-details" data-testid="allowlist-details">
          <summary>Names and JSON</summary>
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
