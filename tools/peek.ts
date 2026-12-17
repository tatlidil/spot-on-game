// Quick screenshot of the app at phone size. node tools/peek.ts [name] [w] [h] [localStorageJSON]
import puppeteer from 'puppeteer-core';
const [name = 'peek', w = '390', h = '844', ls = ''] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
page.on('pageerror', (e) => console.log('page error:', (e as Error).message));
await page.goto('http://localhost:5410/', { waitUntil: 'networkidle0' });
if (ls) {
  await page.evaluate((s) => { for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, JSON.stringify(v)); }, ls);
  await page.reload({ waitUntil: 'networkidle0' });
}
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: `tools/out/${name}.png` });
await browser.close();
console.log('saved', name);
