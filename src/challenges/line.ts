// Connect the dots dead straight: two dots far apart at any angle; draw one stroke from one to the other.
// Score = RMS distance of the stroke from the straight segment (relative to its length) + how far the ends missed
// the dots. Reveal: a ruler swings in along the segment, the perfect line is inked along its edge and the biggest
// bulge of your stroke is marked with its real-world size (mm on the phone screen).

import type { ChallengeDef, ChallengeEnv, ChallengeRun, Pt } from '../core/types.ts';
import { PAL, alpha, clamp, easeOutBack, easeOutCubic, invLerp, lerp, shine, sticker, stickerCircle, text } from '../core/draw.ts';
import { distLabel } from './spot.ts';

const GRAB_R = 40; // how close to a dot the stroke must start / end

/** Error ratio → stroke color: mint … sun … tomato. (Same ramp as circle.ts.) */
function errColor(e: number): string {
  const k = clamp(e, 0, 1);
  const a = k < 0.5 ? [61, 214, 163] : [255, 201, 60];
  const b = k < 0.5 ? [255, 201, 60] : [232, 68, 58];
  const t = k < 0.5 ? k * 2 : (k - 0.5) * 2;
  return `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
}

/** Resample a polyline every `step` px of arc length (so slow parts don't weigh more). */
function resample(pts: Pt[], step = 3): Pt[] {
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
  out.push(pts[pts.length - 1]);
  return out;
}

/** Signed perpendicular offset of p from segment a→b and the distance to the segment (clamped ends). */
function segInfo(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1;
  const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  const uc = clamp(u, 0, 1);
  const cx = a.x + dx * uc,
    cy = a.y + dy * uc;
  const L = Math.sqrt(L2);
  const side = ((p.x - a.x) * dy - (p.y - a.y) * dx) / L; // signed, + = right of a→b
  return { d: Math.hypot(p.x - cx, p.y - cy), side, u, foot: { x: cx, y: cy } };
}

function measure(pts: Pt[], a: Pt, b: Pt, withEnds: boolean) {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const rs = resample(pts, 3);
  let ss = 0;
  let maxD = 0;
  let maxI = 0;
  rs.forEach((p, i) => {
    const s = segInfo(p, a, b);
    ss += s.d * s.d;
    if (s.d > maxD) {
      maxD = s.d;
      maxI = i;
    }
  });
  const rms = Math.sqrt(ss / Math.max(1, rs.length));
  const rel = rms / L;
  const p0 = pts[0],
    p1 = pts[pts.length - 1];
  const miss = withEnds ? (Math.hypot(p0.x - a.x, p0.y - a.y) + Math.hypot(p1.x - b.x, p1.y - b.y)) / 2 : 0;
  const endRel = miss / L;
  // Calibrated: a careful finger line (RMS ≈ 1.3 % of length, ends ≈ 5 px off) lands ≈ 88.
  const score = clamp(100 - rel * 600 - endRel * 160, 0, 100);
  return { score, rms, rel, miss, maxD, worst: rs[maxI] ?? p0, L };
}

export const line: ChallengeDef = {
  id: 'line',
  title: 'Straight Line',
  prompt: 'Connect the dots dead straight',
  emoji: '📏',
  color: PAL.blue,
  revealMs: 1500,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const lv = clamp(env.level, 0, 5);
    // direction, length fraction and centre offset are stored normalised so a resize keeps the same puzzle
    const theta = lv <= 0 ? rng.pick([0, Math.PI / 2]) + rng.range(-0.25, 0.25) : rng.range(0, Math.PI);
    const frac = rng.range(0.74, 0.94);
    const ox = rng.range(-1, 1),
      oy = rng.range(-1, 1);
    const swap = rng.next() < 0.5;

    let t = 0;
    let phase: 'intro' | 'play' | 'done' = 'intro';
    let rt = 0;
    let drawing = false;
    let pts: Pt[] = [];
    let from = 0; // index of the start dot (0 = A, 1 = B)
    let lastMoveT = 0;
    let live = 0;
    let warn = '';
    let warnT = 0;
    let res: ReturnType<typeof measure> | null = null;
    let inked = false;
    let marked = false;
    let hapAcc = 0;

    const dots = (): [Pt, Pt] => {
      const A = env.area;
      const m = 40;
      const c = Math.cos(theta),
        s = Math.sin(theta);
      const hw = A.w / 2 - m,
        hh = A.h / 2 - m;
      const hl = Math.min(Math.abs(c) > 1e-3 ? hw / Math.abs(c) : 1e9, Math.abs(s) > 1e-3 ? hh / Math.abs(s) : 1e9);
      const half = hl * frac;
      const slackX = Math.max(0, hw - Math.abs(c) * half),
        slackY = Math.max(0, hh - Math.abs(s) * half);
      const cx = A.x + A.w / 2 + ox * slackX * 0.8,
        cy = A.y + A.h / 2 + oy * slackY * 0.6;
      const a = { x: cx - c * half, y: cy - s * half },
        b = { x: cx + c * half, y: cy + s * half };
      return swap ? [b, a] : [a, b];
    };

    const reset = (msg: string) => {
      drawing = false;
      pts = [];
      live = 0;
      warn = msg;
      warnT = 1.8;
      env.sfx.penStop();
      env.sfx.back();
      env.haptic.warning();
    };

    const finish = () => {
      drawing = false;
      phase = 'done';
      rt = 0;
      env.sfx.penStop();
      const [A, B] = dots();
      const a = from === 0 ? A : B,
        b = from === 0 ? B : A;
      res = measure(pts, a, b, true);
      env.hint(res.maxD < 2 ? 'Dead straight!' : 'Out comes the ruler…');
      const mm = res.maxD * (25.4 / 163);
      env.finish({ score: res.score, detail: res.maxD < 2 ? 'Dead straight!' : mm < 1 ? 'just a tiny wobble' : `biggest wobble ${distLabel(res.maxD)}` });
    };

    const run: ChallengeRun = {
      prompt: 'Connect the dots dead straight',
      start() {
        phase = 'play';
        env.hint('One stroke, dot to dot');
      },
      update(dt) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (drawing && t - lastMoveT > 0.08) env.sfx.penLevel(0);
        if (phase !== 'done' || !res) return;
        rt += dt;
        if (!inked && rt >= 0.35) {
          inked = true;
          env.sfx.reveal();
        }
        if (!marked && rt >= 0.9) {
          marked = true;
          env.sfx.pop();
          if (res.score >= 95) {
            const [A, B] = dots();
            env.fx.sparkle((A.x + B.x) / 2, (A.y + B.y) / 2, res.score >= 99 ? 40 : 18);
            env.haptic.success();
          } else env.haptic.tick();
        }
      },
      down(p) {
        if (phase !== 'play') return;
        const [A, B] = dots();
        const da = Math.hypot(p.x - A.x, p.y - A.y),
          db = Math.hypot(p.x - B.x, p.y - B.y);
        if (Math.min(da, db) > GRAB_R) {
          warn = 'Start on one of the dots';
          warnT = 1.6;
          env.sfx.back();
          env.haptic.warning();
          return;
        }
        from = da <= db ? 0 : 1;
        drawing = true;
        pts = [p];
        lastMoveT = t;
        hapAcc = 0;
        env.sfx.penStart();
        env.haptic.tick();
        env.fx.ring(from === 0 ? A.x : B.x, from === 0 ? A.y : B.y, PAL.blue, 10, 34, 0.35, 3);
      },
      move(p) {
        if (!drawing || phase !== 'play') return;
        const prev = pts[pts.length - 1];
        const seg = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (seg < 1.5) return;
        const dtm = Math.max(0.004, t - lastMoveT);
        env.sfx.penLevel(seg / dtm);
        lastMoveT = t;
        pts.push(p);
        hapAcc += seg;
        if (hapAcc > 60) {
          hapAcc = 0;
          env.haptic.tick();
        }
        const [A, B] = dots();
        const a = from === 0 ? A : B,
          b = from === 0 ? B : A;
        if (pts.length > 6) live = measure(pts, a, b, false).score;
      },
      up(p) {
        if (!drawing || phase !== 'play') return;
        if (Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 1.5) pts.push(p);
        const [A, B] = dots();
        const b = from === 0 ? B : A;
        const a = from === 0 ? A : B;
        const end = pts[pts.length - 1];
        if (Math.hypot(end.x - b.x, end.y - b.y) <= GRAB_R) return finish();
        if (Math.hypot(end.x - a.x, end.y - a.y) <= GRAB_R && pts.length < 8) return reset('Drag from one dot to the other');
        reset('End on the other dot!');
      },
      draw(g) {
        const [A, B] = dots();
        const done = phase === 'done' && res;
        const a = from === 0 ? A : B,
          b = from === 0 ? B : A;
        const L = Math.hypot(B.x - A.x, B.y - A.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        // which side did the stroke bulge to? the ruler goes on the other side
        let bulgeSide = 1;
        if (done && res) bulgeSide = segInfo(res.worst, a, b).side >= 0 ? 1 : -1;

        // reveal: the ruler swings in
        if (done) {
          const k = easeOutBack(clamp(rt / 0.4, 0, 1), 1.1);
          const rw = 34;
          const ext = 34;
          g.save();
          g.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
          g.rotate(ang + (1 - k) * 0.35);
          g.translate(0, bulgeSide * (rw / 2 + 3) + bulgeSide * (1 - k) * 60);
          g.globalAlpha = clamp(k * 1.5, 0, 1) * lerp(1, 0.85, invLerp(1, 1.4, rt));
          sticker(g, () => {
            g.beginPath();
            g.roundRect(-L / 2 - ext, -rw / 2, L + ext * 2, rw, 6);
          }, 'rgba(214,232,255,0.82)', { lw: 3, drop: 4 });
          // ticks on the edge that touches the line
          const edge = -bulgeSide * (rw / 2);
          g.strokeStyle = alpha(PAL.ink, 0.6);
          g.lineCap = 'round';
          let i = 0;
          for (let x = -L / 2 - ext + 8; x < L / 2 + ext - 6; x += 8, i++) {
            const len = i % 5 === 0 ? 11 : 6;
            g.lineWidth = i % 5 === 0 ? 2 : 1.3;
            g.beginPath();
            g.moveTo(x, edge);
            g.lineTo(x, edge + bulgeSide * len);
            g.stroke();
          }
          g.fillStyle = alpha('#ffffff', 0.5);
          g.beginPath();
          g.roundRect(-L / 2 - ext + 8, bulgeSide * (rw / 2 - 7) - 2, L * 0.5, 4, 2);
          g.fill();
          g.restore();
        }

        // the stroke, colored by its distance from the straight segment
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
            const e = segInfo(p, a, b).d / Math.max(L, 1);
            g.strokeStyle = pts.length > 5 ? errColor(e / 0.045) : PAL.blue;
            g.beginPath();
            g.moveTo(pts[i - 1].x, pts[i - 1].y);
            g.lineTo(p.x, p.y);
            g.stroke();
          }
          g.restore();
        }

        // the perfect line, inked along the ruler edge
        if (done) {
          const k = easeOutCubic(invLerp(0.35, 0.8, rt));
          if (k > 0) {
            g.save();
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.setLineDash([10, 7]);
            g.beginPath();
            g.moveTo(a.x, a.y);
            g.lineTo(lerp(a.x, b.x, k), lerp(a.y, b.y, k));
            g.stroke();
            g.restore();
          }
        }

        // the dots
        const pulse = (i: number) => (phase === 'play' && !drawing ? Math.sin(t * 4 + i * Math.PI) * 1.6 : 0);
        [A, B].forEach((d, i) => {
          const active = drawing && from === i;
          const r = 13 + pulse(i) + (active ? 2 : 0);
          if (phase === 'play' && !drawing) {
            g.save();
            g.globalAlpha = 0.18 + 0.12 * Math.sin(t * 4 + i * Math.PI);
            g.fillStyle = PAL.blue;
            g.beginPath();
            g.arc(d.x, d.y, r + 10, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
          stickerCircle(g, d.x, d.y, r, PAL.blue, { lw: 3.5, drop: 4 });
          shine(g, d.x, d.y, r, 0.55);
        });

        // biggest bulge marker
        if (done && res) {
          const k = easeOutBack(invLerp(0.9, 1.2, rt), 2);
          if (k > 0 && res.maxD >= 2) {
            const w = res.worst;
            const f = segInfo(w, a, b).foot;
            const nx = (w.x - f.x) / Math.max(res.maxD, 1e-6),
              ny = (w.y - f.y) / Math.max(res.maxD, 1e-6);
            const ex = f.x + (w.x - f.x) * k,
              ey = f.y + (w.y - f.y) * k;
            g.save();
            g.globalAlpha = clamp(k, 0, 1);
            g.lineCap = 'round';
            g.lineJoin = 'round';
            const arrow = () => {
              g.beginPath();
              g.moveTo(f.x, f.y);
              g.lineTo(ex, ey);
              for (const [px, py, sx] of [
                [ex, ey, 1],
                [f.x, f.y, -1],
              ] as const) {
                g.moveTo(px - sx * nx * 9 - ny * 6, py - sx * ny * 9 + nx * 6);
                g.lineTo(px, py);
                g.lineTo(px - sx * nx * 9 + ny * 6, py - sx * ny * 9 - nx * 6);
              }
            };
            arrow();
            g.strokeStyle = '#fff';
            g.lineWidth = 7;
            g.stroke();
            arrow();
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3;
            g.stroke();
            g.restore();
            const lx = w.x + nx * 34,
              ly = w.y + ny * 26;
            const A2 = env.area;
            g.save();
            // keep the label out of the bottom quarter (the score card covers it after the reveal)
            g.translate(clamp(lx, A2.x + 50, A2.x + A2.w - 50), clamp(ly, A2.y + 16, A2.y + A2.h * 0.7));
            g.scale(k, k);
            text(g, distLabel(res.maxD), 0, 0, { size: 20, weight: 700, color: res.maxD < 6 ? PAL.mint : res.maxD < 14 ? PAL.sun : PAL.coral, outline: 3, drop: 2 });
            g.restore();
          } else if (k > 0) {
            text(g, 'Dead straight!', (A.x + B.x) / 2, (A.y + B.y) / 2 - 40, { size: 24, weight: 700, color: PAL.mint, outline: 3, drop: 2 });
          }
        }

        // live score while drawing, parked beside the middle of the segment on the roomier side
        if (drawing && pts.length > 6) {
          const mx = (A.x + B.x) / 2,
            my = (A.y + B.y) / 2;
          let nx = -(B.y - A.y) / L,
            ny = (B.x - A.x) / L;
          if (ny < 0 || (Math.abs(ny) < 0.3 && nx < 0)) {
            nx = -nx;
            ny = -ny;
          }
          const ar = env.area;
          text(g, `${live.toFixed(1)}%`, clamp(mx + nx * 64, ar.x + 50, ar.x + ar.w - 50), clamp(my + ny * 64, ar.y + 20, ar.y + ar.h - 20), {
            size: 28,
            weight: 700,
            color: errColor((100 - live) / 40),
            outline: 3,
            drop: 3,
          });
        }

        if (warnT > 0) {
          // near the action: beside the middle of the segment (where the live score sits while drawing)
          const ar = env.area;
          const mx = (A.x + B.x) / 2,
            my = (A.y + B.y) / 2;
          let nx = -(B.y - A.y) / L,
            ny = (B.x - A.x) / L;
          if (ny < 0 || (Math.abs(ny) < 0.3 && nx < 0)) {
            nx = -nx;
            ny = -ny;
          }
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, clamp(mx + nx * 56, ar.x + ar.w / 2 - 20, ar.x + ar.w / 2 + 20), clamp(my + ny * 56, ar.y + 20, ar.y + ar.h - 20), {
            size: 20,
            weight: 700,
            color: PAL.tomato,
            outline: 4,
            outlineColor: PAL.paper,
            maxWidth: ar.w - 24,
          });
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
        debug: () => ({ dots: dots(), phase, area: { ...env.area } }),
      });
    }
    return run;
  },
};
