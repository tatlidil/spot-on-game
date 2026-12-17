// Cut it in half: one straight swipe through a food sticker on a plate. Score = how evenly the line splits its area
// (computed exactly by clipping the food polygon, holes included). Reveal: the two pieces slide apart, % on each.

import type { ChallengeDef, ChallengeEnv, Pt } from '../core/types.ts';
import type { Rng } from '../core/rng.ts';
import { PAL, SHADOW, alpha, clamp, easeOutBack, easeOutCubic, invLerp, rrPath, shade, sticker, text } from '../core/draw.ts';

type V = Pt;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

interface Circ {
  x: number;
  y: number;
  r: number;
}

/** A food recipe in its own "design" space (D), roughly unit-sized. */
interface Recipe {
  name: string;
  inside(x: number, y: number): boolean;
  /** Same shape before bites (for crust / rind bands). Defaults to inside. */
  baseInside?(x: number, y: number): boolean;
  /** A point every boundary point is visible from (the shape is traced by rays from here). */
  c0: V;
  holes?: Circ[];
  base: string;
  cut: string;
  crumbs: string[];
  deco(g: CanvasRenderingContext2D, px: number, basePoly: V[]): void;
}

interface Food {
  name: string;
  /** Outline in L space: centered on the area centroid, rotated, max radius 1. */
  outer: V[];
  holes: V[][];
  base: string;
  cut: string;
  crumbs: string[];
  deco: Recipe['deco'];
  basePolyD: V[];
  k: number;
  rot: number;
  ctr: V;
}

// ── geometry ─────────────────────────────────────────────────────────────────────────────────────────────────────

function trace(inside: (x: number, y: number) => boolean, c0: V, n = 720): V[] {
  const out: V[] = [];
  const step = 0.01;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    let r = 0;
    while (r < 3 && inside(c0.x + ux * (r + step), c0.y + uy * (r + step))) r += step;
    let lo = r;
    let hi = r + step;
    for (let k = 0; k < 20; k++) {
      const m = (lo + hi) / 2;
      if (inside(c0.x + ux * m, c0.y + uy * m)) lo = m;
      else hi = m;
    }
    out.push({ x: c0.x + ux * lo, y: c0.y + uy * lo });
  }
  return out;
}

function circlePoly(c: Circ, n = 56): V[] {
  const out: V[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    out.push({ x: c.x + Math.cos(a) * c.r, y: c.y + Math.sin(a) * c.r });
  }
  return out;
}

function polyArea(p: V[]): number {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j].x + p[i].x) * (p[j].y - p[i].y);
  return Math.abs(s) / 2;
}

function centroid(p: V[]): V {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const f = p[j].x * p[i].y - p[i].x * p[j].y;
    a += f;
    cx += (p[j].x + p[i].x) * f;
    cy += (p[j].y + p[i].y) * f;
  }
  if (Math.abs(a) < 1e-9) return p[0] ?? { x: 0, y: 0 };
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Sutherland–Hodgman against the half-plane (p - a)·n ≥ 0. Area stays exact for non-convex input. */
function clipHalf(poly: V[], a: V, n: V): V[] {
  const out: V[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = (p.x - a.x) * n.x + (p.y - a.y) * n.y;
    const dq = (q.x - a.x) * n.x + (q.y - a.y) * n.y;
    if (dp >= 0) out.push(p);
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return out;
}

/** Signed positions along u where the line (a, u) crosses the polygon's edges. */
function crossings(poly: V[], a: V, u: V, out: number[]) {
  const n = { x: -u.y, y: u.x };
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = (p.x - a.x) * n.x + (p.y - a.y) * n.y;
    const dq = (q.x - a.x) * n.x + (q.y - a.y) * n.y;
    if (dp < 0 !== dq < 0) {
      const t = dp / (dp - dq);
      const x = p.x + (q.x - p.x) * t;
      const y = p.y + (q.y - p.y) * t;
      out.push((x - a.x) * u.x + (y - a.y) * u.y);
    }
  }
}

function areaOf(f: Food) {
  return polyArea(f.outer) - f.holes.reduce((s, h) => s + polyArea(h), 0);
}

/** Area on the +n side of the line through a. */
function sideArea(f: Food, a: V, n: V) {
  return polyArea(clipHalf(f.outer, a, n)) - f.holes.reduce((s, h) => s + polyArea(clipHalf(h, a, n)), 0);
}

const inWedge = (ang: number, a0: number, w: number) => {
  let d = (ang - a0) % TAU;
  if (d < 0) d += TAU;
  return d < w;
};
const inCircs = (x: number, y: number, cs: Circ[]) => cs.some((c) => (x - c.x) ** 2 + (y - c.y) ** 2 < c.r * c.r);

/** A bite: a row of 3 overlapping circles centred just outside the boundary point p, along the tangent. */
function biteAt(p: V, tangent: number, s: number): Circ[] {
  const tx = Math.cos(tangent);
  const ty = Math.sin(tangent);
  return [
    { x: p.x - tx * s * 0.95, y: p.y - ty * s * 0.95, r: s * 0.82 },
    { x: p.x, y: p.y, r: s },
    { x: p.x + tx * s * 0.95, y: p.y + ty * s * 0.95, r: s * 0.86 },
  ];
}

/** Boundary point of a star-shaped region in direction a from c0. */
function boundary(inside: (x: number, y: number) => boolean, c0: V, a: number): V {
  let r = 0;
  while (r < 3 && inside(c0.x + Math.cos(a) * (r + 0.01), c0.y + Math.sin(a) * (r + 0.01))) r += 0.01;
  return { x: c0.x + Math.cos(a) * r, y: c0.y + Math.sin(a) * r };
}

// ── recipes ──────────────────────────────────────────────────────────────────────────────────────────────────────

