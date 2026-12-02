// DynaSpend intro, ~5.5 s after a click. A start screen (the click unlocks audio), then quick cuts:
//   $ slam -> coin cascade with scrambling digits -> the REAL period spend slams in with a cha-ching -> DynaSpend wordmark hit
//   -> Dynatrace mark and a bass hit -> wipe into the app.
// Skip button, Esc and Enter skip. Mute is persisted by the app. Reduced motion goes straight in. Flashes are spaced at least
// MIN_FLASH_GAP_MS apart (at most 3 a second; this layout has 4 in 5 s).
import React, { useEffect, useReducer, useRef, useState } from "react";
import { BrandLogo } from "../brand/BrandLogo";
import { fmtMoney } from "../data/format";
import type { Synth } from "../sound/synth";
import { BEATS, END_MS, FIRST_GATED, FLASH_BEATS, initialIntro, introReducer, prefersReducedMotion, scramble } from "./machine";
import "./intro.css";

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

/** Splits "$1,234.50" into digits (wheel) and fixed marks. */
export const odometerCells = (text: string): { ch: string; wheel: boolean }[] => [...text].map((ch) => ({ ch, wheel: ch >= "0" && ch <= "9" }));

/** "DynaSpend" as one hit: letters slam in, an RGB-split ghost flickers behind. `assemble` plays the letter animation. */
export function Wordmark({ assemble }: { assemble: boolean }) {
  const letter = (ch: string, i: number) => <span key={i} className="ds-wm-ch" style={{ animationDelay: assemble ? `${i * 38}ms` : undefined }}>{ch}</span>;
  return (
    <span className={`ds-wordmark${assemble ? " is-hit" : ""}`} data-testid="wordmark" aria-label="DynaSpend" data-text="DynaSpend">
      <span className="ds-wm-dyna" aria-hidden="true">{[..."Dyna"].map(letter)}</span>
      <span className="ds-wm-spend" aria-hidden="true">{[..."Spend"].map((c, i) => letter(c, i + 4))}</span>
    </span>
  );
}

/** Falling coins. Positions are fixed by index, so the cut looks the same every play. */
const COINS = Array.from({ length: 26 }, (_, i) => ({ x: (i * 37 + 11) % 100, d: (i * 53) % 420, s: 18 + ((i * 7) % 5) * 7, r: (i * 47) % 360 }));
const Coins = () => (
  <div className="ds-coins" aria-hidden="true">
    {COINS.map((c, i) => <i key={i} style={{ left: `${c.x}%`, animationDelay: `${c.d}ms`, width: c.s, height: c.s, ["--r" as string]: `${c.r}deg` }}>$</i>)}
  </div>
);

