// Offline renders of every Spot On! sound for the audio lab and tools/audio-lab/check.ts.
// Each scene is rendered twice through an OfflineAudioContext at 48 kHz with both volumes at 1.0: once without the
// limiter (pre: the real mix levels) and once with it (post: what reaches the speaker).

import { createBank } from '../../src/audio/index.ts';
import type { Bank } from '../../src/audio/index.ts';
import type { Tier } from '../../src/audio/api.ts';

export interface Scene {
  name: string;
  group: 'ui' | 'fx' | 'loop' | 'score' | 'music' | 'stress';
  dur: number;
  run: (b: Bank) => void;
  /** Music: measure RMS from here (s). */
  from?: number;
}

export interface Measure {
  name: string;
  group: string;
  peakDb: number;
  rmsDb: number;
  /** Loudest 100 ms window (a rough loudness figure for balancing). */
  loudDb: number;
  postPeakDb: number;
  /** Last 100 ms of the render: continuous sounds must be silent after their stop. */
  tailDb: number;
  centroid: number;
  bad: boolean;
  leftover: number;
}

const SR = 48000;

/** Call `fn(t, x)` every frame (~60 Hz) from t0 to t1, x = 0..1 progress, pumping the scheduler as the game would. */
function frames(b: Bank, t0: number, t1: number, fn: (t: number, x: number) => void): void {
  for (let t = t0; t <= t1 + 1e-9; t += 1 / 60) {
    b.at(t, () => {
      fn(t, (t - t0) / (t1 - t0));
      b.pump(t + 0.1);
    });
  }
}

const one = (fn: (b: Bank) => void) => (b: Bank) => b.at(0.05, () => fn(b));

