// Everything the game remembers about the player. Local only (Capacitor Preferences on iOS).

import { Store } from '../services/storage.ts';
import { todayKey } from '../core/rng.ts';

export interface DailyRecord {
  ids: string[];
  scores: number[];
  /** All 5 played. */
  done: boolean;
}

export interface Profile {
  /** First launch handled (welcome + warm-up circle). */
  onboarded: boolean;
  bests: Record<string, number>;
  plays: Record<string, number>;
  daily: Record<string, DailyRecord>;
  bestStreak: number;
  endlessBest: number;
  endlessBestRound: number;
  spotOns: number;
  rounds: number;
  partyGames: number;
  /** Last party roster, to prefill the setup screen. */
  partyNames: string[];
}

const KEY = 'so.profile';

const fresh = (): Profile => ({
  onboarded: false,
  bests: {},
  plays: {},
  daily: {},
  bestStreak: 0,
  endlessBest: 0,
  endlessBestRound: 0,
  spotOns: 0,
  rounds: 0,
  partyGames: 0,
  partyNames: [],
});

export let profile: Profile = fresh();

export const STORE_KEYS = [KEY, 'so.settings'];

export function loadProfile() {
  profile = { ...fresh(), ...Store.get<Partial<Profile>>(KEY, {}) };
}

export function saveProfile() {
  // keep the daily history bounded (about 4 months)
  const keys = Object.keys(profile.daily).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete profile.daily[k];
  Store.set(KEY, profile);
}

export function resetProfile() {
  profile = fresh();
  profile.onboarded = true;
  saveProfile();
}

/** Record one finished round. Returns true when it is a new personal best for that challenge. */
export function recordRound(id: string, score: number): boolean {
  profile.rounds++;
  profile.plays[id] = (profile.plays[id] ?? 0) + 1;
  if (score >= 99) profile.spotOns++;
  const prev = profile.bests[id];
  const isBest = prev === undefined || score > prev;
  if (isBest) profile.bests[id] = score;
  saveProfile();
  return isBest && prev !== undefined;
}

function prevDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return todayKey(new Date(y, m - 1, d - 1));
}

/** Current streak of completed dailies ending today (or yesterday, if today is not played yet). */
export function streak(): number {
  let k = todayKey();
  if (!profile.daily[k]?.done) k = prevDay(k);
  let n = 0;
  while (profile.daily[k]?.done) {
    n++;
    k = prevDay(k);
  }
  return n;
}

export function medalOf(score: number | undefined): 'diamond' | 'gold' | 'silver' | 'bronze' | null {
  if (score === undefined) return null;
  return score >= 99 ? 'diamond' : score >= 95 ? 'gold' : score >= 90 ? 'silver' : score >= 80 ? 'bronze' : null;
}
