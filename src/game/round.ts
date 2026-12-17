// One challenge attempt with all its chrome: prompt banner, intro card, the play, the reveal, the score card.
// Modes (src/game/modes.ts) chain rounds together.

import type { ChallengeDef, ChallengeEnv, Result } from '../core/types.ts';
import { makeRng } from '../core/rng.ts';
import { sfx } from '../core/deps.ts';
import { haptic } from '../services/haptics.ts';
import { stage } from './stage.ts';
import { h, wait } from '../ui/dom.ts';
import { iconCanvas, setMood, spotCanvas } from '../ui/minis.ts';
import { TIER_COLOR, TIER_MOOD, TIER_WORD, lineFor, round1, tierOf } from '../core/scoring.ts';
import { recordRound } from '../meta/profile.ts';
import { confirmBox, layer, toast } from '../ui/ui.ts';
import { revealCard } from '../ui/card.ts';
import { shareResult } from '../services/share.ts';

/** Test hook (dev server and VITE_SO_TEST builds only): window.__so.current = { id, phase, finish(score) }. */
const TEST = import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1';
const testHook: { current: { id: string; phase: string; finish(score: number): void; run?: unknown; area?: unknown; paused?(): boolean } | null } = { current: null };
if (TEST) (window as unknown as { __so: typeof testHook }).__so = testHook;

export type RoundAction = 'next' | 'retry' | 'quit';

export interface RoundOpts {
  def: ChallengeDef;
  seed: string;
  level: number;
  /** Small caps label above the prompt in the banner, e.g. "DAILY #12" or "ENDLESS · ROUND 4". */
  label: string;
  /** Progress dots: scores of the rounds so far (null = not yet played); `index` is this round. */
  progress?: { index: number; scores: (number | null)[] };
  hearts?: { left: number; max: number };
  /** Endless: the score needed to keep hearts. */
  bar?: number;
  player?: { name: string; color: string };
  /** Buttons on the score card, in order. The first is the primary. A label may depend on the score. */
  actions: { action: RoundAction; label: string | ((score: number) => string) }[];
  /** Record into bests/plays (false for party rounds of other players? all rounds count, default true). */
  record?: boolean;
  /** Extra note under the score card (e.g. "−1 heart"). Computed from the score. */
  note?: (score: number) => { text: string; color?: string } | null;
  /** Body of the "Leave this game?" popup; `started` = the challenge is under way (past the intro card). */
  quitBody?: (started: boolean) => string;
}

export interface RoundOutcome {
  score: number;
  detail: string;
  action: RoundAction;
  newBest: boolean;
  /** False when the player left from the intro card, before the challenge began. */
  started: boolean;
}

function banner(o: RoundOpts, prompt: string): { el: HTMLElement; sub: HTMLElement; quit: HTMLElement } {
  const quit = h('button.icon-btn.quit', { 'aria-label': 'Quit' }, '✕');
  const sub = h('div.banner-sub', null, o.def.title);
  let right: HTMLElement;
  if (o.hearts) {
    right = h(
      'div.hearts',
      null,
      Array.from({ length: o.hearts.max }, (_, i) => h(`span.heart${i < o.hearts!.left ? '' : '.lost'}`, null, '♥')),
    );
  } else if (o.progress) {
    right = h(
      'div.dots',
      null,
      o.progress.scores.map((s, i) =>
        h(`span.dot${i === o.progress!.index ? '.now' : ''}`, { style: s !== null ? `background:${TIER_COLOR[tierOf(s)]}` : '' }),
      ),
    );
  } else right = h('div.spacer');
  const el = h('div.banner', null, [
    h('div.banner-row', null, [quit, h('div.banner-label', null, o.label), right]),
    h('div.banner-prompt', null, prompt),
    sub,
  ]);
  return { el, sub, quit };
}

