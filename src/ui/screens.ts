// Menu screens. Each screen function mounts itself and resolves with the player's choice.

import { h, clear, wait } from './dom.ts';
import { iconCanvas, spotCanvas } from './minis.ts';
import { sfx } from '../core/deps.ts';
import { CHALLENGES } from '../challenges/index.ts';
import { profile, streak, medalOf, saveProfile, resetProfile } from '../meta/profile.ts';
import { settings, saveSettings } from '../meta/settings.ts';
import { dailyNumber, todayKey } from '../core/rng.ts';
import { TIER_COLOR, fmt, tierOf } from '../core/scoring.ts';
import { PAL } from '../core/draw.ts';
import { confirmBox, toast } from './ui.ts';
import { stage } from '../game/stage.ts';
import type { ChallengeDef } from '../core/types.ts';
import type { Mood } from '../art/api.ts';

const VERSION = '1.0';

function screenRoot(): HTMLElement {
  return document.getElementById('screens')!;
}

export function showScreen(el: HTMLElement) {
  const root = screenRoot();
  clear(root);
  root.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  stage.setRun(null);
}

export function hideScreens() {
  clear(screenRoot());
}

function btn(label: string | (Node | string)[], cls = '', onClick?: () => void): HTMLButtonElement {
  const b = h<'button'>(`button.btn${cls ? '.' + cls : ''}`, null, label as (Node | string)[]);
  if (onClick)
    b.addEventListener('click', () => {
      sfx.tap();
      onClick();
    });
  return b;
}

function backBtn(onClick: () => void): HTMLElement {
  const b = h('button.icon-btn.back', { 'aria-label': 'Back' }, '‹');
  b.addEventListener('click', () => {
    sfx.back();
    onClick();
  });
  return b;
}

function homeBtn(onClick: () => void): HTMLElement {
  const b = h('button.icon-btn.home-btn', { 'aria-label': 'Home' });
  b.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/></svg>';
  b.addEventListener('click', () => {
    sfx.back();
    onClick();
  });
  return b;
}

function medalEl(score: number | undefined): HTMLElement | null {
  const m = medalOf(score);
  return m ? h(`span.medal.${m}`, { title: m }) : null;
}

const SPOT_LINES = [
  'How good is your eye?',
  'Bet you can’t get 99%.',
  'Steady hands today?',
  'I believe in you!',
  'One more? Just one.',
  'Today’s Daily is a tricky one!',
];

// ───────────────────────── Welcome (first launch) ─────────────────────────

export function welcomeScreen(): Promise<void> {
  return new Promise((resolve) => {
    const go = btn("Let's go!", 'primary.big', () => resolve());
    showScreen(
      h('div.screen.welcome', null, [
        h('div.welcome-spot', null, spotCanvas('happy', 220)),
        h('h1.logo', null, 'Spot On!'),
        h('p.lead', null, ["Hi! I'm ", h('b', null, 'Spot'), '.']),
        h('p.lead', null, 'Draw it. Cut it. Pour it. Nail it.'),
        h('p.sub', null, 'Every challenge takes a few seconds and scores 0–100%. How close can you get?'),
        go,
      ]),
    );
  });
}

// ───────────────────────── Home ─────────────────────────

export type HomeChoice = 'daily' | 'endless' | 'party' | 'practice' | 'settings';

function msToMidnight(): number {
  const n = new Date();
  const m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  return m.getTime() - n.getTime();
}

function hhmm(ms: number): string {
  const m = Math.ceil(ms / 60000);
  const hrs = Math.floor(m / 60);
  return hrs > 0 ? `${hrs}h ${m % 60}m` : `${m}m`;
}