export function Intro(p: IntroProps) {
  const [state, dispatch] = useReducer(introReducer, undefined, () => initialIntro({ reducedMotion: prefersReducedMotion(), disabled: Boolean(p.disabled) }));
  const [beat, setBeat] = useState(-1);
  const [shown, setShown] = useState("");
  const doneCalled = useRef(false);
  const t0 = useRef(0);
  const beatRef = useRef(-1);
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

  // The timeline. Cuts before the number run on the clock; the number and everything after wait for the real spend.
  useEffect(() => {
    if (state.stage !== "play") return;
    const now = Date.now() - t0.current;
    if (ready && gateShift.current === null) gateShift.current = Math.max(0, now - BEATS[FIRST_GATED].at);
    const shift = gateShift.current ?? 0;
    const synth = p.synth;
    const cues: { key: string; at: number; gated: boolean; run: () => void }[] = [
      ...BEATS.map((b, i) => ({ key: `b${i}`, at: b.at, gated: i >= FIRST_GATED, run: () => { beatRef.current = i; setBeat(i); } })),
      { key: "thump", at: 0, gated: false, run: () => synth.thump() },
      { key: "coins", at: BEATS[1].at, gated: false, run: () => synth.coins(1.05) },
      { key: "cha", at: BEATS[FIRST_GATED].at, gated: true, run: () => synth.chaChing() },
      { key: "rise", at: BEATS[3].at - 650, gated: true, run: () => synth.rise() },
      { key: "bass", at: BEATS[4].at, gated: true, run: () => synth.bass() },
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

  // Digits: a flicker of random digits during the cascade, resolving left to right into the real number on the slam.
  useEffect(() => {
    if (state.stage !== "play") return;
    const shape = text || "$0,000.00";
    if (name === "dollar" || name === "none") { setShown(""); return; }
    if (name === "cascade") {
      const id = setInterval(() => setShown(scramble(shape, 0)), 70);
      return () => clearInterval(id);
    }
    if (name === "number" && ready) {
      const s = Date.now();
      const id = setInterval(() => { const q = (Date.now() - s) / 480; setShown(q >= 1 ? text : scramble(text, q)); if (q >= 1) clearInterval(id); }, 40);
      return () => clearInterval(id);
    }
    if (ready) setShown(text);
  }, [state.stage, name, text, ready]);

  if (state.stage === "done") return null;
  const start = () => { p.synth.unlock(); t0.current = Date.now(); fired.current = new Set(); gateShift.current = null; beatRef.current = -1; dispatch("START"); };
  const flash = beat >= 0 && FLASH_BEATS.includes(BEATS[beat].name);
  const showNumber = beat >= 1; // cascade and after
  const wordmarkOn = beat >= 3;
  const markOn = beat >= 4;
  return (
    <div className={`ds-intro${name === "exit" ? " is-exit" : ""}`} role="dialog" aria-modal="true" aria-label="DynaSpend intro" data-stage={state.stage} data-beat={name} data-testid="intro">
      <div className="ds-grid" aria-hidden="true" />
      <div className="ds-top">
        <div className="ds-ctl">
          <button type="button" className="cb-btn" aria-pressed={p.muted} onClick={() => p.onMute(!p.muted)} data-testid="intro-mute">{p.muted ? "Sound off" : "Sound on"}</button>
          <button type="button" className="cb-btn" onClick={() => dispatch("SKIP")} data-testid="intro-skip">Skip intro</button>
        </div>
      </div>
      {flash && <div key={beat} className="ds-flash" aria-hidden="true" />}
      {state.stage === "start" && (
        <div className="ds-stage ds-start" data-testid="intro-start">
          <div className="ds-bigdollar is-idle" aria-hidden="true">$</div>
          <h1><Wordmark assemble={false} /></h1>
          <p className="ds-tag">Metered spend, allocated to the people who caused it.</p>
          <button type="button" className="cb-btn cb-primary ds-go" autoFocus onClick={start} data-testid="intro-go">Cash in</button>
          <p className="ds-status" aria-live="polite">{p.error ? `Billing data is unavailable: ${p.error}` : p.total === null ? "Measuring spend…" : `${p.periodLabel} of metered spend is ready.`}</p>
        </div>
      )}
      {state.stage === "play" && (
        <div className={`ds-stage ds-play${beat >= 0 ? ` is-b${beat}` : ""}`} key="play">
          {beat === 0 && <div key="d" className="ds-bigdollar is-slam" aria-hidden="true">$</div>}
          {beat === 1 && <Coins />}
          {showNumber && !wordmarkOn && (
            <div key={beat >= FIRST_GATED ? "n" : "c"} className={`ds-spend${beat >= FIRST_GATED ? " is-slam" : " is-teaser"}`}>
              {beat >= FIRST_GATED && <div className="ds-label">Metered spend, {p.periodLabel}, list price</div>}
              <div className="ds-number" role="img" aria-label={text || "Measuring spend"} data-testid="slam" data-text={shown}>{shown || (ready ? text : "")}</div>
              {p.total === null && beat >= 1 && <div className="ds-label" aria-live="polite">Measuring spend…</div>}
            </div>
          )}
          {wordmarkOn && (
            <div className="ds-final">
              <div className="ds-final-amt" aria-hidden="true">{text}</div>
              <h1><Wordmark assemble /></h1>
              {markOn && <div className="ds-by"><span>powered by</span><BrandLogo height={30} /></div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