function cakeRecipe(rng: Rng): Recipe {
  const flavour = rng.pick([
    { base: '#FFC6D9', rim: '#F79BBA', piping: '#FFFFFF' },
    { base: '#FFF1D6', rim: '#F2D3A0', piping: '#FFFFFF' },
    { base: '#8F5A3E', rim: '#6E412B', piping: '#FFE7C7' },
  ]);
  const w = rng.range(52, 82) * DEG;
  const bis = rng.range(0, TAU);
  const a0 = bis - w / 2;
  const off = rng.range(0.13, 0.24) * rng.sign();
  const P = { x: Math.cos(bis) * 0.06 + Math.cos(bis + Math.PI / 2) * off, y: Math.sin(bis) * 0.06 + Math.sin(bis + Math.PI / 2) * off };
  const c0 = { x: P.x - Math.cos(bis) * 0.4, y: P.y - Math.sin(bis) * 0.4 };
  const n = 14;
  const cherries = new Set<number>();
  while (cherries.size < 5) cherries.add(rng.int(0, n - 1));
  const sprinkles = Array.from({ length: 34 }, () => {
    const r = Math.sqrt(rng.next()) * 0.66;
    const a = rng.range(0, TAU);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, a: rng.range(0, TAU), c: rng.pick([PAL.sky, PAL.sun, PAL.mint, PAL.violet, PAL.coral, PAL.white]) };
  });
  const inside = (x: number, y: number) => {
    if (x * x + y * y > 1) return false;
    const dx = x - P.x;
    const dy = y - P.y;
    if (dx * dx + dy * dy < 1e-8) return true;
    return !inWedge(Math.atan2(dy, dx), a0, w);
  };
  return {
    name: 'cake',
    inside,
    c0,
    base: flavour.base,
    cut: '#E9B86F',
    crumbs: ['#E9B86F', flavour.base, flavour.rim, '#FFFFFF'],
    deco(g, px) {
      // side icing ring
      g.strokeStyle = flavour.rim;
      g.lineWidth = 0.14;
      g.beginPath();
      g.arc(0, 0, 1, 0, TAU);
      g.stroke();
      g.strokeStyle = alpha('#FFFFFF', 0.5);
      g.lineWidth = 0.025;
      g.beginPath();
      g.arc(0, 0, 0.74, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      for (const s of sprinkles) {
        g.save();
        g.translate(s.x, s.y);
        g.rotate(s.a);
        g.fillStyle = s.c;
        rrPath(g, -0.045, -0.014, 0.09, 0.028, 0.014);
        g.fill();
        g.restore();
      }
      // sponge showing at the cut edges of the missing slice
      for (const a of [a0, a0 + w]) {
        g.strokeStyle = '#E9B86F';
        g.lineWidth = 0.13;
        g.beginPath();
        g.moveTo(P.x, P.y);
        g.lineTo(P.x + Math.cos(a) * 1.6, P.y + Math.sin(a) * 1.6);
        g.stroke();
        g.strokeStyle = '#FFF6E8';
        g.lineWidth = 0.035;
        g.stroke();
      }
      // piped rosettes + cherries
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + 0.1;
        const x = Math.cos(a) * 0.85;
        const y = Math.sin(a) * 0.85;
        g.fillStyle = alpha(PAL.ink, 0.16);
        g.beginPath();
        g.arc(x, y + 0.025, 0.098, 0, TAU);
        g.fill();
        g.fillStyle = flavour.piping;
        g.beginPath();
        g.arc(x, y, 0.095, 0, TAU);
        g.fill();
        g.strokeStyle = alpha(PAL.ink, 0.35);
        g.lineWidth = 1.6 * px;
        g.stroke();
        g.beginPath();
        g.arc(x, y, 0.05, a, a + 4.2);
        g.stroke();
        if (cherries.has(i)) {
          g.strokeStyle = PAL.choc;
          g.lineWidth = 2.2 * px;
          g.beginPath();
          g.moveTo(x + 0.01, y - 0.03);
          g.quadraticCurveTo(x + 0.07, y - 0.12, x + 0.12, y - 0.14);
          g.stroke();
          g.fillStyle = PAL.tomato;
          g.beginPath();
          g.arc(x, y - 0.01, 0.066, 0, TAU);
          g.fill();
          g.strokeStyle = PAL.ink;
          g.lineWidth = 2 * px;
          g.stroke();
          g.fillStyle = alpha('#FFFFFF', 0.85);
          g.beginPath();
          g.arc(x - 0.022, y - 0.032, 0.017, 0, TAU);
          g.fill();
        }
      }
    },
  };
}

