// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMuted, MUTE_KEY, setMuted } from "../sound/mute";
import { CHIME, MASTER_GAIN, SWELL, Synth } from "../sound/synth";

afterEach(() => localStorage.clear());

// A recording fake AudioContext: counts oscillators and noise buffers so we can prove each cue makes sound (or none when muted).
function fakeCtx() {
  const log = { osc: 0, noise: 0, started: 0, types: [] as string[] };
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const node = () => ({ connect: vi.fn(), ...Object.fromEntries(["gain", "frequency", "Q", "threshold", "knee", "ratio", "attack", "release"].map((k) => [k, param()])) });
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: "running", destination: {}, resume: vi.fn(),
    createGain: () => node(), createDynamicsCompressor: () => node(), createBiquadFilter: () => ({ ...node(), type: "" }),
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => { log.noise++; return { ...node(), buffer: null, start: () => { log.started++; } }; },
    createOscillator: () => { log.osc++; const o = { ...node(), start: () => { log.started++; }, stop: vi.fn() } as Record<string, unknown>; let ty = ""; Object.defineProperty(o, "type", { get: () => ty, set: (v: string) => { ty = v; log.types.push(v); } }); return o; },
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
  const cues = ["swell", "chime", "soft"] as const;
  it("has no audio without a factory, and never throws", () => {
    const s = new Synth(null);
    expect(s.unlock()).toBe(false);
    for (const m of cues) expect(() => s[m]()).not.toThrow();
  });
  it("makes no sound before unlock", () => {
    const { ctx, log } = fakeCtx(); const s = new Synth(() => ctx);
    s.chime(); s.swell();
    expect(log.osc + log.noise).toBe(0);
  });
  it("every cue makes sound once unlocked, and a muted synth makes none", () => {
    for (const cue of cues) {
      localStorage.clear(); // setMuted persists, so reset between cues
      const { ctx, log } = fakeCtx(); const s = new Synth(() => ctx);
      expect(s.unlock()).toBe(true); s[cue]();
      expect(log.osc, cue).toBeGreaterThan(0);
      expect(log.started).toBe(log.osc);
      const m = fakeCtx(); const q = new Synth(() => m.ctx); q.unlock(); q.setMuted(true); q[cue]();
      expect(m.log.osc + m.log.noise, `${cue} muted`).toBe(0);
    }
  });
  it("is soft: sine tones only, no noise, moderate master gain, chime is two ascending notes", () => {
    for (const cue of cues) {
      localStorage.clear();
      const { ctx, log } = fakeCtx(); const s = new Synth(() => ctx); s.unlock(); s[cue]();
      expect(log.noise, cue).toBe(0);
      expect(new Set(log.types), cue).toEqual(new Set(["sine"]));
    }
    expect(MASTER_GAIN).toBeGreaterThanOrEqual(0.2); expect(MASTER_GAIN).toBeLessThanOrEqual(0.3);
    expect(CHIME).toHaveLength(2); expect(CHIME[1].freq).toBeGreaterThan(CHIME[0].freq);
    expect(SWELL.every((n) => n.freq < 200)).toBe(true);
  });
});