export function homeScreen(): Promise<HomeChoice> {
  return new Promise((resolve) => {
    const key = todayKey();
    const rec = profile.daily[key];
    const st = streak();
    const n = dailyNumber(key);
    const pick = (c: HomeChoice) => resolve(c);

    let dailyBody: HTMLElement;
    if (rec?.done) {
      const avg = rec.scores.reduce((s, x) => s + x, 0) / rec.scores.length;
      dailyBody = h('div.daily-body', null, [
        h('div.daily-score', null, fmt(avg)),
        h(
          'div.daily-squares',
          null,
          rec.scores.map((s) => h('span.sq', { style: `background:${TIER_COLOR[tierOf(s)]}` })),
        ),
        h('div.daily-next', null, `Next Daily in ${hhmm(msToMidnight())}`),
      ]);
    } else if (rec && rec.scores.length) {
      dailyBody = h('div.daily-body', null, [h('div.daily-cta', null, `Continue · ${rec.scores.length}/5 done`)]);
    } else {
      dailyBody = h('div.daily-body', null, [h('div.daily-cta', null, "Play today's 5")]);
    }
    const daily = h('button.daily-card', null, [
      h('div.daily-head', null, [
        h('span.daily-title', null, 'DAILY 5'),
        h('span.daily-num', null, `#${n}`),
        st > 0 ? h('span.streak', null, `🔥 ${st}`) : null,
      ]),
      dailyBody,
    ]);
    daily.addEventListener('click', () => {
      sfx.tap();
      pick('daily');
    });

    const medals = CHALLENGES.filter((c) => medalOf(profile.bests[c.id])).length;
    const tile = (id: HomeChoice, title: string, sub: string, color: string, icon: string) => {
      const b = h('button.mode-tile', { style: `--c:${color}` }, [
        iconCanvas(icon, 58, 'tile-icon'),
        h('div.tile-text', null, [h('div.tile-title', null, title), h('div.tile-sub', null, sub)]),
      ]);
      b.addEventListener('click', () => {
        sfx.tap();
        pick(id);
      });
      return b;
    };

    const settingsB = h('button.icon-btn.gear', { 'aria-label': 'Settings' }, '⚙︎');
    settingsB.addEventListener('click', () => {
      sfx.tap();
      pick('settings');
    });

    const line = SPOT_LINES[Math.floor(Date.now() / 9000) % SPOT_LINES.length];
    const spot = spotCanvas('idle', 150, 'home-spot');
    let pokes = 0;
    spot.addEventListener('click', () => {
      pokes++;
      sfx.squeak();
      const moods: Mood[] = ['happy', 'shocked', 'proud', 'ecstatic', 'thinking'];
      (spot as unknown as { __mini: { key: string } }).__mini.key = moods[pokes % moods.length];
      setTimeout(() => ((spot as unknown as { __mini: { key: string } }).__mini.key = 'idle'), 1400);
    });

    showScreen(
      h('div.screen.home', null, [
        h('div.home-top', null, [h('div.spacer'), settingsB]),
        h('div.home-hero', null, [
          spot,
          h('div.hero-text', null, [h('h1.logo', null, 'Spot On!'), h('div.bubble', null, line)]),
        ]),
        daily,
        h('div.mode-grid', null, [
          tile('endless', 'Endless', profile.endlessBest ? `Best ${profile.endlessBest} pts` : '3 hearts. How far?', PAL.coral, 'spot'),
          tile('party', 'Party', 'Pass the phone · 2–6', PAL.violet, 'count'),
          tile('practice', 'Practice', `${medals}/${CHALLENGES.length} medals`, PAL.mint, 'circle'),
        ]),
      ]),
    );
  });
}

// ───────────────────────── Practice grid ─────────────────────────

