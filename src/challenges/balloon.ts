// Inflate it to the outline: hold to work the pump, let go to tie the knot. Air goes in at a steady-ish rate, so the
// balloon's radius grows fast at first and slower as it gets big (volume ∝ r³), in pump-stroke surges. Too far and it
// pops. Score = radius error vs the dashed outline. Reveal: the gap between outline and balloon is shaded.
//
// Fixed-step (480 Hz) integration from performance.now() press/release stamps → deterministic from the input.

import type { ChallengeDef, ChallengeEnv } from '../core/types.ts';
import { PAL, SHADOW, alpha, clamp, easeOutBack, easeOutCubic, invLerp, lerp, rrPath, shade, sticker, text } from '../core/draw.ts';

const TAU = Math.PI * 2;
const DT = 1 / 480;
const R0 = 0.22; // deflated radius (units of Rmax)
const POP = 1.12;

export const balloon: ChallengeDef = {
  id: 'balloon',
  title: 'Balloon Pump',
  prompt: 'Inflate it to the outline',
  emoji: '🎈',
  color: PAL.pink,
  revealMs: 1300,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const rt = rng.range(0.6, 0.92);
    const P = rng.range(0.6, 0.76); // pump stroke period (s)
    const Tt = rng.range(2.1, 2.8) / (1 + 0.07 * Math.max(0, env.level - 1)); // seconds to reach the outline
    const flow = (tau: number) => 0.3 + 0.35 * (1 - Math.cos((TAU * tau) / P));
    let aAt = 0;
    for (let tau = 0; tau < Tt; tau += DT) aAt += flow(tau + DT) * DT;
    const K = (rt ** 3 - R0 ** 3) / aAt;
    const lean = rng.sign();

    // sim
    let holding = false;
    let simT = performance.now();
    let tau = 0;
    let air = 0;
    let r = R0;
    let done = false;
    let popped = false;
    let finalR = R0;
    let lastStroke = 0;

    // visuals
    let t = 0;
    let revealT = 0;
    let wobA = 0.03;
    let warn = '';
    let warnT = 0;
    let knotT = -1;
    let revealSfx = false;
    let shown = R0; // displayed radius (eases back after an invalid tap)

    const layout = () => {
      const a = env.area;
      const Rmax = Math.min(a.h * 0.275, a.w * 0.42);
      const N = { x: a.x + a.w / 2, y: a.y + a.h * 0.72 };
      return { a, Rmax, N };
    };

    const step = () => {
      tau += DT;
      air += flow(tau) * DT;
      r = Math.cbrt(R0 ** 3 + K * air);
      const stroke = Math.floor(tau / P + 0.5);
      if (stroke !== lastStroke) {
        lastStroke = stroke;
        wobA = Math.max(wobA, 0.035);
        env.haptic.tick();
      }
      if (r >= rt * POP) pop();
    };

    const simTo = (now: number) => {
      if (!holding) {
        simT = now;
        return;
      }
      let n = 0;
      while (simT + DT * 1000 <= now && n < 4800 && holding) {
        simT += DT * 1000;
        step();
        n++;
      }
    };

    const pop = () => {
      holding = false;
      done = true;
      popped = true;
      finalR = r;
      env.sfx.inflateStop();
      env.sfx.balloonPop();
      env.haptic.heavy();
      const { Rmax, N } = layout();
      const rp = r * Rmax;
      const cy = N.y - rp * 1.26;
      env.fx.shake(16);
      env.fx.flash('#ffffff', 0.55);
      env.fx.burst(N.x, cy, { n: 34, kind: 'confetti', colors: [PAL.pink, PAL.blush, shade(PAL.pink, -0.2)], speed: 900, gravity: 1100, size: 13, life: 1.2 });
      env.fx.burst(N.x, cy, { n: 12, kind: 'puff', colors: ['#FFFFFF'], speed: 260, size: 18, life: 0.7 });
      env.fx.ring(N.x, cy, PAL.ink, rp * 0.5, rp * 1.6, 0.35, 6);
      env.fx.label(N.x, cy, 'POP!', PAL.sun, 54, 1.3);
      env.finish({ score: 0, detail: 'POP!' });
    };

    const warnMsg = (m: string) => {
      warn = m;
      warnT = 1.9;
      env.sfx.back();
      env.haptic.warning();
    };

    /** Balloon outline with its neck at (nx, ny), half-width rp. Appends to `into` when given. */
    const shapeOf = (nx: number, ny: number, rp: number, sx = 1, sy = 1, tilt = 0, into?: Path2D) => {
      const p = into ?? new Path2D();
      const rx = rp * sx;
      const ry = rp * 1.12 * sy;
      const cy = ny - ry - rp * 0.14;
      const nw = Math.min(rp * 0.08, 5);
      const tx = tilt * rp; // lean the top sideways (droopy deflated balloon)
      p.moveTo(nx + tx, cy - ry);
      p.bezierCurveTo(nx + tx + rx * 0.56, cy - ry, nx + tx * 0.5 + rx, cy - ry * 0.56, nx + tx * 0.5 + rx, cy);
      p.bezierCurveTo(nx + rx, cy + ry * 0.64, nx + rx * 0.46, cy + ry * 1.0, nx + nw, ny);
      p.lineTo(nx - nw, ny);
      p.bezierCurveTo(nx - rx * 0.46, cy + ry * 1.0, nx - rx, cy + ry * 0.64, nx + tx * 0.5 - rx, cy);
      p.bezierCurveTo(nx + tx * 0.5 - rx, cy - ry * 0.56, nx + tx - rx * 0.56, cy - ry, nx + tx, cy - ry);
      p.closePath();
      return p;
    };
    const stickerPath = (g: CanvasRenderingContext2D, p: Path2D, fill: string, drop = 5) => {
      g.save();
      g.lineJoin = 'round';
      g.translate(0, drop);
      g.fillStyle = SHADOW;
      g.fill(p);
      g.lineWidth = 3.5;
      g.strokeStyle = SHADOW;
      g.stroke(p);
      g.restore();
      g.fillStyle = fill;
      g.fill(p);
      g.save();
      g.lineJoin = 'round';
      g.lineWidth = 3.5;
      g.strokeStyle = PAL.ink;
      g.stroke(p);
      g.restore();
    };

    const drawPump = (g: CanvasRenderingContext2D, L: ReturnType<typeof layout>) => {
      const { a, N } = L;
      const W = clamp(a.w * 0.11, 34, 50);
      const top = N.y + 12;
      const bh = clamp(a.h * 0.15, 54, 110);
      const push = holding ? (1 - Math.cos((TAU * tau) / P)) / 2 : done ? 0 : 0.08 + Math.sin(t * 2.5) * 0.04;
      const rod = bh * 0.55 * (1 - push * 0.8);
      // rod + handle
      sticker(g, () => rrPath(g, N.x - 5, top + bh - 6, 10, rod + 10, 4), PAL.gray, { lw: 3, drop: 3 });
      sticker(g, () => rrPath(g, N.x - W * 0.85, top + bh + rod, W * 1.7, 16, 8), PAL.violet, { drop: 4 });
      g.fillStyle = alpha('#FFFFFF', 0.45);
      rrPath(g, N.x - W * 0.7, top + bh + rod + 3, W * 0.9, 4, 2);
      g.fill();
      // barrel
      sticker(g, () => rrPath(g, N.x - W / 2, top, W, bh, 10), PAL.sky, { drop: 4 });
      g.fillStyle = alpha('#FFFFFF', 0.85);
      rrPath(g, N.x - W / 2 + 6, top + 10, 6, bh - 24, 3);
      g.fill();
      g.fillStyle = PAL.white;
      rrPath(g, N.x - W / 2 + 2, top + bh * 0.42, W - 4, 9, 2);
      g.fill();
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2;
      g.stroke();
      // nozzle
      sticker(
        g,
        () => {
          g.beginPath();
          g.moveTo(N.x - W * 0.32, top + 2);
          g.lineTo(N.x - 5, N.y - 2);
          g.lineTo(N.x + 5, N.y - 2);
          g.lineTo(N.x + W * 0.32, top + 2);
          g.closePath();
        },
        PAL.sun,
        { lw: 3, drop: 0 },
      );
    };

    const run = {
      start() {
        env.hint('Hold to pump · let go to tie');
      },
      update(dt: number) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        simTo(performance.now());
        if (holding) env.sfx.inflateLevel(r / rt);
        wobA *= Math.exp(-(done ? 5 : 3.2) * dt);
        shown = done || holding ? r : lerp(shown, r, 1 - Math.exp(-dt * 8));
        if (holding) shown = r;
        if (done) {
          revealT += dt;
          if (!popped && !revealSfx && revealT > 0.32) {
            revealSfx = true;
            env.sfx.reveal();
          }
        }
        if (knotT >= 0) knotT += dt;
      },
      down() {
        if (done || holding) return;
        holding = true;
        simT = performance.now();
        tau = 0;
        air = 0;
        r = R0;
        lastStroke = 0;
        env.sfx.inflateStart();
      },
      up() {
        if (!holding || done) return;
        simTo(performance.now());
        if (done) return;
        holding = false;
        env.sfx.inflateStop();
        if (tau < 0.18) {
          tau = 0;
          air = 0;
          r = R0;
          warnMsg('Hold to pump it up');
          return;
        }
        done = true;
        finalR = r;
        knotT = 0;
        wobA = 0.07;
        env.sfx.squeak();
        env.haptic.thud();
        const e = finalR / rt - 1;
        const score = clamp(100 - 400 * Math.abs(e), 0, 100);
        const pct = Math.abs(e * 100);
        const detail = pct < 0.25 ? 'perfect size' : `${pct.toFixed(1)}% too ${e > 0 ? 'big' : 'small'}`;
        env.finish({ score, detail });
      },
      draw(g: CanvasRenderingContext2D) {
        const L = layout();
        const { Rmax, N } = L;
        const rT = rt * Rmax;

        drawPump(g, L);

        // target outline (marching dashes)
        g.save();
        const outline = shapeOf(N.x, N.y, rT);
        g.fillStyle = alpha(PAL.pink, 0.07);
        g.fill(outline);
        g.setLineDash([11, 9]);
        g.lineDashOffset = done ? 0 : -t * 18;
        g.lineWidth = 3;
        g.lineCap = 'round';
        const over = !done && r > rt;
        g.strokeStyle = over ? PAL.tomato : alpha(PAL.ink, 0.7);
        g.stroke(outline);
        g.restore();

        const rr = (popped ? finalR : shown) * Rmax;
        if (!popped) {
          // stress jitter beyond the outline
          const stress = clamp((r / rt - 1.03) / 0.09, 0, 1) * (holding ? 1 : 0);
          const jx = stress ? (Math.random() - 0.5) * 3 * stress : 0;
          const w = wobA * Math.sin(t * 15);
          const droop = clamp((0.42 - rr / Rmax) / 0.2, 0, 1) * 0.35 * lean;
          const sx = 1 + w;
          const sy = 1 - w * 0.8;
          const nx = N.x + jx;
          const fill = shade(PAL.pink, clamp((r / rt - 0.85) * 0.5, 0, 0.16));
          const body = shapeOf(nx, N.y, rr, sx, sy, droop);
          stickerPath(g, body, fill);
          // shine
          const ry = rr * 1.12 * sy;
          const cy = N.y - ry - rr * 0.14;
          g.save();
          g.clip(body);
          g.fillStyle = alpha('#FFFFFF', 0.5);
          g.beginPath();
          g.ellipse(nx - rr * 0.42 + droop * rr * 0.5, cy - ry * 0.35, rr * 0.16, ry * 0.26, -0.5, 0, TAU);
          g.fill();
          g.beginPath();
          g.arc(nx - rr * 0.18 + droop * rr * 0.5, cy - ry * 0.66, rr * 0.05, 0, TAU);
          g.fill();
          // inner rim shade, lower right
          g.save();
          g.translate(-rr * 0.07, -rr * 0.08);
          g.strokeStyle = 'rgba(214,72,140,0.28)';
          g.lineWidth = rr * 0.22;
          g.stroke(body);
          g.restore();
          // wrinkles while deflated
          const wr = clamp((0.5 - rr / Rmax) / 0.25, 0, 1);
          if (wr > 0) {
            g.strokeStyle = alpha(PAL.ink, 0.35 * wr);
            g.lineWidth = 2;
            g.lineCap = 'round';
            for (let i = 0; i < 3; i++) {
              const yy = cy + ry * (0.15 + i * 0.22);
              g.beginPath();
              g.moveTo(nx - rr * 0.35, yy);
              g.quadraticCurveTo(nx, yy + rr * 0.12, nx + rr * 0.3, yy - rr * 0.05);
              g.stroke();
            }
          }
          g.restore();
          // knot + string once tied
          if (knotT >= 0) {
            const k = easeOutBack(clamp(knotT / 0.25, 0, 1), 2.5);
            g.save();
            g.translate(N.x, N.y);
            g.scale(k, k);
            sticker(
              g,
              () => {
                g.beginPath();
                g.moveTo(-4, -2);
                g.lineTo(4, -2);
                g.lineTo(8, 9);
                g.quadraticCurveTo(0, 6, -8, 9);
                g.closePath();
              },
              shade(PAL.pink, -0.08),
              { lw: 3, drop: 2 },
            );
            g.restore();
          }
        } else {
          // the sad shredded remnant on the nozzle
          const k = easeOutBack(clamp(revealT / 0.3, 0, 1), 2);
          g.save();
          g.translate(N.x, N.y);
          g.scale(k, k);
          sticker(
            g,
            () => {
              g.beginPath();
              g.moveTo(-5, 0);
              g.lineTo(-14, -12);
              g.lineTo(-7, -14);
              g.lineTo(-9, -24);
              g.lineTo(-1, -17);
              g.lineTo(3, -27);
              g.lineTo(6, -15);
              g.lineTo(15, -19);
              g.lineTo(9, -6);
              g.lineTo(5, 0);
              g.closePath();
            },
            PAL.pink,
            { lw: 3, drop: 3 },
          );
          g.restore();
        }

        // reveal: shade the gap, measure it, label it
        if (done && !popped) {
          const k = easeOutCubic(invLerp(0.3, 0.6, revealT));
          if (k > 0) {
            const e = finalR / rt - 1;
            const col = Math.abs(e) < 0.01 ? PAL.mint : e > 0 ? PAL.tomato : PAL.sky;
            g.save();
            g.globalAlpha = k;
            const gap = shapeOf(N.x, N.y, rT);
            shapeOf(N.x, N.y, rr, 1, 1, 0, gap);
            g.fillStyle = alpha(col, 0.42);
            g.fill(gap, 'evenodd');
            // crisp outline on top again
            g.setLineDash([11, 9]);
            g.lineWidth = 3.5;
            g.strokeStyle = PAL.ink;
            g.stroke(shapeOf(N.x, N.y, rT));
            g.setLineDash([]);
            // measuring arrow on the right side
            const cyT = N.y - rT * 1.12 - rT * 0.14;
            const cyB = N.y - rr * 1.12 - rr * 0.14;
            const yy = (cyT + cyB) / 2;
            const x0 = N.x + rT;
            const x1 = N.x + rr;
            if (Math.abs(x1 - x0) > 7) {
              g.strokeStyle = PAL.ink;
              g.fillStyle = PAL.ink;
              g.lineWidth = 2.5;
              g.beginPath();
              g.moveTo(x0, yy);
              g.lineTo(x1, yy);
              g.stroke();
              for (const [x, d] of [
                [x0, Math.sign(x0 - x1)],
                [x1, Math.sign(x1 - x0)],
              ] as const) {
                g.beginPath();
                g.moveTo(x, yy);
                g.lineTo(x - d * 7, yy - 5);
                g.lineTo(x - d * 7, yy + 5);
                g.closePath();
                g.fill();
              }
            }
            g.restore();
            // label above the higher of the two tops
            const kl = easeOutBack(invLerp(0.45, 0.75, revealT), 2.2);
            if (kl > 0.01) {
              const topY = N.y - Math.max(rT, rr) * (2.24 + 0.14) - 30;
              const ly = Math.max(L.a.y + 22, topY);
              const pct = Math.abs(e * 100);
              const lab = pct < 0.25 ? 'Perfect size!' : `${pct.toFixed(1)}% too ${e > 0 ? 'big' : 'small'}`;
              const fill = pct < 1 ? PAL.mint : pct < 3 ? PAL.sun : pct < 6 ? '#FFD9A8' : PAL.white;
              g.save();
              g.translate(N.x, ly);
              g.scale(kl, kl);
              g.font = `700 20px 'Fredoka', ui-rounded, system-ui, sans-serif`;
              const w = g.measureText(lab).width + 24;
              sticker(g, () => rrPath(g, -w / 2, -16, w, 32, 16), fill, { lw: 3, drop: 4 });
              text(g, lab, 0, 1, { size: 20, weight: 700 });
              g.restore();
            }
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, N.x, L.a.y + 18, { size: 20, weight: 600, color: PAL.tomato, outline: 4, outlineColor: PAL.paper });
          g.restore();
        }
      },
      dispose() {
        env.sfx.inflateStop();
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Test hooks: predict(holdMs) → radius / target radius (≥ 1.12 means it pops). */
        dbg: {
          rt,
          predict(holdMs: number) {
            let tu = 0;
            let ai = 0;
            let rr = R0;
            const n = Math.floor(holdMs / 1000 / DT);
            for (let i = 0; i < n; i++) {
              tu += DT;
              ai += flow(tu) * DT;
              rr = Math.cbrt(R0 ** 3 + K * ai);
              if (rr >= rt * POP) break;
            }
            return rr / rt;
          },
        },
      });
    }
    return run;
  },
};

