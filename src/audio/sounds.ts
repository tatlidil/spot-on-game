// Every Spot On! sound, built on the Engine's toy instruments. Pitched sounds live in F major so they always sit
// nicely on top of the music. `Bank` runs on any BaseAudioContext (the live wrapper in index.ts, or an
// OfflineAudioContext in tools/audio-lab).
//
// Continuous sounds (pen, pour, inflate, slide) are one long-lived voice each whose parameters follow the *Level
// calls; pour bubbles and balloon creaks are scheduled by pump(until), which the live wrapper calls every 50 ms.

import type { Sfx, Tier } from './api.ts';
import { Engine } from './engine.ts';
import type { EngineOptions, Voice } from './engine.ts';
import { Music } from './music.ts';
import type { MusicMode } from './music.ts';
import { clamp, finite, majorStep, mtof, rnd, vary } from './notes.ts';

/** The sound methods of the Sfx contract (lifecycle methods live in the wrapper). */
export type SoundMethods = Omit<Sfx, 'unlock' | 'suspend' | 'resume' | 'setVolumes'>;

/** F-major scale degree (0 = F4) to Hz. */
const deg = (d: number, oct = 0): number => mtof(65 + majorStep(d) + 12 * oct);
const F = (m: number): number => mtof(m);

interface Loop {
  v: Voice;
  /** Level VCA (0..1 driven by the *Level calls). */
  vca: GainNode;
  params: Record<string, AudioParam>;
  lastSet: number;
  lastCall: number;
  value: number;
  idleSince: number;
}

interface ChirpOpts {
  type?: OscillatorType;
  attack?: number;
  release?: number;
  vibHz?: number;
  vibCents?: number;
  /** Lowpass cutoff points [time offset, Hz]; omitted = no filter. */
  lp?: [number, number][];
  q?: number;
  pan?: number;
  detune2?: number;
}

export class Bank extends Engine implements SoundMethods {
  readonly mus: Music;
  private pen: Loop | null = null;
  private pourL: Loop | null = null;
  private inflL: Loop | null = null;
  private slideL: Loop | null = null;
  private nextBubble = 0;
  private nextCreak = 0;
  private live: boolean;

  constructor(ctx: BaseAudioContext, opts: EngineOptions & { live?: boolean } = {}) {
    super(ctx, opts);
    this.live = !!opts.live;
    this.mus = new Music(this);
  }

  // ================================================================== scheduler

  /** Schedule music and continuous-sound events up to `until` (audio clock). */
  pump(until: number): void {
    this.mus.pump(until, this.live);
    const now = this.ctx.currentTime;
    const P = this.pourL;
    if (P) {
      if (this.live && this.nextBubble < now) this.nextBubble = now + 0.02;
      let g = 0;
      while (this.nextBubble < until && g++ < 40) {
        this.bubble(this.nextBubble, P.value);
        this.nextBubble += rnd(0.045, 0.13) * (1.15 - 0.3 * P.value);
      }
      if (this.live && now - P.lastCall > 25) this.pourStop();
    }
    const I = this.inflL;
    if (I) {
      if (this.live && this.nextCreak < now) this.nextCreak = now + 0.05;
      let g = 0;
      while (this.nextCreak < until && g++ < 20) {
        this.creak(this.nextCreak, I.value);
        this.nextCreak += rnd(0.16, 0.42);
      }
      if (this.live && now - I.lastCall > 25) this.inflateStop();
    }
    const S = this.slideL;
    if (S && S.value <= 0.005 && S.idleSince > 0 && this.now() - S.idleSince > 0.6) this.stopLoop('slideL', 0.03);
    // The pen fades itself out when no level arrives (dead-man); free its nodes after a long silence.
    const pen = this.pen;
    if (pen && this.live && now - pen.lastCall > 20) this.penStop();
  }

  music(mode: MusicMode): void {
    const m: MusicMode = mode === 'menu' || mode === 'play' || mode === 'party' ? mode : 'none';
    this.mus.set(m, this.now());
  }

  // ================================================================== helpers

