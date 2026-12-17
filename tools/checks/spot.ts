// Headless check for the spot challenge: a close tap, a sloppy tap, an invalid tap outside the board, screenshots.
// Run: node tools/checks/spot.ts  (dev server on :5410, or LAB=<url>)
import puppeteer from 'puppeteer-core';
import { spotScore } from '../../src/challenges/spot.ts';

const LAB = process.env.LAB ?? 'http://localhost:5410';
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails: string[] = [];

const cases = [
  { name: 'close', vw: 390, vh: 844, seed: 3, off: [9, -7], lo: 88, hi: 98 },
  { name: 'sloppy', vw: 375, vh: 667, seed: 12, off: [-70, 45], lo: 15, hi: 45 },
  { name: 'decent', vw: 430, vh: 932, seed: 6, off: [-18, 16], lo: 78, hi: 90 },
  { name: 'star', vw: 390, vh: 844, seed: 1, off: [2, 1], lo: 97, hi: 100 },
] as const;

for (const c of cases) for (let attempt = 0; attempt < 3; attempt++) {
  await page.setViewport({ width: c.vw, height: c.vh, deviceScaleFactor: 2 });
  await page.goto(`${LAB}/lab.html?c=spot&seed=${c.seed}&level=1`, { waitUntil: 'networkidle0' });
  await sleep(300);
  if (c.name === 'close') await page.screenshot({ path: 'tools/out/spot-intro.png' });
  await page.evaluate(() => (window as any).__lab.start());
  await sleep(900);
  await page.screenshot({ path: `tools/out/spot-${c.name}-flash.png` });
  await sleep(900);
  if (c.name === 'close') await page.screenshot({ path: 'tools/out/spot-wipe.png' });
  await sleep(1000);
  const dbg = await page.evaluate(() => (window as any).__lab.run.debug());
  if (dbg.phase !== 'tap') fails.push(`${c.name}: expected tap phase, got ${dbg.phase}`);
  if (c.name === 'close') {
    // outside the board → warning, no result
    await page.evaluate(() => (window as any).__lab.tap({ x: 2, y: 100 }, 20));
    await sleep(100);
    const r0 = await page.evaluate(() => (window as any).__lab.result);
    if (r0) fails.push('tap outside the board produced a result');
  }
  const p = { x: dbg.target.x + c.off[0], y: dbg.target.y + c.off[1] };
  // aim: press a bit off, slide onto the final point, release
  await page.evaluate(
    async (p) => {
      const lab = (window as any).__lab;
      lab.run.down({ x: p.x + 25, y: p.y - 20 });
      await new Promise((r) => setTimeout(r, 120));
      lab.run.move({ x: p.x + 8, y: p.y - 6 });
    },
    p,
  );
  await sleep(100);
  if (c.name === 'close') await page.screenshot({ path: 'tools/out/spot-aim.png' });
  await page.evaluate(async (p) => (window as any).__lab.run.up(p), p);
  await sleep(1500);
  const res = await page.evaluate(() => (window as any).__lab.result);
  if (!res && attempt < 2) {
    console.log(c.name, 'no result — retrying');
    continue;
  }
  const dist = Math.hypot(c.off[0], c.off[1]);
  console.log(c.name, `${c.vw}x${c.vh}`, `off ${dist.toFixed(1)} px`, JSON.stringify(res));
  await page.screenshot({ path: `tools/out/spot-${c.name}.png` });
  if (!res) fails.push(`${c.name}: no result`);
  else if (!(res.score >= c.lo && res.score <= c.hi)) fails.push(`${c.name} score ${res.score} not in ${c.lo}..${c.hi}`);
  break;
}
console.log('curve', [0, 4, 10, 15, 25, 40, 80, 120, 170].map((d) => `${d}px→${spotScore(d).toFixed(1)}`).join('  '));
await browser.close();
if (errors.length) fails.push(...errors.map((e) => 'console: ' + e));
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'OK');
process.exit(fails.length ? 1 : 0);
