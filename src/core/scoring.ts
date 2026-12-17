import { tierOf, type Tier } from '../audio/api.ts';
import { PAL } from './draw.ts';
import type { Mood } from '../art/api.ts';

export { tierOf };

export const TIER_WORD: Record<Tier, string> = {
  5: 'SPOT ON!',
  4: 'Superb!',
  3: 'Great!',
  2: 'Good',
  1: 'Okay',
  0: 'Oops!',
};

export const TIER_COLOR: Record<Tier, string> = {
  5: PAL.sky,
  4: PAL.mint,
  3: PAL.lime,
  2: PAL.sun,
  1: PAL.tangerine,
  0: PAL.tomato,
};

export const TIER_SQUARE: Record<Tier, string> = {
  5: '🟦',
  4: '🟩',
  3: '🟩',
  2: '🟨',
  1: '🟧',
  0: '🟥',
};

export const TIER_MOOD: Record<Tier, Mood> = {
  5: 'ecstatic',
  4: 'happy',
  3: 'proud',
  2: 'ok',
  1: 'meh',
  0: 'sad',
};

/** Little Spot one-liners under the score. Picked deterministically from the score so it never flickers. */
const LINES: Record<Tier, string[]> = {
  5: ['Are you a robot?!', 'Frame it. Seriously.', 'Pure perfection!', 'Unbelievable!', 'I need to sit down.'],
  4: ['Eagle eye!', 'So, so close!', 'That was beautiful.', 'You make it look easy.', 'Wow wow wow!'],
  3: ['Really sharp!', 'Nice one!', 'Great hands!', 'Looking good!', 'Very tidy!'],
  2: ['Not bad at all!', 'Solid!', 'Getting there!', 'Pretty good!', 'Nice try!'],
  1: ['Close-ish!', 'Keep at it!', 'Almost there!', 'We all start somewhere.', 'Next one!'],
  0: ['Oh no!', 'Oopsie daisy!', 'Even I miss sometimes!', 'Next one is yours!', 'Shake it off!'],
};

export function lineFor(score: number): string {
  const t = tierOf(score);
  const l = LINES[t];
  return l[Math.floor(score * 7.31) % l.length];
}

export const round1 = (s: number) => Math.round(s * 10) / 10;
export const fmt = (s: number) => `${round1(s).toFixed(1)}%`;
