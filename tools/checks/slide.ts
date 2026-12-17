// Headless check for "slide": a solved near-perfect flick, sloppy flicks (too hard / off-angle / too soft), invalid
// swipes, screenshots. Run: node tools/checks/slide.ts   (dev server on :5410)
import { clean, expect, launch, load, open, result, retry, sleep, start } from './_util.ts';

const fails: string[] = [];
const browser = await launch();
const { page, errors } = await open(browser);

/** Flick from the stone toward the target. speedScale/angleOff make it sloppy. Busy-waits in the page for exact timing. */
async function flick(seed: number, speedScale: number, angleOff: number, shot?: string, level = 1) {
  return retry(async () => {
    await load(page, 'slide', seed, level);
    await clean(page);
    await start(page);
    const info = await page.evaluate(
      async (speedScale, angleOff) => {
        const lab = (window as any).__lab;
        const d = lab.run.dbg;
        const W = d.laneW;
        const rest = d.rest;
        const tg = d.target;
        const D = 0.3; // finger travel in lane widths
        const REST_V = 0.27;
        let dir = Math.atan2(tg.u, tg.v - REST_V) + angleOff; // angle from straight up
        const u0 = Math.sin(dir) * D;
        const v0 = REST_V + Math.cos(dir) * D;
        dir = Math.atan2(tg.u - u0, tg.v - v0) + angleOff;
        let lo = 0.6;
        let hi = 9;
        for (let i = 0; i < 50; i++) {
          const m = (lo + hi) / 2;
          const p = d.predict(Math.sin(dir) * m, Math.cos(dir) * m, u0, v0);
          if (p.v < tg.v) lo = m;
          else hi = m;
        }
        const s = ((lo + hi) / 2) * speedScale; // units/s
        const pxs = s * W;
        const T = (D * W) / pxs; // seconds of finger travel
        const N = 14;
        const run = lab.run;
        const p0 = { x: rest.x, y: rest.y };
        const pt = (k: number) => ({ x: p0.x + Math.sin(dir) * D * W * k, y: p0.y - Math.cos(dir) * D * W * k });
        run.down(p0);
        const t0 = performance.now();
        for (let i = 1; i <= N; i++) {
          while (performance.now() < t0 + (T * 1000 * i) / N) {}
          run.move(pt(i / N));
        }
        run.up(pt(1));
        return { s, T, dir };
      },
      speedScale,
      angleOff,
    );
    await sleep(180);
    if (shot) await page.screenshot({ path: `tools/out/slide-${shot}-mid.png` });
    await sleep(3500);
    if (shot) await page.screenshot({ path: `tools/out/slide-${shot}-reveal.png` });
    const r = await result(page);
    console.log(`seed ${seed} speed×${speedScale} angle+${angleOff} (v=${info.s.toFixed(2)} u/s, ${(info.T * 1000).toFixed(0)}ms) →`, JSON.stringify(r));
    return r;
  });
}

for (const seed of [1, 2, 3, 4]) {
  const r = await flick(seed, 1, 0, `s${seed}`);
  expect(!!r && r.score >= 93, `seed ${seed}: solved flick should be ≥93, got ${r?.score}`, fails);
}
{
  const r = await flick(5, 1.18, 0, 'hard');
  expect(!!r && r.score >= 60 && r.score <= 90, `18% too hard → ${r?.score}`, fails);
}
{
  const r = await flick(6, 0.92, 0.1, 'angle');
  expect(!!r && r.score >= 50 && r.score <= 90, `soft + angle off → ${r?.score}`, fails);
}
{
  const r = await flick(7, 0.5, 0, 'soft');
  expect(!!r && r.score < 30, `way too soft → ${r?.score}`, fails);
}
// invalid: tap, and a downward swipe
await retry(async () => {
  await load(page, 'slide', 8);
  await start(page);
  const rest = await page.evaluate(() => (window as any).__lab.run.dbg.rest);
  await page.evaluate(async (rest) => {
    const lab = (window as any).__lab;
    await lab.tap(rest, 50);
    await lab.drag([rest, { x: rest.x, y: rest.y + 40 }], 150);
  }, rest);
  await sleep(200);
  await page.screenshot({ path: 'tools/out/slide-warning.png' });
  expect((await result(page)) === null, 'invalid flicks must not finish', fails);
});
for (const [w, h] of [
  [375, 667],
  [430, 932],
] as const) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await retry(async () => {
    await load(page, 'slide', 9, 2);
    await clean(page);
    await sleep(250);
    await page.screenshot({ path: `tools/out/slide-${w}x${h}-intro.png` });
  });
}
expect(errors.length === 0, `console errors: ${errors.join(' | ')}`, fails);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
