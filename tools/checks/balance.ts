// Headless check for the balance challenge: taps at / near / far from the true balance point on several seeds
// (covers every object kind), plus an off-object tap. Screenshots → tools/out/balance-*.png
import { launch, open, sleep, result } from './_labkit.ts';
const { browser, page, errors, w } = await launch();
const tag = w === 390 ? '' : `-${w}`;
const fails: string[] = [];
const seen = new Set<string>();
const offs = { perfect: 0.002, decent: -0.025, sloppy: 0.11 } as const;
for (const seed of [1, 4, 7, 12, 13, 14, 23, 29]) {
  const row: string[] = [];
  let kind = '';
  for (const [name, off] of Object.entries(offs)) {
    await open(page, 'balance', seed);
    const d0 = await page.evaluate(() => (window as any).__lab.run.debug());
    kind = d0.kind;
    const first = !seen.has(kind);
    if (first && name === 'perfect') await page.screenshot({ path: `tools/out/balance${tag}-${kind}-intro.png` });
    await page.evaluate(() => (window as any).__lab.start());
    const x = d0.cx + (d0.com + off - 0.5) * d0.L;
    const p = { x, y: d0.y0 - 6 };
    await page.evaluate((p) => (window as any).__lab.run.down(p), p);
    await sleep(120);
    if (first && name === 'decent') await page.screenshot({ path: `tools/out/balance${tag}-${kind}-aim.png` });
    await page.evaluate((p) => (window as any).__lab.run.up(p), p);
    await sleep(2300);
    const r = await result(page);
    const th = await page.evaluate(() => (window as any).__lab.run.debug().theta);
    if (first && name !== 'perfect') await page.screenshot({ path: `tools/out/balance${tag}-${kind}-${name}.png` });
    if (first && name === 'perfect') await page.screenshot({ path: `tools/out/balance${tag}-${kind}-perfect.png` });
    row.push(`${name} ${r?.score.toFixed(1)} θ=${((th * 180) / Math.PI).toFixed(1)}° (${r?.detail})`);
    const s = r?.score ?? -1;
    if (name === 'perfect' && s < 97) fails.push(`seed ${seed} perfect ${s}`);
    if (name === 'decent' && (s < 82 || s > 92)) fails.push(`seed ${seed} decent ${s}`);
    if (name === 'sloppy' && s > 60) fails.push(`seed ${seed} sloppy ${s}`);
  }
  seen.add(kind);
  console.log(`seed ${seed} ${kind.padEnd(6)} | ${row.join(' | ')}`);
}
// off-object tap → warning, no result
await open(page, 'balance', 1);
await page.evaluate(() => (window as any).__lab.start());
const a = await page.evaluate(() => (window as any).__lab.area);
await page.evaluate((p) => (window as any).__lab.tap(p, 50), { x: a.x + a.w / 2, y: a.y + 10 });
await sleep(200);
await page.screenshot({ path: `tools/out/balance${tag}-warn.png` });
if ((await result(page)) !== null) fails.push('off-object tap produced a result');
await browser.close();
if (errors.length) console.log('ERRORS', errors);
console.log('kinds seen:', [...seen].join(', '));
const ok = fails.length === 0 && errors.length === 0;
if (fails.length) console.log(fails.join('\n'));
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
