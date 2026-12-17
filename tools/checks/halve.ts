// Headless check for "halve": near-perfect and sloppy cuts across several variants, invalid swipes, screenshots.
// Run: node tools/checks/halve.ts   (dev server on :5410)
import { clean, expect, launch, load, open, result, retry, sleep, start } from './_util.ts';

const fails: string[] = [];
const browser = await launch();
const { page, errors } = await open(browser);
const kinds = new Set<string>();

async function cut(seed: number, errPct: number, ang: number, shot?: string) {
  return retry(() => cut1(seed, errPct, ang, shot));
}
async function cut1(seed: number, errPct: number, ang: number, shot?: string) {
  await load(page, 'halve', seed);
  await clean(page);
  await start(page);
  const kind = await page.evaluate(() => (window as any).__lab.run.dbg.kind);
  kinds.add(kind);
  const [a, b] = await page.evaluate((e, ang) => (window as any).__lab.run.dbg.perfectCut(ang, e), errPct, ang);
  // mid-action: finger 70% across
  await page.evaluate(
    (a, b) => {
      const r = (window as any).__lab.run;
      r.down(a);
      for (let i = 1; i <= 7; i++) r.move({ x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 });
    },
    a,
    b,
  );
  await sleep(120);
  if (shot) await page.screenshot({ path: `tools/out/halve-${shot}-mid.png` });
  await page.evaluate((b) => {
    const r = (window as any).__lab.run;
    r.move(b);
    r.up(b);
  }, b);
  await sleep(1500);
  if (shot) await page.screenshot({ path: `tools/out/halve-${shot}-reveal.png` });
  const res = await result(page);
  console.log(`seed ${seed} ${kind} err ${errPct} →`, JSON.stringify(res));
  return res;
}

// a sweep of variants
for (const seed of [1, 2, 4, 7, 9, 14, 18, 24, 27, 30, 35, 52]) {
  const r = await cut(seed, 0, 0.3 + seed * 0.7, `s${seed}`);
  expect(!!r && r.score > 98.5, `seed ${seed} perfect cut should be ~100, got ${r?.score}`, fails);
}
for (const [e, lo, hi] of [
  [2, 90, 94],
  [5, 78, 82],
  [10, 58, 62],
] as const) {
  const r = await cut(3, e, 1.1);
  expect(!!r && r.score >= lo && r.score <= hi, `err ${e} → ${r?.score} not in ${lo}..${hi}`, fails);
}

// invalid: a tap, a swipe that stops inside the food, a miss — none may finish
await load(page, 'halve', 4);
await start(page);
const area = await page.evaluate(() => (window as any).__lab.area);
const cx = area.x + area.w / 2;
const cy = area.y + area.h * 0.47;
await page.evaluate(async (cx, cy) => {
  const lab = (window as any).__lab;
  await lab.tap({ x: cx, y: cy }, 60);
  await lab.drag([{ x: 10, y: cy }, { x: cx, y: cy }], 200);
  await lab.drag([{ x: 10, y: cy - 290 }, { x: 380, y: cy - 290 }], 200);
}, cx, cy);
await sleep(300);
await page.screenshot({ path: 'tools/out/halve-warning.png' });
expect((await result(page)) === null, 'invalid swipes must not finish', fails);

// small phone + big phone layout shots
for (const [w, h] of [
  [375, 667],
  [430, 932],
] as const) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await load(page, 'halve', 21);
  await clean(page);
  await sleep(200);
  await page.screenshot({ path: `tools/out/halve-${w}x${h}-intro.png` });
}

console.log('variants seen:', [...kinds].join(', '));
expect(errors.length === 0, `console errors: ${errors.join(' | ')}`, fails);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
