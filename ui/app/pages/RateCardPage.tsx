// Rate card: upload or paste a customer rate card (.json), check it, preview how each line maps to a billing capability, apply it.
// Order of matching: exact, normalized, Dynatrace Assist (suggestions the user confirms), then a dropdown per line.
import React, { useMemo, useRef, useState } from "react";
import { suggestMappings, type AssistOutcome } from "../data/assist";
import { formatIssue, validateRateCardText, type CardIssue, type RateCard } from "../data/rateCard";
import { NO_COMMIT_NOTE, NO_TERM_NOTE, SOURCE_LABEL, rateSourceOf, type ActiveCard, type EffectiveSettings } from "../data/rateApply";
import { buildPreview, candidateTypes, entitledTypes, matchDeterministic, unmatchedLines, type MapEntry, type PreviewLine } from "../data/rateMatch";
import { fmtDate, fmtMoney } from "../data/format";
import { unitOf } from "../data/rates";

interface Props {
  active: ActiveCard | null;
  where: string;
  effective: EffectiveSettings | null;
  seen: readonly string[];
  appliedBy: string;
  onApply: (a: ActiveCard) => Promise<string>;
  onRemove: () => Promise<string>;
}

const METHOD_LABEL: Record<string, string> = { exact: "Exact", normalized: "Normalized", assist: "Assist", manual: "Manual", agent: "Agent", none: "None" };
const STATUS_LABEL: Record<PreviewLine["status"], string> = { applied: "Will apply", "unit-mismatch": "Unit mismatch", unmapped: "No match, list price", conflict: "Conflict" };

