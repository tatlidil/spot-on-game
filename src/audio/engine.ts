// Spot On! procedural synth core: the mix graph, voice bookkeeping and the toy instruments every sound is built
// from. No audio files: oscillators, one shared noise buffer and one generated "bright room" reverb.
//
// Works on any BaseAudioContext, so tools/audio-lab can render through an OfflineAudioContext and measure.
//
//   one-shot voices ─► sfxIn ─► sfxVol ─┬────────────────────────────────► pre ─► HP 35 Hz ─► limiter ─► trim
//   (wet sends)    ─► wetIn ─► wetVol ─┐└► sfxSend ─┐                        ▲                          │
//   music layers ─► musicIn ─► duck ─► musicVol ─┬───┼────────────────────────┤               soft clipper (≤ -0.2 dBFS)
//                                               └► musicSend ─► verbIn ─► convolver ─► verbRet ─┘          ▼
//                                                                                                     destination
//
// Gain staging (measured with tools/audio-lab/check.ts, volumes at 1.0, before the limiter): single effects peak
// around -12..-6 dBFS, music sits around -28 dBFS RMS. The limiter only works when many sounds pile up, and the
// soft clipper after it guarantees the output never reaches full scale.

import { clamp, finite, holdAt } from './notes.ts';

export type Cat = 'ui' | 'fx' | 'tick' | 'bubble' | 'loop' | 'music';

/** Simultaneous voices per category. `drop` = refuse new voices at the cap, otherwise the oldest is stolen. */
const CAPS: Record<Cat, { n: number; drop: boolean }> = {
  ui: { n: 6, drop: false },
  fx: { n: 22, drop: false },
  tick: { n: 5, drop: true },
  bubble: { n: 10, drop: true },
  loop: { n: 12, drop: false },
  music: { n: 64, drop: true },
};

/** Schedule offset for sounds triggered "now" on the live context (keeps attacks intact). */
const LIVE_LATENCY = 0.008;

export interface Voice {
  cat: Cat;
  start: number;
  end: number;
  out: GainNode;
  nodes: AudioNode[];
  srcs: AudioScheduledSourceNode[];
  pending: number;
  done: boolean;
  dead: boolean;
}

export interface VoiceOpts {
  cat?: Cat;
  pan?: number;
  /** Extra reverb send on top of the bus send. */
  wet?: number;
  /** Destination instead of the sfx/music bus (music layers pass their own bus). */
  dest?: AudioNode;
  /** Initial gain of the voice output (default 1). */
  gain?: number;
}

export interface ToneOpts {
  type?: OscillatorType;
  /** Start frequency, gliding (exponentially) into `freq` over `glideT`. */
  from?: number;
  glideT?: number;
  /** End frequency, gliding from `freq` after the attack over `toT`. */
  to?: number;
  toT?: number;
  detune?: number;
  /** Connect into this node instead of the voice output. */
  dest?: AudioNode;
}

export interface NoiseOpts {
  type: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  amp: number;
  attack?: number;
  /** 'exp' (default) decays exponentially, 'lin' fades linearly to the end, 'rise' swells up and cuts at the end. */
  shape?: 'exp' | 'lin' | 'rise';
  dest?: AudioNode;
}

export interface EngineOptions {
  /** Default true. False routes the mix straight out, for measuring pre-limiter levels. */
  limiter?: boolean;
}

const volCurve = (v: number): number => {
  const x = clamp(finite(v, 0), 0, 1);
  return x * x;
};

export class Engine {
  readonly ctx: BaseAudioContext;
  readonly musicIn: GainNode;
  readonly pre: GainNode;
  readonly out: GainNode;
  readonly noiseBuf: AudioBuffer;
  /** Smoothed random signal (-1..1, ~35 Hz bandwidth) for paper grain / rubber creak modulation. */
  readonly grainBuf: AudioBuffer;

  protected sfxIn: GainNode;
  protected wetIn: GainNode;
  protected verbIn: GainNode;
  protected duckGain: GainNode;
  private sfxVol: GainNode;
  private wetVol: GainNode;
  private musicVol: GainNode;
  private voices: Voice[] = [];
  private cursor: number | null = null;
  private lastAt = new Map<string, number>();
  protected volMusic = 1;
  protected volSfx = 1;

