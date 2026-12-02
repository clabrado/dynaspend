// DynaSpend intro: start screen (a user gesture unlocks audio), the odometer rolls up the period's real metered spend, a copper
// ALLOCATED stamp lands with a coin chime and a reward arpeggio, then the app. Skip button, Esc and Enter skip.
import React, { useEffect, useReducer, useRef } from "react";
import { BrandLogo } from "../brand/BrandLogo";
import { fmtMoney } from "../data/format";
import type { Synth } from "../sound/synth";
import { initialIntro, introReducer, landAt, prefersReducedMotion, rollDuration, STAMP_HOLD_MS, WHEEL_MS } from "./machine";

export interface IntroProps {
  /** Spend of the period, or null while it is still being measured. */
  total: number | null;
  currency: string;
  periodLabel: string;
  /** Plain error text when the spend could not be measured. */
  error: string | null;
  synth: Synth;
  disabled?: boolean;
  onDone: () => void;
  muted: boolean;
  onMute: (m: boolean) => void;
}

/** Splits "$1,234.50" into wheels (digits) and fixed marks. */
export const odometerCells = (text: string): { ch: string; wheel: boolean }[] => [...text].map((ch) => ({ ch, wheel: ch >= "0" && ch <= "9" }));

/** "DynaSpend" as two words on one baseline. Each letter lands in turn while the digits roll; a copper needle sweeps under "Spend". */
export function Wordmark({ assemble }: { assemble: boolean }) {
  const letter = (ch: string, i: number) => <span key={i} className="cb-wm-ch" style={{ animationDelay: assemble ? `${i * 90}ms` : undefined }}>{ch}</span>;
  return (
    <span className={`cb-wordmark${assemble ? " is-assembling" : ""}`} data-testid="wordmark" aria-label="DynaSpend">
      <span className="cb-wm-dyna" aria-hidden="true">{[..."Dyna"].map(letter)}</span>
      <span className="cb-wm-spend" aria-hidden="true">{[..."Spend"].map((c, i) => letter(c, i + 4))}<i className="cb-wm-needle" /></span>
    </span>
  );
}

function Odometer({ text, go }: { text: string; go: boolean }) {
  const cells = odometerCells(text);
  const n = cells.filter((c) => c.wheel).length;
  let wheel = -1;
  return (
    <div className="cb-odo" role="img" aria-label={text} data-testid="odometer">
      {cells.map((c, i) => {
        if (!c.wheel) return <span key={i} className="cb-odo-mark" aria-hidden="true">{c.ch}</span>;
        wheel++;
        const land = landAt(wheel, n);
        const target = 20 + Number(c.ch);
        return (
          <span key={i} className="cb-odo-wheel" aria-hidden="true">
            <span className="cb-odo-col" style={{ transform: `translateY(${go ? -target : 0}em)`, transition: go ? `transform ${WHEEL_MS}ms cubic-bezier(.2,.8,.2,1) ${Math.max(land - WHEEL_MS, 0)}ms` : "none" }}>
              {Array.from({ length: 30 }, (_, k) => <span key={k}>{k % 10}</span>)}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function Intro(p: IntroProps) {
  const [state, dispatch] = useReducer(introReducer, undefined, () => initialIntro({ reducedMotion: prefersReducedMotion(), disabled: Boolean(p.disabled) }));
  const doneCalled = useRef(false);
  const text = p.total === null ? "" : fmtMoney(p.total, p.currency);
  const digits = [...text].filter((c) => c >= "0" && c <= "9").length;

  // Leave when the machine reaches "done", exactly once.
  useEffect(() => {
    if (state.stage === "done" && !doneCalled.current) { doneCalled.current = true; p.onDone(); }
  }, [state.stage, p]);

  // Esc skips from any stage; Enter skips during roll and stamp.
  useEffect(() => {
    if (state.stage === "done") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.key === "Enter" && state.stage !== "start")) { e.preventDefault(); dispatch("SKIP"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.stage]);

  // Roll: one tick per wheel landing, then the stamp.
  useEffect(() => {
    if (state.stage !== "roll" || p.total === null) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let i = 0; i < digits; i++) timers.push(setTimeout(() => p.synth.tick(), landAt(i, digits)));
    timers.push(setTimeout(() => dispatch("ROLLED"), rollDuration(digits)));
    return () => timers.forEach(clearTimeout);
  }, [state.stage, p.total, digits, p.synth]);

  // Stamp: chime and arpeggio, hold, leave.
  useEffect(() => {
    if (state.stage !== "stamp") return;
    p.synth.stamp();
    const t = setTimeout(() => dispatch("STAMPED"), STAMP_HOLD_MS);
    return () => clearTimeout(t);
  }, [state.stage, p.synth]);

  // The spend could not be measured: do not hold the user on a screen with nothing to roll.
  useEffect(() => { if (p.error && state.stage === "roll") dispatch("SKIP"); }, [p.error, state.stage]);

  if (state.stage === "done") return null;
  const start = () => { p.synth.unlock(); dispatch("START"); };
  return (
    <div className="cb-intro" role="dialog" aria-modal="true" aria-label="DynaSpend intro" data-stage={state.stage} data-testid="intro">
      <div className="cb-intro-top">
        <BrandLogo height={26} />
        <div className="cb-intro-ctl">
          <button type="button" className="cb-btn" aria-pressed={p.muted} onClick={() => p.onMute(!p.muted)} data-testid="intro-mute">{p.muted ? "Sound off" : "Sound on"}</button>
          <button type="button" className="cb-btn" onClick={() => dispatch("SKIP")} data-testid="intro-skip">Skip intro</button>
        </div>
      </div>
      {state.stage === "start" && (
        <div className="cb-intro-mid" data-testid="intro-start">
          <h1><Wordmark assemble={false} /></h1>
          <p>Metered spend, allocated to the people who caused it.</p>
          <button type="button" className="cb-btn cb-primary cb-big" autoFocus onClick={start} data-testid="intro-go">Open the ledger</button>
          <p className="cb-muted" aria-live="polite">{p.error ? `Billing data is unavailable: ${p.error}` : p.total === null ? "Measuring spend…" : `${p.periodLabel} of metered spend is ready.`}</p>
        </div>
      )}
      {(state.stage === "roll" || state.stage === "stamp") && (
        <div className="cb-intro-mid">
          <p className="cb-intro-label">Metered spend, {p.periodLabel}, list price</p>
          {p.total === null ? <p className="cb-muted" aria-live="polite">Measuring spend…</p> : <Odometer text={text} go />}
          <Wordmark assemble />
          <div className={`cb-stamp${state.stage === "stamp" ? " is-hit" : ""}`} aria-hidden={state.stage !== "stamp"} data-testid="stamp">ALLOCATED</div>
        </div>
      )}
    </div>
  );
}