export function RateCardPage({ active, where, effective, seen, appliedBy, onApply, onRemove }: Props) {
  const [text, setText] = useState("");
  const [card, setCard] = useState<RateCard | null>(null);
  const [errors, setErrors] = useState<CardIssue[]>([]);
  const [warnings, setWarnings] = useState<CardIssue[]>([]);
  const [mapping, setMapping] = useState<MapEntry[]>([]);
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const [assist, setAssist] = useState<{ state: "idle" | "asking" | "done"; note: string | null }>({ state: "idle", note: null });
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const candidates = useMemo(() => candidateTypes(seen), [seen]);
  const preview = useMemo(() => (card ? buildPreview(card, mapping, seen) : []), [card, mapping, seen]);
  const pendingAssist = mapping.filter((m) => m.method === "assist" && m.billing_type && !confirmed.has(m.rate_capability));
  const applicable = preview.filter((l) => l.status === "applied").length;
  const blocking = preview.filter((l) => l.status === "conflict").length;

  const load = async (raw: string) => {
    setMsg(null);
    const r = validateRateCardText(raw);
    setErrors(r.errors); setWarnings(r.warnings); setConfirmed(new Set());
    if (!r.ok || !r.card) { setCard(null); setMapping([]); setAssist({ state: "idle", note: null }); return; }
    setCard(r.card);
    const det = matchDeterministic(r.card, candidates);
    setMapping(det);
    const rest = unmatchedLines(r.card, det);
    if (rest.length === 0) { setAssist({ state: "done", note: "Every line matched by name. Assist was not needed." }); return; }
    setAssist({ state: "asking", note: `Asking Dynatrace Assist about ${rest.length} line${rest.length === 1 ? "" : "s"} (names and units only, no prices)…` });
    const out: AssistOutcome = await suggestMappings(rest, candidates, undefined, new Set(det.flatMap((m) => (m.billing_type ? [m.billing_type] : []))));
    if (out.status === "unavailable") { setAssist({ state: "done", note: `${out.reason}. Choose the capability for these lines from the lists below.` }); return; }
    setMapping((cur) => cur.map((m) => out.result.mappings.find((a) => a.rate_capability === m.rate_capability && !m.billing_type) ?? m));
    const rej = out.result.rejected.length;
    setAssist({ state: "done", note: `Assist suggested ${out.result.mappings.length} of ${rest.length}${rej ? `, ${rej} not used (unknown capability, low confidence, or unit, operation, Classic or already-mapped mismatch)` : ""}. Confirm or change each suggestion before you apply.` });
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    f.text().then((t) => { setText(t); void load(t); }, () => setErrors([{ path: "$", message: "the file could not be read" }]));
  };

  const setLine = (capability: string, type: string) =>
    setMapping((cur) => cur.map((m) => (m.rate_capability === capability ? { rate_capability: capability, billing_type: type || null, method: type ? "manual" : "none" } : m)));
  const confirm = (capability: string) => setConfirmed((s) => new Set([...s, capability]));

  const apply = () => {
    if (!card) return;
    const a: ActiveCard = { version: 1, card, mapping, appliedAt: new Date().toISOString(), appliedBy, via: "app" };
    onApply(a).then((w) => { setMsg(`Applied. Stored in ${w}.`); setCard(null); setText(""); setMapping([]); setErrors([]); setWarnings([]); }, (e: unknown) => setMsg(`Not applied: ${e instanceof Error ? e.message : String(e)}`));
  };
  const remove = () => onRemove().then((w) => { setMsg(`Removed (${w}). The app is back on list prices.`); setConfirmRemove(false); }, (e: unknown) => setMsg(`Not removed: ${e instanceof Error ? e.message : String(e)}`));

  const info = effective?.rateInfo;
  const noRateSeen = info ? seen.filter((t) => rateSourceOf(effective, t) === "list-fallback").sort() : [];
  const counts = active ? active.mapping.reduce<Record<string, number>>((m, e) => (e.billing_type ? { ...m, [e.method]: (m[e.method] ?? 0) + 1 } : m), {}) : {};

  return (
    <section className="cb-settings cb-ratecard" aria-label="Rate card" data-testid="ratecard">
      <h2>Rate card</h2>
      <p className="cb-muted">A customer rate card (.json) replaces list prices with contract rates, and supplies the minimum annual commitment and contract term for the commit forecast. It is stored in this environment only ({where}). It is not part of the app bundle.</p>

      {active && info ? (
        <div className="cb-active" data-testid="active-card">
          <div className="cb-active-head">
            <h3>Active card</h3>
            <span className="cb-tag" data-testid="active-tag">Contract rate</span>
          </div>
          <dl className="cb-facts">
            <div><dt>Customer</dt><dd data-testid="card-customer">{info.customer}</dd></div>
            <div><dt>Source</dt><dd>{info.source}</dd></div>
            <div><dt>Term</dt><dd>{info.noTerm ? "Not on the card" : `${fmtDate(info.termStart ?? "")} to ${fmtDate(info.termEnd ?? "")}`}{info.noTerm && <small>calendar year {info.yearStart} to {info.yearEnd}</small>}</dd></div>
            <div><dt>Minimum annual commitment</dt><dd>{info.noCommit ? "Not on the card" : fmtMoney(info.mac, info.currency)}<small>{info.noCommit ? `commit from Settings: ${fmtMoney(effective?.commitAmount ?? 0, info.currency)}, ` : ""}{info.currency}, contract year {info.yearStart} to {info.yearEnd}</small></dd></div>
            <div><dt>Applied</dt><dd>{info.appliedAt ? fmtDate(info.appliedAt) : "unknown"}<small>by {info.appliedBy}, through the {info.via === "skill" ? "skill" : "app"}</small></dd></div>
            <div><dt>Lines</dt><dd>{info.contractTypes.length} priced<small>{Object.entries(counts).map(([k, v]) => `${v} ${METHOD_LABEL[k]?.toLowerCase() ?? k}`).join(", ")}</small></dd></div>
          </dl>
          {(info.noTerm || info.noCommit) && <p className="cb-warn" role="status" data-testid="card-null-notes">{info.noTerm ? `${NO_TERM_NOTE} ` : ""}{info.noCommit ? NO_COMMIT_NOTE : ""}</p>}
          {active.card.sources && active.card.sources.length > 0 && (
            <ul className="cb-muted cb-note cb-sources" data-testid="card-sources">{active.card.sources.map((s) => <li key={s.file}>{s.file}{s.order_type || s.order ? ` (${[s.order_type, s.order ? `order ${s.order}` : ""].filter(Boolean).join(", ")})` : ""}{s.rate_rows !== undefined ? `, ${s.rate_rows} rate rows` : ""}</li>)}</ul>
          )}
          {active.card.pricing_note && <p className="cb-muted cb-note" data-testid="pricing-note">{active.card.pricing_note}</p>}
          <p className="cb-muted cb-note">While this card is active, its rates and currency are used{info.noCommit ? "" : ", with its commit"}{info.noTerm ? "" : " and term"}; the commit fields in Settings apply again when you remove the card.</p>
          {info.currencyNote && <p className="cb-warn" role="status">{info.currencyNote}</p>}
          {info.entitledTypes.length > 0 && (
            <div data-testid="entitled-list"><h3>Entitled, rate not in order form</h3>
              <p className="cb-muted cb-note">{active.card.entitled_without_rate_in_order_form?.note ?? "The order form lists these capabilities without a rate."} They are priced at list price and flagged.</p>
              <ul className="cb-chips">{info.entitledTypes.map((t) => <li key={t}><span className="cb-rate cb-rate-entitled-no-rate">{t}</span></li>)}</ul></div>
          )}
          {noRateSeen.length > 0 && (
            <div data-testid="norate-list"><h3>Billed on this tenant, not on the card</h3>
              <ul className="cb-chips">{noRateSeen.map((t) => <li key={t}><span className="cb-rate cb-rate-list-fallback">{t}</span></li>)}</ul>
              <p className="cb-muted cb-note">Priced at the public list price (USD) and marked "{SOURCE_LABEL["list-fallback"]}" in every table and export.</p></div>
          )}
          <div className="cb-actions">
            <button type="button" className="cb-btn" onClick={() => fileRef.current?.click()} data-testid="replace-card">Replace card</button>
            {!confirmRemove
              ? <button type="button" className="cb-btn" onClick={() => setConfirmRemove(true)} data-testid="remove-card">Remove card</button>
              : <><span className="cb-muted">Revert to list prices?</span><button type="button" className="cb-btn cb-primary" onClick={() => { void remove(); }} data-testid="confirm-remove">Remove</button><button type="button" className="cb-btn" onClick={() => setConfirmRemove(false)}>Keep</button></>}
          </div>
        </div>
      ) : (
        <p className="cb-empty" data-testid="no-card">No rate card is active. Dollar figures are list price estimates from the public Dynatrace rate card.</p>
      )}
      {msg && <p role="status" className="cb-muted" data-testid="card-msg">{msg}</p>}

      <h3>{active ? "Replace with a new card" : "Add a card"}</h3>
      <div className="cb-upload">
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} data-testid="card-file" aria-label="Rate card JSON file" />
        <label className="cb-field cb-paste"><span>or paste the JSON</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={5} data-testid="card-text" placeholder='{ "customer": "…", "source": "…", "currency": "USD", "contract_term": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" }, "minimum_annual_commitment": 0, "rates": [ … ] }' />
        </label>
        <div className="cb-actions"><button type="button" className="cb-btn" disabled={text.trim() === ""} onClick={() => { void load(text); }} data-testid="check-card">Check card</button></div>
      </div>

      {errors.length > 0 && (
        <div className="cb-errors" role="alert" data-testid="card-errors">
          <strong>{errors.length} problem{errors.length === 1 ? "" : "s"} in the card. Nothing was applied.</strong>
          <ul>{errors.slice(0, 40).map((e) => <li key={`${e.path}${e.message}`}><code>{formatIssue(e)}</code></li>)}{errors.length > 40 && <li>…and {errors.length - 40} more</li>}</ul>
        </div>
      )}
      {warnings.length > 0 && <p className="cb-warn" role="status" data-testid="card-warnings">{warnings.map(formatIssue).join("; ")}</p>}

      {card && (
        <div data-testid="preview">
          <h3>Preview: {card.customer}, {card.source}</h3>
          <p className="cb-muted cb-note" data-testid="assist-note" role="status">{assist.note ?? ""}</p>
          <div className="cb-tablewrap">
            <table className="cb-rates cb-preview">
              <thead><tr><th scope="col">Rate card line</th><th scope="col">Card unit</th><th scope="col">Billing capability</th><th scope="col">Billing unit</th><th scope="col">Match</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {preview.map((l) => {
                  const isAssist = l.method === "assist" && l.billingType !== null;
                  const needs = isAssist && !confirmed.has(l.capability);
                  return (
                    <tr key={l.capability} data-status={l.status} data-method={l.method} data-testid="preview-row">
                      <td data-label="Rate card line"><span title={card.rates[l.index]?.category}>{l.capability}</span></td>
                      <td data-label="Card unit">{l.cardUnit}</td>
                      <td data-label="Billing capability">
                        <select aria-label={`Billing capability for ${l.capability}`} value={l.billingType ?? ""} onChange={(e) => setLine(l.capability, e.target.value)} data-testid="map-select">
                          <option value="">(none: list price)</option>
                          {candidates.map((t) => <option key={t} value={t}>{t}{seen.includes(t) ? "" : " (not billed here)"}</option>)}
                        </select>
                        {isAssist && <small className="cb-assist" data-testid="assist-why">Suggested by Assist{l.confidence !== undefined ? `, ${Math.round(l.confidence * 100)}%` : ""}. {l.rationale}</small>}
                      </td>
                      <td data-label="Billing unit">{l.billingType ? unitOf(l.billingType).unit : ""}</td>
                      <td data-label="Match">{METHOD_LABEL[l.method] ?? l.method}</td>
                      <td data-label="Status">
                        <span className={`cb-status-pill is-${l.status}`} title={l.note}>{STATUS_LABEL[l.status]}</span>
                        {needs && <button type="button" className="cb-btn cb-mini" onClick={() => confirm(l.capability)} data-testid="confirm-line">Confirm</button>}
                        {l.status !== "applied" && l.status !== "unmapped" && <small>{l.note}</small>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(() => {
            const ent = entitledTypes(card, candidates);
            return (card.entitled_without_rate_in_order_form?.capabilities.length ?? 0) > 0 && (
              <p className="cb-muted cb-note" data-testid="entitled-preview">Entitled without a rate in the order form: {card.entitled_without_rate_in_order_form!.capabilities.join(", ")}. {ent.types.length} of these map to billing capabilities here; they stay at list price and are flagged.</p>
            );
          })()}
          <div className="cb-actions">
            <button type="button" className="cb-btn cb-primary" disabled={blocking > 0 || pendingAssist.length > 0 || assist.state === "asking"} onClick={apply} data-testid="apply-card">Apply card to this environment</button>
            <span className="cb-muted" data-testid="apply-summary">{applicable} of {preview.length} lines will price usage at the contract rate.{pendingAssist.length ? ` Confirm ${pendingAssist.length} Assist suggestion${pendingAssist.length === 1 ? "" : "s"} first.` : ""}{blocking ? ` Fix ${blocking} conflicting line${blocking === 1 ? "" : "s"}.` : ""}</span>
          </div>
        </div>
      )}
    </section>
  );
}
