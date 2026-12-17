// iOS launch image (2732×2732, centre-cropped by the storyboard): paper, Spot, the logo.
import { art } from '../../src/art/index.ts';
import { PAL, paper, text } from '../../src/core/draw.ts';

await document.fonts.load("700 100px 'Fredoka'");
const c = document.getElementById('c') as HTMLCanvasElement;
const g = c.getContext('2d')!;
const S = 2732;
paper(g, S, S);
// bigger dot grid to match the in-app look at 3x
g.fillStyle = PAL.paper;
g.fillRect(0, 0, S, S);
g.fillStyle = PAL.dots;
const step = 78;
for (let y = step / 2; y < S; y += step) for (let x = step / 2; x < S; x += step) g.fillRect(x - 3.3, y - 3.3, 6.6, 6.6);
art.drawSpot(g, S / 2, S / 2 - 120, 520, 'happy', 0.2);
g.save();
g.translate(S / 2, S / 2 + 290);
g.rotate(-0.05);
text(g, 'Spot On!', 0, 0, { size: 200, weight: 700, color: PAL.coral, outline: 14, drop: 14 });
g.restore();
(window as unknown as { __done: boolean }).__done = true;
