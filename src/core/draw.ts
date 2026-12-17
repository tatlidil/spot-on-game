// The Spot On look: bold flat stickers on warm paper. Every challenge draws with these helpers so the whole game
// reads as one hand.
//
// Sticker = hard offset shadow (ink at 18%, offset 0,4) + flat fill + 3–4 px ink outline, rounded joins.

export const PAL = {
  ink: '#2A1F3D',
  inkSoft: '#5B4E73',
  paper: '#FFF5E6',
  paperDeep: '#F6E7CF',
  dots: '#EAD7B8',
  white: '#FFFFFF',
  cream: '#FFF9F0',
  coral: '#FF6B5B',
  tomato: '#E8443A',
  tangerine: '#FF9F2E',
  sun: '#FFC93C',
  lime: '#A6D84A',
  mint: '#3DD6A3',
  teal: '#1FB5B0',
  sky: '#4CB8F5',
  blue: '#3D7BF0',
  violet: '#8B6CF6',
  grape: '#B45CD8',
  pink: '#FF7EB6',
  blush: '#FFB4C8',
  choc: '#8A5A3C',
  caramel: '#D99A5B',
  gray: '#B9B0C9',
} as const;

export const FONT = "'Fredoka', ui-rounded, system-ui, sans-serif";
export const SHADOW = 'rgba(42,31,61,0.18)';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp((v - a) / (b - a), 0, 1);
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOutCubic = (t: number) => {
  t = clamp(t, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
export const easeOutBack = (t: number, s = 1.70158) => {
  t = clamp(t, 0, 1) - 1;
  return t * t * ((s + 1) * t + s) + 1;
};
export const easeOutElastic = (t: number) => {
  t = clamp(t, 0, 1);
  if (t === 0 || t === 1) return t;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
};

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb color, amt in -1..1. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  if (amt >= 0) {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  } else {
    r *= 1 + amt;
    g *= 1 + amt;
    b *= 1 + amt;
  }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function rrPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function circlePath(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
}

export function polyPath(g: CanvasRenderingContext2D, pts: { x: number; y: number }[], close = true) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  if (close) g.closePath();
}

export interface StickerOpts {
  /** Outline width (default 3.5). 0 = no outline. */
  lw?: number;
  /** Shadow drop in px (default 4). 0 = no shadow. */
  drop?: number;
  stroke?: string;
}

/**
 * Draw the current path as a sticker. `path` re-issues the path (called up to three times: shadow, fill, outline).
 */
export function sticker(g: CanvasRenderingContext2D, path: () => void, fill: string | CanvasGradient, o: StickerOpts = {}) {
  const lw = o.lw ?? 3.5;
  const drop = o.drop ?? 4;
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (drop > 0) {
    g.save();
    g.translate(0, drop);
    path();
    g.fillStyle = SHADOW;
    g.fill();
    if (lw > 0) {
      g.lineWidth = lw;
      g.strokeStyle = SHADOW;
      g.stroke();
    }
    g.restore();
  }
  path();
  g.fillStyle = fill;
  g.fill();
  if (lw > 0) {
    path();
    g.lineWidth = lw;
    g.strokeStyle = o.stroke ?? PAL.ink;
    g.stroke();
  }
  g.restore();
}

export function stickerCircle(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, o: StickerOpts = {}) {
  sticker(g, () => circlePath(g, x, y, r), fill, o);
}

export function stickerRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number, fill: string, o: StickerOpts = {}) {
  sticker(g, () => rrPath(g, x, y, w, h, rad), fill, o);
}

/** A soft white highlight arc on the upper-left of a circle: makes flat discs feel like candy. */
export function shine(g: CanvasRenderingContext2D, x: number, y: number, r: number, a = 0.45) {
  g.save();
  g.globalAlpha = a;
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.lineWidth = Math.max(2, r * 0.14);
  g.beginPath();
  g.arc(x, y, r * 0.68, Math.PI * 1.1, Math.PI * 1.45);
  g.stroke();
  g.restore();
}

export interface TextOpts {
  size?: number;
  weight?: number;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  /** Ink outline around the glyphs (sticker text). */
  outline?: number;
  outlineColor?: string;
  drop?: number;
  maxWidth?: number;
}

export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, o: TextOpts = {}) {
  g.save();
  g.font = `${o.weight ?? 600} ${o.size ?? 20}px ${FONT}`;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = o.baseline ?? 'middle';
  g.lineJoin = 'round';
  if (o.drop) {
    g.fillStyle = SHADOW;
    if (o.outline) {
      g.lineWidth = o.outline * 2;
      g.strokeStyle = SHADOW;
      g.strokeText(s, x, y + o.drop, o.maxWidth);
    }
    g.fillText(s, x, y + o.drop, o.maxWidth);
  }
  if (o.outline) {
    g.lineWidth = o.outline * 2;
    g.strokeStyle = o.outlineColor ?? PAL.ink;
    g.strokeText(s, x, y, o.maxWidth);
  }
  g.fillStyle = o.color ?? PAL.ink;
  g.fillText(s, x, y, o.maxWidth);
  g.restore();
}

/** Dashed guide line in ink. */
export function dashed(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string = PAL.ink, lw = 2.5, dash = 8) {
  g.save();
  g.setLineDash([dash, dash * 0.8]);
  g.lineCap = 'round';
  g.lineWidth = lw;
  g.strokeStyle = color;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  g.restore();
}

/** Smooth a polyline into a stroke with round caps. */
export function strokePath(g: CanvasRenderingContext2D, pts: { x: number; y: number }[], color: string, lw: number, close = false) {
  if (pts.length < 2) return;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = lw;
  g.strokeStyle = color;
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    g.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  g.lineTo(last.x, last.y);
  if (close) g.closePath();
  g.stroke();
  g.restore();
}

/** Warm paper with a faint dot grid. Drawn by the session; challenges draw on top. */
export function paper(g: CanvasRenderingContext2D, w: number, h: number, tint?: string) {
  g.fillStyle = PAL.paper;
  g.fillRect(0, 0, w, h);
  if (tint) {
    const grd = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
    grd.addColorStop(0, alpha(tint, 0.1));
    grd.addColorStop(1, alpha(tint, 0.0));
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = PAL.dots;
  const s = 26;
  for (let y = s / 2; y < h; y += s) for (let x = s / 2; x < w; x += s) g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
}

/** Distance helpers. */
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