  constructor(ctx: BaseAudioContext, opts: EngineOptions = {}) {
    this.ctx = ctx;
    const g = (v: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    this.noiseBuf = makeNoise(ctx, 2);
    this.grainBuf = makeGrain(ctx, 3);

    this.sfxIn = g(1);
    this.sfxVol = g(1);
    this.wetIn = g(1);
    this.wetVol = g(1);
    const sfxSend = g(0.1);
    this.musicIn = g(1);
    this.duckGain = g(1);
    this.musicVol = g(1);
    const musicSend = g(0.2);
    this.verbIn = g(1);
    const verbRet = g(0.5);
    this.pre = g(1);
    this.out = g(1);

    this.sfxIn.connect(this.sfxVol);
    this.sfxVol.connect(this.pre);
    this.sfxVol.connect(sfxSend);
    sfxSend.connect(this.verbIn);
    this.wetIn.connect(this.wetVol);
    this.wetVol.connect(this.verbIn);
    this.musicIn.connect(this.duckGain);
    this.duckGain.connect(this.musicVol);
    this.musicVol.connect(this.pre);
    this.musicVol.connect(musicSend);
    musicSend.connect(this.verbIn);

    const verb = ctx.createConvolver();
    verb.normalize = false;
    verb.buffer = makeRoom(ctx, 1.3);
    this.verbIn.connect(verb);
    verb.connect(verbRet);
    verbRet.connect(this.pre);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 35;
    hp.Q.value = 0.6;
    this.pre.connect(hp);

    if (opts.limiter === false) {
      hp.connect(this.out);
    } else {
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -9;
      lim.knee.value = 4;
      lim.ratio.value = 20;
      lim.attack.value = 0.001;
      lim.release.value = 0.15;
      // The compressor adds automatic makeup gain; the trim takes most of it back out.
      const trim = g(0.72);
      // Soft clipper: linear below 0.7, saturating smoothly towards 0.98. Input is scaled by 0.5 so the curve's
      // -1..1 domain covers signals up to ±2.
      const shIn = g(0.5);
      const sh = ctx.createWaveShaper();
      sh.curve = softClipCurve();
      sh.oversample = '2x';
      hp.connect(lim);
      lim.connect(trim);
      trim.connect(shIn);
      shIn.connect(sh);
      sh.connect(this.out);
    }
    this.out.connect(ctx.destination);
  }

  // ------------------------------------------------------------------ time, mix

  now(): number {
    return this.cursor ?? this.ctx.currentTime + LIVE_LATENCY;
  }

  /** Run `fn` with every sound it triggers scheduled at time `t` (offline renders, phrases). */
  at(t: number, fn: () => void): void {
    const prev = this.cursor;
    this.cursor = t;
    try {
      fn();
    } finally {
      this.cursor = prev;
    }
  }

  setVolumes(music: number, sfx: number): void {
    const t = this.ctx.currentTime;
    this.volMusic = volCurve(music);
    this.volSfx = volCurve(sfx);
    this.musicVol.gain.setTargetAtTime(this.volMusic, t, 0.05);
    this.sfxVol.gain.setTargetAtTime(this.volSfx, t, 0.05);
    this.wetVol.gain.setTargetAtTime(this.volSfx, t, 0.05);
  }

  sfxAudible(): boolean {
    return this.volSfx > 1e-5;
  }

  musicAudible(): boolean {
    return this.volMusic > 1e-5;
  }

  /** Smoothly lower (on) or restore the music. */
  duck(on: boolean): void {
    const p = this.duckGain.gain;
    const t = this.cursor ?? this.ctx.currentTime;
    holdAt(p, t);
    if (on) p.setTargetAtTime(0.3, t, 0.08);
    else p.setTargetAtTime(1, t, 0.35);
  }

  /** True at most once per `gap` seconds for `key` (rate limiting). */
  gate(key: string, gap: number): boolean {
    const t = this.now();
    const last = this.lastAt.get(key);
    if (last !== undefined && t - last < gap && t >= last) return false;
    this.lastAt.set(key, t);
    return true;
  }

  activeVoices(): number {
    return this.voices.filter((v) => !v.dead).length;
  }

  // ------------------------------------------------------------------ voices

  voice(t: number, o: VoiceOpts = {}): Voice | null {
    const ctx = this.ctx;
    const cat = o.cat ?? 'fx';
    if (this.voices.length > 80) this.sweep(this.ctx.currentTime);
    const cap = CAPS[cat];
    let count = 0;
    let oldest: Voice | null = null;
    for (const v of this.voices) {
      if (v.cat !== cat || v.done || v.end <= t) continue;
      count++;
      if (!oldest || v.start < oldest.start) oldest = v;
    }
    if (count >= cap.n) {
      if (cap.drop) return null;
      if (oldest) this.release(oldest, t, 0.015);
    }
    const out = ctx.createGain();
    out.gain.value = o.gain ?? 1;
    const v: Voice = { cat, start: t, end: t, out, nodes: [out], srcs: [], pending: 0, done: false, dead: false };
    let head: AudioNode = out;
    const pan = clamp(finite(o.pan, 0), -1, 1);
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      v.nodes.push(p);
      head = p;
    }
    const dest = o.dest ?? (cat === 'music' ? this.musicIn : this.sfxIn);
    head.connect(dest);
    const wet = finite(o.wet, 0);
    if (wet > 0) {
      const w = ctx.createGain();
      w.gain.value = wet;
      head.connect(w);
      w.connect(cat === 'music' ? this.verbIn : this.wetIn);
      v.nodes.push(w);
    }
    this.voices.push(v);
    return v;
  }

