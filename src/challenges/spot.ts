// Where Was It? A little sticker (ladybug, star, coin, button) flashes somewhere on a board for about a second, a
// cardboard sheet wipes across, and the player taps where it was. Score = distance (normalised to a 390-wide screen).
// Reveal: the target pops back, a dashed ruler runs from the tap to it, distance in real millimetres.

import type { ChallengeDef, ChallengeEnv, ChallengeRun, Pt } from '../core/types.ts';
import {
  PAL,
  alpha,
  circlePath,
  clamp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  invLerp,
  lerp,
  rrPath,
  shade,
  shine,
  sticker,
  stickerCircle,
  stickerRect,
  text,
} from '../core/draw.ts';
import { star } from '../core/fx.ts';

type Kind = 'ladybug' | 'star' | 'coin' | 'button';
const KINDS: { kind: Kind; noun: string }[] = [
  { kind: 'ladybug', noun: 'ladybug' },
  { kind: 'star', noun: 'star' },
  { kind: 'coin', noun: 'coin' },
  { kind: 'button', noun: 'button' },
];

/** iPhone: 163 CSS px per inch. */
const MM_PER_PX = 25.4 / 163;

// distance (px on a 390-wide screen) → score
const CURVE: [number, number][] = [
  [0, 100],
  [4, 99],
  [15, 90],
  [40, 70],
  [80, 40],
  [120, 14],
  [170, 0],
];

/** d = tap distance in CSS px, areaW = play area width. 15 px ≈ 90, 40 px ≈ 70, 120 px ≈ 14 (on 390 wide). */
export function spotScore(d: number, areaW = 390): number {
  const x = d * (390 / Math.max(200, areaW));
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i];
    if (x <= x1) {
      const [x0, y0] = CURVE[i - 1];
      return lerp(y0, y1, (x - x0) / (x1 - x0));
    }
  }
  return 0;
}

export function distLabel(dPx: number): string {
  const mm = dPx * MM_PER_PX;
  return mm < 10 ? `${mm.toFixed(1)} mm` : `${(mm / 10).toFixed(1)} cm`;
}

const fract = (x: number) => x - Math.floor(x);

function drawTarget(g: CanvasRenderingContext2D, kind: Kind, x: number, y: number, r: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  switch (kind) {
    case 'ladybug': {
      // head + antennae behind the shell
      g.save();
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2.5;
      g.lineCap = 'round';
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * r * 0.2, -r * 1.05);
        g.quadraticCurveTo(s * r * 0.35, -r * 1.45, s * r * 0.62, -r * 1.42);
        g.stroke();
      }
      g.restore();
      stickerCircle(g, 0, -r * 0.78, r * 0.5, PAL.ink, { lw: 0, drop: 3 });
      g.fillStyle = '#fff';
      for (const s of [-1, 1]) {
        circlePath(g, s * r * 0.2, -r * 0.92, r * 0.1);
        g.fill();
      }
      stickerCircle(g, 0, 0, r, PAL.tomato, { lw: 3, drop: 3 });
      g.save();
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(0, -r * 0.98);
      g.lineTo(0, r * 0.98);
      g.stroke();
      g.fillStyle = PAL.ink;
      for (const [sx, sy, sr] of [
        [0.45, -0.3, 0.2],
        [0.42, 0.38, 0.18],
        [0.18, 0.05, 0.13],
      ]) {
        for (const s of [-1, 1]) {
          circlePath(g, s * r * sx, r * sy, r * sr);
          g.fill();
        }
      }
      g.restore();
      shine(g, 0, 0, r, 0.5);
      break;
    }
    case 'star': {
      sticker(g, () => star(g, 0, 0, r * 1.25, r * 0.6), PAL.sun, { lw: 3, drop: 3 });
      g.fillStyle = PAL.ink;
      for (const s of [-1, 1]) {
        circlePath(g, s * r * 0.24, -r * 0.05, r * 0.1);
        g.fill();
      }
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2;
      g.lineCap = 'round';
      g.beginPath();
      g.arc(0, r * 0.12, r * 0.18, 0.2, Math.PI - 0.2);
      g.stroke();
      g.fillStyle = alpha(PAL.coral, 0.5);
      for (const s of [-1, 1]) {
        circlePath(g, s * r * 0.45, r * 0.15, r * 0.1);
        g.fill();
      }
      break;
    }
    case 'coin': {
      stickerCircle(g, 0, 0, r, PAL.sun, { lw: 3, drop: 3 });
      g.strokeStyle = shade(PAL.sun, -0.22);
      g.lineWidth = Math.max(2, r * 0.1);
      circlePath(g, 0, 0, r * 0.72);
      g.stroke();
      g.fillStyle = shade(PAL.sun, -0.18);
      star(g, 0, r * 0.03, r * 0.42, r * 0.2);
      g.fill();
      shine(g, 0, 0, r, 0.6);
      break;
    }
    case 'button': {
      stickerCircle(g, 0, 0, r, PAL.sky, { lw: 3, drop: 3 });
      g.strokeStyle = shade(PAL.sky, -0.25);
      g.lineWidth = Math.max(2, r * 0.1);
      circlePath(g, 0, 0, r * 0.7);
      g.stroke();
      g.fillStyle = PAL.ink;
      for (const [hx, hy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        circlePath(g, hx * r * 0.22, hy * r * 0.22, r * 0.11);
        g.fill();
      }
      shine(g, 0, 0, r, 0.55);
      break;
    }
  }
  g.restore();
}

