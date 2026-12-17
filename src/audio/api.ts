// Sound contract. The implementation lives in src/audio/ (procedural Web Audio, no files) and exports
// `sfx: Sfx` from src/audio/index.ts. Every method must be safe to call at any time, any number of times
// (before unlock, while muted, at 120 Hz) and must never throw.
//
// Continuous sounds use start/level/stop triples. A *Level call without a prior *Start should start it implicitly;
// a second *Start while running is a no-op; *Stop when not running is a no-op.

export type Tier = 0 | 1 | 2 | 3 | 4 | 5; // 0 Oops <60, 1 Okay, 2 Good ≥80, 3 Great ≥90, 4 Superb ≥95, 5 SPOT ON ≥99

export interface Sfx {
  /** Resume/create the AudioContext. Called from the first pointerdown. */
  unlock(): void;
  /** 0..1 each; persisted by the caller. */
  setVolumes(music: number, sfx: number): void;
  /** App backgrounded / foregrounded. */
  suspend(): void;
  resume(): void;

  // ── UI ──
  tap(): void; // button press: soft wooden "tok"
  back(): void; // lower, softer tap
  pop(): void; // card / sticker appears (bubbly pop)
  whoosh(): void; // screen / card slide
  toggle(on: boolean): void;
  intro(): void; // challenge intro card lands: short bright 2-note "ding-ding"
  go(): void; // intro card dismissed, challenge begins: upward pluck

  // ── Drawing (circle, square, line) ──
  penStart(): void;
  /** speed in CSS px per second (0..3000). Felt-tip marker squeak/scratch whose brightness follows speed. */
  penLevel(speed: number): void;
  penStop(): void;

  // ── Cutting / physical ──
  slice(): void; // knife swish + soft "shk" through cake
  thud(weight?: number): void; // object lands on table, weight 0..1
  clink(): void; // glass / small hard tap
  snap(): void; // ruler click, plank lands on finger

  // ── Pouring ──
  pourStart(): void;
  /** level 0..1: glug pitch rises as the glass fills. */
  pourLevel(level: number): void;
  pourStop(): void;

  // ── Balloon ──
  inflateStart(): void;
  /** size 0..1.2 (1 = target): rubbery stretch, pitch rising, wobbly. */
  inflateLevel(size: number): void;
  inflateStop(): void;
  balloonPop(): void; // big comic pop
  squeak(): void; // little rubbery squeak (balloon released / wiggles)

  // ── Timing ──
  tick(accent?: boolean): void; // stopwatch / clock tick
  buttonClick(): void; // big chunky stopwatch button
  beat(accent: boolean): void; // metronome (woodblock), clearly audible
  tapHit(offsetMs: number): void; // player tap in the beat game; brighter when close to the beat (|offset| small)

  // ── Memory / reveal ──
  flash(): void; // something appears to be memorized: shimmering "bling"
  hide(): void; // it disappears: soft reverse swoosh
  reveal(): void; // the truth overlay draws in: rising glissando shimmer
  slider(value: number): void; // detent tick while dragging a slider, value 0..1 changes pitch
  slide(speed: number): void; // puck sliding on ice, speed 0..1 (call every frame; 0 = silent)
  bump(): void; // puck hits rim / rubbery bump
  count(i: number): void; // count-off numbering during a reveal, i = 1,2,3... rising notes

  // ── Score ──
  /** Called while the score number counts up; p 0..1 of the final value. Rapid rising ticks (rate-limit inside). */
  scoreTick(p: number): void;
  /** The rubber stamp lands. Tier picks the flavour: 5 fanfare + sparkle, 4 bright chord, 3 happy, 2 nice,
   *  1 shrug ("bwomp"), 0 comic sad trombone (short, endearing, not mean). */
  stamp(tier: Tier): void;
  confetti(): void; // party popper burst
  heartLost(): void; // endless mode lost a heart
  newBest(): void; // personal best jingle
  fanfare(): void; // end of a 5-challenge set / podium
  pass(): void; // party mode "pass the phone" swoosh-chime

  // ── Music ──
  /** 'menu' light bossa loop, 'play' sparse soft pulse under challenges, 'party' bouncier, 'none' fade out. */
  music(mode: 'menu' | 'play' | 'party' | 'none'): void;
  /** Duck music while a reveal/score happens (true) and back (false). */
  duck(on: boolean): void;
}

/** Score → tier, matching DESIGN.md. */
export function tierOf(score: number): Tier {
  return score >= 99 ? 5 : score >= 95 ? 4 : score >= 90 ? 3 : score >= 80 ? 2 : score >= 60 ? 1 : 0;
}
