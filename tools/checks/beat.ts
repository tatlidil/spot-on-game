// Headless check for the beat challenge: a steady tapper, a sloppy one, an invalid (silent) attempt, screenshots.
// Run: node tools/checks/beat.ts  (dev server on :5410)
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails: string[] = [];

// offsets in fractions of a beat for the 8 player taps (null = skip)
const cases = [
  { name: 'good', vw: 390, vh: 844, seed: 5, offs: [0.01, -0.02, 0.015, -0.01, 0.02, -0.015, 0.01, -0.02], lo: 90, hi: 99.5 },
  { name: 'sloppy', vw: 375, vh: 667, seed: 9, offs: [0.05, -0.12, -0.08, null, -0.2, -0.15, -0.25, -0.3, -0.28], lo: 40, hi: 75 },
  { name: 'decent', vw: 430, vh: 932, seed: 2, offs: [0.04, -0.06, 0.07, -0.03, -0.08, 0.05, -0.1, -0.06], lo: 76, hi: 92 },
  // Bluetooth headphones: the same steady player, everything ~220 ms late (also taps along with the count-in)
  { name: 'bluetooth', vw: 390, vh: 844, seed: 7, lat: 220, offs: [0.01, -0.02, 0.015, -0.01, 0.02, -0.015, 0.01, -0.02], lo: 90, hi: 99.5 },
  // visual-only passes: screenshots disturb the in-page tap timing, so these are not scored
  { name: 'shots', vw: 390, vh: 844, seed: 5, offs: [0.01, -0.02, 0.015, -0.01, 0.02, -0.015, 0.01, -0.02], lo: 0, hi: 100 },
  { name: 'shots-small', vw: 375, vh: 667, seed: 9, offs: [0.05, -0.12, -0.08, null, -0.2, -0.15, -0.25, -0.3, -0.28], lo: 0, hi: 100 },
] as const;

for (const c of cases) for (let attempt = 0; attempt < 3; attempt++) {
  await page.setViewport({ width: c.vw, height: c.vh, deviceScaleFactor: 2 });
  await page.goto(`${process.env.LAB ?? "http://localhost:5410"}/lab.html?c=beat&seed=${c.seed}&level=1`, { waitUntil: 'networkidle0' });
  await sleep(300);
  if (c.name === 'shots') await page.screenshot({ path: 'tools/out/beat-intro.png' });
  const bpm = await page.evaluate(() => (window as any).__lab.run.debug().bpm as number);
  const I = 60000 / bpm;
  const lat = (c as { lat?: number }).lat ?? 0;
  // start and play the taps from inside the page with busy-waits for timing precision
  const shots = c.name.startsWith('shots');
  const play = page.evaluate(
    async (I, offs, lat) => {
      const lab = (window as any).__lab;
      lab.start();
      const t0 = performance.now() + 900; // the run sets t0 inside start(), after the lab's sfx.unlock()
      const b0 = t0 + 4 * I;
      const wait = async (t: number) => {
        while (performance.now() < t - 15) await new Promise((r) => setTimeout(r, 4));
        while (performance.now() < t) {}
      };
      // tap along with the count-in once (should not count)
      await wait(t0 + 2 * I + 10 + lat);
      lab.run.down({ x: 200, y: 600 });
      lab.run.up?.({ x: 200, y: 600 });
      for (let j = 0; j < offs.length; j++) {
        const o = offs[j];
        if (o === null) continue;
        await wait(b0 + (j + o) * I + lat);
        lab.run.down({ x: 200, y: 600 });
        lab.run.up?.({ x: 200, y: 600 });
      }
    },
    I,
    c.offs as unknown as (number | null)[],
    lat,
  );
  if (shots) {
    await sleep(900 + I * 1.1);
    await page.screenshot({ path: `tools/out/beat-${c.name}-count.png` });
    await sleep(I * 3.2);
    await page.screenshot({ path: `tools/out/beat-${c.name}-play.png` });
  }
  await play.catch(() => null);
  await sleep(500);
  if (shots) await page.screenshot({ path: `tools/out/beat-${c.name}-reveal-mid.png` });
  await sleep(1700);
  const res = await page.evaluate(() => (window as any).__lab.result);
  if (!res && attempt < 2) {
    console.log(c.name, 'no result (HMR reload?) — retrying');
    continue;
  }
  console.log(c.name, `${c.vw}x${c.vh}`, `${bpm} bpm`, JSON.stringify(res));
  await page.screenshot({ path: `tools/out/beat-${c.name}.png` });
  if (!res) fails.push(`${c.name}: no result`);
  else if (!(res.score >= c.lo && res.score <= c.hi)) fails.push(`${c.name} score ${res.score} not in ${c.lo}..${c.hi}`);
  break;
}

// invalid: never tap → warning + automatic restart, no result
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto(`${process.env.LAB ?? "http://localhost:5410"}/lab.html?c=beat&seed=4&level=1`, { waitUntil: 'networkidle0' });
await page.evaluate(() => (window as any).__lab.start());
const bpm = await page.evaluate(() => (window as any).__lab.run.debug().bpm as number);
await sleep(900 + (60000 / bpm) * 13.7 + 200);
await page.screenshot({ path: 'tools/out/beat-warn.png' });
const r0 = await page.evaluate(() => (window as any).__lab.result);
if (r0) fails.push('silent attempt produced a result');

const { evalBeat, steadyWord } = await import('../../src/challenges/beat.ts');
const pr = await page.evaluate(() => (window as any).__lab.run.prompt as string);
if (/\d|bpm/i.test(pr)) fails.push(`prompt shows numbers: ${pr}`);
const I = 600;
const mk = (f: (j: number) => number) => Array.from({ length: 8 }, (_, j) => 10000 + (j + f(j)) * I);
for (const [name, taps] of [
  ['3% jitter', mk((j) => (j % 2 ? 0.03 : -0.03))],
  ['8% jitter', mk((j) => (j % 2 ? 0.08 : -0.08))],
  ['20% jitter', mk((j) => (j % 2 ? 0.2 : -0.2))],
  ['started 1 late', Array.from({ length: 8 }, (_, j) => 10000 + (j + 1) * I)],
  ['double tap', [...mk(() => 0), 10000 + 3 * I + 40]],
  ['3% + BT 220ms', mk((j) => (j % 2 ? 0.03 : -0.03) + 220 / I)],
  ['3% + BT 250@500', Array.from({ length: 8 }, (_, j) => 10000 + (j + (j % 2 ? 0.03 : -0.03)) * 500 + 240)],
  ['speeding up', mk((j) => -0.03 * j)],
] as const) {
  const II = name.includes('@500') ? 500 : I;
  const e = evalBeat(taps as number[], 10000, II);
  console.log('curve', name.padEnd(16), `E=${(e.E * 100).toFixed(1)}%`, `offset=${e.offset.toFixed(0)}ms`, `score=${e.score.toFixed(1)}`, steadyWord(e.E));
  if (name.startsWith('3%') && Math.abs(e.score - 95) > 2) fails.push(`curve ${name}: ${e.score.toFixed(1)} (want ~95)`);
  if (name === 'speeding up' && e.drift > -0.12) fails.push('drift not detected');
}
await browser.close();
if (errors.length) fails.push(...errors.map((e) => 'console: ' + e));
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'OK');
process.exit(fails.length ? 1 : 0);
