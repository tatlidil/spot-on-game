// Headless audio check: starts a Vite dev server, opens audio.html in headless Chrome, then
//   1. calls every Sfx method before unlock and with garbage arguments (must not throw),
//   2. unlocks with a real click, plays music and a few sounds live (no console errors, context running),
//   3. renders every sound through an OfflineAudioContext and prints peak / RMS dBFS.
// Exits non-zero on throws, console errors, NaN output or a post-limiter peak above -0.5 dBFS.
//
//   node tools/audio-lab/check.ts [filter]        e.g. `node tools/audio-lab/check.ts stamp`

import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import type { Lab } from './main.ts';
import type { Measure } from './offline.ts';

declare global {
  interface Window {
    __lab: Lab;
  }
}

const root = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const filter = process.argv[2];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const server = await createServer({ root, logLevel: 'error', server: { port: 5413, strictPort: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5413/';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-first-run', '--mute-audio'],
});

const errors: string[] = [];
let fail = 0;
try {
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warn') errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
  await page.goto(base + 'audio.html', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !!window.__lab);

  // 1) Every method before unlock, with odd arguments, many times.
  const threw = await page.evaluate(() => {
    const s = window.__lab.sfx as unknown as Record<string, (...a: unknown[]) => void>;
    const out: string[] = [];
    const names = Object.getOwnPropertyNames(Object.getPrototypeOf(s)).filter(
      (n) => !['constructor', 'unlock', 'play', 'run', 'startPump', 'stopPump', 'kick', 'listen', 'liveBank', 'state'].includes(n) && typeof s[n] === 'function',
    );
    const args: unknown[][] = [[], [NaN], [Infinity], [-1], [1e9], [undefined], ['x'], [0.5, 0.5], [true]];
    for (const n of names) {
      for (const a of args) {
        for (let i = 0; i < 20; i++) {
          try {
            s[n](...a);
          } catch (e) {
            out.push(`${n}(${a.join(',')}): ${String(e)}`);
          }
        }
      }
    }
    return out;
  });
  console.log(`before unlock: ${threw.length ? 'THREW\n' + threw.slice(0, 10).join('\n') : 'every method x180 calls, no throw'}`);
  if (threw.length) fail++;

  // 2) Unlock with a real click, play live.
  await page.click('#unlock');
  await sleep(300);
  const live = await page.evaluate(async () => {
    const s = window.__lab.sfx;
    s.setVolumes(1, 1);
    s.music('menu');
    await new Promise((r) => setTimeout(r, 1500));
    s.tap();
    s.stamp(5);
    s.penStart();
    for (let i = 0; i < 300; i++) s.penLevel(i * 10);
    s.penStop();
    s.pourStart();
    s.pourLevel(0.5);
    await new Promise((r) => setTimeout(r, 600));
    s.pourStop();
    s.music('party');
    s.duck(true);
    await new Promise((r) => setTimeout(r, 1200));
    s.duck(false);
    s.suspend();
    s.tap();
    s.resume();
    await new Promise((r) => setTimeout(r, 300));
    const st = s.state();
    s.music('none');
    await new Promise((r) => setTimeout(r, 2500));
    return { state: st, voicesAfter: s.liveBank()?.activeVoices() ?? -1 };
  });
  console.log(`live: context ${live.state}; voices alive 2.5 s after music('none'): ${live.voicesAfter}`);
  if (live.state !== 'running') fail++;

  // 2b) Press every lab button live (with the party music on) and let it settle.
  await page.evaluate(() => window.__lab.sfx.music('party'));
  const labels = await page.$$eval('button[data-sound]', (bs) => bs.map((b) => (b as HTMLElement).dataset.sound ?? ''));
  for (const l of labels) {
    if (l.startsWith('suspend')) continue;
    await page.click(`button[data-sound="${l.replace(/"/g, '\\"')}"]`);
    await sleep(60);
  }
  await page.evaluate(() => window.__lab.sfx.music('none'));
  await sleep(5000);
  const settled = await page.evaluate(() => ({ voices: window.__lab.sfx.liveBank()?.activeVoices() ?? -1, state: window.__lab.sfx.state() }));
  console.log(`pressed ${labels.length - 1} lab buttons live; 5 s later: context ${settled.state}, voices alive ${settled.voices}`);
  if (settled.voices > 0) fail++;

  // 3) Offline renders.
  const t0 = Date.now();
  const rows: Measure[] = await page.evaluate((f) => window.__lab.runOffline(f), filter);
  const table = await page.evaluate((r) => window.__lab.fmtTable(r), rows);
  console.log(`\noffline renders (${((Date.now() - t0) / 1000).toFixed(1)} s, 48 kHz, volumes 1.0; dBFS; peak/rms/loud pre-limiter, loud = loudest 100 ms RMS):\n${table}`);
  const fx = rows.filter((r) => r.group !== 'music' && r.group !== 'stress');
  const hot = fx.filter((r) => r.peakDb > -4);
  const quiet = fx.filter((r) => r.peakDb < -20);
  const post = rows.filter((r) => r.postPeakDb > -0.5);
  const nan = rows.filter((r) => r.bad);
  const tails = rows.filter((r) => r.group !== 'music' && r.group !== 'stress' && r.tailDb > -60);
  console.log(`\nfx peaking above -4 dBFS: ${hot.map((r) => r.name).join(', ') || 'none'}`);
  console.log(`fx peaking below -20 dBFS: ${quiet.map((r) => r.name).join(', ') || 'none'}`);
  console.log(`not silent at the end (tail > -60 dBFS): ${tails.map((r) => r.name).join(', ') || 'none'}`);
  console.log(`post-limiter peak > -0.5 dBFS: ${post.map((r) => r.name).join(', ') || 'none'}`);
  if (post.length || nan.length) fail++;
} finally {
  await browser.close();
  await server.close();
}
console.log('\nconsole errors/warnings:', errors.length ? '\n' + errors.join('\n') : 'none');
if (errors.length) fail++;
process.exit(fail ? 1 : 0);
