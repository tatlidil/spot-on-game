// Art gallery (art.html): every Spot mood at 320/120/40 px and every challenge icon at 192/96/48 px, animated.
// URL params: ?t=1.5 freezes time (for screenshots), ?speed=0.5 slows the animation.
import { art } from '../../src/art/index.ts';
import type { Mood } from '../../src/art/api.ts';
import { PAL, paper, text, rrPath, sticker } from '../../src/core/draw.ts';

const MOODS: Mood[] = ['idle', 'happy', 'ecstatic', 'proud', 'ok', 'meh', 'sad', 'shocked', 'thinking', 'sleepy'];
const ICON_IDS = ['circle', 'halve', 'stopwatch', 'pour', 'color', 'balance', 'angle', 'line', 'count', 'balloon', 'beat', 'spot', 'square', 'slide', 'unknown'];
const CARD_COLORS = [PAL.coral, PAL.sky, PAL.mint, PAL.sun, PAL.violet];

const qs = new URLSearchParams(location.search);
const frozen = qs.has('t') ? parseFloat(qs.get('t')!) : null;
const speed = qs.has('speed') ? parseFloat(qs.get('speed')!) : 1;

function setup(id: string, w: number, h: number) {
  const c = document.getElementById(id) as HTMLCanvasElement;
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = w + 'px';
  c.style.height = h + 'px';
  const g = c.getContext('2d')!;
  return { g, w, h, dpr };
}

const W = 1800;
const moods = setup('moods', W, 1120);
const small = setup('small', W, 300);
const icons = setup('icons', W, 800);

/** Faint outline of the size×size box every drawing must stay inside. */
function box(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.strokeStyle = 'rgba(42,31,61,0.12)';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  g.strokeRect(x - s / 2 + 0.5, y - s / 2 + 0.5, s - 1, s - 1);
  g.restore();
}

function drawMoods(t: number) {
  const { g, w, h, dpr } = moods;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paper(g, w, h);
  MOODS.forEach((m, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const cx = 180 + col * 360;
    const top = row * 560;
    text(g, m, cx, top + 26, { size: 22, weight: 600 });
    box(g, cx, top + 220, 320);
    box(g, cx - 50, top + 460, 120);
    box(g, cx + 70, top + 490, 40);
    art.drawSpot(g, cx, top + 220, 320, m, t + i * 0.37);
    art.drawSpot(g, cx - 50, top + 460, 120, m, t + i * 0.37);
    art.drawSpot(g, cx + 70, top + 490, 40, m, t + i * 0.37);
  });
}

function drawSmall(t: number) {
  const { g, w, h, dpr } = small;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paper(g, w, h);
  // 40 px on paper, 60 px on coloured cards, 40 px in a party-podium row
  MOODS.forEach((m, i) => {
    const x = 90 + i * 172;
    art.drawSpot(g, x - 35, 60, 48, m, t + i * 0.37);
    const card = CARD_COLORS[i % CARD_COLORS.length];
    sticker(g, () => rrPath(g, x - 5, 20, 80, 90, 16), card, { lw: 3, drop: 4 });
    art.drawSpot(g, x + 35, 65, 76, m, t + i * 0.37);
    text(g, m, x + 20, 140, { size: 15, weight: 500, color: PAL.inkSoft });
  });
  for (let i = 0; i < 6; i++) art.drawSpot(g, 120 + i * 60, 230, 48, MOODS[i], t + i);
  sticker(g, () => rrPath(g, 560, 175, 1180, 110, 22), PAL.ink, { lw: 0, drop: 4 });
  MOODS.forEach((m, i) => art.drawSpot(g, 620 + i * 116, 230, 104, m, t + i * 0.5));
}

function drawIcons(t: number) {
  const { g, w, h, dpr } = icons;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paper(g, w, h);
  ICON_IDS.forEach((id, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x0 = col * 360;
    const top = row * 266;
    box(g, x0 + 116, top + 126, 192);
    box(g, x0 + 278, top + 82, 96);
    box(g, x0 + 278, top + 180, 48);
    art.drawIcon(g, id, x0 + 116, top + 126, 192, t);
    art.drawIcon(g, id, x0 + 278, top + 82, 96, t);
    art.drawIcon(g, id, x0 + 278, top + 180, 48, t);
    text(g, id, x0 + 116, top + 248, { size: 17, weight: 600, color: PAL.inkSoft });
  });
}

function frame(ms: number) {
  const t = frozen ?? (ms / 1000) * speed;
  drawMoods(t);
  drawSmall(t);
  drawIcons(t);
  if (frozen === null) requestAnimationFrame(frame);
}

/** ?bounds: measure how far each mood / icon paints outside its size×size box over 12 s of animation. */
function measure() {
  const S = qs.has('size') ? parseInt(qs.get('size')!) : 200;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const res: Record<string, [number, number, number, number]> = {};
  const run = (name: string, draw: (t: number) => void) => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let t = 0; t < 12; t += 0.07) {
      g.clearRect(0, 0, S * 2, S * 2);
      draw(t);
      const d = g.getImageData(0, 0, S * 2, S * 2).data;
      for (let y = 0; y < S * 2; y++)
        for (let x = 0; x < S * 2; x++)
          if (d[(y * S * 2 + x) * 4 + 3] > 8) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
    }
    // in % of size, relative to the box centre: box is -50..50
    res[name] = [x0, y0, x1 + 1, y1 + 1].map((v) => Math.round(((v - S) / S) * 1000) / 10) as [number, number, number, number];
  };
  for (const m of MOODS) run('spot:' + m, (t) => art.drawSpot(g, S, S, S, m, t));
  for (const id of ICON_IDS) run('icon:' + id, (t) => art.drawIcon(g, id, S, S, S, t));
  return res;
}

(window as unknown as { __art: typeof art }).__art = art;

document.fonts.ready.then(() => {
  if (qs.has('bounds')) (window as unknown as { __bounds: unknown }).__bounds = measure();
  frame(performance.now());
  (window as unknown as { __ready: boolean }).__ready = true;
});
