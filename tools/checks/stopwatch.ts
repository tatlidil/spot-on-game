// Headless check for the stopwatch challenge: near-perfect and sloppy stops, three phone sizes, screenshots.
// Run: node tools/checks/stopwatch.ts  (dev server on :5410)
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fails: string[] = [];

const cases = [
  { name: 'good', off: 0.03, vw: 390, vh: 844, seed: 7 },
  { name: 'sloppy', off: -0.42, vw: 375, vh: 667, seed: 11 },
  { name: 'late', off: 0.12, vw: 430, vh: 932, seed: 3 },
] as const;

for (const c of cases) for (let attempt = 0; attempt < 2; attempt++) {
  await page.setViewport({ width: c.vw, height: c.vh, deviceScaleFactor: 2 });
  await page.goto(`${process.env.LAB ?? "http://localhost:5410"}/lab.html?c=stopwatch&seed=${c.seed}&level=1`, { waitUntil: 'networkidle0' });
  await sleep(300);
  if (c.name === 'good') await page.screenshot({ path: 'tools/out/stopwatch-intro.png' });
  await page.evaluate(() => (window as any).__lab.start());
  const prompt = await page.evaluate(() => (window as any).__lab.run.prompt as string);
  const target = Number(prompt.match(/([\d.]+) s/)![1]);
  // invalid: double tap → warning, no result
  if (c.name === 'good') {
    await page.evaluate(async () => {
      const lab = (window as any).__lab;
      await lab.tap({ x: 200, y: 600 }, 30);
      await new Promise((r) => setTimeout(r, 200));
      await lab.tap({ x: 200, y: 600 }, 30);
    });
    await sleep(250);
    await page.screenshot({ path: 'tools/out/stopwatch-warn.png' });
    const r0 = await page.evaluate(() => (window as any).__lab.result);
    if (r0) fails.push('double tap produced a result');
    await sleep(600);
  }
  const p = { x: c.vw / 2, y: c.vh * 0.7 };
  await page.evaluate(async (p) => {
    (window as any).__swStart = performance.now();
    return (window as any).__lab.tap(p, 40);
  }, p);
  await sleep(1000);
  if (c.name === 'good') await page.screenshot({ path: 'tools/out/stopwatch-running.png' });
  await sleep(1300);
  if (c.name === 'good') await page.screenshot({ path: 'tools/out/stopwatch-hidden.png' });
  // stop precisely: busy-wait in page from the run's own start
  await page.evaluate(
    async (ms, p) => {
      const lab = (window as any).__lab;
      const end = ((window as any).__swStart as number) + ms;
      while (performance.now() < end - 20) await new Promise((r) => setTimeout(r, 5));
      while (performance.now() < end) {}
      lab.run.down(p);
    },
    (target + c.off) * 1000,
    p,
  );
  await sleep(250);
  await page.screenshot({ path: `tools/out/stopwatch-${c.name}-slam.png` });
  await sleep(1300);
  const res = await page.evaluate(() => (window as any).__lab.result);
  if (!res && attempt === 0) {
    console.log(c.name, 'no result (page reloaded by HMR?) — retrying');
    continue;
  }
  console.log(c.name, `${c.vw}x${c.vh}`, 'target', target, JSON.stringify(res));
  await page.screenshot({ path: `tools/out/stopwatch-${c.name}.png` });
  if (!res) fails.push(`${c.name}: no result`);
  else if (c.name === 'good' && !(res.score > 88 && res.score < 100)) fails.push(`good score ${res.score}`);
  else if (c.name === 'sloppy' && !(res.score > 30 && res.score < 60)) fails.push(`sloppy score ${res.score}`);
  else if (c.name === 'late' && !(res.score > 70 && res.score < 88)) fails.push(`late score ${res.score}`);
  break;
}
// pure score curve
const { stopwatchScore } = await import('../../src/challenges/stopwatch.ts');
console.log('curve', [0, 0.005, 0.05, 0.15, 0.5, 1].map((e) => `${e}s→${stopwatchScore(e).toFixed(1)}`).join('  '));
await browser.close();
if (errors.length) fails.push(...errors.map((e) => 'console: ' + e));
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'OK');
process.exit(fails.length ? 1 : 0);