  /** One oscillator following a frequency path, with sustain envelope, optional vibrato and moving lowpass. */
  private chirp(v: Voice, t: number, path: [number, number][], amp: number, dur: number, o: ChirpOpts = {}): void {
    const ctx = this.ctx;
    const a = o.attack ?? 0.01;
    const r = o.release ?? 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + a);
    g.gain.setValueAtTime(amp, t + Math.max(a, dur - r));
    g.gain.linearRampToValueAtTime(0, t + dur);
    let head: AudioNode = g;
    const extra: AudioNode[] = [g];
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 1;
      f.frequency.setValueAtTime(o.lp[0][1], t);
      for (const [dt, hz] of o.lp.slice(1)) f.frequency.linearRampToValueAtTime(hz, t + dt);
      g.connect(f);
      head = f;
      extra.push(f);
    }
    head.connect(v.out);
    const stop = t + dur + 0.02;
    const oscs: OscillatorNode[] = [];
    const mk = (det: number, lvl: number) => {
      const osc = ctx.createOscillator();
      osc.type = o.type ?? 'triangle';
      osc.frequency.setValueAtTime(path[0][1], t);
      for (const [dt, hz] of path.slice(1)) osc.frequency.exponentialRampToValueAtTime(Math.max(25, hz), t + dt);
      osc.detune.value = det;
      const og = ctx.createGain();
      og.gain.value = lvl;
      osc.connect(og);
      og.connect(g);
      osc.start(t);
      osc.stop(stop);
      oscs.push(osc);
      this.track(v, osc, stop, [og]);
    };
    mk(0, 1);
    if (o.detune2) mk(o.detune2, 0.6);
    if (o.vibHz && o.vibCents) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vibHz;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(o.vibCents, t + Math.min(0.15, dur * 0.4));
      lfo.connect(lg);
      for (const osc of oscs) lg.connect(osc.detune);
      lfo.start(t);
      lfo.stop(stop);
      this.track(v, lfo, stop, [lg]);
    }
    this.own(v, ...extra);
  }

  /** Muted toy-trombone note with a "wah" filter opening, optional slide and vibrato. */
  private bone(v: Voice, t: number, f: number, dur: number, amp: number, o: { to?: number; vib?: number; bright?: number } = {}): void {
    const peak = 900 + 1100 * (o.bright ?? 0.3);
    const path: [number, number][] = [[0, f * 0.985], [0.04, f]];
    if (o.to) path.push([dur * 0.3, f], [dur * 0.95, o.to]);
    this.chirp(v, t, path, amp, dur, {
      type: 'sawtooth',
      attack: 0.03,
      release: Math.min(0.12, dur * 0.3),
      lp: [[0, 280], [0.07, peak], [Math.min(dur, 0.25), peak * 0.55], [dur, peak * 0.4]],
      q: 2.2,
      vibHz: o.vib ? 5.2 : undefined,
      vibCents: o.vib,
      detune2: 7,
    });
  }

  private sparkle(t: number, n: number, span: number, amp: number, lo = 12, hi = 18): void {
    const PENTA = [0, 1, 2, 4, 5];
    for (let i = 0; i < n; i++) {
      const d = lo + Math.floor(Math.random() * (hi - lo));
      const dd = Math.floor(d / 5) * 7 + PENTA[d % 5] - 7;
      this.glock(t + Math.random() * span, deg(dd), amp * rnd(0.5, 1), { pan: rnd(-0.6, 0.6), decay: 0.7 });
    }
  }

  /** A start/level/stop voice whose level is driven by a VCA. */
  private makeLoop(t: number): Loop | null {
    const v = this.voice(t, { cat: 'loop' });
    if (!v) return null;
    const vca = this.ctx.createGain();
    vca.gain.value = 0;
    vca.connect(v.out);
    this.own(v, vca);
    return { v, vca, params: {}, lastSet: -1, lastCall: this.ctx.currentTime, value: 0, idleSince: 0 };
  }

  private loopNoise(L: Loop, t: number, type: BiquadFilterType, f: number, q: number, lvl: number, dest?: AudioNode): BiquadFilterNode {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = lvl;
    src.connect(flt);
    flt.connect(g);
    g.connect(dest ?? L.vca);
    src.start(t, Math.random() * 1.5);
    this.track(L.v, src, t + 3600, [flt, g]);
    return flt;
  }

  /** Slow random modulation of a gain param around its value (depth = ± fraction). */
  private grain(L: Loop, t: number, param: AudioParam, depth: number, rate = 1): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.grainBuf;
    src.loop = true;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = depth;
    src.connect(g);
    g.connect(param);
    src.start(t, Math.random() * 2.5);
    this.track(L.v, src, t + 3600, [g]);
  }

  private stopLoop(key: 'pen' | 'pourL' | 'inflL' | 'slideL', tau: number): void {
    const L = this[key];
    if (!L) return;
    this[key] = null;
    this.release(L.v, this.now(), tau);
  }

  /** Set a loop param smoothly. */
  private glide(p: AudioParam | undefined, value: number, t: number, tau = 0.03): void {
    if (!p || !Number.isFinite(value)) return;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(value, t, tau);
  }

  // ================================================================== UI

  tap(): void {
    if (!this.gate('tap', 0.035)) return;
    const t = this.now();
    this.wood(t, vary(820, 0.03), 0.3, { cat: 'ui', decay: 0.075 });
  }

  back(): void {
    if (!this.gate('back', 0.035)) return;
    const t = this.now();
    this.wood(t, vary(560, 0.03), 0.22, { cat: 'ui', decay: 0.1 });
  }

  pop(): void {
    if (!this.gate('pop', 0.03)) return;
    const t = this.now();
    const v = this.voice(t, { cat: 'ui' });
    if (!v) return;
    const f = vary(720, 0.06);
    this.tone(v, t, f, 0.34, 0.002, 0.09, { from: f * 0.38, glideT: 0.032 });
    this.tone(v, t, f * 2, 0.06, 0.002, 0.05, { from: f * 0.76, glideT: 0.03 });
    this.tone(v, t + 0.035, f * 1.9, 0.07, 0.002, 0.05, { from: f * 1.2, glideT: 0.02 });
  }

  whoosh(): void {
    if (!this.gate('whoosh', 0.06)) return;
    const t = this.now();
    this.swish(t, 0.26, 600, 2600, 0.45, { cat: 'ui', q: 0.9, panTo: 0.5 });
    this.swish(t + 0.02, 0.22, 260, 700, 0.26, { cat: 'ui', q: 0.7 });
  }

  toggle(on: boolean): void {
    if (!this.gate('toggle', 0.04)) return;
    const t = this.now();
    const [a, b] = on ? [deg(4, 1), deg(7, 1)] : [deg(7, 1), deg(2, 1)];
    this.wood(t, 1900, 0.1, { cat: 'ui', decay: 0.03 });
    this.kalimba(t + 0.005, a, 0.16, { cat: 'ui', decay: 0.35 });
    this.kalimba(t + 0.055, b, 0.2, { cat: 'ui', decay: 0.5 });
  }

  intro(): void {
    if (!this.gate('intro', 0.12)) return;
    const t = this.now();
    this.glock(t, deg(4, 1), 0.17, { decay: 0.6, pan: -0.15 });
    this.glock(t + 0.11, deg(7, 1), 0.21, { decay: 1.0, pan: 0.15 });
  }

  go(): void {
    if (!this.gate('go', 0.08)) return;
    const t = this.now();
    const v = this.voice(t);
    if (!v) return;
    const f = deg(7); // F5
    this.tone(v, t, f, 0.3, 0.003, 0.35, { from: f * 0.67, glideT: 0.07 });
    this.tone(v, t, f * 2, 0.1, 0.003, 0.18, { from: f * 1.34, glideT: 0.07 });
    this.tone(v, t, f * 3, 0.05, 0.002, 0.1, { from: f * 2, glideT: 0.07 });
    this.pluck(t + 0.075, f * 2, 0.14, { decay: 0.5, bright: 0.7 });
  }

  // ================================================================== drawing

  penStart(): void {
    if (this.pen) return;
    const t = this.now();
    const L = this.makeLoop(t);
    if (!L) return;
    const ctx = this.ctx;
    // Paper grain: a VCA wobbled by the slow random buffer.
    const grainVca = ctx.createGain();
    grainVca.gain.value = 0.7;
    L.vca.disconnect();
    L.vca.connect(grainVca);
    const tame = ctx.createBiquadFilter();
    tame.type = 'lowpass';
    tame.frequency.value = 5200;
    tame.Q.value = 0.5;
    grainVca.connect(tame);
    tame.connect(L.v.out);
    this.own(L.v, grainVca, tame);
    this.grain(L, t, grainVca.gain, 0.3, 1.4);
    const body = this.loopNoise(L, t, 'bandpass', 2200, 0.9, 0.55);
    const sqGain = ctx.createGain();
    sqGain.gain.value = 0;
    sqGain.connect(L.vca);
    this.own(L.v, sqGain);
    const squeak = this.loopNoise(L, t, 'bandpass', 3000, 14, 1, sqGain);
    L.params = { level: L.vca.gain, body: body.frequency, squeak: squeak.frequency, sq: sqGain.gain };
    this.pen = L;
  }

  penLevel(speed: number): void {
    if (!this.pen) this.penStart();
    const L = this.pen;
    if (!L) return;
    const t = this.now();
    L.lastCall = this.ctx.currentTime;
    const s = clamp(finite(speed, 0) / 1600, 0, 1);
    if (t - L.lastSet < 0.03 && Math.abs(s - L.value) < 0.15) return;
    L.lastSet = t;
    L.value = s;
    const p = L.params;
    this.glide(p.level, 0.5 * Math.pow(s, 0.6), t, 0.025);
    // Dead-man: if no further level arrives, fade out by itself.
    p.level.setTargetAtTime(0, t + 0.16, 0.04);
    this.glide(p.body, 900 + 2600 * s, t, 0.04);
    this.glide(p.squeak, 2300 + 1900 * s + rnd(-150, 150), t, 0.05);
    this.glide(p.sq, 0.9 * clamp((s - 0.2) / 0.8, 0, 1), t, 0.05);
  }

  penStop(): void {
    this.stopLoop('pen', 0.02);
  }

  // ================================================================== cutting / physical

  slice(): void {
    if (!this.gate('slice', 0.08)) return;
    const t = this.now();
    this.swish(t, 0.17, 1800, 5500, 0.42, { q: 0.8, panTo: 0.35 });
    const v = this.voice(t + 0.07);
    if (!v) return;
    // Soft crumbly "shk" through the cake.
    let tt = t + 0.075;
    for (let i = 0; i < 5; i++) {
      this.noise(v, tt, 0.035, { type: 'bandpass', f0: rnd(900, 1700), q: 0.9, amp: 0.42 * (1 - i * 0.15), attack: 0.002 });
      tt += rnd(0.012, 0.024);
    }
    this.noise(v, t + 0.08, 0.12, { type: 'lowpass', f0: 1400, q: 0.5, amp: 0.12, attack: 0.01 });
    // Knife meets the plate.
    this.tone(v, t + 0.19, vary(2900, 0.04), 0.045, 0.001, 0.12);
    this.tone(v, t + 0.19, vary(4300, 0.04), 0.025, 0.001, 0.06);
  }

  thud(weight?: number): void {
    if (!this.gate('thud', 0.04)) return;
    const w = clamp(finite(weight, 0.5), 0, 1);
    const t = this.now();
    this.thump(t, 190 - 70 * w, vary(92 - 30 * w, 0.04), 0.16 + 0.2 * w, 0.24 + 0.06 * w);
    this.wood(t, vary(300 - 80 * w, 0.05), 0.1 + 0.05 * w, { decay: 0.08 });
    const v = this.voice(t);
    if (v) this.noise(v, t, 0.07 + 0.05 * w, { type: 'lowpass', f0: 700, q: 0.6, amp: 0.2 + 0.1 * w, attack: 0.002 });
  }

  clink(): void {
    if (!this.gate('clink', 0.04)) return;
    const t = this.now();
    const v = this.voice(t, { wet: 0.3, pan: rnd(-0.2, 0.2) });
    if (!v) return;
    const f = vary(2350, 0.05);
    this.tone(v, t, f, 0.16, 0.001, 0.5);
    this.tone(v, t, f * 1.004, 0.08, 0.001, 0.45);
    this.tone(v, t, f * 2.32, 0.08, 0.001, 0.22);
    this.tone(v, t, f * 4.25, 0.04, 0.0008, 0.09);
    this.noise(v, t, 0.006, { type: 'highpass', f0: 5000, amp: 0.15, attack: 0.0005 });
  }

  snap(): void {
    if (!this.gate('snap', 0.03)) return;
    const t = this.now();
    this.wood(t, vary(1900, 0.03), 0.2, { decay: 0.04 });
    const v = this.voice(t);
    if (!v) return;
    this.noise(v, t, 0.012, { type: 'highpass', f0: 3000, amp: 0.3, attack: 0.0005 });
    this.tone(v, t, 380, 0.16, 0.002, 0.06);
  }

  // ================================================================== pouring

  pourStart(): void {
    if (this.pourL) return;
    const t = this.now();
    const L = this.makeLoop(t);
    if (!L) return;
    const stream = this.loopNoise(L, t, 'bandpass', 700, 0.9, 0.5);
    const shine = this.loopNoise(L, t, 'bandpass', 2600, 2.5, 0.12);
    this.grain(L, t, L.vca.gain, 0.03, 2.2);
    L.vca.gain.setValueAtTime(0, t);
    L.vca.gain.linearRampToValueAtTime(0.14, t + 0.08);
    L.params = { stream: stream.frequency, shine: shine.frequency, level: L.vca.gain };
    this.pourL = L;
    this.nextBubble = t + 0.05;
    // A little splash as the liquid first hits the glass.
    const v = this.voice(t);
    if (v) this.noise(v, t, 0.12, { type: 'bandpass', f0: 1800, f1: 900, q: 0.8, amp: 0.12, attack: 0.008 });
  }

  pourLevel(level: number): void {
    if (!this.pourL) this.pourStart();
    const L = this.pourL;
    if (!L) return;
    const t = this.now();
    L.lastCall = this.ctx.currentTime;
    const l = clamp(finite(level, 0), 0, 1);
    L.value = l;
    if (t - L.lastSet < 0.04) return;
    L.lastSet = t;
    this.glide(L.params.stream, 600 + 1500 * l, t, 0.08);
    this.glide(L.params.shine, 2200 + 2200 * l, t, 0.08);
  }

  pourStop(): void {
    const L = this.pourL;
    if (!L) return;
    const t = this.now();
    const l = L.value;
    this.stopLoop('pourL', 0.05);
    this.bubble(t + rnd(0.1, 0.16), Math.min(1, l + 0.25), 0.6);
    this.bubble(t + rnd(0.3, 0.42), Math.min(1, l + 0.4), 0.4);
  }

  /** One glug bubble; pitch rises as the glass fills. */
  private bubble(t: number, level: number, gain = 1): void {
    const v = this.voice(t, { cat: 'bubble', pan: rnd(-0.25, 0.25) });
    if (!v) return;
    const big = Math.random() < 0.18;
    const f = (230 + 680 * Math.pow(level, 1.1)) * rnd(0.82, 1.2) * (big ? 0.62 : 1);
    const a = (big ? 0.26 : 0.18) * rnd(0.55, 1) * gain;
    const d = big ? 0.13 : rnd(0.05, 0.085);
    this.tone(v, t, f, a, 0.003, d, { to: f * rnd(1.35, 1.75), toT: d * 0.8 });
    this.tone(v, t, f * 2.1, a * 0.12, 0.002, d * 0.5, { to: f * 3.3, toT: d * 0.6 });
  }

  // ================================================================== balloon

  inflateStart(): void {
    if (this.inflL) return;
    const t = this.now();
    const L = this.makeLoop(t);
    if (!L) return;
    const ctx = this.ctx;
    const f = 85;
    // Rubber: a sawtooth through a resonant band, with vibrato and creaky amplitude wobble.
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 3.2;
    bp.Q.value = 3;
    const rg = ctx.createGain();
    rg.gain.value = 0.22;
    osc.connect(bp);
    bp.connect(rg);
    rg.connect(L.vca);
    osc.start(t);
    this.track(L.v, osc, t + 3600, [bp, rg]);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = ctx.createGain();
    lg.gain.value = 22;
    lfo.connect(lg);
    lg.connect(osc.detune);
    lfo.start(t);
    this.track(L.v, lfo, t + 3600, [lg]);
    this.grain(L, t, rg.gain, 0.08, 3);
    // Air from the pump.
    const air = this.loopNoise(L, t, 'bandpass', 1300, 0.8, 0.22);
    this.grain(L, t, L.vca.gain, 0.09, 1.5);
    L.vca.gain.setValueAtTime(0, t);
    L.vca.gain.linearRampToValueAtTime(0.6, t + 0.06);
    L.params = { f: osc.frequency, bp: bp.frequency, lfoF: lfo.frequency, lfoD: lg.gain, rubber: rg.gain, air: air.frequency };
    this.inflL = L;
    this.nextCreak = t + 0.1;
  }

  inflateLevel(size: number): void {
    if (!this.inflL) this.inflateStart();
    const L = this.inflL;
    if (!L) return;
    const t = this.now();
    L.lastCall = this.ctx.currentTime;
    const s = clamp(finite(size, 0), 0, 1.25);
    L.value = s;
    if (t - L.lastSet < 0.03) return;
    L.lastSet = t;
    const f = 85 * Math.pow(2, s * 1.7);
    const over = clamp((s - 0.92) / 0.25, 0, 1); // tension warning past the outline
    const p = L.params;
    this.glide(p.f, f, t, 0.05);
    this.glide(p.bp, f * (3.2 + 1.5 * over), t, 0.05);
    this.glide(p.lfoF, 5.5 + 8 * over, t, 0.1);
    this.glide(p.lfoD, 22 + 55 * over, t, 0.1);
    this.glide(p.rubber, 0.22 + 0.12 * over, t, 0.1);
    this.glide(p.air, 1100 + 900 * s, t, 0.1);
  }

  inflateStop(): void {
    this.stopLoop('inflL', 0.035);
  }

  /** Tiny rubber creak while the balloon stretches. */
  private creak(t: number, size: number): void {
    const v = this.voice(t, { cat: 'bubble', pan: rnd(-0.3, 0.3) });
    if (!v) return;
    const f = 85 * Math.pow(2, size * 1.7) * rnd(3.5, 5);
    this.chirp(v, t, [[0, f], [0.05, f * rnd(1.08, 1.25)], [0.09, f * 0.95]], 0.045 * rnd(0.5, 1), 0.1, {
      type: 'sawtooth',
      attack: 0.01,
      release: 0.03,
      lp: [[0, 2500], [0.1, 2500]],
      vibHz: 32,
      vibCents: 35,
    });
  }

  balloonPop(): void {
    if (!this.gate('balloonPop', 0.25)) return;
    const t = this.now();
    this.stopLoop('inflL', 0.005);
    const v = this.voice(t);
    if (!v) return;
    // The bang: broadband crack plus a body thump.
    this.noise(v, t, 0.07, { type: 'lowpass', f0: 8000, q: 0.4, amp: 0.38, attack: 0.0008 });
    this.noise(v, t, 0.025, { type: 'highpass', f0: 2500, amp: 0.2, attack: 0.0005 });
    this.tone(v, t, 70, 0.26, 0.002, 0.22, { from: 240, glideT: 0.05 });
    this.tone(v, t, 140, 0.16, 0.002, 0.12, { from: 480, glideT: 0.04 });
    // Air rushing out and rubber scraps flapping.
    this.noise(v, t + 0.02, 0.28, { type: 'bandpass', f0: 1600, f1: 500, q: 0.8, amp: 0.1, attack: 0.01 });
    let tt = t + 0.07;
    for (let i = 0; i < 4; i++) {
      this.noise(v, tt, 0.018, { type: 'bandpass', f0: rnd(1500, 2800), q: 1.5, amp: 0.1 * (1 - i * 0.2), attack: 0.001 });
      tt += rnd(0.03, 0.07);
    }
    // The comic bit: a little falling slide-whistle "pfiuuu".
    const w = this.voice(t + 0.12, { wet: 0.2, pan: 0.2 });
    if (w) this.chirp(w, t + 0.12, [[0, 1500], [0.4, 420]], 0.07, 0.42, { type: 'sine', attack: 0.02, release: 0.08, vibHz: 9, vibCents: 45 });
  }

  squeak(): void {
    if (!this.gate('squeak', 0.06)) return;
    const t = this.now();
    const v = this.voice(t, { pan: rnd(-0.2, 0.2) });
    if (!v) return;
    const f = vary(640, 0.1);
    this.chirp(v, t, [[0, f], [0.06, f * 1.7], [0.16, f * 1.25]], 0.2, 0.18, {
      type: 'sawtooth',
      attack: 0.012,
      release: 0.05,
      lp: [[0, 1400], [0.06, 3200], [0.18, 1800]],
      q: 3,
      vibHz: 28,
      vibCents: 40,
    });
  }

  // ================================================================== timing

  tick(accent?: boolean): void {
    if (!this.gate('tick', 0.02)) return;
    const t = this.now();
    const v = this.voice(t, { cat: 'tick' });
    if (!v) return;
    if (accent) {
      this.noise(v, t, 0.014, { type: 'bandpass', f0: 3000, q: 1.5, amp: 0.5, attack: 0.0005 });
      this.tone(v, t, 2200, 0.17, 0.0008, 0.045);
      this.tone(v, t, 1100, 0.06, 0.001, 0.04);
    } else {
      this.noise(v, t, 0.01, { type: 'bandpass', f0: 4200, q: 2, amp: 0.55, attack: 0.0005 });
      this.tone(v, t, 3100, 0.12, 0.0008, 0.025);
    }
  }

  buttonClick(): void {
    if (!this.gate('buttonClick', 0.05)) return;
    const t = this.now();
    const v = this.voice(t);
    if (!v) return;
    // Press: plastic click and a chunky body.
    this.noise(v, t, 0.016, { type: 'bandpass', f0: 2300, q: 1, amp: 0.4, attack: 0.0005 });
    this.tone(v, t, 210, 0.32, 0.002, 0.1, { from: 320, glideT: 0.015 });
    this.tone(v, t, 1250, 0.07, 0.001, 0.03);
    // Spring release.
    this.noise(v, t + 0.055, 0.01, { type: 'bandpass', f0: 3300, q: 1.2, amp: 0.2, attack: 0.0005 });
    this.tone(v, t + 0.055, 1650, 0.05, 0.001, 0.025);
  }

  beat(accent: boolean): void {
    if (!this.gate('beat', 0.04)) return;
    const t = this.now();
    this.wood(t, accent ? 1320 : 990, accent ? 0.42 : 0.34, { decay: accent ? 0.11 : 0.09 });
  }

  tapHit(offsetMs: number): void {
    if (!this.gate('tapHit', 0.03)) return;
    const t = this.now();
    const acc = clamp(1 - Math.abs(finite(offsetMs, 200)) / 160, 0, 1);
    const m = acc > 0.85 ? 84 : acc > 0.55 ? 81 : acc > 0.25 ? 77 : 72;
    this.marimba(t, F(m), 0.18 + 0.1 * acc, { bright: acc, decay: 0.25 + 0.35 * acc });
    this.clap(t, 0.12 + 0.06 * acc, { pan: 0.1 });
    if (acc > 0.8) this.glock(t + 0.01, F(96), 0.09 * acc, { decay: 0.5 });
  }

  // ================================================================== memory / reveal

  flash(): void {
    if (!this.gate('flash', 0.1)) return;
    const t = this.now();
    [84, 89, 93, 96].forEach((m, i) => this.glock(t + i * 0.04, F(m), 0.075 - i * 0.008, { decay: 0.6 + i * 0.15, pan: -0.3 + i * 0.2 }));
    const v = this.voice(t, { wet: 0.5 });
    if (!v) return;
    this.tone(v, t, F(96), 0.03, 0.01, 0.9);
    this.tone(v, t, F(96) + 5.5, 0.026, 0.01, 0.85);
    this.noise(v, t, 0.35, { type: 'bandpass', f0: 7000, q: 0.8, amp: 0.025, attack: 0.03, shape: 'lin' });
  }

  hide(): void {
    if (!this.gate('hide', 0.1)) return;
    const t = this.now();
    const v = this.voice(t, { wet: 0.25 });
    if (!v) return;
    this.noise(v, t, 0.32, { type: 'bandpass', f0: 3200, f1: 900, q: 1, amp: 0.26, shape: 'rise' });
    // A "reversed" bell: long swell, quick cut.
    this.tone(v, t, deg(7, 1), 0.06, 0.29, 0.06, { to: deg(4, 1), toT: 0.05 });
    this.tone(v, t, deg(4, 1), 0.045, 0.29, 0.06);
  }

  reveal(): void {
    if (!this.gate('reveal', 0.15)) return;
    const t = this.now();
    const P = [0, 1, 2, 4, 5];
    const n = 12;
    for (let i = 0; i < n; i++) {
      const d = Math.floor(i / 5) * 7 + P[i % 5] + 7; // F5 pentatonic upward
      const tt = t + 0.5 * Math.pow(i / n, 0.85);
      const amp = 0.06 + 0.05 * (i / n);
      if (i % 2) this.glock(tt, deg(d), amp * 0.8, { decay: 0.7, pan: -0.5 + i / n });
      else this.kalimba(tt, deg(d), amp, { decay: 0.6, bright: 0.6, pan: -0.5 + i / n, wet: 0.3 });
    }
    const v = this.voice(t, { wet: 0.4 });
    if (v) this.noise(v, t, 0.6, { type: 'highpass', f0: 2500, f1: 8000, q: 0.7, amp: 0.05, shape: 'rise' });
  }

  slider(value: number): void {
    if (!this.gate('slider', 0.03)) return;
    const t = this.now();
    const v = this.voice(t, { cat: 'tick' });
    if (!v) return;
    const x = clamp(finite(value, 0.5), 0, 1);
    const f = 520 * Math.pow(2, x * 2);
    this.tone(v, t, f, 0.12, 0.001, 0.03);
    this.noise(v, t, 0.006, { type: 'bandpass', f0: Math.min(f * 2.5, 8000), q: 1.5, amp: 0.18, attack: 0.0005 });
  }

  slide(speed: number): void {
    const s = clamp(finite(speed, 0), 0, 1);
    let L = this.slideL;
    if (!L) {
      if (s <= 0.005) return;
      const t = this.now();
      L = this.makeLoop(t);
      if (!L) return;
      const rumble = this.loopNoise(L, t, 'lowpass', 500, 0.7, 0.9);
      const hiss = this.loopNoise(L, t, 'bandpass', 5500, 0.8, 0.22);
      this.grain(L, t, L.vca.gain, 0.04, 2);
      L.params = { level: L.vca.gain, rumble: rumble.frequency, hiss: hiss.frequency };
      this.slideL = L;
    }
    const t = this.now();
    L.lastCall = this.ctx.currentTime;
    if (s <= 0.005) {
      if (L.idleSince === 0) {
        L.idleSince = t;
        L.value = 0;
        this.glide(L.params.level, 0, t, 0.05);
      }
      return;
    }
    L.idleSince = 0;
    if (t - L.lastSet < 0.03 && Math.abs(s - L.value) < 0.1) return;
    L.lastSet = t;
    L.value = s;
    this.glide(L.params.level, 0.3 * Math.pow(s, 0.8), t, 0.04);
    L.params.level.setTargetAtTime(0, t + 0.15, 0.05); // dead-man fade if calls stop
    this.glide(L.params.rumble, 350 + 1400 * s, t, 0.05);
    this.glide(L.params.hiss, 4000 + 3000 * s, t, 0.05);
  }

  bump(): void {
    if (!this.gate('bump', 0.05)) return;
    const t = this.now();
    this.thump(t, 280, vary(120, 0.05), 0.14, 0.3);
    const v = this.voice(t);
    if (v) this.chirp(v, t, [[0, 460], [0.04, 300], [0.16, 340]], 0.1, 0.17, { type: 'triangle', attack: 0.004, release: 0.06, vibHz: 19, vibCents: 70 });
  }

  count(i: number): void {
    if (!this.gate('count', 0.03)) return;
    const n = Math.max(1, Math.floor(finite(i, 1)));
    const idx = n <= 15 ? n - 1 : 13 + ((n - 15) % 2);
    const t = this.now();
    this.marimba(t, deg(idx + 4), 0.24, { bright: 0.6, decay: 0.45, pan: clamp((idx - 7) / 10, -0.5, 0.5) });
    const v = this.voice(t, { cat: 'tick' });
    if (v) this.tone(v, t, deg(idx + 4) * 2, 0.04, 0.002, 0.05, { from: deg(idx + 4), glideT: 0.02 });
  }

  // ================================================================== score

  scoreTick(p: number): void {
    if (!this.gate('scoreTick', 0.045)) return;
    const x = clamp(finite(p, 0), 0, 1);
    const t = this.now();
    const v = this.voice(t, { cat: 'tick' });
    if (!v) return;
    const f = deg(Math.round(x * 14) + 4);
    const a = 0.1 + 0.06 * x;
    this.tone(v, t, f, a, 0.001, 0.07);
    this.tone(v, t, f * 2.76, a * 0.25, 0.001, 0.03);
    this.noise(v, t, 0.005, { type: 'bandpass', f0: Math.min(f * 3, 8000), q: 1.2, amp: a * 0.8, attack: 0.0005 });
  }

  stamp(tier: Tier): void {
    if (!this.gate('stamp', 0.25)) return;
    const k = clamp(Math.round(finite(tier, 2)), 0, 5);
    const t = this.now();
    // The rubber stamp itself: thump, paper slap, ink "k".
    this.thump(t, 160, 62, 0.22, 0.34);
    const v = this.voice(t);
    if (v) {
      this.noise(v, t, 0.06, { type: 'bandpass', f0: 1300, q: 0.8, amp: 0.34, attack: 0.001 });
      this.noise(v, t, 0.015, { type: 'highpass', f0: 4000, amp: 0.12, attack: 0.0005 });
    }
    const s = t + 0.07;
    switch (k) {
      case 5: {
        // SPOT ON! a toy fanfare: arpeggio up, big chord, claps and a cascade of sparkles.
        [7, 9, 11, 14].forEach((d, i) => {
          this.marimba(s + i * 0.07, deg(d), 0.12, { bright: 0.8, decay: 0.4 });
          this.glock(s + i * 0.07, deg(d, 1), 0.06, { decay: 0.5 });
        });
        const c = s + 0.3;
        [14, 16, 18].forEach((d, i) => this.glock(c + i * 0.006, deg(d), 0.055, { decay: 1.6, pan: -0.3 + i * 0.3 }));
        [7, 9, 11].forEach((d, i) => this.epiano(c + i * 0.008, deg(d), 0.07, { decay: 1.8, pan: -0.2 + i * 0.2, wet: 0.3 }));
        this.marimba(c, deg(7, -1), 0.16, { decay: 0.8 });
        this.clap(c, 0.16, { pan: -0.3 });
        this.clap(c + 0.13, 0.12, { pan: 0.3 });
        this.sparkle(c + 0.12, 10, 1.1, 0.055);
        const w = this.voice(c, { wet: 0.6 });
        if (w) this.noise(w, c, 1.2, { type: 'highpass', f0: 7000, amp: 0.035, attack: 0.05, shape: 'lin' });
        break;
      }
      case 4: {
        // Superb: "ta-daa" bright chord.
        this.marimba(s, deg(4, 1), 0.14, { bright: 0.7, decay: 0.25 });
        const c = s + 0.12;
        [7, 9, 11, 14].forEach((d, i) => this.marimba(c + i * 0.008, deg(d), 0.12, { bright: 0.7, decay: 0.8, pan: -0.3 + i * 0.2 }));
        this.glock(c, deg(14), 0.11, { decay: 1.3 });
        this.glock(c + 0.01, deg(16), 0.07, { decay: 1.1 });
        this.sparkle(c + 0.1, 3, 0.4, 0.05);
        break;
      }
      case 3: {
        // Great: happy three-note rise.
        [4, 7, 9].forEach((d, i) => this.marimba(s + i * 0.085, deg(d), 0.2, { bright: 0.6, decay: i === 2 ? 0.8 : 0.35 }));
        this.glock(s + 0.17, deg(16), 0.06, { decay: 0.8 });
        break;
      }
      case 2: {
        // Good: a friendly two-note kalimba.
        this.kalimba(s, deg(4), 0.22, { decay: 0.5 });
        this.kalimba(s + 0.11, deg(7), 0.24, { decay: 0.9, bright: 0.5 });
        break;
      }
      case 1: {
        // Okay: a shrugging muted "bwomp".
        const w = this.voice(s + 0.03);
        if (w) this.bone(w, s + 0.03, F(55), 0.36, 0.17, { to: F(52), bright: 0.15 });
        break;
      }
      default: {
        // Oops: short comic sad trombone, soft and round ("wah wah wah waaah").
        const w = this.voice(s + 0.05, { wet: 0.15 });
        if (!w) break;
        const N = [62, 61, 60];
        N.forEach((m, i) => this.bone(w, s + 0.05 + i * 0.24, F(m), 0.22, 0.15, { bright: 0.25 }));
        this.bone(w, s + 0.05 + 0.72, F(59), 0.75, 0.15, { vib: 45, bright: 0.2, to: F(58.4) });
      }
    }
  }

  confetti(): void {
    if (!this.gate('confetti', 0.15)) return;
    const t = this.now();
    const v = this.voice(t);
    if (!v) return;
    // Party popper: crack and a puff.
    this.noise(v, t, 0.035, { type: 'bandpass', f0: 2200, q: 0.6, amp: 0.55, attack: 0.0005 });
    this.tone(v, t, 85, 0.2, 0.002, 0.12, { from: 220, glideT: 0.03 });
    this.noise(v, t + 0.01, 0.15, { type: 'lowpass', f0: 1500, q: 0.5, amp: 0.12, attack: 0.005 });
    // Paper rustle falling in three directions.
    for (const pan of [-0.6, 0, 0.6]) {
      const r = this.voice(t, { pan });
      if (!r) continue;
      let tt = t + rnd(0.04, 0.09);
      for (let i = 0; i < 7; i++) {
        this.noise(r, tt, 0.02, { type: 'highpass', f0: rnd(3500, 7000), amp: 0.07 * (1 - i / 8), attack: 0.002 });
        tt += rnd(0.04, 0.15) * (1 + i * 0.15);
      }
    }
    this.sparkle(t + 0.05, 3, 0.4, 0.045, 14, 20);
  }

  heartLost(): void {
    if (!this.gate('heartLost', 0.2)) return;
    const t = this.now();
    // A gentle "uh-oh": two falling notes, the second sagging a little.
    const v = this.voice(t);
    if (!v) return;
    this.tone(v, t, F(69), 0.2, 0.006, 0.3);
    this.tone(v, t, F(69) * 2, 0.04, 0.004, 0.12);
    this.tone(v, t + 0.17, F(65), 0.22, 0.008, 0.6, { to: F(64.4), toT: 0.4 });
    this.tone(v, t + 0.17, F(65) * 2, 0.045, 0.006, 0.2);
    this.thump(t + 0.17, 140, 80, 0.16, 0.16);
  }

  newBest(): void {
    if (!this.gate('newBest', 0.3)) return;
    const t = this.now();
    [4, 7, 9, 11].forEach((d, i) => this.marimba(t + i * 0.075, deg(d), 0.16, { bright: 0.7, decay: 0.3, pan: -0.3 + i * 0.2 }));
    const c = t + 0.32;
    [9, 11, 14].forEach((d, i) => this.marimba(c + i * 0.006, deg(d), 0.12, { bright: 0.7, decay: 0.9 }));
    this.glock(c, deg(14), 0.1, { decay: 1.3 });
    this.glock(c + 0.12, deg(18), 0.06, { decay: 1.0 });
    this.sparkle(c + 0.15, 4, 0.5, 0.045);
  }

  fanfare(): void {
    if (!this.gate('fanfare', 0.5)) return;
    const t = this.now();
    const w = this.voice(t, { wet: 0.2 });
    if (!w) return;
    // "da-da-da DAAA, da DAAA" on a toy trumpet (bright muted brass) doubled by marimba.
    const seq: [number, number, number][] = [
      [0, 72, 0.1],
      [0.12, 72, 0.1],
      [0.24, 72, 0.1],
      [0.36, 77, 0.42],
      [0.84, 76, 0.1],
      [0.96, 81, 0.75],
    ];
    for (const [dt, m, d] of seq) {
      this.bone(w, t + dt, F(m), d, 0.11, { bright: 0.9, vib: d > 0.5 ? 20 : undefined });
      this.marimba(t + dt, F(m), 0.12, { bright: 0.7, decay: Math.min(0.6, d + 0.2) });
    }
    this.clap(t + 0.36, 0.14, { pan: -0.3 });
    this.clap(t + 0.96, 0.16, { pan: 0.3 });
    this.thump(t + 0.36, 150, 60, 0.2, 0.2);
    this.thump(t + 0.96, 150, 55, 0.25, 0.24);
    const c = t + 0.96;
    [69, 72, 77].forEach((m, i) => this.epiano(c + i * 0.01, F(m), 0.07, { decay: 1.8, wet: 0.3, pan: -0.2 + i * 0.2 }));
    this.marimba(c, F(53), 0.14, { decay: 0.9 });
    this.glock(c + 0.05, F(89), 0.08, { decay: 1.4 });
    this.sparkle(c + 0.1, 8, 1.0, 0.05);
  }

  pass(): void {
    if (!this.gate('pass', 0.2)) return;
    const t = this.now();
    this.swish(t, 0.3, 500, 2600, 0.26, { q: 0.9, panTo: 0.6 });
    [7, 9, 11].forEach((d, i) => this.kalimba(t + 0.16 + i * 0.07, deg(d), 0.17 + i * 0.02, { decay: i === 2 ? 0.9 : 0.4, bright: 0.5, pan: -0.3 + i * 0.3, wet: 0.2 }));
  }
}
