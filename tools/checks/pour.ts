// Headless check for "pour": exact hold (solved with the run's own offline predictor), sloppy holds, overflow,
// accidental tap, screenshots. Run: node tools/checks/pour.ts   (dev server on :5410)
import type { Page } from 'puppeteer-core';
import { clean, expect, launch, load, open, result, retry, sleep, start } from './_util.ts';

const fails: string[] = [];
const browser = await launch();
const { page, errors } = await open(browser);
const seen = new Set<string>();

async function solveHold(p: Page, levelOffset = 0) {
  return p.evaluate((off) => {
    const d = (window as any).__lab.run.dbg;
    let lo = 150;
    let hi = 9000;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (d.predict(m) < d.target + off) lo = m;
      else hi = m;
    }
    return { hold: (lo + hi) / 2, target: d.target, kind: d.kind, liquid: d.liquid };
  }, levelOffset);
}

async function play(seed: number, holdScale: number, levelOffset: number, shot?: string, level = 1) {
  return retry(async () => {
    await load(page, 'pour', seed, level);
    await clean(page);
    await start(page);
    const s = await solveHold(page, levelOffset);
    seen.add(`${s.kind}/${s.liquid}`);
    const hold = s.hold * holdScale;
    await page.evaluate((hold) => {
      const lab = (window as any).__lab;
      const a = lab.area;
      void lab.tap({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, hold);
    }, hold);
    await sleep(hold * 0.75);
    if (shot) await page.screenshot({ path: `tools/out/pour-${shot}-mid.png` });
    await sleep(hold * 0.25 + 1900);
    if (shot) await page.screenshot({ path: `tools/out/pour-${shot}-reveal.png` });
    const r = await result(page);
    console.log(`seed ${seed} ${s.kind}/${s.liquid} target ${s.target.toFixed(3)} hold ${hold.toFixed(0)}ms →`, JSON.stringify(r));
    return r;
  });
}

for (const seed of [3, 4, 8, 12, 18, 24, 30, 41]) {
  const r = await play(seed, 1, 0, `s${seed}`);
  expect(!!r && r.score >= 95, `seed ${seed}: exact hold should score ≥95, got ${r?.score}`, fails);
}
// sloppy: aim 4% of the glass height too high → ~86 (timing jitter adds a little)
for (const seed of [2, 5]) {
  const r = await play(seed, 1, 0.04, seed === 2 ? 'sloppy' : undefined);
  expect(!!r && r.score >= 78 && r.score <= 92, `seed ${seed}: sloppy should be ~86, got ${r?.score}`, fails);
}
// full-glass time at full tilt: 3.5–4 s (predict follows the run's flow)
for (const seed of [3, 8]) {
  await retry(async () => {
    await load(page, 'pour', seed);
    const ms = await page.evaluate(() => {
      const d = (window as any).__lab.run.dbg;
      let lo = 100,
        hi = 20000;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (d.predict(m) < 1) lo = m;
        else hi = m;
      }
      return lo;
    });
    console.log(`seed ${seed}: full glass after ~${(ms / 1000).toFixed(2)} s hold`);
    expect(ms > 3200 && ms < 4600, `seed ${seed}: full glass in ${ms} ms`, fails);
  });
}
// overflow
{
  const r = await play(3, 3, 0, 'overflow');
  expect(!!r && r.score === 0 && /Overflow/.test(r.detail), `overflow should be 0 / Overflow, got ${JSON.stringify(r)}`, fails);
}
// accidental tap → warning, no finish
await retry(async () => {
  await load(page, 'pour', 4);
  await start(page);
  await page.evaluate(() => (window as any).__lab.tap({ x: 200, y: 400 }, 40));
  await sleep(400);
  await page.screenshot({ path: 'tools/out/pour-warning.png' });
  expect((await result(page)) === null, 'a 40 ms tap must not finish', fails);
});

for (const [w, h] of [
  [375, 667],
  [430, 932],
] as const) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  for (const seed of [3, 6]) {
    await retry(async () => {
      await load(page, 'pour', seed);
      await clean(page);
      await sleep(250);
      await page.screenshot({ path: `tools/out/pour-${w}x${h}-s${seed}-intro.png` });
    });
  }
}

console.log('variants seen:', [...seen].join(', '));
expect(errors.length === 0, `console errors: ${errors.join(' | ')}`, fails);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
