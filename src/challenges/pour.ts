// Fill it to the line: hold to tilt the jug and pour, let go to stop — but whatever is already falling still lands.
// The glass is not a cylinder, so the level rises at a changing speed. Score = |final level − line| as a share of the
// glass height (score = 100 − 350·err: 2 % → 93, 5 % → 82.5). Reveal: a magnifier zooms onto the line with a millimetre ruler.
//
// The pour is a fixed-step simulation (240 Hz) driven by performance.now() timestamps of press/release, so the result
// depends only on the input, never on the frame rate.

import type { ChallengeDef, ChallengeEnv } from '../core/types.ts';
import { PAL, SHADOW, alpha, clamp, easeInOutCubic, easeOutBack, easeOutCubic, invLerp, lerp, rrPath, shade, sticker, text } from '../core/draw.ts';

const TAU = Math.PI * 2;
const DT = 1 / 240;
const G = 14; // glass-units / s²
const V0 = 1.5; // stream exit speed
const SPOUT = 0.5; // spout height above the rim (glass units)

type GlassKind = 'tall' | 'wine' | 'mug' | 'flask';

interface Glass {
  kind: GlassKind;
  /** interior height in units (B px each) */
  hTop: number;
  wall: number;
  base: number;
  stem: number;
  mm: number;
  tMin: number;
  tMax: number;
  /** interior half-width (units) at fraction h of the interior height */
  w(h: number): number;
}

const GLASSES: Record<GlassKind, Glass> = {
  tall: { kind: 'tall', hTop: 1.0, wall: 0.045, base: 0.1, stem: 0, mm: 140, tMin: 0.32, tMax: 0.85, w: (h) => 0.25 + 0.075 * h },
  wine: {
    kind: 'wine',
    hTop: 0.62,
    wall: 0.03,
    base: 0.035,
    stem: 0.4,
    mm: 90,
    tMin: 0.3,
    tMax: 0.8,
    w: (h) => {
      const hm = 0.52;
      if (h < hm) return 0.37 * Math.pow(Math.max(0, 1 - ((hm - h) / hm) ** 2), 0.5);
      return 0.37 - 0.08 * ((h - hm) / (1 - hm)) ** 2;
    },
  },
  mug: { kind: 'mug', hTop: 0.7, wall: 0.06, base: 0.11, stem: 0, mm: 105, tMin: 0.3, tMax: 0.85, w: (h) => 0.34 + 0.015 * h },
  flask: {
    kind: 'flask',
    hTop: 1.0,
    wall: 0.035,
    base: 0.05,
    stem: 0,
    mm: 125,
    tMin: 0.22,
    tMax: 0.58,
    w: (h) => {
      let w = h < 0.62 ? lerp(0.44, 0.12, h / 0.62) : 0.12;
      if (h < 0.06) w -= 0.07 * (1 - h / 0.06) ** 2;
      if (h > 0.93) w += (h - 0.93) * 0.5;
      return w;
    },
  },
};

interface Liquid {
  name: string;
  color: string;
  deep: string;
  fizz: boolean;
  pulp?: string;
  foam?: string;
  /** darker rim drawn where the liquid meets the glass (pale liquids would vanish against the glass otherwise) */
  edge?: string;
}

const LIQUIDS: Liquid[] = [
  { name: 'juice', color: '#FFA733', deep: '#F08A1C', fizz: false, pulp: '#FFD27A' },
  { name: 'milk', color: '#FFF7E2', deep: '#F5E6C4', fizz: false, edge: '#CDB88A' },
  { name: 'cola', color: '#8A4A2A', deep: '#6A341C', fizz: true, foam: '#F6E6CC' },
  { name: 'lemonade', color: '#FFE36E', deep: '#F2C94C', fizz: true, foam: '#FFFBEA' },
];

interface Parcel {
  y: number;
  v: number;
  vol: number;
  f: number;
  wob: number;
}

