// Shared bits for the headless challenge checks (puppeteer-core + the lab page on :5410).
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

export const CHROME = (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
export const BASE = 'http://localhost:5410/lab.html';

export async function launch(): Promise<Browser> {
  return puppeteer.launch({ executablePath: CHROME, headless: true });
}

export async function open(browser: Browser, w = 390, h = 844): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('favicon.ico') && errors.push(`${r.status()} ${r.url()}`));
  page.on('pageerror', (e) => errors.push(String((e as Error)?.message ?? e)));
  return { page, errors };
}

export async function load(page: Page, id: string, seed: number, level = 1) {
  await page.goto(`${BASE}?c=${id}&seed=${seed}&level=${level}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => ((window as any).__mark = 1));
}

/** Throws (→ retry) if Vite reloaded the page since load(). */
export async function alive(page: Page) {
  const ok = await page.evaluate(() => (window as any).__mark === 1);
  if (!ok) throw new Error('page reloaded (navigation)');
}

export async function start(page: Page) {
  await page.evaluate(() => (window as any).__lab.start());
}

export async function result(page: Page): Promise<{ score: number; detail: string } | null> {
  await alive(page);
  return page.evaluate(() => (window as any).__lab.result);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function expect(cond: boolean, msg: string, fails: string[]) {
  if (!cond) {
    fails.push(msg);
    console.log('  FAIL:', msg);
  }
}

/** Hide lab chrome (buttons, result box) for clean screenshots. */
export async function clean(page: Page) {
  await page.addStyleTag({ content: '#tools,#res{display:none!important}' });
}

/** Run fn, retrying when Vite hot-reloads the page mid-test (other files are being edited in parallel). */
export async function retry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const m = String((e as Error)?.message ?? e);
      if (i >= tries - 1 || !/context was destroyed|navigation|Target closed|detached|Not attached|Protocol error|reloaded|reading 'run'|__lab/i.test(m)) throw e;
      await sleep(800);
    }
  }
}
