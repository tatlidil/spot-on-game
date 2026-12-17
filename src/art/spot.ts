// Spot — the Spot On! host. A little white dog with one black spot over his right eye (viewer's right), floppy ears,
// a tomato collar and a golden "spot" tag. Drawn entirely with Canvas 2D paths, in the sticker style of core/draw.ts.
//
// drawSpot is a pure function of (size, mood, t): blinks, gaze, ear flicks, breathing and props are all derived
// from t with a hash, so the same call always paints the same frame and many Spots can share one t.
//
// Internal unit space: the bust is 100 units tall, centred on (0, 0): head on top (-50), shoulders cut at +50.

import { PAL, SHADOW, clamp } from '../core/draw.ts';
import type { Mood } from './api.ts';

const TAU = Math.PI * 2;
const FUR = '#FFFFFF';
const FUR_SHADE = '#ECE4F2';
const PATCH = PAL.ink;
const MOUTH = '#6B2440';
const TONGUE = '#FF8C9E';
const TONGUE_LINE = '#E0566F';
const TEAR = '#7FD3FF';

// ---------------------------------------------------------------------------------------------------- time helpers

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const smooth = (v: number) => {
  v = clamp(v, 0, 1);
  return v * v * (3 - 2 * v);
};
const pulse = (d: number, dur: number) => (d < 0 || d > dur ? 0 : Math.sin((d / dur) * Math.PI));

/** 0 = open, 1 = shut. One blink every ~1.1–6.3 s, sometimes a double blink. */
function blink(t: number): number {
  const P = 3.7;
  const k = Math.floor(t / P);
  let v = 0;
  for (let j = k - 1; j <= k; j++) {
    const at = j * P + hash(j) * P * 0.7;
    v = Math.max(v, pulse(t - at, 0.17));
    if (hash(j + 77.3) > 0.72) v = Math.max(v, pulse(t - at - 0.3, 0.17));
  }
  return v;
}

/** Idle gaze: quick saccades to a new spot every few seconds, often back to the viewer. */
function gaze(t: number): [number, number] {
  const P = 2.9;
  const k = Math.floor(t / P);
  const f = t - k * P;
  const tgt = (j: number): [number, number] =>
    hash(j * 1.37 + 5) < 0.45 ? [0, 0] : [(hash(j + 11.1) - 0.5) * 1.5, (hash(j + 23.7) - 0.5) * 0.9];
  const a = tgt(k - 1);
  const b = tgt(k);
  const s = smooth(f / 0.16);
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
}

/** Ear flick: a quick damped flap, now and then, one ear (sometimes both). Radians. */
function earFlick(t: number, side: number): number {
  const P = 4.3;
  const k = Math.floor(t / P);
  let v = 0;
  for (let j = k - 1; j <= k; j++) {
    if (hash(j * 2.3 + 1) < 0.35) continue;
    const s = hash(j * 5.1 + 3) < 0.5 ? -1 : 1;
    if (s !== side && hash(j * 7.7) > 0.25) continue;
    const d = t - (j * P + 0.4 + hash(j * 3.3 + 9) * (P - 1.4));
    if (d >= 0 && d < 0.8) v += Math.sin(d * 28) * Math.exp(-d * 6) * 0.25;
  }
  return v;
}

// ---------------------------------------------------------------------------------------------------- pose

type EyeKind = 'open' | 'happy' | 'closed' | 'star' | 'wink';
interface Eye {
  kind: EyeKind;
  /** Upper lid: 1 = wide open, 0 = shut. */
  open: number;
  /** Lower lid smile, 0..1. */
  low: number;
  /** Lid slant: + = outer corner lower (sad puppy eyes). */
  slant: number;
  /** Eye scale. */
  s: number;
  /** Pupil scale. */
  pr: number;
  lx: number;
  ly: number;
  wet: number;
}
type MouthKind = 'w' | 'smile' | 'open' | 'huge' | 'grin' | 'flat' | 'frown' | 'o' | 'hmm' | 'snore';
interface Brow {
  y: number;
  /** + = inner end up (worried), - = inner end down (determined). */
  a: number;
}
interface Pose {
  eL: Eye;
  eR: Eye;
  bL: Brow | null;
  bR: Brow | null;
  mouth: MouthKind;
  blep: boolean;
  blush: number;
  earL: number;
  earR: number;
  tilt: number;
  hx: number;
  hy: number;
  by: number;
  sq: number;
  br: number;
  paw: boolean;
}

const eye = (o: Partial<Eye> = {}): Eye => ({
  kind: 'open',
  open: 1,
  low: 0,
  slant: 0,
  s: 1,
  pr: 1,
  lx: 0,
  ly: 0,
  wet: 0,
  ...o,
});

