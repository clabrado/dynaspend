// Shown when any spend is billed as "not-allowlisted". Names the exact values the entities carry, with the JSON body for the
// account allow lists. The JSON is also in a visible <pre>, because the clipboard can be blocked inside the AppEngine iframe.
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
    <section className="cb-banner" aria-label="Allow list needed" data-testid="allowlist-banner">
      <h2>{fmtMoney(need.spend, currency)} is billed as "not-allowlisted"</h2>
      <p>The billing events carry a cost center or product, but its name is not on the account allow list, so the bill shows the literal "not-allowlisted". The ledger uses the value the entity itself carries and labels it "Entity (pending allow list)".
        Allocation is not retroactive: only usage billed after you add a name carries it.</p>
      {hasNames ? (
        <>
          <p>Add these exact values in Account Management &gt; Subscription &gt; Cost management &gt; Cost allocation, or send this body to the cost allocation settings API of your account (needs account-uac-write):</p>
          <pre data-testid="allowlist-json">{json}</pre>
          <div className="cb-actions">
            <button type="button" className="cb-btn" onClick={copy} data-testid="allowlist-copy">Copy JSON</button>
            {copied === "yes" && <span role="status" className="cb-muted">Copied.</span>}
            {copied === "blocked" && <span role="status" className="cb-muted">The browser blocked the clipboard. Select the text above.</span>}
          </div>
        </>
      ) : <p>No entity carries a value that could name this spend. Set dt.cost.costcenter / dt.cost.product on the entities first.</p>}
      {need.unnamedSpend > 0 && hasNames && <p className="cb-muted">{fmtMoney(need.unnamedSpend, currency)} of it has no entity value and stays under "Not allow-listed".</p>}
    </section>
  );
}
