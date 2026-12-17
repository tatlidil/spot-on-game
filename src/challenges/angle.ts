// Make exactly N°: one arm of a folding ruler is bolted down at a random orientation; drag the other arm around the
// hinge and let go to lock it. No numbers while dragging. Reveal: a protractor fades in at the hinge, the true arm
// sweeps in as dashed ink, and the angle you actually made is printed ("87.4°").

import type { ChallengeDef, ChallengeEnv, ChallengeRun, Pt } from '../core/types.ts';
import { PAL, alpha, clamp, easeOutBack, easeOutCubic, invLerp, lerp, shade, shine, sticker, stickerCircle, text } from '../core/draw.ts';

const D2R = Math.PI / 180;
/** Angle error in degrees → score. 0 → 100, 2 → 92, 5 → 80, 10 → 55. */
const KNOTS: [number, number][] = [
  [0, 100],
  [2, 92],
  [5, 80],
  [10, 55],
  [20, 15],
  [25, 0],
];
function scoreOf(e: number) {
  for (let i = 1; i < KNOTS.length; i++) {
    const [x0, y0] = KNOTS[i - 1];
    const [x1, y1] = KNOTS[i];
    if (e <= x1) return lerp(y0, y1, (e - x0) / (x1 - x0));
  }
  return 0;
}
const wrap = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
};

