// Challenge icons: one sticker pictogram per challenge, drawn with Canvas 2D paths in the style of core/draw.ts.
// drawIcon(g, id, x, y, size, t) fits the icon in a size×size box centred on (x, y). Pure function of its inputs;
// t (seconds) drives a small idle motion.
//
// Internal unit space: the box is -50..50 on both axes.

import { PAL, SHADOW, alpha, clamp, sticker, easeInOutCubic, easeOutCubic } from '../core/draw.ts';

const TAU = Math.PI * 2;
const SKIN = '#FFD3B5';
const SKIN_LINE = '#F2B48F';

/** Signature colour of each challenge (also handy for cards). */
export const ICON_COLORS: Record<string, string> = {
  circle: PAL.coral,
  halve: PAL.tangerine,
  stopwatch: PAL.sky,
  pour: PAL.teal,
  color: PAL.grape,
  balance: PAL.lime,
  angle: PAL.violet,
  line: PAL.blue,
  count: PAL.sun,
  balloon: PAL.pink,
  beat: PAL.mint,
  spot: PAL.tomato,
  square: PAL.sky,
  slide: PAL.teal,
};

interface K {
  g: CanvasRenderingContext2D;
  lw: number;
  drop: number;
  t: number;
}

// ---------------------------------------------------------------------------------------------------- helpers

function stk(k: K, path: () => void, fill: string, lwMul = 1, drop = true) {
  sticker(k.g, path, fill, { lw: k.lw * lwMul, drop: drop ? k.drop : 0 });
}

/** A thick coloured stroke with an ink rim and a drop shadow (for drawn lines). */
function stkStroke(k: K, path: () => void, color: string, w: number, shadow = true) {
  const g = k.g;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (shadow) {
    g.save();
    g.translate(0, k.drop);
    path();
    g.strokeStyle = SHADOW;
    g.lineWidth = w + k.lw * 2;
    g.stroke();
    g.restore();
  }
  path();
  g.strokeStyle = PAL.ink;
  g.lineWidth = w + k.lw * 2;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
  g.restore();
}

function ghostDash(k: K, path: () => void, dash = 6) {
  const g = k.g;
  g.save();
  g.setLineDash([dash, dash * 0.85]);
  g.lineDashOffset = -k.t * 10;
  g.lineCap = 'round';
  path();
  g.strokeStyle = alpha(PAL.ink, 0.4);
  g.lineWidth = k.lw * 0.85;
  g.stroke();
  g.restore();
}

function shineArc(k: K, x: number, y: number, r: number, a0 = Math.PI * 1.12, a1 = Math.PI * 1.42) {
  const g = k.g;
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineCap = 'round';
  g.lineWidth = Math.max(k.lw * 0.9, r * 0.13);
  g.beginPath();
  g.arc(x, y, r * 0.68, a0, a1);
  g.stroke();
  g.restore();
}

/** Pencil with its tip at (x, y), body pointing away along angle `ang` (radians). */
function pencil(k: K, x: number, y: number, ang: number) {
  const g = k.g;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  const w = 5.2;
  stk(k, () => {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(11, -w);
    g.lineTo(33, -w);
    g.arcTo(40, -w, 40, 0, 4);
    g.arcTo(40, w, 33, w, 4);
    g.lineTo(11, w);
    g.closePath();
  }, PAL.sun, 0.9);
  g.save();
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(11, -w);
  g.lineTo(33, -w);
  g.arcTo(40, -w, 40, 0, 4);
  g.arcTo(40, w, 33, w, 4);
  g.lineTo(11, w);
  g.closePath();
  g.clip();
  g.fillStyle = PAL.caramel;
  g.fillRect(-1, -w - 1, 12, w * 2 + 2);
  g.fillStyle = PAL.pink;
  g.fillRect(32, -w - 1, 10, w * 2 + 2);
  g.fillStyle = PAL.ink;
  g.beginPath();
  g.moveTo(-1, 0);
  g.lineTo(4.5, -2.6);
  g.lineTo(4.5, 2.6);
  g.closePath();
  g.fill();
  g.restore();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.9;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(11, -w);
  g.lineTo(33, -w);
  g.arcTo(40, -w, 40, 0, 4);
  g.arcTo(40, w, 33, w, 4);
  g.lineTo(11, w);
  g.closePath();
  g.moveTo(11, -w);
  g.lineTo(11, w);
  g.moveTo(32, -w);
  g.lineTo(32, w);
  g.stroke();
  g.restore();
}

