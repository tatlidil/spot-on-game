// Registry. Every module in this folder that exports a ChallengeDef is picked up automatically, so challenge
// files never need to edit a shared list. ORDER sets the menu order; unknown ids go last.

import type { ChallengeDef } from '../core/types.ts';

const ORDER = ['circle', 'halve', 'pour', 'stopwatch', 'balloon', 'color', 'balance', 'line', 'angle', 'count', 'beat', 'spot', 'square', 'slide'];

const mods = import.meta.glob<Record<string, unknown>>('./*.ts', { eager: true });

const found: ChallengeDef[] = [];
for (const [path, mod] of Object.entries(mods)) {
  if (path.endsWith('/index.ts')) continue;
  for (const v of Object.values(mod)) {
    const d = v as ChallengeDef;
    if (d && typeof d === 'object' && typeof d.id === 'string' && typeof d.create === 'function') found.push(d);
  }
}
const rank = (id: string) => {
  const i = ORDER.indexOf(id);
  return i < 0 ? 999 : i;
};

export const CHALLENGES: ChallengeDef[] = found.sort((a, b) => rank(a.id) - rank(b.id));
export const byId = (id: string) => CHALLENGES.find((c) => c.id === id);
