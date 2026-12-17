// Game modes: chains of rounds plus their result screens.

import { CHALLENGES, byId } from '../challenges/index.ts';
import { dailyNumber, makeRng, todayKey } from '../core/rng.ts';
import { fmt, round1, tierOf, TIER_SQUARE, TIER_MOOD } from '../core/scoring.ts';
import { profile, saveProfile, streak } from '../meta/profile.ts';
import { playRound } from './round.ts';
import { hideScreens, passScreen, podiumScreen, practiceScreen, resultsScreen, standingsScreen, type Player, type Standing } from '../ui/screens.ts';
import { sfx } from '../core/deps.ts';
import { shareResult } from '../services/share.ts';
import { partyCard, setCard } from '../ui/card.ts';
import { toast } from '../ui/ui.ts';
import { h } from '../ui/dom.ts';
import { PAL } from '../core/draw.ts';
import type { ChallengeDef } from '../core/types.ts';


async function share(textBody: string, img?: HTMLCanvasElement) {
  sfx.tap();
  const r = await shareResult(textBody, img);
  if (r === 'copied') toast('Copied — paste it in your chat!');
  if (r === 'failed') toast('Sharing is not available');
}

// ───────────────────────── Daily 5 ─────────────────────────

const MEMORY = new Set(['count', 'spot', 'color']);
const GENTLE = new Set(['circle', 'halve', 'balloon', 'stopwatch', 'line', 'balance', 'pour']);

/** Challenge families: a set of five takes at most one of each, except two physical ones, so it always feels varied. */
const FAMILY: Record<string, string> = {
  circle: 'draw',
  square: 'draw',
  line: 'draw',
  halve: 'physical',
  pour: 'physical',
  balloon: 'physical',
  slide: 'physical',
  balance: 'physical',
  stopwatch: 'timing',
  beat: 'timing',
  color: 'memory',
  count: 'memory',
  spot: 'memory',
  angle: 'geometry',
};

/** Pick a varied set of n challenges with the given rng. */
export function pickSet(rng: ReturnType<typeof makeRng>, n: number): ChallengeDef[] {
  const pool = rng.shuffle([...CHALLENGES]);
  const used: Record<string, number> = {};
  const out: ChallengeDef[] = [];
  for (const c of pool) {
    const f = FAMILY[c.id] ?? c.id;
    if ((used[f] ?? 0) >= (f === 'physical' ? 2 : 1)) continue;
    used[f] = (used[f] ?? 0) + 1;
    out.push(c);
    if (out.length === n) return out;
  }
  for (const c of pool) if (out.length < n && !out.includes(c)) out.push(c);
  return out;
}

export function dailyIds(key: string): string[] {
  return pickSet(makeRng(`daily:${key}`), 5).map((c) => c.id);
}

export function dailyShareText(key: string, scores: number[], ids: string[]): string {
  const avg = scores.reduce((s, x) => s + x, 0) / scores.length;
  const emo = ids.map((id, i) => `${byId(id)?.emoji ?? '🎯'}${Math.round(scores[i])}`).join(' ');
  const sq = scores.map((s) => TIER_SQUARE[tierOf(s)]).join('');
  return `Spot On! Daily #${dailyNumber(key)} · ${fmt(avg)}\n${emo}\n${sq}`;
}

