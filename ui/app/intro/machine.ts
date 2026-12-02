// Intro machine. Pure, so skip / reduced-motion / disabled behaviour is tested without a DOM.
//  start (gesture gate) -> play (timed beats) -> done
// Esc skips from any stage; Enter skips while playing (on the start screen Enter presses Start).
export type Stage = "start" | "play" | "done";
export type IntroEvent = "START" | "FINISHED" | "SKIP";
export interface IntroState { stage: Stage; reason: "finished" | "skipped" | "reduced-motion" | "disabled" | null }

/** The cuts of the intro, in order. `at` is ms after the gesture. The number and everything after it wait for the real spend. */
export const BEATS = [
  { name: "dollar", at: 0 },     // giant $ slams in, thump
  { name: "cascade", at: 650 },  // coins rain, digits scramble
  { name: "number", at: 1700 },  // the real spend slams in, cha-ching
  { name: "wordmark", at: 2900 },// DynaSpend hit
  { name: "mark", at: 3800 },    // Dynatrace mark, final bass hit
  { name: "exit", at: 5000 },    // wipe out
] as const;
export type BeatName = (typeof BEATS)[number]["name"];
export const FIRST_GATED = BEATS.findIndex((b) => b.name === "number");
export const END_MS = 5500;
/** Hard ceiling on flashes: no two flashes closer than this, so at most 3 per second. */
export const MIN_FLASH_GAP_MS = 340;
/** Beats that fire a full-screen flash. */
export const FLASH_BEATS: readonly BeatName[] = ["dollar", "number", "wordmark", "mark"];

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

/** Digits of `text` that are still scrambled `p` (0..1) of the way through the resolve; resolves left to right. */
export function scramble(text: string, p: number, rnd: () => number = Math.random): string {
  const digits = [...text].filter((c) => c >= "0" && c <= "9").length;
  const keep = Math.floor(Math.min(Math.max(p, 0), 1) * digits);
  let seen = 0;
  return [...text].map((c) => {
    if (c < "0" || c > "9") return c;
    return seen++ < keep ? c : String(Math.floor(rnd() * 10));
  }).join("");
}
