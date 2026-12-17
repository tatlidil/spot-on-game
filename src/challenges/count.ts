// How Many? A gingham cloth whips off a placemat full of little things for about a second, then drops back. The
// player dials in a number on a big friendly picker. Score = log error of the guess. Reveal: the cloth flies off and
// every object gets numbered in a quick count-up, ending on the true total vs the guess.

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
import type { Rng } from '../core/rng.ts';

type Kind = 'beans' | 'ducks' | 'stars' | 'sheep' | 'coins';
const KINDS: { kind: Kind; noun: string }[] = [
  { kind: 'beans', noun: 'jellybeans' },
  { kind: 'ducks', noun: 'ducks' },
  { kind: 'stars', noun: 'stars' },
  { kind: 'sheep', noun: 'sheep' },
  { kind: 'coins', noun: 'coins' },
];
const BEAN_COLORS = [PAL.coral, PAL.sun, PAL.mint, PAL.sky, PAL.violet, PAL.pink, PAL.tangerine, PAL.lime];

/** Log error → score. Exact = 100, 10% off ≈ 85, 25% over ≈ 61, 50% over ≈ 32. */
export function countScore(guess: number, n: number): number {
  if (guess <= 0) return 0;
  const L = Math.abs(Math.log(guess / n));
  return clamp(100 * Math.exp(-3.88 * Math.pow(L, 1.35)), 0, 100);
}

const RANGES: [number, number][] = [
  [12, 22],
  [15, 34],
  [20, 42],
  [25, 50],
  [30, 60],
];

/** The variant for a seed: object kind and how many. Consumes exactly two rng draws (headless checks replay it). */
export function countVariant(rng: Rng, level: number) {
  const L = clamp(Math.round(level), 0, 4);
  const { kind, noun } = rng.pick(KINDS);
  const n = rng.int(RANGES[L][0], RANGES[L][1]);
  return { L, kind, noun, n, range: RANGES[L] };
}

interface Obj {
  u: number;
  v: number;
  s: number; // size factor
  rot: number;
  color: string;
  flip: number;
  tilt: number;
}

/** Non-overlapping scatter in the unit square (dart throwing, deterministic). */
function scatter(rng: Rng, n: number, kind: Kind): { objs: Obj[]; rr: number } {
  const rr = 0.3 / Math.sqrt(n);
  let minD = rr * 2.2;
  const m = rr * 1.2 + 0.035;
  const objs: Obj[] = [];
  let tries = 0;
  while (objs.length < n) {
    const u = rng.range(m, 1 - m);
    const v = rng.range(m, 1 - m);
    let ok = true;
    for (const o of objs) {
      const dx = o.u - u;
      const dy = o.v - v;
      if (dx * dx + dy * dy < minD * minD) {
        ok = false;
        break;
      }
    }
    if (ok) {
      objs.push({
        u,
        v,
        s: rng.range(0.88, 1.08),
        rot: kind === 'beans' || kind === 'stars' ? rng.range(-Math.PI, Math.PI) : rng.range(-0.3, 0.3),
        color: kind === 'beans' ? rng.pick(BEAN_COLORS) : kind === 'stars' ? rng.pick([PAL.sun, PAL.sun, PAL.tangerine]) : PAL.sun,
        flip: rng.sign(),
        tilt: rng.range(0.78, 1),
      });
      tries = 0;
    } else if (++tries > 3000) {
      minD *= 0.94;
      tries = 0;
    }
  }
  return { objs, rr };
}