function pizzaRecipe(rng: Rng, level: number): Recipe {
  const a0 = rng.range(0, TAU);
  const slice = TAU / 8;
  const removed = [rng.int(0, 7)];
  if (level >= 3) removed.push((removed[0] + rng.pick([2, 3, 5, 6])) % 8);
  const ph = rng.range(0, TAU);
  const edge = (a: number) => 1 + 0.012 * Math.sin(11 * a + ph) + 0.008 * Math.sin(17 * a);
  const inSlices = (a: number) => removed.some((k) => inWedge(a, a0 + k * slice, slice));
  // bite in the crust, away from the missing slice
  let ab = 0;
  for (let tries = 0; tries < 50; tries++) {
    ab = rng.range(0, TAU);
    if (!removed.some((k) => inWedge(ab, a0 + k * slice - 0.5, slice + 1.0))) break;
  }
  const bites = biteAt({ x: Math.cos(ab) * 1.02, y: Math.sin(ab) * 1.02 }, ab + Math.PI / 2, rng.range(0.18, 0.22));
  const base = (x: number, y: number) => {
    const r2 = x * x + y * y;
    if (r2 < 1e-8) return true;
    const a = Math.atan2(y, x);
    return Math.sqrt(r2) <= edge(a) && !inSlices(a);
  };
  const peps: Circ[] = [];
  for (let tries = 0; tries < 300 && peps.length < 9; tries++) {
    const r = Math.sqrt(rng.next()) * 0.66;
    const a = rng.range(0, TAU);
    const c = { x: Math.cos(a) * r, y: Math.sin(a) * r, r: rng.range(0.1, 0.125) };
    if (peps.every((p) => Math.hypot(p.x - c.x, p.y - c.y) > p.r + c.r + 0.03)) peps.push(c);
  }
  const olives = Array.from({ length: 7 }, () => {
    const r = Math.sqrt(rng.next()) * 0.7;
    const a = rng.range(0, TAU);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
  const basil = Array.from({ length: 4 }, () => {
    const r = rng.range(0.2, 0.62);
    const a = rng.range(0, TAU);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, a: rng.range(0, TAU) };
  });
  return {
    name: 'pizza',
    inside: (x, y) => base(x, y) && !inCircs(x, y, bites),
    baseInside: base,
    c0: { x: 0, y: 0 },
    base: '#E9A65A',
    cut: '#F7D36B',
    crumbs: ['#E9A65A', '#FFD66B', PAL.tomato, '#C98545'],
    deco(g, px) {
      g.fillStyle = '#D9483B';
      g.beginPath();
      g.arc(0, 0, 0.86, 0, TAU);
      g.fill();
      g.fillStyle = '#FFD970';
      g.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * TAU;
        const r = 0.8 + 0.035 * Math.sin(7 * a + ph) + 0.02 * Math.sin(13 * a);
        i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.fill();
      // crust highlight
      g.strokeStyle = alpha('#FFFFFF', 0.35);
      g.lineWidth = 0.03;
      g.beginPath();
      g.arc(0, 0, 0.93, Math.PI * 1.0, Math.PI * 1.6);
      g.stroke();
      // slice lines
      g.strokeStyle = alpha(PAL.ink, 0.22);
      g.lineWidth = 2 * px;
      for (let k = 0; k < 8; k++) {
        const a = a0 + k * slice;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * 0.9, Math.sin(a) * 0.9);
        g.stroke();
      }
      for (const p of peps) {
        g.fillStyle = alpha(PAL.ink, 0.15);
        g.beginPath();
        g.arc(p.x, p.y + 0.02, p.r, 0, TAU);
        g.fill();
        g.fillStyle = '#E2513F';
        g.beginPath();
        g.arc(p.x, p.y, p.r, 0, TAU);
        g.fill();
        g.strokeStyle = '#A92F25';
        g.lineWidth = 2 * px;
        g.stroke();
        g.fillStyle = '#B8362B';
        for (let i = 0; i < 4; i++) {
          const a = i * 1.7 + p.x * 9;
          g.beginPath();
          g.arc(p.x + Math.cos(a) * p.r * 0.5, p.y + Math.sin(a) * p.r * 0.5, p.r * 0.13, 0, TAU);
          g.fill();
        }
      }
      for (const o of olives) {
        g.strokeStyle = PAL.ink;
        g.lineWidth = 0.028;
        g.beginPath();
        g.arc(o.x, o.y, 0.04, 0, TAU);
        g.stroke();
      }
      for (const b of basil) {
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.a);
        g.fillStyle = '#4FAE45';
        g.beginPath();
        g.ellipse(0, 0, 0.085, 0.045, 0, 0, TAU);
        g.fill();
        g.strokeStyle = alpha('#FFFFFF', 0.5);
        g.lineWidth = 1.4 * px;
        g.beginPath();
        g.moveTo(-0.06, 0);
        g.lineTo(0.06, 0);
        g.stroke();
        g.restore();
      }
    },
  };
}

function cheeseRecipe(rng: Rng): Recipe {
  const A = { x: -1.0, y: 0.6 };
  const B = { x: 1.0, y: 0.6 };
  const C = { x: rng.range(-0.75, -0.25), y: -0.82 };
  if (rng.next() < 0.5) {
    // mirror for variety
    A.x = -A.x;
    B.x = -B.x;
    C.x = -C.x;
  }
  const tri = [A, B, C];
  // signed distance inside the triangle (positive inside) — orientation-independent
  const sd = (x: number, y: number) => {
    let m = Infinity;
    const cx = (A.x + B.x + C.x) / 3;
    const cy = (A.y + B.y + C.y) / 3;
    for (let i = 0; i < 3; i++) {
      const p = tri[i];
      const q = tri[(i + 1) % 3];
      let nx = -(q.y - p.y);
      let ny = q.x - p.x;
      const l = Math.hypot(nx, ny);
      nx /= l;
      ny /= l;
      if ((cx - p.x) * nx + (cy - p.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      m = Math.min(m, (x - p.x) * nx + (y - p.y) * ny);
    }
    return m;
  };
  const bites: Circ[] = [];
  for (const [p, q] of [
    [A, B],
    [C, rng.next() < 0.5 ? A : B],
  ] as const) {
    const t = rng.range(0.3, 0.7);
    bites.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, r: rng.range(0.11, 0.16) });
  }
  const holes: Circ[] = [];
  for (let tries = 0; tries < 600 && holes.length < 7; tries++) {
    const c = { x: rng.range(-1, 1), y: rng.range(-0.8, 0.6), r: rng.range(0.06, 0.15) };
    if (sd(c.x, c.y) < c.r + 0.07) continue;
    if (holes.some((h) => Math.hypot(h.x - c.x, h.y - c.y) < h.r + c.r + 0.06)) continue;
    if (bites.some((h) => Math.hypot(h.x - c.x, h.y - c.y) < h.r + c.r + 0.06)) continue;
    holes.push(c);
  }
  const c0 = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
  return {
    name: 'cheese',
    inside: (x, y) => sd(x, y) >= 0 && !inCircs(x, y, bites),
    baseInside: (x, y) => sd(x, y) >= 0,
    c0,
    holes,
    base: '#FFD45C',
    cut: '#F5BD3A',
    crumbs: ['#FFD45C', '#FFE38F', '#F2B33D'],
    deco(g, px) {
      // rind along the bottom edge
      g.strokeStyle = '#F2B13A';
      g.lineWidth = 0.16;
      g.beginPath();
      g.moveTo(A.x, A.y);
      g.lineTo(B.x, B.y);
      g.stroke();
      // soft light on the upper face
      g.fillStyle = alpha('#FFFFFF', 0.28);
      g.beginPath();
      g.moveTo(C.x, C.y + 0.18);
      g.lineTo(C.x + (A.x - C.x) * 0.4 + 0.05, C.y + (A.y - C.y) * 0.4);
      g.lineTo(C.x + (B.x - C.x) * 0.3, C.y + (B.y - C.y) * 0.3);
      g.closePath();
      g.fill();
      // hole rims: darker crescent below each hole
      for (const h of [...holes, ...bites]) {
        g.strokeStyle = '#F0B437';
        g.lineWidth = 0.05;
        g.beginPath();
        g.arc(h.x, h.y + 0.02, h.r + 0.015, 0.15 * Math.PI, 0.85 * Math.PI);
        g.stroke();
      }
      // tiny surface dimples (not holes — just texture)
      g.fillStyle = alpha('#E9A92E', 0.45);
      for (let i = 0; i < 9; i++) {
        const x = c0.x + Math.sin(i * 2.4) * 0.6;
        const y = c0.y + Math.cos(i * 1.7) * 0.35;
        if (sd(x, y) > 0.06) {
          g.beginPath();
          g.arc(x, y, 3 * px, 0, TAU);
          g.fill();
        }
      }
    },
  };
}

