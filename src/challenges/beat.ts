// Keep the Beat: a metronome counts 4 beats, then hides behind a shutter and goes quiet; the player keeps the tempo
// with 8 taps on the drum. Score = steadiness: each tap's offset from the ideal grid, minus the player's own constant
// offset (the median — this absorbs Bluetooth headphone delay of 150–250 ms and personal reaction habits), averaged
// relative to the beat interval, with missed and extra taps penalised. Reveal: a timeline of the 8 beats with the
// player's taps early (up) or late (down), shifted by that personal offset so a steady player sees dots on the line.

import type { ChallengeDef, ChallengeEnv, ChallengeRun } from '../core/types.ts';
import {
  PAL,
  alpha,
  clamp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  invLerp,
  lerp,
  rrPath,
  shade,
  sticker,
  stickerCircle,
  stickerRect,
  text,
} from '../core/draw.ts';

const COUNT_IN = 4;
const TAPS = 8;
const MISS = 0.5; // a missed beat counts as half a beat off
const EXTRA = 0.25; // a double tap on one beat
const LEAD_MS = 900;

/** Average relative error E → score. 3% ≈ 95, 8% ≈ 82, 20% ≈ 50; ≥99 needs E < ~1%. */
export function beatScore(E: number): number {
  return clamp(100 * Math.exp(-6.2 * Math.pow(Math.max(0, E), 1.37)), 0, 100);
}

export interface BeatEval {
  /** Signed error per beat (fraction of the interval) after removing the personal offset, null = missed. */
  slots: (number | null)[];
  /** Signed positions (in beats from the first player beat) of extra taps. */
  extras: number[];
  E: number;
  /** Mean signed error of the hit beats (− rushing, + dragging), after the offset. */
  mean: number;
  /** Tempo drift over the 8 beats in beats (− sped up, + slowed down): slope of the errors × 7. */
  drift: number;
  /** The player's personal constant offset in ms (+ = taps late, e.g. Bluetooth audio delay), clamped to ±MAX_LAT_MS. */
  offset: number;
  score: number;
}

const MAX_LAT_MS = 250;

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Assign taps to beat slots given a personal offset d (ms). */
function assign(taps: number[], b0: number, I: number, d: number) {
  const slots: (number | null)[] = new Array(TAPS).fill(null);
  const extras: number[] = [];
  for (const T of taps) {
    const rel = (T - b0 - d) / I;
    const s = Math.round(rel);
    if (s < 0) continue; // tapping along with the count-in (heard late through headphones): not scored
    if (s >= TAPS) continue; // running on past the 8th beat is not a fault
    const e = rel - s;
    const cur = slots[s];
    if (cur === null) slots[s] = e;
    else {
      if (Math.abs(e) < Math.abs(cur)) {
        extras.push(s + cur);
        slots[s] = e;
      } else extras.push(rel);
    }
  }
  return { slots, extras };
}

