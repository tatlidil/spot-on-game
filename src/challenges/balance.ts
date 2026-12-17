// Find the balance point: an uneven object (ruler with coins, hammer, broom, plank with toy blocks) rests on two
// stands. Tap (and release) where you think it balances. Reveal: a fulcrum rises at your spot, the stands drop away
// and the object rocks on it: it settles level if you found the centre of mass, or tips toward the heavy side by an
// angle proportional to the miss (rocking on a rounded fingertip: θ = offset / R). The true balance point appears.

import type { ChallengeDef, ChallengeEnv, ChallengeRun } from '../core/types.ts';
import { PAL, alpha, clamp, dashed, easeOutBack, easeOutCubic, invLerp, lerp, polyPath, rrPath, shade, sticker, stickerCircle, stickerRect, text } from '../core/draw.ts';

type Kind = 'ruler' | 'hammer' | 'broom' | 'plank';
interface Part {
  u0: number;
  u1: number;
  m: number;
  /** centroid within [u0,u1] as a fraction (0.5 = uniform) */
  c?: number;
}
interface Block {
  u: number;
  s: number; // side as fraction of L
  color: string;
  letter: string;
}

/** |tap − COM| / length → score. 1% ≈ 95, 3% ≈ 85, 8% ≈ 60. */
const KNOTS: [number, number][] = [
  [0, 100],
  [0.01, 95],
  [0.03, 85],
  [0.08, 60],
  [0.15, 30],
  [0.3, 0],
];
function scoreOf(e: number) {
  for (let i = 1; i < KNOTS.length; i++) {
    const [x0, y0] = KNOTS[i - 1];
    const [x1, y1] = KNOTS[i];
    if (e <= x1) return lerp(y0, y1, (e - x0) / (x1 - x0));
  }
  return 0;
}

const NOUN: Record<Kind, string> = { ruler: 'ruler', hammer: 'hammer', broom: 'broom', plank: 'plank' };