export const SCENES: Scene[] = [
  { name: 'tap', group: 'ui', dur: 1, run: one((b) => b.tap()) },
  { name: 'back', group: 'ui', dur: 1, run: one((b) => b.back()) },
  { name: 'pop', group: 'ui', dur: 1, run: one((b) => b.pop()) },
  { name: 'whoosh', group: 'ui', dur: 1.3, run: one((b) => b.whoosh()) },
  { name: 'toggle(on)', group: 'ui', dur: 1.2, run: one((b) => b.toggle(true)) },
  { name: 'toggle(off)', group: 'ui', dur: 1.2, run: one((b) => b.toggle(false)) },
  { name: 'intro', group: 'ui', dur: 1.8, run: one((b) => b.intro()) },
  { name: 'go', group: 'ui', dur: 1.4, run: one((b) => b.go()) },
  {
    name: 'pen (sweep 0..2500..0 px/s)',
    group: 'loop',
    dur: 3.2,
    run: (b) => {
      b.at(0.05, () => b.penStart());
      frames(b, 0.05, 2.0, (_t, x) => b.penLevel(2500 * Math.sin(Math.PI * x) ** 0.7));
      b.at(2.05, () => b.penStop());
    },
  },
  {
    name: 'pen (steady 900, no stop)',
    group: 'loop',
    dur: 2.2,
    run: (b) => frames(b, 0.05, 1.2, () => b.penLevel(900)), // dead-man: fades by itself after the last call
  },
  { name: 'slice', group: 'fx', dur: 1.5, run: one((b) => b.slice()) },
  { name: 'thud(0)', group: 'fx', dur: 1.3, run: one((b) => b.thud(0)) },
  { name: 'thud(0.5)', group: 'fx', dur: 1.3, run: one((b) => b.thud(0.5)) },
  { name: 'thud(1)', group: 'fx', dur: 1.4, run: one((b) => b.thud(1)) },
  { name: 'clink', group: 'fx', dur: 1.6, run: one((b) => b.clink()) },
  { name: 'snap', group: 'fx', dur: 1.1, run: one((b) => b.snap()) },
  {
    name: 'pour (0..1 over 3 s)',
    group: 'loop',
    dur: 4.6,
    run: (b) => {
      b.at(0.05, () => b.pourStart());
      frames(b, 0.05, 3.05, (_t, x) => b.pourLevel(x));
      b.at(3.1, () => b.pourStop());
    },
  },
  {
    name: 'inflate (0..1.2 over 3 s)',
    group: 'loop',
    dur: 4.2,
    run: (b) => {
      b.at(0.05, () => b.inflateStart());
      frames(b, 0.05, 3.05, (_t, x) => b.inflateLevel(1.2 * x));
      b.at(3.1, () => b.inflateStop());
    },
  },
  { name: 'balloonPop', group: 'fx', dur: 1.8, run: one((b) => b.balloonPop()) },
  { name: 'squeak', group: 'fx', dur: 1.2, run: one((b) => b.squeak()) },
  { name: 'tick', group: 'fx', dur: 0.8, run: one((b) => b.tick()) },
  { name: 'tick(accent)', group: 'fx', dur: 0.8, run: one((b) => b.tick(true)) },
  { name: 'buttonClick', group: 'fx', dur: 1, run: one((b) => b.buttonClick()) },
  { name: 'beat(false)', group: 'fx', dur: 1, run: one((b) => b.beat(false)) },
  { name: 'beat(true)', group: 'fx', dur: 1, run: one((b) => b.beat(true)) },
  { name: 'tapHit(0)', group: 'fx', dur: 1.4, run: one((b) => b.tapHit(0)) },
  { name: 'tapHit(60)', group: 'fx', dur: 1.4, run: one((b) => b.tapHit(60)) },
  { name: 'tapHit(220)', group: 'fx', dur: 1.4, run: one((b) => b.tapHit(220)) },
  { name: 'flash', group: 'fx', dur: 2, run: one((b) => b.flash()) },
  { name: 'hide', group: 'fx', dur: 1.5, run: one((b) => b.hide()) },
  { name: 'reveal', group: 'fx', dur: 2.2, run: one((b) => b.reveal()) },
  {
    name: 'slider (drag 0..1, every frame)',
    group: 'fx',
    dur: 2,
    run: (b) => frames(b, 0.05, 1.0, (_t, x) => b.slider(x)),
  },
  {
    name: 'slide (flick 1..0 over 2 s)',
    group: 'loop',
    dur: 3.4,
    run: (b) => {
      frames(b, 0.05, 2.05, (_t, x) => b.slide(Math.max(0, 1 - x) ** 1.5));
      frames(b, 2.07, 2.9, () => b.slide(0));
    },
  },
  { name: 'bump', group: 'fx', dur: 1.2, run: one((b) => b.bump()) },
  {
    name: 'count(1..12)',
    group: 'fx',
    dur: 3.4,
    run: (b) => {
      for (let i = 1; i <= 12; i++) b.at(0.05 + i * 0.16, () => b.count(i));
    },
  },
  {
    name: 'scoreTick (count-up 1.2 s)',
    group: 'score',
    dur: 2.2,
    run: (b) => frames(b, 0.05, 1.25, (_t, x) => b.scoreTick(1 - (1 - x) ** 2)),
  },
  ...([0, 1, 2, 3, 4, 5] as Tier[]).map(
    (k): Scene => ({ name: `stamp(${k})`, group: 'score', dur: k === 5 ? 3 : k === 0 ? 3 : 2.2, run: one((b) => b.stamp(k)) }),
  ),
  { name: 'confetti', group: 'score', dur: 2.2, run: one((b) => b.confetti()) },
  { name: 'heartLost', group: 'score', dur: 1.8, run: one((b) => b.heartLost()) },
  { name: 'newBest', group: 'score', dur: 2.4, run: one((b) => b.newBest()) },
  { name: 'fanfare', group: 'score', dur: 3.6, run: one((b) => b.fanfare()) },
  { name: 'pass', group: 'score', dur: 1.8, run: one((b) => b.pass()) },
  { name: "music('menu') 24 s", group: 'music', dur: 24, from: 1.5, run: musicScene('menu', 24) },
  { name: "music('party') 20 s", group: 'music', dur: 20, from: 1.5, run: musicScene('party', 20) },
  { name: "music('play') 20 s", group: 'music', dur: 20, from: 2.5, run: musicScene('play', 20) },
  {
    name: "music('menu') ducked (from 2 s)",
    group: 'music',
    dur: 12,
    from: 3,
    run: (b) => {
      b.at(0, () => b.music('menu'));
      b.at(2, () => b.duck(true));
      b.pump(12);
    },
  },
  {
    name: 'crossfade menu>party>play>none',
    group: 'music',
    dur: 18,
    from: 1.5,
    run: (b) => {
      b.at(0, () => b.music('menu'));
      b.pump(5);
      b.at(5, () => b.music('party'));
      b.pump(10);
      b.at(10, () => b.music('play'));
      b.pump(14);
      b.at(14, () => b.music('none'));
      b.pump(18);
    },
  },
  {
    name: 'STRESS: 10 big sounds at once + music',
    group: 'stress',
    dur: 4,
    run: (b) => {
      b.at(0, () => b.music('party'));
      b.pump(4);
      b.at(0.5, () => {
        b.stamp(5);
        b.fanfare();
        b.balloonPop();
        b.confetti();
        b.beat(true);
        b.clink();
        b.thud(1);
        b.buttonClick();
        b.slice();
        b.newBest();
      });
    },
  },
  {
    name: 'STRESS: every method x200 in one frame',
    group: 'stress',
    dur: 2.5,
    run: (b) => {
      b.at(0.1, () => {
        for (let i = 0; i < 200; i++) {
          b.tap(); b.pop(); b.tick(i % 2 === 0); b.beat(true); b.scoreTick(i / 200); b.slider(i / 200); b.count(i);
          b.penLevel(1500); b.pourLevel(0.5); b.inflateLevel(0.8); b.slide(0.7); b.squeak(); b.clink(); b.stamp(4);
        }
        b.penStop(); b.pourStop(); b.inflateStop(); b.slide(0);
      });
      b.pump(2.5);
    },
  },
];