function qmark(k: K, x: number, y: number, s: number, color: string, ghost = false) {
  const g = k.g;
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const path = () => {
    g.beginPath();
    g.arc(0, -4.5, 5.4, Math.PI * 1.05, Math.PI * 2.42);
    g.quadraticCurveTo(0.5, 1.5, 0.5, 3.6);
  };
  if (ghost) {
    path();
    g.strokeStyle = color;
    g.lineWidth = 3.4;
    g.stroke();
    g.beginPath();
    g.arc(0.5, 9.2, 2.1, 0, TAU);
    g.fillStyle = color;
    g.fill();
  } else {
    path();
    g.strokeStyle = PAL.ink;
    g.lineWidth = 3.4 + (k.lw * 1.6) / s;
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = 3.4;
    g.stroke();
    g.beginPath();
    g.arc(0.5, 9.6, 2.4, 0, TAU);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = (k.lw * 0.8) / s;
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------------------------------------------- icons

function iconCircle(k: K) {
  const g = k.g;
  const cx = -3;
  const cy = 3;
  const R = 31;
  ghostDash(k, () => {
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
  });
  const a0 = -Math.PI * 0.42;
  const a1 = a0 + TAU * 0.95 + Math.sin(k.t * 1.8) * 0.03;
  const wob = (a: number) => R + Math.sin(a * 2 + 0.6) * 1.1 + Math.sin(a * 5) * 0.45;
  const pt = (a: number): [number, number] => [cx + Math.cos(a) * wob(a), cy + Math.sin(a) * wob(a)];
  stkStroke(k, () => {
    g.beginPath();
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const p = pt(a0 + ((a1 - a0) * i) / n);
      if (i) g.lineTo(p[0], p[1]);
      else g.moveTo(p[0], p[1]);
    }
  }, PAL.coral, 7);
  const e = pt(a1);
  pencil(k, e[0], e[1], a1 - 0.55);
}

function iconSquare(k: K) {
  const g = k.g;
  const s = 28;
  ghostDash(k, () => {
    g.beginPath();
    g.roundRect(-s - 3, -s + 3, s * 2, s * 2, 3);
  });
  // hand-drawn square, slightly off, open at the end
  const wob = Math.sin(k.t * 1.8) * 1.2;
  const pts: [number, number][] = [
    [-s - 1, -s + 6],
    [-s - 4, -s + 1],
    [s - 5, -s + 3.5],
    [s - 1, s + 2],
    [-s - 4.5, s + 4],
    [-s - 2.5, -s + 12 + wob],
  ];
  stkStroke(k, () => {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  }, PAL.sky, 7.5);
  const e = pts[pts.length - 1];
  pencil(k, e[0], e[1], Math.PI * 0.62);
}

function iconHalve(k: K) {
  const g = k.g;
  const c = (k.t % 3) / 3;
  const gap = c < 0.25 ? 0 : c < 0.45 ? easeOutCubic((c - 0.25) / 0.2) * 4 : c < 0.85 ? 4 : (1 - (c - 0.85) / 0.15) * 4;
  // plate
  stk(k, () => {
    g.beginPath();
    g.ellipse(0, 33, 44, 9, 0, 0, TAU);
  }, PAL.white, 0.9);
  const cake = () => {
    g.beginPath();
    g.moveTo(-33, -6);
    g.lineTo(33, -6);
    g.lineTo(33, 26);
    g.quadraticCurveTo(33, 33, 26, 33);
    g.lineTo(-26, 33);
    g.quadraticCurveTo(-33, 33, -33, 26);
    g.closePath();
  };
  const frost = () => {
    g.beginPath();
    g.moveTo(-35, -4);
    g.quadraticCurveTo(-35, -18, -22, -18);
    g.lineTo(22, -18);
    g.quadraticCurveTo(35, -18, 35, -4);
    g.lineTo(35, 2);
    // drips
    g.quadraticCurveTo(31, 9, 27, 2);
    g.quadraticCurveTo(22, -2, 19, 4);
    g.quadraticCurveTo(15, 14, 11, 4);
    g.quadraticCurveTo(8, -1, 4, 3);
    g.quadraticCurveTo(-1, 8, -6, 2);
    g.quadraticCurveTo(-10, -2, -14, 4);
    g.quadraticCurveTo(-18, 13, -22, 4);
    g.quadraticCurveTo(-25, -1, -29, 3);
    g.quadraticCurveTo(-33, 7, -35, 2);
    g.closePath();
  };
  const half = (side: number) => {
    g.save();
    g.translate(side * gap, 0);
    g.beginPath();
    if (side < 0) g.rect(-60, -60, 60, 120);
    else g.rect(0, -60, 60, 120);
    g.clip();
    stk(k, cake, PAL.tangerine);
    // filling stripe
    g.save();
    cake();
    g.clip();
    g.fillStyle = PAL.cream;
    g.fillRect(-40, 12, 80, 5);
    g.strokeStyle = PAL.ink;
    g.lineWidth = k.lw * 0.6;
    g.beginPath();
    g.moveTo(-40, 12);
    g.lineTo(40, 12);
    g.moveTo(-40, 17);
    g.lineTo(40, 17);
    g.stroke();
    g.restore();
    cake();
    g.strokeStyle = PAL.ink;
    g.lineWidth = k.lw;
    g.stroke();
    stk(k, frost, PAL.cream, 1, false);
    // cut face
    g.beginPath();
    g.moveTo(0, -18);
    g.lineTo(0, 33);
    g.strokeStyle = PAL.ink;
    g.lineWidth = k.lw;
    g.stroke();
    g.restore();
  };
  half(-1);
  half(1);
  // cherry sitting on the cut
  const cy = -24 - gap * 0.6;
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.8;
  g.beginPath();
  g.moveTo(1, cy - 5);
  g.quadraticCurveTo(3, cy - 12, 9, cy - 14);
  g.stroke();
  g.restore();
  stk(k, () => {
    g.beginPath();
    g.arc(0, cy, 7, 0, TAU);
  }, PAL.tomato, 0.9);
  shineArc(k, 0, cy, 7);
  // the dashed cut line
  g.save();
  g.setLineDash([5.5, 4.5]);
  g.lineDashOffset = -k.t * 12;
  g.lineCap = 'round';
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.95;
  g.beginPath();
  g.moveTo(0, -46);
  g.lineTo(0, 46);
  g.stroke();
  g.restore();
}

function iconStopwatch(k: K) {
  const g = k.g;
  const cx = 0;
  const cy = 6;
  // crown + side button
  stk(k, () => {
    g.beginPath();
    g.roundRect(-7, -43, 14, 9, 3);
  }, PAL.sky, 0.9);
  stk(k, () => {
    g.beginPath();
    g.roundRect(-4, -36, 8, 8, 2);
  }, PAL.sky, 0.9);
  g.save();
  g.translate(cx, cy);
  g.rotate(Math.PI * 0.27);
  stk(k, () => {
    g.beginPath();
    g.roundRect(-4.5, -44, 9, 9, 3);
  }, PAL.sky, 0.9);
  g.restore();
  stk(k, () => {
    g.beginPath();
    g.arc(cx, cy, 36, 0, TAU);
  }, PAL.sky);
  stk(k, () => {
    g.beginPath();
    g.arc(cx, cy, 27, 0, TAU);
  }, PAL.white, 0.85, false);
  shineArc(k, cx, cy, 36);
  // ticks
  g.save();
  g.strokeStyle = PAL.ink;
  g.lineCap = 'round';
  g.lineWidth = k.lw * 0.8;
  g.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const r0 = i % 3 === 0 ? 18.5 : 21.5;
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * 23.5, cy + Math.sin(a) * 23.5);
  }
  g.stroke();
  // sweeping hand (ticks once a second with a little overshoot)
  const s = k.t * 1.2;
  const step = Math.floor(s) + easeOutCubic(Math.min(1, (s % 1) / 0.25));
  const a = -Math.PI / 2 + (step / 12) * TAU;
  g.strokeStyle = PAL.tomato;
  g.lineWidth = k.lw * 1.1;
  g.beginPath();
  g.moveTo(cx - Math.cos(a) * 5, cy - Math.sin(a) * 5);
  g.lineTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 3.6, 0, TAU);
  g.fillStyle = PAL.ink;
  g.fill();
  g.restore();
}