export function practiceScreen(): Promise<ChallengeDef | null> {
  return new Promise((resolve) => {
    const tiles = CHALLENGES.map((c) => {
      const best = profile.bests[c.id];
      const b = h('button.ch-tile', { style: `--c:${c.color}` }, [
        iconCanvas(c.id, 64, 'ch-icon'),
        h('div.ch-title', null, c.title),
        h('div.ch-best', null, best !== undefined ? [medalEl(best), fmt(best)] : 'Not played'),
      ]);
      b.addEventListener('click', () => {
        sfx.tap();
        resolve(c);
      });
      return b;
    });
    showScreen(
      h('div.screen.practice', null, [
        h('div.top-row', null, [backBtn(() => resolve(null)), h('h2', null, 'Practice'), h('div.spacer')]),
        h('div.stats-row', null, [
          h('div.stat', null, [h('b', null, String(profile.spotOns)), h('span', null, 'Spot-ons')]),
          h('div.stat', null, [h('b', null, String(profile.rounds)), h('span', null, 'Rounds')]),
          h('div.stat', null, [h('b', null, String(Math.max(profile.bestStreak, streak()))), h('span', null, 'Best streak')]),
        ]),
        h('div.ch-grid', null, tiles),
        h('p.legend', null, [
          h('span.medal.bronze'),
          ' 80+  ',
          h('span.medal.silver'),
          ' 90+  ',
          h('span.medal.gold'),
          ' 95+  ',
          h('span.medal.diamond'),
          ' 99+',
        ]),
      ]),
    );
  });
}

// ───────────────────────── Settings ─────────────────────────

export function settingsScreen(): Promise<void> {
  return new Promise((resolve) => {
    const slider = (label: string, get: () => number, set: (v: number) => void) => {
      const input = h<'input'>('input.range', { type: 'range', min: '0', max: '100', value: String(Math.round(get() * 100)) });
      input.addEventListener('input', () => {
        set(Number(input.value) / 100);
        sfx.setVolumes(settings.music, settings.sfx);
      });
      input.addEventListener('change', () => {
        saveSettings();
        sfx.tap();
      });
      return h('label.set-row', null, [h('span', null, label), input]);
    };
    const hapt = h<'button'>(`button.toggle${settings.haptics ? '.on' : ''}`, { 'aria-label': 'Haptics' }, h('span.knob'));
    hapt.addEventListener('click', () => {
      settings.haptics = !settings.haptics;
      hapt.classList.toggle('on', settings.haptics);
      saveSettings();
      sfx.toggle(settings.haptics);
    });
    const reset = btn('Reset progress', 'ghost', async () => {
      if (await confirmBox('Reset everything?', 'Bests, medals, streaks and daily history will be erased. This cannot be undone.', 'Reset', 'Cancel')) {
        resetProfile();
        toast('Progress reset');
      }
    });
    showScreen(
      h('div.screen.settings', null, [
        h('div.top-row', null, [backBtn(() => resolve()), h('h2', null, 'Settings'), h('div.spacer')]),
        h('div.panel', null, [
          slider('Music', () => settings.music, (v) => (settings.music = v)),
          slider('Sounds', () => settings.sfx, (v) => (settings.sfx = v)),
          h('div.set-row', null, [h('span', null, 'Haptics'), hapt]),
        ]),
        h('div.panel.text', null, [
          h('h3', null, 'How to play'),
          h('p', null, 'Each challenge asks for one thing: a perfect circle, an exact half, a full-to-the-line glass. Do it as precisely as you can. Spot shows you the truth and scores you from 0 to 100%.'),
          h('p', null, 'Daily 5: the same five challenges for everyone, once a day. Share your squares! Endless: keep scoring above the bar or lose a heart. Party: pass the phone and find out who in the family has the best eye.'),
        ]),
        h('div.panel.text', null, [
          h('h3', null, 'Privacy'),
          h('p', null, 'Spot On collects no data at all. No accounts, no ads, no tracking, no internet. Your scores stay on this phone.'),
          h('h3', null, 'Credits'),
          h('p', null, 'Design, code, art and sound: Tatlıdil. Font: Fredoka by Milena Brandão and Hafontia (SIL Open Font License).'),
          h('p.version', null, `Version ${VERSION}`),
        ]),
        reset,
      ]),
    );
  });
}

