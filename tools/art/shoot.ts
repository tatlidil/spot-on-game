// Screenshot the art gallery headlessly: node tools/art/shoot.ts [t1,t2,...] [dpr]
// Needs the dev server: npx vite --port 5413 --strictPort. PNGs land in tools/art/out/.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const times = (process.argv[2] ?? '1.3').split(',').map(Number);
const dpr = Number(process.argv[3] ?? 1);
const base = process.env.ART_URL ?? 'http://localhost:5413/art.html';

const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  headless: true,
  args: ['--no-sandbox', '--hide-scrollbars'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1800, height: 1200, deviceScaleFactor: dpr });
  page.on('pageerror', (e) => console.error('page error:', e));
  for (const t of times) {
    await page.goto(`${base}${base.includes('?') ? '&' : '?'}t=${t}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction('window.__ready === true', { timeout: 15000 });
    for (const id of ['moods', 'small', 'icons']) {
      const el = await page.$('#' + id);
      if (!el) continue;
      const file = join(out, `${process.env.ART_TAG ?? ''}${id}${times.length > 1 ? '-t' + t : ''}.png`) as `${string}.png`;
      await el.screenshot({ path: file });
      console.log(file);
    }
  }
} finally {
  await browser.close();
}
