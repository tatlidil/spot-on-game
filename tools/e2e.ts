// End-to-end walk through every screen and mode on the dev server (needs `npm run dev` on 5410).
// Real pointer input for the warm-up circle; other rounds are finished through the dev test hook.
// node tools/e2e.ts [width] [height]

import puppeteer, { type Page } from 'puppeteer-core';

const W = Number(process.argv[2] ?? 390);
const H = Number(process.argv[3] ?? 844);
const OUT = `tools/out/e2e-${W}x${H}`;
const errors: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String((e as Error).message)));
await import('node:fs').then((fs) => fs.mkdirSync(OUT, { recursive: true }));

let shot = 0;
async function snap(name: string) {
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, '0')}-${name}.png` });
}

async function clickText(p: Page, text: string, sel = 'button, .daily-card, .mode-tile, .ch-tile, .pass, .intro') {
  const ok = await p.evaluate(
    (text, sel) => {
      const els = [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed');
      const el = els.reverse().find((e) => e.innerText.replace(/\s+/g, ' ').toLowerCase().includes(text.toLowerCase()));
      if (!el) return false;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      el.click();
      return true;
    },
    text,
    sel,
  );
  if (!ok) throw new Error(`no clickable "${text}"`);
  await sleep(350);
}

async function phase(): Promise<string> {
  return page.evaluate(() => (window as any).__so?.current?.phase ?? 'none');
}

async function waitPhase(want: string, timeout = 8000) {
  const t0 = Date.now();
  while ((await phase()) !== want) {
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for phase ${want} (now ${await phase()})`);
    await sleep(80);
  }
}

async function tapIntro() {
  await page.waitForSelector('.intro', { timeout: 5000 });
  await sleep(550); // the card ignores taps for its first 450 ms (double-tap guard)
  await page.evaluate(() => document.querySelector('.intro')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await sleep(400);
}

/** Finish the current round via the hook and press the primary button. */
async function autoRound(score: number, shotName?: string, button?: string) {
  await tapIntro();
  await waitPhase('play');
  await page.evaluate((s) => (window as any).__so.current.finish(s), score);
  await waitPhase('card');
  await sleep(900);
  if (shotName) await snap(shotName);
  await page.evaluate((b) => {
    const btns = [...document.querySelectorAll<HTMLButtonElement>('.score-actions .btn')];
    const el = b ? btns.find((x) => x.innerText.includes(b)) : btns[0];
    el!.click();
  }, button ?? null);
  await sleep(500);
}

// ── 1. First launch: welcome + warm-up circle with real mouse input ──
await page.goto('http://localhost:5410/', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await sleep(900);
await snap('welcome');
await clickText(page, "Let's go");
await sleep(700);
await snap('warmup-intro');
await tapIntro();
await waitPhase('play');
{
  const area = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const cx = area.w / 2;
  const cy = await page.evaluate(() => {
    // circle centre = area.y + area.h * 0.47; area comes from the stage
    const top = Math.max(0, 12) + 92;
    const bottom = 12 + 18;
    return top + (innerHeight - top - bottom) * 0.47;
  });
  const R = Math.min(area.w, area.h) * 0.3;
  await page.mouse.move(cx + R, cy);
  await page.mouse.down();
  for (let i = 1; i <= 90; i++) {
    const th = (i / 90) * Math.PI * 2.03;
    const r = R * (1 + 0.025 * Math.sin(th * 4));
    await page.mouse.move(cx + r * Math.cos(th), cy + r * Math.sin(th));
    await sleep(8);
  }
  await page.mouse.up();
}
await waitPhase('card');
await sleep(1200);
await snap('warmup-card');
await clickText(page, 'Continue');
await sleep(700);
await snap('home-fresh');

// ── 2. Daily 5 ──
await clickText(page, 'DAILY 5');
await sleep(500);
const dailyScores = [97.3, 84.1, 99.4, 62.5, 45];
for (let i = 0; i < 5; i++) await autoRound(dailyScores[i], i === 0 || i === 2 ? `daily-card-${i + 1}` : undefined);
await sleep(1200);
await snap('daily-results');
await clickText(page, 'Home');
await sleep(600);
await snap('home-daily-done');
await clickText(page, 'DAILY 5');
await sleep(800);
await snap('daily-results-again');
await clickText(page, 'Home');

// ── 3. Endless: pass two, then fail three ──
await clickText(page, 'Endless');
for (const s of [88, 91, 30, 40, 20]) await autoRound(s, s === 30 ? 'endless-card-fail' : undefined);
await sleep(1200);
await snap('endless-results');
await clickText(page, 'Home');

// ── 4. Party with 3 players ──
await clickText(page, 'Party');
await sleep(500);
await clickText(page, 'Add player');
await page.evaluate(() => {
  const names = ['Maya', 'Grandpa', 'Leo'];
  document.querySelectorAll<HTMLInputElement>('input.name').forEach((el, i) => {
    el.value = names[i];
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
});
await snap('party-setup');
await clickText(page, 'Start the party');
for (let r = 0; r < 5; r++) {
  for (let p = 0; p < 3; p++) {
    await page.waitForSelector('.pass', { timeout: 5000 });
    if (r === 0 && p === 0) await snap('party-pass');
    await clickText(page, 'ready', '.pass');
    await autoRound(60 + ((r * 7 + p * 13) % 40), r === 0 && p === 1 ? 'party-card' : undefined);
  }
  if (r < 4) {
    await page.waitForSelector('.standings', { timeout: 5000 });
    if (r === 0) await snap('party-standings');
    await clickText(page, 'Next round');
  }
}
await sleep(1400);
await snap('party-podium');
await clickText(page, 'Home');

// ── 5. Practice ──
await clickText(page, 'Practice');
await sleep(600);
await snap('practice-grid');
await page.evaluate(() => (document.querySelector('.ch-tile') as HTMLElement).click());
await sleep(500);
await autoRound(93.2, 'practice-card', 'Try again');
await autoRound(99.1, undefined, 'Back');
await sleep(600);
await snap('practice-grid-after');
await page.evaluate(() => (document.querySelector('.icon-btn.back') as HTMLElement).click());
await sleep(500);

// ── 6. Settings ──
await page.evaluate(() => (document.querySelector('.gear') as HTMLElement).click());
await sleep(600);
await snap('settings');
await page.evaluate(() => (document.querySelector('.toggle') as HTMLElement).click());
await page.evaluate(() => (document.querySelector('.icon-btn.back') as HTMLElement).click());
await sleep(500);

// ── 7. Quit mid-round ──
await clickText(page, 'Endless');
await tapIntro();
await page.evaluate(() => (document.querySelector('.banner .quit') as HTMLElement).click());
await sleep(500);
await snap('quit-confirm');
await clickText(page, 'Leave', '.modal button');
await sleep(800);
await snap('home-end');

const persisted = await page.evaluate(() => localStorage.getItem('so.profile'));
const prof = JSON.parse(persisted ?? '{}');
console.log('profile:', JSON.stringify({ rounds: prof.rounds, spotOns: prof.spotOns, endlessBest: prof.endlessBest, partyGames: prof.partyGames, bests: prof.bests }));
await browser.close();
if (errors.length) {
  console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
  process.exit(1);
}
console.log(`e2e OK (${W}x${H}), ${shot} screenshots in ${OUT}`);