export const pour: ChallengeDef = {
  id: 'pour',
  title: 'Fill the Line',
  prompt: 'Fill it to the line',
  emoji: '🥛',
  color: PAL.teal,
  revealMs: 1500,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const pool: GlassKind[] = env.level <= 0 ? ['tall', 'mug'] : ['tall', 'wine', 'mug', 'flask'];
    const gl = GLASSES[rng.pick(pool)];
    const liq = rng.pick(LIQUIDS);
    const target = rng.range(gl.tMin, gl.tMax);
    // seconds to fill the whole glass at full tilt (~25 % slower than v1 so the stop is fair for everyone)
    const fillTime = rng.range(3.4, 4.0) / (1 + 0.06 * Math.max(0, env.level - 1));
    const pulp = Array.from({ length: 26 }, () => ({ x: rng.range(-0.85, 0.85), h: rng.range(0.02, 0.98), r: rng.range(1.2, 2.4) }));

    // volume table (∝ ∫ w² dh, rotationally symmetric glass)
    const N = 800;
    const vt = new Float64Array(N + 1);
    for (let i = 1; i <= N; i++) {
      const h = (i - 0.5) / N;
      vt[i] = vt[i - 1] + gl.w(h) ** 2 / N;
    }
    const vTot = vt[N];
    const q = vTot / fillTime;
    const levelOf = (v: number) => {
      if (v <= 0) return 0;
      if (v >= vTot) return 1;
      let lo = 0;
      let hi = N;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (vt[m] < v) lo = m;
        else hi = m;
      }
      return (lo + (v - vt[lo]) / Math.max(1e-12, vt[hi] - vt[lo])) / N;
    };

    // ── simulation state ──
    let holding = false;
    let everHeld = false;
    let tilt = 0;
    let simT = performance.now();
    let parcels: Parcel[] = [];
    let landed = 0;
    let emitted = 0;
    let overflow = false;
    let done = false;
    let landedThisFrame = 0;
    let pressT = 0;

    // ── visual state ──
    let t = 0;
    let revealT = 0;
    let warn = '';
    let warnT = 0;
    let wave = 0;
    let foam = 0;
    let spillT = 0;
    let dropT = 0;
    let tickT = 0;
    let pouringSound = false;
    let finalLevel = 0;
    let bubbles: { x: number; y: number; r: number; v: number }[] = [];
    let revealSfx = false;

    const flowOf = (tl: number) => q * easeInOutCubic(invLerp(0.5, 0.9, tl));
    const level = () => levelOf(landed);

    const step = () => {
      tilt = clamp(tilt + (holding ? DT / 0.2 : -DT / 0.18), 0, 1);
      const f = overflow ? 0 : flowOf(tilt);
      if (f > 0) {
        const vol = f * DT;
        emitted += vol;
        parcels.push({ y: gl.hTop + SPOUT, v: V0, vol, f: f / q, wob: Math.random() });
      }
      const surf = level() * gl.hTop;
      let k = 0;
      for (const p of parcels) {
        p.v += G * DT;
        p.y -= p.v * DT;
        if (p.y <= surf) {
          landed += p.vol;
          landedThisFrame += p.vol;
        } else parcels[k++] = p;
      }
      parcels.length = k;
      if (landed > vTot * 1.0005 && !overflow && !done) {
        overflow = true;
        holding = false;
      }
    };

    const simTo = (now: number) => {
      if (!holding && tilt <= 0 && parcels.length === 0) {
        simT = now;
        return;
      }
      let n = 0;
      while (simT + DT * 1000 <= now && n < 2400) {
        step();
        simT += DT * 1000;
        n++;
      }
    };

    const warnMsg = (m: string) => {
      warn = m;
      warnT = 1.9;
      env.sfx.back();
      env.haptic.warning();
    };

    const finish = () => {
      done = true;
      revealT = 0;
      finalLevel = level();
      env.sfx.pourStop();
      pouringSound = false;
      if (overflow) {
        env.haptic.heavy();
        env.fx.shake(5);
        const L = layout();
        env.fx.label(L.cx, L.yAt(1) - 30, 'Whoops!', PAL.tomato, 34, 1.4);
        for (const sgn of [-1, 1]) env.fx.burst(L.cx + sgn * gl.w(1) * L.B, L.yAt(1), { n: 8, kind: 'drop', colors: [liq.color], speed: 220, dir: -Math.PI / 2 + sgn * 0.6, spread: 0.9, gravity: 1000, size: 7, life: 0.7 });
        env.finish({ score: 0, detail: 'Overflow!' });
        return;
      }
      const err = Math.abs(finalLevel - target);
      const score = clamp(100 - 350 * err, 0, 100);
      const mm = (finalLevel - target) * gl.mm;
      const detail = Math.abs(mm) < 0.25 ? 'right on the line' : `${Math.abs(mm).toFixed(1)} mm ${mm > 0 ? 'over' : 'under'}`;
      env.haptic.thud();
      env.finish({ score, detail });
    };

    // ── layout ──
    const layout = () => {
      const a = env.area;
      let maxW = 0;
      for (let i = 0; i <= 40; i++) maxW = Math.max(maxW, gl.w(i / 40));
      maxW += gl.wall;
      const totalH = gl.hTop + gl.base + gl.stem;
      const B = Math.min((a.h * 0.86) / (totalH + SPOUT + 0.48), (a.w * 0.88) / (maxW + 0.74), (a.w * 0.24) / maxW, (a.h * 0.5) / totalH);
      const cx = Math.max(a.x + maxW * B + 14, a.x + a.w / 2 - 0.2 * B);
      const floorY = a.y + a.h * 0.9;
      const bottomY = floorY - (gl.base + gl.stem) * B;
      const yAt = (h: number) => bottomY - h * gl.hTop * B;
      return { a, B, cx, floorY, bottomY, yAt, maxW };
    };
    type L = ReturnType<typeof layout>;

    const innerPath = (g: CanvasRenderingContext2D, L: L, close: boolean) => {
      g.beginPath();
      const n = 48;
      for (let i = n; i >= 0; i--) {
        const h = i / n;
        const x = L.cx - gl.w(h) * L.B;
        i === n ? g.moveTo(x, L.yAt(h)) : g.lineTo(x, L.yAt(h));
      }
      for (let i = 0; i <= n; i++) {
        const h = i / n;
        g.lineTo(L.cx + gl.w(h) * L.B, L.yAt(h));
      }
      if (close) g.closePath();
    };

    const outerPath = (g: CanvasRenderingContext2D, L: L, close: boolean) => {
      const n = 48;
      const B = L.B;
      g.beginPath();
      const ow = (h: number) => (gl.w(h) + gl.wall) * B;
      g.moveTo(L.cx - ow(1), L.yAt(1));
      for (let i = n; i >= 0; i--) g.lineTo(L.cx - ow(i / n), L.yAt(i / n));
      const yb = L.bottomY + gl.base * B;
      const r = Math.min(0.06 * B, ow(0) * 0.6);
      if (gl.kind === 'wine') {
        g.quadraticCurveTo(L.cx - ow(0), yb, L.cx, yb);
        g.quadraticCurveTo(L.cx + ow(0), yb, L.cx + ow(0), L.yAt(0));
      } else {
        g.lineTo(L.cx - ow(0), yb - r);
        g.quadraticCurveTo(L.cx - ow(0), yb, L.cx - ow(0) + r, yb);
        g.lineTo(L.cx + ow(0) - r, yb);
        g.quadraticCurveTo(L.cx + ow(0), yb, L.cx + ow(0), yb - r);
      }
      for (let i = 0; i <= n; i++) g.lineTo(L.cx + ow(i / n), L.yAt(i / n));
      if (close) g.closePath();
    };

    const drawGlassBack = (g: CanvasRenderingContext2D, L: L) => {
      const B = L.B;
      if (gl.kind === 'wine') {
        // stem + foot
        const yb = L.bottomY + gl.base * B;
        sticker(g, () => rrPath(g, L.cx - 0.035 * B, yb - 4, 0.07 * B, gl.stem * B, 0.03 * B), alpha('#FFFFFF', 0.75), { drop: 4 });
        sticker(
          g,
          () => {
            g.beginPath();
            g.ellipse(L.cx, L.floorY - 0.025 * B, 0.27 * B, 0.045 * B, 0, 0, TAU);
          },
          '#F2FBFB',
          { drop: 4 },
        );
      }
      if (gl.kind === 'mug') {
        // handle
        const x = L.cx + (gl.w(0.5) + gl.wall) * B;
        const y0 = L.yAt(0.82);
        const y1 = L.yAt(0.2);
        g.save();
        g.lineCap = 'round';
        const hp = () => {
          g.beginPath();
          g.moveTo(x - 4, y0);
          g.bezierCurveTo(x + 0.3 * B, y0 - 0.02 * B, x + 0.3 * B, y1 + 0.02 * B, x - 4, y1);
        };
        g.translate(0, 4);
        hp();
        g.strokeStyle = SHADOW;
        g.lineWidth = 0.1 * B + 7;
        g.stroke();
        g.translate(0, -4);
        hp();
        g.strokeStyle = PAL.ink;
        g.lineWidth = 0.1 * B + 7;
        g.stroke();
        g.strokeStyle = '#EAF8F7';
        g.lineWidth = 0.1 * B;
        g.stroke();
        g.strokeStyle = alpha('#FFFFFF', 0.9);
        g.lineWidth = 0.025 * B;
        g.beginPath();
        g.moveTo(x + 0.1 * B, y0 + 0.02 * B);
        g.bezierCurveTo(x + 0.2 * B, y0 + 0.04 * B, x + 0.22 * B, y0 + 0.12 * B, x + 0.22 * B, y0 + 0.16 * B);
        g.stroke();
        g.restore();
      }
      // shadow + glass body tint
      g.save();
      g.translate(0, 4);
      outerPath(g, L, true);
      g.fillStyle = SHADOW;
      g.fill();
      g.restore();
      outerPath(g, L, true);
      g.fillStyle = '#E4F5F3';
      g.fill();
      innerPath(g, L, true);
      g.fillStyle = '#EDF8F7';
      g.fill();
    };

    const surfaceY = (L: L, lv: number, x: number) => {
      const amp = wave * L.B;
      return L.yAt(lv) + amp * Math.sin((x - L.cx) * 0.09 + t * 11) + amp * 0.5 * Math.sin((x - L.cx) * 0.21 - t * 15);
    };

    const drawLiquid = (g: CanvasRenderingContext2D, L: L, lv: number, bare = false) => {
      if (lv <= 0.0005) return;
      g.save();
      innerPath(g, L, true);
      g.clip();
      const left = L.cx - L.maxW * L.B - 4;
      const right = L.cx + L.maxW * L.B + 4;
      const surf = () => {
        g.beginPath();
        g.moveTo(left, L.bottomY + 10);
        for (let x = left; x <= right; x += 4) g.lineTo(x, surfaceY(L, lv, x));
        g.lineTo(right, L.bottomY + 10);
        g.closePath();
      };
      surf();
      const grd = g.createLinearGradient(0, L.yAt(lv), 0, L.bottomY);
      grd.addColorStop(0, liq.color);
      grd.addColorStop(1, liq.deep);
      g.fillStyle = grd;
      g.fill();
      if (liq.edge) {
        // a darker rim along the walls and the surface so a pale liquid reads against the glass (also in the lens)
        g.save();
        surf();
        g.clip();
        innerPath(g, L, true);
        g.strokeStyle = liq.edge;
        g.lineWidth = 4.5;
        g.stroke();
        g.restore();
        g.beginPath();
        for (let x = left; x <= right; x += 4) {
          const y = surfaceY(L, lv, x);
          x === left ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.strokeStyle = liq.edge;
        g.lineWidth = 3;
        g.stroke();
      }
      // pulp / fizz
      if (liq.pulp) {
        g.fillStyle = liq.pulp;
        for (const p of pulp) {
          if (p.h > lv - 0.02) continue;
          g.beginPath();
          g.arc(L.cx + p.x * gl.w(p.h) * L.B, L.yAt(p.h), p.r, 0, TAU);
          g.fill();
        }
      }
      if (liq.fizz) {
        g.strokeStyle = alpha('#FFFFFF', 0.85);
        g.lineWidth = 1.4;
        for (const b of bubbles) {
          const h = b.y / gl.hTop;
          if (h > lv) continue;
          g.beginPath();
          g.arc(L.cx + b.x * gl.w(h) * L.B, L.yAt(h), b.r, 0, TAU);
          g.stroke();
        }
      }
      if (bare) {
        g.restore();
        return;
      }
      // meniscus: light band just under the surface + an ink-ish surface line
      g.beginPath();
      for (let x = left; x <= right; x += 4) {
        const y = surfaceY(L, lv, x);
        x === left ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.strokeStyle = alpha('#FFFFFF', liq.name === 'milk' ? 0.0 : 0.45);
      g.lineWidth = 7;
      g.stroke();
      g.strokeStyle = shade(liq.deep, -0.15);
      g.lineWidth = 2.5;
      g.stroke();
      if (foam > 0.01 && liq.foam) {
        g.fillStyle = liq.foam;
        const fh = foam * 0.035 * L.B;
        g.beginPath();
        for (let x = left; x <= right; x += 6) {
          const y = surfaceY(L, lv, x) - fh * (0.7 + 0.3 * Math.sin(x * 0.7 + t * 3));
          x === left ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        for (let x = right; x >= left; x -= 6) g.lineTo(x, surfaceY(L, lv, x) + 2);
        g.closePath();
        g.fill();
      }
      g.restore();
    };

    const drawTargetLine = (g: CanvasRenderingContext2D, L: L) => {
      const y = L.yAt(target);
      const wi = gl.w(target) * L.B;
      const wo = (gl.w(target) + gl.wall) * L.B;
      g.save();
      g.setLineDash([9, 7]);
      g.lineWidth = 3;
      g.strokeStyle = PAL.ink;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(L.cx - wi + 3, y);
      g.lineTo(L.cx + wi - 3, y);
      g.stroke();
      g.restore();
      // tabs outside the walls
      for (const s of [-1, 1]) {
        const x = L.cx + s * (wo + 2);
        sticker(
          g,
          () => {
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + s * 15, y - 9);
            g.lineTo(x + s * 15, y + 9);
            g.closePath();
          },
          PAL.tomato,
          { lw: 3, drop: 3 },
        );
      }
    };

    const drawGlassFront = (g: CanvasRenderingContext2D, L: L) => {
      const B = L.B;
      // glints
      g.save();
      innerPath(g, L, true);
      g.clip();
      g.strokeStyle = alpha('#FFFFFF', 0.75);
      g.lineCap = 'round';
      g.lineWidth = Math.max(4, 0.05 * B);
      g.beginPath();
      for (let i = 0; i <= 20; i++) {
        const h = 0.12 + (i / 20) * 0.7;
        const x = L.cx - gl.w(h) * B + 0.07 * B;
        i ? g.lineTo(x, L.yAt(h)) : g.moveTo(x, L.yAt(h));
      }
      g.stroke();
      g.lineWidth = Math.max(2.5, 0.025 * B);
      g.beginPath();
      for (let i = 0; i <= 10; i++) {
        const h = 0.55 + (i / 10) * 0.25;
        const x = L.cx + gl.w(h) * B - 0.06 * B;
        i ? g.lineTo(x, L.yAt(h)) : g.moveTo(x, L.yAt(h));
      }
      g.stroke();
      g.restore();
      // inner wall line (thin) + outer outline (ink) + rim
      innerPath(g, L, false);
      g.strokeStyle = alpha(PAL.teal, 0.45);
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.stroke();
      outerPath(g, L, false);
      g.strokeStyle = PAL.ink;
      g.lineWidth = 3.5;
      g.stroke();
      const rimL = L.cx - (gl.w(1) + gl.wall) * B;
      const rimR = L.cx + (gl.w(1) + gl.wall) * B;
      const yr = L.yAt(1);
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = PAL.ink;
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(rimL, yr);
      g.lineTo(L.cx - gl.w(1) * B, yr);
      g.moveTo(L.cx + gl.w(1) * B, yr);
      g.lineTo(rimR, yr);
      g.stroke();
      g.restore();
    };

    // jug: spout tip at origin, body down-right, in units of J px
    const jugPose = (L: L) => {
      const pourX = L.cx + 0.02 * L.B;
      const pourY = L.yAt(1) - SPOUT * L.B;
      const restX = L.cx + 0.16 * L.B;
      const restY = L.yAt(1) - 0.66 * L.B + Math.sin(t * 2.2) * 2;
      const kPos = easeInOutCubic(invLerp(0, 0.5, tilt));
      const exit = done ? easeOutCubic(invLerp(0.1, 0.6, revealT)) : 0;
      return {
        x: lerp(restX, pourX, kPos) + exit * L.a.w * 0.7,
        y: lerp(restY, pourY, kPos) - exit * L.B * 0.6,
        ang: -0.12 - 1.5 * easeInOutCubic(tilt) + Math.sin(t * 1.7) * 0.025 * (1 - tilt),
        J: L.B * 0.8,
        alpha: 1 - exit,
      };
    };

    const drawJug = (g: CanvasRenderingContext2D, L: L) => {
      const p = jugPose(L);
      if (p.alpha <= 0.01) return;
      g.save();
      g.globalAlpha = p.alpha;
      g.translate(p.x, p.y);
      g.rotate(p.ang);
      g.scale(p.J, p.J);
      const px = 1 / p.J;
      const body = () => {
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0.42, 0.04);
        g.quadraticCurveTo(0.58, 0.32, 0.47, 0.66);
        g.lineTo(0.13, 0.66);
        g.quadraticCurveTo(0.02, 0.32, 0.12, 0.11);
        g.quadraticCurveTo(0.07, 0.05, 0, 0);
        g.closePath();
      };
      // handle
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(0.46, 0.14);
      g.bezierCurveTo(0.7, 0.14, 0.7, 0.48, 0.5, 0.5);
      g.strokeStyle = PAL.ink;
      g.lineWidth = 0.075 + 7 * px;
      g.stroke();
      g.strokeStyle = PAL.teal;
      g.lineWidth = 0.075;
      g.stroke();
      sticker(g, body, PAL.teal, { lw: 3.5 * px, drop: 4 * px });
      g.save();
      body();
      g.clip();
      // liquid peeking at the mouth
      g.fillStyle = liq.color;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0.42, 0.04);
      g.lineTo(0.46, 0.11);
      g.lineTo(0.06, 0.08);
      g.closePath();
      g.fill();
      g.strokeStyle = alpha(PAL.ink, 0.5);
      g.lineWidth = 2 * px;
      g.stroke();
      // white band with dots
      g.fillStyle = alpha('#FFFFFF', 0.92);
      g.fillRect(0, 0.3, 0.6, 0.14);
      g.fillStyle = PAL.tangerine;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.arc(0.14 + i * 0.1, 0.37, 0.025, 0, TAU);
        g.fill();
      }
      g.strokeStyle = alpha('#FFFFFF', 0.55);
      g.lineWidth = 0.035;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(0.14, 0.5);
      g.lineTo(0.15, 0.58);
      g.stroke();
      g.restore();
      body();
      g.strokeStyle = PAL.ink;
      g.lineWidth = 3.5 * px;
      g.lineJoin = 'round';
      g.stroke();
      g.restore();
    };

    const drawStream = (g: CanvasRenderingContext2D, L: L) => {
      if (parcels.length === 0) return;
      const pose = jugPose(L);
      const x0 = L.cx + 0.02 * L.B;
      const lv = level();
      const surfU = lv * gl.hTop;
      const ys: number[] = [];
      const ws: number[] = [];
      // parcels are oldest (lowest) first
      for (let i = 0; i < parcels.length; i += 2) {
        const p = parcels[i];
        const fall = invLerp(gl.hTop + SPOUT, 0, p.y);
        ys.push(L.bottomY - p.y * L.B);
        ws.push(Math.max(1.5, 0.042 * L.B * (0.25 + 0.75 * p.f) * (1 - 0.35 * fall)));
      }
      const last = parcels[parcels.length - 1];
      ys.push(L.bottomY - last.y * L.B);
      ws.push(Math.max(1.5, 0.042 * L.B * (0.25 + 0.75 * last.f)));
      // reach down to the surface while the stream is attached
      if (parcels[0].y - surfU < 0.08) {
        ys.unshift(surfaceY(L, lv, x0) + 2);
        ws.unshift(ws[0]);
      }
      // and up into the spout while still pouring
      if (flowOf(tilt) > 0 && last.y > gl.hTop + SPOUT - 0.03) {
        ys.push(pose.y);
        ws.push(ws[ws.length - 1]);
      }
      const wig = (y: number) => Math.sin(y * 0.06 + t * 18) * 1.2;
      const path = () => {
        g.beginPath();
        for (let i = 0; i < ys.length; i++) g[i ? 'lineTo' : 'moveTo'](x0 - ws[i] / 2 + wig(ys[i]), ys[i]);
        for (let i = ys.length - 1; i >= 0; i--) g.lineTo(x0 + ws[i] / 2 + wig(ys[i]), ys[i]);
        g.closePath();
      };
      g.save();
      g.lineJoin = 'round';
      path();
      g.strokeStyle = PAL.ink;
      g.lineWidth = 5;
      g.stroke();
      path();
      g.fillStyle = liq.color;
      g.fill();
      g.strokeStyle = alpha('#FFFFFF', liq.name === 'milk' ? 0 : 0.5);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x0 - ws[0] * 0.15, ys[0]);
      g.lineTo(x0 - ws[ws.length - 1] * 0.15, ys[ys.length - 1]);
      g.stroke();
      g.restore();
      // splash froth where it lands
      if (parcels[0].y - surfU < 0.08) {
        const sy = surfaceY(L, lv, x0);
        g.save();
        g.fillStyle = liq.foam ?? alpha('#FFFFFF', 0.85);
        g.strokeStyle = alpha(PAL.ink, 0.35);
        g.lineWidth = 1.5;
        for (let i = -2; i <= 2; i++) {
          const r = 4 + (2 - Math.abs(i)) * 2 + Math.sin(t * 20 + i) * 1.2;
          g.beginPath();
          g.arc(x0 + i * 6, sy - 1, r, 0, TAU);
          g.fill();
          g.stroke();
        }
        g.restore();
      }
    };

    const drawSpill = (g: CanvasRenderingContext2D, L: L) => {
      if (!overflow) return;
      const k = easeOutCubic(clamp(spillT / 0.9, 0, 1));
      const B = L.B;
      for (const s of [-1, 1]) {
        const x = L.cx + s * ((gl.w(1) + gl.wall) * B + 2);
        const y0 = L.yAt(1) - 2;
        const yEnd = L.floorY;
        const y1 = lerp(y0, yEnd, k);
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = PAL.ink;
        g.lineWidth = 11;
        g.beginPath();
        g.moveTo(x - s * 6, y0);
        g.quadraticCurveTo(x + s * 4, y0, x + s * 3, Math.min(y1, y0 + 14));
        g.lineTo(x + s * 3 + s * 0.02 * (y1 - y0), y1);
        g.stroke();
        g.strokeStyle = liq.color;
        g.lineWidth = 6;
        g.stroke();
        g.restore();
        if (k > 0.8) {
          const pw = lerp(0, 0.2 * B, invLerp(0.8, 1, k)) + Math.min(spillT, 1.2) * 5;
          sticker(
            g,
            () => {
              g.beginPath();
              g.ellipse(x + s * pw * 0.6, L.floorY + 2, pw, 6 + pw * 0.06, 0, 0, TAU);
            },
            liq.color,
            { lw: 3, drop: 0 },
          );
        }
      }
    };

    const drawTable = (g: CanvasRenderingContext2D, L: L) => {
      const a = L.a;
      sticker(g, () => rrPath(g, a.x - 20, L.floorY, a.w + 40, 16, 6), PAL.caramel, { drop: 4 });
      g.fillStyle = alpha('#FFFFFF', 0.3);
      g.fillRect(a.x - 20, L.floorY + 4, a.w + 40, 3);
    };

    const drawScene = (g: CanvasRenderingContext2D, L: L, lv: number) => {
      drawGlassBack(g, L);
      drawLiquid(g, L, lv);
      drawTargetLine(g, L);
      drawGlassFront(g, L);
    };

    const drawMagnifier = (g: CanvasRenderingContext2D, L: L) => {
      if (!done || overflow) return;
      const k = easeOutBack(invLerp(0.35, 0.7, revealT), 1.8);
      if (k <= 0.01) return;
      const B = L.B;
      const a = L.a;
      const rz = clamp(Math.min(a.w * 0.2, B * 0.46), 52, 96);
      const yLine = L.yAt(target);
      const ySurf = L.yAt(finalLevel);
      const gapPx = ySurf - yLine;
      let Z = clamp((rz * 0.55) / Math.max(Math.abs(gapPx), 1), 2.2, 4.2);
      if (Math.abs(gapPx) * Z > rz * 1.5) Z = Math.max(1.2, (rz * 1.5) / Math.abs(gapPx));
      // focus just inside the right wall so the wall and the line's tab are in view
      const fx = L.cx + gl.w(target) * B - Math.max(rz * 0.12, Math.min(rz * 0.45, rz * 0.82 - gl.wall * B * Z)) / Z;
      const fy = (yLine + ySurf) / 2;
      // the lens floats above the glass, where the jug was
      const bx = clamp(L.cx + gl.w(1) * B * 0.6, a.x + rz + 14, a.x + a.w - rz - 40);
      const by = Math.max(a.y + rz + 48, Math.min(L.yAt(1) - rz - 30, fy - rz - 40));
      g.save();
      g.translate(bx, by);
      g.scale(k, k);
      g.translate(-bx, -by);
      // connector from the lens to the spot it magnifies
      g.save();
      g.strokeStyle = alpha(PAL.ink, 0.35);
      g.setLineDash([4, 5]);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(L.cx + gl.w(target) * B, fy);
      g.lineTo(bx + rz * 0.2, by + rz * 0.98);
      g.stroke();
      g.restore();
      // handle
      g.save();
      g.translate(bx, by);
      g.rotate(Math.PI * 0.25);
      sticker(g, () => rrPath(g, rz * 0.92, -9, rz * 0.75, 18, 9), PAL.teal, { drop: 4 });
      g.restore();
      // lens content
      g.save();
      g.fillStyle = SHADOW;
      g.beginPath();
      g.arc(bx, by + 5, rz + 5, 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(bx, by, rz, 0, TAU);
      g.clip();
      g.fillStyle = PAL.paper;
      g.fillRect(bx - rz, by - rz, rz * 2, rz * 2);
      g.save();
      g.translate(bx, by);
      g.scale(Z, Z);
      g.translate(-fx, -fy);
      drawGlassBack(g, L);
      drawLiquid(g, L, finalLevel, true);
      g.restore();
      const toB = (x: number, y: number) => ({ x: bx + (x - fx) * Z, y: by + (y - fy) * Z });
      const wallAt = (h: number, outer: boolean) => toB(L.cx + (gl.w(h) + (outer ? gl.wall : 0)) * B, L.yAt(h));
      const dh = 1 / (Z * gl.hTop * B);
      const yLineB = toB(0, yLine).y;
      const ySurfB = toB(0, ySurf).y;
      const xWallB = wallAt(target, false).x;
      // walls
      g.lineJoin = 'round';
      for (const outer of [false, true]) {
        g.beginPath();
        for (let i = -40; i <= 40; i++) {
          const pt = wallAt(clamp(target + (i / 40) * dh * rz * 1.15, 0, 1), outer);
          i === -40 ? g.moveTo(pt.x, pt.y) : g.lineTo(pt.x, pt.y);
        }
        g.strokeStyle = outer ? PAL.ink : alpha(PAL.teal, 0.6);
        g.lineWidth = outer ? 4 : 2.5;
        g.stroke();
      }
      // the liquid surface, crisp
      g.strokeStyle = shade(liq.deep, -0.2);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(bx - rz, ySurfB);
      g.lineTo(xWallB, ySurfB);
      g.stroke();
      // the line
      g.save();
      g.setLineDash([8, 6]);
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(bx - rz, yLineB);
      g.lineTo(xWallB, yLineB);
      g.stroke();
      g.restore();
      const xo = wallAt(target, true).x + 2;
      g.fillStyle = PAL.tomato;
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(xo, yLineB);
      g.lineTo(xo + 14, yLineB - 8);
      g.lineTo(xo + 14, yLineB + 8);
      g.closePath();
      g.fill();
      g.stroke();
      // ruler (mm ticks, zero on the line)
      const pxPerMm = ((gl.hTop * B) / gl.mm) * Z;
      const y0 = by + (yLine - fy) * Z;
      g.strokeStyle = alpha(PAL.ink, 0.75);
      g.lineWidth = 2;
      const span = Math.ceil(rz / pxPerMm) + 1;
      for (let i = -span; i <= span; i++) {
        const y = y0 + i * pxPerMm;
        if (Math.abs(y - by) > rz) continue;
        const len = i % 5 === 0 ? 16 : 8;
        const rx = bx - Math.sqrt(Math.max(0, rz * rz - (y - by) ** 2)) + 6;
        g.beginPath();
        g.moveTo(rx, y);
        g.lineTo(rx + len, y);
        g.stroke();
      }
      // the gap
      const y1 = by + (ySurf - fy) * Z;
      const ax = bx - rz * 0.25;
      g.lineCap = 'round';
      if (Math.abs(y1 - y0) > 9) {
        g.strokeStyle = PAL.tomato;
        g.fillStyle = PAL.tomato;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(ax, y0);
        g.lineTo(ax, y1);
        g.stroke();
        for (const [yy, d] of [
          [y0, Math.sign(y0 - y1)],
          [y1, Math.sign(y1 - y0)],
        ] as const) {
          g.beginPath();
          g.moveTo(ax, yy);
          g.lineTo(ax - 5, yy - d * 7);
          g.lineTo(ax + 5, yy - d * 7);
          g.closePath();
          g.fill();
        }
      }
      g.restore();
      // rim + glare
      g.save();
      g.lineWidth = 6;
      g.strokeStyle = PAL.ink;
      g.beginPath();
      g.arc(bx, by, rz, 0, TAU);
      g.stroke();
      g.lineWidth = 2.5;
      g.strokeStyle = PAL.teal;
      g.beginPath();
      g.arc(bx, by, rz - 4, 0, TAU);
      g.stroke();
      g.strokeStyle = alpha('#FFFFFF', 0.85);
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.beginPath();
      g.arc(bx, by, rz * 0.78, Math.PI * 1.1, Math.PI * 1.35);
      g.stroke();
      g.restore();
      // label
      const mm = (finalLevel - target) * gl.mm;
      const lab = Math.abs(mm) < 0.25 ? 'On the line!' : `${Math.abs(mm).toFixed(1)} mm ${mm > 0 ? 'over' : 'under'}`;
      const e = Math.abs(finalLevel - target);
      const fill = e < 0.01 ? PAL.mint : e < 0.03 ? PAL.sun : e < 0.06 ? '#FFD9A8' : PAL.white;
      const kl = easeOutBack(invLerp(0.6, 0.85, revealT), 2.2);
      if (kl > 0.01) {
        g.save();
        g.translate(bx, by - rz - 22);
        g.scale(kl, kl);
        g.font = `700 19px 'Fredoka', ui-rounded, system-ui, sans-serif`;
        const w = g.measureText(lab).width + 22;
        sticker(g, () => rrPath(g, -w / 2, -15, w, 30, 15), fill, { lw: 3, drop: 3 });
        text(g, lab, 0, 1, { size: 19, weight: 700 });
        g.restore();
      }
      g.restore();
    };

    const run = {
      prompt: `Pour the ${liq.name} to the line`,
      start() {
        env.hint('Hold to pour · let go to stop');
      },
      update(dt: number) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        landedThisFrame = 0;
        simTo(performance.now());
        const lv = level();
        const flowing = flowOf(tilt) > 0 && !overflow;
        // sound
        if ((flowing || parcels.length) && !done) {
          if (!pouringSound) {
            env.sfx.pourStart();
            pouringSound = true;
          }
          env.sfx.pourLevel(lv);
        } else if (pouringSound) {
          env.sfx.pourStop();
          pouringSound = false;
        }
        // surface energy
        wave = Math.min(0.022, wave * Math.exp(-2.6 * dt) + (landedThisFrame / vTot) * 0.5);
        foam = clamp(foam + (landedThisFrame > 0 ? dt * 2.5 : -dt * 2.2), 0, 1);
        if (landedThisFrame > 0 && !overflow) {
          tickT -= dt;
          dropT -= dt;
          const L = layout();
          if (dropT <= 0) {
            dropT = 0.07;
            env.fx.burst(L.cx + 0.02 * L.B, L.yAt(lv) - 2, { n: 2, kind: 'drop', colors: [liq.color], speed: 150, dir: -Math.PI / 2, spread: 1.8, gravity: 900, size: 5, life: 0.4 });
          }
          if (tickT <= 0) {
            tickT = 0.22;
            env.haptic.tick();
          }
        }
        // fizz
        if (liq.fizz && lv > 0.04) {
          if (Math.random() < dt * (18 + 40 * foam)) bubbles.push({ x: Math.random() * 1.6 - 0.8, y: Math.random() * lv * gl.hTop * 0.9, r: 1.2 + Math.random() * 2.2, v: 0.12 + Math.random() * 0.2 });
          for (const b of bubbles) b.y += b.v * dt;
          bubbles = bubbles.filter((b) => b.y < lv * gl.hTop - 0.01);
        }
        if (overflow) {
          spillT += dt;
          if (!done) finish();
        }
        if (!done && everHeld && !holding && tilt <= 0.5 && parcels.length === 0 && emitted > 0) finish();
        if (done) {
          revealT += dt;
          if (!revealSfx && revealT > 0.35 && !overflow) {
            revealSfx = true;
            env.sfx.reveal();
          }
        }
      },
      down() {
        if (done || everHeld) return;
        simTo(performance.now());
        holding = true;
        pressT = performance.now();
        env.haptic.tick();
      },
      up() {
        if (!holding || done) return;
        simTo(performance.now());
        holding = false;
        if (emitted <= 0) {
          warnMsg('Hold to pour');
          return;
        }
        everHeld = true;
        void pressT;
      },
      draw(g: CanvasRenderingContext2D) {
        const L = layout();
        drawTable(g, L);
        if (overflow) drawSpill(g, L);
        drawGlassBack(g, L);
        drawLiquid(g, L, done ? finalLevel : level());
        drawStream(g, L);
        drawTargetLine(g, L);
        drawGlassFront(g, L);
        drawJug(g, L);
        drawMagnifier(g, L);
        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, L.a.x + L.a.w / 2, L.a.y + 18, { size: 20, weight: 600, color: PAL.tomato, outline: 4, outlineColor: PAL.paper });
          g.restore();
        }
      },
      dispose() {
        env.sfx.pourStop();
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Test hooks. predict(holdMs) runs the same simulation offline and returns the final level (0..1). */
        dbg: {
          target,
          kind: gl.kind,
          liquid: liq.name,
          state: () => ({ holding, everHeld, tilt, parcels: parcels.length, emitted, landed, done, overflow }),
          predict(holdMs: number) {
            let tl = 0;
            let ps: { y: number; v: number; vol: number }[] = [];
            let land = 0;
            const steps = Math.round(holdMs / 1000 / DT);
            for (let i = 0; i < 4000; i++) {
              const hold = i < steps;
              tl = clamp(tl + (hold ? DT / 0.2 : -DT / 0.18), 0, 1);
              const f = flowOf(tl);
              if (f > 0) ps.push({ y: gl.hTop + SPOUT, v: V0, vol: f * DT });
              const surf = levelOf(land) * gl.hTop;
              ps = ps.filter((p) => {
                p.v += G * DT;
                p.y -= p.v * DT;
                if (p.y <= surf) {
                  land += p.vol;
                  return false;
                }
                return true;
              });
              if (!hold && tl <= 0 && ps.length === 0) break;
            }
            return land > vTot ? 2 : levelOf(land);
          },
        },
      });
    }
    return run;
  },
};