  /** Register a source; when every source of the voice has ended, its nodes are disconnected. */
  track(v: Voice, src: AudioScheduledSourceNode, stopAt: number, extra: AudioNode[]): void {
    v.srcs.push(src);
    v.nodes.push(src, ...extra);
    v.pending++;
    if (stopAt > v.end) v.end = stopAt;
    src.onended = () => {
      v.pending--;
      if (v.pending <= 0) this.cleanup(v);
    };
  }

  /** Extra nodes belonging to a voice (filters, LFO gains) so cleanup disconnects them too. */
  own(v: Voice, ...nodes: AudioNode[]): void {
    v.nodes.push(...nodes);
  }

  /** Fade a voice out from `t` (time constant `tau`) and stop its sources. */
  release(v: Voice, t: number, tau: number): void {
    if (v.done) return;
    v.done = true;
    try {
      const p = v.out.gain;
      holdAt(p, t);
      p.setTargetAtTime(0, t, tau);
      const stop = t + tau * 6 + 0.02;
      for (const s of v.srcs) {
        try {
          s.stop(Math.min(stop, Math.max(v.end, t + 0.001)));
        } catch {
          /* already stopped */
        }
      }
      if (v.srcs.length === 0) this.cleanup(v);
    } catch {
      /* ignore */
    }
  }

