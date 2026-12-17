// Headless check for the line challenge: near-perfect / decent / sloppy strokes on several seeds, plus invalid
// strokes (start off a dot, stop short). Screenshots → tools/out/line-*.png
import { launch, open, sleep, result } from './_labkit.ts';
const { browser, page, errors, w } = await launch();
const tag = w === 390 ? '' : `-${w}`;
const fails: string[] = [];
// [bow as fraction of length, wiggle px, end miss px]
const cases = { perfect: [0.001, 0.3, 1], decent: [0.018, 1.5, 5], sloppy: [0.07, 4, 14] } as const;
function stroke(a: any, b: any, bow: number, wig: number, miss: number, n = 60) {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const nx = -uy, ny = ux;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const off = Math.sin(k * Math.PI) * bow * L + Math.sin(k * 23) * wig;
    // start a little to the side of the dot, overshoot the end a little
    const along = -0.4 * miss + k * (L + 0.9 * miss);
    const side = off + (1 - k) * miss * 0.5;
    pts.push({ x: a.x + ux * along + nx * side, y: a.y + uy * along + ny * side });
  }
  return pts;
}
for (const seed of [1, 2, 3, 4, 5]) {
  const row: string[] = [];
  for (const [name, [bow, wig, miss]] of Object.entries(cases)) {
    await open(page, 'line', seed);
    if (seed === 1 && name === 'perfect') await page.screenshot({ path: `tools/out/line${tag}-intro.png` });
    await page.evaluate(() => (window as any).__lab.start());
    const d = await page.evaluate(() => (window as any).__lab.run.debug());
    const pts = stroke(d.dots[0], d.dots[1], bow, wig, miss);
    if (seed === 1 && name === 'decent') {
      await page.evaluate(async (pts) => {
        const lab = (window as any).__lab;
        lab.run.down(pts[0]);
        for (let i = 1; i < pts.length * 0.65; i++) {
          await new Promise((r) => setTimeout(r, 10));
          lab.run.move(pts[i]);
        }
      }, pts);
      await sleep(60);
      await page.screenshot({ path: `tools/out/line${tag}-drawing.png` });
      await page.evaluate(async (pts) => {
        const lab = (window as any).__lab;
        for (let i = Math.ceil(pts.length * 0.65); i < pts.length; i++) {
          await new Promise((r) => setTimeout(r, 10));
          lab.run.move(pts[i]);
        }
        lab.run.up(pts[pts.length - 1]);
      }, pts);
    } else await page.evaluate((pts) => (window as any).__lab.drag(pts, 600), pts);
    await sleep(1700);
    const r = await result(page);
    if (seed <= 2) await page.screenshot({ path: `tools/out/line${tag}-${seed}-${name}.png` });
    row.push(`${name} ${r?.score.toFixed(1)} (${r?.detail})`);
    const s = r?.score ?? -1;
    if (name === 'perfect' && s < 96) fails.push(`seed ${seed} perfect ${s}`);
    if (name === 'decent' && (s < 80 || s > 92)) fails.push(`seed ${seed} decent ${s}`);
    if (name === 'sloppy' && s > 70) fails.push(`seed ${seed} sloppy ${s}`);
  }
  console.log(`seed ${seed} | ${row.join(' | ')}`);
}
// invalid: start away from both dots; then stop halfway
await open(page, 'line', 3);
await page.evaluate(() => (window as any).__lab.start());
const d = await page.evaluate(() => (window as any).__lab.run.debug());
const mid = { x: (d.dots[0].x + d.dots[1].x) / 2, y: (d.dots[0].y + d.dots[1].y) / 2 };
await page.evaluate((p) => (window as any).__lab.drag([p, { x: p.x + 40, y: p.y }, { x: p.x + 80, y: p.y }], 100), mid);
const half = stroke(d.dots[0], d.dots[1], 0.01, 1, 2).slice(0, 30);
await page.evaluate((pts) => (window as any).__lab.drag(pts, 300), half);
await sleep(150);
await page.screenshot({ path: `tools/out/line${tag}-warn.png` });
if ((await result(page)) !== null) fails.push('invalid stroke produced a result');
await browser.close();
if (errors.length) console.log('ERRORS', errors);
if (fails.length) console.log(fails.join('\n'));
const ok = fails.length === 0 && errors.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