export async function playRound(o: RoundOpts): Promise<RoundOutcome> {
  const { def } = o;
  let resolveFinish!: (r: Result) => void;
  const finished = new Promise<Result>((r) => (resolveFinish = r));
  let result: Result | null = null;
  let subEl: HTMLElement | null = null;
  const env: ChallengeEnv = {
    rng: makeRng(o.seed),
    level: o.level,
    area: stage.area,
    sfx,
    haptic,
    fx: stage.fx,
    finish(r) {
      if (result) return;
      const score = Math.max(0, Math.min(100, Number.isFinite(r.score) ? r.score : 0));
      result = { score: round1(score), detail: r.detail };
      resolveFinish(result);
    },
    hint(text) {
      if (subEl) subEl.textContent = text;
    },
  };
  const run = def.create(env);
  stage.setRun(run, def.color);
  if (TEST) testHook.current = { id: def.id, phase: 'intro', finish: (score: number) => env.finish({ score, detail: 'test' }), run, area: stage.area, paused: () => stage.paused };
  const prompt = run.prompt ?? def.prompt;

  const L = layer();
  const b = banner(o, prompt);
  subEl = b.sub;
  L.append(b.el);

  // Quit at any time. The challenge freezes while the popup is open, so "Stay" costs nothing.
  let quitResolve!: () => void;
  const quitP = new Promise<'quit'>((r) => (quitResolve = () => r('quit')));
  let started = false;
  b.quit.addEventListener('click', async () => {
    sfx.back();
    stage.pause();
    const body = o.quitBody?.(started) ?? 'Your progress in this round will be lost.';
    if (await confirmBox('Leave this game?', body, 'Leave', 'Stay')) quitResolve();
    else stage.resume();
  });

  // ── Intro card ──
  const intro = h('div.intro', null, [
    h('div.intro-card', { style: `--c:${def.color}` }, [
      o.player ? h('div.intro-player', { style: `background:${o.player.color}` }, `${o.player.name}'s turn`) : null,
      iconCanvas(def.id, 112, 'intro-icon'),
      h('div.intro-title', null, def.title),
      h('div.intro-prompt', null, prompt),
      o.bar !== undefined ? h('div.intro-bar', null, `Score ${o.bar}% or more`) : null,
      h('div.intro-go', null, 'Tap to start'),
    ]),
  ]);
  L.append(intro);
  sfx.intro();
  // Ignore taps in the first moment, so a double tap on the menu can't skip the card unread.
  const shownAt = performance.now();
  const tapped = new Promise<void>((r) => {
    const onDown = () => {
      if (performance.now() - shownAt < 450) return;
      intro.removeEventListener('pointerdown', onDown);
      r();
    };
    intro.addEventListener('pointerdown', onDown);
  });
  const first = await Promise.race([tapped.then(() => 'go' as const), quitP]);
  if (first === 'quit') {
    L.remove();
    stage.setRun(null);
    return { score: 0, detail: '', action: 'quit', newBest: false, started: false };
  }
  started = true;
  sfx.go();
  haptic.tick();
  if (TEST && testHook.current) testHook.current.phase = 'play';
  intro.classList.add('out');
  setTimeout(() => intro.remove(), 320);
  stage.start();
  // Rhythm challenges need silence: the music pulse would fight the metronome.
  const quietMusic = def.id === 'beat' ? sfx.musicMode() : null;
  if (quietMusic) sfx.music('none');

  const fin = await Promise.race([finished, quitP]);
  if (fin === 'quit') {
    L.remove();
    stage.setRun(null);
    return { score: 0, detail: '', action: 'quit', newBest: false, started: true };
  }
  const r = fin;
  stage.resume();
  b.quit.style.visibility = 'hidden';
  if (quietMusic) sfx.music(quietMusic);
  sfx.duck(true);
  await wait(Math.max(700, def.revealMs));
  // Snapshot the reveal at full size before the scene lifts, for the share card.
  const snap = stage.snapshot();

  const newBest = o.record === false ? false : recordRound(def.id, r.score);
  const tier = tierOf(r.score);

  // ── Score card ──
  const spot = spotCanvas('thinking', 104, 'card-spot');
  const num = h('div.score-num', null, '0.0');
  const stamp = h('div.stamp', { style: `--c:${TIER_COLOR[tier]}` }, TIER_WORD[tier]);
  const note = o.note?.(r.score) ?? null;
  const shareBtn = h('button.icon-btn.share-mini', { 'aria-label': 'Share this' }, shareIcon());
  const buttons = o.actions.map((a, i) =>
    h<'button'>(`button.btn${i === 0 ? '.primary' : ''}`, { disabled: true }, typeof a.label === 'function' ? a.label(r.score) : a.label),
  );
  const card = h('div.score-card', null, [
    h('div.score-top', null, [
      spot,
      h('div.score-main', null, [
        o.player ? h('div.score-player', { style: `color:${o.player.color}` }, o.player.name) : null,
        h('div.score-line', null, [num, h('span.pct', null, '%')]),
        h('div.score-detail', null, r.detail),
      ]),
      shareBtn,
    ]),
    stamp,
    h('div.score-quip', null, lineFor(r.score)),
    newBest || note
      ? h('div.score-badges', null, [
          newBest ? h('div.badge.best', null, '★ New best!') : null,
          note ? h('div.badge', { style: note.color ? `background:${note.color}` : '' }, note.text) : null,
        ])
      : null,
    h('div.score-actions', null, buttons),
  ]);
  L.append(card);
  requestAnimationFrame(() => {
    card.classList.add('in');
    stage.setLift(card.getBoundingClientRect().height + 8);
  });
  sfx.whoosh();

  // count up
  const dur = 650 + r.score * 6;
  const t0 = performance.now();
  await new Promise<void>((res) => {
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      num.textContent = (r.score * e).toFixed(1);
      sfx.scoreTick(e * (r.score / 100));
      if (k < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
  stamp.classList.add('in');
  sfx.stamp(tier);
  setMood(spot, TIER_MOOD[tier]);
  sfx.duck(false);
  if (tier >= 3) haptic.success();
  else if (tier === 0) haptic.warning();
  else haptic.thud();
  if (tier >= 4) {
    stage.fx.confetti(tier === 5 ? 1.6 : 1);
    sfx.confetti();
  }
  if (tier === 5) {
    stage.fx.sparkle(stage.w / 2, stage.area.y + stage.area.h * 0.35, 60);
    stage.fx.flash('#ffffff', 0.5);
  }
  if (newBest) setTimeout(() => sfx.newBest(), 450);
  // Endless: below the bar, the heart empties right here on the card's banner.
  if (o.hearts && o.bar !== undefined && r.score < o.bar) b.el.querySelectorAll('.heart:not(.lost)')[o.hearts.left - 1]?.classList.add('lost', 'losing');
  if (tier >= 4) shareBtn.classList.add('brag');
  await wait(380);
  buttons.forEach((bt) => (bt.disabled = false));
  if (TEST && testHook.current) testHook.current.phase = 'card';

  shareBtn.addEventListener('click', async () => {
    sfx.tap();
    const img = revealCard(def, r.score, r.detail, snap);
    const res = await shareResult(`I got ${r.score.toFixed(1)}% on "${def.title}" in Spot On! ${def.emoji} Can you beat that?`, img);
    if (res === 'copied') toast('Copied to clipboard');
  });

  const idx = await Promise.race([
    new Promise<number>((res) => buttons.forEach((bt, i) => bt.addEventListener('click', () => res(i), { once: true }))),
    quitP.then(() => -1),
  ]);
  const action = idx < 0 ? 'quit' : o.actions[idx].action;
  if (action === 'next' || action === 'retry') sfx.tap();
  card.classList.remove('in');
  card.classList.add('out');
  stage.setLift(0);
  await wait(220);
  L.remove();
  stage.setRun(null);
  return { score: r.score, detail: r.detail, action, newBest, started: true };
}

export function shareIcon(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.innerHTML =
    '<path d="M12 3v12M7 8l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>';
  return svg;
}