function iconPour(k: K) {
  const g = k.g;
  const c = (k.t % 4) / 4;
  const fillP = c < 0.7 ? easeInOutCubic(c / 0.7) : 1;
  const lineY = -12;
  const level = 26 - (26 - lineY - 0.5) * fillP;
  const glass = () => {
    g.beginPath();
    g.moveTo(-25, -34);
    g.lineTo(25, -34);
    g.lineTo(20.5, 30);
    g.quadraticCurveTo(20, 37, 13, 37);
    g.lineTo(-13, 37);
    g.quadraticCurveTo(-20, 37, -20.5, 30);
    g.closePath();
  };
  stk(k, glass, '#EAF8FB');
  g.save();
  glass();
  g.clip();
  const wav = Math.sin(k.t * 6) * 1.2 * (1 - fillP * 0.6);
  g.beginPath();
  g.moveTo(-30, level + wav);
  g.quadraticCurveTo(0, level - wav * 1.5, 30, level + wav);
  g.lineTo(30, 40);
  g.lineTo(-30, 40);
  g.closePath();
  g.fillStyle = PAL.teal;
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.7;
  g.stroke();
  // glass shine
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 3.5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-17, -26);
  g.lineTo(-14.5, 18);
  g.stroke();
  g.restore();
  glass();
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw;
  g.lineJoin = 'round';
  g.stroke();
  // drops falling in while it fills
  if (c < 0.72) {
    for (let i = 0; i < 1; i++) {
      const d = (k.t * 1.6) % 1;
      const dy = -54 + d * (level + 50);
      const ds = 1 - d * 0.25;
      stk(k, () => {
        g.beginPath();
        g.moveTo(2, dy - 9 * ds);
        g.bezierCurveTo(5 * ds + 2, dy - 3 * ds, 6 * ds + 2, dy, 6 * ds + 2, dy + 2 * ds);
        g.arc(2, dy + 2 * ds, 6 * ds, 0, Math.PI, false);
        g.bezierCurveTo(-6 * ds + 2, dy, -5 * ds + 2, dy - 3 * ds, 2, dy - 9 * ds);
        g.closePath();
      }, PAL.teal, 0.8, false);
    }
  }
  // the target line with side markers
  g.save();
  g.setLineDash([5, 4]);
  g.strokeStyle = PAL.tomato;
  g.lineWidth = k.lw * 1.05;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-22, lineY);
  g.lineTo(22, lineY);
  g.stroke();
  g.restore();
  for (const s of [-1, 1]) {
    stk(k, () => {
      g.beginPath();
      g.moveTo(s * 27, lineY);
      g.lineTo(s * 37, lineY - 6);
      g.lineTo(s * 37, lineY + 6);
      g.closePath();
    }, PAL.tomato, 0.8, false);
  }
}