  private cleanup(v: Voice): void {
    if (v.dead) return;
    v.dead = true;
    v.done = true;
    for (const n of v.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  /** Safety net for voices whose `ended` never fired (e.g. a context suspended for a long time). */
  private sweep(t: number): void {
    for (const v of this.voices.slice()) if (v.end < t - 3) this.cleanup(v);
  }

  // ------------------------------------------------------------------ building blocks

  /** One enveloped oscillator: linear attack, exponential decay (`decay` = time to -60 dB). */
  tone(v: Voice, t: number, freq: number, amp: number, attack: number, decay: number, o: ToneOpts = {}): void {
    const nyq = this.ctx.sampleRate * 0.45;
    if (!(freq > 20) || freq > nyq || !(amp > 0.0003)) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    const fq = osc.frequency;
    if (o.from && o.from > 20) {
      fq.setValueAtTime(clamp(o.from, 20, nyq), t);
      fq.exponentialRampToValueAtTime(freq, t + (o.glideT ?? 0.02));
    } else {
      fq.setValueAtTime(freq, t);
    }
    if (o.to && o.to > 20) {
      const s = t + Math.max(attack, o.from ? (o.glideT ?? 0.02) : 0);
      fq.setValueAtTime(freq, s);
      fq.exponentialRampToValueAtTime(clamp(o.to, 20, nyq), s + (o.toT ?? decay));
    }
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + Math.max(0.0008, attack));
    g.gain.setTargetAtTime(0, t + attack, decay / 6.9);
    osc.connect(g);
    g.connect(o.dest ?? v.out);
    const stop = t + attack + decay + 0.03;
    osc.start(t);
    osc.stop(stop);
    this.track(v, osc, stop, [g]);
  }

  /** Filtered noise with an envelope and an optional filter sweep. */
  noise(v: Voice, t: number, dur: number, o: NoiseOpts): void {
    if (!(o.amp > 0.0003) || !(dur > 0.001)) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    const nyq = ctx.sampleRate * 0.45;
    f.frequency.setValueAtTime(clamp(o.f0, 30, nyq), t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(clamp(o.f1, 30, nyq), t + dur);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const a = Math.max(0.0008, o.attack ?? 0.002);
    g.gain.setValueAtTime(0, t);
    let stop: number;
    if (o.shape === 'rise') {
      // Reverse-style swell: slow exponential-ish rise, then a 15 ms fade at the end.
      g.gain.linearRampToValueAtTime(o.amp * 0.05, t + dur * 0.15);
      g.gain.exponentialRampToValueAtTime(o.amp, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.015);
      stop = t + dur + 0.03;
    } else if (o.shape === 'lin') {
      g.gain.linearRampToValueAtTime(o.amp, t + a);
      g.gain.linearRampToValueAtTime(0, t + Math.max(dur, a + 0.002));
      stop = t + dur + 0.02;
    } else {
      g.gain.linearRampToValueAtTime(o.amp, t + a);
      g.gain.setTargetAtTime(0, t + a, Math.max(0.002, (dur - a) / 6.9));
      stop = t + dur + 0.03;
    }
    src.connect(f);
    f.connect(g);
    g.connect(o.dest ?? v.out);
    src.start(t, Math.random() * 1.6);
    src.stop(stop);
    this.track(v, src, stop, [f, g]);
  }

  // ------------------------------------------------------------------ toy instruments (each one voice)

  /** Marimba bar: warm fundamental with the 4th-harmonic "tok", a soft mallet thump. */
  marimba(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number; bright?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const d = o.decay ?? clamp(0.9 - (f - 300) / 2000, 0.3, 0.9);
    const b = clamp(o.bright ?? 0.5, 0, 1);
    this.tone(v, t, f, amp, 0.002, d, { from: f * 1.015, glideT: 0.02 });
    this.tone(v, t, f * 3.98, amp * (0.1 + 0.25 * b), 0.001, d * 0.18);
    // A tiny octave keeps low notes alive on phone speakers.
    if (f < 450) this.tone(v, t, f * 2, amp * 0.18, 0.002, d * 0.4);
    if (b > 0.5) this.tone(v, t, f * 9.9, amp * 0.06 * (b - 0.5), 0.001, d * 0.05);
    this.noise(v, t, 0.012, { type: 'bandpass', f0: Math.min(f * 3, 6000), q: 1, amp: amp * 0.3, attack: 0.0008 });
  }

  /** Glockenspiel / toy bells: bright, ringing, a touch of shimmer. */
  glock(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number } = {}): void {
    const v = this.voice(t, { wet: 0.35, ...o });
    if (!v) return;
    const d = o.decay ?? 1.1;
    this.tone(v, t, f, amp, 0.001, d);
    this.tone(v, t, f * 1.0015, amp * 0.3, 0.001, d * 0.8);
    this.tone(v, t, f * 2.76, amp * 0.28, 0.001, d * 0.25);
    this.tone(v, t, f * 5.4, amp * 0.1, 0.0008, d * 0.09);
    this.noise(v, t, 0.006, { type: 'highpass', f0: 7000, amp: amp * 0.2, attack: 0.0006 });
  }

  /** Kalimba tine: pure with a light metallic overtone. */
  kalimba(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number; bright?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const b = clamp(o.bright ?? 0.4, 0, 1);
    const d = o.decay ?? 0.9;
    this.tone(v, t, f, amp, 0.003, d);
    this.tone(v, t, f * 2.003, amp * (0.08 + 0.12 * b + 0.15 * clamp((450 - f) / 200, 0, 1)), 0.002, d * 0.4);
    this.tone(v, t, f * 5.43, amp * (0.04 + 0.12 * b), 0.001, d * 0.1);
    this.noise(v, t, 0.01, { type: 'bandpass', f0: Math.min(f * 5, 9000), q: 1.4, amp: amp * 0.3, attack: 0.0008 });
  }

  /** Plucked nylon string / pizzicato (short decay). */
  pluck(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number; bright?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const d = o.decay ?? 0.7;
    const b = clamp(o.bright ?? 0.5, 0, 1);
    const H: [number, number, number][] = [
      [1, 1, 1],
      [2, 0.45, 0.55],
      [3, 0.22 + 0.15 * b, 0.32],
      [4, 0.08 + 0.1 * b, 0.2],
      [5, 0.04 + 0.06 * b, 0.13],
    ];
    for (const [r, a, k] of H) this.tone(v, t, f * r * (1 + (r - 1) * 0.0006), amp * a, 0.002, d * k, r === 1 ? { from: f * 1.006, glideT: 0.03 } : {});
    this.noise(v, t, 0.008, { type: 'bandpass', f0: Math.min(f * 4, 7000), q: 0.9, amp: amp * 0.25, attack: 0.0006 });
  }

  /** Soft electric piano (Rhodes-ish): round fundamental, bell-like tine ping at the attack. */
  epiano(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const d = o.decay ?? 1.6;
    this.tone(v, t, f, amp, 0.004, d);
    this.tone(v, t, f * 2.001, amp * 0.22, 0.003, d * 0.35);
    this.tone(v, t, f * 3, amp * 0.06, 0.002, d * 0.2);
    this.tone(v, t, f * 7.02, amp * 0.05, 0.001, d * 0.04);
  }

  /** Woodblock / temple block: hollow knock. */
  wood(t: number, f: number, amp: number, o: VoiceOpts & { decay?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const d = o.decay ?? 0.1;
    this.tone(v, t, f, amp, 0.0012, d, { from: f * 1.06, glideT: 0.012 });
    this.tone(v, t, f * 2.47, amp * 0.28, 0.0008, d * 0.45);
    this.tone(v, t, f * 0.5, amp * 0.12, 0.002, d * 0.6);
    this.noise(v, t, 0.012, { type: 'bandpass', f0: Math.min(f * 2.2, 7000), q: 1.6, amp: amp * 0.5, attack: 0.0006 });
  }

  /** Low soft thump with a falling pitch; the octave keeps it audible on phone speakers. */
  thump(t: number, f0: number, f1: number, dur: number, amp: number, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    this.tone(v, t, f1, amp, 0.003, dur, { from: f0, glideT: dur * 0.3 });
    this.tone(v, t, f1 * 2, amp * 0.4, 0.003, dur * 0.55, { from: f0 * 2, glideT: dur * 0.25 });
    this.tone(v, t, f1 * 3.1, amp * 0.12, 0.002, dur * 0.3, { from: f0 * 3.1, glideT: dur * 0.2 });
  }

  /** Airy noise swish with a filter sweep and an optional pan sweep. */
  swish(t: number, dur: number, f0: number, f1: number, amp: number, o: VoiceOpts & { q?: number; panTo?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    let dest: AudioNode = v.out;
    if (o.panTo !== undefined && typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.setValueAtTime(clamp(-o.panTo, -1, 1), t);
      p.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), t + dur);
      p.connect(v.out);
      this.own(v, p);
      dest = p;
    }
    this.noise(v, t, dur, { type: 'bandpass', f0, f1, q: o.q ?? 1.2, amp, attack: dur * 0.45, shape: 'lin', dest });
  }

  /** Hand clap: three fast bursts and a short room tail. */
  clap(t: number, amp: number, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const f = 1100 + Math.random() * 300;
    for (let i = 0; i < 3; i++) this.noise(v, t + i * 0.009, 0.012, { type: 'bandpass', f0: f, q: 1.3, amp: amp * (0.7 + i * 0.12), attack: 0.0008 });
    this.noise(v, t + 0.026, 0.11, { type: 'bandpass', f0: f * 1.1, q: 0.9, amp: amp * 0.75, attack: 0.001 });
  }

  /** Shaker / brush tick: soft-attack high noise. */
  shaker(t: number, amp: number, dur = 0.06, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    this.noise(v, t, dur, { type: 'bandpass', f0: 6500, q: 0.7, amp, attack: dur * 0.35 });
  }

  /** Brush swish across a snare head. */
  brush(t: number, amp: number, dur = 0.16, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    this.noise(v, t, dur, { type: 'bandpass', f0: 2600, f1: 4200, q: 0.5, amp, attack: dur * 0.3, shape: 'lin' });
  }

  /** Soft round kick. */
  kick(t: number, amp: number, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    this.tone(v, t, 52, amp, 0.003, 0.28, { from: 120, glideT: 0.05 });
    this.tone(v, t, 104, amp * 0.3, 0.003, 0.12, { from: 220, glideT: 0.04 });
  }

  /** Upright-ish bass note: fundamental plus harmonics so it reads on small speakers. */
  bass(t: number, f: number, amp: number, dur: number, o: VoiceOpts = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    this.tone(v, t, f, amp, 0.008, dur, { from: f * 1.012, glideT: 0.04 });
    this.tone(v, t, f * 2, amp * 0.6, 0.006, dur * 0.6);
    this.tone(v, t, f * 3, amp * 0.25, 0.005, dur * 0.35);
    this.tone(v, t, f * 4, amp * 0.06, 0.004, dur * 0.2);
    this.noise(v, t, 0.02, { type: 'lowpass', f0: 900, q: 0.6, amp: amp * 0.18, attack: 0.002 });
  }

  /** Sustained soft pad note (sine + gentle triangle) with slow attack and release. */
  pad(t: number, f: number, amp: number, hold: number, o: VoiceOpts & { attack?: number; release?: number } = {}): void {
    const v = this.voice(t, o);
    if (!v) return;
    const ctx = this.ctx;
    const a = o.attack ?? 0.6;
    const r = o.release ?? 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + a);
    g.gain.setValueAtTime(amp, t + a + Math.max(0, hold));
    g.gain.linearRampToValueAtTime(0, t + a + Math.max(0, hold) + r);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    lp.Q.value = 0.5;
    g.connect(lp);
    lp.connect(v.out);
    this.own(v, g, lp);
    const stop = t + a + hold + r + 0.05;
    const mk = (type: OscillatorType, mul: number, lvl: number, det: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = f * mul;
      osc.detune.value = det;
      const og = ctx.createGain();
      og.gain.value = lvl;
      osc.connect(og);
      og.connect(g);
      osc.start(t);
      osc.stop(stop);
      this.track(v, osc, stop, [og]);
    };
    mk('sine', 1, 0.75, -4);
    mk('triangle', 1, 0.35, 5);
    mk('sine', 2, 0.12, 2);
  }
}

