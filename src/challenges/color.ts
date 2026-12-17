// Remember this color: a paint chip flashes a color, wipes away, and the player mixes it back with three chunky
// sliders (hue, vividness, brightness). Score = perceptual distance in OKLab (ΔE_ok). Reveal: the target chip slides
// back in next to the player's mix ("Yours | Target") and ghost knobs show where each slider should have been.

import type { ChallengeDef, ChallengeEnv, ChallengeRun, Pt, Rect } from '../core/types.ts';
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
  shine,
  sticker,
  stickerCircle,
  stickerRect,
  text,
} from '../core/draw.ts';

// ── color math ────────────────────────────────────────────────────────────────────────────────────────────────
type V3 = [number, number, number];

/** h, s, v in 0..1 → sRGB 0..1 */
function hsv(h: number, s: number, v: number): V3 {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0:
      return [v, t, p];
    case 1:
      return [q, v, p];
    case 2:
      return [p, v, t];
    case 3:
      return [p, q, v];
    case 4:
      return [t, p, v];
    default:
      return [v, p, q];
  }
}

const css = (c: V3, a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
const hsvCss = (h: number, s: number, v: number, a = 1) => css(hsv(h, s, v), a);

function toLin(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** sRGB 0..1 → OKLab (Björn Ottosson). */
function oklab(c: V3): V3 {
  const r = toLin(c[0]),
    g = toLin(c[1]),
    b = toLin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** ΔE_ok → score. Calibrated: 0 → 100, 0.03 → 92, 0.08 → 75, 0.2 → 30. */
const KNOTS: [number, number][] = [
  [0, 100],
  [0.03, 92],
  [0.08, 75],
  [0.2, 30],
  [0.32, 8],
  [0.45, 0],
];
function scoreOf(d: number) {
  for (let i = 1; i < KNOTS.length; i++) {
    const [x0, y0] = KNOTS[i - 1];
    const [x1, y1] = KNOTS[i];
    if (d <= x1) return lerp(y0, y1, (d - x0) / (x1 - x0));
  }
  return 0;
}

const FAMILIES: [string, number][] = [
  ['red', 0],
  ['orange', 30],
  ['yellow', 55],
  ['green', 115],
  ['teal', 175],
  ['blue', 220],
  ['purple', 275],
  ['pink', 320],
];
function familyIdx(hDeg: number) {
  let best = 0,
    bd = 999;
  FAMILIES.forEach(([, c], i) => {
    let d = Math.abs(hDeg - c);
    d = Math.min(d, 360 - d);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** Human words for the biggest difference. */
function describe(t: { h: number; s: number; v: number }, p: { h: number; s: number; v: number }, d: number) {
  if (d < 0.012) return 'Practically identical!';
  const lt = oklab(hsv(t.h, t.s, t.v));
  const lp = oklab(hsv(p.h, p.s, p.v));
  const dL = lp[0] - lt[0];
  const ct = Math.hypot(lt[1], lt[2]);
  const cp = Math.hypot(lp[1], lp[2]);
  const dC = cp - ct;
  const dH = Math.sqrt(Math.max(0, d * d - dL * dL - dC * dC));
  let hd = (p.h - t.h) * 360;
  if (hd > 180) hd -= 360;
  if (hd < -180) hd += 360;
  const fi = familyIdx(t.h * 360);
  const fp = familyIdx(p.h * 360);
  const lean = fp !== fi ? FAMILIES[fp][0] : FAMILIES[(fi + (hd > 0 ? 1 : FAMILIES.length - 1)) % FAMILIES.length][0];
  const parts: [number, string][] = [
    [Math.abs(dL), dL > 0 ? 'too light' : 'too dark'],
    [Math.abs(dC), dC > 0 ? 'too vivid' : 'too dull'],
    [dH, `leans ${lean}`],
  ];
  parts.sort((a, b) => b[0] - a[0]);
  const lead = d < 0.04 ? 'A touch ' : d < 0.1 ? 'A bit ' : '';
  let s = parts[0][1];
  if (lead && !s.startsWith('leans')) s = lead + s;
  else if (lead) s = `${lead.trim()}: ${s}`;
  if (parts[1][0] > parts[0][0] * 0.6) s += `, ${parts[1][1]}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── shapes ────────────────────────────────────────────────────────────────────────────────────────────────────
function blobPath(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, t: number, wob: number) {
  g.beginPath();
  const n = 72;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k =
      1 +
      0.045 * Math.sin(3 * a + t * 1.7) +
      0.03 * Math.sin(5 * a - t * 2.3 + 1) +
      wob * (0.09 * Math.sin(4 * a + t * 19) + 0.05 * Math.sin(7 * a - t * 23));
    const x = cx + Math.cos(a) * r * k;
    const y = cy + Math.sin(a) * r * k * 0.94;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
}

const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });
const inRect = (p: Pt, r: Rect, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

type Phase = 'intro' | 'show' | 'wipe' | 'move' | 'mix' | 'done';
const LABELS = ['Color', 'Vivid', 'Light'];

export const color: ChallengeDef = {
  id: 'color',
  title: 'Color Memory',
  prompt: 'Remember this color',
  emoji: '🎨',
  color: PAL.grape,
  revealMs: 1500,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const lv = clamp(env.level, 0, 5);
    // ── the target: pleasant, never near-gray ──
    const tgt = { h: 0, s: 0, v: 0 };
    for (let tries = 0; tries < 40; tries++) {
      tgt.h = rng.next();
      tgt.s = rng.range(0.52 - lv * 0.035, 0.94);
      tgt.v = rng.range(0.6 - lv * 0.02, 0.96);
      const hd = tgt.h * 360;
      if (hd > 40 && hd < 80) tgt.v = Math.max(tgt.v, 0.86); // no olive mud
      if (hd > 15 && hd < 40 && tgt.v < 0.7) tgt.v += 0.15; // no brown mud
      const lab = oklab(hsv(tgt.h, tgt.s, tgt.v));
      if (Math.hypot(lab[1], lab[2]) > 0.085 && lab[0] > 0.45) break;
    }
    const chipNo = rng.int(1000, 9899);
    // the player's starting mix: opposite-ish hue, middle vividness/brightness
    const val = [(tgt.h + 0.5 + rng.range(-0.18, 0.18) + 1) % 1, rng.range(0.38, 0.55), rng.range(0.55, 0.72)];
    const showS = clamp(2.5 - (lv - 1) * 0.15, 1.9, 3.0);

    let phase: Phase = 'intro';
    let t = 0; // runs from create (idle anims)
    let pt = 0; // time in current phase
    let active = -1;
    let touched = false;
    let pressed = false;
    let warn = '';
    let warnT = 0;
    let jig = 0; // blob wobble energy
    const lastQ = [-1, -1, -1];
    const lastTick = [-1, -1, -1];
    let score = 0;
    let dE = 0;
    let snapped = false;
    let badged = false;

    const setPhase = (p: Phase) => {
      phase = p;
      pt = 0;
    };

    // ── layout (every frame: env.area may change) ──
    const L = () => {
      const A = env.area;
      const cx = A.x + A.w / 2;
      const pad = clamp(A.h * 0.028, 8, 18);
      const btnH = clamp(A.h * 0.105, 50, 62);
      const rowH = clamp(A.h * 0.13, 56, 78);
      const trackW = Math.min(A.w - 64, 340);
      const avail = A.h - btnH - rowH * 3 - pad * 4;
      const chipH = clamp(avail, 112, 230);
      const chipW = Math.min(trackW, chipH * 1.35);
      const total = chipH + rowH * 3 + btnH + pad * 3;
      const y0 = A.y + Math.max(0, (A.h - total) / 2);
      const mixChip: Rect = { x: cx - chipW / 2, y: y0, w: chipW, h: chipH };
      const rows = [0, 1, 2].map((i) => y0 + chipH + pad + rowH * i + rowH * 0.62);
      const btnW = Math.min(trackW, 260);
      const btn: Rect = { x: cx - btnW / 2, y: y0 + chipH + pad * 2 + rowH * 3, w: btnW, h: btnH };
      const bw = Math.min(A.w * 0.7, 280, A.h * 0.62);
      const bh = Math.min(bw * 1.22, A.h * 0.86);
      const bigChip: Rect = { x: cx - bw / 2, y: A.y + (A.h - bh) / 2, w: bw, h: bh };
      const sw = Math.min(A.w - 36, 360);
      const splitChip: Rect = { x: cx - sw / 2, y: y0, w: sw, h: chipH };
      return { A, cx, rowH, trackW, trackX: cx - trackW / 2, rows, btn, mixChip, bigChip, splitChip };
    };

    const finish = () => {
      if (phase !== 'mix') return;
      const pl = { h: val[0], s: val[1], v: val[2] };
      const a = oklab(hsv(tgt.h, tgt.s, tgt.v));
      const b = oklab(hsv(pl.h, pl.s, pl.v));
      dE = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      score = clamp(scoreOf(dE), 0, 100);
      active = -1;
      setPhase('done');
      env.sfx.whoosh();
      env.sfx.reveal();
      env.hint('Yours vs the real one');
      env.finish({ score, detail: describe(tgt, pl, dE) });
    };

    const setVal = (i: number, x: number) => {
      const l = L();
      const v = clamp((x - l.trackX) / l.trackW, 0, 1);
      const before = val[i];
      val[i] = v;
      if (Math.abs(v - before) > 0.0005) touched = true;
      jig = Math.min(1, jig + Math.abs(v - before) * 3);
      const q = Math.round(v * 48);
      if (q !== lastQ[i]) {
        lastQ[i] = q;
        env.sfx.slider(v);
        const q3 = Math.round(v * 16);
        if (q3 !== lastTick[i]) {
          lastTick[i] = q3;
          env.haptic.tick();
        }
      }
    };

    const drawCardBase = (g: CanvasRenderingContext2D, r: Rect) => {
      stickerRect(g, r.x, r.y, r.w, r.h, 18, PAL.cream, { drop: 5 });
    };
    const stripH = (r: Rect) => clamp(r.h * 0.16, 26, 40);

    /** Paint chip with a flat swatch. */
    const drawSwatch = (g: CanvasRenderingContext2D, r: Rect, fill: string) => {
      const ins = 9;
      const sh = stripH(r);
      g.save();
      rrPath(g, r.x + ins, r.y + ins, r.w - ins * 2, r.h - ins * 2 - sh, 11);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = alpha(PAL.ink, 0.85);
      g.stroke();
      g.restore();
    };

    const drawStripText = (g: CanvasRenderingContext2D, r: Rect, left: string, right: string) => {
      const sh = stripH(r);
      const y = r.y + r.h - 9 - sh / 2 + 2;
      const fs = clamp(sh * 0.45, 13, 17);
      text(g, left, r.x + 16, y, { size: fs, weight: 700, color: PAL.ink, align: 'left' });
      text(g, right, r.x + r.w - 16, y, { size: fs, weight: 500, color: PAL.inkSoft, align: 'right' });
    };

    const drawMystery = (g: CanvasRenderingContext2D, r: Rect) => {
      const ins = 9;
      const sh = stripH(r);
      const ir = { x: r.x + ins, y: r.y + ins, w: r.w - ins * 2, h: r.h - ins * 2 - sh };
      g.save();
      rrPath(g, ir.x, ir.y, ir.w, ir.h, 11);
      g.fillStyle = PAL.paperDeep;
      g.fill();
      g.clip();
      // soft diagonal stripes
      g.strokeStyle = alpha(PAL.dots, 0.9);
      g.lineWidth = 9;
      for (let x = ir.x - ir.h; x < ir.x + ir.w + ir.h; x += 26) {
        g.beginPath();
        g.moveTo(x, ir.y + ir.h);
        g.lineTo(x + ir.h, ir.y);
        g.stroke();
      }
      g.restore();
      g.save();
      rrPath(g, ir.x, ir.y, ir.w, ir.h, 11);
      g.lineWidth = 2.5;
      g.strokeStyle = alpha(PAL.ink, 0.85);
      g.stroke();
      g.restore();
      // a little palette of tiny paint dots + a big "?"
      const cx = ir.x + ir.w / 2,
        cy = ir.y + ir.h / 2;
      const s = Math.min(ir.w, ir.h);
      const bob = Math.sin(t * 2.2) * 3;
      const dots = [PAL.coral, PAL.sun, PAL.mint, PAL.sky, PAL.grape];
      dots.forEach((c, i) => {
        const a = -Math.PI * 0.95 + (i / (dots.length - 1)) * Math.PI * 0.9 + Math.sin(t * 1.4 + i) * 0.03;
        stickerCircle(g, cx + Math.cos(a) * s * 0.36, cy + s * 0.08 + Math.sin(a) * s * 0.36, s * 0.065, c, { lw: 2.5, drop: 2 });
      });
      text(g, '?', cx, cy + s * 0.06 + bob, { size: s * 0.42, weight: 700, color: PAL.grape, outline: 4, drop: 4 });
    };

    const drawSlider = (g: CanvasRenderingContext2D, l: ReturnType<typeof L>, i: number, k: number) => {
      if (k <= 0) return;
      const y = l.rows[i];
      const th = clamp(l.rowH * 0.36, 22, 28);
      const x = l.trackX,
        w = l.trackW;
      g.save();
      g.globalAlpha = clamp(k * 1.5, 0, 1);
      g.translate(0, (1 - easeOutBack(k)) * 40);
      text(g, LABELS[i], x + 4, y - th / 2 - 12, { size: 17, weight: 700, color: PAL.inkSoft, align: 'left' });
      const grd = g.createLinearGradient(x, 0, x + w, 0);
      const [H, S, V] = val;
      if (i === 0) for (let j = 0; j <= 12; j++) grd.addColorStop(j / 12, hsvCss(j / 12, Math.max(S, 0.35), Math.max(V, 0.45)));
      else if (i === 1) for (let j = 0; j <= 6; j++) grd.addColorStop(j / 6, hsvCss(H, j / 6, V));
      else for (let j = 0; j <= 6; j++) grd.addColorStop(j / 6, hsvCss(H, S, j / 6));
      sticker(g, () => rrPath(g, x, y - th / 2, w, th, th / 2), grd, { lw: 3, drop: 3 });
      // ghost knob at the target (reveal)
      if (phase === 'done') {
        const gk = easeOutBack(invLerp(0.25 + i * 0.12, 0.6 + i * 0.12, pt));
        if (gk > 0) {
          const tv = [tgt.h, tgt.s, tgt.v][i];
          const gx = x + tv * w;
          g.save();
          g.translate(gx, y);
          g.scale(gk, gk);
          g.setLineDash([5, 4]);
          g.lineWidth = 3;
          g.strokeStyle = PAL.ink;
          g.fillStyle = alpha('#ffffff', 0.35);
          g.beginPath();
          g.arc(0, 0, th * 0.78, 0, Math.PI * 2);
          g.fill();
          g.stroke();
          g.setLineDash([]);
          // little flag "T"
          sticker(g, () => {
            g.beginPath();
            g.moveTo(0, -th * 0.78 - 2);
            g.lineTo(-7, -th * 0.78 - 12);
            g.lineTo(7, -th * 0.78 - 12);
            g.closePath();
          }, PAL.ink, { lw: 0, drop: 0 });
          g.restore();
        }
      }
      // knob
      const kx = x + val[i] * w;
      const kr = th * 0.78 * (active === i ? 1.16 : 1);
      const kc = i === 0 ? hsvCss(H, Math.max(S, 0.35), Math.max(V, 0.45)) : hsvCss(H, S, V);
      stickerCircle(g, kx, y, kr, PAL.white, { lw: 3.5, drop: active === i ? 5 : 3 });
      stickerCircle(g, kx, y, kr * 0.62, kc, { lw: 2.5, drop: 0 });
      g.restore();
    };

    const run: ChallengeRun = {
      prompt: 'Remember this color',
      start() {
        setPhase('show');
        env.sfx.flash();
        env.haptic.tick();
        env.hint('Remember it!');
        const l = L();
        env.fx.ring(l.cx, l.bigChip.y + l.bigChip.h / 2, PAL.grape, 20, l.bigChip.w * 0.7, 0.5, 5);
      },
      update(dt) {
        t += dt;
        pt += dt;
        if (warnT > 0) warnT -= dt;
        jig = Math.max(0, jig - dt * 2.2);
        if (phase === 'show' && pt >= showS) {
          setPhase('wipe');
          env.sfx.hide();
          env.haptic.tick();
        } else if (phase === 'wipe' && pt >= 0.55) {
          setPhase('move');
          env.sfx.whoosh();
        } else if (phase === 'move' && pt >= 0.5) {
          setPhase('mix');
          env.sfx.pop();
          env.hint('Now mix it!');
        }
        if (phase === 'done') {
          if (!snapped && pt >= 0.78) {
            snapped = true;
            env.sfx.snap();
            env.haptic.thud();
            const l = L();
            env.fx.shake(4);
            env.fx.burst(l.cx, l.splitChip.y + l.splitChip.h / 2, { n: 12, kind: 'dot', colors: [hsvCss(tgt.h, tgt.s, tgt.v), hsvCss(val[0], val[1], val[2]), '#ffffff'], speed: 260, size: 7, life: 0.45, gravity: 200 });
          }
          if (!badged && pt >= 0.95) {
            badged = true;
            env.sfx.pop();
            if (score >= 95) env.haptic.success();
          }
        }
      },
      down(p) {
        if (phase !== 'mix') return;
        const l = L();
        if (inRect(p, l.btn, 6)) {
          pressed = true;
          env.haptic.tick();
          return;
        }
        for (let i = 0; i < 3; i++) {
          if (Math.abs(p.y - l.rows[i]) < l.rowH * 0.5 && p.x > l.trackX - 30 && p.x < l.trackX + l.trackW + 30) {
            active = i;
            env.sfx.tap();
            setVal(i, p.x);
            return;
          }
        }
      },
      move(p) {
        if (phase !== 'mix') return;
        if (active >= 0) setVal(active, p.x);
        if (pressed) pressed = inRect(p, L().btn, 14);
      },
      up(p) {
        if (phase !== 'mix') return;
        if (active >= 0) {
          active = -1;
          return;
        }
        if (pressed) {
          pressed = false;
          if (!inRect(p, L().btn, 14)) return;
          env.sfx.tap();
          if (!touched) {
            warn = 'Move the sliders to mix it first!';
            warnT = 2;
            env.sfx.back();
            env.haptic.warning();
            return;
          }
          finish();
        }
      },
      draw(g) {
        const l = L();
        const playerCss = hsvCss(val[0], val[1], val[2]);
        const tgtCss = hsvCss(tgt.h, tgt.s, tgt.v);

        // ── the chip ──
        if (phase === 'intro' || phase === 'show' || phase === 'wipe') {
          const pop = phase === 'show' ? easeOutBack(Math.min(1, pt / 0.35)) : 1;
          const r = l.bigChip;
          g.save();
          g.translate(r.x + r.w / 2, r.y + r.h / 2);
          g.scale(lerp(0.92, 1, pop), lerp(0.92, 1, pop));
          g.translate(-(r.x + r.w / 2), -(r.y + r.h / 2));
          fanCards(g, r, phase === 'wipe' ? 1 - easeInOutCubic(pt / 0.5) : 1);
          drawCardBase(g, r);
          if (phase === 'intro') {
            drawMystery(g, r);
            drawStripText(g, r, 'SPOT ON PAINTS', 'No. ????');
          } else {
            drawSwatch(g, r, tgtCss);
            drawStripText(g, r, 'SPOT ON PAINTS', `No. ${chipNo}`);
            if (phase === 'show') {
              // draining timer under the strip
              const k = 1 - clamp(pt / showS, 0, 1);
              const bw = r.w - 32;
              g.fillStyle = alpha(PAL.ink, 0.12);
              rrPath(g, r.x + 16, r.y + r.h - 9, bw, 4, 2);
              g.fill();
              g.fillStyle = PAL.grape;
              rrPath(g, r.x + 16, r.y + r.h - 9, bw * k, 4, 2);
              g.fill();
              shineRect(g, r);
            } else {
              // wipe: a squeegee sweeps the paint off top → bottom
              const k = easeInOutCubic(pt / 0.5);
              const ins = 9;
              const sh = stripH(r);
              const top = r.y + ins;
              const hh = r.h - ins * 2 - sh;
              const yy = top + hh * k;
              g.save();
              rrPath(g, r.x + ins, top, r.w - ins * 2, hh, 11);
              g.clip();
              g.fillStyle = PAL.cream;
              g.fillRect(r.x, top - 2, r.w, yy - top + 2);
              g.restore();
              stickerRect(g, r.x - 6, yy - 8, r.w + 12, 16, 8, PAL.grape, { lw: 3, drop: 4 });
            }
          }
          g.restore();
        } else if (phase === 'move' || phase === 'mix') {
          const k = phase === 'move' ? easeInOutCubic(pt / 0.5) : 1;
          const r = lerpRect(l.bigChip, l.mixChip, k);
          drawCardBase(g, r);
          const sh = stripH(r);
          const bcx = r.x + r.w / 2;
          const bcy = r.y + (r.h - sh) / 2 + 3;
          const br = Math.min(r.w, r.h - sh) * 0.36 * (phase === 'move' ? easeOutBack(invLerp(0.2, 1, pt / 0.5)) : 1);
          if (br > 1) {
            sticker(g, () => blobPath(g, bcx, bcy, br, t, jig), playerCss, { lw: 3.5, drop: 4 });
            shine(g, bcx, bcy, br, 0.5);
          }
          drawStripText(g, r, 'Yours', 'mix it!');
        } else {
          // done: split chip "Yours | Target"
          const k = easeInOutCubic(pt / 0.45);
          const r = lerpRect(l.mixChip, l.splitChip, k);
          drawCardBase(g, r);
          const ins = 9;
          const sh = stripH(r);
          const ir = { x: r.x + ins, y: r.y + ins, w: r.w - ins * 2, h: r.h - ins * 2 - sh };
          const half = ir.w / 2;
          // player's paint spreads to fill the left half
          g.save();
          rrPath(g, ir.x, ir.y, ir.w, ir.h, 11);
          g.clip();
          g.beginPath();
          g.rect(ir.x, ir.y, half + 1, ir.h);
          g.clip();
          const bcx = lerp(r.x + r.w / 2, ir.x + half / 2, k);
          const br = lerp(Math.min(r.w, r.h - sh) * 0.36, Math.hypot(half, ir.h) * 1.1, easeOutCubic(pt / 0.5));
          blobPath(g, bcx, ir.y + ir.h / 2, br, t, 0);
          g.fillStyle = playerCss;
          g.fill();
          g.restore();
          // target slides in from the right edge of the screen
          const sk = easeOutBack(invLerp(0.32, 0.8, pt), 1.2);
          const off = (1 - sk) * (env.area.x + env.area.w - ir.x);
          g.save();
          rrPath(g, ir.x, ir.y, ir.w, ir.h, 11);
          g.clip();
          g.fillStyle = tgtCss;
          g.fillRect(ir.x + half + off, ir.y, half + 2, ir.h);
          g.fillStyle = PAL.ink;
          g.fillRect(ir.x + half + off - 1.5, ir.y, 3, ir.h);
          g.restore();
          g.save();
          rrPath(g, ir.x, ir.y, ir.w, ir.h, 11);
          g.lineWidth = 2.5;
          g.strokeStyle = alpha(PAL.ink, 0.85);
          g.stroke();
          g.restore();
          const sy = r.y + r.h - 9 - sh / 2 + 2;
          const fs = clamp(sh * 0.5, 17, 20);
          text(g, 'Yours', ir.x + half / 2, sy, { size: fs, weight: 700 });
          g.save();
          g.globalAlpha = clamp(invLerp(0.5, 0.8, pt), 0, 1);
          text(g, 'Target', ir.x + half * 1.5, sy, { size: fs, weight: 700 });
          g.restore();
          // score badge on the seam
          const bk = easeOutBack(invLerp(0.92, 1.25, pt), 2.2);
          if (bk > 0) {
            const bx = ir.x + half,
              by = ir.y + ir.h * 0.5;
            const rr = clamp(ir.h * 0.2, 22, 34);
            g.save();
            g.translate(bx, by);
            g.scale(bk, bk);
            g.rotate(-0.08);
            stickerCircle(g, 0, 0, rr, PAL.white, { lw: 3.5, drop: 4 });
            text(g, `${Math.floor(score)}%`, 0, 1, { size: rr * 0.66, weight: 700, color: PAL.grape });
            g.restore();
          }
        }

        // ── sliders + button ──
        if (phase === 'move' || phase === 'mix' || phase === 'done') {
          for (let i = 0; i < 3; i++) {
            const k = phase === 'move' ? invLerp(0.15 + i * 0.1, 0.55 + i * 0.1, pt) : phase === 'mix' ? Math.min(1, 0.9 + pt * 2) : 1;
            drawSlider(g, l, i, k);
          }
          const bk = phase === 'move' ? invLerp(0.35, 0.5, pt) : phase === 'mix' ? 1 : 1 - clamp(pt / 0.25, 0, 1);
          if (bk > 0) {
            const b = l.btn;
            const down = pressed ? 3 : 0;
            g.save();
            g.globalAlpha = bk;
            const s = phase === 'move' ? easeOutBack(bk) : 1;
            g.translate(b.x + b.w / 2, b.y + b.h / 2);
            g.scale(s, s);
            g.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
            stickerRect(g, b.x, b.y + down, b.w, b.h, b.h / 2, touched ? PAL.grape : alpha(PAL.grape, 0.75), { drop: 5 - down, lw: 3.5 });
            g.save();
            g.globalAlpha = bk * 0.35;
            rrPath(g, b.x + 10, b.y + down + 6, b.w - 20, b.h * 0.28, b.h * 0.14);
            g.fillStyle = '#fff';
            g.fill();
            g.restore();
            text(g, "That's it!", b.x + b.w / 2, b.y + b.h / 2 + down + 1, { size: clamp(b.h * 0.42, 20, 26), weight: 700, color: PAL.white, outline: 3 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          const b = l.btn;
          text(g, warn, l.cx, b.y - 14, { size: 18, weight: 600, color: PAL.tomato, outline: 0 });
          g.restore();
        }
      },
      dispose() {},
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Test hook (headless checks): target + live layout. */
        debug: () => ({ target: { ...tgt }, val: [...val], phase, layout: L() }),
      });
    }
    return run;
  },
};

function shineRect(g: CanvasRenderingContext2D, r: Rect) {
  // a soft diagonal gloss streak across the swatch
  const ins = 9;
  g.save();
  rrPath(g, r.x + ins, r.y + ins, r.w - ins * 2, r.h * 0.7, 11);
  g.clip();
  g.globalAlpha = 0.11;
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(r.x + r.w * 0.12, r.y);
  g.lineTo(r.x + r.w * 0.34, r.y);
  g.lineTo(r.x - r.w * 0.05, r.y + r.h * 0.5);
  g.lineTo(r.x - r.w * 0.27, r.y + r.h * 0.5);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(r.x + r.w * 0.4, r.y);
  g.lineTo(r.x + r.w * 0.46, r.y);
  g.lineTo(r.x + r.w * 0.07, r.y + r.h * 0.5);
  g.lineTo(r.x + r.w * 0.01, r.y + r.h * 0.5);
  g.closePath();
  g.fill();
  g.restore();
}

/** Two blank chip cards fanned out behind the big one. */
function fanCards(g: CanvasRenderingContext2D, r: Rect, k: number) {
  const cx = r.x + r.w / 2,
    by = r.y + r.h;
  for (const [a, c] of [
    [-0.13, PAL.paperDeep],
    [0.09, PAL.cream],
  ] as const) {
    g.save();
    g.translate(cx, by);
    g.rotate(a * k);
    g.translate(-cx, -by);
    stickerRect(g, r.x, r.y, r.w, r.h, 18, c, { drop: 3, lw: 3 });
    g.restore();
  }
}