export const spot: ChallengeDef = {
  id: 'spot',
  title: 'Where Was It?',
  prompt: 'Where was it?',
  emoji: '📍',
  color: PAL.tomato,
  revealMs: 1400,
  create(env: ChallengeEnv) {
    const L = clamp(Math.round(env.level), 0, 5);
    const { kind, noun } = env.rng.pick(KINDS);
    const u = env.rng.range(0.12, 0.88);
    const v = env.rng.range(0.1, 0.9);
    const rot = kind === 'ladybug' ? env.rng.range(-0.7, 0.7) : env.rng.range(-0.25, 0.25);
    const flashT = [1.3, 1.0, 1.0, 0.85, 0.8, 0.7][L];
    const sizeK = L >= 3 ? 0.85 : 1;

    type Phase = 'ready' | 'pre' | 'flash' | 'wipe' | 'tap' | 'aim' | 'done';
    let phase: Phase = 'ready';
    let ph = 0;
    let clock = 0;
    let started = false;
    let aim: Pt = { x: 0, y: 0 };
    let tap: Pt = { x: 0, y: 0 };
    let d = 0;
    let warn = '';
    let warnT = 0;
    let finished = false;

    const board = () => {
      const a = env.area;
      const bw = a.w - 24;
      const bh = Math.min(a.h - 16, bw * 1.55);
      const x = a.x + 12;
      const y = a.y + (a.h - bh) / 2;
      const fw = 12;
      return { x, y, w: bw, h: bh, ix: x + fw, iy: y + fw, iw: bw - fw * 2, ih: bh - fw * 2 };
    };
    const targetPos = () => {
      const b = board();
      return { x: b.ix + u * b.iw, y: b.iy + v * b.ih };
    };
    const targetR = () => clamp(board().iw * 0.05, 14, 22) * sizeK;
    const inside = (p: Pt) => {
      const b = board();
      return p.x >= b.ix && p.x <= b.ix + b.iw && p.y >= b.iy && p.y <= b.iy + b.ih;
    };
    const clampIn = (p: Pt): Pt => {
      const b = board();
      return { x: clamp(p.x, b.ix, b.ix + b.iw), y: clamp(p.y, b.iy, b.iy + b.ih) };
    };
    const go = (p: Phase) => {
      phase = p;
      ph = 0;
    };

    const finish = () => {
      go('done');
      const t = targetPos();
      d = Math.hypot(tap.x - t.x, tap.y - t.y);
      env.sfx.snap();
      env.haptic.thud();
      env.fx.ring(tap.x, tap.y, PAL.tomato, 6, 34, 0.4, 4);
      env.hint(`There’s the ${noun}!`);
      if (finished) return;
      finished = true;
      env.finish({ score: spotScore(d, env.area.w), detail: `${distLabel(d)} away` });
    };

    const run: ChallengeRun = {
      prompt: `Where was the ${noun}?`,
      start() {
        started = true;
        go('pre');
        env.hint('Watch!');
      },
      update(dt) {
        clock += dt;
        ph += dt;
        if (warnT > 0) warnT -= dt;
        const prev = ph - dt;
        const cross = (t: number) => prev < t && ph >= t;
        if (phase === 'pre' && ph >= 0.6) {
          go('flash');
          const t = targetPos();
          env.sfx.flash();
          env.haptic.tick();
          env.fx.ring(t.x, t.y, PAL.sun, 10, 60, 0.45, 4);
        } else if (phase === 'flash' && ph >= flashT) {
          go('wipe');
          env.sfx.hide();
          env.hint('Remember it…');
        } else if (phase === 'done') {
          if (cross(0.15)) {
            const t = targetPos();
            env.sfx.reveal();
            if (d * (390 / env.area.w) < 6) env.fx.sparkle(t.x, t.y, 30);
          }
          if (cross(0.7)) env.sfx.pop();
        } else if (phase === 'wipe') {
          if (cross(0.12)) env.sfx.whoosh();
          if (cross(0.62)) env.sfx.whoosh();
          if (ph >= 1.0) {
            go('tap');
            env.hint('Where was it? Tap!');
            env.sfx.pop();
          }
        }
      },
      down(p) {
        if (!started) return;
        if (phase === 'tap') {
          if (!inside(p)) {
            warn = 'Tap inside the board';
            warnT = 1.6;
            env.haptic.warning();
            return;
          }
          aim = p;
          go('aim');
          env.haptic.tick();
          env.sfx.tap();
        } else if (phase === 'flash' || phase === 'wipe' || phase === 'pre') {
          warn = 'Wait for it…';
          warnT = 1.0;
        }
      },
      move(p) {
        if (phase === 'aim') aim = clampIn(p);
      },
      up(p) {
        if (phase !== 'aim') return;
        tap = clampIn(p);
        finish();
      },
      draw(g) {
        const b = board();
        // ── board: tomato frame, recessed cream felt ──
        stickerRect(g, b.x, b.y, b.w, b.h, 22, PAL.tomato, { lw: 4, drop: 6 });
        g.save();
        g.globalAlpha = 0.35;
        g.fillStyle = '#fff';
        rrPath(g, b.x + 18, b.y + 4, b.w - 36, 4, 2);
        g.fill();
        g.restore();
        stickerRect(g, b.ix, b.iy, b.iw, b.ih, 13, PAL.cream, { lw: 3, drop: 0 });
        g.save();
        rrPath(g, b.ix, b.iy, b.iw, b.ih, 13);
        g.clip();
        const grd = g.createLinearGradient(0, b.iy, 0, b.iy + 26);
        grd.addColorStop(0, 'rgba(42,31,61,0.12)');
        grd.addColorStop(1, 'rgba(42,31,61,0)');
        g.fillStyle = grd;
        g.fillRect(b.ix, b.iy, b.iw, 26);
        // felt speckles (fixed pattern)
        const nSp = Math.round((b.iw * b.ih) / 700);
        for (let i = 0; i < nSp; i++) {
          const hx = fract(Math.sin(i * 12.9898) * 43758.5453);
          const hy = fract(Math.sin(i * 78.233 + 1.7) * 24634.6345);
          g.fillStyle = i % 3 ? 'rgba(232,68,58,0.10)' : 'rgba(42,31,61,0.07)';
          g.fillRect(b.ix + hx * b.iw, b.iy + hy * b.ih, 2, 2);
        }
        g.restore();
        // corner screws
        for (const [sx, sy] of [
          [b.x + 6, b.y + 6],
          [b.x + b.w - 6, b.y + 6],
          [b.x + 6, b.y + b.h - 6],
          [b.x + b.w - 6, b.y + b.h - 6],
        ]) {
          stickerCircle(g, sx, sy, 3.2, shade(PAL.tomato, 0.55), { lw: 1.5, drop: 0 });
        }

        const t = targetPos();
        const r = targetR();

        // ── idle invitation (no information): a faint pulsing "?" in the middle ──
        if (phase === 'ready' || phase === 'pre') {
          const k = phase === 'pre' ? 1 - invLerp(0, 0.35, ph) : 1;
          g.save();
          g.globalAlpha = 0.16 * k;
          text(g, '?', b.ix + b.iw / 2, b.iy + b.ih / 2, { size: Math.min(b.iw, b.ih) * 0.4 * (1 + Math.sin(clock * 2.4) * 0.03), weight: 700, color: PAL.tomato });
          g.restore();
        }

        // ── the flash ──
        if (phase === 'flash') {
          const k = easeOutBack(clamp(ph / 0.18, 0, 1), 2.6);
          const out = invLerp(flashT - 0.1, flashT, ph);
          const s = k * (1 - out * 0.6);
          if (s > 0.01) {
            g.save();
            g.globalAlpha = 1 - out;
            g.translate(t.x, t.y);
            g.scale(s, s);
            drawTarget(g, kind, 0, 0, r, rot);
            g.restore();
          }
        }

        // ── cardboard wipe (clipped to the felt) ──
        if (phase === 'wipe') {
          const k1 = easeInOutCubic(invLerp(0.0, 0.4, ph));
          const k2 = easeInOutCubic(invLerp(0.6, 1.0, ph));
          const pw = b.iw + 60;
          const x = lerp(b.ix - pw - 10, b.ix - 30, k1) + k2 * (b.iw + pw);
          g.save();
          rrPath(g, b.ix, b.iy, b.iw, b.ih, 13);
          g.clip();
          g.fillStyle = PAL.caramel;
          g.fillRect(x, b.iy - 5, pw, b.ih + 10);
          g.strokeStyle = alpha(shade(PAL.caramel, -0.3), 0.16);
          g.lineWidth = 3;
          for (let xx = x + 8; xx < x + pw; xx += 16) {
            g.beginPath();
            g.moveTo(xx, b.iy - 5);
            g.lineTo(xx, b.iy + b.ih + 5);
            g.stroke();
          }
          // tape strip
          g.fillStyle = 'rgba(255,233,170,0.75)';
          g.fillRect(x, b.iy + b.ih * 0.42, pw, Math.max(26, b.ih * 0.07));
          // printed arrows "this side up"
          g.strokeStyle = alpha(shade(PAL.caramel, -0.45), 0.6);
          g.lineWidth = 5;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          for (const fx of [0.3, 0.7]) {
            const ax = x + pw * fx;
            const ay = b.iy + b.ih * 0.22;
            g.beginPath();
            g.moveTo(ax, ay + 26);
            g.lineTo(ax, ay - 14);
            g.moveTo(ax - 12, ay - 2);
            g.lineTo(ax, ay - 14);
            g.lineTo(ax + 12, ay - 2);
            g.stroke();
          }
          // leading & trailing edges
          g.strokeStyle = PAL.ink;
          g.lineWidth = 4;
          for (const ex of [x, x + pw]) {
            g.beginPath();
            g.moveTo(ex, b.iy - 5);
            g.lineTo(ex, b.iy + b.ih + 5);
            g.stroke();
          }
          g.restore();
        }

        // ── tap prompt ──
        if (phase === 'tap') {
          const k = easeOutBack(clamp(ph / 0.3, 0, 1), 2);
          g.save();
          g.globalAlpha = 0.5 + Math.sin(clock * 5) * 0.15;
          text(g, 'tap where it was', b.ix + b.iw / 2, b.iy + b.ih - 22, { size: 18 * k, weight: 600, color: PAL.inkSoft });
          g.restore();
        }

        // ── aiming pin under the finger ──
        if (phase === 'aim') {
          g.save();
          g.strokeStyle = alpha(PAL.ink, 0.3);
          g.lineWidth = 2;
          g.setLineDash([4, 5]);
          g.beginPath();
          g.moveTo(b.ix, aim.y);
          g.lineTo(b.ix + b.iw, aim.y);
          g.moveTo(aim.x, b.iy);
          g.lineTo(aim.x, b.iy + b.ih);
          g.stroke();
          g.restore();
          stickerCircle(g, aim.x, aim.y, 18, 'rgba(232,68,58,0.18)', { lw: 3.5, drop: 2, stroke: PAL.tomato });
          stickerCircle(g, aim.x, aim.y, 4, PAL.ink, { lw: 0, drop: 0 });
        }

        // ── reveal ──
        if (phase === 'done') {
          const dt = ph;
          // the target pops back (under the markers so a close call stays readable)
          const tk = easeOutBack(clamp((dt - 0.15) / 0.25, 0, 1), 2.6);
          if (tk > 0) {
            g.save();
            g.translate(t.x, t.y);
            g.scale(tk, tk);
            drawTarget(g, kind, 0, 0, r, rot);
            g.restore();
          }
          // ruler line from tap to target
          const lk = easeOutCubic(invLerp(0.35, 0.75, dt));
          if (lk > 0 && d > 3) {
            const ex = lerp(tap.x, t.x, lk);
            const ey = lerp(tap.y, t.y, lk);
            const nx = (t.x - tap.x) / d;
            const ny = (t.y - tap.y) / d;
            g.save();
            g.lineCap = 'round';
            g.strokeStyle = PAL.white;
            g.lineWidth = 8;
            g.beginPath();
            g.moveTo(tap.x, tap.y);
            g.lineTo(ex, ey);
            g.stroke();
            g.setLineDash([8, 6]);
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3;
            g.beginPath();
            g.moveTo(tap.x, tap.y);
            g.lineTo(ex, ey);
            g.stroke();
            g.setLineDash([]);
            // ruler ticks every millimetre, long every 5
            g.lineWidth = 1.8;
            g.strokeStyle = alpha(PAL.ink, 0.6);
            const step = 1 / MM_PER_PX;
            for (let s = step, i = 1; s < d * lk; s += step, i++) {
              const Lt = i % 5 === 0 ? 7 : 3.5;
              const px = tap.x + nx * s;
              const py = tap.y + ny * s;
              g.beginPath();
              g.moveTo(px - ny * Lt, py + nx * Lt);
              g.lineTo(px + ny * Lt, py - nx * Lt);
              g.stroke();
            }
            g.restore();
          }
          if (tk > 0.5) stickerCircle(g, t.x, t.y, 3.5, PAL.ink, { lw: 1.5, drop: 0, stroke: PAL.white });
          // tap marker on top: ring + dot
          g.save();
          g.strokeStyle = PAL.white;
          g.lineWidth = 7;
          circlePath(g, tap.x, tap.y, 15);
          g.stroke();
          g.strokeStyle = PAL.tomato;
          g.lineWidth = 3.5;
          circlePath(g, tap.x, tap.y, 15);
          g.stroke();
          g.restore();
          stickerCircle(g, tap.x, tap.y, 4, PAL.tomato, { lw: 1.5, drop: 0, stroke: PAL.white });
          // distance label: the free spot nearest the pair, clear of both markers
          const vk = invLerp(0.7, 0.95, dt);
          if (vk > 0) {
            const s = easeOutBack(vk, 2.4);
            const close = d * (390 / env.area.w) < 6;
            const label = close ? 'Spot on!' : distLabel(d);
            const w = close ? 132 : 112;
            const h = 42;
            const mx = (tap.x + t.x) / 2;
            const my = (tap.y + t.y) / 2;
            let best = { x: mx, y: my - 60, q: -1e9 };
            for (let i = 0; i < 16; i++) {
              const ang = -Math.PI / 2 + (i / 16) * Math.PI * 2;
              for (const R of [36, 48, 64, 84]) {
                const cx = clamp(mx + Math.cos(ang) * (R + w * 0.25 * Math.abs(Math.cos(ang))), b.ix + w / 2 + 6, b.ix + b.iw - w / 2 - 6);
                const cy = clamp(my + Math.sin(ang) * R, b.iy + h / 2 + 6, b.iy + b.ih - h / 2 - 6);
                const clear = (p: Pt, rad: number) => Math.max(Math.abs(p.x - cx) - w / 2, Math.abs(p.y - cy) - h / 2) - rad;
                const q = Math.min(clear(tap, 18), clear(t, r + 6), 10) * 3 - R * 0.25 + (Math.sin(ang) < -0.3 ? 4 : 0);
                if (q > best.q) best = { x: cx, y: cy, q };
              }
            }
            g.save();
            g.translate(best.x, best.y);
            g.rotate(-0.04);
            g.scale(s, s);
            const sc = spotScore(d, env.area.w);
            stickerRect(g, -w / 2, -h / 2, w, h, h / 2, sc >= 80 ? PAL.mint : sc >= 60 ? PAL.sun : PAL.coral, { lw: 3.5, drop: 4 });
            text(g, label, 0, 1, { size: 22, weight: 700, color: PAL.white, outline: 3 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          // top of the board: never under the score card, and right above where the finger is
          text(g, warn, b.ix + b.iw / 2, b.iy + 26, { size: 20, weight: 700, color: PAL.tomato, outline: 4, outlineColor: PAL.paper, maxWidth: b.iw - 16 });
          g.restore();
        }
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Headless checks only: where the target is. */
        debug: () => ({ target: targetPos(), phase, r: targetR() }),
      });
    }
    return run;
  },
};
