// Headless check for the angle challenge: drags the arm to exact / slightly off / way off angles on several seeds,
// plus a tap without dragging (must warn, no result). Screenshots → tools/out/angle-*.png
import { launch, open, sleep, result } from './_labkit.ts';
const { browser, page, errors, w } = await launch();
const tag = w === 390 ? '' : `-${w}`;
const fails: string[] = [];
const cases = { perfect: 0.1, decent: -3.2, sloppy: 12 } as const;
for (const seed of [1, 2, 3, 4, 5, 6]) {
  const row: string[] = [];
  let N = 0;
  for (const [name, off] of Object.entries(cases)) {
    await open(page, 'angle', seed);
    if (seed === 1 && name === 'perfect') await page.screenshot({ path: `tools/out/angle${tag}-intro.png` });
    await page.evaluate(() => (window as any).__lab.start());
    const d = await page.evaluate(() => (window as any).__lab.run.debug());
    N = d.N;
    const sd = Math.sign(((d.movA - d.fixedA + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) || 1;
    const target = d.fixedA + sd * (N + off) * (Math.PI / 180);
    const pts = [];
    const steps = 40;
    // grab the handle and sweep to the target angle (with a little radial wobble like a real finger)
    let a0 = d.movA;
    let da = target - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const e = 1 - Math.pow(1 - k, 3);
      const a = a0 + da * e;
      const r = d.R * (1 + 0.04 * Math.sin(i * 0.7));
      pts.push({ x: d.P.x + Math.cos(a) * r, y: d.P.y + Math.sin(a) * r });
    }
    const shotMid = seed === 1 && name === 'decent';
    await page.evaluate(async (pts, shotMid) => {
      const lab = (window as any).__lab;
      if (!shotMid) return lab.drag(pts, 500);
      lab.run.down(pts[0]);
      for (let i = 1; i < pts.length * 0.7; i++) {
        await new Promise((r) => setTimeout(r, 12));
        lab.run.move(pts[i]);
      }
    }, pts, shotMid);
    if (shotMid) {
      await sleep(100);
      await page.screenshot({ path: `tools/out/angle${tag}-drag.png` });
      await page.evaluate(async (pts) => {
        const lab = (window as any).__lab;
        for (let i = Math.ceil(pts.length * 0.7); i < pts.length; i++) {
          await new Promise((r) => setTimeout(r, 12));
          lab.run.move(pts[i]);
        }
        lab.run.up(pts[pts.length - 1]);
      }, pts);
    }
    await sleep(1900);
    const r = await result(page);
    if (seed <= 2) await page.screenshot({ path: `tools/out/angle${tag}-${seed}-${name}.png` });
    row.push(`${name} ${r?.score.toFixed(1)} (${r?.detail})`);
    const s = r?.score ?? -1;
    if (name === 'perfect' && s < 98) fails.push(`seed ${seed} perfect ${s}`);
    if (name === 'decent' && (s < 82 || s > 92)) fails.push(`seed ${seed} decent ${s}`);
    if (name === 'sloppy' && s > 50) fails.push(`seed ${seed} sloppy ${s}`);
  }
  console.log(`seed ${seed} N=${String(N).padStart(3)} | ${row.join(' | ')}`);
}
await open(page, 'angle', 3);
await page.evaluate(() => (window as any).__lab.start());
const d = await page.evaluate(() => (window as any).__lab.run.debug());
await page.evaluate((p) => (window as any).__lab.tap(p, 60), { x: d.P.x + Math.cos(d.movA) * d.R, y: d.P.y + Math.sin(d.movA) * d.R });
await sleep(200);
await page.screenshot({ path: `tools/out/angle${tag}-warn.png` });
if ((await result(page)) !== null) fails.push('tap without drag produced a result');
await browser.close();
if (errors.length) console.log('ERRORS', errors);
if (fails.length) console.log(fails.join('\n'));
const ok = fails.length === 0 && errors.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
