// node tools/montage.ts out.png colW file1 file2 ...  → a labelled grid of screenshots (for quick visual review)
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [out, colW, ...files] = process.argv.slice(2);
const cols = 4;
const cells = files.map((f) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${f.split('/').pop()}</figcaption></figure>`).join('');
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: cols * (+colW + 12), height: 400, deviceScaleFactor: 1 });
await page.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${cols},${colW}px);gap:12px;padding:6px;background:#333;font:12px sans-serif;color:#fff}figure{margin:0}img{width:100%;display:block}</style>${cells}`, { waitUntil: 'load' });
await page.screenshot({ path: out, fullPage: true });
await browser.close();
