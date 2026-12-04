// DynaSpend intro, about 3.8 s after a click. A start screen (the click unlocks audio), then one calm sequence:
//   a ruled meter draws across the screen -> the REAL period spend counts up as the bar fills -> the figure lands (soft chime)
//   -> DynaSpend wordmark and Dynatrace mark -> wipe into the app.
// No flashes. Skip button, Esc and Enter skip. Mute is persisted by the app. Reduced motion goes straight in.
import React, { useEffect, useReducer, useRef, useState } from "react";
import { BrandLogo } from "../brand/BrandLogo";
import { fmtMoney } from "../data/format";
import type { Synth } from "../sound/synth";
import { BEATS, COUNT_MS, easeOut, END_MS, FIRST_GATED, initialIntro, introReducer, prefersReducedMotion } from "./machine";
import "./intro.css";

export interface IntroProps {
  /** Spend of the period, or null while it is still being measured. */
  total: number | null;
  currency: string;
  periodLabel: string;
  /** What the figure is: "list price" (default) or "contract rate". */
  basis?: string;
  /** Plain error text when the spend could not be measured. */
  error: string | null;
  synth: Synth;
  disabled?: boolean;
  onDone: () => void;
  muted: boolean;
  onMute: (m: boolean) => void;
}

/** "DynaSpend" in two colours, set as plain text. */
export function Wordmark() {
  return (
    <span className="ds-wordmark" data-testid="wordmark" aria-label="DynaSpend">
      <span className="ds-wm-dyna" aria-hidden="true">Dyna</span><span className="ds-wm-spend" aria-hidden="true">Spend</span>
    </span>
  );
}

/** The ruled scale. Ticks are drawn by CSS; `fill` is 0..1 of the bar. `idle` shows a sliding segment while the spend is measured. */
const Meter = ({ fill, drawn, idle, end }: { fill: number; drawn: boolean; idle: boolean; end?: string }) => (
  <div className={`ds-meter${drawn ? " is-drawn" : ""}`} aria-hidden="true">
    <div className="ds-bar">
      <div className={`ds-fill${fill > 0 ? " has-cap" : ""}`} style={{ transform: `scaleX(${fill})` }} />
      {idle && <div className="ds-seek" />}
    </div>
    <div className="ds-ruler" />
    <div className="ds-scale"><span>0</span><span>{end ?? ""}</span></div>
  </div>
);

/** Amount shown while counting. A total of 1,000 or more counts in whole units, so the figure does not switch format on the way up. */
function countText(v: number, total: number, currency: string): string {
  if (total < 1000) return fmtMoney(v, currency);
  const one = fmtMoney(1000, currency);
  return `${one.slice(0, one.indexOf("1"))}${Math.round(v).toLocaleString("en-US")}`;
}

