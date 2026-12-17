// The contract every challenge implements. A challenge is a tiny self-contained scene drawn on the shared canvas.
//
// Lifecycle (driven by src/game/session.ts):
//   def.create(env)            → a run, drawn behind the intro card (prompt = run.prompt ?? def.prompt)
//   run.start() when the player taps the intro card away
//   run.update/draw every frame, pointer events forwarded in CSS pixels
//   run calls env.finish(result) exactly once when the attempt is over
//   the session keeps calling update/draw while the run animates its reveal ("the truth")
//   after max(def.revealMs, 700) ms the score card slides up over the bottom of the screen
//   run.dispose() when the player moves on
//
// Coordinates: CSS pixels of the whole canvas. Lay out inside env.area (below the prompt banner, above the bottom
// safe zone). env.area changes only on resize; read it every frame rather than caching it.

import type { Rng } from './rng.ts';
import type { Sfx } from '../audio/api.ts';
import type { Fx } from './fx.ts';

export interface Pt {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Result {
  /** 0..100. Rounded to one decimal by the session. */
  score: number;
  /** Short human detail under the score, e.g. "48.7% / 51.3%" or "off by 0.08 s". */
  detail: string;
}

export interface Haptic {
  tick(): void;
  thud(): void;
  heavy(): void;
  success(): void;
  warning(): void;
}

export interface ChallengeEnv {
  /** Seeded: the same seed gives the same variant (daily, party). Use it for every random choice of the variant. */
  rng: Rng;
  /** 0 = gentlest. Endless raises it every few rounds; daily and party use 1. Use it sparingly (variant pool). */
  level: number;
  /** Play area in CSS px (live object; may change on resize). */
  area: Rect;
  sfx: Sfx;
  haptic: Haptic;
  fx: Fx;
  /** End the attempt. Call exactly once. */
  finish(result: Result): void;
  /** Optional: replace the subtitle in the prompt banner (e.g. "Hold to pour", "Remember it!"). */
  hint(text: string): void;
}

export interface ChallengeRun {
  /** Variant-specific instruction shown on the intro card and banner (falls back to def.prompt). */
  prompt?: string;
  /** Called when the player dismisses the intro card. Start timers here, not in create(). */
  start?(): void;
  /** Called every frame, also during the intro card (t only advances after start()). */
  update(dt: number, t: number): void;
  draw(g: CanvasRenderingContext2D): void;
  down?(p: Pt): void;
  move?(p: Pt): void;
  up?(p: Pt): void;
  /** The quit popup opened mid-play: update() and input stop until it closes. Wall-clock challenges cancel the
   *  attempt in progress here so the player starts it again after "Stay". */
  pause?(): void;
  dispose?(): void;
}

export interface ChallengeDef {
  id: string;
  /** Short name for menus: "Perfect Circle". */
  title: string;
  /** The instruction, max ~32 chars: "Draw a perfect circle". May be overridden per variant via env.hint. */
  prompt: string;
  /** One emoji for the share text. */
  emoji: string;
  /** Signature color (one of PAL in draw.ts). */
  color: string;
  /** How long the reveal animation needs before the score card covers the bottom (ms). */
  revealMs: number;
  create(env: ChallengeEnv): ChallengeRun;
}