function iconColor(k: K) {
  const g = k.g;
  const fan = Math.sin(k.t * 1.4) * 0.04;
  const cards: [number, string][] = [
    [-0.42 - fan, PAL.pink],
    [-0.14, PAL.violet],
    [0.16 + fan, PAL.grape],
  ];
  for (const [a, col] of cards) {
    g.save();
    g.translate(0, 34);
    g.rotate(a);
    const card = () => {
      g.beginPath();
      g.roundRect(-15, -72, 30, 68, 6);
    };
    stk(k, card, PAL.white);
    g.save();
    card();
    g.clip();
    g.fillStyle = col;
    g.fillRect(-16, -73, 32, 50);
    g.restore();
    card();
    g.strokeStyle = PAL.ink;
    g.lineWidth = k.lw;
    g.stroke();
    g.beginPath();
    g.moveTo(-15, -23);
    g.lineTo(15, -23);
    g.lineWidth = k.lw * 0.8;
    g.stroke();
    // label lines
    g.strokeStyle = alpha(PAL.ink, 0.35);
    g.lineWidth = k.lw * 0.7;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-8, -15);
    g.lineTo(7, -15);
    g.moveTo(-8, -9.5);
    g.lineTo(2, -9.5);
    g.stroke();
    g.restore();
  }
  // shine on the front card
  g.save();
  g.translate(0, 34);
  g.rotate(0.16 + fan);
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-9, -64);
  g.lineTo(-9, -50);
  g.stroke();
  g.restore();
}