export async function playDaily(): Promise<void> {
  const key = todayKey();
  let rec = profile.daily[key];
  if (!rec) {
    rec = { ids: dailyIds(key), scores: [], done: false };
    profile.daily[key] = rec;
    saveProfile();
  }
  const n = dailyNumber(key);
  sfx.music('play');
  while (!rec.done && rec.scores.length < rec.ids.length) {
    const i = rec.scores.length;
    const def = byId(rec.ids[i]) ?? CHALLENGES[i % CHALLENGES.length];
    hideScreens();
    const out = await playRound({
      def,
      seed: `daily:${key}:${i}:${def.id}`,
      level: 1,
      label: `DAILY #${n} · ${i + 1} OF 5`,
      progress: { index: i, scores: rec.ids.map((_, j) => rec!.scores[j] ?? null) },
      actions: [{ action: 'next', label: i < 4 ? 'Next' : 'See results' }],
      quitBody: (started) =>
        started ? 'One try each in the Daily 5: this one will count as 0%.' : 'No problem: you can come back to it any time today.',
    });
    // Leaving once a challenge has begun spends its one try (no peeking at the answer and coming back).
    if (out.action === 'quit' && !out.started) return;
    rec.scores.push(out.action === 'quit' ? 0 : out.score);
    if (rec.scores.length >= rec.ids.length) {
      rec.done = true;
      profile.bestStreak = Math.max(profile.bestStreak, streak());
    }
    saveProfile();
    if (out.action === 'quit') return;
  }
  await showDailyResults(key);
}

export async function showDailyResults(key: string): Promise<void> {
  const rec = profile.daily[key];
  if (!rec?.done) return;
  const rows = rec.ids.map((id, i) => ({ def: byId(id)!, score: rec.scores[i] })).filter((r) => r.def);
  const avg = rec.scores.reduce((s, x) => s + x, 0) / rec.scores.length;
  const st = streak();
  sfx.music('menu');
  sfx.fanfare();
  const text = dailyShareText(key, rec.scores, rec.ids);
  await resultsScreen({
    kicker: `DAILY #${dailyNumber(key)}`,
    title: avg >= 95 ? 'Incredible eye!' : avg >= 85 ? 'Sharp as a tack!' : avg >= 70 ? 'Nicely done!' : 'Tomorrow is a new day!',
    big: fmt(avg),
    bigLabel: 'average',
    rows,
    mood: TIER_MOOD[tierOf(avg)],
    extra: [
      h('div.streak-line', null, st > 0 ? `🔥 ${st}-day streak` : ''),
      h('pre.share-preview', null, text),
      h('div.res-note', null, 'Same five for everyone today. Send it to the group!'),
    ],
    onShare: () => share(text, setCard(`Daily #${dailyNumber(key)}`, key, rows, fmt(avg), 'average score')),
  });
}

// ───────────────────────── Endless ─────────────────────────

export async function playEndless(): Promise<'again' | 'home'> {
  const rng = makeRng(Date.now());
  let hearts = 3;
  let total = 0;
  let round = 0;
  const recent: string[] = [];
  const rows: { def: ChallengeDef; score: number }[] = [];
  sfx.music('play');
  for (;;) {
    // The first rounds come from the gentlest challenges so a new player doesn't lose a heart straight away.
    const pool = CHALLENGES.filter((c) => !recent.includes(c.id) && (round >= 3 || GENTLE.has(c.id)));
    const def = rng.pick(pool.length ? pool : CHALLENGES);
    recent.push(def.id);
    if (recent.length > Math.min(5, CHALLENGES.length - 1)) recent.shift();
    const bar = Math.min(90, 60 + round * 2);
    const level = Math.min(5, 1 + Math.floor(round / 3));
    hideScreens();
    const out = await playRound({
      def,
      seed: `endless:${rng.next()}`,
      level,
      label: `ENDLESS · ROUND ${round + 1}`,
      hearts: { left: hearts, max: 3 },
      bar,
      note: (s) => (s >= bar ? { text: `+${Math.round(s)} points`, color: PAL.mint } : { text: hearts > 1 ? `Below ${bar}% · −1 ♥` : `Below ${bar}% · game over`, color: PAL.tomato }),
      actions: [{ action: 'next', label: (s) => (s < bar && hearts <= 1 ? 'See results' : 'Next') }],
      quitBody: () => 'Your run ends here and your points so far are counted.',
    });
    if (out.action === 'quit') break;
    round++;
    rows.push({ def, score: out.score });
    total += Math.round(out.score);
    if (out.score < bar) {
      hearts--;
      sfx.heartLost();
      if (hearts <= 0) break;
    }
  }
  if (!rows.length) return 'home';
  const best = total > profile.endlessBest;
  if (best) {
    profile.endlessBest = total;
    profile.endlessBestRound = round;
    saveProfile();
  }
  sfx.music('menu');
  sfx.fanfare();
  const avg = rows.reduce((s, r) => s + r.score, 0) / rows.length;
  return resultsScreen({
    kicker: 'ENDLESS · GAME OVER',
    title: best ? 'New best run!' : `Best: ${profile.endlessBest} pts`,
    big: String(total),
    bigLabel: `points · ${round} rounds`,
    rows,
    mood: best ? 'ecstatic' : TIER_MOOD[tierOf(avg)],
    onShare: () =>
      share(`I scored ${total} points in ${round} rounds of Spot On! Endless 🎯 Can you beat me?`, setCard('Endless run', `${round} rounds`, rows, String(total), 'points')),
    again: 'Play again',
  });
}

