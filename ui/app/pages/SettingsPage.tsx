import React, { useState } from "react";
import { LIST_PRICE_ITEMS, defaultRates, unitOf } from "../data/rates";
import { defaultSettings, validateSettings, type Settings } from "../data/settings";
import { fmtMoney } from "../data/format";

export function SettingsPage({ settings, where, onSave, cardActive }: { settings: Settings; where: string; onSave: (s: Settings) => Promise<string>; cardActive?: string | null }) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [msg, setMsg] = useState<string | null>(null);
  const issues = validateSettings(draft);
  const issue = (f: string) => issues.find((i) => i.field === f)?.message;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setMsg(null); setDraft((d) => ({ ...d, [k]: v })); };
  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
  const save = () => {
    if (issues.length) return;
    onSave({ ...draft, example: false, setupDone: true }).then((w) => setMsg(`Saved to ${w}.`), (e: unknown) => setMsg(`Not saved: ${e instanceof Error ? e.message : String(e)}`));
  };
  const field = (id: string, label: string, input: React.ReactNode) => (
    <div className="cb-field"><label htmlFor={`f-${id}`}>{label}</label>{input}{issue(id) && <span className="cb-error" role="alert">{issue(id)}</span>}</div>
  );
  return (
    <section className="cb-settings" aria-label="Settings" data-testid="settings">
      <h2>Settings</h2>
      <p className="cb-muted">Saved in {where}. {settings.example && "The commit below is an EXAMPLE seed until you save it."}</p>
      {cardActive && <p className="cb-warn" role="status" data-testid="card-overrides">The rate card for {cardActive} is active. Its commit, term, currency and rates are used instead of the values below. These values apply again if you remove the card (Rate card tab).</p>}
      <div className="cb-grid">
        {field("commitAmount", "Commit amount", <input id="f-commitAmount" type="number" min="0" step="any" value={Number.isNaN(draft.commitAmount) ? "" : draft.commitAmount} onChange={(e) => set("commitAmount", num(e.target.value))} />)}
        {field("currency", "Currency", <input id="f-currency" maxLength={3} value={draft.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} />)}
        {field("termStart", "Term start (UTC)", <input id="f-termStart" type="date" value={draft.termStart} onChange={(e) => set("termStart", e.target.value)} />)}
        {field("termEnd", "Term end (UTC, inclusive)", <input id="f-termEnd" type="date" value={draft.termEnd} onChange={(e) => set("termEnd", e.target.value)} />)}
        {field("priorSpend", "Spend before the data starts (optional)", <input id="f-priorSpend" type="number" min="0" step="any" value={Number.isNaN(draft.priorSpend) ? "" : draft.priorSpend} onChange={(e) => set("priorSpend", num(e.target.value))} />)}
        {field("bandPct", "At-commit band (± percent)", <input id="f-bandPct" type="number" min="0" max="50" step="any" value={Number.isNaN(draft.bandPct) ? "" : draft.bandPct} onChange={(e) => set("bandPct", num(e.target.value))} />)}
      </div>
      <h3>Rates</h3>
      <p className="cb-muted">{cardActive ? `Your own rates, used when no rate card is active. With the card for ${cardActive} active, its contract rates replace these where a line is mapped; other usage is at list price, flagged.` : "List price (public rate card), not your contract. Edit any rate to match your contract."} Rates are in {draft.currency || "your currency"} per capability unit.</p>
      <div className="cb-actions">
        <button type="button" className="cb-btn" onClick={() => set("rates", defaultRates())} data-testid="reset-rates">Reset rates to list price</button>
      </div>
      <table className="cb-rates"><thead><tr><th scope="col">Capability</th><th scope="col">Unit</th><th scope="col" className="is-num">Rate per unit</th></tr></thead>
        <tbody>
          {LIST_PRICE_ITEMS.map((i) => (
            <tr key={i.type}>
              <td><label htmlFor={`rate-${i.type}`}>{i.type}</label></td><td>{unitOf(i.type).unit}</td>
              <td className="is-num"><input id={`rate-${i.type}`} type="number" min="0" step="any" value={Number.isNaN(draft.rates[i.type]) ? "" : draft.rates[i.type]}
                onChange={(e) => setDraft((d) => ({ ...d, rates: { ...d.rates, [i.type]: num(e.target.value) } }))} />
                {issue(`rate:${i.type}`) && <span className="cb-error">!</span>}</td>
            </tr>
          ))}
        </tbody></table>
      <div className="cb-actions">
        <button type="button" className="cb-btn cb-primary" disabled={issues.length > 0} onClick={save} data-testid="save-settings">Save settings</button>
        <button type="button" className="cb-btn" onClick={() => { setDraft(defaultSettings()); setMsg(null); }} data-testid="reset-all">Reset all to the example seed</button>
        {msg && <span role="status" className="cb-muted" data-testid="save-msg">{msg}</span>}
      </div>
      <p className="cb-muted cb-note">The EXAMPLE seed is a commit of {fmtMoney(defaultSettings().commitAmount, "USD")} for one year starting 90 days ago. It is not read from your contract.</p>
    </section>
  );
}