function drawObj(g: CanvasRenderingContext2D, kind: Kind, o: Obj, x: number, y: number, r: number) {
  const lw = clamp(r * 0.17, 1.8, 3.5);
  const drop = clamp(r * 0.14, 1.5, 3.5);
  g.save();
  g.translate(x, y);
  g.rotate(o.rot);
  switch (kind) {
    case 'beans': {
      sticker(g, () => rrPath(g, -r * 0.95, -r * 0.55, r * 1.9, r * 1.1, r * 0.55), o.color, { lw, drop });
      g.save();
      g.globalAlpha = 0.55;
      g.strokeStyle = '#fff';
      g.lineCap = 'round';
      g.lineWidth = Math.max(1.5, r * 0.16);
      g.beginPath();
      g.moveTo(-r * 0.5, -r * 0.22);
      g.lineTo(r * 0.1, -r * 0.22);
      g.stroke();
      g.restore();
      break;
    }
    case 'stars': {
      sticker(g, () => star(g, 0, 0, r * 1.08, r * 0.5), o.color, { lw, drop });
      g.save();
      g.globalAlpha = 0.6;
      g.fillStyle = '#fff';
      circlePath(g, -r * 0.18, -r * 0.3, r * 0.13);
      g.fill();
      g.restore();
      break;
    }
    case 'coins': {
      g.scale(1, o.tilt);
      stickerCircle(g, 0, 0, r, PAL.sun, { lw, drop: drop / o.tilt });
      g.save();
      g.strokeStyle = shade(PAL.sun, -0.22);
      g.lineWidth = Math.max(1.5, r * 0.12);
      circlePath(g, 0, 0, r * 0.7);
      g.stroke();
      g.fillStyle = shade(PAL.sun, -0.18);
      star(g, 0, r * 0.03, r * 0.42, r * 0.2);
      g.fill();
      g.restore();
      shine(g, 0, 0, r, 0.6);
      break;
    }
    case 'ducks': {
      const f = o.flip;
      g.scale(f, 1);
      const body = () => {
        g.beginPath();
        g.moveTo(-r * 0.8, r * 0.4);
        g.quadraticCurveTo(-r * 1.08, r * 0.2, -r * 1.12, -r * 0.18);
        g.quadraticCurveTo(-r * 1.02, -r * 0.42, -r * 0.7, r * 0.0);
        g.closePath();
        g.moveTo(r * 0.84, r * 0.22);
        g.ellipse(-r * 0.08, r * 0.22, r * 0.92, r * 0.6, 0, 0, Math.PI * 2);
        g.moveTo(r * 0.72, -r * 0.32);
        g.arc(r * 0.34, -r * 0.32, r * 0.42, 0, Math.PI * 2);
      };
      // shadow + outline as one silhouette, then fill
      g.save();
      g.lineJoin = 'round';
      g.translate(0, drop);
      body();
      g.fillStyle = 'rgba(42,31,61,0.18)';
      g.fill();
      g.lineWidth = lw * 2;
      g.strokeStyle = 'rgba(42,31,61,0.18)';
      g.stroke();
      g.restore();
      body();
      g.lineWidth = lw * 2;
      g.strokeStyle = PAL.ink;
      g.lineJoin = 'round';
      g.stroke();
      body();
      g.fillStyle = PAL.sun;
      g.fill();
      // tail flick + wing
      g.save();
      g.strokeStyle = shade(PAL.sun, -0.25);
      g.lineWidth = Math.max(1.4, r * 0.11);
      g.lineCap = 'round';
      g.beginPath();
      g.arc(-r * 0.15, r * 0.18, r * 0.36, 0.2, Math.PI * 0.85);
      g.stroke();
      g.restore();
      // beak
      sticker(g, () => {
        g.beginPath();
        g.ellipse(r * 0.8, -r * 0.24, r * 0.25, r * 0.14, 0.12, 0, Math.PI * 2);
      }, PAL.tangerine, { lw: lw * 0.8, drop: 0 });
      g.fillStyle = PAL.ink;
      circlePath(g, r * 0.44, -r * 0.42, Math.max(1.3, r * 0.085));
      g.fill();
      break;
    }
    case 'sheep': {
      const f = o.flip;
      g.scale(f, 1);
      // legs
      g.fillStyle = PAL.ink;
      for (const lx of [-0.42, -0.12, 0.2, 0.46]) {
        rrPath(g, r * lx - r * 0.075, r * 0.3, r * 0.15, r * 0.62, r * 0.07);
        g.fill();
      }
      const puffs: [number, number, number][] = [
        [0, 0, 0.5],
        [-0.45, 0.05, 0.36],
        [0.42, 0.04, 0.36],
        [-0.22, -0.3, 0.36],
        [0.2, -0.32, 0.36],
        [-0.2, 0.28, 0.34],
        [0.2, 0.28, 0.34],
      ];
      const wool = () => {
        g.beginPath();
        for (const [px, py, pr] of puffs) {
          g.moveTo(r * px + r * pr, r * py);
          g.arc(r * px, r * py, r * pr, 0, Math.PI * 2);
        }
      };
      g.save();
      g.translate(0, drop);
      wool();
      g.fillStyle = 'rgba(42,31,61,0.18)';
      g.fill();
      g.restore();
      wool();
      g.lineWidth = lw * 2;
      g.strokeStyle = PAL.ink;
      g.stroke();
      wool();
      g.fillStyle = PAL.white;
      g.fill();
      // face with ears
      g.fillStyle = PAL.ink;
      g.beginPath();
      g.ellipse(r * 0.5, -r * 0.28, r * 0.18, r * 0.08, -0.6, 0, Math.PI * 2);
      g.ellipse(r * 0.86, -r * 0.3, r * 0.18, r * 0.08, 0.6, 0, Math.PI * 2);
      g.fill();
      sticker(g, () => {
        g.beginPath();
        g.ellipse(r * 0.66, -r * 0.08, r * 0.26, r * 0.34, -0.25, 0, Math.PI * 2);
      }, PAL.ink, { lw: 0, drop: 0 });
      g.fillStyle = '#fff';
      circlePath(g, r * 0.74, -r * 0.16, Math.max(1, r * 0.07));
      g.fill();
      break;
    }
  }
  g.restore();
}