// ───────────────────────── Party ─────────────────────────

export const PARTY_COLORS = [PAL.coral, PAL.blue, PAL.mint, PAL.tangerine, PAL.violet, PAL.pink];

export interface Player {
  name: string;
  color: string;
}

export function partySetupScreen(): Promise<Player[] | null> {
  return new Promise((resolve) => {
    const names = profile.partyNames.length >= 2 ? [...profile.partyNames] : ['', ''];
    const list = h('div.players');
    const render = () => {
      clear(list);
      names.forEach((nm, i) => {
        const input = h<'input'>('input.name', { value: nm, placeholder: `Player ${i + 1}`, maxlength: '12', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false' });
        input.addEventListener('input', () => (names[i] = input.value));
        const rm = h('button.icon-btn.rm', { 'aria-label': 'Remove player' }, '−');
        rm.addEventListener('click', () => {
          if (names.length <= 2) return;
          sfx.back();
          names.splice(i, 1);
          render();
        });
        list.append(h('div.player-row', { style: `--c:${PARTY_COLORS[i]}` }, [h('span.chip'), input, names.length > 2 ? rm : h('span.rm-space')]));
      });
      add.style.display = names.length >= 6 ? 'none' : '';
    };
    const add = btn('+ Add player', 'add-player', () => {
      if (names.length >= 6) return;
      names.push('');
      render();
      const inputs = list.querySelectorAll('input');
      (inputs[inputs.length - 1] as HTMLInputElement)?.focus();
    });
    const start = btn('Start the party!', 'primary.big', () => {
      const players = names.map((n, i) => ({ name: (n.trim() || `Player ${i + 1}`).slice(0, 12), color: PARTY_COLORS[i] }));
      profile.partyNames = names.map((n) => n.trim());
      saveProfile();
      (document.activeElement as HTMLElement | null)?.blur?.();
      resolve(players);
    });
    render();
    showScreen(
      h('div.screen.party', null, [
        h('div.top-row', null, [backBtn(() => resolve(null)), h('h2', null, 'Party'), h('div.spacer')]),
        h('p.sub', null, 'Five challenges. Everyone plays the same ones. Pass the phone, best eye wins!'),
        list,
        add,
        start,
      ]),
    );
  });
}

export function passScreen(p: Player, round: number, rounds: number, def: ChallengeDef): Promise<void> {
  return new Promise((resolve) => {
    sfx.pass();
    const el = h('div.screen.pass', { style: `--c:${p.color}` }, [
      h('div.pass-round', null, `ROUND ${round} OF ${rounds}`),
      h('div.pass-label', null, 'Pass the phone to'),
      h('div.pass-name', null, p.name),
      iconCanvas(def.id, 120, 'pass-icon'),
      h('div.pass-ch', null, def.title),
      h('div.pass-go', null, `I'm ${p.name} — ready!`),
    ]);
    el.addEventListener('click', () => {
      sfx.tap();
      resolve();
    });
    showScreen(el);
  });
}

export interface Standing {
  player: Player;
  total: number;
  last: number;
}

export function standingsScreen(st: Standing[], round: number, rounds: number, def: ChallengeDef): Promise<void> {
  return new Promise((resolve) => {
    const sorted = [...st].sort((a, b) => b.total - a.total);
    const lastWinner = [...st].sort((a, b) => b.last - a.last)[0];
    const rows = sorted.map((s, i) =>
      h('div.stand-row', { style: `--c:${s.player.color}; animation-delay:${i * 90}ms` }, [
        h('span.place', null, String(i + 1)),
        h('span.chip'),
        h('span.pname', null, s.player.name),
        h('span.plast', { style: `background:${TIER_COLOR[tierOf(s.last)]}` }, fmt(s.last)),
        h('span.ptotal', null, `${Math.round(s.total * 10) / 10}`),
      ]),
    );
    showScreen(
      h('div.screen.standings', null, [
        h('div.pass-round', null, `AFTER ROUND ${round} OF ${rounds}`),
        h('h2', null, def.title),
        h('p.sub', null, `${lastWinner.player.name} nailed this one!`),
        h('div.stand-head', null, [h('span', null, 'Player'), h('span', null, 'Round'), h('span', null, 'Total')]),
        h('div.stand-list', null, rows),
        btn('Next round', 'primary.big', () => resolve()),
      ]),
    );
  });
}

export function podiumScreen(st: Standing[], onShare: () => void): Promise<'again' | 'home'> {
  return new Promise((resolve) => {
    const sorted = [...st].sort((a, b) => b.total - a.total);
    const podium = h(
      'div.podium',
      null,
      [1, 0, 2]
        .filter((i) => sorted[i])
        .map((i) =>
          h(`div.pod.p${i + 1}`, { style: `--c:${sorted[i].player.color}` }, [
            i === 0 ? spotCanvas('ecstatic', 96, 'pod-spot') : null,
            h('div.pod-name', null, sorted[i].player.name),
            h('div.pod-score', null, `${Math.round(sorted[i].total * 10) / 10}`),
            h('div.pod-block', null, String(i + 1)),
          ]),
        ),
    );
    const rest = sorted.slice(3).map((s, i) => h('div.stand-row.small', { style: `--c:${s.player.color}` }, [h('span.place', null, String(i + 4)), h('span.chip'), h('span.pname', null, s.player.name), h('span.ptotal', null, `${Math.round(s.total * 10) / 10}`)]));
    showScreen(
      h('div.screen.podium-screen', null, [
        h('div.top-row', null, [homeBtn(() => resolve('home')), h('div.pass-round', null, 'PARTY RESULTS'), h('div.spacer')]),
        h('h2.winner', null, `${sorted[0].player.name} wins!`),
        podium,
        h('div.stand-list', null, rest),
        h('div.row-actions', null, [btn('Share', '', onShare), btn('Play again', 'primary', () => resolve('again'))]),
        btn('Home', 'ghost', () => resolve('home')),
      ]),
    );
  });
}

// ───────────────────────── Set results (daily / endless) ─────────────────────────

export interface ResultsOpts {
  kicker: string;
  title: string;
  big: string;
  bigLabel: string;
  rows: { def: ChallengeDef; score: number }[];
  mood: Mood;
  extra?: (HTMLElement | null)[];
  onShare: () => void;
  again?: string;
}

export function resultsScreen(o: ResultsOpts): Promise<'again' | 'home'> {
  return new Promise((resolve) => {
    const rows = o.rows.map((r, i) =>
      h('div.res-row', { style: `animation-delay:${200 + i * 110}ms` }, [
        iconCanvas(r.def.id, 40, 'res-icon'),
        h('span.res-title', null, r.def.title),
        medalEl(r.score),
        h('span.res-score', { style: `background:${TIER_COLOR[tierOf(r.score)]}` }, fmt(r.score)),
      ]),
    );
    showScreen(
      h('div.screen.results', null, [
        h('div.top-row', null, [homeBtn(() => resolve('home')), h('div.pass-round', null, o.kicker), h('div.spacer')]),
        h('div.res-hero', null, [spotCanvas(o.mood, 120, 'res-spot'), h('div', null, [h('div.res-big', null, o.big), h('div.res-label', null, o.bigLabel)])]),
        h('h2', null, o.title),
        ...(o.extra ?? []),
        h('div.res-list', null, rows),
        h('div.row-actions', null, [btn('Share', 'primary', o.onShare), o.again ? btn(o.again, '', () => resolve('again')) : btn('Home', '', () => resolve('home'))]),
        o.again ? btn('Home', 'ghost', () => resolve('home')) : null,
      ]),
    );
    void wait;
  });
}
