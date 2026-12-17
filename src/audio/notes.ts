// Small helpers shared by the audio modules.

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** `x` if it is a finite number, otherwise `fallback`. */
export const finite = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);

/** MIDI note number to Hz. */
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Multiply by a small random factor (±spread) so repeated sounds never feel identical. */
export const vary = (x: number, spread: number): number => x * (1 + (Math.random() * 2 - 1) * spread);

/** Major scale degree (0 = tonic, may be negative or beyond 7) to semitones above the tonic. */
export const majorStep = (deg: number): number => {
  const S = [0, 2, 4, 5, 7, 9, 11];
  const o = Math.floor(deg / 7);
  return S[((deg % 7) + 7) % 7] + 12 * o;
};

/** Freeze a param at its automated value at time `t`, dropping later events (no jump if a ramp was running). */
export const holdAt = (p: AudioParam, t: number): void => {
  const q = p as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
  if (typeof q.cancelAndHoldAtTime === 'function') {
    q.cancelAndHoldAtTime(t);
  } else {
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
  }
};
