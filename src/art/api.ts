// Art contract. Implementation: src/art/spot.ts (the mascot) and src/art/icons.ts (challenge icons).
// Everything is drawn with Canvas 2D paths at runtime (no image files), in the sticker style of src/core/draw.ts.

export type Mood =
  | 'idle' // gentle breathing, blinks, occasional ear flick
  | 'happy' // smile, eyes ^^
  | 'ecstatic' // huge open smile, sparkles around, ears up, little bounce (≥ 99)
  | 'proud' // confident grin, one eye wink (≥ 90)
  | 'ok' // small smile (≥ 80)
  | 'meh' // flat mouth, eyebrow raised (≥ 60)
  | 'sad' // droopy ears, wobbly mouth, one tear (< 60)
  | 'shocked' // round mouth O, eyes wide (balloon pop, near miss)
  | 'thinking' // looking up, paw on chin
  | 'sleepy'; // closed eyes, zzz

export interface ArtApi {
  /**
   * Spot the dog, head-and-shoulders bust centered on (x, y), `size` = overall height in CSS px.
   * `t` = seconds (drives blinks, breathing, bounce). Pure function of its inputs (no hidden state), so it can be
   * drawn many times per frame (e.g. party podium) and in the icon tool.
   */
  drawSpot(g: CanvasRenderingContext2D, x: number, y: number, size: number, mood: Mood, t: number): void;
  /**
   * Challenge icon for menu cards and intro cards: a sticker-style pictogram of the challenge, centered at (x, y),
   * fitting in a size×size box. Ids: circle, halve, stopwatch, pour, color, balance, angle, line, count, balloon,
   * beat, spot, square, slide. Unknown id → a generic target icon.
   */
  drawIcon(g: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, t: number): void;
}