/** The player's constant offset (ms): circular mean of the tap phases, refined by the median of the slot errors. */
export function personalOffset(taps: number[], b0: number, I: number): number {
  if (!taps.length) return 0;
  let sx = 0,
    sy = 0;
  for (const T of taps) {
    const a = ((T - b0) / I) * Math.PI * 2;
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  let d = clamp((Math.atan2(sy, sx) / (Math.PI * 2)) * I, -MAX_LAT_MS, MAX_LAT_MS);
  const { slots } = assign(taps, b0, I, d);
  const errs = slots.filter((e): e is number => e !== null);
  d = clamp(d + median(errs) * I, -MAX_LAT_MS, MAX_LAT_MS);
  return d;
}

/** taps and b0 in ms, I = beat interval in ms. Deterministic. */
export function evalBeat(taps: number[], b0: number, I: number): BeatEval {
  const offset = personalOffset(taps, b0, I);
  const { slots, extras } = assign(taps, b0, I, offset);
  let sum = 0;
  let hit = 0;
  let signed = 0;
  // least-squares slope of error vs beat index → tempo drift
  let sj = 0,
    se = 0,
    sjj = 0,
    sje = 0;
  slots.forEach((e, j) => {
    if (e === null) sum += MISS;
    else {
      sum += Math.min(MISS, Math.abs(e));
      signed += e;
      hit++;
      sj += j;
      se += e;
      sjj += j * j;
      sje += j * e;
    }
  });
  sum += extras.length * EXTRA;
  const E = sum / TAPS;
  const den = hit * sjj - sj * sj;
  const drift = hit >= 3 && den > 0 ? ((hit * sje - sj * se) / den) * (TAPS - 1) : 0;
  return { slots, extras, E, mean: hit ? signed / hit : 0, drift, offset, score: beatScore(E) };
}

/** Plain-words steadiness for 7 to 70 (no ms). */
export function steadyWord(E: number): string {
  return E < 0.02 ? 'spot on, every tap' : E < 0.035 ? 'rock steady' : E < 0.06 ? 'nice and steady' : E < 0.1 ? 'a little wobbly' : E < 0.18 ? 'quite wobbly' : 'all over the place';
}

/** "you sped up" / "you slowed down" when the tempo drifted noticeably, else ''. */
export function driftWord(ev: BeatEval): string {
  return ev.drift < -0.12 ? 'you sped up' : ev.drift > 0.12 ? 'you slowed down' : '';
}

export function tempoWord(bpm: number): string {
  return bpm <= 88 ? 'Slow beat' : bpm <= 104 ? 'Medium beat' : 'Fast beat';
}

function dotColor(e: number) {
  return Math.abs(e) < 0.04 ? PAL.mint : e < 0 ? PAL.sky : PAL.coral;
}

export const beat: ChallengeDef = {
  id: 'beat',
  title: 'Keep the Beat',
  prompt: 'Keep the beat',
  emoji: '🥁',
  color: PAL.mint,
  revealMs: 1800,
  create(env: ChallengeEnv) {
    const bpms = env.level <= 0 ? [80, 84, 88, 92, 96] : [80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120];
    const bpm = env.rng.pick(bpms);
    const I = 60000 / bpm;

    let started = false;
    let phase: 'idle' | 'count' | 'play' | 'done' = 'idle';
    let clock = 0;
    let tStart = 0;
    let t0 = 0; // first metronome beat (ms)
    let taps: number[] = []; // counted taps (ms)
    let hitT = -9;
    let hitGood = 0;
    let doneT = 0;
    let coverAt = 0;
    let turnSaid = false;
    let ev: BeatEval | null = null;
    let warn = '';
    let warnT = 0;
    let restartAt = 0;
    let timers: number[] = [];
    let revealed = 0;
    let finished = false;

    const beatAt = (k: number) => t0 + k * I;
    const b0 = () => beatAt(COUNT_IN);

    const clearTimers = () => {
      for (const id of timers) clearTimeout(id);
      timers = [];
    };

    const begin = () => {
      clearTimers();
      phase = 'count';
      taps = [];
      turnSaid = false;
      tStart = performance.now();
      t0 = tStart + LEAD_MS;
      coverAt = beatAt(COUNT_IN - 1) + I * 0.3;
      env.hint(`${tempoWord(bpm)} · listen…`);
      for (let k = 0; k < COUNT_IN; k++) {
        const id = window.setTimeout(() => {
          if (phase !== 'count') return;
          env.sfx.beat(k === 0);
          env.haptic.tick();
        }, Math.max(0, beatAt(k) - performance.now()));
        timers.push(id);
      }
    };

    const geo = () => {
      const a = env.area;
      const H = Math.min(a.h * 0.36, 230, a.w * 0.55);
      const top = a.y + Math.max(12, a.h * 0.06);
      const base = top + H;
      const dotsY = base + Math.max(22, a.h * 0.045);
      const avail = a.y + a.h - (dotsY + 18);
      const r = Math.min(a.w * 0.36, avail / 1.35, 150);
      const ry = r * 0.36;
      const shell = r * 0.48;
      const dy = dotsY + 18 + (avail - (ry * 2 + shell)) * 0.45 + ry;
      return { cx: a.x + a.w / 2, H, top, base, dotsY, r, ry, shell, dy };
    };

    const finishNow = () => {
      clearTimers();
      phase = 'done';
      doneT = 0;
      revealed = 0;
      ev = evalBeat(taps, b0(), I);
      env.sfx.reveal();
      env.hint('Dots on the line = perfectly steady');
      if (finished) return;
      finished = true;
      const drift = driftWord(ev);
      const feel = ev.E >= 0.035 && drift ? `${steadyWord(ev.E)} · ${drift}` : steadyWord(ev.E);
      const missed = ev.slots.filter((s) => s === null).length;
      env.finish({ score: ev.score, detail: missed ? `${missed} missed · ${feel}` : feel });
    };

    const fail = (msg: string) => {
      clearTimers();
      phase = 'idle';
      taps = [];
      warn = msg;
      warnT = 2.2;
      restartAt = clock + 1.6;
      env.sfx.back();
      env.haptic.warning();
      env.hint('Once more — listen first');
    };

    const run: ChallengeRun = {
      prompt: 'Keep the beat',
      start() {
        started = true;
        begin();
      },
      pause() {
        // The metronome runs on real time: start the count-in again after the pause.
        if (phase === 'count' || phase === 'play') fail('Paused, so once more');
      },
      update(dt) {
        clock += dt;
        if (warnT > 0) warnT -= dt;
        const now = performance.now();
        if (started && phase === 'idle' && restartAt > 0 && clock >= restartAt) {
          restartAt = 0;
          begin();
        }
        if (phase === 'count' && now >= coverAt) {
          phase = 'play';
          env.sfx.hide();
        }
        if (phase === 'play') {
          if (!turnSaid && now >= coverAt) {
            turnSaid = true;
            env.hint('Your turn! Tap 8 beats');
          }
          if (now > beatAt(COUNT_IN + TAPS - 1) + I * 1.6) {
            if (taps.length >= 5) finishNow();
            else fail(taps.length ? 'Keep tapping — 8 beats!' : 'Your turn: tap the drum on the beat!');
          }
        }
        if (phase === 'done') {
          doneT += dt;
          const n = Math.floor((doneT - 0.4) / 0.09) + 1;
          while (ev && revealed < Math.min(TAPS, n)) {
            const e = ev.slots[revealed];
            if (e !== null) env.sfx.tapHit(e * I);
            revealed++;
          }
        }
      },
      down() {
        if (!started || phase === 'done') return;
        const T = performance.now();
        hitT = clock;
        // nearest beat on the whole grid, for the tap sound brightness
        const k = Math.round((T - t0) / I);
        const off = phase === 'idle' ? 200 : T - beatAt(k);
        hitGood = clamp(1 - Math.abs(off) / (I * 0.2), 0, 1);
        env.sfx.tapHit(off);
        env.haptic.tick();
        const { cx, dy, ry } = geo();
        env.fx.burst(cx, dy - ry * 0.2, { n: 8, colors: [PAL.white, PAL.mint, PAL.sun], speed: 220, size: 5, life: 0.5, dir: -Math.PI / 2, spread: 2.2 });
        if (phase === 'idle') return;
        if (T < b0() - I * 0.5) return; // tapping along with the count-in: fine, not scored
        taps.push(T);
        env.fx.label(cx, dy - ry - 26, String(taps.length), PAL.white, 30, 0.7);
        // with headphone delay the first counted tap can be a late count-in tap: finish once the 8th beat (as seen
        // through the player's own offset) has a tap, or a couple of taps later at the latest
        if (taps.length >= TAPS) {
          const d = personalOffset(taps, b0(), I);
          if (Math.round((T - b0() - d) / I) >= TAPS - 1 || taps.length >= TAPS + 2) finishNow();
        }
      },
      draw(g) {
        const G = geo();
        const { cx, H, base, dotsY, r, ry, shell, dy } = G;
        const now = performance.now();
        const reveal = phase === 'done' ? easeOutCubic(invLerp(0, 0.35, doneT)) : 0;

        // ── metronome ──
        if (reveal < 1) {
          g.save();
          g.globalAlpha = 1 - reveal;
          g.translate(0, -reveal * 30);
          const Wb = H * 0.8;
          const Wt = H * 0.3;
          const top = base - H;
          const body = [
            { x: cx - Wt / 2, y: top },
            { x: cx + Wt / 2, y: top },
            { x: cx + Wb / 2, y: base },
            { x: cx - Wb / 2, y: base },
          ];
          sticker(g, () => roundedPoly(g, body, H * 0.06), PAL.mint, { lw: 4, drop: 6 });
          // plinth
          stickerRect(g, cx - Wb * 0.56, base - H * 0.1, Wb * 1.12, H * 0.13, H * 0.04, shade(PAL.mint, -0.28), { lw: 3.5, drop: 4 });
          // window
          const wTop = top + H * 0.1;
          const wBot = base - H * 0.2;
          const wAt = (y: number) => lerp(Wt, Wb, (y - top) / H) * 0.62;
          const win = [
            { x: cx - wAt(wTop) / 2, y: wTop },
            { x: cx + wAt(wTop) / 2, y: wTop },
            { x: cx + wAt(wBot) / 2, y: wBot },
            { x: cx - wAt(wBot) / 2, y: wBot },
          ];
          sticker(g, () => roundedPoly(g, win, H * 0.04), PAL.cream, { lw: 3, drop: 0 });
          // scale marks
          g.save();
          g.strokeStyle = alpha(PAL.ink, 0.3);
          g.lineWidth = 2;
          g.lineCap = 'round';
          for (let i = 0; i < 7; i++) {
            const y = lerp(wTop + H * 0.08, wBot - H * 0.12, i / 6);
            const w = i % 3 === 0 ? H * 0.05 : H * 0.03;
            g.beginPath();
            g.moveTo(cx - w, y);
            g.lineTo(cx + w, y);
            g.stroke();
          }
          g.restore();

          // pendulum
          const A = 0.4;
          let th = 0;
          let cover = 0;
          if (phase === 'count' || phase === 'play') {
            if (now < t0) th = A * easeInOutCubic(invLerp(tStart, t0, now));
            else th = A * Math.cos((Math.PI * (now - t0)) / I);
            cover = easeOutCubic(invLerp(coverAt - I * 0.15, coverAt + I * 0.15, now));
          }
          if (phase === 'done') cover = 1;
          const pivot = { x: cx, y: base - H * 0.24 };
          const L = H * 0.6;
          if (cover < 1) {
            g.save();
            g.translate(pivot.x, pivot.y);
            g.rotate(th);
            g.lineCap = 'round';
            g.strokeStyle = alpha(PAL.ink, 0.18);
            g.lineWidth = 7;
            g.beginPath();
            g.moveTo(3, 0);
            g.lineTo(3, -L);
            g.stroke();
            g.strokeStyle = PAL.ink;
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(0, 0);
            g.lineTo(0, -L);
            g.stroke();
            g.strokeStyle = PAL.gray;
            g.lineWidth = 2.5;
            g.beginPath();
            g.moveTo(0, -4);
            g.lineTo(0, -L + 4);
            g.stroke();
            // sliding weight
            const wy = -L * 0.62;
            const ww = H * 0.11;
            stickerRect(g, -ww * 0.85, wy - ww * 0.55, ww * 1.7, ww * 1.1, ww * 0.3, PAL.sun, { lw: 3, drop: 2 });
            g.save();
            g.globalAlpha = 0.5;
            g.fillStyle = '#fff';
            rrPath(g, -ww * 0.6, wy - ww * 0.38, ww * 0.7, ww * 0.18, ww * 0.09);
            g.fill();
            g.restore();
            stickerCircle(g, 0, -L, H * 0.028, PAL.coral, { lw: 2.5, drop: 0 });
            g.restore();
            stickerCircle(g, pivot.x, pivot.y, H * 0.035, PAL.sun, { lw: 3, drop: 2 });
          }
          // shutter
          if (cover > 0) {
            g.save();
            roundedPoly(g, win, H * 0.04);
            g.clip();
            const wh = wBot - wTop;
            const y1 = wTop - 4 + (wh + 8) * cover;
            g.fillStyle = shade(PAL.mint, -0.2);
            g.fillRect(cx - Wb, wTop - 6, Wb * 2, y1 - wTop + 6);
            g.strokeStyle = alpha(PAL.ink, 0.25);
            g.lineWidth = 2;
            for (let y = y1 - 12; y > wTop; y -= 13) {
              g.beginPath();
              g.moveTo(cx - Wb, y);
              g.lineTo(cx + Wb, y);
              g.stroke();
            }
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3.5;
            g.beginPath();
            g.moveTo(cx - Wb, y1);
            g.lineTo(cx + Wb, y1);
            g.stroke();
            g.restore();
            sticker(g, () => roundedPoly(g, win, H * 0.04), 'rgba(0,0,0,0)', { lw: 3, drop: 0 });
            if (cover > 0.6) {
              g.save();
              g.globalAlpha = invLerp(0.6, 1, cover);
              text(g, 'shh…', cx, lerp(wTop, wBot, 0.45), { size: Math.max(16, H * 0.12), weight: 700, color: PAL.white, outline: 3 });
              g.restore();
            }
          }
          // big count-in numerals
          if (phase === 'count' || phase === 'play') {
            for (let k = 0; k < COUNT_IN; k++) {
              const dt = (now - beatAt(k)) / 1000;
              if (dt < 0 || dt > I / 1000) continue;
              const s = easeOutBack(clamp(dt / 0.18, 0, 1), 2.5);
              const fade = 1 - invLerp(I * 0.6, I, now - beatAt(k));
              g.save();
              g.globalAlpha = fade;
              g.translate(cx + Wb * 0.5 + H * 0.16, top + H * 0.38);
              g.rotate(k % 2 ? 0.12 : -0.12);
              g.scale(s, s);
              text(g, String(k + 1), 0, 0, { size: H * 0.3, weight: 700, color: k === 0 ? PAL.sun : PAL.white, outline: 4, drop: 4 });
              g.restore();
            }
          }
          g.restore();
        }

        // ── beat dots: 4 count-in, then the player's 8 ──
        if (reveal < 1 && warnT <= 0) {
          g.save();
          g.globalAlpha = 1 - reveal;
          const sp = Math.min(28, (env.area.w - 50) / 13);
          const x0 = cx - sp * 5.75;
          for (let i = 0; i < COUNT_IN + TAPS; i++) {
            const x = x0 + i * sp + (i >= COUNT_IN ? sp * 0.5 : 0);
            if (i < COUNT_IN) {
              const lit = (phase === 'count' || phase === 'play') && now >= beatAt(i);
              const k = lit ? easeOutBack(clamp((now - beatAt(i)) / 150, 0, 1), 3) : 0;
              stickerCircle(g, x, dotsY, sp * 0.24 * (lit ? 0.8 + 0.2 * k : 0.8), lit ? PAL.ink : PAL.paperDeep, { lw: 2.5, drop: 2 });
            } else {
              const j = i - COUNT_IN;
              const lit = j < taps.length;
              stickerCircle(g, x, dotsY, sp * 0.32, lit ? PAL.mint : PAL.cream, { lw: 2.5, drop: lit ? 3 : 1 });
              if (!lit) text(g, String(j + 1), x, dotsY + 0.5, { size: sp * 0.36, weight: 600, color: alpha(PAL.ink, 0.35) });
            }
          }
          g.restore();
        }

        // ── drum ──
        {
          g.save();
          g.translate(0, reveal * 28);
          const hk = invLerp(0.16, 0, clock - hitT);
          let beatGlow = 0;
          if (phase === 'count' || phase === 'play') {
            for (let k = 0; k < COUNT_IN; k++) {
              const d = now - beatAt(k);
              if (d >= 0 && d < 220) beatGlow = Math.max(beatGlow, 1 - d / 220);
            }
          }
          const sq = 1 - hk * 0.07;
          const hy = dy + hk * 3;
          // shell
          sticker(
            g,
            () => {
              g.beginPath();
              g.moveTo(cx - r, dy);
              g.lineTo(cx - r, dy + shell);
              g.ellipse(cx, dy + shell, r, ry, 0, Math.PI, 0, true);
              g.lineTo(cx + r, dy);
              g.closePath();
            },
            PAL.mint,
            { lw: 4, drop: 7 },
          );
          // rope zigzag
          g.save();
          g.strokeStyle = PAL.white;
          g.lineWidth = 3;
          g.lineJoin = 'round';
          g.beginPath();
          const n = 9;
          for (let i = 0; i <= n * 2; i++) {
            const a = Math.PI - (i / (n * 2)) * Math.PI;
            const x = cx + Math.cos(a) * r * 0.97;
            const yy = (i % 2 ? dy + shell + Math.sin(a) * ry - 6 : dy + Math.sin(a) * ry + 8);
            i ? g.lineTo(x, yy) : g.moveTo(x, yy);
          }
          g.stroke();
          g.restore();
          // bottom hoop
          g.save();
          g.strokeStyle = PAL.ink;
          g.lineWidth = 3;
          g.beginPath();
          g.ellipse(cx, dy + shell - 2, r, ry, 0, Math.PI * 0.02, Math.PI * 0.98);
          g.stroke();
          g.restore();
          // top hoop + head
          sticker(g, () => {
            g.beginPath();
            g.ellipse(cx, dy, r * 1.02, ry * 1.06, 0, 0, Math.PI * 2);
          }, PAL.sun, { lw: 3.5, drop: 0 });
          const headFill = hk > 0 ? shade(PAL.cream, -0.06 * hk) : PAL.cream;
          sticker(g, () => {
            g.beginPath();
            g.ellipse(cx, hy, r * 0.9, ry * 0.86 * sq, 0, 0, Math.PI * 2);
          }, headFill, { lw: 3, drop: 0 });
          // ripple + beat glow
          if (hk > 0 || beatGlow > 0) {
            g.save();
            if (hk > 0) {
              g.globalAlpha = hk;
              g.strokeStyle = hitGood > 0.5 ? PAL.mint : alpha(PAL.ink, 0.4);
              g.lineWidth = 4;
              g.beginPath();
              g.ellipse(cx, hy, r * 0.9 * (1 - hk * 0.6), ry * 0.86 * (1 - hk * 0.6), 0, 0, Math.PI * 2);
              g.stroke();
            }
            if (beatGlow > 0) {
              g.globalAlpha = beatGlow * 0.8;
              g.strokeStyle = PAL.mint;
              g.lineWidth = 6;
              g.beginPath();
              g.ellipse(cx, dy, r * 1.08 + (1 - beatGlow) * 14, ry * 1.18 + (1 - beatGlow) * 6, 0, 0, Math.PI * 2);
              g.stroke();
            }
            g.restore();
          }
          // head rings, like a real drum skin
          g.save();
          g.strokeStyle = alpha(PAL.caramel, 0.35);
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(cx, hy, r * 0.62, ry * 0.6 * sq, 0, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = alpha(PAL.caramel, 0.22);
          g.beginPath();
          g.ellipse(cx, hy, r * 0.2, ry * 0.2 * sq, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
          if (phase === 'play' && taps.length === 0 && Math.floor(clock * 2.5) % 2 === 0) {
            text(g, 'TAP!', cx, hy + 1, { size: Math.max(16, ry * 0.7), weight: 700, color: PAL.white, outline: 3 });
          }
          g.restore();
        }

        // ── reveal: the timeline ──
        if (phase === 'done' && ev) {
          const a = env.area;
          const k = easeOutBack(invLerp(0.05, 0.4, doneT), 1.6);
          const cw = Math.min(a.w - 28, 440);
          const ch = Math.min(a.h * 0.52, 250, dotsY - a.y);
          const cx0 = cx - cw / 2;
          const cy0 = a.y + Math.max(6, a.h * 0.03);
          g.save();
          g.translate(cx, cy0 + ch / 2);
          g.scale(k, k);
          g.translate(-cx, -(cy0 + ch / 2));
          stickerRect(g, cx0, cy0, cw, ch, 20, PAL.white, { lw: 4, drop: 6 });
          const mid = cy0 + ch * 0.56;
          const padL = 36;
          const padR = 14;
          const colW = (cw - padL - padR) / TAPS;
          const K = (ch * 0.36) / 0.2;
          // early / late bands
          g.save();
          g.fillStyle = alpha(PAL.sky, 0.1);
          g.fillRect(cx0 + 4, cy0 + 30, cw - 8, mid - cy0 - 30);
          g.fillStyle = alpha(PAL.coral, 0.08);
          rrPath(g, cx0 + 4, mid, cw - 8, cy0 + ch - mid - 4, 16);
          g.fill();
          g.restore();
          g.save();
          g.translate(cx0 + 18, (cy0 + 30 + mid) / 2);
          g.rotate(-Math.PI / 2);
          text(g, 'early', 0, 0, { size: 17, weight: 700, color: shade(PAL.sky, -0.35) });
          g.restore();
          g.save();
          g.translate(cx0 + 18, (mid + cy0 + ch) / 2);
          g.rotate(-Math.PI / 2);
          text(g, 'late', 0, 0, { size: 17, weight: 700, color: shade(PAL.coral, -0.25) });
          g.restore();
          text(g, 'your taps vs. the beat', cx, cy0 + 18, { size: 18, weight: 700, color: PAL.inkSoft });
          g.save();
          g.strokeStyle = PAL.ink;
          g.lineWidth = 2.5;
          g.beginPath();
          g.moveTo(cx0 + padL - 6, mid);
          g.lineTo(cx0 + cw - padR + 4, mid);
          g.stroke();
          g.restore();
          const ex = (j: number, e: number) => cx0 + padL + (j + 0.5 + clamp(e, -0.5, 0.5)) * colW;
          const ey = (e: number) => mid + clamp(e, -0.2, 0.2) * K;
          for (let j = 0; j < TAPS; j++) {
            const x = ex(j, 0);
            g.save();
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(x, mid - 8);
            g.lineTo(x, mid + 8);
            g.stroke();
            g.restore();
          }
          for (const x of ev.extras) {
            if (doneT < 0.4) continue;
            const j = Math.max(0, Math.round(x));
            stickerCircle(g, ex(j, x - j), ey(x - j), 4.5, PAL.gray, { lw: 2, drop: 1 });
          }
          for (let j = 0; j < Math.min(revealed, TAPS); j++) {
            const e = ev.slots[j];
            const appear = easeOutBack(clamp((doneT - 0.4 - j * 0.09) / 0.2, 0, 1), 2.6);
            const x = ex(j, 0);
            if (e === null) {
              g.save();
              g.globalAlpha = appear;
              g.strokeStyle = PAL.tomato;
              g.lineWidth = 3.5;
              g.lineCap = 'round';
              const s = 7;
              g.beginPath();
              g.moveTo(x - s, mid - s);
              g.lineTo(x + s, mid + s);
              g.moveTo(x + s, mid - s);
              g.lineTo(x - s, mid + s);
              g.stroke();
              g.restore();
              continue;
            }
            const px = ex(j, e);
            const py = lerp(mid, ey(e), appear);
            g.save();
            g.strokeStyle = alpha(PAL.ink, 0.5);
            g.lineWidth = 2.5;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(x, mid);
            g.lineTo(px, py);
            g.stroke();
            g.restore();
            stickerCircle(g, px, py, Math.max(6, colW * 0.2) * Math.max(0.01, appear), dotColor(e), { lw: 3, drop: 2 });
          }
          g.restore();

          // verdict
          const vk = invLerp(1.25, 1.55, doneT);
          if (vk > 0) {
            const s = easeOutBack(vk, 2.2);
            const missed = ev.slots.filter((x) => x === null).length;
            const drift = driftWord(ev);
            const big =
              missed >= 2
                ? `${missed} beats missed`
                : ev.E < 0.035
                  ? 'Rock steady!'
                  : drift === 'you sped up'
                    ? 'You sped up'
                    : drift
                      ? 'You slowed down'
                      : ev.E < 0.06
                        ? 'Nice and steady'
                        : 'A bit wobbly';
            const sw = steadyWord(ev.E);
            const sub = missed >= 2 || drift ? sw : ev.E < 0.02 ? sw : 'dots on the line = on the beat';
            const vy = cy0 + ch + 44;
            g.save();
            g.translate(cx, vy);
            g.rotate(-0.03);
            g.scale(s, s);
            const w = Math.min(a.w - 50, 270);
            stickerRect(g, -w / 2, -34, w, 68, 20, ev.score >= 80 ? PAL.mint : ev.score >= 60 ? PAL.sun : PAL.coral, { lw: 4, drop: 5 });
            text(g, big, 0, -8, { size: 26, weight: 700, color: PAL.white, outline: 3.5 });
            text(g, sub, 0, 19, { size: 17, weight: 600, color: PAL.ink, maxWidth: w - 20 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          const ww = Math.min(env.area.w - 24, 360);
          stickerRect(g, cx - ww / 2, dotsY - 21, ww, 42, 21, PAL.white, { lw: 3, drop: 3 });
          text(g, warn, cx, dotsY + 1, { size: 18, weight: 700, color: PAL.tomato, maxWidth: ww - 24 });
          g.restore();
        }
      },
      dispose() {
        clearTimers();
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        debug: () => ({ bpm, I, phase, taps: taps.length, offset: ev?.offset ?? null }),
      });
    }
    return run;
  },
};

/** A convex polygon with rounded corners. */
function roundedPoly(g: CanvasRenderingContext2D, pts: { x: number; y: number }[], rad: number) {
  g.beginPath();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const m0 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    if (i === 0) g.moveTo(m0.x, m0.y);
    g.arcTo(p1.x, p1.y, p2.x, p2.y, rad);
  }
  g.closePath();
}