function toastRecipe(rng: Rng): Recipe {
  const base = (x: number, y: number) => {
    // body: a rect with rounded bottom corners
    if (Math.abs(x) <= 0.8 && y >= -0.42 && y <= 0.95) {
      const cx = Math.abs(x) - 0.64;
      const cy = y - 0.79;
      return !(cx > 0 && cy > 0 && cx * cx + cy * cy > 0.16 * 0.16);
    }
    // domed top: three overlapping circles
    return (x + 0.4) ** 2 + (y + 0.4) ** 2 < 0.45 ** 2 || (x - 0.4) ** 2 + (y + 0.4) ** 2 < 0.45 ** 2 || x * x + (y + 0.5) ** 2 < 0.43 ** 2;
  };
  const c0 = { x: 0, y: 0.15 };
  const ab = rng.pick([-0.75, -0.35, 0.1, 0.6, 1.1, 2.1, 2.5, 2.9]) * (rng.next() < 0.5 ? 1 : -1) - Math.PI / 2;
  const bp = boundary(base, c0, ab);
  const bites = biteAt({ x: bp.x + Math.cos(ab) * 0.06, y: bp.y + Math.sin(ab) * 0.06 }, ab + Math.PI / 2, rng.range(0.17, 0.21));
  const butter = { x: rng.range(-0.25, 0.25), y: rng.range(-0.1, 0.35), a: rng.range(-0.5, 0.5) };
  const pores = Array.from({ length: 40 }, () => ({ x: rng.range(-0.65, 0.65), y: rng.range(-0.7, 0.8), r: rng.range(1.2, 2.6) }));
  const toastSpots = Array.from({ length: 4 }, () => ({ x: rng.range(-0.5, 0.5), y: rng.range(-0.5, 0.6), r: rng.range(0.22, 0.38) }));
  return {
    name: 'toast',
    inside: (x, y) => base(x, y) && !inCircs(x, y, bites),
    baseInside: base,
    c0,
    base: '#F7DCA3',
    cut: '#F0C982',
    crumbs: ['#F7DCA3', '#C9813F', '#E9B86F'],
    deco(g, px, bp) {
      for (const s of toastSpots) {
        const grd = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
        grd.addColorStop(0, alpha('#D99A5B', 0.45));
        grd.addColorStop(1, alpha('#D99A5B', 0));
        g.fillStyle = grd;
        g.beginPath();
        g.arc(s.x, s.y, s.r, 0, TAU);
        g.fill();
      }
      g.fillStyle = alpha('#B97C45', 0.45);
      for (const p of pores) {
        g.beginPath();
        g.ellipse(p.x, p.y, p.r * px, p.r * px * 0.7, 0, 0, TAU);
        g.fill();
      }
      // crust band follows the un-bitten outline, so the bite shows soft crumb
      g.beginPath();
      bp.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
      g.strokeStyle = '#C47A3A';
      g.lineWidth = 0.2;
      g.lineJoin = 'round';
      g.stroke();
      g.strokeStyle = alpha('#FFFFFF', 0.25);
      g.lineWidth = 0.02;
      g.save();
      g.translate(0.03, 0.03);
      g.scale(0.86, 0.86);
      g.stroke();
      g.restore();
      // butter pat
      g.save();
      g.translate(butter.x, butter.y);
      g.rotate(butter.a);
      g.fillStyle = alpha('#FFE58A', 0.7);
      g.beginPath();
      g.ellipse(0.04, 0.05, 0.26, 0.2, 0.3, 0, TAU);
      g.fill();
      sticker(g, () => rrPath(g, -0.15, -0.13, 0.3, 0.26, 0.06), '#FFEFA8', { lw: 2.5 * px, drop: 3 * px });
      g.fillStyle = alpha('#FFFFFF', 0.8);
      rrPath(g, -0.11, -0.09, 0.12, 0.04, 0.02);
      g.fill();
      g.restore();
    },
  };
}

function melonRecipe(rng: Rng): Recipe {
  const cy = -0.42;
  const R = 1.0;
  const base = (x: number, y: number) => y >= cy && x * x + (y - cy) ** 2 <= R * R;
  const bx = rng.range(0.25, 0.75) * rng.sign();
  const bites = biteAt({ x: bx, y: cy - 0.04 }, 0, rng.range(0.15, 0.19));
  const seeds: { x: number; y: number; a: number }[] = [];
  for (const [rr, n] of [
    [0.62, 9],
    [0.38, 5],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = 0.25 + ((i + 0.5) / n) * (Math.PI - 0.5) + rng.range(-0.06, 0.06);
      seeds.push({ x: Math.cos(a) * rr * R, y: cy + Math.sin(a) * rr * R, a: a - Math.PI / 2 });
    }
  }
  return {
    name: 'melon',
    inside: (x, y) => base(x, y) && !inCircs(x, y, bites),
    baseInside: base,
    c0: { x: 0, y: cy + 0.4 },
    base: '#FF5E6E',
    cut: '#FF8A94',
    crumbs: ['#FF5E6E', '#FF8A94', '#5BB04A', PAL.ink],
    deco(g, px) {
      // juicy lighter core
      g.fillStyle = alpha('#FF8A94', 0.55);
      g.beginPath();
      g.ellipse(0, cy + 0.12, 0.62, 0.26, 0, 0, TAU);
      g.fill();
      // rind: pale band, then green skin
      g.lineCap = 'butt';
      g.strokeStyle = '#EAF7C8';
      g.lineWidth = 0.32;
      g.beginPath();
      g.arc(0, cy, R, 0, Math.PI);
      g.stroke();
      g.strokeStyle = '#4FA845';
      g.lineWidth = 0.17;
      g.stroke();
      g.strokeStyle = '#3A8A34';
      g.lineWidth = 0.035;
      g.setLineDash([0.08, 0.06]);
      g.beginPath();
      g.arc(0, cy, R - 0.035, 0.05, Math.PI - 0.05);
      g.stroke();
      g.setLineDash([]);
      for (const s of seeds) {
        g.save();
        g.translate(s.x, s.y);
        g.rotate(s.a);
        g.fillStyle = PAL.ink;
        g.beginPath();
        g.moveTo(0, -0.05);
        g.quadraticCurveTo(0.04, 0.0, 0, 0.045);
        g.quadraticCurveTo(-0.04, 0.0, 0, -0.05);
        g.fill();
        g.fillStyle = alpha('#FFFFFF', 0.7);
        g.beginPath();
        g.arc(-0.008, -0.01, 1.6 * px, 0, TAU);
        g.fill();
        g.restore();
      }
    },
  };
}