function iconBalance(k: K) {
  const g = k.g;
  const tipY = 8;
  // finger
  const finger = () => {
    g.beginPath();
    g.moveTo(-9, 52);
    g.lineTo(-9, tipY + 9);
    g.quadraticCurveTo(-9, tipY, 0, tipY);
    g.quadraticCurveTo(9, tipY, 9, tipY + 9);
    g.lineTo(9, 52);
    g.closePath();
  };
  stk(k, finger, SKIN);
  g.save();
  g.strokeStyle = SKIN_LINE;
  g.lineWidth = k.lw * 0.7;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-4, 34);
  g.lineTo(4, 34);
  g.moveTo(-4, 38);
  g.lineTo(4, 38);
  g.stroke();
  g.restore();
  // plank, tipping gently around the fingertip
  const a = Math.sin(k.t * 1.6) * 0.07;
  g.save();
  g.translate(0, tipY);
  g.rotate(a);
  const off = 10; // plank centre is right of the pivot: the block on the left balances it
  stk(k, () => {
    g.beginPath();
    g.roundRect(-38 + off, -10, 76, 10, 4);
  }, PAL.lime);
  // wood grain
  g.strokeStyle = alpha(PAL.ink, 0.25);
  g.lineWidth = k.lw * 0.6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-18 + off, -5);
  g.lineTo(-4 + off, -5);
  g.moveTo(10 + off, -5);
  g.lineTo(26 + off, -5);
  g.stroke();
  // weight on the left end
  stk(k, () => {
    g.beginPath();
    g.roundRect(-30, -28, 18, 18, 4);
  }, PAL.blue);
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.beginPath();
  g.roundRect(-27, -25, 4, 8, 2);
  g.fill();
  g.restore();
  // pivot marker
  g.save();
  g.fillStyle = PAL.ink;
  g.beginPath();
  g.moveTo(0, tipY - 18);
  g.lineTo(-4, tipY - 25);
  g.lineTo(4, tipY - 25);
  g.closePath();
  g.globalAlpha = 0.55 + 0.45 * Math.sin(k.t * 3);
  g.fill();
  g.restore();
}

function iconAngle(k: K) {
  const g = k.g;
  const cx = 0;
  const cy = 26;
  const R = 42;
  stk(k, () => {
    g.beginPath();
    g.moveTo(cx - R, cy);
    g.arc(cx, cy, R, Math.PI, TAU);
    g.closePath();
  }, PAL.violet);
  // inner cut-out and ticks
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineCap = 'round';
  g.lineWidth = k.lw * 0.7;
  g.beginPath();
  for (let i = 1; i < 18; i++) {
    const a = Math.PI + (i / 18) * Math.PI;
    const r0 = i % 3 === 0 ? R - 10 : R - 6;
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * (R - 2.5), cy + Math.sin(a) * (R - 2.5));
  }
  g.stroke();
  g.restore();
  stk(k, () => {
    g.beginPath();
    g.moveTo(cx - 14, cy);
    g.arc(cx, cy, 14, Math.PI, TAU);
    g.closePath();
  }, PAL.paper, 0.8, false);
  // rays
  const ang = -Math.PI * 0.25 - 0.08 * Math.sin(k.t * 1.5);
  g.save();
  g.fillStyle = alpha(PAL.sun, 0.9);
  g.beginPath();
  g.moveTo(cx, cy);
  g.arc(cx, cy, 24, ang, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.8;
  g.stroke();
  g.restore();
  const ray = (a: number) => () => {
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
  };
  stkStroke(k, ray(0), PAL.white, 4.5);
  stkStroke(k, ray(ang), PAL.white, 4.5);
  stk(k, () => {
    g.beginPath();
    g.arc(cx, cy, 5, 0, TAU);
  }, PAL.ink, 0.6, false);
}

