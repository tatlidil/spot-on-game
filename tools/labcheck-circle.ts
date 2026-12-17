import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
page.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
page.on('pageerror', (e) => console.log('page error:', (e as Error).message));
for (const [name, wob] of [['good', 0.02], ['wobbly', 0.12]] as const) {
  await page.goto('http://localhost:5410/lab.html?c=circle&seed=1', { waitUntil: 'networkidle0' });
  await page.evaluate(() => (window as any).__lab.start());
  await page.evaluate(async (wob) => {
    const lab = (window as any).__lab;
    const a = lab.area;
    const cx = a.x + a.w / 2, cy = a.y + a.h * 0.47, R = 120;
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const th = (i / 120) * Math.PI * 2.05;
      const r = R * (1 + wob * Math.sin(th * 3) + wob * 0.5 * Math.sin(th * 7));
      pts.push({ x: cx + r * Math.cos(th), y: cy + r * Math.sin(th) });
    }
    await lab.drag(pts, 900);
  }, wob);
  await new Promise((r) => setTimeout(r, 1600));
  const res = await page.evaluate(() => (window as any).__lab.result);
  console.log(name, JSON.stringify(res));
  await page.screenshot({ path: `tools/out/circle-${name}.png` });
}
await browser.close();
