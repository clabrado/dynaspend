// Intro machine. Pure, so skip / reduced-motion / disabled behaviour is tested without a DOM.
//  start (gesture gate) -> play (timed beats) -> done
// Esc skips from any stage; Enter skips while playing (on the start screen Enter presses Start).
export type Stage = "start" | "play" | "done";
export type IntroEvent = "START" | "FINISHED" | "SKIP";
export interface IntroState { stage: Stage; reason: "finished" | "skipped" | "reduced-motion" | "disabled" | null }

/** The beats of the intro, in order. `at` is ms after the gesture. The count and everything after it wait for the real spend. */
export const BEATS = [
  { name: "meter", at: 0 },      // the ruled meter draws across; a low pad swells
  { name: "count", at: 300 },    // the real period spend counts up as the bar fills
  { name: "land", at: 1900 },    // the figure has landed: two-note chime
  { name: "mark", at: 2400 },    // DynaSpend wordmark and Dynatrace mark
  { name: "exit", at: 3350 },    // wipe into the app
] as const;
export type BeatName = (typeof BEATS)[number]["name"];
export const FIRST_GATED = BEATS.findIndex((b) => b.name === "count");
/** How long the count takes, in ms (count beat to land beat). */
export const COUNT_MS = BEATS[2].at - BEATS[1].at;
export const END_MS = 3850;

export function initialIntro(o: { reducedMotion: boolean; disabled: boolean }): IntroState {
  if (o.disabled) return { stage: "done", reason: "disabled" };
  if (o.reducedMotion) return { stage: "done", reason: "reduced-motion" };
  return { stage: "start", reason: null };
}

export function introReducer(s: IntroState, e: IntroEvent): IntroState {
  if (s.stage === "done") return s;
  if (e === "SKIP") return { stage: "done", reason: "skipped" };
  if (e === "START" && s.stage === "start") return { stage: "play", reason: null };
  if (e === "FINISHED" && s.stage === "play") return { stage: "done", reason: "finished" };
  return s;
}

export function prefersReducedMotion(): boolean {
  try { return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** Smooth deceleration for the count: fast start, gentle landing. `p` is clamped to 0..1. */
export const easeOut = (p: number): number => 1 - (1 - Math.min(Math.max(p, 0), 1)) ** 3;