function chocRecipe(rng: Rng): Recipe {
  const cols = 3;
  const rows = 5;
  const cs = 0.38;
  const x0 = -(cols * cs) / 2;
  const y0 = -(rows * cs) / 2;
  const corner = rng.int(0, 3);
  const flipX = corner % 2 === 1;
  const flipY = corner >= 2;
  const cell = (c: number, r: number) => ({ c: flipX ? cols - 1 - c : c, r: flipY ? rows - 1 - r : r });
  const pattern = rng.int(0, 3);
  const removed = [cell(0, 0)];
  if (pattern === 1 || pattern === 3) removed.push(cell(1, 0));
  if (pattern === 2 || pattern === 3) removed.push(cell(0, 1));
  const inCell = (x: number, y: number, c: number, r: number) => x >= x0 + c * cs && x <= x0 + (c + 1) * cs && y >= y0 + r * cs && y <= y0 + (r + 1) * cs;
  const base = (x: number, y: number) => {
    if (Math.abs(x) > (cols * cs) / 2 || Math.abs(y) > (rows * cs) / 2) return false;
    return !removed.some((k) => inCell(x, y, k.c, k.r));
  };
  // bite on the long side opposite the broken corner
  const side = flipX ? -1 : 1;
  const by = rng.range(0.05, 0.6) * (flipY ? -1 : 1);
  const bites = biteAt({ x: side * ((cols * cs) / 2 + 0.05), y: by }, Math.PI / 2, rng.range(0.14, 0.17));
  return {
    name: 'chocolate',
    inside: (x, y) => base(x, y) && !inCircs(x, y, bites),
    baseInside: base,
    // a kernel point: sees every edge of the notched bar
    c0: { x: (flipX ? -1 : 1) * (x0 + 2.5 * cs), y: (flipY ? -1 : 1) * (y0 + 2.5 * cs) },
    base: '#7A4A30',
    cut: '#5E3622',
    crumbs: ['#7A4A30', '#9A6244', '#5E3622'],
    deco(g, px) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = x0 + c * cs;
          const y = y0 + r * cs;
          const m = 0.045;
          g.fillStyle = '#93603F';
          rrPath(g, x + m, y + m, cs - 2 * m, cs - 2 * m, 0.03);
          g.fill();
          // bevel: light top-left, dark bottom-right
          g.lineWidth = 0.028;
          g.lineCap = 'round';
          g.strokeStyle = alpha('#FFFFFF', 0.28);
          g.beginPath();
          g.moveTo(x + m + 0.02, y + cs - m - 0.02);
          g.lineTo(x + m + 0.02, y + m + 0.02);
          g.lineTo(x + cs - m - 0.02, y + m + 0.02);
          g.stroke();
          g.strokeStyle = alpha('#3A1E10', 0.35);
          g.beginPath();
          g.moveTo(x + cs - m - 0.02, y + m + 0.03);
          g.lineTo(x + cs - m - 0.02, y + cs - m - 0.02);
          g.lineTo(x + m + 0.03, y + cs - m - 0.02);
          g.stroke();
          // tiny embossed paw
          g.fillStyle = alpha('#3A1E10', 0.18);
          g.beginPath();
          g.arc(x + cs / 2, y + cs / 2 + 0.02, 0.04, 0, TAU);
          g.fill();
          for (let i = -1; i <= 1; i++) {
            g.beginPath();
            g.arc(x + cs / 2 + i * 0.04, y + cs / 2 - 0.045 + Math.abs(i) * 0.012, 0.016, 0, TAU);
            g.fill();
          }
        }
      }
      void px;
    },
  };
}

function buildFood(rec: Recipe, rot: number): Food {
  const polyD = trace(rec.inside, rec.c0);
  const basePolyD = rec.baseInside ? trace(rec.baseInside, rec.c0) : polyD;
  const holesD = (rec.holes ?? []).map((h) => circlePoly(h));
  // centre on the area centroid (holes included)
  const aO = polyArea(polyD);
  const cO = centroid(polyD);
  let ax = cO.x * aO;
  let ay = cO.y * aO;
  let at = aO;
  for (const h of holesD) {
    const a = polyArea(h);
    const c = centroid(h);
    ax -= c.x * a;
    ay -= c.y * a;
    at -= a;
  }
  const ctr = { x: ax / at, y: ay / at };
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const toL0 = (p: V) => ({ x: (p.x - ctr.x) * cr - (p.y - ctr.y) * sr, y: (p.x - ctr.x) * sr + (p.y - ctr.y) * cr });
  const o0 = polyD.map(toL0);
  const maxR = Math.max(...o0.map((p) => Math.hypot(p.x, p.y)));
  const k = 1 / maxR;
  const sc = (p: V) => ({ x: p.x * k, y: p.y * k });
  return {
    name: rec.name,
    outer: o0.map(sc),
    holes: holesD.map((h) => h.map(toL0).map(sc)),
    base: rec.base,
    cut: rec.cut,
    crumbs: rec.crumbs,
    deco: rec.deco,
    basePolyD,
    k,
    rot,
    ctr,
  };
}

// ── drawing ──────────────────────────────────────────────────────────────────────────────────────────────────────