function iconLine(k: K) {
  const g = k.g;
  const A: [number, number] = [-30, 24];
  const B: [number, number] = [30, -22];
  ghostDash(k, () => {
    g.beginPath();
    g.moveTo(A[0], A[1]);
    g.lineTo(B[0], B[1]);
  }, 5);
  const c = (k.t % 3) / 3;
  const p = c < 0.6 ? easeInOutCubic(c / 0.6) : 1;
  const ex = A[0] + (B[0] - A[0]) * p;
  const ey = A[1] + (B[1] - A[1]) * p;
  if (p > 0.02) {
    stkStroke(k, () => {
      g.beginPath();
      g.moveTo(A[0], A[1]);
      g.lineTo(ex, ey);
    }, PAL.blue, 7);
  }
  for (const P of [A, B]) {
    stk(k, () => {
      g.beginPath();
      g.arc(P[0], P[1], 9, 0, TAU);
    }, PAL.white);
    g.beginPath();
    g.arc(P[0], P[1], 3.4, 0, TAU);
    g.fillStyle = PAL.ink;
    g.fill();
  }
  // fingertip dot following the line
  if (p < 1) {
    g.beginPath();
    g.arc(ex, ey, 6, 0, TAU);
    g.fillStyle = alpha(PAL.blue, 0.35);
    g.fill();
  }
}

const COUNT_DOTS: [number, number, number][] = [
  [-22, -20, 10],
  [6, -27, 8.5],
  [26, -8, 11],
  [-28, 8, 8],
  [-4, 2, 11],
  [20, 24, 8.5],
  [-12, 28, 9.5],
];

function iconCount(k: K) {
  const g = k.g;
  const n = COUNT_DOTS.length;
  const c = (k.t * 1.6) % (n + 3);
  for (let i = 0; i < n; i++) {
    const [x, y, r] = COUNT_DOTS[i];
    const d = c - i;
    const pop = d >= 0 && d < 1 ? Math.sin(d * Math.PI) * 0.18 : 0;
    const rr = r * (1 + pop);
    stk(k, () => {
      g.beginPath();
      g.arc(x, y, rr, 0, TAU);
    }, PAL.sun);
    shineArc(k, x, y, rr);
  }
}

function iconBalloon(k: K) {
  const g = k.g;
  const s = 0.86 + 0.1 * (0.5 + 0.5 * Math.sin(k.t * 1.8));
  const bob = Math.sin(k.t * 1.3) * 1.2;
  const cy = -9 + bob;
  ghostDash(k, () => {
    g.beginPath();
    g.ellipse(0, -9, 29, 34, 0, 0, TAU);
  });
  // string
  g.save();
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 0.8;
  g.lineCap = 'round';
  g.beginPath();
  const sy = cy + 28 * s + 5;
  g.moveTo(0, sy);
  g.bezierCurveTo(-7, sy + 7, 7, sy + 12, 0, 48);
  g.stroke();
  g.restore();
  // knot
  stk(k, () => {
    g.beginPath();
    g.moveTo(0, cy + 28 * s - 1);
    g.lineTo(5, cy + 28 * s + 6);
    g.lineTo(-5, cy + 28 * s + 6);
    g.closePath();
  }, PAL.pink, 0.8, false);
  stk(k, () => {
    g.beginPath();
    g.ellipse(0, cy, 23 * s, 28 * s, 0, 0, TAU);
  }, PAL.pink);
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineCap = 'round';
  g.lineWidth = 4 * s;
  g.beginPath();
  g.ellipse(0, cy, 15 * s, 20 * s, 0, Math.PI * 1.08, Math.PI * 1.38);
  g.stroke();
  g.restore();
}

