// First-run setup, in place at the top of the page (not a modal). Asks for the commit, term and currency of THIS environment.
// Nothing is assumed: the defaults are an EXAMPLE and are labelled so until the user saves their own.
import React, { useState } from "react";
import { defaultSettings, validateSettings, type Settings } from "../data/settings";

export function Setup({ initial, onSave, onUseExample }: { initial: Settings; onSave: (s: Settings) => Promise<unknown>; onUseExample: () => void }) {
  const [d, setD] = useState<Settings>(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const issues = validateSettings(d).filter((i) => !i.field.startsWith("rate:"));
  const issue = (f: string) => issues.find((i) => i.field === f)?.message;
  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
  const save = () => {
    if (issues.length) return;
    onSave({ ...d, example: false, setupDone: true }).catch((e: unknown) => setMsg(`Not saved: ${e instanceof Error ? e.message : String(e)}`));
  };
  return (
    <section className="cb-setup" aria-label="First-run setup" data-testid="setup">
      <h2>Set up DynaSpend for this environment</h2>
      <p className="cb-muted">Your commit, contract dates and currency are not readable from the platform, so tell DynaSpend. The values below are an EXAMPLE until you save your own. Rates start at the public LIST PRICE and can be edited in Settings.</p>
      <div className="cb-grid">
        <div className="cb-field"><label htmlFor="s-commit">Commit amount</label><input id="s-commit" type="number" min="0" step="any" value={Number.isNaN(d.commitAmount) ? "" : d.commitAmount} onChange={(e) => setD({ ...d, commitAmount: num(e.target.value) })} />{issue("commitAmount") && <span className="cb-error" role="alert">{issue("commitAmount")}</span>}</div>
        <div className="cb-field"><label htmlFor="s-cur">Currency</label><input id="s-cur" maxLength={3} value={d.currency} onChange={(e) => setD({ ...d, currency: e.target.value.toUpperCase() })} />{issue("currency") && <span className="cb-error" role="alert">{issue("currency")}</span>}</div>
        <div className="cb-field"><label htmlFor="s-start">Contract start (UTC)</label><input id="s-start" type="date" value={d.termStart} onChange={(e) => setD({ ...d, termStart: e.target.value })} />{issue("termStart") && <span className="cb-error" role="alert">{issue("termStart")}</span>}</div>
        <div className="cb-field"><label htmlFor="s-end">Contract end (UTC, inclusive)</label><input id="s-end" type="date" value={d.termEnd} onChange={(e) => setD({ ...d, termEnd: e.target.value })} />{issue("termEnd") && <span className="cb-error" role="alert">{issue("termEnd")}</span>}</div>
      </div>
      <div className="cb-actions">
        <button type="button" className="cb-btn cb-primary" disabled={issues.length > 0} onClick={save} data-testid="setup-save">Save and continue</button>
        <button type="button" className="cb-btn" onClick={() => { setD(defaultSettings()); onUseExample(); }} data-testid="setup-example">Use example values for now</button>
        {msg && <span role="status" className="cb-muted">{msg}</span>}
      </div>
    </section>
  );
}