export const angle: ChallengeDef = {
  id: 'angle',
  title: 'Exact Angle',
  prompt: 'Make exactly 90°',
  emoji: '📐',
  color: PAL.violet,
  revealMs: 1700,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const lv = clamp(env.level, 0, 5);
    const pool = lv <= 0 ? [90, 45, 60] : lv >= 3 ? [30, 60, 120, 135] : [30, 45, 60, 90, 120, 135];
    const N = rng.pick(pool);
    const fixedA = rng.range(0, Math.PI * 2);
    const side = rng.sign();
    const startDeg = N < 90 ? rng.range(N + 50, 168) : rng.range(12, Math.max(14, N - 50));
    let movA = fixedA + side * startDeg * D2R;

    let t = 0;
    let phase: 'intro' | 'play' | 'done' = 'intro';
    let rt = 0;
    let dragging = false;
    let grabOff = 0;
    let lastFingerA = 0;
    let moved = 0; // accumulated |Δ| radians in this drag
    let tickAcc = 0;
    let hapAcc = 0;
    let warn = '';
    let warnT = 0;
    let actual = 0;
    let err = 0;
    let score = 0;
    let swept = false;
    let labeled = false;

    const lay = () => {
      const A = env.area;
      const R = Math.min(A.w / 2 - 32, A.h / 2 - 34, 185);
      // shift the hinge away from the fixed arm where there is room, so the figure sits centred
      const sx = Math.max(0, A.w / 2 - 32 - R),
        sy = Math.max(0, A.h / 2 - 34 - R);
      const P = {
        x: A.x + A.w / 2 - clamp(Math.cos(fixedA) * R * 0.35, -sx, sx),
        y: A.y + A.h / 2 - clamp(Math.sin(fixedA) * R * 0.35, -sy, sy),
      };
      return { A, P, R };
    };
    const rel = () => wrap(movA - fixedA); // signed
    const deg = () => Math.abs(rel()) / D2R;

    const finish = () => {
      phase = 'done';
      rt = 0;
      dragging = false;
      actual = deg();
      err = Math.abs(actual - N);
      score = clamp(scoreOf(err), 0, 100);
      env.sfx.snap();
      env.haptic.thud();
      env.hint('Out comes the protractor…');
      const word = err < 0.05 ? 'exact!' : `${err.toFixed(1)}° ${actual < N ? 'short' : 'over'}`;
      env.finish({ score, detail: `${actual.toFixed(1)}° · ${word}` });
    };

    /** One folding-ruler arm from the hinge outwards. */
    const drawArm = (g: CanvasRenderingContext2D, P: Pt, a: number, R: number, fill: string, w: number, fixed: boolean) => {
      g.save();
      g.translate(P.x, P.y);
      g.rotate(a);
      sticker(g, () => {
        g.beginPath();
        g.roundRect(-w / 2, -w / 2, R + w / 2, w, w / 2);
      }, fill, { drop: 4 });
      // ruler ticks along the arm (no angle information in them)
      g.strokeStyle = alpha(PAL.ink, 0.55);
      g.lineCap = 'round';
      for (let i = 1; i * 12 < R - 26; i++) {
        const x = 18 + i * 12;
        g.lineWidth = i % 5 === 0 ? 2.2 : 1.5;
        g.beginPath();
        g.moveTo(x, -w / 2 + 2);
        g.lineTo(x, -w / 2 + (i % 5 === 0 ? w * 0.5 : w * 0.3));
        g.stroke();
      }
      g.fillStyle = alpha('#ffffff', 0.28);
      g.beginPath();
      g.roundRect(14, w * 0.12, R - 30, w * 0.18, w * 0.09);
      g.fill();
      if (fixed) {
        // two screws: it's bolted down
        for (const x of [R * 0.55, R - 14]) {
          stickerCircle(g, x, 0, w * 0.22, PAL.gray, { lw: 2, drop: 0 });
          g.strokeStyle = PAL.ink;
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(x - w * 0.13, -w * 0.13);
          g.lineTo(x + w * 0.13, w * 0.13);
          g.stroke();
        }
      }
      g.restore();
    };

    const drawProtractor = (g: CanvasRenderingContext2D, P: Pt, R: number, k: number) => {
      const s = easeOutBack(k, 1.4);
      const pr = R * 0.86;
      const sd = rel() >= 0 ? 1 : -1; // open toward the moving arm
      g.save();
      g.globalAlpha = clamp(k * 1.6, 0, 1);
      g.translate(P.x, P.y);
      g.rotate(fixedA);
      g.scale(s, s * sd);
      // plastic body
      const pe = pr + 8;
      sticker(g, () => {
        g.beginPath();
        g.moveTo(-pe, -8);
        g.lineTo(pe, -8);
        g.lineTo(pe, 0);
        g.arc(0, 0, pe, 0, Math.PI, false);
        g.closePath();
      }, 'rgba(255,252,244,0.78)', { lw: 3, drop: 4 });
      // inner window
      g.strokeStyle = alpha(PAL.violet, 0.5);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, pr * 0.42, 0, Math.PI, false);
      g.stroke();
      // ticks
      g.lineCap = 'round';
      for (let d = 0; d <= 180; d++) {
        const big = d % 10 === 0,
          mid = d % 5 === 0;
        const len = big ? pr * 0.13 : mid ? pr * 0.085 : pr * 0.045;
        const a = d * D2R;
        g.strokeStyle = big ? PAL.ink : alpha(PAL.ink, 0.6);
        g.lineWidth = big ? 2 : 1.1;
        g.beginPath();
        g.moveTo(Math.cos(a) * (pr + 6), Math.sin(a) * (pr + 6));
        g.lineTo(Math.cos(a) * (pr + 6 - len), Math.sin(a) * (pr + 6 - len));
        g.stroke();
      }
      g.restore();
      // numbers (drawn upright, outside the scaled frame)
      g.save();
      g.globalAlpha = clamp((k - 0.4) * 2, 0, 1);
      for (let d = 0; d <= 180; d += 30) {
        const a = fixedA + sd * d * D2R;
        const r = pr * s * 0.76;
        text(g, String(d), P.x + Math.cos(a) * r, P.y + Math.sin(a) * r, { size: 17, weight: 700, color: PAL.inkSoft, outline: 3, outlineColor: PAL.paper });
      }
      g.restore();
    };

    const run: ChallengeRun = {
      prompt: N === 90 ? 'Make a right angle (90°)' : `Make exactly ${N}°`,
      start() {
        phase = 'play';
        env.hint('Drag the arm, let go to lock');
      },
      update(dt) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (phase !== 'done') return;
        rt += dt;
        if (!swept && rt >= 0.35) {
          swept = true;
          env.sfx.reveal();
        }
        if (!labeled && rt >= 0.95) {
          labeled = true;
          env.sfx.pop();
          const { P, R } = lay();
          const bis = fixedA + rel() / 2;
          if (err < 1) {
            env.fx.sparkle(P.x + Math.cos(bis) * R * 0.5, P.y + Math.sin(bis) * R * 0.5, err < 0.3 ? 36 : 16);
            env.haptic.success();
          } else env.haptic.tick();
        }
      },
      down(p) {
        if (phase !== 'play') return;
        const { P, R } = lay();
        const d = Math.hypot(p.x - P.x, p.y - P.y);
        if (d < 34) {
          warn = 'Grab the round handle';
          warnT = 1.5;
          env.haptic.warning();
          return;
        }
        if (d > R + 120) return;
        dragging = true;
        const fa = Math.atan2(p.y - P.y, p.x - P.x);
        // grabbing near the arm: snap to the finger; elsewhere: rotate relative to the touch
        const near = Math.abs(wrap(fa - movA)) < 0.35;
        grabOff = near ? 0 : wrap(movA - fa);
        if (near) movA = fa;
        lastFingerA = fa;
        moved = 0;
        env.sfx.tap();
        env.haptic.tick();
      },
      move(p) {
        if (!dragging || phase !== 'play') return;
        const { P } = lay();
        if (Math.hypot(p.x - P.x, p.y - P.y) < 8) return;
        const fa = Math.atan2(p.y - P.y, p.x - P.x);
        const da = wrap(fa - lastFingerA);
        lastFingerA = fa;
        moved += Math.abs(da);
        movA = fa + grabOff;
        tickAcc += Math.abs(da);
        hapAcc += Math.abs(da);
        if (tickAcc > 3 * D2R) {
          tickAcc = 0;
          env.sfx.slider(deg() / 180);
        }
        if (hapAcc > 11 * D2R) {
          hapAcc = 0;
          env.haptic.tick();
        }
      },
      up() {
        if (!dragging || phase !== 'play') return;
        dragging = false;
        if (moved < 2 * D2R) {
          warn = 'Drag the arm around, then let go';
          warnT = 1.8;
          env.sfx.back();
          return;
        }
        if (deg() < 3) {
          warn = 'Open it up a little!';
          warnT = 1.6;
          env.sfx.back();
          env.haptic.warning();
          return;
        }
        finish();
      },
      draw(g) {
        const { A, P, R } = lay();
        const r = rel();
        const done = phase === 'done';
        const w = clamp(R * 0.13, 18, 24);

        // the wedge between the arms
        g.save();
        g.fillStyle = alpha(PAL.violet, 0.14);
        g.beginPath();
        g.moveTo(P.x, P.y);
        g.arc(P.x, P.y, R * 0.92, fixedA, movA, r < 0);
        g.closePath();
        g.fill();
        g.restore();

        if (done) drawProtractor(g, P, R, clamp(rt / 0.45, 0, 1));

        // arc mark
        g.save();
        g.strokeStyle = PAL.ink;
        g.lineWidth = 3;
        g.lineCap = 'round';
        g.beginPath();
        g.arc(P.x, P.y, R * 0.3, fixedA, movA, r < 0);
        g.stroke();
        g.restore();

        drawArm(g, P, fixedA, R, PAL.violet, w, true);
        drawArm(g, P, movA, R, shade(PAL.violet, 0.28), w, false);

        // the true arm sweeping in as dashed ink + the gap wedge
        if (done) {
          const k = easeOutCubic(invLerp(0.35, 0.85, rt));
          if (k > 0) {
            const sd = r >= 0 ? 1 : -1;
            const ta = fixedA + sd * N * D2R * k;
            if (k >= 1 && err > 0.3) {
              g.save();
              g.fillStyle = alpha(err < 2 ? PAL.mint : err < 6 ? PAL.sun : PAL.coral, 0.45);
              g.beginPath();
              g.moveTo(P.x, P.y);
              g.arc(P.x, P.y, R * 1.02, ta, movA, wrap(movA - ta) < 0);
              g.closePath();
              g.fill();
              g.restore();
            }
            g.save();
            g.setLineDash([10, 7]);
            g.lineCap = 'round';
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3.5;
            g.beginPath();
            g.moveTo(P.x, P.y);
            g.lineTo(P.x + Math.cos(ta) * (R + 18), P.y + Math.sin(ta) * (R + 18));
            g.stroke();
            g.restore();
            if (k >= 1) {
              const tx = clamp(P.x + Math.cos(ta) * (R + 44), A.x + 26, A.x + A.w - 26);
              const ty = clamp(P.y + Math.sin(ta) * (R + 40), A.y + 12, A.y + A.h - 12);
              text(g, `${N}°`, tx, ty, { size: 17, weight: 700, color: PAL.ink, outline: 0 });
            }
          }
        }

        // hinge rivet
        stickerCircle(g, P.x, P.y, w * 0.72, PAL.sun, { lw: 3, drop: 3 });
        shine(g, P.x, P.y, w * 0.72, 0.6);
        stickerCircle(g, P.x, P.y, w * 0.2, PAL.ink, { lw: 0, drop: 0 });

        // handle at the moving tip
        const hx = P.x + Math.cos(movA) * R,
          hy = P.y + Math.sin(movA) * R;
        const breathe = phase === 'play' && !dragging ? Math.sin(t * 4) * 1.5 : 0;
        const hr = (dragging ? 26 : 23) + breathe;
        if (phase === 'play' && !dragging) {
          g.save();
          g.globalAlpha = 0.5 * (0.5 + 0.5 * Math.sin(t * 4));
          g.strokeStyle = PAL.violet;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(hx, hy, hr + 8 + (1 - (0.5 + 0.5 * Math.sin(t * 4))) * 4, 0, Math.PI * 2);
          g.stroke();
          g.restore();
        }
        stickerCircle(g, hx, hy, hr, PAL.white, { lw: 3.5, drop: dragging ? 6 : 4 });
        stickerCircle(g, hx, hy, hr * 0.58, PAL.violet, { lw: 2.5, drop: 0 });
        shine(g, hx, hy, hr, 0.5);

        // the angle you made
        if (done) {
          const lk = easeOutBack(invLerp(0.95, 1.25, rt), 2.2);
          if (lk > 0) {
            const bis = fixedA + r / 2;
            const lr = Math.max(R * 0.58, 64);
            const lx = clamp(P.x + Math.cos(bis) * lr, A.x + 54, A.x + A.w - 54);
            const ly = P.y + Math.sin(bis) * lr;
            g.save();
            g.translate(lx, ly);
            g.scale(lk, lk);
            g.rotate(-0.05);
            const col = err < 2 ? PAL.mint : err < 6 ? PAL.sun : PAL.coral;
            text(g, `${actual.toFixed(1)}°`, 0, 0, { size: 30, weight: 700, color: col, outline: 3.5, drop: 3 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          // near the hinge, on the side away from the arms
          const bis = fixedA + rel() / 2;
          const wy = clamp(P.y - Math.sin(bis) * 64, A.y + 20, A.y + A.h * 0.7);
          text(g, warn, A.x + A.w / 2, wy, { size: 20, weight: 700, color: PAL.tomato, outline: 4, outlineColor: PAL.paper, maxWidth: A.w - 24 });
          g.restore();
        }
      },
      dispose() {},
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        debug: () => ({ N, fixedA, movA, side, phase, ...lay(), deg: deg() }),
      });
    }
    return run;
  },
};