// ------------------------------------------------------------------ buffers

function makeNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Slow random wobble (-1..1): white noise through two one-pole lowpasses at ~35 Hz, normalised, loop-safe. */
function makeGrain(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const k = 1 - Math.exp((-2 * Math.PI * 35) / sr);
  let a = 0;
  let b = 0;
  let peak = 1e-6;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < len; i++) {
      a += k * (Math.random() * 2 - 1 - a);
      b += k * (a - b);
      if (pass === 1) {
        d[i] = b;
        peak = Math.max(peak, Math.abs(b));
      }
    }
  }
  // Crossfade the end into the start so the loop has no step.
  const fade = Math.floor(sr * 0.05);
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    d[len - fade + i] = d[len - fade + i] * (1 - w) + d[i] * w;
  }
  for (let i = 0; i < len; i++) d[i] /= peak;
  return buf;
}

/** Bright little room: a few early reflections and a short, airy diffuse tail (~1 s RT60). */
function makeRoom(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  const early = [0.011, 0.017, 0.023, 0.031, 0.041, 0.053];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const x = Math.random() * 2 - 1;
      const k = 0.55 * Math.exp(-t * 2.2) + 0.2;
      lp += k * (x - lp);
      const env = Math.exp((-t * 6.9) / 0.95) * Math.min(1, t / 0.02);
      const tail = i > len - sr * 0.05 ? (len - i) / (sr * 0.05) : 1;
      d[i] = lp * env * tail * 0.32;
    }
    for (const [j, e] of early.entries()) {
      const i = Math.floor((e + (ch ? 0.0023 : 0)) * sr);
      if (i < len) d[i] += (j % 2 ? -1 : 1) * 0.3 * Math.exp(-e * 25);
    }
  }
  return buf;
}

function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2; // the shaper input is pre-scaled by 0.5
    const ax = Math.abs(x);
    const y = ax < 0.7 ? ax : 0.7 + 0.28 * Math.tanh((ax - 0.7) / 0.28);
    c[i] = Math.sign(x) * y;
  }
  return c;
}
