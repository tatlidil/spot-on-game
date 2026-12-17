// Headless check for the color challenge: perfect / decent / sloppy mixes + an untouched submit.
// Screenshots → tools/out/color-*.png
import { launch, open, sleep, waitPhase, result } from './_labkit.ts';
const { browser, page, errors, w } = await launch();
const tag = w === 390 ? '' : `-${w}`;
const out: Record<string, number> = {};
const cases = [
  ['perfect', [0.004, -0.006, 0.005]],
  ['decent', [0.025, 0.08, -0.07]],
  ['sloppy', [0.07, -0.22, 0.15]],
] as const;
for (const [name, off] of cases) {
  for (const seed of [1, 2, 3]) {
    await open(page, 'color', seed);
    const shots = seed === 1 && name === 'perfect';
    if (shots) await page.screenshot({ path: `tools/out/color${tag}-intro.png` });
    await page.evaluate(() => (window as any).__lab.start());
    if (shots) {
      await sleep(900);
      await page.screenshot({ path: `tools/out/color${tag}-show.png` });
    }
    await waitPhase(page, 'mix');
    await page.evaluate(async (off) => {
      const lab = (window as any).__lab;
      const d = lab.run.debug();
      const L = d.layout;
      const tv = [d.target.h, d.target.s, d.target.v];
      for (let i = 0; i < 3; i++) {
        let v = tv[i] + off[i];
        if (i === 0) v = (v + 1) % 1;
        v = Math.min(1, Math.max(0, v));
        const y = L.rows[i];
        const x0 = L.trackX + d.val[i] * L.trackW;
        const x1 = L.trackX + v * L.trackW;
        const pts = [];
        for (let k = 0; k <= 20; k++) pts.push({ x: x0 + ((x1 - x0) * k) / 20, y: y + Math.sin(k) * 3 });
        await lab.drag(pts, 300);
      }
    }, off as unknown as number[]);
    if (seed === 1 && name === 'decent') await page.screenshot({ path: `tools/out/color${tag}-mix.png` });
    await page.evaluate(async () => {
      const lab = (window as any).__lab;
      const b = lab.run.debug().layout.btn;
      await lab.tap({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, 60);
    });
    await sleep(1700);
    const r = await result(page);
    console.log(name.padEnd(8), seed, r?.score.toFixed(1), r?.detail);
    out[`${name}${seed}`] = r?.score ?? -1;
    if (seed === 1) await page.screenshot({ path: `tools/out/color${tag}-${name}.png` });
  }
}
await open(page, 'color', 5);
await page.evaluate(() => (window as any).__lab.start());
await waitPhase(page, 'mix');
await page.evaluate(async () => {
  const lab = (window as any).__lab;
  const b = lab.run.debug().layout.btn;
  await lab.tap({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, 60);
});
await sleep(300);
await page.screenshot({ path: `tools/out/color${tag}-warn.png` });
const inv = await result(page);
console.log('untouched submit →', inv === null ? 'no result (ok)' : 'RESULT (bad)');
await browser.close();
const ok =
  [1, 2, 3].every((s) => out[`perfect${s}`] >= 95 && out[`decent${s}`] >= 60 && out[`decent${s}`] <= 92 && out[`sloppy${s}`] < out[`decent${s}`]) &&
  inv === null &&
  errors.length === 0;
if (errors.length) console.log('ERRORS', errors);
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