// ───────────────────────── Party ─────────────────────────

export async function playParty(players: Player[]): Promise<'again' | 'home'> {
  const rng = makeRng(Date.now());
  const ROUNDS = 5;
  const defs = pickSet(rng, ROUNDS);
  const st: Standing[] = players.map((p) => ({ player: p, total: 0, last: 0 }));
  const partySeed = rng.next();
  sfx.music('party');
  for (let r = 0; r < ROUNDS; r++) {
    const def = defs[r];
    for (const [pi, s] of st.entries()) {
      await passScreen(s.player, r + 1, ROUNDS, def);
      hideScreens();
      const out = await playRound({
        def,
        // Memory challenges get a fresh variant per player, so nobody hears the answer before their turn.
        seed: MEMORY.has(def.id) ? `party:${partySeed}:${r}:${pi}` : `party:${partySeed}:${r}`,
        level: 1,
        label: `PARTY · ROUND ${r + 1} OF ${ROUNDS}`,
        player: s.player,
        actions: [{ action: 'next', label: 'Done' }],
        quitBody: () => 'The whole party ends and everyone’s scores are lost.',
      });
      if (out.action === 'quit') return 'home';
      s.last = out.score;
      s.total = round1(s.total + out.score);
    }
    if (r < ROUNDS - 1) await standingsScreen(st, r + 1, ROUNDS, def);
  }
  profile.partyGames++;
  saveProfile();
  sfx.music('menu');
  sfx.fanfare();
  const sorted = [...st].sort((a, b) => b.total - a.total);
  const winner = sorted[0];
  return podiumScreen(st, () =>
    share(
      `🏆 ${winner.player.name} won our Spot On! party with ${winner.total} points!\n${sorted.map((s, i) => `${i + 1}. ${s.player.name} ${s.total}`).join('\n')}`,
      partyCard(sorted.map((s) => ({ name: s.player.name, color: s.player.color, total: s.total }))),
    ),
  );
}

// ───────────────────────── Practice ─────────────────────────

export async function playPractice(): Promise<void> {
  for (;;) {
    sfx.music('menu');
    const def = await practiceScreen();
    if (!def) return;
    sfx.music('play');
    for (;;) {
      hideScreens();
      const out = await playRound({
        def,
        seed: `practice:${Math.random()}`,
        level: 1,
        label: `PRACTICE · BEST ${profile.bests[def.id] !== undefined ? fmt(profile.bests[def.id]) : '—'}`,
        actions: [
          { action: 'retry', label: 'Try again' },
          { action: 'next', label: 'Back' },
        ],
      });
      if (out.action !== 'retry') break;
    }
  }
}

/** First launch: one warm-up circle. */
export async function playWarmup(): Promise<void> {
  const def = byId('circle') ?? CHALLENGES[0];
  sfx.music('play');
  hideScreens();
  await playRound({
    def,
    seed: 'warmup',
    level: 0,
    label: 'WARM-UP',
    actions: [{ action: 'next', label: 'Continue' }],
  });
  profile.onboarded = true;
  saveProfile();
}
