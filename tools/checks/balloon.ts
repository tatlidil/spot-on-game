// Headless check for "balloon": exact hold (solved with the run's offline predictor), sloppy under/over, pop,
// accidental tap, screenshots. Run: node tools/checks/balloon.ts   (dev server on :5410)
import { clean, expect, launch, load, open, result, retry, sleep, start } from './_util.ts';

const fails: string[] = [];
const browser = await launch();
const { page, errors } = await open(browser);

async function play(seed: number, ratio: number, shot?: string, extraMs = 0) {
  return retry(async () => {
    await load(page, 'balloon', seed);
    await clean(page);
    await start(page);
    const hold = await page.evaluate((ratio) => {
      const d = (window as any).__lab.run.dbg;
      let lo = 0;
      let hi = 8000;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (d.predict(m) < ratio) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    }, ratio);
    const h = hold + extraMs;
    await page.evaluate((h) => {
      const lab = (window as any).__lab;
      void lab.tap({ x: 200, y: 400 }, h);
    }, h);
    await sleep(h * 0.8);
    if (shot) await page.screenshot({ path: `tools/out/balloon-${shot}-mid.png` });
    await sleep(h * 0.2 + 1500);
    if (shot) await page.screenshot({ path: `tools/out/balloon-${shot}-reveal.png` });
    const r = await result(page);
    console.log(`seed ${seed} ratio ${ratio} hold ${h.toFixed(0)}ms →`, JSON.stringify(r));
    return r;
  });
}

for (const seed of [1, 2, 3, 4]) {
  const r = await play(seed, 1, `s${seed}`);
  expect(!!r && r.score >= 95, `seed ${seed}: exact hold should be ≥95, got ${r?.score}`, fails);
}
{
  const r = await play(5, 0.95, 'small');
  expect(!!r && r.score >= 74 && r.score <= 86, `5% small should be ~80, got ${r?.score}`, fails);
}
{
  const r = await play(6, 1.02, 'big');
  expect(!!r && r.score >= 86 && r.score <= 97, `2% big should be ~92, got ${r?.score}`, fails);
}
{
  const r = await play(7, 1.0, 'pop', 3000);
  expect(!!r && r.score === 0 && r.detail === 'POP!', `long hold should pop, got ${JSON.stringify(r)}`, fails);
}
await retry(async () => {
  await load(page, 'balloon', 8);
  await start(page);
  await page.evaluate(() => (window as any).__lab.tap({ x: 200, y: 400 }, 60));
  await sleep(300);
  await page.screenshot({ path: 'tools/out/balloon-warning.png' });
  expect((await result(page)) === null, 'a 60 ms tap must not finish', fails);
});
for (const [w, h] of [
  [375, 667],
  [430, 932],
] as const) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await retry(async () => {
    await load(page, 'balloon', 9);
    await clean(page);
    await sleep(250);
    await page.screenshot({ path: `tools/out/balloon-${w}x${h}-intro.png` });
  });
}
expect(errors.length === 0, `console errors: ${errors.join(' | ')}`, fails);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
