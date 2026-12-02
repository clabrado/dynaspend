// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMuted, MUTE_KEY, setMuted } from "../sound/mute";
import { BELL_PARTIALS, COIN_PITCHES, MASTER_GAIN, RISE, Synth } from "../sound/synth";

afterEach(() => localStorage.clear());

// A recording fake AudioContext: counts oscillators and noise buffers so we can prove each cue makes sound (or none when muted).
function fakeCtx() {
  const log = { osc: 0, noise: 0, started: 0 };
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const node = () => ({ connect: vi.fn(), ...Object.fromEntries(["gain", "frequency", "Q", "threshold", "knee", "ratio", "attack", "release"].map((k) => [k, param()])) });
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: "running", destination: {}, resume: vi.fn(),
    createGain: () => node(), createDynamicsCompressor: () => node(), createBiquadFilter: () => ({ ...node(), type: "" }),
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => { log.noise++; return { ...node(), buffer: null, start: () => { log.started++; } }; },
    createOscillator: () => { log.osc++; return { ...node(), type: "", start: () => { log.started++; }, stop: vi.fn() }; },
  };
  return { ctx: ctx as unknown as AudioContext, log };
}

describe("mute", () => {
  it("persists and defaults to sound on", () => {
    expect(getMuted()).toBe(false);
    setMuted(true);
    expect(localStorage.getItem(MUTE_KEY)).toBe("1");
    expect(getMuted()).toBe(true);
    expect(MUTE_KEY).toBe("dynaspend.mute.v1");
  });
});

describe("synth", () => {
  it("has no audio without a factory, and never throws", () => {
    const s = new Synth(null);
    expect(s.unlock()).toBe(false);
    for (const m of ["thump", "coins", "chaChing", "rise", "bass"] as const) expect(() => s[m]()).not.toThrow();
  });
  it("makes no sound before unlock", () => {
    const { ctx, log } = fakeCtx(); const s = new Synth(() => ctx);
    s.chaChing(); s.bass();
    expect(log.osc + log.noise).toBe(0);
  });
  it("every cue makes sound once unlocked, and a muted synth makes none", () => {
    for (const cue of ["thump", "coins", "chaChing", "rise", "bass"] as const) {
      localStorage.clear(); // setMuted persists, so reset between cues
      const { ctx, log } = fakeCtx(); const s = new Synth(() => ctx);
      expect(s.unlock()).toBe(true); s[cue]();
      expect(log.osc + log.noise, cue).toBeGreaterThan(0);
      expect(log.started).toBe(log.osc + log.noise);
      const m = fakeCtx(); const q = new Synth(() => m.ctx); q.unlock(); q.setMuted(true); q[cue]();
      expect(m.log.osc + m.log.noise, `${cue} muted`).toBe(0);
    }
  });
  it("is louder than the old master, rises in pitch, and the bell is inharmonic", () => {
    expect(MASTER_GAIN).toBeGreaterThan(0.16);
    for (let i = 1; i < RISE.length; i++) expect(RISE[i].freq).toBeGreaterThan(RISE[i - 1].freq);
    expect(BELL_PARTIALS.some((p) => !Number.isInteger(p.ratio))).toBe(true);
    expect(COIN_PITCHES.length).toBeGreaterThan(8);
  });
});
