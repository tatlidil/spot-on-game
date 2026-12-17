// Round-flow rules from the final QA pass (2026-11-03):
//  1. ✕ on the intro card opens the popup without starting the challenge.
//  2. ✕ mid-play freezes the challenge (stage.paused) until Stay.
//  3. Leaving a Daily challenge after it began spends its one try (0%); leaving from the intro card does not.
//  4. Endless: the last heart lost says "game over" and the button reads "See results".
//  5. A double tap on a menu tile doesn't skip the intro card.
import { launch } from './_labkit.ts';

const { browser, page, errors } = await launch();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (m: string) => {
  console.log('FAIL', m);
  process.exitCode = 1;
};
const phase = () => page.evaluate(() => (window as any).__so?.current?.phase ?? 'none');
const click = (sel: string, text = '') =>
  page.evaluate(
    (sel, text) => {
      const el = [...document.querySelectorAll<HTMLElement>(sel)].reverse().find((e) => e.innerText.toLowerCase().includes(text.toLowerCase()));
      if (!el) return false;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      el.click();
      return true;
    },
    sel,
    text,
  );
const realTap = async (sel: string) => {
  const box = await (await page.$(sel))!.boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
};
const modalText = () => page.evaluate(() => document.querySelector('.modal-body')?.textContent ?? '');
const daily = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('so.profile')!).daily)[0] as { scores: number[] });

await page.goto('http://localhost:5410/', { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('so.profile', JSON.stringify({ onboarded: true }));
});
await page.reload({ waitUntil: 'networkidle0' });
await sleep(600);

// 1. ✕ on the intro card (real mouse, so stacking order matters)
await click('.daily-card');
await page.waitForSelector('.intro');
await sleep(600);
await realTap('.banner .quit');
await sleep(400);
if ((await phase()) !== 'intro') fail(`✕ on intro started the round (phase ${await phase()})`);
if (!(await modalText()).includes('come back')) fail(`intro quit text: ${await modalText()}`);
await click('.modal .btn', 'Stay');
await sleep(400);

// 2. ✕ mid-play pauses
await realTap('.intro');
await sleep(400);
if ((await phase()) !== 'play') fail(`tap on intro didn't start (phase ${await phase()})`);
await realTap('.banner .quit');
await sleep(300);
if (!(await page.evaluate(() => (window as any).__so.current && document.querySelector('.modal')))) fail('no popup mid-play');
const paused = await page.evaluate(() => ({ paused: (window as any).__so.current.paused() }));
if (!paused.paused) fail(`stage not paused under the popup ${JSON.stringify(paused)}`);
if (!(await modalText()).includes('0%')) fail(`daily mid-play quit text: ${await modalText()}`);
await click('.modal .btn', 'Stay');
await sleep(300);
if (await page.evaluate(() => (window as any).__so.current.paused())) fail('still paused after Stay');

// 3. Leave mid-play → the round counts 0%
await realTap('.banner .quit');
await sleep(300);
await click('.modal .btn', 'Leave');
await sleep(800);
const d = await daily();
if (d.scores.length !== 1 || d.scores[0] !== 0) fail(`daily after leave: ${JSON.stringify(d.scores)}`);
// …and leaving from the intro card of the next one costs nothing
await click('.daily-card');
await page.waitForSelector('.intro');
await sleep(600);
await realTap('.banner .quit');
await sleep(300);
await click('.modal .btn', 'Leave');
await sleep(800);
if ((await daily()).scores.length !== 1) fail('leaving from intro spent a try');

// 5. double tap on Endless doesn't skip the intro card
await page.evaluate(() => {
  const el = [...document.querySelectorAll<HTMLElement>('.mode-tile')].find((e) => e.innerText.includes('Endless'))!;
  const box = el.getBoundingClientRect();
  (window as any).__tile = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
});
const tile = await page.evaluate(() => (window as any).__tile);
await page.mouse.click(tile.x, tile.y);
await sleep(90);
await page.mouse.click(tile.x, tile.y);
await sleep(400);
if ((await phase()) !== 'intro') fail(`double tap skipped the intro card (phase ${await phase()})`);

// 4. Endless: lose all three hearts
for (let i = 0; i < 3; i++) {
  await page.waitForSelector('.intro');
  await sleep(600);
  await realTap('.intro');
  await sleep(300);
  await page.evaluate(() => (window as any).__so.current.finish(5));
  for (let k = 0; k < 60 && (await phase()) !== 'card'; k++) await sleep(100);
  await sleep(500);
  const card = await page.evaluate(() => ({
    btn: document.querySelector<HTMLElement>('.score-actions .btn')!.innerText,
    note: [...document.querySelectorAll<HTMLElement>('.score-badges .badge')].map((b) => b.innerText).join(' '),
    hearts: document.querySelectorAll('.banner .heart:not(.lost)').length,
  }));
  const last = i === 2;
  if (last && (card.btn !== 'See results' || !card.note.includes('game over') || card.hearts !== 0)) fail(`last heart card: ${JSON.stringify(card)}`);
  if (!last && (card.btn !== 'Next' || card.hearts !== 2 - i)) fail(`heart ${i + 1} card: ${JSON.stringify(card)}`);
  await click('.score-actions .btn');
  await sleep(700);
}
await sleep(600);
if (!(await page.evaluate(() => document.body.innerText.includes('GAME OVER')))) fail('no game over screen');

if (errors.length) fail(`console errors: ${errors.join(' | ')}`);
await browser.close();
if (!process.exitCode) console.log('PASS');
