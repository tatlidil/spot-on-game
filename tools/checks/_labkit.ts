// Shared helpers for the headless challenge checks (color, balance, angle, line, square).
// Stubs Vite's HMR client so parallel edits elsewhere in the repo can't reload the page mid-test.
import puppeteer, { type Page } from 'puppeteer-core';

const HMR_STUB = `export function createHotContext(){return {data:{},accept(){},acceptExports(){},dispose(){},prune(){},invalidate(){},decline(){},on(){},off(){},send(){}}}
export function updateStyle(id,css){let s=document.querySelector('style[data-vite-dev-id="'+id+'"]');if(!s){s=document.createElement('style');s.setAttribute('data-vite-dev-id',id);document.head.appendChild(s)}s.textContent=css}
export function removeStyle(){}
export function injectQuery(u){return u}
export class ErrorOverlay{}`;

export async function launch(w = Number(process.env.W ?? 390), h = Number(process.env.H ?? 844)) {
  const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (r.url().includes('/@vite/client')) r.respond({ status: 200, contentType: 'application/javascript', body: HMR_STUB });
    else if (r.url().endsWith('/favicon.ico')) r.respond({ status: 204, body: '' });
    else r.continue();
  });
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return { browser, page, errors, w, h };
}

export async function open(page: Page, id: string, seed: number, level = 1) {
  await page.goto(`http://localhost:5410/lab.html?c=${id}&seed=${seed}&level=${level}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until run.debug().phase equals ph. */
export const waitPhase = (page: Page, ph: string) =>
  page.waitForFunction((ph) => (window as any).__lab.run.debug().phase === ph, { timeout: 30000, polling: 50 }, ph);

export const result = (page: Page) => page.evaluate(() => (window as any).__lab.result as { score: number; detail: string } | null);