export function Intro(p: IntroProps) {
  const [state, dispatch] = useReducer(introReducer, undefined, () => initialIntro({ reducedMotion: prefersReducedMotion(), disabled: Boolean(p.disabled) }));
  const [beat, setBeat] = useState(-1);
  const [prog, setProg] = useState(0);
  const doneCalled = useRef(false);
  const t0 = useRef(0);
  const gateShift = useRef<number | null>(null);
  const fired = useRef(new Set<string>());
  const text = p.total === null ? "" : fmtMoney(p.total, p.currency);
  const ready = p.total !== null;
  const name = beat >= 0 ? BEATS[beat].name : "none";

  // Leave when the machine reaches "done", exactly once.
  useEffect(() => {
    if (state.stage === "done" && !doneCalled.current) { doneCalled.current = true; p.onDone(); }
  }, [state.stage, p]);

  // Esc skips from any stage; Enter skips while playing.
  useEffect(() => {
    if (state.stage === "done") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.key === "Enter" && state.stage !== "start")) { e.preventDefault(); dispatch("SKIP"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.stage]);

  // The timeline. The meter runs on the clock; the count and everything after it wait for the real spend.
  useEffect(() => {
    if (state.stage !== "play") return;
    const now = Date.now() - t0.current;
    if (ready && gateShift.current === null) gateShift.current = Math.max(0, now - BEATS[FIRST_GATED].at);
    const shift = gateShift.current ?? 0;
    const synth = p.synth;
    const cues: { key: string; at: number; gated: boolean; run: () => void }[] = [
      ...BEATS.map((b, i) => ({ key: `b${i}`, at: b.at, gated: i >= FIRST_GATED, run: () => setBeat(i) })),
      { key: "swell", at: 0, gated: false, run: () => synth.swell() },
      { key: "chime", at: BEATS[2].at, gated: true, run: () => synth.chime() },
      { key: "soft", at: BEATS[3].at, gated: true, run: () => synth.soft() },
      { key: "end", at: END_MS, gated: true, run: () => dispatch("FINISHED") },
    ];
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const c of cues) {
      if (c.gated && !ready) continue;
      if (fired.current.has(c.key)) continue;
      const at = c.at + (c.gated ? shift : 0);
      timers.push(setTimeout(() => { fired.current.add(c.key); c.run(); }, Math.max(at - now, 0)));
    }
    return () => timers.forEach(clearTimeout);
  }, [state.stage, ready, p.synth]);

  // The spend could not be measured: do not hold the user on a screen with nothing to show.
  useEffect(() => { if (p.error && state.stage === "play" && !ready) dispatch("SKIP"); }, [p.error, state.stage, ready]);

  // The count: progress 0..1 over COUNT_MS from the count beat, then held at 1.
  useEffect(() => {
    if (state.stage !== "play") return;
    if (name === "land" || name === "mark" || name === "exit") { setProg(1); return; }
    if (name !== "count") return;
    const s = Date.now();
    const id = setInterval(() => { const q = Math.min((Date.now() - s) / COUNT_MS, 1); setProg(q); if (q >= 1) clearInterval(id); }, 33);
    return () => clearInterval(id);
  }, [state.stage, name]);

  if (state.stage === "done") return null;
  const start = () => { p.synth.unlock(); t0.current = Date.now(); fired.current = new Set(); gateShift.current = null; setBeat(-1); setProg(0); dispatch("START"); };
  const counting = beat >= FIRST_GATED && ready;
  const shown = counting ? (prog >= 1 ? text : countText((p.total ?? 0) * easeOut(prog), p.total ?? 0, p.currency)) : "";
  const landed = beat >= 2;
  const markOn = beat >= 3;
  return (
    <div className={`ds-intro${name === "exit" ? " is-exit" : ""}`} role="dialog" aria-modal="true" aria-label="DynaSpend intro" data-stage={state.stage} data-beat={name} data-testid="intro">
      <div className="ds-grid" aria-hidden="true" />
      <div className="ds-top">
        <div className="ds-ctl">
          <button type="button" className="cb-btn" aria-pressed={p.muted} onClick={() => p.onMute(!p.muted)} data-testid="intro-mute">{p.muted ? "Sound off" : "Sound on"}</button>
          <button type="button" className="cb-btn" onClick={() => dispatch("SKIP")} data-testid="intro-skip">Skip intro</button>
        </div>
      </div>
      {state.stage === "start" && (
        <div className="ds-stage ds-start" data-testid="intro-start">
          <div className="ds-lead">
            <h1><Wordmark /></h1>
            <p className="ds-tag">Metered spend, allocated to the people who caused it.</p>
            <button type="button" className="cb-btn cb-primary ds-go" autoFocus onClick={start} data-testid="intro-go">Open DynaSpend</button>
            <p className="ds-status" aria-live="polite">{p.error ? `Billing data is unavailable: ${p.error}` : p.total === null ? "Measuring spend…" : `${p.periodLabel} of metered spend is ready.`}</p>
          </div>
          <Meter fill={0} drawn={false} idle={false} />
        </div>
      )}
      {state.stage === "play" && (
        <div className="ds-stage ds-play" key="play">
          <div className="ds-lead">
            <div className="ds-label" aria-live="polite">{counting ? `Metered spend, ${p.periodLabel}, ${p.basis ?? "list price"}` : "Measuring spend…"}</div>
            <div className={`ds-number${counting ? " is-on" : ""}`} role="img" aria-label={text || "Measuring spend"} data-testid="spend-figure">{shown}</div>
          </div>
          <Meter fill={counting ? easeOut(prog) : 0} drawn idle={!ready} end={landed ? text : undefined} />
          {markOn && (
            <div className="ds-final">
              <h1><Wordmark /></h1>
              <div className="ds-by"><span>powered by</span><BrandLogo height={26} /></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
