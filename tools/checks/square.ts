// Headless check for the square challenge: near-perfect / decent / sloppy hand-drawn squares (rounded corners,
// wobble, aspect error, rotation), a circle (must score low), and invalid strokes. Screenshots → tools/out/square-*.png
import { launch, open, sleep, result } from './_labkit.ts';
const { browser, page, errors, w } = await launch();
const tag = w === 390 ? '' : `-${w}`;
const fails: string[] = [];

/** A hand-ish square: rounded corners (rc = radius / side), wobble (fraction of side), aspect, rotation. */
function squarePts(c: { x: number; y: number }, side: number, rc: number, wob: number, aspect: number, rot: number, turns = 1.03) {
  const hw = (side * aspect) / 2, hh = side / 2 / aspect;
  const r = rc * side;
  const poly: { x: number; y: number }[] = [];
  const cs = [
    [hw - r, hh - r, 0],
    [-hw + r, hh - r, Math.PI / 2],
    [-hw + r, -hh + r, Math.PI],
    [hw - r, -hh + r, (3 * Math.PI) / 2],
  ];
  for (const [x, y, a0] of cs) for (let i = 0; i <= 8; i++) {
    const a = a0 + (i / 8) * (Math.PI / 2);
    poly.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
  }
  // start mid right side, go around `turns` times
  const out: { x: number; y: number }[] = [];
  const n = poly.length;
  const start = n - 1;
  const total = Math.ceil(n * turns);
  for (let i = 0; i <= total; i++) {
    const a = poly[(start + i) % n], b = poly[(start + i + 1) % n];
    for (let k = 0; k < 4; k++) {
      const x = a.x + ((b.x - a.x) * k) / 4, y = a.y + ((b.y - a.y) * k) / 4;
      out.push({ x, y });
    }
  }
  return out.map((p, i) => {
    const th = (i / out.length) * Math.PI * 2;
    const f = 1 + wob * Math.sin(th * 3 + 0.5) + wob * 0.6 * Math.sin(th * 7);
    const x = p.x * f, y = p.y * f;
    return { x: c.x + x * Math.cos(rot) - y * Math.sin(rot), y: c.y + x * Math.sin(rot) + y * Math.cos(rot) };
  });
}
const cases = {
  perfect: [0.006, 0.002, 1.0, 0.15],
  decent: [0.08, 0.012, 1.05, -0.1],
  sloppy: [0.2, 0.035, 1.15, 0.3],
} as const;
for (const seed of [1, 2]) {
  for (const [name, [rc, wob, asp, rot]] of Object.entries(cases)) {
    await open(page, 'square', seed);
    if (seed === 1 && name === 'perfect') await page.screenshot({ path: `tools/out/square${tag}-intro.png` });
    await page.evaluate(() => (window as any).__lab.start());
    const d = await page.evaluate(() => (window as any).__lab.run.debug());
    const side = Math.min(d.area.w, d.area.h) * 0.55;
    const pts = squarePts(d.center, side, rc, wob, asp, rot + seed * 0.2);
    if (seed === 1 && name === 'decent') {
      await page.evaluate(async (pts) => {
        const lab = (window as any).__lab;
        lab.run.down(pts[0]);
        for (let i = 1; i < pts.length * 0.75; i++) {
          await new Promise((r) => setTimeout(r, 8));
          lab.run.move(pts[i]);
        }
      }, pts);
      await sleep(80);
      await page.screenshot({ path: `tools/out/square${tag}-drawing.png` });
      await page.evaluate(async (pts) => {
        const lab = (window as any).__lab;
        for (let i = Math.ceil(pts.length * 0.75); i < pts.length; i++) {
          await new Promise((r) => setTimeout(r, 8));
          lab.run.move(pts[i]);
        }
        lab.run.up(pts[pts.length - 1]);
      }, pts);
    } else await page.evaluate((pts) => (window as any).__lab.drag(pts, 900), pts);
    await sleep(1800);
    const r = await result(page);
    console.log(`seed ${seed} ${name.padEnd(8)} ${r?.score.toFixed(1)} (${r?.detail})`);
    await page.screenshot({ path: `tools/out/square${tag}-${seed}-${name}.png` });
    const s = r?.score ?? -1;
    if (name === 'perfect' && s < 95) fails.push(`seed ${seed} perfect ${s}`);
    if (name === 'decent' && (s < 70 || s > 88)) fails.push(`seed ${seed} decent ${s}`);
    if (name === 'sloppy' && s > 55) fails.push(`seed ${seed} sloppy ${s}`);
  }
}
// a circle is not a square
await open(page, 'square', 3);
await page.evaluate(() => (window as any).__lab.start());
let d = await page.evaluate(() => (window as any).__lab.run.debug());
const circ = [];
for (let i = 0; i <= 120; i++) {
  const th = (i / 120) * Math.PI * 2.05;
  circ.push({ x: d.center.x + 120 * Math.cos(th), y: d.center.y + 120 * Math.sin(th) });
}
await page.evaluate((pts) => (window as any).__lab.drag(pts, 800), circ);
await sleep(1800);
const rc = await result(page);
console.log('circle →', rc?.score.toFixed(1), rc?.detail);
await page.screenshot({ path: `tools/out/square${tag}-circle.png` });
if (!rc || rc.score > 25) fails.push(`circle scored ${rc?.score}`);
// invalid: half a loop
await open(page, 'square', 4);
await page.evaluate(() => (window as any).__lab.start());
d = await page.evaluate(() => (window as any).__lab.run.debug());
const halfLoop = squarePts(d.center, 220, 0.05, 0.01, 1, 0).slice(0, 70);
await page.evaluate((pts) => (window as any).__lab.drag(pts, 400), halfLoop);
await sleep(150);
await page.screenshot({ path: `tools/out/square${tag}-warn.png` });
if ((await result(page)) !== null) fails.push('half loop produced a result');
await browser.close();
if (errors.length) console.log('ERRORS', errors);
if (fails.length) console.log(fails.join('\n'));
const ok = fails.length === 0 && errors.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
