// Original WebAudio synthesis for the intro: soft sine tones only, no noise, nothing percussive.
//   swell()  a quiet low pad (two sines a fifth apart) that opens slowly under the meter
//   chime()  a gentle two-note confirmation when the figure lands
//   soft()   one quiet note under the wordmark
// The master gain (about 0.25) runs through a soft limiter. The AudioContext is created on the first user gesture (unlock),
// as browsers require.
import { getMuted, setMuted } from "./mute";

export interface Note { freq: number; at: number; dur: number; gain: number }

export const MASTER_GAIN = 0.25;
/** Pad: A2 and E3, a fifth apart, opening over about a second and a half. */
export const SWELL: readonly Note[] = [
  { freq: 110, at: 0, dur: 2.6, gain: 0.5 },
  { freq: 164.81, at: 0.1, dur: 2.4, gain: 0.32 },
];
/** Chime: E5 then B5 (a fifth up), each with a faint octave. */
export const CHIME: readonly Note[] = [
  { freq: 659.25, at: 0, dur: 0.9, gain: 0.34 },
  { freq: 987.77, at: 0.16, dur: 1.2, gain: 0.3 },
];
export const SOFT: Note = { freq: 493.88, at: 0, dur: 0.8, gain: 0.18 };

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
        lim.threshold.value = -12; lim.knee.value = 10; lim.ratio.value = 10; lim.attack.value = 0.005; lim.release.value = 0.2;
        this.master.connect(lim); lim.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return true;
    } catch { return false; }
  }

  private live(): boolean { return !this.muted && !!this.ctx && !!this.master; }

  /** One sine with a smooth attack and a smooth release. */
  private tone(n: Note, attack: number): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + n.at;
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = "sine"; osc.frequency.setValueAtTime(n.freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(n.gain, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + n.dur + 0.05);
  }

  /** Quiet low pad under the meter. */
  swell(): void {
    if (!this.live()) return;
    for (const n of SWELL) this.tone(n, 1.4);
  }

  /** Two soft notes, the second a fifth above the first. */
  chime(): void {
    if (!this.live()) return;
    for (const n of CHIME) { this.tone(n, 0.02); this.tone({ ...n, freq: n.freq * 2, gain: n.gain * 0.12, dur: n.dur * 0.6 }, 0.02); }
  }

  /** One quiet note. */
  soft(): void {
    if (!this.live()) return;
    this.tone(SOFT, 0.03);
  }
}

function defaultFactory(): (() => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const C = w.AudioContext ?? w.webkitAudioContext;
  return C ? () => new C() : null;
}
