// Shareable image cards (1080×1350, 4:5 — fits Instagram, WhatsApp and iMessage previews nicely).

import { FONT, PAL, alpha, paper, rrPath, sticker, text } from '../core/draw.ts';
import { art } from '../core/deps.ts';
import { stage } from '../game/stage.ts';
import { TIER_COLOR, TIER_MOOD, TIER_WORD, fmt, tierOf } from '../core/scoring.ts';
import type { ChallengeDef } from '../core/types.ts';

const W = 1080;
const H = 1350;

function base(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  paper(g, W, H, PAL.coral);
  return [cv, g];
}

function logo(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.04);
  text(g, 'Spot On!', 0, 0, { size, weight: 700, color: PAL.coral, outline: size * 0.07, drop: size * 0.07 });
  g.restore();
}

function footer(g: CanvasRenderingContext2D) {
  text(g, 'How good is your eye?  ·  Spot On! for iPhone', W / 2, H - 52, { size: 34, weight: 600, color: PAL.inkSoft });
}

function stamp(g: CanvasRenderingContext2D, word: string, color: string, x: number, y: number, size: number) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.08);
  g.font = `700 ${size}px ${FONT}`;
  const w = g.measureText(word).width + size * 0.9;
  const hh = size * 1.35;
  sticker(g, () => rrPath(g, -w / 2, -hh / 2, w, hh, hh * 0.3), color, { lw: 7, drop: 8 });
  text(g, word, 0, size * 0.04, { size, weight: 700, color: PAL.white, outline: 5 });
  g.restore();
}

/** The "look at my circle" card: a snapshot of the reveal on screen plus the score. */
export function revealCard(def: ChallengeDef, score: number, detail: string, snap?: HTMLCanvasElement): HTMLCanvasElement {
  const [cv, g] = base();
  logo(g, W / 2, 110, 92);
  text(g, def.title.toUpperCase(), W / 2, 205, { size: 40, weight: 600, color: PAL.inkSoft });

  // snapshot of the play area: the full-size reveal taken before the scene lifted (or the live canvas as a fallback)
  const a = stage.area;
  const src: CanvasImageSource = snap ?? stage.canvas;
  const sx = snap ? 0 : a.x * stage.dpr;
  const sy = snap ? 0 : a.y * stage.dpr;
  const sw = snap ? snap.width : a.w * stage.dpr;
  // drop the empty bottom of the area (challenges keep their reveal in the upper ~75%)
  const sh = (snap ? snap.height : a.h * stage.dpr) * 0.8;
  const boxW = 900;
  const boxH = 720;
  const bx = (W - boxW) / 2;
  const by = 250;
  sticker(g, () => rrPath(g, bx, by, boxW, boxH, 48), PAL.paper, { lw: 8, drop: 10 });
  g.save();
  rrPath(g, bx + 4, by + 4, boxW - 8, boxH - 8, 44);
  g.clip();
  const s = Math.max(boxW / sw, boxH / sh);
  const dw = sw * s;
  const dh = sh * s;
  try {
    g.drawImage(src, sx, sy, sw, sh, bx + (boxW - dw) / 2, by + (boxH - dh) * 0.3, dw, dh);
  } catch {
    /* tainted or unavailable: leave paper */
  }
  g.restore();

  const tier = tierOf(score);
  text(g, fmt(score), W / 2 - 90, 1085, { size: 150, weight: 700, color: PAL.ink, outline: 0 });
  stamp(g, TIER_WORD[tier], TIER_COLOR[tier], W / 2 + 270, 1060, 52);
  text(g, detail, W / 2 - 90, 1175, { size: 36, weight: 500, color: PAL.inkSoft });
  art.drawSpot(g, 140, 1110, 200, TIER_MOOD[tier], 0.3);
  footer(g);
  return cv;
}

export interface SetRow {
  def: ChallengeDef;
  score: number;
}

