// The commit meter: one horizontal tank across the top. Consumed fill, hatched forecast ghost, copper commit line,
// today marker. The status word and run rate sit beside it.
import React from "react";
import type { Forecast } from "../data/forecast";
import { NO_COMMIT_NOTE, NO_TERM_NOTE, priceBasis, type EffectiveSettings } from "../data/rateApply";
import { fmtDate, fmtMoney, fmtPct } from "../data/format";

export interface MeterGeometry {
  /** Percent of the scale, 0..100. */
  consumed: number;
  projected: number | null;
  commit: number;
  today: number;
  scaleMax: number;
}

/** Positions on a shared scale that always fits the commit, the consumed spend and the projection. */
export function meterGeometry(f: Forecast): MeterGeometry {
  const scaleMax = Math.max(f.commit * 1.2, f.consumed * 1.05, (f.projected ?? 0) * 1.05, 1);
  const pct = (v: number) => Math.min(Math.max((v / scaleMax) * 100, 0), 100);
  return { consumed: pct(f.consumed), projected: f.projected === null ? null : pct(f.projected), commit: pct(f.commit), today: pct(f.commit * f.termPct), scaleMax };
}

const STATUS_WORD = { Under: "Under commit", At: "At commit", Over: "Over commit" } as const;

export function CommitMeter({ forecast, settings, loading, onSettings }: { forecast: Forecast | null; settings: EffectiveSettings; loading: boolean; onSettings: () => void }) {
  const cur = settings.currency;
  if (!forecast) {
    return (
      <section className="cb-meter" aria-label="Commit meter" data-testid="meter">
        <div className="cb-meter-head"><h2>Commit meter</h2></div>
        <p className="cb-muted">{loading ? "Measuring spend since the term start…" : "Spend since the term start could not be measured, so there is no forecast."}</p>
      </section>
    );
  }
  const g = meterGeometry(forecast);
  const status = forecast.status;
  const tone = status === "Over" ? "over" : status === "At" ? "at" : status === "Under" ? "under" : "none";
  return (
    <section className="cb-meter" aria-label="Commit meter" data-testid="meter" data-status={status ?? "unknown"}>
      <div className="cb-meter-head">
        <h2>Commit meter</h2>
        {settings.rateInfo && <span className="cb-tag" data-testid="meter-card-tag" title={settings.rateInfo.noCommit ? "The card states no commit: the commit comes from Settings." : "Commit and term come from the active rate card, not from Settings."}>{settings.rateInfo.noCommit ? "Commit from Settings" : "Commit from rate card"}</span>}
        {settings.example && <button type="button" className="cb-tag cb-tag-example" onClick={onSettings} data-testid="example-tag">EXAMPLE commit. Edit in Settings.</button>}
        <span className="cb-muted">{settings.rateInfo ? `Contract year ${settings.termStart} to ${settings.termEnd}${settings.rateInfo.noTerm ? " (calendar year)" : ` (term ${settings.rateInfo.termStart} to ${settings.rateInfo.termEnd})`}, from the rate card. Amounts are the ${priceBasis(settings)} in ${cur}.` : `Term ${settings.termStart} to ${settings.termEnd}. Amounts are the ${priceBasis(settings)} in ${cur}.`}</span>
</div>
      <div className="cb-meter-body">
        <div className={`cb-status cb-${tone}`} data-testid="status">
          <strong>{status ? STATUS_WORD[status] : "No forecast"}</strong>
          <span>{forecast.projected !== null && forecast.ratio !== null ? `Projected ${fmtMoney(forecast.projected, cur)} at term end (${fmtPct(forecast.ratio, 0)} of commit)` : "No run rate yet"}</span>
        </div>
        <div className="cb-tank" role="img"
          aria-label={`Consumed ${fmtMoney(forecast.consumed, cur)} of ${fmtMoney(forecast.commit, cur)} commit. ${forecast.projected !== null ? `Projected ${fmtMoney(forecast.projected, cur)}.` : ""}`}>
          <div className={`cb-tank-fill cb-${tone}`} style={{ width: `${g.consumed}%` }} />
          {g.projected !== null && g.projected > g.consumed && <div className="cb-tank-ghost" style={{ left: `${g.consumed}%`, width: `${g.projected - g.consumed}%` }} />}
          <div className="cb-tank-commit" style={{ left: `${g.commit}%` }}><span>Commit {fmtMoney(forecast.commit, cur, { compact: true })}</span></div>
          <div className="cb-tank-today" style={{ left: `${g.today}%` }}><span>Today in term</span></div>
        </div>
        <dl className="cb-meter-facts">
          <div><dt>Consumed</dt><dd data-testid="consumed">{fmtMoney(forecast.consumed, cur)}<small>{fmtPct(forecast.consumedPct, 0)} of commit</small></dd></div>
          <div><dt>Run rate, last 7 days</dt><dd>{forecast.runRate7 === null ? "n/a" : `${fmtMoney(forecast.runRate7, cur)} / day`}<small>{forecast.runRatePeriod === null ? "" : `period avg ${fmtMoney(forecast.runRatePeriod, cur)} / day`}</small></dd></div>
          <div><dt>Commit runs out</dt><dd>{forecast.alreadyExhausted ? "Already spent" : forecast.exhaustedOn ? fmtDate(forecast.exhaustedOn) : "Not inside the term"}<small>{Math.round(forecast.daysLeft)} days left in term</small></dd></div>
        </dl>
      </div>
      {settings.rateInfo && (settings.rateInfo.noTerm || settings.rateInfo.noCommit) && (
        <p className="cb-muted cb-note" data-testid="meter-card-notes">{settings.rateInfo.noTerm ? `${NO_TERM_NOTE} ` : ""}{settings.rateInfo.noCommit ? NO_COMMIT_NOTE : ""}</p>
      )}
      {(forecast.unmeasuredDays >= 1 || forecast.prior > 0) && (
        <p className="cb-muted cb-note" data-testid="unmeasured">
          {forecast.unmeasuredDays >= 1 ? `Billing data starts ${Math.round(forecast.unmeasuredDays)} days after the term start; spend before it is not measured. ` : ""}
          {forecast.prior > 0 ? `Includes ${fmtMoney(forecast.prior, cur)} prior spend from Settings.` : "Add prior spend in Settings to count it."}
        </p>
      )}
    </section>
  );
}