function pose(mood: Mood, t: number): Pose {
  const breath = Math.sin((t * TAU) / 3.4);
  const bl = blink(t);
  const p: Pose = {
    eL: eye(),
    eR: eye(),
    bL: null,
    bR: null,
    mouth: 'w',
    blep: false,
    blush: 0.45,
    earL: 0.28 + earFlick(t, -1),
    earR: 0.28 + earFlick(t, 1),
    tilt: 0,
    hx: 0,
    hy: -breath * 0.7,
    by: 0,
    sq: 0,
    br: breath,
    paw: false,
  };
  const sway = Math.sin(t * 0.9) * 0.025;
  switch (mood) {
    case 'happy': {
      const hop = Math.abs(Math.sin(t * 2.6));
      p.eL = eye({ kind: 'happy' });
      p.eR = eye({ kind: 'happy' });
      p.mouth = 'open';
      p.blush = 0.9;
      p.earL = 0.42 + hop * 0.1 + earFlick(t, -1) * 0.5;
      p.earR = 0.42 + hop * 0.1 + earFlick(t, 1) * 0.5;
      p.tilt = -0.09 + Math.sin(t * 2.6) * 0.05;
      p.hy += -hop * 1.6;
      p.bL = { y: -2.5, a: 0.1 };
      p.bR = { y: -2.5, a: 0.1 };
      break;
    }
    case 'ecstatic': {
      const ph = t * 2.1;
      const b = Math.abs(Math.sin(ph * Math.PI));
      const star = 1 + Math.sin(t * 9) * 0.07;
      p.eL = eye({ kind: 'star', s: star });
      p.eR = eye({ kind: 'star', s: star });
      p.mouth = 'huge';
      p.blush = 1;
      p.by = -6 * b;
      p.sq = 0.06 * Math.pow(1 - b, 4);
      const flap = Math.sin(ph * Math.PI * 2 - 0.6);
      p.earL = 0.45 + flap * 0.16;
      p.earR = 0.45 + flap * 0.16;
      p.tilt = Math.sin(ph * Math.PI) * 0.07;
      p.hy = -b * 1.5;
      p.bL = { y: -5, a: 0.15 };
      p.bR = { y: -5, a: 0.15 };
      break;
    }
    case 'proud': {
      p.eL = eye({ kind: 'wink' });
      p.eR = eye({ open: 0.9 - bl * 0.85, low: 0.38, lx: -0.1 });
      p.mouth = 'grin';
      p.blush = 0.7;
      p.tilt = 0.1 + sway;
      p.hy -= 2;
      p.bL = { y: 2.5, a: -0.1 };
      p.bR = { y: -4.5, a: -0.12 };
      p.earL = 0.4 + earFlick(t, -1);
      p.earR = 0.4 + earFlick(t, 1);
      break;
    }
    case 'ok': {
      p.eL = eye({ open: 1 - bl, low: 0.5 });
      p.eR = eye({ open: 1 - bl, low: 0.5 });
      p.mouth = 'smile';
      p.blush = 0.65;
      p.tilt = 0.06 + Math.sin(t * 1.7) * 0.025;
      p.earL = 0.36 + earFlick(t, -1);
      p.earR = 0.36 + earFlick(t, 1);
      break;
    }
    case 'meh': {
      const look = -0.75 + Math.sin(t * 0.7) * 0.08;
      p.eL = eye({ open: 0.58 * (1 - bl), lx: look, ly: 0.2 });
      p.eR = eye({ open: 0.58 * (1 - bl), lx: look, ly: 0.2 });
      p.bL = { y: -6, a: -0.18 };
      p.bR = { y: 1.5, a: 0 };
      p.mouth = 'flat';
      p.blush = 0.15;
      p.tilt = -0.05 + sway * 0.5;
      p.earL = 0.16 + earFlick(t, -1) * 0.5;
      p.earR = 0.16 + earFlick(t, 1) * 0.5;
      break;
    }
    case 'sad': {
      p.eL = eye({ open: 0.88 * (1 - bl), slant: 0.32, pr: 1.18, ly: 0.35, wet: 1 });
      p.eR = eye({ open: 0.88 * (1 - bl), slant: 0.32, pr: 1.18, ly: 0.35, wet: 1 });
      p.bL = { y: -1.5, a: 0.5 };
      p.bR = { y: -1.5, a: 0.5 };
      p.mouth = 'frown';
      p.blush = 0.3;
      p.earL = 0.15 + Math.sin(t * 1.3) * 0.02;
      p.earR = 0.15 + Math.sin(t * 1.3 + 1) * 0.02;
      p.hy += 3;
      p.tilt = -0.06;
      break;
    }
    case 'shocked': {
      const jx = Math.sin(t * 47) * 0.35;
      p.eL = eye({ s: 1.2, pr: 0.5, lx: jx * 0.2 });
      p.eR = eye({ s: 1.2, pr: 0.5, lx: jx * 0.2 });
      p.bL = { y: -6.5, a: 0.18 };
      p.bR = { y: -6.5, a: 0.18 };
      p.mouth = 'o';
      p.blush = 0;
      p.earL = 0.5 + Math.sin(t * 38) * 0.04;
      p.earR = 0.5 + Math.sin(t * 38 + 1) * 0.04;
      p.hy = -3;
      p.hx = jx;
      break;
    }
    case 'thinking': {
      const drift = Math.sin(t * 0.8) * 0.12;
      p.eL = eye({ open: 0.9 * (1 - bl), lx: 0.6 + drift, ly: -0.85 });
      p.eR = eye({ open: 0.9 * (1 - bl), lx: 0.6 + drift, ly: -0.85 });
      p.bL = { y: -1, a: -0.05 };
      p.bR = { y: -5.5, a: -0.15 };
      p.mouth = 'hmm';
      p.blush = 0.35;
      p.tilt = 0.13 + Math.sin(t * 1.1) * 0.025;
      p.paw = true;
      p.earL = 0.3 + earFlick(t, -1);
      p.earR = 0.3 + earFlick(t, 1);
      break;
    }
    case 'sleepy': {
      const sb = Math.sin((t * TAU) / 4.6);
      p.br = sb;
      p.eL = eye({ kind: 'closed' });
      p.eR = eye({ kind: 'closed' });
      p.mouth = 'snore';
      p.blush = 0.5;
      p.earL = 0.1 + sb * 0.04;
      p.earR = 0.1 + sb * 0.04;
      p.tilt = 0.15 + Math.sin(t * 0.55) * 0.03;
      p.hy = 2.5 - sb * 1.6;
      break;
    }
    default: {
      // idle
      const [gx, gy] = gaze(t);
      p.eL = eye({ open: 1 - bl, lx: gx, ly: gy });
      p.eR = eye({ open: 1 - bl, lx: gx, ly: gy });
      p.blep = true;
      p.tilt = sway;
    }
  }
  return p;
}