function foodPath(g: CanvasRenderingContext2D, f: Food, c: V, S: number) {
  g.beginPath();
  for (const poly of [f.outer, ...f.holes]) {
    for (let i = 0; i < poly.length; i++) {
      const x = c.x + poly[i].x * S;
      const y = c.y + poly[i].y * S;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  }
}

/** Full food sticker. `clip(g, dy)` optionally restricts it to one side of the cut (dy = shadow drop). */
function drawFood(g: CanvasRenderingContext2D, f: Food, c: V, S: number, clip?: (g: CanvasRenderingContext2D, dy: number) => void) {
  g.save();
  if (clip) clip(g, 4);
  g.translate(0, 4);
  foodPath(g, f, c, S);
  g.fillStyle = SHADOW;
  g.fill('evenodd');
  g.restore();

  g.save();
  if (clip) clip(g, 0);
  foodPath(g, f, c, S);
  g.fillStyle = f.base;
  g.fill('evenodd');
  g.save();
  foodPath(g, f, c, S);
  g.clip('evenodd');
  g.translate(c.x, c.y);
  g.scale(S * f.k, S * f.k);
  g.rotate(f.rot);
  g.translate(-f.ctr.x, -f.ctr.y);
  f.deco(g, 1 / (S * f.k), f.basePolyD);
  g.restore();
  foodPath(g, f, c, S);
  g.lineJoin = 'round';
  g.lineWidth = 3.5;
  g.strokeStyle = PAL.ink;
  g.stroke();
  g.restore();
}

function drawPlate(g: CanvasRenderingContext2D, x: number, y: number, R: number) {
  sticker(g, () => {
    g.beginPath();
    g.arc(x, y, R, 0, TAU);
  }, PAL.white, { drop: 6 });
  g.save();
  g.strokeStyle = alpha(PAL.tangerine, 0.55);
  g.lineWidth = 3;
  g.setLineDash([2, 7]);
  g.lineCap = 'round';
  g.beginPath();
  g.arc(x, y, R * 0.93, 0, TAU);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = alpha(PAL.ink, 0.08);
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(x, y, R * 0.84, 0, TAU);
  g.stroke();
  g.strokeStyle = alpha('#FFFFFF', 0.9);
  g.lineWidth = 4;
  g.beginPath();
  g.arc(x, y, R * 0.88, Math.PI * 1.08, Math.PI * 1.38);
  g.stroke();
  g.restore();
}

/** Kitchen knife with its tip at (x, y), pointing along ang. */
function drawKnife(g: CanvasRenderingContext2D, x: number, y: number, ang: number, s = 1, lift = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(s, s);
  if (lift > 0) {
    g.save();
    g.translate(lift * 4, lift * 10);
    g.fillStyle = alpha(PAL.ink, 0.12);
    g.beginPath();
    g.moveTo(-100, -6);
    g.lineTo(0, -4);
    g.lineTo(-100, 8);
    g.fill();
    g.restore();
  }
  // handle
  sticker(g, () => rrPath(g, -104, -8, 42, 16, 7), PAL.tangerine, { lw: 3, drop: 3 });
  g.fillStyle = PAL.white;
  for (const hx of [-94, -78]) {
    g.beginPath();
    g.arc(hx, 0, 2.4, 0, TAU);
    g.fill();
  }
  // blade
  sticker(
    g,
    () => {
      g.beginPath();
      g.moveTo(-64, -8);
      g.lineTo(-6, -8);
      g.quadraticCurveTo(4, -8, 8, -4);
      g.quadraticCurveTo(-8, 9, -28, 9);
      g.lineTo(-64, 9);
      g.closePath();
    },
    '#E9EEF6',
    { lw: 3, drop: 3 },
  );
  g.strokeStyle = '#FFFFFF';
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-58, -3);
  g.lineTo(-14, -3);
  g.stroke();
  sticker(g, () => rrPath(g, -68, -10, 8, 20, 3), PAL.gray, { lw: 3, drop: 0 });
  g.restore();
}

function pill(g: CanvasRenderingContext2D, s: string, x: number, y: number, fill: string, scale: number, size = 22) {
  if (scale <= 0.01) return;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.font = `700 ${size}px 'Fredoka', ui-rounded, system-ui, sans-serif`;
  const w = g.measureText(s).width + size * 0.9;
  const h = size * 1.55;
  sticker(g, () => rrPath(g, -w / 2, -h / 2, w, h, h / 2), fill, { lw: 3, drop: 4 });
  text(g, s, 0, 1, { size, weight: 700, color: PAL.ink });
  g.restore();
}

// ── the challenge ────────────────────────────────────────────────────────────────────────────────────────────────

