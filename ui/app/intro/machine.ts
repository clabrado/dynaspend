// Intro stages. Pure, so skip / reduced-motion / disabled behaviour is tested without a DOM.
//  start -> roll (odometer) -> stamp (ALLOCATED) -> done
// Esc skips from any stage; Enter skips during roll and stamp (on the start screen Enter presses Start).
export type Stage = "start" | "roll" | "stamp" | "done";
export type IntroEvent = "START" | "ROLLED" | "STAMPED" | "SKIP";
export interface IntroState { stage: Stage; reason: "finished" | "skipped" | "reduced-motion" | "disabled" | null }

export const ROLL_FIRST_LAND_MS = 1000;
export const ROLL_STEP_MS = 260;
export const WHEEL_MS = 900;
export const STAMP_HOLD_MS = 1500;

export const rollDuration = (digits: number): number => ROLL_FIRST_LAND_MS + Math.max(digits - 1, 0) * ROLL_STEP_MS + 200;
/** Landing time of digit i of n (0 is the left-most): the right-most digit lands first, the left-most last. */
export const landAt = (i: number, n: number): number => ROLL_FIRST_LAND_MS + (n - 1 - i) * ROLL_STEP_MS;

export function initialIntro(o: { reducedMotion: boolean; disabled: boolean }): IntroState {
  if (o.disabled) return { stage: "done", reason: "disabled" };
  if (o.reducedMotion) return { stage: "done", reason: "reduced-motion" };
  return { stage: "start", reason: null };
}

export function introReducer(s: IntroState, e: IntroEvent): IntroState {
  if (s.stage === "done") return s;
  if (e === "SKIP") return { stage: "done", reason: "skipped" };
  if (e === "START" && s.stage === "start") return { stage: "roll", reason: null };
  if (e === "ROLLED" && s.stage === "roll") return { stage: "stamp", reason: null };
  if (e === "STAMPED" && s.stage === "stamp") return { stage: "done", reason: "finished" };
  return s;
}

export function prefersReducedMotion(): boolean {
  try { return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}
