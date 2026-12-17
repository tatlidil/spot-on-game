// App Store icon (icon.html): 1024×1024, opaque, square corners (iOS applies the mask).
// Spot's face, big, on a single bold colour with tonal bullseye rings radiating from his spot — "spot on".
// URL params for exploring: ?bg=sun&mood=idle&t=0.4&rings=patch|face&s=1080
import { art } from '../../src/art/index.ts';
import type { Mood } from '../../src/art/api.ts';
import { PAL, shade } from '../../src/core/draw.ts';

const qs = new URLSearchParams(location.search);
const BG: string = (PAL as Record<string, string>)[qs.get('bg') ?? 'sun'] ?? PAL.sun;
const mood = (qs.get('mood') ?? 'idle') as Mood;
const t = parseFloat(qs.get('t') ?? '27.9'); // a frame with eye contact, no blink, ears at rest
const S = parseFloat(qs.get('s') ?? '1120');
const FACE_Y = parseFloat(qs.get('fy') ?? '505');
const ringsAt = qs.get('rings') ?? 'patch';

const c = document.getElementById('c') as HTMLCanvasElement;
const g = c.getContext('2d', { alpha: false })!;
const N = 1024;

// Spot's head centre and his spot in icon pixels (see spot.ts: unit = size/100*0.785, head at -6 units).
const unit = (S / 100) * 0.785;
const cx = N / 2;
const faceY = FACE_Y;
const cy = faceY + 6 * unit;
const ring = ringsAt === 'face' ? { x: cx, y: faceY } : { x: cx + 18.6 * unit, y: faceY - 5 * unit };

g.fillStyle = BG;
g.fillRect(0, 0, N, N);
// bullseye: alternating tonal rings
const step = 96;
for (let r = Math.ceil(1500 / step) * step, i = 0; r > 0; r -= step, i++) {
  g.beginPath();
  g.arc(ring.x, ring.y, r, 0, Math.PI * 2);
  g.fillStyle = (Math.round(r / step) % 2 === 0) ? BG : shade(BG, 0.12);
  g.fill();
}
// Drawn small and scaled up so the outline keeps the same weight relative to Spot as in the app (bold at 60 px).
const K = S / 240;
g.save();
g.scale(K, K);
art.drawSpot(g, cx / K, cy / K, S / K, mood, t);
g.restore();
(window as unknown as { __ready: boolean }).__ready = true;