export const halve: ChallengeDef = {
  id: 'halve',
  title: 'Fair Halves',
  prompt: 'Cut it exactly in half',
  emoji: '🍰',
  color: PAL.tangerine,
  revealMs: 1400,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const kind = rng.pick(['cake', 'pizza', 'cheese', 'toast', 'melon', 'chocolate'] as const);
    const rec =
      kind === 'cake'
        ? cakeRecipe(rng)
        : kind === 'pizza'
          ? pizzaRecipe(rng, env.level)
          : kind === 'cheese'
            ? cheeseRecipe(rng)
            : kind === 'toast'
              ? toastRecipe(rng)
              : kind === 'melon'
                ? melonRecipe(rng)
                : chocRecipe(rng);
    const rot = rng.range(-0.55, 0.55) + (kind === 'melon' || kind === 'chocolate' ? rng.pick([0, Math.PI / 2, Math.PI]) * (env.level >= 1 ? 1 : 0) : 0);
    const food = buildFood(rec, rot);
    const total = areaOf(food);

    let t = 0;
    let dragging = false;
    let p0: Pt = { x: 0, y: 0 };
    let cur: Pt = { x: 0, y: 0 };
    let ready = false;
    let done = false;
    let revealT = 0;
    let warn = '';
    let warnT = 0;
    // the cut, in L space
    let cutA: V = { x: 0, y: 0 };
    let cutN: V = { x: 0, y: 1 };
    let cutU: V = { x: 1, y: 0 };
    let chords: [number, number][] = [];
    let pieces: { side: number; pct: number; cen: V }[] = [];
    let knifeEnd: Pt | null = null;
    let knifeAng = 0;
    let labelsPopped = false;

    const layout = () => {
      const a = env.area;
      const S = Math.min(a.w * 0.36, a.h * 0.3);
      const c = { x: a.x + a.w / 2, y: a.y + a.h * 0.47 };
      return { S, c, plateR: S * 1.2 };
    };
    const toL = (p: Pt) => {
      const { S, c } = layout();
      return { x: (p.x - c.x) / S, y: (p.y - c.y) / S };
    };

    /** Classify the swipe p0 → p1: 'ok' crosses the food fully, 'miss', 'partial'. */
    const classify = (a: Pt, b: Pt) => {
      const la = toL(a);
      const lb = toL(b);
      const len = Math.hypot(lb.x - la.x, lb.y - la.y);
      if (len < 1e-6) return 'miss';
      const u = { x: (lb.x - la.x) / len, y: (lb.y - la.y) / len };
      const hits: number[] = [];
      crossings(food.outer, la, u, hits);
      if (hits.length < 2) return 'miss';
      const lo = Math.min(...hits);
      const hi = Math.max(...hits);
      if (lo <= 0 || hi >= len) return 'partial';
      return 'ok';
    };

    const warnMsg = (m: string) => {
      warn = m;
      warnT = 1.9;
      env.sfx.back();
      env.haptic.warning();
    };

    const cut = () => {
      const la = toL(p0);
      const lb = toL(cur);
      const len = Math.hypot(lb.x - la.x, lb.y - la.y);
      cutU = { x: (lb.x - la.x) / len, y: (lb.y - la.y) / len };
      cutN = { x: -cutU.y, y: cutU.x };
      cutA = la;
      const plus = sideArea(food, cutA, cutN) / total;
      const hits: number[] = [];
      crossings(food.outer, cutA, cutU, hits);
      for (const h of food.holes) crossings(h, cutA, cutU, hits);
      hits.sort((x, y) => x - y);
      chords = [];
      for (let i = 0; i + 1 < hits.length; i += 2) chords.push([hits[i], hits[i + 1]]);
      const cenOf = (side: number) => {
        const n = { x: cutN.x * side, y: cutN.y * side };
        const poly = clipHalf(food.outer, cutA, n);
        return poly.length > 2 ? centroid(poly) : cutA;
      };
      pieces = [
        { side: 1, pct: plus * 100, cen: cenOf(1) },
        { side: -1, pct: (1 - plus) * 100, cen: cenOf(-1) },
      ];
      const err = Math.abs(plus * 100 - 50);
      const score = clamp(100 - 4 * err, 0, 100);
      // left piece first in the detail
      const ordered = [...pieces].sort((a, b) => a.cen.x - b.cen.x || a.cen.y - b.cen.y);
      done = true;
      dragging = false;
      revealT = 0;
      knifeEnd = { ...cur };
      env.sfx.slice();
      env.haptic.heavy();
      env.fx.shake(3);
      // crumbs along the cut
      const { S, c } = layout();
      for (const [s0, s1] of chords) {
        for (let i = 0; i <= 4; i++) {
          const s = s0 + ((s1 - s0) * i) / 4;
          const x = c.x + (cutA.x + cutU.x * s) * S;
          const y = c.y + (cutA.y + cutU.y * s) * S;
          env.fx.burst(x, y, { n: 5, kind: 'crumb', colors: food.crumbs, speed: 170, gravity: 520, size: 5, life: 0.8 });
          if (i % 2 === 0) env.fx.burst(x, y, { n: 2, kind: 'puff', colors: ['#FFFFFF'], speed: 40, size: 9, life: 0.6 });
        }
      }
      env.finish({ score, detail: `${ordered[0].pct.toFixed(1)}% / ${ordered[1].pct.toFixed(1)}%` });
    };

    const run = {
      prompt: kind === 'chocolate' ? 'Cut the chocolate in half' : `Cut the ${kind} exactly in half`,
      start() {
        env.hint('One straight swipe across');
      },
      update(dt: number) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (done) {
          revealT += dt;
          if (!labelsPopped && revealT > 0.5) {
            labelsPopped = true;
            env.sfx.reveal();
            env.haptic.success();
          }
        }
      },
      down(p: Pt) {
        if (done) return;
        dragging = true;
        p0 = p;
        cur = p;
        ready = false;
      },
      move(p: Pt) {
        if (!dragging || done) return;
        cur = p;
        const ok = Math.hypot(cur.x - p0.x, cur.y - p0.y) > 30 && classify(p0, cur) === 'ok';
        if (ok && !ready) {
          env.haptic.tick();
          env.sfx.clink();
        }
        ready = ok;
      },
      up(p: Pt) {
        if (!dragging || done) return;
        cur = p;
        dragging = false;
        if (Math.hypot(cur.x - p0.x, cur.y - p0.y) < 34) return warnMsg('Swipe across the food to cut it');
        const k = classify(p0, cur);
        if (k === 'miss') return warnMsg('Swipe right through the food!');
        if (k === 'partial') return warnMsg('Cut all the way across!');
        cut();
      },
      draw(g: CanvasRenderingContext2D) {
        const { S, c, plateR } = layout();
        drawPlate(g, c.x, c.y, plateR);

        if (!done) {
          drawFood(g, food, c, S);
        } else {
          const sep = S * 0.1 * easeOutBack(invLerp(0.06, 0.55, revealT), 2.2);
          const aS = { x: c.x + cutA.x * S, y: c.y + cutA.y * S };
          for (const pc of pieces) {
            const n = { x: cutN.x * pc.side, y: cutN.y * pc.side };
            const pivot = { x: c.x + pc.cen.x * S, y: c.y + pc.cen.y * S };
            const ang = pc.side * 0.05 * easeOutCubic(invLerp(0.06, 0.6, revealT));
            g.save();
            g.translate(n.x * sep, n.y * sep);
            g.translate(pivot.x, pivot.y);
            g.rotate(ang);
            g.translate(-pivot.x, -pivot.y);
            const clip = (gg: CanvasRenderingContext2D, dy: number) => {
              const B = 4000;
              gg.beginPath();
              gg.moveTo(aS.x - cutU.x * B, aS.y - cutU.y * B + dy);
              gg.lineTo(aS.x + cutU.x * B, aS.y + cutU.y * B + dy);
              gg.lineTo(aS.x + cutU.x * B + n.x * B, aS.y + cutU.y * B + n.y * B + dy);
              gg.lineTo(aS.x - cutU.x * B + n.x * B, aS.y - cutU.y * B + n.y * B + dy);
              gg.closePath();
              gg.clip();
            };
            drawFood(g, food, c, S, clip);
            // the fresh cut face + ink edge, kept inside this piece
            g.save();
            clip(g, 0);
            foodPath(g, food, c, S);
            g.clip('evenodd');
            g.lineCap = 'butt';
            for (const [s0, s1] of chords) {
              const x0 = c.x + (cutA.x + cutU.x * s0) * S;
              const y0 = c.y + (cutA.y + cutU.y * s0) * S;
              const x1 = c.x + (cutA.x + cutU.x * s1) * S;
              const y1 = c.y + (cutA.y + cutU.y * s1) * S;
              g.strokeStyle = food.cut;
              g.lineWidth = 14;
              g.beginPath();
              g.moveTo(x0, y0);
              g.lineTo(x1, y1);
              g.stroke();
              g.strokeStyle = PAL.ink;
              g.lineWidth = 7;
              g.stroke();
            }
            g.restore();
            g.restore();
          }
          // slash flash
          const fl = 1 - invLerp(0, 0.22, revealT);
          if (fl > 0) {
            g.save();
            g.globalAlpha = fl;
            g.strokeStyle = PAL.white;
            g.lineCap = 'round';
            g.lineWidth = 8 * fl + 2;
            g.beginPath();
            g.moveTo(c.x + (cutA.x - cutU.x * 0.3) * S, c.y + (cutA.y - cutU.y * 0.3) * S);
            const sEnd = Math.max(...chords.map((ch) => ch[1])) + 0.3;
            g.lineTo(c.x + (cutA.x + cutU.x * sEnd) * S, c.y + (cutA.y + cutU.y * sEnd) * S);
            g.stroke();
            g.restore();
          }
        }

        // knife
        if (dragging) {
          const d = Math.hypot(cur.x - p0.x, cur.y - p0.y);
          if (d > 6) {
            g.save();
            g.lineCap = 'round';
            g.strokeStyle = alpha(PAL.ink, 0.12);
            g.lineWidth = 9;
            g.beginPath();
            g.moveTo(p0.x, p0.y + 3);
            g.lineTo(cur.x, cur.y + 3);
            g.stroke();
            if (ready) {
              g.strokeStyle = PAL.ink;
              g.lineWidth = 6;
              g.stroke();
              g.beginPath();
              g.moveTo(p0.x, p0.y);
              g.lineTo(cur.x, cur.y);
              g.strokeStyle = PAL.ink;
              g.lineWidth = 6;
              g.stroke();
              g.strokeStyle = PAL.white;
              g.lineWidth = 2.5;
              g.stroke();
            } else {
              g.setLineDash([9, 8]);
              g.strokeStyle = PAL.inkSoft;
              g.lineWidth = 3.5;
              g.beginPath();
              g.moveTo(p0.x, p0.y);
              g.lineTo(cur.x, cur.y);
              g.stroke();
            }
            g.restore();
            stickerDot(g, p0.x, p0.y, ready ? PAL.tangerine : PAL.white);
          }
          const ang = d > 6 ? Math.atan2(cur.y - p0.y, cur.x - p0.x) : -0.5;
          drawKnife(g, cur.x, cur.y, ang, 0.9, 1);
          knifeAng = ang;
        } else if (done && knifeEnd) {
          const k = 1 - invLerp(0.25, 0.6, revealT);
          if (k > 0) {
            g.save();
            g.globalAlpha = k;
            drawKnife(g, knifeEnd.x + Math.cos(knifeAng) * (1 - k) * 60, knifeEnd.y + Math.sin(knifeAng) * (1 - k) * 60, knifeAng, 0.9, 1);
            g.restore();
          }
        } else if (!done) {
          // resting knife next to the plate, gently bobbing to invite a swipe
          const bob = Math.sin(t * 2.4) * 2;
          const ka = -0.42;
          drawKnife(g, c.x + plateR * 0.98, c.y + plateR * 0.62 + bob, ka + Math.PI * 0.02, 0.82);
        }

        // labels on the pieces
        if (done) {
          const k = easeOutBack(invLerp(0.5, 0.78, revealT), 2.4);
          const sep = S * 0.1 + 6;
          for (const pc of pieces) {
            const x = c.x + pc.cen.x * S + cutN.x * pc.side * sep;
            const y = c.y + pc.cen.y * S + cutN.y * pc.side * sep;
            const e = Math.abs(pc.pct - 50);
            const fill = e < 0.75 ? PAL.mint : e < 2.5 ? PAL.sun : e < 6 ? '#FFD9A8' : PAL.white;
            pill(g, `${pc.pct.toFixed(1)}%`, x, y, fill, k);
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, c.x, Math.max(env.area.y + 20, c.y - plateR - 26), { size: 20, weight: 600, color: PAL.tomato, outline: 4, outlineColor: PAL.paper });
          g.restore();
        }
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Test hook: a perfect cut at angle ang (screen points), found by bisection. */
        dbg: {
          perfectCut(ang: number, err = 0) {
            const { S, c } = layout();
            const u = { x: Math.cos(ang), y: Math.sin(ang) };
            const n = { x: -u.y, y: u.x };
            let lo = -1.2;
            let hi = 1.2;
            const target = 0.5 + err / 100;
            for (let i = 0; i < 60; i++) {
              const m = (lo + hi) / 2;
              const fr = sideArea(food, { x: n.x * m, y: n.y * m }, n) / total;
              if (fr > target) lo = m;
              else hi = m;
            }
            const m = (lo + hi) / 2;
            const a = { x: c.x + (n.x * m - u.x * 1.5) * S, y: c.y + (n.y * m - u.y * 1.5) * S };
            const b = { x: c.x + (n.x * m + u.x * 1.5) * S, y: c.y + (n.y * m + u.y * 1.5) * S };
            return [a, b];
          },
          kind,
        },
      });
    }
    return run;
  },
};

function stickerDot(g: CanvasRenderingContext2D, x: number, y: number, fill: string) {
  g.save();
  g.fillStyle = fill;
  g.strokeStyle = PAL.ink;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, 6, 0, TAU);
  g.fill();
  g.stroke();
  g.restore();
}

void shade;
