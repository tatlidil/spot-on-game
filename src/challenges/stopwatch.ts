// Stopwatch: tap once to start, once to stop at exactly the target time. The digits and the hand fog over after a
// moment, so the player has to keep the time in their head (soft ticks help). Reveal: the real time slams back in,
// the gap between the target and the hand is shaded on the dial, and the difference is shown big.

import type { ChallengeDef, ChallengeEnv } from '../core/types.ts';
import {
  FONT,
  PAL,
  alpha,
  circlePath,
  clamp,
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

/** One full turn of the hand = 10 s. */
const DIAL_S = 10;
/** Stops sooner than this after the start are double taps, not attempts. */
const MIN_RUN = 0.9;

/** |error| in seconds → 0..100. 0.05 s ≈ 92, 0.15 s ≈ 77, 0.5 s ≈ 42, ≥99 needs < 6 ms. */
export function stopwatchScore(errS: number): number {
  return clamp(100 * Math.exp(-1.75 * Math.abs(errS)), 0, 100);
}

const ang = (s: number) => -Math.PI / 2 + (s / DIAL_S) * Math.PI * 2;

function errColor(e: number) {
  const a = Math.abs(e);
  return a < 0.05 ? PAL.mint : a < 0.15 ? PAL.sun : a < 0.4 ? PAL.tangerine : PAL.coral;
}

export const stopwatch: ChallengeDef = {
  id: 'stopwatch',
  title: 'Stopwatch',
  prompt: 'Stop at exactly 5.00 s',
  emoji: '⏱️',
  color: PAL.sky,
  revealMs: 1500,
  create(env: ChallengeEnv) {
    const pool = env.level <= 0 ? [3, 4, 5, 6] : [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7];
    const target = env.rng.pick(pool);
    const hideAt = env.level <= 0 ? 2.0 : env.level >= 5 ? 0.75 : env.level >= 3 ? 1.0 : 1.5;
    const accentTicks = env.level < 3;
    const ticking = env.level < 5;

    let started = false;
    let phase: 'ready' | 'run' | 'done' = 'ready';
    let clock = 0; // animation clock, always runs
    let startMs = 0;
    let elapsed = 0;
    let lastHalf = 0;
    let result = 0;
    let err = 0;
    let fogAtStop = 0;
    let doneT = 0;
    let pressT = -9;
    let resetT = -9;
    let handFrom = 0;
    let warn = '';
    let warnT = 0;
    let finished = false;

    const geo = () => {
      const a = env.area;
      const R = Math.min(a.w * 0.38, a.h * 0.3, 175);
      const cx = a.x + a.w / 2;
      const cy = a.y + Math.max(R * 1.3 + 6, a.h * 0.4);
      const bw = Math.min(a.w * 0.62, 250);
      const bh = Math.max(58, Math.min(74, a.h * 0.13));
      const by = Math.min(a.y + a.h - bh / 2 - 6, cy + R + 24 + bh / 2);
      return { R, cx, cy, bw, bh, by };
    };

    const reset = (msg: string) => {
      handFrom = phase === 'run' ? elapsed : 0;
      phase = 'ready';
      elapsed = 0;
      resetT = clock;
      warn = msg;
      warnT = 2.2;
      env.sfx.back();
      env.haptic.warning();
      env.hint('Tap to start, tap to stop');
    };

    const fogNow = () => {
      if (phase === 'run') return invLerp(hideAt, hideAt + 0.3, elapsed);
      if (phase === 'done') return fogAtStop * (1 - invLerp(0.05, 0.3, doneT));
      return 0;
    };

    const stop = (now: number) => {
      result = (now - startMs) / 1000;
      fogAtStop = invLerp(hideAt, hideAt + 0.3, result);
      elapsed = result;
      err = result - target;
      phase = 'done';
      doneT = 0;
      pressT = clock;
      env.sfx.buttonClick();
      env.haptic.heavy();
      env.hint(Math.abs(err) < 0.005 ? 'Dead on!' : `You stopped at ${result.toFixed(2)} s`);
      if (finished) return;
      finished = true;
      const score = stopwatchScore(err);
      const sign = err >= 0 ? '+' : '−';
      env.finish({
        score,
        detail: `${result.toFixed(2)} s · ${sign}${Math.abs(err).toFixed(2)} s ${Math.abs(err) < 0.005 ? 'dead on' : err > 0 ? 'late' : 'early'}`,
      });
    };

    const fmt = (s: number) => s.toFixed(2);

    /** Fixed-advance LCD digits so the readout never jitters. */
    const lcdText = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, scale = 1) => {
      g.save();
      g.translate(x, y);
      g.scale(scale, scale);
      g.font = `700 ${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const adv = size * 0.6;
      const dot = size * 0.3;
      let total = 0;
      for (const ch of s) total += ch === '.' ? dot : adv;
      let px = -total / 2;
      for (const ch of s) {
        const w = ch === '.' ? dot : adv;
        g.fillStyle = color;
        g.fillText(ch, px + w / 2, size * 0.04);
        px += w;
      }
      g.restore();
    };

    return {
      prompt: `Stop at exactly ${fmt(target)} s`,
      start() {
        started = true;
        env.hint('Tap to start, tap to stop');
      },
      pause() {
        // The clock is real time: an attempt can't survive the pause, so it starts over.
        if (phase === 'run') reset('Paused, so let’s start again');
      },
      update(dt) {
        clock += dt;
        if (warnT > 0) warnT -= dt;
        if (phase === 'run') {
          elapsed = (performance.now() - startMs) / 1000;
          const half = Math.floor(elapsed / 0.5);
          if (half > lastHalf) {
            lastHalf = half;
            if (ticking) env.sfx.tick(accentTicks && half % 2 === 0);
          }
          if (elapsed >= hideAt && elapsed - dt < hideAt) {
            env.sfx.hide();
            env.hint('Keep counting in your head…');
          }
          if (elapsed > target + 5) reset('Don’t forget to stop it! Try again.');
        }
        if (phase === 'done') {
          const prev = doneT;
          doneT += dt;
          if (prev < 0.12 && doneT >= 0.12) {
            const { cx, cy, R } = geo();
            env.fx.shake(6);
            env.fx.burst(cx, cy - R * 0.27, { n: 18, colors: [PAL.sky, PAL.white, PAL.sun], speed: 300, size: 7 });
            env.sfx.reveal();
            if (Math.abs(err) <= 0.02) env.fx.sparkle(cx, cy - R * 0.27, 30);
          }
          if (prev < 0.45 && doneT >= 0.45) {
            const g = geo();
            env.sfx.pop();
            env.haptic.success();
            env.fx.ring(g.cx, g.by, errColor(err), 20, g.bw * 0.6, 0.5, 5);
          }
        }
      },
      down() {
        if (!started || phase === 'done') return;
        const now = performance.now();
        if (phase === 'ready') {
          if (clock - resetT < 0.45) return;
          phase = 'run';
          startMs = now;
          elapsed = 0;
          lastHalf = 0;
          pressT = clock;
          env.sfx.buttonClick();
          env.haptic.thud();
          if (ticking) env.sfx.tick(accentTicks);
          env.hint(`Tap again at ${fmt(target)} s`);
          return;
        }
        const el = (now - startMs) / 1000;
        if (el < MIN_RUN) {
          reset('Too quick! Tap once to start, once to stop.');
          return;
        }
        stop(now);
      },
      draw(g) {
        const { R, cx, cy, bw, bh, by } = geo();
        const faceR = R * 0.78;
        const press = invLerp(0.16, 0, clock - pressT) * R * 0.06;

        // ── crown (behind the case) ──
        stickerRect(g, cx - R * 0.08, cy - R * 1.16 + press, R * 0.16, R * 0.24, R * 0.03, shade(PAL.sky, -0.25), { lw: 3 });
        stickerRect(g, cx - R * 0.22, cy - R * 1.27 + press, R * 0.44, R * 0.15, R * 0.06, PAL.coral, { lw: 3.5 });
        g.save();
        g.globalAlpha = 0.5;
        g.fillStyle = '#fff';
        rrPath(g, cx - R * 0.16, cy - R * 1.245 + press, R * 0.16, R * 0.035, R * 0.02);
        g.fill();
        g.restore();
        // side buttons
        for (const s of [-1, 1]) {
          const a = -Math.PI / 2 + s * 0.78;
          g.save();
          g.translate(cx + Math.cos(a) * R * 1.0, cy + Math.sin(a) * R * 1.0);
          g.rotate(a + Math.PI / 2);
          stickerRect(g, -R * 0.08, -R * 0.13, R * 0.16, R * 0.14, R * 0.04, shade(PAL.sky, -0.25), { lw: 3, drop: 3 });
          g.restore();
        }

        // ── case with the numbers on the bezel ──
        stickerCircle(g, cx, cy, R, PAL.sky, { lw: 4, drop: 6 });
        g.save();
        g.strokeStyle = shade(PAL.sky, -0.16);
        g.lineWidth = R * 0.05;
        circlePath(g, cx, cy, faceR + R * 0.035);
        g.stroke();
        g.restore();
        stickerCircle(g, cx, cy, faceR, PAL.cream, { lw: 3.5, drop: 0 });
        for (let s = 0; s < 10; s++) {
          const a = ang(s);
          text(g, String(s), cx + Math.cos(a) * R * 0.905, cy + Math.sin(a) * R * 0.905, {
            size: Math.max(14, R * 0.12),
            weight: 700,
            color: PAL.white,
            outline: 2.5,
          });
        }

        // ── dial ticks ──
        g.save();
        g.lineCap = 'round';
        for (let i = 0; i < 50; i++) {
          const major = i % 5 === 0;
          const a = ang((i / 50) * DIAL_S);
          const r0 = faceR * (major ? 0.78 : 0.87);
          const r1 = faceR * 0.94;
          g.strokeStyle = major ? PAL.ink : alpha(PAL.ink, 0.4);
          g.lineWidth = major ? 3.4 : 1.8;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          g.stroke();
        }
        g.restore();

        // ── reveal: the gap between target and hand ──
        if (phase === 'done') {
          const k = easeOutCubic(invLerp(0.3, 0.7, doneT));
          if (k > 0) {
            const a0 = ang(target);
            const a1 = ang(lerp(target, result, k));
            g.save();
            g.fillStyle = alpha(err > 0 ? PAL.coral : PAL.sky, 0.38);
            g.beginPath();
            g.moveTo(cx, cy);
            g.arc(cx, cy, faceR * 0.95, Math.min(a0, a1), Math.max(a0, a1));
            g.closePath();
            g.fill();
            g.restore();
            g.save();
            g.globalAlpha = k;
            g.setLineDash([7, 6]);
            g.lineCap = 'round';
            g.lineWidth = 3;
            g.strokeStyle = PAL.ink;
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(cx + Math.cos(a0) * faceR * 0.92, cy + Math.sin(a0) * faceR * 0.92);
            g.stroke();
            g.restore();
          }
        }

        // ── hand ──
        let hs = 0;
        if (phase === 'run') hs = elapsed;
        else if (phase === 'done') hs = result;
        else hs = handFrom * (1 - easeOutCubic(invLerp(0, 0.5, clock - resetT)));
        const ha = ang(hs);
        const hx = Math.cos(ha);
        const hy = Math.sin(ha);
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = alpha(PAL.ink, 0.18);
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(cx - hx * faceR * 0.18, cy - hy * faceR * 0.18 + 3);
        g.lineTo(cx + hx * faceR * 0.9, cy + hy * faceR * 0.9 + 3);
        g.stroke();
        g.strokeStyle = PAL.ink;
        g.lineWidth = 6.5;
        g.beginPath();
        g.moveTo(cx - hx * faceR * 0.18, cy - hy * faceR * 0.18);
        g.lineTo(cx + hx * faceR * 0.9, cy + hy * faceR * 0.9);
        g.stroke();
        g.strokeStyle = PAL.coral;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(cx + hx * faceR * 0.1, cy + hy * faceR * 0.1);
        g.lineTo(cx + hx * faceR * 0.86, cy + hy * faceR * 0.86);
        g.stroke();
        g.restore();
        stickerCircle(g, cx, cy, Math.max(6, R * 0.07), PAL.coral, { lw: 3, drop: 2 });

        // ── fog over the dial (the hand and dial vanish) ──
        const fog = fogNow();
        if (fog > 0.001) {
          g.save();
          circlePath(g, cx, cy, faceR - 1.5);
          g.clip();
          g.globalAlpha = fog;
          const grd = g.createRadialGradient(cx, cy - faceR * 0.3, faceR * 0.1, cx, cy, faceR);
          grd.addColorStop(0, '#FFFFFF');
          grd.addColorStop(1, shade(PAL.sky, 0.78));
          g.fillStyle = grd;
          g.fillRect(cx - faceR, cy - faceR, faceR * 2, faceR * 2);
          // drifting frost streaks
          g.strokeStyle = 'rgba(255,255,255,0.9)';
          g.lineCap = 'round';
          for (let i = 0; i < 5; i++) {
            const off = ((clock * 14 + i * 47) % (faceR * 2.4)) - faceR * 1.2;
            g.lineWidth = 5 + (i % 3) * 3;
            g.beginPath();
            g.moveTo(cx + off - faceR * 0.4, cy + faceR * 0.9);
            g.lineTo(cx + off + faceR * 0.4, cy - faceR * 0.9);
            g.stroke();
          }
          // a big friendly question mark
          text(g, '?', cx, cy + faceR * 0.38, { size: faceR * 0.62, weight: 700, color: shade(PAL.sky, 0.25), outline: 3.5, outlineColor: PAL.ink, drop: 3 });
          g.restore();
          g.save();
          g.globalAlpha = fog;
          g.strokeStyle = PAL.ink;
          g.lineWidth = 3.5;
          circlePath(g, cx, cy, faceR);
          g.stroke();
          g.restore();
        }

        // ── target marker on the rim ──
        {
          const a = ang(target);
          const tip = faceR * 0.79;
          const base = faceR * 1.02;
          const hw = 0.085;
          sticker(
            g,
            () => {
              g.beginPath();
              g.moveTo(cx + Math.cos(a) * tip, cy + Math.sin(a) * tip);
              g.lineTo(cx + Math.cos(a - hw) * base, cy + Math.sin(a - hw) * base);
              g.lineTo(cx + Math.cos(a + hw) * base, cy + Math.sin(a + hw) * base);
              g.closePath();
            },
            PAL.sun,
            { lw: 3, drop: 2 },
          );
        }

        // ── LCD ──
        {
          const lw = R * 0.72;
          const lh = R * 0.3;
          const lx = cx - lw / 2;
          const ly = cy - faceR * 0.44 - lh / 2;
          stickerRect(g, lx, ly, lw, lh, R * 0.06, shade(PAL.mint, 0.72), { lw: 3, drop: 2 });
          g.save();
          g.fillStyle = alpha(PAL.ink, 0.09);
          rrPath(g, lx + 4, ly + 4, lw - 8, lh * 0.3, R * 0.04);
          g.fill();
          g.restore();
          const size = lh * 0.78;
          const lcx = cx;
          const lcy = ly + lh / 2;
          lcdText(g, target >= 9.995 ? '88.88' : '8.88', lcx, lcy, size, alpha(PAL.ink, 0.07));
          let s = '0.00';
          let scale = 1;
          let color: string = PAL.ink;
          if (phase === 'run') {
            if (elapsed < hideAt) s = fmt(elapsed);
            else if (elapsed < hideAt + 0.4) s = `${(Math.random() * 10) | 0}.${(Math.random() * 10) | 0}${(Math.random() * 10) | 0}`;
            else s = '?.??';
          } else if (phase === 'done') {
            if (doneT < 0.12) s = '?.??';
            else {
              s = fmt(result);
              const k = invLerp(0.12, 0.42, doneT);
              scale = lerp(1.9, 1, easeOutBack(k, 2.4));
              color = k < 1 ? PAL.ink : PAL.ink;
            }
          }
          lcdText(g, s, lcx, lcy, size, color, scale);
          if (phase === 'run' && Math.floor(clock * 2) % 2 === 0) {
            stickerCircle(g, lx + lw - R * 0.06, ly + R * 0.06, Math.max(2.5, R * 0.025), PAL.coral, { lw: 0, drop: 0 });
          }
        }
        shine(g, cx, cy, R, 0.35);

        // ── big button, or the verdict ──
        const verdictK = phase === 'done' ? invLerp(0.45, 0.75, doneT) : 0;
        if (verdictK < 1) {
          const k = 1 - easeOutCubic(phase === 'done' ? invLerp(0, 0.3, doneT) : 0);
          if (k > 0.01) {
            const breathe = phase === 'ready' && started ? 1 + Math.sin(clock * 4) * 0.025 : 1;
            const down = clock - pressT < 0.14 ? 4 : 0;
            g.save();
            g.globalAlpha = k;
            g.translate(cx, by + down);
            g.scale(breathe * k, breathe * k);
            const fill = phase === 'ready' ? PAL.mint : PAL.coral;
            stickerRect(g, -bw / 2, -bh / 2, bw, bh, bh / 2, fill, { lw: 4, drop: 6 - down });
            g.save();
            g.globalAlpha = 0.35;
            g.fillStyle = '#fff';
            rrPath(g, -bw / 2 + bh * 0.35, -bh / 2 + 7, bw - bh * 0.7, bh * 0.16, bh * 0.08);
            g.fill();
            g.restore();
            text(g, phase === 'ready' ? 'START' : 'STOP', 0, 2, { size: bh * 0.44, weight: 700, color: PAL.white, outline: 3.5, drop: 0 });
            g.restore();
          }
        }
        if (verdictK > 0) {
          const s = easeOutBack(verdictK, 2.2);
          const sign = err >= 0 ? '+' : '−';
          const big = Math.abs(err) < 0.005 ? 'SPOT ON!' : `${sign}${Math.abs(err).toFixed(2)} s`;
          const sub = Math.abs(err) < 0.005 ? `${fmt(result)} s exactly` : err > 0 ? 'too late' : 'too early';
          g.save();
          g.translate(cx, by);
          g.rotate(-0.04);
          g.scale(s, s);
          const w = Math.min(env.area.w - 40, 270);
          stickerRect(g, -w / 2, -bh * 0.62, w, bh * 1.24, 22, errColor(err), { lw: 4, drop: 6 });
          text(g, big, 0, -bh * 0.14, { size: bh * 0.56, weight: 700, color: PAL.white, outline: 4, drop: 0 });
          text(g, sub, 0, bh * 0.36, { size: Math.max(17, bh * 0.26), weight: 600, color: PAL.ink });
          g.restore();
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          // between the dial and the button, right where the finger is
          text(g, warn, cx, by - bh / 2 - 14, {
            size: 18,
            weight: 700,
            color: PAL.tomato,
            outline: 4,
            outlineColor: PAL.paper,
            maxWidth: env.area.w - 24,
          });
          g.restore();
        }
      },
    };
  },
};