function iconBeat(k: K) {
  const g = k.g;
  const body = () => {
    g.beginPath();
    g.moveTo(-12, -38);
    g.lineTo(12, -38);
    g.quadraticCurveTo(16, -38, 17, -34);
    g.lineTo(29, 34);
    g.quadraticCurveTo(30, 40, 24, 40);
    g.lineTo(-24, 40);
    g.quadraticCurveTo(-30, 40, -29, 34);
    g.lineTo(-17, -34);
    g.quadraticCurveTo(-16, -38, -12, -38);
    g.closePath();
  };
  stk(k, body, PAL.mint);
  // face panel
  stk(k, () => {
    g.beginPath();
    g.moveTo(-8, -28);
    g.lineTo(8, -28);
    g.lineTo(16, 18);
    g.lineTo(-16, 18);
    g.closePath();
  }, PAL.cream, 0.8, false);
  g.save();
  g.strokeStyle = alpha(PAL.ink, 0.3);
  g.lineWidth = k.lw * 0.6;
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const y = -20 + i * 8;
    g.moveTo(-3, y);
    g.lineTo(3, y);
  }
  g.stroke();
  g.restore();
  // base band
  g.save();
  body();
  g.clip();
  g.fillStyle = alpha(PAL.ink, 0.15);
  g.fillRect(-40, 26, 80, 20);
  g.restore();
  body();
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw;
  g.stroke();
  // pendulum: tick-tock with a dwell at each end
  const ph = Math.sin(k.t * Math.PI * 1.6);
  const a = Math.sign(ph) * Math.pow(Math.abs(ph), 0.7) * 0.42;
  g.save();
  g.translate(0, 24);
  g.rotate(a);
  g.lineCap = 'round';
  g.strokeStyle = PAL.ink;
  g.lineWidth = k.lw * 1.4;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, -50);
  g.stroke();
  stk(k, () => {
    g.beginPath();
    g.roundRect(-6, -36, 12, 9, 2.5);
  }, PAL.sun, 0.8, false);
  g.restore();
  stk(k, () => {
    g.beginPath();
    g.arc(0, 24, 4, 0, TAU);
  }, PAL.ink, 0.5, false);
}

function iconSpot(k: K) {
  const g = k.g;
  // ghost of where it was
  const gx = -13;
  const gy = -12;
  g.save();
  g.fillStyle = alpha(PAL.tomato, 0.12);
  g.beginPath();
  g.arc(gx, gy, 22, 0, TAU);
  g.fill();
  g.restore();
  ghostDash(k, () => {
    g.beginPath();
    g.arc(gx, gy, 22, 0, TAU);
  }, 5);
  qmark(k, gx, gy - 1, 1.75, alpha(PAL.ink, 0.45), true);
  // the dot + tap ripple
  const c = (k.t % 1.8) / 1.8;
  g.save();
  g.globalAlpha = 1 - c;
  g.strokeStyle = PAL.tomato;
  g.lineWidth = k.lw * 0.9;
  g.beginPath();
  g.arc(19, 19, 14 + c * 14, 0, TAU);
  g.stroke();
  g.restore();
  stk(k, () => {
    g.beginPath();
    g.arc(19, 19, 14, 0, TAU);
  }, PAL.tomato);
  shineArc(k, 19, 19, 14);
}

