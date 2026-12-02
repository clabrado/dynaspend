// Original WebAudio synthesis for the intro. Nothing is sampled or reused from any other app. Everything is built
// from oscillators, filtered noise and gain envelopes:
//   thump()   sub drop for the $ slam
//   coins()   cascade of bright metallic pings (inharmonic partials) with a few clatter ticks
//   chaChing()register: a bell strike (two inharmonic partials) plus a drawer slide (noise sweep) and a latch click
//   rise()    rising major tones that climb into the wordmark
//   bass()    the final low hit: pitch-dropping sine, a sub layer and a noise crack
// The master gain runs through a soft limiter so the louder mix does not clip. The AudioContext is created on the
// first user gesture (unlock), as browsers require.
import { getMuted, setMuted } from "./mute";

export interface Note { freq: number; at: number; dur: number; gain: number }

/** Rising success tones: C5 E5 G5 C6 E6, climbing in even steps. */
export const RISE: readonly Note[] = [
  { freq: 523.25, at: 0.0, dur: 0.28, gain: 0.5 },
  { freq: 659.25, at: 0.14, dur: 0.28, gain: 0.5 },
  { freq: 783.99, at: 0.28, dur: 0.28, gain: 0.5 },
  { freq: 1046.5, at: 0.42, dur: 0.34, gain: 0.55 },
  { freq: 1318.51, at: 0.56, dur: 0.9, gain: 0.6 },
];
/** Bell partials of the register: ratios are inharmonic on purpose, so it rings like metal. */
export const BELL_PARTIALS: readonly { ratio: number; gain: number; dur: number }[] = [
  { ratio: 1, gain: 1, dur: 1.1 }, { ratio: 2.76, gain: 0.55, dur: 0.7 }, { ratio: 5.4, gain: 0.3, dur: 0.4 }, { ratio: 8.93, gain: 0.15, dur: 0.25 },
];
export const BELL_HZ = 1760;
export const MASTER_GAIN = 0.42;
/** Cascade: pitches (Hz) of the pings, in order. Deterministic so the sound is the same each play. */
export const COIN_PITCHES: readonly number[] = [2349, 2794, 2093, 3136, 2637, 3520, 2489, 3322, 2960, 3729, 2794, 4186, 3136, 3951];

type Ctor = new () => AudioContext;

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted: boolean;
  constructor(private readonly make: (() => AudioContext) | null = defaultFactory()) { this.muted = getMuted(); }

  get isMuted(): boolean { return this.muted; }
  setMuted(m: boolean): void { this.muted = m; setMuted(m); if (this.master) this.master.gain.value = m ? 0 : MASTER_GAIN; }

  /** Call from a click or key handler. Returns false when this browser has no WebAudio. */
  unlock(): boolean {
    if (!this.make) return false;
    try {
      this.ctx ??= this.make();
      if (!this.master) {
        this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
        const lim = this.ctx.createDynamicsCompressor();
        lim.threshold.value = -10; lim.knee.value = 8; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.12;
        this.master.connect(lim); lim.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return true;
    } catch { return false; }
  }

  private live(): boolean { return !this.muted && !!this.ctx && !!this.master; }

  private tone(freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine", glideTo?: number): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.03);
  }

  private noise(at: number, dur: number, gain: number, f0: number, f1: number, type: BiquadFilterType = "bandpass", q = 1): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime + at;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  }

  /** The $ slam: a short sub drop and a noise crack. */
  thump(): void {
    if (!this.live()) return;
    this.tone(150, 0, 0.35, 0.9, "sine", 42);
    this.noise(0, 0.12, 0.5, 1800, 300, "lowpass");
  }

  /** Coin cascade: pings that speed up, with clatter between. `span` seconds long. */
  coins(span = 1.0): void {
    if (!this.live()) return;
    const n = COIN_PITCHES.length;
    COIN_PITCHES.forEach((hz, i) => {
      const at = span * (i / n) ** 0.85;
      this.tone(hz, at, 0.22, 0.34, "sine");
      this.tone(hz * 2.41, at, 0.1, 0.14, "sine");
      this.noise(at, 0.03, 0.22, 7000, 4000, "highpass");
    });
  }

  /** Cha-ching: drawer slide and latch, then the bell. */
  chaChing(): void {
    if (!this.live()) return;
    this.noise(0, 0.16, 0.5, 600, 3200, "bandpass", 2);   // drawer slide
    this.noise(0.15, 0.03, 0.8, 3000, 1500, "highpass");  // latch click
    BELL_PARTIALS.forEach((p) => this.tone(BELL_HZ * p.ratio, 0.17, p.dur, 0.55 * p.gain, "sine"));
    this.tone(BELL_HZ * 1.5, 0.3, 0.9, 0.28, "sine"); // second, a fifth up: the "ching"
  }

  /** Rising success tones. */
  rise(): void {
    if (!this.live()) return;
    for (const n of RISE) {
      this.tone(n.freq, n.at, n.dur, n.gain * 0.6, "triangle");
      this.tone(n.freq * 2, n.at, n.dur * 0.6, n.gain * 0.2, "sine");
    }
  }

  /** The last hit: pitch-dropping body, a sub and a crack. */
  bass(): void {
    if (!this.live()) return;
    this.tone(110, 0, 0.9, 1.0, "sine", 36);
    this.tone(55, 0, 1.1, 0.8, "sine", 30);
    this.tone(220, 0, 0.25, 0.35, "sawtooth", 60);
    this.noise(0, 0.2, 0.6, 3000, 200, "lowpass");
  }
}

function defaultFactory(): (() => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const C = w.AudioContext ?? w.webkitAudioContext;
  return C ? () => new C() : null;
}
