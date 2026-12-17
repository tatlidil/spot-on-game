// Rough cost of drawSpot / drawIcon in headless Chrome: node tools/art/perf.ts (dev server on :5413).
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  headless: true,
});
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5413/art.html?t=0', { waitUntil: 'networkidle0' });
  await page.waitForFunction('window.__ready === true');
  const r = await page.evaluate(`(() => {
    const art = window.__art;
    const c = document.createElement('canvas'); c.width = 390 * 3; c.height = 844 * 3;
    const g = c.getContext('2d'); g.scale(3, 3);
    const moods = ['idle','happy','ecstatic','proud','ok','meh','sad','shocked','thinking','sleepy'];
    const N = 3000; let t0 = performance.now();
    for (let i = 0; i < N; i++) art.drawSpot(g, 100 + (i % 5) * 40, 200, 120, moods[i % 10], i * 0.016);
    g.getImageData(0, 0, 1, 1);
    const spot = (performance.now() - t0) / N;
    const ids = ['circle','halve','stopwatch','pour','color','balance','angle','line','count','balloon','beat','spot','square','slide'];
    t0 = performance.now();
    for (let i = 0; i < N; i++) art.drawIcon(g, ids[i % 14], 100 + (i % 5) * 40, 400, 96, i * 0.016);
    g.getImageData(0, 0, 1, 1);
    const icon = (performance.now() - t0) / N;
    return { spotMs: spot.toFixed(3), iconMs: icon.toFixed(3) };
  })()`);
  console.log(r);
} finally {
  await browser.close();
}
