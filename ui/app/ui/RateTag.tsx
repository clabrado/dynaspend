import React from "react";
import { fallbackAmong, tagLabel, tagTitle, type EffectiveSettings } from "../data/rateApply";

/** The basis tag beside a dollar figure. "Contract rate" under an active rate card, "List price estimate" without one.
 *  With a card, lines the card does not price are named in a second chip ("List price on N"), as in the ledger. */
export function RateTag({ settings, capabilities }: { settings: EffectiveSettings; capabilities?: readonly string[] }) {
  const fb = capabilities ? fallbackAmong(settings, capabilities) : [];
  return (
    <>
      <span className="cb-tag" title={tagTitle(settings)} data-testid="rate-tag">{tagLabel(settings)}</span>
      {fb.length > 0 && <span className="cb-rate cb-rate-list-fallback" title={`List price, not on rate card: ${fb.join(", ")}`} data-testid="rate-tag-fallback">List price on {fb.length}</span>}
    </>
  );
}