export const count: ChallengeDef = {
  id: 'count',
  title: 'How Many?',
  prompt: 'How many?',
  emoji: '🔢',
  color: PAL.sun,
  revealMs: 2500,
  create(env: ChallengeEnv) {
    const { L, kind, noun, n, range } = countVariant(env.rng, env.level);
    const flashT = [1.5, 1.25, 1.2, 1.1, 1.0][L];
    const { objs, rr } = scatter(env.rng, n, kind);
    // numbering order: snake through rows
    const band = rr * 2.6;
    const order = objs
      .map((o, i) => ({ i, row: Math.floor(o.v / band), u: o.u }))
      .sort((a, b) => a.row - b.row || (a.row % 2 ? b.u - a.u : a.u - b.u))
      .map((x) => x.i);
    const numberOf = new Array<number>(n);
    order.forEach((idx, k) => (numberOf[idx] = k + 1));

    let started = false;
    type Phase = 'intro' | 'lift' | 'show' | 'drop' | 'shrink' | 'pick' | 'reveal';
    let phase: Phase = 'intro';
    let ph = 0; // time in phase
    let clock = 0;
    let value = Math.round((range[0] + range[1]) / 2 / 5) * 5;
    let bumpT = -9;
    let bumpDir = 0;
    let dragging = false;
    let dragY = 0;
    let acc = 0;
    let holdDir = 0;
    let holdT = 0;
    let nextRep = 0;
    let pressed: '' | 'minus' | 'plus' | 'ok' = '';
    let guess = 0;
    let numbered = 0;
    let lastCountSfx = -9;
    let finalSaid = false;
    let finished = false;

    const perItem = clamp(1.3 / n, 0.022, 0.07);
    const numberStart = 0.75;
    const numberEnd = numberStart + n * perItem;

    // ── layout ──
    const trayFull = () => {
      const a = env.area;
      const S = Math.min(a.w - 40, a.h - 30, 470);
      return { x: a.x + (a.w - S) / 2, y: a.y + (a.h - S) / 2, S };
    };
    const trayPick = () => {
      const a = env.area;
      const S = Math.min(a.w * 0.6, a.h * 0.4, 300);
      return { x: a.x + (a.w - S) / 2, y: a.y + 6, S };
    };
    const trayReveal = () => {
      const a = env.area;
      // smaller than the playing tray so the total card stays in the upper ~70 % (the score card covers the bottom)
      const S = Math.min(a.w - 28, a.h * 0.56, 470);
      return { x: a.x + (a.w - S) / 2, y: a.y + 4, S };
    };
    const mixTray = (A: { x: number; y: number; S: number }, B: { x: number; y: number; S: number }, k: number) => ({
      x: lerp(A.x, B.x, k),
      y: lerp(A.y, B.y, k),
      S: lerp(A.S, B.S, k),
    });
    const tray = () => {
      if (phase === 'shrink') return mixTray(trayFull(), trayPick(), easeInOutCubic(ph / 0.45));
      if (phase === 'pick') return trayPick();
      if (phase === 'reveal') return mixTray(trayPick(), trayReveal(), easeInOutCubic(ph / 0.45));
      return trayFull();
    };
    const picker = () => {
      const a = env.area;
      const tp = trayPick();
      const top = tp.y + tp.S + 14;
      const bottom = a.y + a.h - 4;
      const Hp = bottom - top;
      const wh = clamp(Hp * 0.46, 84, 124);
      const ww = Math.min(a.w * 0.42, 170);
      const bh = clamp(Hp * 0.26, 54, 66);
      const bw = Math.min(a.w * 0.7, 280);
      const gap = Math.max(12, (Hp - wh - bh) * 0.3);
      const y0 = top + (Hp - (wh + gap + bh)) / 2;
      const cx = a.x + a.w / 2;
      const wy = y0 + wh / 2;
      const pr = clamp(wh * 0.3, 26, 36);
      const px = Math.min(ww / 2 + pr + 18, a.w / 2 - pr - 10);
      return { cx, wy, ww, wh, by: y0 + wh + gap + bh / 2, bw, bh, pr, minus: { x: cx - px, y: wy }, plus: { x: cx + px, y: wy } };
    };
    const pickerOffset = () => {
      if (phase === 'shrink') return (1 - easeOutBack(invLerp(0.15, 0.45, ph), 1.3)) * env.area.h * 0.6;
      if (phase === 'pick') return 0;
      if (phase === 'reveal') return easeInOutCubic(invLerp(0, 0.35, ph)) * env.area.h * 0.7;
      return env.area.h;
    };

    const go = (p: Phase) => {
      phase = p;
      ph = 0;
    };

    const step = (d: number) => {
      const nv = clamp(value + d, 1, 199);
      if (nv === value) return;
      value = nv;
      bumpT = clock;
      bumpDir = d;
      env.sfx.slider(clamp(value / 100, 0, 1));
      env.haptic.tick();
    };

    const submit = () => {
      guess = value;
      go('reveal');
      numbered = 0;
      env.sfx.tap();
      env.haptic.thud();
      env.hint('Let’s count!');
      if (finished) return;
      finished = true;
      const d = guess - n;
      env.finish({
        score: countScore(guess, n),
        detail: d === 0 ? `exactly ${n}!` : `you said ${guess} · there were ${n}`,
      });
    };

    const inCircle = (p: Pt, c: Pt, r: number) => Math.hypot(p.x - c.x, p.y - c.y) <= r;
    const inRect = (p: Pt, x: number, y: number, w: number, h: number) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

    // ── cloth ──
    const clothRect = (t: { x: number; y: number; S: number }) => {
      const pad = t.S * 0.025;
      return { x: t.x - pad, y: t.y - pad * 0.6, w: t.S + pad * 2, h: t.S + pad * 1.8 };
    };
    /** 1 = on the mat, 0 = gone above the screen. */
    const clothK = () => {
      switch (phase) {
        case 'intro':
          return 1;
        case 'lift':
          return 1 - easeInOutCubic(invLerp(0.25, 0.6, ph));
        case 'show':
          return 0;
        case 'drop':
          return easeOutBack(invLerp(0, 0.32, ph), 1.2);
        case 'shrink':
        case 'pick':
          return 1;
        case 'reveal':
          return 1 - easeInOutCubic(invLerp(0.3, 0.7, ph));
      }
    };
    const clothPath = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
      const rad = Math.min(w, h) * 0.06;
      const sc = 9;
      const sw = w / sc;
      const amp = Math.max(4, h * 0.022);
      g.beginPath();
      g.moveTo(x + rad, y);
      g.lineTo(x + w - rad, y);
      g.quadraticCurveTo(x + w, y, x + w, y + rad);
      g.lineTo(x + w, y + h - amp);
      for (let i = sc - 1; i >= 0; i--) {
        const x0 = x + (i + 1) * sw;
        const x1 = x + i * sw;
        g.quadraticCurveTo((x0 + x1) / 2, y + h + amp, x1, y + h - amp);
      }
      g.lineTo(x, y + rad);
      g.quadraticCurveTo(x, y, x + rad, y);
      g.closePath();
    };
    const drawCloth = (g: CanvasRenderingContext2D, t: { x: number; y: number; S: number }, k: number, wobble: number) => {
      if (k <= 0.001) return;
      const c = clothRect(t);
      const off = (1 - k) * (c.y + c.h - env.area.y + env.area.h * 0.35 + 40);
      g.save();
      g.translate(c.x + c.w / 2, c.y + c.h / 2 - off);
      g.rotate((1 - k) * -0.25 + wobble);
      g.translate(-c.w / 2, -c.h / 2);
      const p = () => clothPath(g, 0, 0, c.w, c.h);
      sticker(g, p, PAL.white, { lw: 4, drop: 7 });
      g.save();
      p();
      g.clip();
      const cell = c.w / 8;
      g.fillStyle = alpha(PAL.sun, 0.55);
      for (let i = 0; i < 9; i++) g.fillRect(i * cell, -5, cell / 2, c.h + 10);
      for (let j = 0; j < 12; j++) g.fillRect(-5, j * cell, c.w + 10, cell / 2);
      // soft folds
      const grd = g.createLinearGradient(0, 0, c.w, 0);
      grd.addColorStop(0, 'rgba(42,31,61,0.10)');
      grd.addColorStop(0.18, 'rgba(42,31,61,0)');
      grd.addColorStop(0.82, 'rgba(42,31,61,0)');
      grd.addColorStop(1, 'rgba(42,31,61,0.10)');
      g.fillStyle = grd;
      g.fillRect(0, 0, c.w, c.h + 10);
      g.restore();
      p();
      g.lineWidth = 4;
      g.strokeStyle = PAL.ink;
      g.lineJoin = 'round';
      g.stroke();
      // the big question mark badge
      const br = Math.min(c.w, c.h) * 0.16;
      stickerCircle(g, c.w / 2, c.h * 0.47, br, PAL.sun, { lw: 4, drop: 5 });
      text(g, '?', c.w / 2, c.h * 0.47 + br * 0.06, { size: br * 1.35, weight: 700, color: PAL.white, outline: 3.5 });
      g.restore();
    };

    const run: ChallengeRun = {
      prompt: `How many ${noun}?`,
      start() {
        started = true;
        go('lift');
        env.hint('Watch!');
      },
      update(dt) {
        clock += dt;
        ph += dt;
        const prev = ph - dt;
        const cross = (t: number) => prev < t && ph >= t;
        if (phase === 'lift') {
          if (cross(0.25)) env.sfx.whoosh();
          if (cross(0.42)) env.sfx.flash();
          if (ph >= 0.6) go('show');
        } else if (phase === 'show') {
          if (ph >= flashT) {
            go('drop');
            env.sfx.hide();
          }
        } else if (phase === 'drop') {
          if (cross(0.24)) {
            const t = trayFull();
            env.sfx.thud(0.6);
            env.haptic.thud();
            env.fx.shake(4);
            env.fx.burst(t.x + 6, t.y + t.S, { n: 8, kind: 'puff', colors: [PAL.cream, PAL.white], speed: 120, size: 12 });
            env.fx.burst(t.x + t.S - 6, t.y + t.S, { n: 8, kind: 'puff', colors: [PAL.cream, PAL.white], speed: 120, size: 12 });
          }
          if (ph >= 0.45) {
            go('shrink');
            env.sfx.whoosh();
          }
        } else if (phase === 'shrink') {
          if (ph >= 0.45) {
            go('pick');
            env.hint('Pick a number, then tap “That’s it!”');
          }
        } else if (phase === 'pick') {
          if (holdDir) {
            holdT += dt;
            if (holdT >= nextRep) {
              step(holdDir);
              nextRep = holdT + (holdT < 1.2 ? 0.11 : holdT < 2.2 ? 0.06 : 0.035);
            }
          }
          if (!dragging) acc *= Math.exp(-dt * 18);
        } else if (phase === 'reveal') {
          if (cross(0.3)) env.sfx.whoosh();
          if (cross(0.45)) env.sfx.reveal();
          const want = ph < numberStart ? 0 : Math.min(n, Math.floor((ph - numberStart) / perItem) + 1);
          while (numbered < want) {
            numbered++;
            if (clock - lastCountSfx > 0.055 || numbered === n) {
              lastCountSfx = clock;
              env.sfx.count(numbered);
            }
          }
          if (!finalSaid && ph >= numberEnd + 0.12) {
            finalSaid = true;
            const t = trayReveal();
            const y = t.y + t.S + 44;
            env.sfx.pop();
            env.haptic.success();
            env.fx.burst(env.area.x + env.area.w / 2, y, { n: 22, colors: [PAL.sun, PAL.white, PAL.tangerine], speed: 340, size: 7 });
            if (guess === n) env.fx.sparkle(env.area.x + env.area.w / 2, y, 36);
          }
        }
      },
      down(p) {
        if (!started || phase !== 'pick') return;
        const P = picker();
        const hitR = P.pr * 1.3;
        if (inCircle(p, P.minus, hitR) || inCircle(p, P.plus, hitR)) {
          const d = inCircle(p, P.minus, hitR) ? -1 : 1;
          pressed = d < 0 ? 'minus' : 'plus';
          step(d);
          holdDir = d;
          holdT = 0;
          nextRep = 0.4;
          return;
        }
        if (inRect(p, P.cx - P.ww / 2 - 10, P.wy - P.wh / 2 - 14, P.ww + 20, P.wh + 28)) {
          dragging = true;
          dragY = p.y;
          acc = 0;
          env.sfx.tap();
          return;
        }
        if (inRect(p, P.cx - P.bw / 2 - 6, P.by - P.bh / 2 - 8, P.bw + 12, P.bh + 16)) {
          if (ph < 0.3) return;
          pressed = 'ok';
          env.haptic.tick();
        }
      },
      move(p) {
        if (!dragging || phase !== 'pick') return;
        const STEP = 20;
        acc += (dragY - p.y) / STEP;
        dragY = p.y;
        while (acc >= 1) {
          acc -= 1;
          step(1);
        }
        while (acc <= -1) {
          acc += 1;
          step(-1);
        }
      },
      up(p) {
        if (phase !== 'pick') return;
        const P = picker();
        if (pressed === 'ok' && inRect(p, P.cx - P.bw / 2 - 14, P.by - P.bh / 2 - 16, P.bw + 28, P.bh + 32)) {
          pressed = '';
          submit();
          return;
        }
        pressed = '';
        holdDir = 0;
        dragging = false;
      },
      draw(g) {
        const t = tray();
        const a = env.area;
        const cx = a.x + a.w / 2;

        // ── placemat ──
        stickerRect(g, t.x, t.y, t.S, t.S, t.S * 0.07, shade(PAL.sun, 0.72), { lw: 4, drop: 6 });
        g.save();
        g.setLineDash([7, 6]);
        g.strokeStyle = alpha(shade(PAL.sun, -0.25), 0.7);
        g.lineWidth = 2.5;
        rrPath(g, t.x + t.S * 0.035, t.y + t.S * 0.035, t.S * 0.93, t.S * 0.93, t.S * 0.05);
        g.stroke();
        g.restore();

        // ── objects (only after start, and only while the cloth is not fully over them) ──
        const ck = clothK();
        const objsVisible = phase === 'lift' || phase === 'show' || phase === 'drop' || phase === 'reveal';
        if (started && objsVisible && ck < 1) {
          const r0 = rr * t.S;
          for (let i = 0; i < n; i++) {
            const o = objs[i];
            let s = o.s;
            if (phase === 'lift') s *= lerp(0.85, 1, easeOutBack(invLerp(0.35, 0.6, ph), 3));
            const num = numberOf[i];
            if (phase === 'reveal' && num <= numbered) {
              const k = clamp((ph - numberStart - (num - 1) * perItem) / 0.16, 0, 1);
              s *= 1 + Math.sin(k * Math.PI) * 0.22;
            }
            drawObj(g, kind, o, t.x + o.u * t.S, t.y + o.v * t.S, r0 * s);
          }
          if (phase === 'reveal') {
            for (let i = 0; i < n; i++) {
              const num = numberOf[i];
              if (num > numbered) continue;
              const o = objs[i];
              const k = easeOutBack(clamp((ph - numberStart - (num - 1) * perItem) / 0.14, 0, 1), 2.4);
              // badges stay readable on a small phone after the scene scales down for the score card (≥ 17 px text)
              const base = Math.max(13, r0 * 0.5);
              const br = base * k;
              const x = t.x + o.u * t.S + r0 * 0.42;
              const y = t.y + o.v * t.S - r0 * 0.42;
              stickerCircle(g, x, y, br, num === n ? PAL.tomato : PAL.ink, { lw: 2, drop: 2, stroke: PAL.white });
              if (k > 0.3) text(g, String(num), x, y + br * 0.06, { size: Math.max(17, base * (num >= 10 ? 1.0 : 1.2)) * k, weight: 700, color: PAL.white });
            }
          }
        }

        // ── cloth ──
        const wob = phase === 'lift' && ph < 0.25 ? Math.sin(ph * 60) * 0.015 * (1 - ph / 0.25) : 0;
        drawCloth(g, t, ck, wob);

        // ── picker ──
        const off = pickerOffset();
        if (off < a.h * 0.69) {
          const P = picker();
          g.save();
          g.translate(0, off);
          // wheel
          const wx = P.cx - P.ww / 2;
          const wy0 = P.wy - P.wh / 2;
          stickerRect(g, wx - 8, wy0 - 8, P.ww + 16, P.wh + 16, 24, PAL.sun, { lw: 4, drop: 6 });
          stickerRect(g, wx, wy0, P.ww, P.wh, 18, PAL.white, { lw: 3, drop: 0 });
          g.save();
          rrPath(g, wx, wy0, P.ww, P.wh, 18);
          g.clip();
          const bk = clamp((clock - bumpT) / 0.12, 0, 1);
          const roll = acc - (dragging ? 0 : (1 - easeOutCubic(bk)) * bumpDir);
          const rowH = P.wh * 0.42;
          for (let d = -2; d <= 2; d++) {
            const v = value + d;
            if (v < 1 || v > 199) continue;
            const y = P.wy + (d - roll) * rowH;
            const dist = Math.abs(d - roll);
            const sz = P.wh * lerp(0.56, 0.3, clamp(dist, 0, 1));
            g.save();
            g.globalAlpha = clamp(1 - dist * 0.55, 0, 1);
            text(g, String(v), P.cx, y + sz * 0.04, { size: sz, weight: 700, color: dist < 0.5 ? PAL.ink : PAL.inkSoft });
            g.restore();
          }
          // drum shading top & bottom
          const grd = g.createLinearGradient(0, wy0, 0, wy0 + P.wh);
          grd.addColorStop(0, 'rgba(255,201,60,0.45)');
          grd.addColorStop(0.25, 'rgba(255,255,255,0)');
          grd.addColorStop(0.75, 'rgba(255,255,255,0)');
          grd.addColorStop(1, 'rgba(255,201,60,0.45)');
          g.fillStyle = grd;
          g.fillRect(wx, wy0, P.ww, P.wh);
          g.restore();
          stickerRect(g, wx, wy0, P.ww, P.wh, 18, 'rgba(0,0,0,0)', { lw: 3, drop: 0 });
          // tiny chevrons: drag me
          g.save();
          g.strokeStyle = alpha(PAL.ink, 0.35);
          g.lineWidth = 2.5;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          const chx = wx + P.ww - 14;
          for (const s of [-1, 1]) {
            const y = P.wy + s * P.wh * 0.3;
            g.beginPath();
            g.moveTo(chx - 5, y + s * -3);
            g.lineTo(chx, y + s * 3);
            g.lineTo(chx + 5, y + s * -3);
            g.stroke();
          }
          g.restore();
          // − and +
          for (const which of ['minus', 'plus'] as const) {
            const c = P[which];
            const dn = pressed === which ? 3 : 0;
            stickerCircle(g, c.x, c.y + dn, P.pr, PAL.sun, { lw: 4, drop: 6 - dn });
            shine(g, c.x, c.y + dn, P.pr, 0.5);
            const bar = P.pr * 0.95;
            const th = P.pr * 0.3;
            const glyph = () => {
              g.beginPath();
              g.roundRect(c.x - bar / 2, c.y + dn - th / 2, bar, th, th / 2);
              if (which === 'plus') g.roundRect(c.x - th / 2, c.y + dn - bar / 2, th, bar, th / 2);
            };
            g.save();
            glyph();
            g.lineWidth = 5;
            g.strokeStyle = PAL.ink;
            g.lineJoin = 'round';
            g.stroke();
            glyph();
            g.fillStyle = PAL.white;
            g.fill();
            g.restore();
          }
          // That's it!
          {
            const dn = pressed === 'ok' ? 4 : 0;
            const ready = phase === 'pick';
            g.save();
            g.globalAlpha = ready ? 1 : 0.9;
            stickerRect(g, P.cx - P.bw / 2, P.by - P.bh / 2 + dn, P.bw, P.bh, P.bh / 2, PAL.mint, { lw: 4, drop: 6 - dn });
            g.globalAlpha = 0.35;
            g.fillStyle = '#fff';
            rrPath(g, P.cx - P.bw / 2 + P.bh * 0.4, P.by - P.bh / 2 + dn + 7, P.bw - P.bh * 0.8, P.bh * 0.15, P.bh * 0.08);
            g.fill();
            g.restore();
            text(g, 'That’s it!', P.cx, P.by + dn + 1, { size: P.bh * 0.42, weight: 700, color: PAL.white, outline: 3.5 });
          }
          g.restore();
        }

        // ── the total ──
        if (phase === 'reveal' && numbered > 0) {
          const tr = trayReveal();
          const y = tr.y + tr.S + Math.min(40, (a.y + a.h - tr.y - tr.S) * 0.4);
          const done = ph >= numberEnd + 0.12;
          const fk = done ? easeOutBack(clamp((ph - numberEnd - 0.12) / 0.3, 0, 1), 2.4) : 0;
          const tick = clamp((clock - lastCountSfx) / 0.08, 0, 1);
          const size = 44 + fk * 14 + (1 - tick) * 4;
          const exact = guess === n;
          if (!done) {
            text(g, String(numbered), cx, y, { size, weight: 700, color: PAL.sun, outline: 4, drop: 4 });
          } else {
            g.save();
            g.translate(cx, y);
            g.rotate(-0.03 * fk);
            const w = Math.min(a.w - 40, 290);
            const h = 76;
            const d = guess - n;
            const col = exact ? PAL.mint : Math.abs(d) / n <= 0.1 ? PAL.sun : Math.abs(d) / n <= 0.25 ? PAL.tangerine : PAL.coral;
            g.scale(lerp(0.6, 1, fk), lerp(0.6, 1, fk));
            stickerRect(g, -w / 2, -h / 2, w, h, 22, col, { lw: 4, drop: 6 });
            text(g, exact ? `${n}! Exactly!` : `${n} ${noun}`, 0, -10, { size: 32, weight: 700, color: PAL.white, outline: 3.5 });
            text(g, exact ? 'you nailed it' : `you said ${guess} (${d > 0 ? '+' : '−'}${Math.abs(d)})`, 0, 22, { size: 18, weight: 600, color: PAL.ink });
            g.restore();
          }
        }
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Headless checks only: layout of the picker and the true count. */
        debug: () => ({ n, value, phase, picker: picker() }),
      });
    }
    return run;
  },
};