// ---------------------------------------------------------------------------------------------------- shapes

/** Head, head-local (centre 0,0), clockwise. */
function headPath(g: CanvasRenderingContext2D) {
  g.moveTo(0, -30);
  g.bezierCurveTo(23, -30, 38.5, -19, 38.5, 1);
  g.bezierCurveTo(38.5, 20, 23, 30.5, 0, 30.5);
  g.bezierCurveTo(-23, 30.5, -38.5, 20, -38.5, 1);
  g.bezierCurveTo(-38.5, -19, -23, -30, 0, -30);
  g.closePath();
}

/** Shoulders, bust coords, clockwise. */
function bodyPath(g: CanvasRenderingContext2D) {
  g.moveTo(-31, 50);
  g.bezierCurveTo(-32, 24, -21, 9, 0, 9);
  g.bezierCurveTo(21, 9, 32, 24, 31, 50);
  g.closePath();
}

// The spot: an organic blob around the right eye, precomputed once.
const PATCH_PTS: number[] = (() => {
  const out: number[] = [];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = 16.4 + 1.7 * Math.sin(3 * a + 0.7) + 1.2 * Math.cos(2 * a - 0.4);
    out.push(18.6 + Math.cos(a) * r * 1.03, -5 + Math.sin(a) * r * 0.97);
  }
  return out;
})();

function patchPath(g: CanvasRenderingContext2D) {
  const p = PATCH_PTS;
  const n = p.length / 2;
  g.beginPath();
  g.moveTo((p[0] + p[2]) / 2, (p[1] + p[3]) / 2);
  for (let i = 1; i <= n; i++) {
    const a = i % n;
    const b = (i + 1) % n;
    g.quadraticCurveTo(p[a * 2], p[a * 2 + 1], (p[a * 2] + p[b * 2]) / 2, (p[a * 2 + 1] + p[b * 2 + 1]) / 2);
  }
  g.closePath();
}

// Ear in its own frame: +x = outward, +y = down along the ear, root at (0,0). Start point + cubic segments.
const EAR = [
  [-6.5, 0],
  [-5.5, -7, 8, -8, 9.5, -1.5],
  [14, 8, 16.5, 25, 11.5, 36],
  [7.5, 43.5, -5, 43.5, -9, 35],
  [-12, 25, -9, 9, -6.5, 0],
];
const EAR_IN = EAR.map((s) => s.map((v, i) => (i % 2 === 0 ? v * 0.5 + 1.5 : v * 0.66 + 11)));

/** Adds an ear subpath. Always clockwise on screen (mirrored ear is traversed backwards) so silhouettes union. */
function earPath(g: CanvasRenderingContext2D, shape: number[][], side: number, a: number, rx: number, ry: number) {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const X = (lx: number, ly: number) => rx + side * (lx * ca + ly * sa);
  const Y = (lx: number, ly: number) => ry - lx * sa + ly * ca;
  if (side > 0) {
    g.moveTo(X(shape[0][0], shape[0][1]), Y(shape[0][0], shape[0][1]));
    for (let i = 1; i < shape.length; i++) {
      const s = shape[i];
      g.bezierCurveTo(X(s[0], s[1]), Y(s[0], s[1]), X(s[2], s[3]), Y(s[2], s[3]), X(s[4], s[5]), Y(s[4], s[5]));
    }
  } else {
    const last = shape[shape.length - 1];
    g.moveTo(X(last[4], last[5]), Y(last[4], last[5]));
    for (let i = shape.length - 1; i >= 1; i--) {
      const s = shape[i];
      const prev = shape[i - 1];
      const px = i - 1 === 0 ? prev[0] : prev[4];
      const py = i - 1 === 0 ? prev[1] : prev[5];
      g.bezierCurveTo(X(s[2], s[3]), Y(s[2], s[3]), X(s[0], s[1]), Y(s[0], s[1]), X(px, py), Y(px, py));
    }
  }
  g.closePath();
}

const EAR_ROOT_X = 27;
const EAR_ROOT_Y = -19;

function frontPawPath(g: CanvasRenderingContext2D, cx: number) {
  g.moveTo(cx + 10, 50);
  g.bezierCurveTo(cx + 10.5, 43, cx + 6, 39.5, cx, 39.5);
  g.bezierCurveTo(cx - 6, 39.5, cx - 10.5, 43, cx - 10, 50);
  g.closePath();
}

/** The raised thinking paw: an arm from the chest up to the chin. Bust coords, clockwise. */
function raisedPawPath(g: CanvasRenderingContext2D) {
  g.moveTo(25, 50);
  g.bezierCurveTo(24, 40, 21, 32, 18, 26);
  g.bezierCurveTo(16, 20, 10, 17, 4, 18.5);
  g.bezierCurveTo(-3, 20, -4, 27, 0, 30);
  g.bezierCurveTo(4, 33, 8, 35, 9, 41);
  g.bezierCurveTo(10, 45, 10, 48, 10, 50);
  g.closePath();
}

