// Challenge lab: run one challenge in isolation. URL: /lab.html?c=circle&seed=123&level=1
// Test hook for headless checks: window.__lab = { def, run, area, result, start(), drag(points, ms) }.

import { CHALLENGES, byId } from '../../src/challenges/index.ts';
import { makeRng } from '../../src/core/rng.ts';
import { Fx } from '../../src/core/fx.ts';
import { paper } from '../../src/core/draw.ts';
import type { ChallengeEnv, ChallengeRun, Pt, Result } from '../../src/core/types.ts';
import type { Sfx } from '../../src/audio/api.ts';

const audioMods = import.meta.glob<{ sfx: Sfx }>('../../src/audio/index.ts', { eager: true });
const noop: Sfx = new Proxy({}, { get: () => () => {} }) as Sfx;
const sfx: Sfx = Object.values(audioMods)[0]?.sfx ?? noop;

const q = new URLSearchParams(location.search);
const def = byId(q.get('c') ?? 'circle') ?? CHALLENGES[0];
let seed = Number(q.get('seed') ?? Math.floor(Math.random() * 1e9));
const level = Number(q.get('level') ?? 1);

const canvas = document.getElementById('c') as HTMLCanvasElement;
const g = canvas.getContext('2d')!;
const fx = new Fx();
const area = { x: 0, y: 0, w: 0, h: 0 };
let dpr = 1;
function resize() {
  dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  area.x = 0;
  area.y = 96;
  area.w = innerWidth;
  area.h = innerHeight - 96 - 150;
  fx.w = innerWidth;
  fx.h = innerHeight;
}
resize();
addEventListener('resize', resize);

const pick = document.getElementById('pick') as HTMLSelectElement;
for (const c of CHALLENGES) pick.add(new Option(c.id, c.id, c.id === def.id, c.id === def.id));
pick.onchange = () => (location.search = `?c=${pick.value}&seed=${seed}&level=${level}`);
document.getElementById('retry')!.onclick = () => (location.search = `?c=${def.id}&seed=${seed}&level=${level}`);
document.getElementById('next')!.onclick = () => (location.search = `?c=${def.id}&seed=${Math.floor(Math.random() * 1e9)}&level=${level}`);

let run: ChallengeRun;
let started = false;
let result: Result | null = null;
let t = 0;
const resEl = document.getElementById('res')!;
const env: ChallengeEnv = {
  rng: makeRng(seed),
  level,
  area,
  sfx,
  haptic: { tick() {}, thud() {}, heavy() {}, success() {}, warning() {} },
  fx,
  finish(r) {
    if (result) throw new Error('finish() called twice');
    result = r;
    setTimeout(() => {
      resEl.style.display = 'block';
      resEl.textContent = `${r.score.toFixed(1)}% — ${r.detail}`;
    }, def.revealMs);
  },
  hint(s) {
    document.getElementById('prompt')!.textContent = s;
  },
};
run = def.create(env);
document.getElementById('title')!.textContent = run.prompt ?? def.prompt;
document.getElementById('prompt')!.textContent = def.title;

const intro = document.getElementById('intro')!;
function start() {
  if (started) return;
  started = true;
  intro.style.display = 'none';
  sfx.unlock();
  run.start?.();
}
intro.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  start();
});

const pt = (e: PointerEvent): Pt => ({ x: e.clientX, y: e.clientY });
canvas.addEventListener('pointerdown', (e) => started && run.down?.(pt(e)));
addEventListener('pointermove', (e) => started && run.move?.(pt(e)));
addEventListener('pointerup', (e) => started && run.up?.(pt(e)));

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (started) t += dt;
  run.update(dt, t);
  fx.update(dt);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paper(g, innerWidth, innerHeight, def.color);
  g.save();
  g.translate(fx.sx, fx.sy);
  run.draw(g);
  fx.draw(g);
  g.restore();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(window as unknown as { __lab: unknown }).__lab = {
  def,
  get run() {
    return run;
  },
  area,
  get result() {
    return result;
  },
  start,
  /** Simulated drag through points over ms (calls the run's handlers directly, frame-paced). */
  async drag(points: Pt[], ms = 600) {
    run.down?.(points[0]);
    const step = ms / points.length;
    for (let i = 1; i < points.length; i++) {
      await new Promise((r) => setTimeout(r, step));
      run.move?.(points[i]);
    }
    run.up?.(points[points.length - 1]);
  },
  tap(p: Pt, holdMs = 0) {
    run.down?.(p);
    return new Promise<void>((r) =>
      setTimeout(() => {
        run.up?.(p);
        r();
      }, holdMs),
    );
  },
};
void seed;