function musicScene(mode: 'menu' | 'play' | 'party', dur: number) {
  return (b: Bank) => {
    b.at(0, () => b.music(mode));
    b.pump(dur);
  };
}

async function render(s: Scene, limiter: boolean): Promise<{ buf: AudioBuffer; leftover: number }> {
  const ctx = new OfflineAudioContext(2, Math.ceil(s.dur * SR), SR);
  const b = createBank(ctx, { limiter });
  b.setVolumes(1, 1);
  s.run(b);
  const buf = await ctx.startRendering();
  await new Promise((r) => setTimeout(r, 30)); // let 'ended' events land
  return { buf, leftover: b.activeVoices() };
}

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

function measure(buf: AudioBuffer, from?: number) {
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const n = L.length;
  let peak = 0;
  let bad = false;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(L[i]);
    const c = Math.abs(R[i]);
    if (!Number.isFinite(a) || !Number.isFinite(c)) bad = true;
    if (a > peak) peak = a;
    if (c > peak) peak = c;
  }
  // Active region: from `from`, or first..last sample above -30 dB re peak.
  let i0 = 0;
  let i1 = n - 1;
  if (from !== undefined) i0 = Math.floor(from * buf.sampleRate);
  else {
    const thr = peak * 0.03;
    while (i0 < n && Math.abs(L[i0]) < thr && Math.abs(R[i0]) < thr) i0++;
    while (i1 > i0 && Math.abs(L[i1]) < thr && Math.abs(R[i1]) < thr) i1--;
  }
  let sum = 0;
  for (let i = i0; i <= i1; i++) sum += (L[i] * L[i] + R[i] * R[i]) / 2;
  const rms = Math.sqrt(sum / Math.max(1, i1 - i0 + 1));
  const W = Math.floor(buf.sampleRate * 0.1);
  let loud = 0;
  let loudAt = 0;
  for (let s = 0; s + W <= n; s += W / 4) {
    let q = 0;
    for (let i = s; i < s + W; i++) q += (L[i] * L[i] + R[i] * R[i]) / 2;
    const r = Math.sqrt(q / W);
    if (r > loud) {
      loud = r;
      loudAt = s;
    }
  }
  let tq = 0;
  for (let i = n - W; i < n; i++) tq += (L[i] * L[i] + R[i] * R[i]) / 2;
  const tail = Math.sqrt(tq / W);
  return { peak, rms, loud, tail, bad, centroid: centroid(L, R, loudAt, buf.sampleRate) };
}

function centroid(L: Float32Array, R: Float32Array, at: number, sr: number): number {
  const N = 4096;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const k = at + i < L.length ? at + i : L.length - 1;
    re[i] = ((L[k] + R[k]) / 2) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  }
  fft(re, im);
  let num = 0;
  let den = 0;
  for (let k = 1; k < N / 2; k++) {
    const m = Math.hypot(re[k], im[k]);
    num += m * ((k * sr) / N);
    den += m;
  }
  return den > 0 ? num / den : 0;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
    }
  }
}

export async function runOffline(filter?: string): Promise<Measure[]> {
  const out: Measure[] = [];
  for (const s of SCENES) {
    if (filter && !s.name.toLowerCase().includes(filter.toLowerCase()) && s.group !== filter) continue;
    const pre = await render(s, false);
    const post = await render(s, true);
    const m = measure(pre.buf, s.from);
    const p = measure(post.buf, s.from);
    out.push({
      name: s.name,
      group: s.group,
      peakDb: db(m.peak),
      rmsDb: db(m.rms),
      loudDb: db(m.loud),
      postPeakDb: db(p.peak),
      tailDb: db(m.tail),
      centroid: m.centroid,
      bad: m.bad || p.bad,
      leftover: pre.leftover,
    });
  }
  return out;
}

export function fmtTable(rows: Measure[]): string {
  const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
  const num = (x: number, n = 6) => {
    const s = x <= -150 ? '  -inf' : x.toFixed(1);
    return ' '.repeat(Math.max(0, n - s.length)) + s;
  };
  const head = `${pad('sound', 40)}  peak    rms   loud   post   tail  centroid  voices`;
  const lines = rows.map(
    (r) =>
      `${pad(r.name, 40)}${num(r.peakDb, 6)} ${num(r.rmsDb)} ${num(r.loudDb)} ${num(r.postPeakDb)} ${num(r.tailDb)} ${String(Math.round(r.centroid)).padStart(8)}  ${String(r.leftover).padStart(5)}${r.bad ? '  NaN!' : ''}`,
  );
  return [head, ...lines].join('\n');
}
