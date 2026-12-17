// Spot On! audio lab: a button for every Sfx method, live sliders for the continuous sounds, all stamp tiers and
// music modes, plus offline level renders. Open http://localhost:5412/audio.html (npx vite --port 5412).

import { sfxDebug as sfx } from '../../src/audio/index.ts';
import type { Tier } from '../../src/audio/api.ts';
import { fmtTable, runOffline } from './offline.ts';

const app = document.getElementById('app')!;
const stateEl = document.getElementById('state')!;

window.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });

function section(title: string): HTMLDivElement {
  const h = document.createElement('h2');
  h.textContent = title;
  const row = document.createElement('div');
  row.className = 'row';
  app.append(h, row);
  return row;
}

function button(row: HTMLElement, label: string, fn: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.sound = label;
  b.addEventListener('click', fn);
  row.append(b);
  return b;
}

/** A range input. `hold` sounds: pointerdown = start, input = level, pointerup = stop. */
function slider(
  row: HTMLElement,
  label: string,
  min: number,
  max: number,
  value: number,
  onInput: (v: number) => void,
  hold?: { start?: () => void; stop?: () => void },
): HTMLInputElement {
  const l = document.createElement('label');
  l.textContent = label;
  const r = document.createElement('input');
  r.type = 'range';
  r.min = String(min);
  r.max = String(max);
  r.step = String((max - min) / 1000);
  r.value = String(value);
  r.dataset.slider = label;
  const v = document.createElement('span');
  v.className = 'val';
  v.textContent = String(value);
  r.addEventListener('input', () => {
    v.textContent = Number(r.value).toFixed(2);
    onInput(Number(r.value));
  });
  if (hold) {
    r.addEventListener('pointerdown', () => hold.start?.());
    const end = () => hold.stop?.();
    r.addEventListener('pointerup', end);
    r.addEventListener('pointercancel', end);
  }
  l.append(r, v);
  row.append(l);
  return r;
}

document.getElementById('unlock')!.addEventListener('click', () => sfx.unlock());

// ---------------------------------------------------------------- mix
{
  const row = section('Mix and lifecycle');
  let mv = 1;
  let sv = 1;
  slider(row, 'music vol', 0, 1, 1, (v) => sfx.setVolumes((mv = v), sv));
  slider(row, 'sfx vol', 0, 1, 1, (v) => sfx.setVolumes(mv, (sv = v)));
  button(row, 'suspend()', () => sfx.suspend());
  button(row, 'resume()', () => sfx.resume());
}

// ---------------------------------------------------------------- music
{
  const row = section('Music');
  const modes = ['menu', 'play', 'party', 'none'] as const;
  const btns: HTMLButtonElement[] = [];
  for (const m of modes) {
    const b = button(row, `music('${m}')`, () => {
      sfx.music(m);
      btns.forEach((x) => x.classList.toggle('on', x === b && m !== 'none'));
    });
    btns.push(b);
  }
  let ducked = false;
  const d = button(row, 'duck', () => {
    ducked = !ducked;
    sfx.duck(ducked);
    d.classList.toggle('on', ducked);
  });
}

// ---------------------------------------------------------------- one-shots
const groups: [string, [string, () => void][]][] = [
  ['UI', [
    ['tap', () => sfx.tap()], ['back', () => sfx.back()], ['pop', () => sfx.pop()], ['whoosh', () => sfx.whoosh()],
    ['toggle(true)', () => sfx.toggle(true)], ['toggle(false)', () => sfx.toggle(false)], ['intro', () => sfx.intro()],
    ['go', () => sfx.go()],
  ]],
  ['Cutting / physical', [
    ['slice', () => sfx.slice()], ['thud(0)', () => sfx.thud(0)], ['thud(0.5)', () => sfx.thud(0.5)],
    ['thud(1)', () => sfx.thud(1)], ['clink', () => sfx.clink()], ['snap', () => sfx.snap()],
  ]],
  ['Balloon', [['balloonPop', () => sfx.balloonPop()], ['squeak', () => sfx.squeak()]]],
  ['Timing', [
    ['tick()', () => sfx.tick()], ['tick(true)', () => sfx.tick(true)], ['buttonClick', () => sfx.buttonClick()],
    ['beat(false)', () => sfx.beat(false)], ['beat(true)', () => sfx.beat(true)], ['tapHit(0)', () => sfx.tapHit(0)],
    ['tapHit(40)', () => sfx.tapHit(40)], ['tapHit(90)', () => sfx.tapHit(90)], ['tapHit(200)', () => sfx.tapHit(200)],
    ['metronome x8', () => metronome()],
  ]],
  ['Memory / reveal', [
    ['flash', () => sfx.flash()], ['hide', () => sfx.hide()], ['reveal', () => sfx.reveal()], ['bump', () => sfx.bump()],
    ['count(1..10)', () => countUp(10)], ['count(1)', () => sfx.count(1)], ['count(30)', () => sfx.count(30)],
  ]],
  ['Score', [
    ['scoreTick run', () => scoreRun()], ['confetti', () => sfx.confetti()], ['heartLost', () => sfx.heartLost()],
    ['newBest', () => sfx.newBest()], ['fanfare', () => sfx.fanfare()], ['pass', () => sfx.pass()],
  ]],
];
for (const [title, items] of groups) {
  const row = section(title);
  for (const [label, fn] of items) button(row, label, fn);
}
{
  const row = section('Stamp tiers');
  const names = ['0 Oops', '1 Okay', '2 Good', '3 Great', '4 Superb', '5 SPOT ON!'];
  names.forEach((n, k) => button(row, `stamp(${n})`, () => sfx.stamp(k as Tier)));
  button(row, 'full reveal (ticks + stamp 4)', () => scoreRun(4));
}