function sparklePath(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  const k = r * 0.2;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const P = (px: number, py: number): [number, number] => [x + px * c - py * s, y + px * s + py * c];
  g.beginPath();
  let p = P(0, -r);
  g.moveTo(p[0], p[1]);
  const pts: [number, number, number, number][] = [
    [k, -k, r, 0],
    [k, k, 0, r],
    [-k, k, -r, 0],
    [-k, -k, 0, -r],
  ];
  for (const q of pts) {
    const c1 = P(q[0], q[1]);
    p = P(q[2], q[3]);
    g.quadraticCurveTo(c1[0], c1[1], p[0], p[1]);
  }
  g.closePath();
}

function starPath(g: CanvasRenderingContext2D, x: number, y: number, R: number, r: number, rot: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot - Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.closePath();
}

// ---------------------------------------------------------------------------------------------------- face parts

function drawEye(g: CanvasRenderingContext2D, cx: number, cy: number, side: number, e: Eye, lw: number, t: number) {
  const onPatch = side > 0;
  const fur = onPatch ? PATCH : FUR;
  const line = onPatch ? '#FFFFFF' : PAL.ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (e.kind === 'open' && e.open < 0.12) {
    // mid-blink: a soft closed line
    g.beginPath();
    g.moveTo(cx - 6.8, cy + 1.5);
    g.quadraticCurveTo(cx, cy + 4.5, cx + 6.8, cy + 1.5);
    g.strokeStyle = line;
    g.lineWidth = lw * 0.95;
    g.stroke();
    return;
  }
  switch (e.kind) {
    case 'happy': {
      g.beginPath();
      g.moveTo(cx - 7, cy + 3.5);
      g.quadraticCurveTo(cx, cy - 8.5, cx + 7, cy + 3.5);
      g.strokeStyle = line;
      g.lineWidth = lw * 1.15;
      g.stroke();
      return;
    }
    case 'closed': {
      g.beginPath();
      g.moveTo(cx - 7, cy + 0.5);
      g.quadraticCurveTo(cx, cy + 7, cx + 7, cy + 0.5);
      g.strokeStyle = line;
      g.lineWidth = lw * 1.05;
      g.stroke();
      // a little lash at the outer corner
      g.beginPath();
      g.moveTo(cx + side * 6.6, cy + 1);
      g.lineTo(cx + side * 9.2, cy - 0.6);
      g.lineWidth = lw * 0.75;
      g.stroke();
      return;
    }
    case 'wink': {
      const d = -side; // chevron points toward the nose
      g.beginPath();
      g.moveTo(cx - 5.5 * d, cy - 5.5);
      g.lineTo(cx + 5 * d, cy + 0.5);
      g.lineTo(cx - 5.5 * d, cy + 5.5);
      g.strokeStyle = line;
      g.lineWidth = lw * 1.1;
      g.stroke();
      return;
    }
    case 'star': {
      const R = 10.5 * e.s;
      const rot = Math.sin(t * 3 + side) * 0.18;
      starPath(g, cx, cy + 0.5, R, R * 0.48, rot);
      g.fillStyle = PAL.sun;
      g.fill();
      g.strokeStyle = PAL.ink;
      g.lineWidth = lw * 0.8;
      g.stroke();
      g.beginPath();
      g.arc(cx - R * 0.22, cy - R * 0.12, R * 0.16, 0, TAU);
      g.fillStyle = '#FFFFFF';
      g.fill();
      return;
    }
  }
  // open eye
  const rx = 7.2 * e.s;
  const ry = 8.8 * e.s;
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  g.fillStyle = '#FFFFFF';
  g.fill();
  g.save();
  g.clip();
  const pr = 5.3 * e.pr;
  const px = cx + e.lx * Math.max(0, rx - pr * 0.9) * 0.9;
  const py = cy + e.ly * Math.max(0, ry - pr * 0.9) * 0.85;
  g.beginPath();
  g.ellipse(px, py, pr, pr * 1.1, 0, 0, TAU);
  g.fillStyle = PAL.ink;
  g.fill();
  g.fillStyle = '#FFFFFF';
  g.beginPath();
  g.arc(px - pr * 0.36, py - pr * 0.42, pr * (0.36 + e.wet * 0.08), 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(px + pr * 0.38, py + pr * 0.42, pr * (0.16 + e.wet * 0.06), 0, TAU);
  g.fill();
  if (e.wet > 0) {
    // watery lower rim
    g.beginPath();
    g.ellipse(cx, cy + ry * 0.95, rx * 0.9, ry * 0.32, 0, 0, TAU);
    g.fillStyle = 'rgba(127,211,255,0.55)';
    g.fill();
  }
  if (e.open < 0.999) {
    const lidY = cy - ry + 2 * ry * (1 - e.open);
    const sl = e.slant * side * rx * 0.8;
    g.beginPath();
    g.moveTo(cx - rx - 2, cy - ry - 3);
    g.lineTo(cx + rx + 2, cy - ry - 3);
    g.lineTo(cx + rx + 2, lidY + sl);
    g.quadraticCurveTo(cx, lidY + 1.6, cx - rx - 2, lidY - sl);
    g.closePath();
    g.fillStyle = fur;
    g.fill();
    g.beginPath();
    g.moveTo(cx + rx + 2, lidY + sl);
    g.quadraticCurveTo(cx, lidY + 1.6, cx - rx - 2, lidY - sl);
    g.strokeStyle = PAL.ink;
    g.lineWidth = lw * 0.8;
    g.stroke();
  }
  if (e.low > 0) {
    const y0 = cy + ry * (1 - e.low * 0.45);
    const yc = cy + ry * (1 - e.low * 2.1);
    g.beginPath();
    g.moveTo(cx - rx - 2, cy + ry + 3);
    g.lineTo(cx - rx - 2, y0);
    g.quadraticCurveTo(cx, yc, cx + rx + 2, y0);
    g.lineTo(cx + rx + 2, cy + ry + 3);
    g.closePath();
    g.fillStyle = fur;
    g.fill();
    g.beginPath();
    g.moveTo(cx - rx - 2, y0);
    g.quadraticCurveTo(cx, yc, cx + rx + 2, y0);
    g.strokeStyle = PAL.ink;
    g.lineWidth = lw * 0.8;
    g.stroke();
  }
  g.restore();
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.8;
  g.stroke();
}

function browStroke(g: CanvasRenderingContext2D, cx: number, side: number, b: Brow) {
  const y = -14 + b.y;
  const dy = Math.sin(b.a) * 5;
  const inner = cx - side * 5;
  const outer = cx + side * 5;
  g.moveTo(outer, y + dy);
  g.quadraticCurveTo(cx, y - 2.2, inner, y - dy);
}

function drawBrows(g: CanvasRenderingContext2D, p: Pose, lw: number) {
  if (!p.bL && !p.bR) return;
  const path = () => {
    g.beginPath();
    if (p.bL) browStroke(g, -15, -1, p.bL);
    if (p.bR) browStroke(g, 15, 1, p.bR);
  };
  g.lineCap = 'round';
  g.lineWidth = lw * 1.1;
  path();
  g.strokeStyle = PAL.ink;
  g.stroke();
  // the part of a brow that sits on the spot is drawn white
  g.save();
  patchPath(g);
  g.clip();
  path();
  g.strokeStyle = '#FFFFFF';
  g.stroke();
  g.restore();
}

function drawNose(g: CanvasRenderingContext2D, lw: number, sniff: number) {
  const cy = 11 + sniff;
  g.beginPath();
  g.moveTo(-7.5, cy - 2);
  g.bezierCurveTo(-7.5, cy - 5.2, -4.5, cy - 5.5, 0, cy - 5.5);
  g.bezierCurveTo(4.5, cy - 5.5, 7.5, cy - 5.2, 7.5, cy - 2);
  g.bezierCurveTo(7.5, cy + 1.5, 3, cy + 4, 0, cy + 4);
  g.bezierCurveTo(-3, cy + 4, -7.5, cy + 1.5, -7.5, cy - 2);
  g.closePath();
  // white halo keeps the nose apart from the spot
  g.strokeStyle = '#FFFFFF';
  g.lineWidth = lw * 1.7;
  g.stroke();
  g.fillStyle = PAL.ink;
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.5;
  g.stroke();
  g.beginPath();
  g.ellipse(-2.6, cy - 3, 2.6, 1.3, -0.15, 0, TAU);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fill();
}

function fillOpenMouth(g: CanvasRenderingContext2D, path: () => void, tongueX: number, tongueY: number, tr: number, lw: number) {
  path();
  g.fillStyle = MOUTH;
  g.fill();
  g.save();
  path();
  g.clip();
  g.beginPath();
  g.ellipse(tongueX, tongueY, tr * 1.25, tr, 0, 0, TAU);
  g.fillStyle = TONGUE;
  g.fill();
  g.beginPath();
  g.moveTo(tongueX, tongueY - tr * 0.75);
  g.lineTo(tongueX, tongueY - tr * 0.1);
  g.strokeStyle = TONGUE_LINE;
  g.lineWidth = lw * 0.5;
  g.stroke();
  g.restore();
  path();
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.85;
  g.stroke();
}

function drawMouth(g: CanvasRenderingContext2D, p: Pose, lw: number, t: number) {
  const ink = PAL.ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = ink;
  g.lineWidth = lw * 0.85;
  const philtrum = (to: number) => {
    g.beginPath();
    g.moveTo(0, 14.5);
    g.lineTo(0, to);
    g.strokeStyle = ink;
    g.lineWidth = lw * 0.85;
    g.stroke();
  };
  switch (p.mouth) {
    case 'w': {
      if (p.blep) {
        // a tiny tongue tip ("blep")
        g.beginPath();
        g.moveTo(0.6, 18.5);
        g.lineTo(0.6, 21.5);
        g.quadraticCurveTo(0.6, 25.2, 3.4, 25.2);
        g.quadraticCurveTo(6.2, 25.2, 6.2, 21.5);
        g.lineTo(6.2, 18.5);
        g.fillStyle = TONGUE;
        g.fill(); // open path: no outline along the top, the mouth line covers it
        g.lineWidth = lw * 0.6;
        g.stroke();
      }
      philtrum(16.5);
      g.beginPath();
      g.moveTo(-7.5, 16.6);
      g.quadraticCurveTo(-3.6, 21.6, 0, 16.5);
      g.quadraticCurveTo(3.6, 21.6, 7.5, 16.6);
      g.lineWidth = lw * 0.85;
      g.stroke();
      return;
    }
    case 'smile': {
      philtrum(17);
      g.beginPath();
      g.moveTo(-10, 15.2);
      g.quadraticCurveTo(-5, 23, 0, 17);
      g.quadraticCurveTo(5, 23, 10, 15.2);
      g.stroke();
      return;
    }
    case 'open': {
      const path = () => {
        g.beginPath();
        g.moveTo(-10.5, 16);
        g.quadraticCurveTo(0, 18.5, 10.5, 16);
        g.bezierCurveTo(10, 24, 5.5, 27.5, 0, 27.5);
        g.bezierCurveTo(-5.5, 27.5, -10, 24, -10.5, 16);
        g.closePath();
      };
      fillOpenMouth(g, path, 0, 27, 5.8, lw);
      philtrum(16.8);
      return;
    }
    case 'huge': {
      const path = () => {
        g.beginPath();
        g.moveTo(-13.5, 15);
        g.quadraticCurveTo(0, 18, 13.5, 15);
        g.bezierCurveTo(13, 25, 7.5, 30.5, 0, 30.5);
        g.bezierCurveTo(-7.5, 30.5, -13, 25, -13.5, 15);
        g.closePath();
      };
      fillOpenMouth(g, path, 0, 30, 7.5, lw);
      philtrum(16.5);
      return;
    }
    case 'grin': {
      const path = () => {
        g.beginPath();
        g.moveTo(-6, 17.5);
        g.quadraticCurveTo(2, 18.5, 11, 13.5);
        g.bezierCurveTo(11, 20.5, 7, 25, 1.5, 25);
        g.bezierCurveTo(-3, 25, -5.5, 21.5, -6, 17.5);
        g.closePath();
      };
      fillOpenMouth(g, path, 3, 25, 4.6, lw);
      philtrum(17.6);
      // little smug tuck at the left corner
      g.beginPath();
      g.moveTo(-6, 17.5);
      g.quadraticCurveTo(-8.5, 17.8, -9.5, 16);
      g.stroke();
      return;
    }
    case 'flat': {
      philtrum(18);
      g.beginPath();
      g.moveTo(-8, 19);
      g.lineTo(7.5, 18);
      g.stroke();
      return;
    }
    case 'frown': {
      philtrum(17.2);
      const w = Math.sin(t * 11) * 0.5;
      g.beginPath();
      g.moveTo(-8.5, 22.5);
      g.quadraticCurveTo(-6.5, 18.5 + w, -4, 19.5);
      g.quadraticCurveTo(-2, 20.5 - w, 0, 18.5);
      g.quadraticCurveTo(2, 20.5 + w, 4, 19.5);
      g.quadraticCurveTo(6.5, 18.5 - w, 8.5, 22.5);
      g.stroke();
      return;
    }
    case 'o': {
      const path = () => {
        g.beginPath();
        g.ellipse(0, 22.5, 5, 6.3, 0, 0, TAU);
      };
      fillOpenMouth(g, path, 0, 28, 4, lw);
      philtrum(16.2);
      return;
    }
    case 'hmm': {
      philtrum(17.5);
      g.beginPath();
      g.moveTo(-3, 19.5);
      g.quadraticCurveTo(1, 17.5, 4, 19);
      g.quadraticCurveTo(7, 20.5, 9.5, 18);
      g.stroke();
      return;
    }
    case 'snore': {
      philtrum(17);
      const path = () => {
        g.beginPath();
        g.ellipse(0.5, 20.5, 2.8 + p.br * 0.4, 2.3 + p.br * 0.5, 0, 0, TAU);
      };
      path();
      g.fillStyle = MOUTH;
      g.fill();
      g.lineWidth = lw * 0.75;
      g.stroke();
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------- props

function stickerStroke(g: CanvasRenderingContext2D, color: string, lw: number, w: number) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = PAL.ink;
  g.lineWidth = w + lw * 1.6;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}

function drawSparkle(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, color: string, lw: number) {
  if (r <= 0.2) return;
  sparklePath(g, x, y, r, rot);
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.7;
  g.lineJoin = 'round';
  g.stroke();
}

const SPARKS: [number, number, number, string][] = [
  [-44, -42, 7, PAL.sun],
  [44, -44, 8, PAL.sun],
  [52, -13, 5, PAL.pink],
  [-52, -11, 5, PAL.sky],
  [17, -48, 5, PAL.sky],
  [-17, -47, 4.5, PAL.pink],
];

function drawProps(g: CanvasRenderingContext2D, mood: Mood, p: Pose, lw: number, t: number) {
  switch (mood) {
    case 'ecstatic': {
      for (let i = 0; i < SPARKS.length; i++) {
        const s = SPARKS[i];
        const k = 0.55 + 0.45 * Math.sin(t * 5.2 + i * 1.9);
        drawSparkle(g, s[0], s[1] + Math.sin(t * 3 + i) * 1.5, s[2] * k, t * 0.8 + i, s[3], lw);
      }
      return;
    }
    case 'proud': {
      const c = (t % 2.4) / 2.4;
      const k = pulse(c - 0.1, 0.5);
      drawSparkle(g, 4.5, 29.5, 5.5 * k, 0.3, '#FFFFFF', lw);
      drawSparkle(g, 40, -40, 6 * pulse(c - 0.45, 0.6), 0, PAL.sun, lw);
      return;
    }
    case 'shocked': {
      g.save();
      g.translate(p.hx, -10 + p.hy);
      const k = 0.85 + Math.sin(t * 20) * 0.15;
      g.beginPath();
      const rays: [number, number][] = [
        [-2.45, 1],
        [-2.1, 1.1],
        [-1.05, 1.1],
        [-0.7, 1],
      ];
      for (const [a, l] of rays) {
        const r0 = 43;
        const r1 = 43 + 9 * l * k;
        g.moveTo(Math.cos(a) * r0 * 1.02, Math.sin(a) * r0 * 0.95);
        g.lineTo(Math.cos(a) * r1 * 1.02, Math.sin(a) * r1 * 0.95);
      }
      g.strokeStyle = PAL.ink;
      g.lineCap = 'round';
      g.lineWidth = lw * 0.95;
      g.stroke();
      // sweat drop on the brow
      const sy = -20 + ((t * 0.8) % 1) * 4;
      g.beginPath();
      g.moveTo(-30, sy - 7);
      g.bezierCurveTo(-27, sy - 2, -25.5, sy, -25.5, sy + 1.8);
      g.arc(-30, sy + 1.8, 4.5, 0, Math.PI, false);
      g.bezierCurveTo(-34.5, sy, -33, sy - 2, -30, sy - 7);
      g.closePath();
      g.fillStyle = TEAR;
      g.fill();
      g.strokeStyle = PAL.ink;
      g.lineWidth = lw * 0.6;
      g.stroke();
      g.restore();
      return;
    }
    case 'thinking': {
      const bob = Math.sin(t * 2.2) * 2;
      g.save();
      g.translate(42, -41 + bob);
      g.rotate(0.18 + Math.sin(t * 1.3) * 0.08);
      g.beginPath();
      g.arc(0, -4, 5.2, Math.PI * 1.05, Math.PI * 2.42);
      g.quadraticCurveTo(0.6, 1.8, 0.6, 4);
      stickerStroke(g, PAL.sun, lw, 3.6);
      g.beginPath();
      g.arc(0.6, 10, 2.6, 0, TAU);
      g.fillStyle = PAL.sun;
      g.fill();
      g.strokeStyle = PAL.ink;
      g.lineWidth = lw * 0.8;
      g.stroke();
      g.restore();
      return;
    }
    case 'sleepy': {
      for (let i = 0; i < 3; i++) {
        const c = (t / 3.3 + i / 3) % 1;
        const a = c < 0.15 ? c / 0.15 : c > 0.75 ? (1 - c) / 0.25 : 1;
        const s = 3 + c * 3.5;
        const zx = 27 + c * 12 + Math.sin(c * 7 + i) * 2.5;
        const zy = -33 - c * 18;
        g.save();
        g.globalAlpha = a;
        g.translate(zx, zy);
        g.rotate(-0.15 + Math.sin(c * 5) * 0.1);
        g.beginPath();
        g.moveTo(-s, -s);
        g.lineTo(s, -s);
        g.lineTo(-s, s);
        g.lineTo(s, s);
        stickerStroke(g, PAL.sky, lw, 2.6);
        g.restore();
      }
      return;
    }
  }
}

function drawEars(g: CanvasRenderingContext2D, p: Pose, lw: number) {
  for (const side of [-1, 1]) {
    const a = side < 0 ? p.earL : p.earR;
    const rx = side * EAR_ROOT_X;
    g.beginPath();
    earPath(g, EAR, side, a, rx, EAR_ROOT_Y);
    g.fillStyle = FUR;
    g.fill();
    g.beginPath();
    earPath(g, EAR_IN, side, a, rx, EAR_ROOT_Y);
    g.fillStyle = FUR_SHADE;
    g.fill();
    g.beginPath();
    earPath(g, EAR, side, a, rx, EAR_ROOT_Y);
    g.strokeStyle = PAL.ink;
    g.lineWidth = lw;
    g.stroke();
  }
}

// ---------------------------------------------------------------------------------------------------- main

/** Spot's bust spans -50..50 units; with his ears, flaps, sparkles and Zs the paint reaches about x ±61,
 * y -62..53. FIT/FIT_OY map that into the size×size box with a small margin (checked by tools/art/bounds.ts). */
const FIT = 0.785;
const FIT_OY = 4;

/** Spot the dog, bust centred on (x, y), `size` = height in CSS px. Pure: same inputs, same pixels. */
export function drawSpot(g: CanvasRenderingContext2D, x: number, y: number, size: number, mood: Mood, t: number): void {
  if (!(size > 0)) return;
  // The whole drawing (ears, flaps, bounce, props, shadow) is scaled by FIT so it stays inside the size×size box.
  const u = (size / 100) * FIT;
  const lw = clamp(1.1 + size * 0.02, 1.6, 6.5) / u;
  const drop = clamp(size * 0.03, 1.5, 6) / u;
  const p = pose(mood, t);
  const headY = -10 + p.hy;

  g.save();
  g.translate(x, y);
  g.scale(u, u);
  g.translate(0, FIT_OY + p.by);
  if (p.sq) {
    g.translate(0, 50);
    g.scale(1 + p.sq, 1 - p.sq);
    g.translate(0, -50);
  }
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // --- hard offset shadow of the whole silhouette (one union path, so overlaps don't double up)
  g.beginPath();
  g.save();
  g.translate(0, drop);
  bodyPath(g);
  g.translate(p.hx, headY);
  g.rotate(p.tilt);
  headPath(g);
  earPath(g, EAR, -1, p.earL, -EAR_ROOT_X, EAR_ROOT_Y);
  earPath(g, EAR, 1, p.earR, EAR_ROOT_X, EAR_ROOT_Y);
  g.restore();
  g.fillStyle = SHADOW;
  g.fill();

  // --- body
  g.save();
  g.translate(0, 50);
  g.scale(1 + 0.006 * p.br, 1 + 0.014 * p.br);
  g.translate(0, -50);
  g.beginPath();
  bodyPath(g);
  g.fillStyle = FUR_SHADE;
  g.fill();
  g.save();
  g.clip();
  g.beginPath();
  g.ellipse(-3, 26, 30, 30, 0, 0, TAU);
  g.fillStyle = FUR;
  g.fill();
  // collar
  g.beginPath();
  g.moveTo(-36, 16);
  g.quadraticCurveTo(0, 36, 36, 16);
  g.strokeStyle = PAL.ink;
  g.lineWidth = 8 + lw * 1.7;
  g.stroke();
  g.strokeStyle = PAL.tomato;
  g.lineWidth = 8;
  g.stroke();
  g.restore();
  g.beginPath();
  bodyPath(g);
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw;
  g.stroke();
  // tag
  const sw = Math.sin(t * 1.9) * 0.12 + p.tilt * 0.6;
  g.save();
  g.translate(0, 27.5);
  g.rotate(sw);
  g.beginPath();
  g.arc(0, 5.5, 6.2, 0, TAU);
  g.fillStyle = PAL.sun;
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.85;
  g.stroke();
  g.beginPath();
  g.arc(0, 5.5, 2.1, 0, TAU);
  g.fillStyle = PAL.ink;
  g.fill();
  g.restore();
  // front paws resting on the bottom edge
  if (!p.paw) {
    g.beginPath();
    frontPawPath(g, -14);
    frontPawPath(g, 14);
  } else {
    g.beginPath();
    frontPawPath(g, -14);
  }
  g.fillStyle = FUR;
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw * 0.9;
  g.stroke();
  g.beginPath();
  for (const cx of p.paw ? [-14] : [-14, 14]) {
    g.moveTo(cx - 3.3, 50);
    g.lineTo(cx - 3.3, 46);
    g.moveTo(cx + 3.3, 50);
    g.lineTo(cx + 3.3, 46);
  }
  g.lineWidth = lw * 0.6;
  g.stroke();
  g.restore();

  // --- head
  g.save();
  g.translate(p.hx, headY);
  g.rotate(p.tilt);
  drawEars(g, p, lw); // behind the head: they frame the face
  g.beginPath();
  headPath(g);
  g.fillStyle = FUR_SHADE;
  g.fill();
  g.save();
  g.clip();
  g.beginPath();
  g.ellipse(-2.5, -3.5, 37.5, 31.5, 0, 0, TAU);
  g.fillStyle = FUR;
  g.fill();
  patchPath(g);
  g.fillStyle = PATCH;
  g.fill();
  g.restore();
  g.beginPath();
  headPath(g);
  g.strokeStyle = PAL.ink;
  g.lineWidth = lw;
  g.stroke();

  // cheeks
  if (p.blush > 0) {
    g.globalAlpha = p.blush * 0.8;
    g.fillStyle = PAL.blush;
    g.beginPath();
    g.ellipse(-25, 15.5, 6.5, 3.8, 0, 0, TAU);
    g.ellipse(25, 15.5, 6.5, 3.8, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }

  drawEye(g, -15, 1, -1, p.eL, lw, t);
  drawEye(g, 15, 1, 1, p.eR, lw, t);
  drawBrows(g, p, lw);
  drawMouth(g, p, lw, t);
  drawNose(g, lw, mood === 'idle' ? pulse((t % 5.3) - 4.2, 0.25) * -0.8 : 0);


  if (mood === 'sad') {
    // one tear rolling down from the left eye
    const c = (t % 2.6) / 2.6;
    const ty = 9 + smooth(c / 0.8) * 16;
    const a = c < 0.1 ? c / 0.1 : c > 0.8 ? 1 - (c - 0.8) / 0.2 : 1;
    const s = 0.7 + Math.min(c, 0.3);
    g.save();
    g.globalAlpha = a;
    g.translate(-19.5, ty);
    g.scale(s, s);
    g.beginPath();
    g.moveTo(0, -6);
    g.bezierCurveTo(2.5, -2, 4, 0, 4, 2);
    g.arc(0, 2, 4, 0, Math.PI, false);
    g.bezierCurveTo(-4, 0, -2.5, -2, 0, -6);
    g.closePath();
    g.fillStyle = TEAR;
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = (lw * 0.6) / s;
    g.stroke();
    g.restore();
  }
  g.restore();

  // --- raised thinking paw (over the chin)
  if (p.paw) {
    g.save();
    g.translate(0, Math.sin(t * 1.1) * 0.8);
    g.beginPath();
    raisedPawPath(g);
    g.fillStyle = FUR;
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = lw * 0.9;
    g.stroke();
    g.beginPath();
    g.moveTo(1.5, 21.5);
    g.lineTo(4.5, 24.5);
    g.moveTo(6.5, 19.5);
    g.lineTo(9, 23);
    g.lineWidth = lw * 0.6;
    g.stroke();
    g.restore();
  }

  drawProps(g, mood, p, lw, t);
  g.restore();
}
