// Headless check for the count challenge: exact-ish and sloppy guesses entered through the real picker controls
// (drag the wheel, tap −/+, tap "That's it!"), three phone sizes, screenshots.
// Run: node tools/checks/count.ts  (dev server on :5410, or LAB=<url>)
import puppeteer from 'puppeteer-core';
import { countScore, countVariant } from '../../src/challenges/count.ts';
import { makeRng } from '../../src/core/rng.ts';

const LAB = process.env.LAB ?? 'http://localhost:5410';
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails: string[] = [];

const cases = [
  { name: 'close', vw: 390, vh: 844, seed: 21, level: 1, err: 0.05, lo: 85, hi: 100 },
  { name: 'sloppy', vw: 375, vh: 667, seed: 8, level: 1, err: -0.4, lo: 0, hi: 45 },
  { name: 'decent', vw: 430, vh: 932, seed: 14, level: 4, err: 0.12, lo: 70, hi: 90 },
] as const;

for (const c of cases) for (let attempt = 0; attempt < 3; attempt++) {
  const v = countVariant(makeRng(c.seed), c.level);
  const want = Math.max(1, Math.round(v.n * (1 + c.err)));
  await page.setViewport({ width: c.vw, height: c.vh, deviceScaleFactor: 2 });
  await page.goto(`${LAB}/lab.html?c=count&seed=${c.seed}&level=${c.level}`, { waitUntil: 'networkidle0' });
  await sleep(300);
  if (c.name === 'close') await page.screenshot({ path: 'tools/out/count-intro.png' });
  const n = await page.evaluate(() => (window as any).__lab.run.debug().n);
  if (n !== v.n) fails.push(`${c.name}: variant replay mismatch ${n} vs ${v.n}`);
  // invalid: tapping during the flash does nothing
  await page.evaluate(() => (window as any).__lab.start());
  await sleep(750);
  await page.evaluate(() => (window as any).__lab.tap({ x: 200, y: 400 }, 20));
  if (c.name !== 'decent') await page.screenshot({ path: `tools/out/count-${c.name}-flash.png` });
  await sleep(2600);
  const dbg = await page.evaluate(() => (window as any).__lab.run.debug());
  if (dbg.phase !== 'pick') fails.push(`${c.name}: expected pick phase, got ${dbg.phase}`);
  const P = dbg.picker;
  // drag the wheel most of the way (20 px per step, up = more), then fine-tune with the buttons
  const coarse = want - dbg.value - Math.sign(want - dbg.value) * 2;
  if (Math.abs(coarse) > 0) {
    const pts = [];
    for (let i = 0; i <= 30; i++) pts.push({ x: P.cx, y: P.wy - (coarse * 20 * i) / 30 + (coarse > 0 ? 40 : -40) * 0 });
    pts.push({ ...pts[pts.length - 1], y: pts[pts.length - 1].y - Math.sign(coarse) * 10 });
    await page.evaluate(async (pts) => (window as any).__lab.drag(pts, 500), pts);
  }
  for (let i = 0; i < 40; i++) {
    const cur = await page.evaluate(() => (window as any).__lab.run.debug().value);
    if (cur === want) break;
    await page.evaluate(async (p) => (window as any).__lab.tap(p, 30), cur < want ? P.plus : P.minus);
  }
  const final = await page.evaluate(() => (window as any).__lab.run.debug().value);
  if (final !== want) fails.push(`${c.name}: picker reached ${final}, wanted ${want}`);
  await sleep(150);
  await page.screenshot({ path: `tools/out/count-${c.name}-pick.png` });
  await page.evaluate(async (p) => (window as any).__lab.tap(p, 40), { x: P.cx, y: P.by });
  await sleep(1300);
  await page.screenshot({ path: `tools/out/count-${c.name}-counting.png` });
  await sleep(1500);
  const res = await page.evaluate(() => (window as any).__lab.result);
  if (!res && attempt < 2) {
    console.log(c.name, 'no result — retrying');
    continue;
  }
  console.log(c.name, `${c.vw}x${c.vh}`, `${v.kind} n=${v.n} guess=${want}`, JSON.stringify(res));
  await page.screenshot({ path: `tools/out/count-${c.name}.png` });
  if (!res) fails.push(`${c.name}: no result`);
  else if (!(res.score >= c.lo && res.score <= c.hi)) fails.push(`${c.name} score ${res.score} not in ${c.lo}..${c.hi}`);
  break;
}
console.log(
  'curve',
  [
    [30, 30],
    [31, 30],
    [33, 30],
    [27, 30],
    [37, 30],
    [45, 30],
    [15, 30],
  ]
    .map(([g, n]) => `${g}/${n}→${countScore(g, n).toFixed(1)}`)
    .join('  '),
);
// every kind renders: one screenshot per kind during the flash
for (let seed = 1, seen = new Set<string>(); seen.size < 5 && seed < 60; seed++) {
  const v = countVariant(makeRng(seed), 1);
  if (seen.has(v.kind)) continue;
  seen.add(v.kind);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${LAB}/lab.html?c=count&seed=${seed}&level=1`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => (window as any).__lab.start());
  await sleep(900);
  await page.screenshot({ path: `tools/out/count-kind-${v.kind}.png` });
}
await browser.close();
if (errors.length) fails.push(...errors.map((e) => 'console: ' + e));
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'OK');
process.exit(fails.length ? 1 : 0);