// ---------------------------------------------------------------- continuous
{
  const row = section('Continuous (hold the slider)');
  slider(row, 'pen speed', 0, 3000, 0, (v) => sfx.penLevel(v), { start: () => sfx.penStart(), stop: () => sfx.penStop() });
  slider(row, 'pour level', 0, 1, 0, (v) => sfx.pourLevel(v), { start: () => sfx.pourStart(), stop: () => sfx.pourStop() });
  slider(row, 'inflate size', 0, 1.2, 0, (v) => sfx.inflateLevel(v), { start: () => sfx.inflateStart(), stop: () => sfx.inflateStop() });
  let slideV = 0;
  slider(row, 'slide speed', 0, 1, 0, (v) => (slideV = v), { stop: () => (slideV = 0) });
  slider(row, 'slider()', 0, 1, 0.5, (v) => sfx.slider(v));
  const row2 = section('Continuous demos');
  button(row2, 'pen: draw a circle (1.5 s)', () => anim(1.5, (x) => sfx.penLevel(900 + 500 * Math.sin(x * 9)), () => sfx.penStop(), () => sfx.penStart()));
  button(row2, 'pour 0..1 (3 s)', () => anim(3, (x) => sfx.pourLevel(x), () => sfx.pourStop(), () => sfx.pourStart()));
  button(row2, 'inflate to 1.0 (2.5 s)', () => anim(2.5, (x) => sfx.inflateLevel(x), () => sfx.inflateStop(), () => sfx.inflateStart()));
  button(row2, 'overinflate + pop', () => anim(3, (x) => sfx.inflateLevel(1.25 * x), () => sfx.balloonPop(), () => sfx.inflateStart()));
  button(row2, 'puck flick', () => anim(2.2, (x) => sfx.slide((1 - x) ** 1.5), () => { sfx.slide(0); sfx.bump(); }));
  // slide() is called every frame like the game does
  const loop = () => {
    if (slideV > 0) sfx.slide(slideV);
    stateEl.textContent = `ctx ${sfx.state()} · voices ${sfx.liveBank()?.activeVoices() ?? 0}`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function anim(sec: number, step: (x: number) => void, end: () => void, start?: () => void): void {
  start?.();
  const t0 = performance.now();
  const f = () => {
    const x = Math.min(1, (performance.now() - t0) / (sec * 1000));
    step(x);
    if (x < 1) requestAnimationFrame(f);
    else end();
  };
  requestAnimationFrame(f);
}

function scoreRun(tier?: Tier): void {
  sfx.duck(true);
  anim(1.1, (x) => sfx.scoreTick(1 - (1 - x) ** 2), () => {
    if (tier !== undefined) sfx.stamp(tier);
    setTimeout(() => sfx.duck(false), 1500);
  });
}

function countUp(n: number): void {
  for (let i = 1; i <= n; i++) setTimeout(() => sfx.count(i), i * 160);
}

function metronome(): void {
  for (let i = 0; i < 8; i++) setTimeout(() => sfx.beat(i % 4 === 0), i * 500);
}

// ---------------------------------------------------------------- offline
document.getElementById('offline')!.addEventListener('click', async () => {
  const rep = document.getElementById('report')!;
  rep.textContent = 'rendering…';
  const rows = await runOffline();
  rep.textContent = fmtTable(rows);
});

export interface Lab {
  sfx: typeof sfx;
  runOffline: typeof runOffline;
  fmtTable: typeof fmtTable;
}
(window as unknown as { __lab: Lab }).__lab = { sfx, runOffline, fmtTable };