/** Daily / endless / party summary card. */
export function setCard(title: string, subtitle: string, rows: SetRow[], total: string, totalLabel: string): HTMLCanvasElement {
  const [cv, g] = base();
  logo(g, W / 2, 110, 92);
  text(g, title, W / 2, 210, { size: 50, weight: 700, color: PAL.ink });
  text(g, subtitle, W / 2, 268, { size: 36, weight: 500, color: PAL.inkSoft });

  const avg = rows.length ? rows.reduce((s, r) => s + r.score, 0) / rows.length : 0;
  text(g, total, W / 2, 400, { size: 170, weight: 700, color: PAL.ink, outline: 0 });
  text(g, totalLabel, W / 2, 500, { size: 36, weight: 600, color: PAL.inkSoft });

  const shown = rows.slice(0, 6);
  const rowH = 104;
  const top = 560;
  shown.forEach((r, i) => {
    const y = top + i * (rowH + 14);
    const t = tierOf(r.score);
    sticker(g, () => rrPath(g, 110, y, W - 220, rowH, 30), PAL.white, { lw: 6, drop: 7 });
    art.drawIcon(g, r.def.id, 175, y + rowH / 2, 76, 0);
    text(g, r.def.title, 235, y + rowH / 2 + 2, { size: 40, weight: 600, align: 'left', color: PAL.ink });
    g.fillStyle = alpha(TIER_COLOR[t], 1);
    rrPath(g, W - 330, y + 18, 200, rowH - 36, 22);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = PAL.ink;
    g.stroke();
    text(g, fmt(r.score), W - 230, y + rowH / 2 + 2, { size: 40, weight: 700, color: PAL.white, outline: 4 });
  });
  if (rows.length > shown.length) text(g, `+ ${rows.length - shown.length} more`, W / 2, top + shown.length * (rowH + 14) + 20, { size: 34, color: PAL.inkSoft });
  art.drawSpot(g, W - 150, 400, 210, TIER_MOOD[tierOf(avg)], 0.5);
  footer(g);
  return cv;
}

/** Party podium card: "Grandma beat the kids". */
export function partyCard(players: { name: string; color: string; total: number }[]): HTMLCanvasElement {
  const [cv, g] = base();
  logo(g, W / 2, 110, 92);
  text(g, 'PARTY RESULTS', W / 2, 205, { size: 40, weight: 600, color: PAL.inkSoft });
  const win = players[0];
  text(g, `${win.name} wins!`, W / 2, 300, { size: 92, weight: 700, color: PAL.ink, maxWidth: W - 120 });
  art.drawSpot(g, W / 2, 470, 230, 'ecstatic', 0.4);
  // podium: 2nd, 1st, 3rd
  const order = [1, 0, 2].filter((i) => players[i]);
  const heights = [300, 210, 150];
  const colW = 250;
  const baseY = 1060;
  order.forEach((pi, k) => {
    const p = players[pi];
    const x = W / 2 + (k - (order.length - 1) / 2) * (colW + 24);
    const hgt = heights[pi];
    sticker(g, () => rrPath(g, x - colW / 2, baseY - hgt, colW, hgt, 26), p.color, { lw: 7, drop: 9 });
    text(g, String(pi + 1), x, baseY - hgt / 2, { size: 110, weight: 700, color: PAL.white, outline: 7 });
    text(g, p.name, x, baseY - hgt - 70, { size: 48, weight: 700, color: PAL.ink, maxWidth: colW + 10 });
    text(g, String(Math.round(p.total * 10) / 10), x, baseY - hgt - 24, { size: 36, weight: 600, color: PAL.inkSoft });
  });
  const rest = players.slice(3);
  rest.forEach((p, i) => text(g, `${i + 4}. ${p.name} · ${Math.round(p.total * 10) / 10}`, W / 2, 1130 + i * 46, { size: 36, weight: 600, color: PAL.inkSoft }));
  footer(g);
  return cv;
}