function iconSlide(k: K) {
  const g = k.g;
  const tx = 14;
  const ty = -14;
  // bullseye, top view
  const rings: [number, string][] = [
    [32, PAL.teal],
    [23, PAL.white],
    [14, PAL.teal],
    [5.5, PAL.white],
  ];
  for (let i = 0; i < rings.length; i++) {
    const [r, col] = rings[i];
    stk(k, () => {
      g.beginPath();
      g.arc(tx, ty, r, 0, TAU);
    }, col, i ? 0.75 : 1, i === 0);
  }
  // the puck glides in from the bottom left, stops just short, fades and goes again
  const c = (k.t % 3) / 3;
  const p = c < 0.6 ? easeOutCubic(c / 0.6) : 1;
  const fade = c < 0.06 ? c / 0.06 : c > 0.9 ? 1 - (c - 0.9) / 0.1 : 1;
  const sx = -30;
  const sy = 30;
  const ex = -5;
  const ey = 5;
  const px = sx + (ex - sx) * p;
  const py = sy + (ey - sy) * p;
  g.save();
  g.globalAlpha = fade;
  const dx = ex - sx;
  const dy = ey - sy;
  const L = Math.hypot(dx, dy);
  const ux = dx / L;
  const uy = dy / L;
  const sp = 1 - p;
  if (sp > 0.03) {
    g.strokeStyle = alpha(PAL.ink, 0.45);
    g.lineCap = 'round';
    g.lineWidth = k.lw;
    g.beginPath();
    for (const o of [-6.5, 0, 6.5]) {
      const ox = -uy * o;
      const oy = ux * o;
      const len = (o === 0 ? 16 : 10) * Math.min(1, sp * 3);
      g.moveTo(px - ux * 17 + ox, py - uy * 17 + oy);
      g.lineTo(px - ux * (17 + len) + ox, py - uy * (17 + len) + oy);
    }
    g.stroke();
  }
  stk(k, () => {
    g.beginPath();
    g.arc(px, py, 13, 0, TAU);
  }, PAL.ink);
  g.strokeStyle = PAL.tomato;
  g.lineWidth = k.lw * 1.1;
  g.beginPath();
  g.arc(px, py, 7.5, 0, TAU);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 2.4;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(px, py, 10.5, Math.PI * 1.1, Math.PI * 1.45);
  g.stroke();
  g.restore();
}

function iconTarget(k: K) {
  const g = k.g;
  const rings: [number, string][] = [
    [38, PAL.coral],
    [28, PAL.white],
    [18, PAL.coral],
    [8, PAL.white],
  ];
  for (let i = 0; i < rings.length; i++) {
    const [r, col] = rings[i];
    stk(k, () => {
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
    }, col, i ? 0.75 : 1, i === 0);
  }
  const p = 1 + Math.sin(k.t * 3) * 0.12;
  g.beginPath();
  g.arc(0, 0, 3.5 * p, 0, TAU);
  g.fillStyle = PAL.ink;
  g.fill();
}

const ICONS: Record<string, (k: K) => void> = {
  circle: iconCircle,
  halve: iconHalve,
  stopwatch: iconStopwatch,
  pour: iconPour,
  color: iconColor,
  balance: iconBalance,
  angle: iconAngle,
  line: iconLine,
  count: iconCount,
  balloon: iconBalloon,
  beat: iconBeat,
  spot: iconSpot,
  square: iconSquare,
  slide: iconSlide,
};

/** Per-icon framing [cx, cy, scale]: re-centres the painted extent (incl. animation, pencil, shadow) and shrinks
 * it where needed so every icon stays inside its size×size box. Measured with tools/art/bounds.ts. */
const FRAME: Record<string, [number, number, number]> = {
  circle: [-3, -11, 0.86],
  pour: [0, -11.5, 0.876],
  balance: [8.25, 16.5, 1],
  angle: [2.75, 8, 0.98],
  square: [-9.5, 3.75, 1],
  slide: [-3.25, 3.25, 0.9],
  color: [-7.75, -0.75, 1],
  spot: [5.75, 6.25, 1],
};

/** Challenge icon centred on (x, y), fitting a size×size box. Unknown id → a generic target. */
export function drawIcon(g: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, t: number): void {
  if (!(size > 0)) return;
  const known = Object.hasOwn(ICONS, id);
  const f = (known && FRAME[id]) || [0, 0, 1];
  const u = (size / 100) * f[2];
  const k: K = {
    g,
    lw: clamp(1.2 + size * 0.018, 1.6, 5) / u,
    drop: clamp(size * 0.03, 1.5, 5) / u,
    t,
  };
  g.save();
  g.translate(x, y);
  g.scale(u, u);
  g.translate(-f[0], -f[1]);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  (known ? ICONS[id] : iconTarget)(k);
  g.restore();
}
