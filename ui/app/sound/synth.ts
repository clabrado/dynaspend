// Original WebAudio synthesis for the intro. Nothing is sampled or reused from any other app: a mechanical tick
// (a filtered noise click plus a short blip), a bright two-note coin chime, and a rising major-third reward arpeggio.
// Master volume is modest. The AudioContext is created on the first user gesture (unlock), as browsers require.
import { getMuted, setMuted } from "./mute";

export interface Note { freq: number; at: number; dur: number; gain: number }

/** B5 then E6: a bright two-note "coin". */
export const COIN: readonly Note[] = [
  { freq: 987.77, at: 0, dur: 0.1, gain: 0.5 },
  { freq: 1318.51, at: 0.09, dur: 0.55, gain: 0.5 },
];
/** C5 E5 G5 C6: rises by a major third first, then fills the chord. */
export const ARPEGGIO: readonly Note[] = [
  { freq: 523.25, at: 0.3, dur: 0.22, gain: 0.34 },
  { freq: 659.25, at: 0.4, dur: 0.22, gain: 0.34 },
  { freq: 783.99, at: 0.5, dur: 0.22, gain: 0.34 },
  { freq: 1046.5, at: 0.6, dur: 0.6, gain: 0.38 },
];
export const MASTER_GAIN = 0.16;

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
      if (!this.master) { this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : MASTER_GAIN; this.master.connect(this.ctx.destination); }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return true;
    } catch { return false; }
  }

  private tone(n: Note, type: OscillatorType = "triangle", t0 = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + t0 + n.at;
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type; osc.frequency.value = n.freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(n.gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + n.dur + 0.02);
  }

  /** One odometer wheel landing. */
  tick(): void {
    if (this.muted || !this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.025);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = 2400; f.Q.value = 1.2; g.gain.value = 0.9;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
    this.tone({ freq: 1180, at: 0, dur: 0.04, gain: 0.25 }, "square");
  }

  /** The ALLOCATED stamp: coin chime, then the reward arpeggio. */
  stamp(): void {
    if (this.muted) return;
    for (const n of COIN) this.tone(n, "sine");
    for (const n of ARPEGGIO) this.tone(n, "triangle");
  }
}

function defaultFactory(): (() => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const C = w.AudioContext ?? w.webkitAudioContext;
  return C ? () => new C() : null;
}