export const balance: ChallengeDef = {
  id: 'balance',
  title: 'Balance Point',
  prompt: 'Find the balance point',
  emoji: '⚖️',
  color: PAL.lime,
  revealMs: 2100,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const lv = clamp(env.level, 0, 5);
    const pool: Kind[] = lv <= 0 ? ['ruler', 'hammer', 'broom'] : lv >= 3 ? ['plank', 'broom', 'hammer', 'plank'] : ['ruler', 'hammer', 'broom', 'plank'];
    const kind = rng.pick(pool);
    const flip = rng.next() < 0.5; // mirror: heavy side on the left
    const parts: Part[] = [];
    let blocks: Block[] = [];
    let coins = 0;
    let coinU = 0;
    const coinJit: number[] = [];
    let supports: number[] = [0.1, 0.9];

    if (kind === 'ruler') {
      coins = rng.int(4, 7) + Math.min(2, lv);
      coinU = rng.range(0.08, 0.2);
      parts.push({ u0: 0, u1: 1, m: 1 }, { u0: coinU - 0.04, u1: coinU + 0.04, m: coins * 0.22 });
      for (let i = 0; i < coins; i++) coinJit.push(rng.range(-1.5, 1.5));
      supports = [0.1, 0.9];
    } else if (kind === 'hammer') {
      const mh = rng.range(1.5, 2.6);
      parts.push({ u0: 0, u1: 0.87, m: 1 }, { u0: 0.86, u1: 1, m: mh });
      supports = [0.1, 0.7];
    } else if (kind === 'broom') {
      const mb = rng.range(0.9, 1.7);
      parts.push({ u0: 0, u1: 0.66, m: 1 }, { u0: 0.64, u1: 0.7, m: 0.15 }, { u0: 0.68, u1: 1, m: mb, c: 0.557 });
      supports = [0.1, 0.58];
    } else {
      const nb = lv >= 3 ? 3 : 2;
      const colors = rng.shuffle([PAL.coral, PAL.sky, PAL.sun, PAL.mint, PAL.violet, PAL.pink]);
      const letters = rng.shuffle(['A', 'B', 'C', 'D', 'E', 'S']);
      for (let tries = 0; tries < 30; tries++) {
        blocks = [];
        for (let i = 0; i < nb; i++) {
          const s = rng.range(0.075, 0.16);
          let u = 0;
          for (let k = 0; k < 20; k++) {
            u = rng.range(0.06 + s / 2, 0.94 - s / 2);
            if (blocks.every((b) => Math.abs(b.u - u) > (b.s + s) / 2 + 0.03)) break;
          }
          blocks.push({ u, s, color: colors[i], letter: letters[i] });
        }
        const ps: Part[] = [{ u0: 0, u1: 1, m: 1 }, ...blocks.map((b) => ({ u0: b.u - b.s / 2, u1: b.u + b.s / 2, m: Math.pow(b.s / 0.1, 2) * 0.45 }))];
        const com = comOf(ps);
        if (Math.abs(com - 0.5) > 0.07 && com > 0.15 && com < 0.85) break;
      }
      parts.push({ u0: 0, u1: 1, m: 1 }, ...blocks.map((b) => ({ u0: b.u - b.s / 2, u1: b.u + b.s / 2, m: Math.pow(b.s / 0.1, 2) * 0.45 })));
      supports = [0.04, 0.96];
    }
    // mirror everything when flipped (plank stays as rolled)
    const mir = (u: number) => (flip && kind !== 'plank' ? 1 - u : u);
    const comRaw = comOf(parts);
    const com = mir(comRaw);
    supports = supports.map(mir).sort((a, b) => a - b);

    let t = 0;
    let phase: 'intro' | 'aim' | 'done' = 'intro';
    let rt = 0; // reveal time
    let aiming = false;
    let aimU = 0.5;
    let tapU = 0.5;
    let err = 0;
    let score = 0;
    let theta = 0;
    let omega = 0;
    let physOn = false;
    let thudded = false;
    let snapped = false;
    let comShown = false;
    let settledFx = false;
    let warn = '';
    let warnT = 0;

    // ── layout ──
    const lay = () => {
      const A = env.area;
      const L = Math.min(A.w * 0.84, 430);
      const T = clamp(L * 0.06, 14, 24);
      const cx = A.x + A.w / 2;
      const y0 = A.y + A.h * 0.45;
      const yt = y0 + clamp(A.h * 0.17, 64, 100);
      return { A, L, T, cx, y0, yt };
    };
    const xOf = (u: number, l: ReturnType<typeof lay>) => l.cx + (u - 0.5) * l.L;
    /** Bottom of the object (below the contact line) at u, in px. */
    const bottomAt = (u: number, T: number) => {
      const v = flip && kind !== 'plank' ? 1 - u : u;
      if (kind === 'hammer' && v > 0.86) return T * 1.15;
      if (kind === 'broom' && v > 0.68) return T * 0.35;
      return 0;
    };

    const tipWorld = (l: ReturnType<typeof lay>) => ({ x: xOf(tapU, l), y: l.y0 + bottomAt(tapU, l.T) });
    /** Rocking geometry: θ_eq = d / R. */
    const thetaEq = (l: ReturnType<typeof lay>) => {
      const d = (com - tapU) * l.L;
      return d / (0.21 * l.L);
    };
    const thetaLim = (l: ReturnType<typeof lay>, sign: number) => {
      const H = l.yt - tipWorld(l).y;
      const D = (sign > 0 ? 1 - tapU : tapU) * l.L;
      return Math.min(0.62, Math.asin(clamp(H / Math.max(D, 1), 0, 1)));
    };

    const commit = () => {
      tapU = clamp(aimU, 0.005, 0.995);
      err = Math.abs(tapU - com);
      score = clamp(scoreOf(err), 0, 100);
      phase = 'done';
      rt = 0;
      env.sfx.tap();
      env.haptic.tick();
      env.hint('Moment of truth…');
      const pct = (err * 100).toFixed(1);
      env.finish({ score, detail: err < 0.004 ? 'Perfectly balanced!' : `${pct}% of its length off` });
    };

    // ── drawing the object in local coords (origin = centre of the contact line, +y down) ──
    const drawObject = (g: CanvasRenderingContext2D, l: ReturnType<typeof lay>) => {
      const { L, T } = l;
      const X = (u: number) => (u - 0.5) * L;
      g.save();
      if (flip && kind !== 'plank') g.scale(-1, 1);
      if (kind === 'ruler') {
        const h = T * 1.3;
        stickerRect(g, -L / 2, -h, L, h, 5, PAL.lime, { drop: 4 });
        g.save();
        rrPath(g, -L / 2, -h, L, h, 5);
        g.clip();
        g.fillStyle = alpha('#ffffff', 0.25);
        g.fillRect(-L / 2, -h, L, h * 0.28);
        g.strokeStyle = PAL.ink;
        g.lineCap = 'round';
        for (let i = 1; i < 30; i++) {
          const x = X(i / 30);
          const major = i % 5 === 0;
          g.lineWidth = major ? 2.2 : 1.5;
          g.beginPath();
          g.moveTo(x, -h);
          g.lineTo(x, -h + h * (major ? 0.48 : 0.28));
          g.stroke();
        }
        g.restore();
        for (let i = 5; i < 30; i += 5) {
          g.save();
          if (flip) g.scale(-1, 1);
          text(g, String(i), flip ? -X(i / 30) : X(i / 30), -h * 0.24, { size: Math.max(8, h * 0.36), weight: 600, color: PAL.inkSoft });
          g.restore();
        }
        // coin stack
        const cw = Math.max(26, L * 0.085);
        const ch = Math.max(5, T * 0.32);
        const cxu = X(coinU);
        for (let i = 0; i < coins; i++) {
          const y = -h - (i + 1) * ch;
          stickerRect(g, cxu - cw / 2 + coinJit[i], y, cw, ch, ch / 2, i % 2 ? PAL.sun : shade(PAL.sun, -0.06), { lw: 2.2, drop: i === 0 ? 3 : 0 });
        }
        g.save();
        g.globalAlpha = 0.55;
        g.fillStyle = '#fff';
        rrPath(g, cxu - cw / 2 + 4 + coinJit[coins - 1], -h - coins * ch + 1.5, cw * 0.35, 2, 1);
        g.fill();
        g.restore();
      } else if (kind === 'hammer') {
        const hh = T * 1.0;
        // handle
        sticker(g, () => rrPath(g, X(0), -hh, X(0.875) - X(0), hh, hh / 2), PAL.caramel, { drop: 4 });
        g.save();
        rrPath(g, X(0), -hh, X(0.875) - X(0), hh, hh / 2);
        g.clip();
        g.strokeStyle = alpha(PAL.choc, 0.45);
        g.lineWidth = 1.6;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.moveTo(X(0.35 + i * 0.1), -hh * (0.3 + (i % 2) * 0.35));
          g.bezierCurveTo(X(0.42 + i * 0.1), -hh * 0.2, X(0.5 + i * 0.1), -hh * 0.8, X(0.58 + i * 0.1), -hh * (0.4 + (i % 2) * 0.2));
          g.stroke();
        }
        g.restore();
        // rubber grip
        sticker(g, () => rrPath(g, X(0) - 2, -hh - 2, X(0.33) - X(0), hh + 4, (hh + 4) / 2), PAL.tomato, { drop: 0 });
        g.strokeStyle = alpha(PAL.ink, 0.5);
        g.lineWidth = 2;
        for (let i = 1; i < 6; i++) {
          const x = X(0.04 + i * 0.05);
          g.beginPath();
          g.moveTo(x, -hh + 3);
          g.lineTo(x, -3);
          g.stroke();
        }
        // steel head
        const top = -hh - T * 1.3;
        const bot = T * 1.15;
        sticker(
          g,
          () =>
            polyPath(g, [
              { x: X(0.855), y: top + 4 },
              { x: X(0.99), y: top },
              { x: X(1), y: top + 6 },
              { x: X(1), y: bot - 4 },
              { x: X(0.99), y: bot },
              { x: X(0.855), y: bot - 3 },
            ]),
          PAL.gray,
          { drop: 4 },
        );
        g.fillStyle = alpha('#ffffff', 0.45);
        rrPath(g, X(0.875), top + 7, (X(1) - X(0.855)) * 0.22, bot - top - 16, 3);
        g.fill();
        g.fillStyle = alpha(PAL.ink, 0.18);
        rrPath(g, X(0.97), top + 8, (X(1) - X(0.855)) * 0.14, bot - top - 16, 2);
        g.fill();
      } else if (kind === 'broom') {
        const sh = T * 0.75;
        sticker(g, () => rrPath(g, X(0), -sh, X(0.68) - X(0), sh, sh / 2), PAL.choc, { drop: 4 });
        g.fillStyle = alpha('#ffffff', 0.22);
        rrPath(g, X(0.02), -sh + 2, X(0.6) - X(0), sh * 0.3, sh * 0.15);
        g.fill();
        stickerCircle(g, X(0.025), -sh / 2, sh * 0.2, PAL.paper, { lw: 2, drop: 0 });
        // bristles: flat bottom, fanning out
        const bb = T * 0.35;
        const fan = [
          { x: X(0.68), y: -T * 1.05 },
          { x: X(1), y: -T * 2.55 },
          { x: X(1), y: bb },
          { x: X(0.68), y: bb },
        ];
        sticker(g, () => polyPath(g, fan), PAL.sun, { drop: 4 });
        g.save();
        polyPath(g, fan);
        g.clip();
        g.strokeStyle = alpha(PAL.caramel, 0.9);
        g.lineWidth = 2;
        for (let i = 0; i < 9; i++) {
          const k = (i + 0.5) / 9;
          g.beginPath();
          g.moveTo(X(0.7), lerp(-T * 0.95, bb, k));
          g.lineTo(X(1), lerp(-T * 2.5, bb, k));
          g.stroke();
        }
        g.restore();
        stickerRect(g, X(0.645), -T * 1.25, X(0.715) - X(0.645), T * 1.25 + bb + 2, 4, PAL.tomato, { drop: 0, lw: 3 });
      } else {
        const ph = T * 1.05;
        stickerRect(g, -L / 2, -ph, L, ph, 6, PAL.caramel, { drop: 4 });
        g.save();
        rrPath(g, -L / 2, -ph, L, ph, 6);
        g.clip();
        g.strokeStyle = alpha(PAL.choc, 0.4);
        g.lineWidth = 1.6;
        for (let i = 0; i < 3; i++) {
          g.beginPath();
          const yy = -ph * (0.28 + i * 0.22);
          g.moveTo(-L / 2, yy);
          for (let x = -L / 2; x <= L / 2; x += 12) g.lineTo(x, yy + Math.sin(x * 0.045 + i * 2) * 1.6);
          g.stroke();
        }
        g.fillStyle = alpha('#ffffff', 0.2);
        g.fillRect(-L / 2, -ph, L, ph * 0.22);
        g.restore();
        for (const b of blocks) {
          const s = b.s * L;
          const x = X(b.u) - s / 2;
          stickerRect(g, x, -ph - s, s, s, Math.min(8, s * 0.18), b.color, { drop: 0 });
          stickerRect(g, x + s * 0.17, -ph - s * 0.83, s * 0.66, s * 0.66, s * 0.12, shade(b.color, 0.3), { drop: 0, lw: 2 });
          text(g, b.letter, x + s / 2, -ph - s / 2 + 1, { size: s * 0.46, weight: 700, color: b.color, outline: 2 });
        }
      }
      g.restore();
    };

    const drawCOMMarker = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
      stickerCircle(g, x, y, r, PAL.white, { lw: 3, drop: 3 });
      g.fillStyle = PAL.ink;
      g.beginPath();
      g.moveTo(x, y);
      g.arc(x, y, r, -Math.PI / 2, 0);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(x, y);
      g.arc(x, y, r, Math.PI / 2, Math.PI);
      g.closePath();
      g.fill();
    };

    const drawFulcrum = (g: CanvasRenderingContext2D, x: number, tipY: number, yt: number, k: number, ghost = false) => {
      const h = yt - tipY;
      const w = clamp(h * 0.62, 36, 60);
      const off = (1 - k) * (h + 12);
      const tri = () => {
        g.beginPath();
        g.moveTo(x, tipY + off);
        g.lineTo(x + w / 2, yt + 6 + off);
        g.lineTo(x - w / 2, yt + 6 + off);
        g.closePath();
      };
      if (ghost) {
        g.save();
        tri();
        g.fillStyle = alpha(PAL.lime, 0.28);
        g.fill();
        g.setLineDash([6, 5]);
        g.lineWidth = 2.5;
        g.lineJoin = 'round';
        g.strokeStyle = alpha(PAL.ink, 0.6);
        g.stroke();
        g.restore();
        return;
      }
      g.save();
      g.beginPath();
      g.rect(x - w, tipY - 10, w * 2, yt - tipY + 12);
      g.clip();
      sticker(g, tri, PAL.lime, { drop: 0 });
      g.globalAlpha = 0.35;
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(x - 3, tipY + off + 12);
      g.lineTo(x - w * 0.3, yt + off - 2);
      g.lineTo(x - w * 0.18, yt + off - 2);
      g.closePath();
      g.fill();
      g.restore();
    };

    const run: ChallengeRun = {
      prompt: 'Where does it balance?',
      start() {
        phase = 'aim';
        env.hint('Tap where it balances');
      },
      update(dt) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (phase !== 'done') return;
        rt += dt;
        const l = lay();
        if (!snapped && rt >= 0.36) {
          snapped = true;
          env.sfx.snap();
          env.haptic.thud();
          const tp = tipWorld(l);
          env.fx.ring(tp.x, tp.y, PAL.ink, 4, 26, 0.35, 3);
        }
        if (!physOn && rt >= 0.5) {
          physOn = true;
          env.sfx.whoosh();
          // a tiny nudge so even a perfect balance wobbles before settling
          omega = 0.32 * (com >= tapU ? 1 : -1);
        }
        if (physOn) {
          const eq = thetaEq(l);
          const w = 5.4;
          const zeta = 0.16;
          const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
          const h = dt / steps;
          for (let i = 0; i < steps; i++) {
            omega += (-w * w * (theta - eq) - 2 * zeta * w * omega) * h;
            theta += omega * h;
            const s = Math.sign(theta) || 1;
            const lim = thetaLim(l, s);
            if (Math.abs(theta) > lim) {
              theta = lim * s;
              if (Math.abs(omega) > 0.35) {
                if (!thudded) {
                  thudded = true;
                  env.sfx.thud(clamp(Math.abs(omega) / 2.5, 0.3, 1));
                  env.haptic.heavy();
                  env.fx.shake(6);
                  const tp = tipWorld(l);
                  const D = (s > 0 ? 1 - tapU : tapU) * l.L;
                  env.fx.burst(tp.x + s * D * Math.cos(lim), l.yt - 2, { n: 12, kind: 'puff', colors: [PAL.paperDeep, PAL.dots, '#fff'], speed: 140, size: 10 });
                } else env.haptic.tick();
              }
              omega = -omega * 0.3;
            }
          }
        }
        if (!comShown && rt >= 1.05) {
          comShown = true;
          env.sfx.pop();
          env.sfx.reveal();
        }
        if (!settledFx && rt >= 1.25) {
          settledFx = true;
          if (err < 0.012) {
            const tp = tipWorld(l);
            env.fx.sparkle(tp.x, tp.y - 20, err < 0.005 ? 36 : 18);
            env.haptic.success();
          }
        }
      },
      down(p) {
        if (phase !== 'aim') return;
        const l = lay();
        const inX = p.x > xOf(0, l) - 24 && p.x < xOf(1, l) + 24;
        const inY = p.y > l.y0 - l.T * 5 - 50 && p.y < l.yt + 40;
        if (!inX || !inY) {
          warn = `Tap on the ${NOUN[kind]}`;
          warnT = 1.6;
          env.sfx.back();
          env.haptic.warning();
          return;
        }
        aiming = true;
        aimU = clamp((p.x - l.cx) / l.L + 0.5, 0, 1);
        env.haptic.tick();
      },
      move(p) {
        if (!aiming || phase !== 'aim') return;
        const l = lay();
        aimU = clamp((p.x - l.cx) / l.L + 0.5, 0, 1);
      },
      up(p) {
        if (!aiming || phase !== 'aim') return;
        aiming = false;
        const l = lay();
        aimU = clamp((p.x - l.cx) / l.L + 0.5, 0, 1);
        commit();
      },
      draw(g) {
        const l = lay();
        const A = l.A;
        const done = phase === 'done';
        const tp = tipWorld(l);

        // fulcrum (behind the table)
        if (done) drawFulcrum(g, tp.x, tp.y, l.yt, easeOutBack(clamp(rt / 0.36, 0, 1), 1.1));
        else if (aiming) drawFulcrum(g, xOf(aimU, l), l.y0 + bottomAt(aimU, l.T), l.yt, 1, true);

        // table
        const tx = A.x - 20,
          tw = A.w + 40;
        g.save();
        g.fillStyle = 'rgba(42,31,61,0.10)';
        g.fillRect(tx, l.yt + 22, tw, 6);
        g.restore();
        sticker(g, () => rrPath(g, tx, l.yt, tw, 22, 6), PAL.choc, { drop: 0 });
        g.fillStyle = alpha('#ffffff', 0.18);
        g.fillRect(tx + 6, l.yt + 4, tw - 12, 4);

        // stands: drop away once the fulcrum touches
        const sk = done ? easeOutCubic(invLerp(0.38, 0.75, rt)) : 0;
        if (sk < 1) {
          supports.forEach((u, i) => {
            const x = xOf(u, l);
            const topY = l.y0 + bottomAt(u, l.T);
            const h = l.yt - topY;
            const w = clamp(l.L * 0.07, 22, 34);
            g.save();
            g.globalAlpha = 1 - sk;
            g.translate(x + (i ? 1 : -1) * sk * 40, topY + sk * h * 0.9);
            g.rotate((i ? 1 : -1) * sk * 0.5);
            const hh = h / 2;
            stickerRect(g, -w / 2, 0, w, hh, 5, PAL.sky, { drop: 0, lw: 3 });
            stickerRect(g, -w / 2 - 3, hh, w + 6, h - hh, 5, shade(PAL.sky, -0.12), { drop: 0, lw: 3 });
            g.fillStyle = alpha('#ffffff', 0.35);
            rrPath(g, -w / 2 + 4, 4, 4, hh - 8, 2);
            g.fill();
            rrPath(g, -w / 2 + 1, hh + 4, 4, h - hh - 8, 2);
            g.fill();
            g.restore();
          });
        }

        // the object (rotating about the fingertip once revealed)
        g.save();
        if (done) {
          g.translate(tp.x, tp.y);
          g.rotate(theta);
          g.translate(l.cx - tp.x, l.y0 - tp.y);
        } else {
          g.translate(l.cx, l.y0);
          // gentle idle breathing before the tap
          if (phase === 'intro') g.translate(0, Math.sin(t * 2) * 0.6);
        }
        drawObject(g, l);
        // true balance point (on the object, rotates with it)
        if (done) {
          const ck = easeOutBack(invLerp(1.05, 1.35, rt), 2);
          if (ck > 0) {
            const x = (com - 0.5) * l.L;
            const y = kind === 'plank' ? -l.T * 0.52 : kind === 'ruler' ? -l.T * 0.65 : kind === 'broom' ? -l.T * 0.375 : -l.T * 0.5;
            g.save();
            g.translate(x, y);
            g.scale(ck, ck);
            drawCOMMarker(g, 0, 0, clamp(l.T * 0.55, 9, 13));
            g.restore();
          }
        }
        g.restore();


        // gap bracket on the table front: your spot vs the true balance point (gravity line)
        if (done) {
          const k = invLerp(1.2, 1.6, rt);
          if (k > 0) {
            // world position of the COM marker: rotate (dx, dy) about the tip
            const dx = (com - tapU) * l.L;
            const dy = -l.T * 0.5 - bottomAt(tapU, l.T);
            const cxW = tp.x + dx * Math.cos(theta) - dy * Math.sin(theta);
            const cyW = tp.y + dx * Math.sin(theta) + dy * Math.cos(theta);
            g.save();
            g.globalAlpha = k;
            dashed(g, cxW, cyW + 12, cxW, l.yt - 2, PAL.ink, 2, 5);
            const by = l.yt + 46;
            const x1 = tp.x,
              x2 = cxW;
            if (Math.abs(x2 - x1) > 10) {
              g.strokeStyle = PAL.ink;
              g.lineWidth = 2.5;
              g.lineCap = 'round';
              g.beginPath();
              g.moveTo(x1, by - 8);
              g.lineTo(x1, by + 8);
              g.moveTo(x2, by - 8);
              g.lineTo(x2, by + 8);
              g.moveTo(x1, by);
              g.lineTo(x2, by);
              g.stroke();
            }
            const label = err < 0.004 ? 'Spot on!' : `${(err * 100).toFixed(1)}% off`;
            const lx = clamp((x1 + x2) / 2, A.x + 60, A.x + A.w - 60);
            text(g, label, lx, by + 24, { size: 20, weight: 700, color: err < 0.012 ? PAL.mint : err < 0.05 ? PAL.sun : PAL.coral, outline: 3, drop: 2 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, l.cx, A.y + A.h * 0.16, { size: 20, weight: 600, color: PAL.tomato });
          g.restore();
        }
      },
      dispose() {},
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        debug: () => {
          const l = lay();
          return { kind, flip, com, phase, cx: l.cx, L: l.L, y0: l.y0, yt: l.yt, theta, tapU };
        },
      });
    }
    return run;
  },
};

function comOf(parts: Part[]) {
  let m = 0,
    mu = 0;
  for (const p of parts) {
    m += p.m;
    mu += p.m * (p.u0 + (p.u1 - p.u0) * (p.c ?? 0.5));
  }
  return mu / m;
}

