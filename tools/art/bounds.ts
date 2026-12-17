// Checks that Spot (every mood) and every icon stay inside their size×size box for 12 s of animation.
// node tools/art/bounds.ts  (dev server on :5413). Prints [left, top, right, bottom] in % of size; box = -50..50.
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  headless: true,
});
let bad = 0;
try {
  for (const size of [40, 120, 200]) {
  console.log(`--- size ${size}`);
  const page = await browser.newPage();
  await page.goto(`http://localhost:5413/art.html?t=0&bounds=1&size=${size}`, { waitUntil: 'networkidle0' });
  await page.waitForFunction('window.__ready === true', { timeout: 120000 });
  const res = (await page.evaluate('window.__bounds')) as Record<string, number[]>;
  for (const [k, b] of Object.entries(res)) {
    const out = b[0] < -50 || b[1] < -50 || b[2] > 50 || b[3] > 50;
    if (out) bad++;
    console.log(`${out ? 'OUT ' : 'ok  '} ${k.padEnd(16)} ${b.join('  ')}`);
  }
  await page.close();
  }
} finally {
  await browser.close();
}
process.exit(bad ? 1 : 0);
