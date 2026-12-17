// Small live canvases inside the DOM UI: Spot the mascot and challenge icons. One shared ticker redraws every
// mounted mini each frame (only while it is attached to the document).

import { art } from '../core/deps.ts';
import type { Mood } from '../art/api.ts';

interface Mini {
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  size: number;
  kind: 'spot' | 'icon';
  key: string;
  seen: boolean;
  born: number;
}

const minis = new Set<Mini>();

function make(kind: Mini['kind'], key: string, size: number, cls: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  cv.width = Math.round(size * dpr);
  cv.height = Math.round(size * dpr);
  cv.style.width = `${size}px`;
  cv.style.height = `${size}px`;
  cv.className = cls;
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const m: Mini = { cv, g, size, kind, key, seen: false, born: performance.now() };
  (cv as unknown as { __mini: Mini }).__mini = m;
  minis.add(m);
  return cv;
}

export function spotCanvas(mood: Mood, size: number, cls = 'mini-spot'): HTMLCanvasElement {
  return make('spot', mood, size, cls);
}

export function iconCanvas(id: string, size: number, cls = 'mini-icon'): HTMLCanvasElement {
  return make('icon', id, size, cls);
}

export function setMood(cv: HTMLCanvasElement, mood: Mood) {
  const m = (cv as unknown as { __mini?: Mini }).__mini;
  if (m) m.key = mood;
}

export function tickMinis(t: number) {
  for (const m of minis) {
    if (!m.cv.isConnected) {
      // a mini that was shown and then removed is gone for good; never-mounted ones get 10 s of grace
      if (m.seen || performance.now() - m.born > 10000) minis.delete(m);
      continue;
    }
    m.seen = true;
    const s = m.size;
    m.g.clearRect(0, 0, s, s);
    if (m.kind === 'spot') art.drawSpot(m.g, s / 2, s / 2, s, m.key as Mood, t);
    else art.drawIcon(m.g, m.key, s / 2, s / 2, s, t);
  }
}
