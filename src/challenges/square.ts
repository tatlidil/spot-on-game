// Perfect Square: draw one closed loop around the dot, as square as you can. Score = RMS distance of the stroke from
// the best-fitting square (any centre, size and rotation) relative to its side, plus how sharp the four corners were
// and whether the loop closed. Reveal: the ideal square spins into place over your stroke, corners pop one by one.

import type { ChallengeDef, ChallengeEnv, ChallengeRun, Pt } from '../core/types.ts';
import { PAL, alpha, clamp, easeOutBack, invLerp, lerp, stickerCircle, text } from '../core/draw.ts';

const MIN_R = 46;

/** Error ratio → stroke color: mint … sun … tomato. (Same ramp as circle.ts.) */
function errColor(e: number): string {
  const k = clamp(e, 0, 1);
  const a = k < 0.5 ? [61, 214, 163] : [255, 201, 60];
  const b = k < 0.5 ? [255, 201, 60] : [232, 68, 58];
  const t = k < 0.5 ? k * 2 : (k - 0.5) * 2;
  return `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
}

function resample(pts: Pt[], step = 4): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    acc += seg;
    while (acc >= step) {
      acc -= step;
      const k = seg > 0 ? 1 - acc / seg : 1;
      out.push({ x: lerp(pts[i - 1].x, pts[i].x, k), y: lerp(pts[i - 1].y, pts[i].y, k) });
    }
  }
  return out;
}

interface Sq {
  cx: number;
  cy: number;
  s: number; // half side
  a: number; // rotation, radians (mod 90°)
}

/** Unsigned distance from p to the perimeter of square q. */
function sqDist(p: Pt, q: Sq) {
  const ca = Math.cos(q.a),
    sa = Math.sin(q.a);
  const dx = p.x - q.cx,
    dy = p.y - q.cy;
  const x = Math.abs(dx * ca + dy * sa),
    y = Math.abs(-dx * sa + dy * ca);
  const ex = x - q.s,
    ey = y - q.s;
  if (ex > 0 || ey > 0) return Math.hypot(Math.max(ex, 0), Math.max(ey, 0));
  return -Math.max(ex, ey);
}

function cost(pts: Pt[], q: Sq) {
  let c = 0;
  for (const p of pts) {
    const d = sqDist(p, q);
    c += d * d;
  }
  return c;
}

function corners(q: Sq): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const a = q.a + Math.PI / 4 + (i * Math.PI) / 2;
    out.push({ x: q.cx + Math.cos(a) * q.s * Math.SQRT2, y: q.cy + Math.sin(a) * q.s * Math.SQRT2 });
  }
  return out;
}

/** Best-fit square: 4-fold moment for the rotation, then a shrinking pattern search on (cx, cy, s, a). */
function fitSquare(pts: Pt[], c0: Pt, iters = 160): Sq {
  let mx = 0,
    my = 0;
  for (const p of pts) {
    const dx = p.x - c0.x,
      dy = p.y - c0.y;
    const r2 = dx * dx + dy * dy;
    const th = Math.atan2(dy, dx) * 4;
    mx += r2 * Math.cos(th);
    my += r2 * Math.sin(th);
  }
  // corners dominate the r² moment; an axis-aligned square has corners at 45° → 4·45° = π
  const a0 = (Math.atan2(my, mx) - Math.PI) / 4;
  let q: Sq = { cx: c0.x, cy: c0.y, s: 0, a: a0 };
  const ca = Math.cos(a0),
    sa = Math.sin(a0);
  let ss = 0;
  for (const p of pts) {
    const dx = p.x - c0.x,
      dy = p.y - c0.y;
    ss += Math.max(Math.abs(dx * ca + dy * sa), Math.abs(-dx * sa + dy * ca));
  }
  q.s = ss / Math.max(1, pts.length);
  let best = cost(pts, q);
  const step = [q.s * 0.12, q.s * 0.12, q.s * 0.08, 0.12];
  for (let it = 0; it < iters; it++) {
    let improved = false;
    for (let k = 0; k < 4; k++) {
      for (const sg of [1, -1]) {
        const n: Sq = { ...q };
        if (k === 0) n.cx += sg * step[0];
        else if (k === 1) n.cy += sg * step[1];
        else if (k === 2) n.s = Math.max(4, n.s + sg * step[2]);
        else n.a += sg * step[3];
        const c = cost(pts, n);
        if (c < best) {
          best = c;
          q = n;
          improved = true;
          break;
        }
      }
    }
    if (!improved) {
      for (let k = 0; k < 4; k++) step[k] *= 0.5;
      if (step[3] < 0.0005 && step[2] < 0.05) break;
    }
  }
  q.a = ((q.a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  return q;
}

function evaluate(raw: Pt[], dot: Pt, coverage: number, iters = 160) {
  const pts = resample(raw, 4);
  if (pts.length < 8) return { score: 0, q: { cx: dot.x, cy: dot.y, s: 0, a: 0 } as Sq, rel: 1, corner: 1, gap: 1 };
  let cx = 0,
    cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  const cen = { x: cx / pts.length, y: cy / pts.length };
  const qa = fitSquare(pts, cen, iters);
  const qb = fitSquare(pts, dot, iters);
  const q = cost(pts, qa) <= cost(pts, qb) ? qa : qb;
  const rms = Math.sqrt(cost(pts, q) / pts.length);
  const side = q.s * 2;
  const rel = rms / side;
  // corner sharpness: how close the stroke came to each ideal corner
  let corner = 0;
  for (const c of corners(q)) {
    let m = Infinity;
    for (const p of pts) m = Math.min(m, Math.hypot(p.x - c.x, p.y - c.y));
    corner += m / side;
  }
  corner /= 4;
  const gap = Math.max(0, (2 * Math.PI - coverage) / (2 * Math.PI));
  // Calibrated: a careful finger square (≈1.5 % wobble, corners rounded ≈ 8 % of the side) lands ≈ 80; corner misses
  // grow superlinearly so a circle (corners ≈ 15 % off) can't pass for a square.
  const cornerPen = corner * 230 + 2500 * Math.pow(Math.max(0, corner - 0.07), 2);
  const score = clamp(100 - rel * 700 - cornerPen - gap * 60, 0, 100);
  return { score, q, rel, corner, gap };
}

export const square: ChallengeDef = {
  id: 'square',
  title: 'Perfect Square',
  prompt: 'Draw a perfect square',
  emoji: '🟦',
  color: PAL.sky,
  revealMs: 1600,
  create(env: ChallengeEnv) {
    let pts: Pt[] = [];
    let drawing = false;
    let done = false;
    let coverage = 0;
    let lastAng = 0;
    let dir = 0;
    let live = 0;
    let liveQ: Sq | null = null;
    let finalQ: Sq | null = null;
    let finalScore = 0;
    let finalLabel = '';
    let revealT = 0;
    let warnT = 0;
    let warn = '';
    let lastTickQuarter = 0;
    let lastP: Pt | null = null;
    let lastMoveT = 0;
    let movesSinceFit = 0;
    let popped = 0;
    let t = 0;
    let started = false;

    const center = () => ({ x: env.area.x + env.area.w / 2, y: env.area.y + env.area.h * 0.47 });

    const reset = (msg: string) => {
      drawing = false;
      pts = [];
      coverage = 0;
      dir = 0;
      live = 0;
      liveQ = null;
      warn = msg;
      warnT = 1.8;
      env.sfx.penStop();
      env.sfx.back();
      env.haptic.warning();
    };

    const finish = () => {
      drawing = false;
      done = true;
      env.sfx.penStop();
      const r = evaluate(pts, center(), Math.abs(coverage), 260);
      finalQ = r.q;
      finalScore = r.score;
      env.sfx.reveal();
      env.hint(r.corner > 0.05 ? 'Corners count!' : 'Here comes the real one…');
      const soft = r.corner > 0.05 ? ' · round corners' : r.corner < 0.02 ? ' · sharp corners' : '';
      finalLabel = `${(r.rel * 100).toFixed(1)}% wobble${soft}`;
      env.finish({ score: r.score, detail: `${(r.rel * 100).toFixed(1)}% wobble${soft}` });
    };

    const run: ChallengeRun = {
      prompt: 'Draw a perfect square',
      start() {
        started = true;
        env.hint('One loop around the dot');
      },
      update(dt) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (drawing && t - lastMoveT > 0.08) env.sfx.penLevel(0);
        if (done) {
          revealT += dt;
          // corners pop one by one once the square has landed
          while (popped < 4 && revealT >= 0.62 + popped * 0.09) {
            popped++;
            env.sfx.count(popped);
            env.haptic.tick();
            if (finalQ) {
              const c = corners(finalQ)[popped - 1];
              env.fx.ring(c.x, c.y, PAL.sky, 4, 22, 0.35, 3);
            }
            if (popped === 4 && finalScore >= 95) {
              const c = center();
              env.fx.sparkle(c.x, c.y, finalScore >= 99 ? 40 : 18);
              env.haptic.success();
            }
          }
        }
      },
      down(p) {
        if (done || !started) return;
        const c = center();
        if (Math.hypot(p.x - c.x, p.y - c.y) < MIN_R) {
          warn = 'Draw around the dot';
          warnT = 1.5;
          return;
        }
        drawing = true;
        pts = [p];
        coverage = 0;
        dir = 0;
        liveQ = null;
        lastAng = Math.atan2(p.y - c.y, p.x - c.x);
        lastTickQuarter = 0;
        lastP = p;
        lastMoveT = t;
        movesSinceFit = 0;
        env.sfx.penStart();
      },
      move(p) {
        if (!drawing || done) return;
        const c = center();
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < MIN_R * 0.6) return reset('Too close to the dot!');
        const prev = lastP!;
        const seg = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (seg < 1.5) return;
        const dtm = Math.max(0.004, t - lastMoveT);
        env.sfx.penLevel(seg / dtm);
        lastMoveT = t;
        lastP = p;
        pts.push(p);
        const a = Math.atan2(p.y - c.y, p.x - c.x);
        let da = a - lastAng;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        lastAng = a;
        if (dir === 0 && Math.abs(coverage + da) > 0.35) dir = Math.sign(coverage + da);
        if (dir !== 0 && Math.sign(da) === -dir && Math.abs(da) > 0.25) return reset('Keep going one way!');
        coverage += da;
        const q = Math.floor(Math.abs(coverage) / (Math.PI / 2));
        if (q > lastTickQuarter) {
          lastTickQuarter = q;
          env.haptic.tick();
        }
        if (Math.abs(coverage) > Math.PI && ++movesSinceFit >= 4) {
          movesSinceFit = 0;
          const r = evaluate(pts, c, 2 * Math.PI, 50);
          live = r.score;
          liveQ = r.q;
        }
        if (Math.abs(coverage) >= 2 * Math.PI) finish();
      },
      up() {
        if (!drawing || done) return;
        if (Math.abs(coverage) >= Math.PI * 1.8) finish();
        else reset(pts.length < 6 ? 'Draw a full loop around the dot' : 'Close the square!');
      },
      draw(g) {
        const c = center();
        const maxR = Math.min(env.area.w, env.area.h) * 0.46;
        // faint size halo (same as circle: a size hint, not a shape hint)
        g.save();
        g.strokeStyle = alpha(PAL.ink, 0.06);
        g.lineWidth = 2;
        g.setLineDash([3, 9]);
        g.beginPath();
        g.arc(c.x, c.y, maxR * 0.66, 0, Math.PI * 2);
        g.stroke();
        g.restore();

        // the stroke, colored by distance from the (live / final) best-fit square
        const q = done ? finalQ : liveQ;
        if (pts.length > 1) {
          g.save();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.strokeStyle = alpha(PAL.ink, 0.15);
          g.lineWidth = 11;
          g.beginPath();
          pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y + 3) : g.moveTo(p.x, p.y + 3)));
          g.stroke();
          g.lineWidth = 9;
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            g.strokeStyle = q && q.s > 0 ? errColor(sqDist(p, q) / (q.s * 2) / 0.07) : PAL.sky;
            g.beginPath();
            g.moveTo(pts[i - 1].x, pts[i - 1].y);
            g.lineTo(p.x, p.y);
            g.stroke();
          }
          g.restore();
        }

        // reveal: the ideal square spins and grows into place
        if (done && finalQ && finalQ.s > 0) {
          const k = easeOutBack(clamp(revealT / 0.6, 0, 1), 1.3);
          const qq = finalQ;
          g.save();
          g.globalAlpha = clamp(revealT / 0.25, 0, 1);
          g.translate(qq.cx, qq.cy);
          g.rotate(qq.a - (1 - k) * 1.2);
          const s = qq.s * lerp(0.4, 1, k);
          g.fillStyle = alpha(PAL.sky, 0.13);
          g.fillRect(-s, -s, s * 2, s * 2);
          g.lineWidth = 3;
          g.strokeStyle = PAL.ink;
          g.setLineDash([10, 8]);
          g.lineJoin = 'miter';
          g.strokeRect(-s, -s, s * 2, s * 2);
          g.restore();
          corners(qq).forEach((cp, i) => {
            if (i >= popped) return;
            const pk = easeOutBack(clamp((revealT - 0.62 - i * 0.09) / 0.2, 0, 1), 2.4);
            stickerCircle(g, cp.x, cp.y, 6 * pk, PAL.white, { lw: 3, drop: 2 });
          });
        }

        // the dot
        const pulse = done ? 0 : Math.sin(t * 3) * 1.5;
        stickerCircle(g, c.x, c.y, 11 + pulse, PAL.ink, { lw: 0, drop: 3 });
        g.fillStyle = PAL.white;
        g.beginPath();
        g.arc(c.x - 3, c.y - 3, 2.6, 0, Math.PI * 2);
        g.fill();

        if (drawing && Math.abs(coverage) > Math.PI) {
          text(g, `${live.toFixed(1)}%`, c.x, c.y + 44, { size: 30, weight: 700, color: errColor((100 - live) / 60), outline: 3, drop: 3 });
        }
        if (done && finalQ) {
          const k = invLerp(0.95, 1.3, revealT);
          if (k > 0) {
            g.save();
            g.globalAlpha = k;
            text(g, finalLabel, c.x, c.y + 40, { size: 18, weight: 700, color: PAL.ink, outline: 3, outlineColor: PAL.paper, maxWidth: env.area.w - 24 });
            g.restore();
          }
        }
        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          // near the action: just under the dot (the live score's spot while drawing)
          text(g, warn, c.x, c.y + 44, { size: 20, weight: 700, color: PAL.tomato, outline: 4, outlineColor: PAL.paper, maxWidth: env.area.w - 24 });
          g.restore();
        }
      },
      dispose() {
        env.sfx.penStop();
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        debug: () => ({ center: center(), done, q: finalQ, area: { ...env.area } }),
      });
    }
    return run;
  },
};
