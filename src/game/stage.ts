// The full-screen canvas. Draws the paper, the active challenge and the shared fx, routes pointer input to the run,
// and eases the scene up into the space above the score card once a result is in (so the reveal stays visible).

import { Fx } from '../core/fx.ts';
import { paper, easeInOutCubic, clamp } from '../core/draw.ts';
import type { ChallengeRun, Pt, Rect } from '../core/types.ts';
import { tickMinis } from '../ui/minis.ts';

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

class Stage {
  canvas!: HTMLCanvasElement;
  g!: CanvasRenderingContext2D;
  fx = new Fx();
  w = 390;
  h = 844;
  dpr = 1;
  insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Live play area handed to challenges. */
  area: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** Height reserved at the top for the prompt banner (CSS px, below the safe inset). */
  bannerH = 92;
  run: ChallengeRun | null = null;
  started = false;
  /** Quit popup open: the run is frozen (no update, no input). */
  paused = false;
  tint: string | undefined;
  private t = 0;
  private clock = 0;
  /** 0..1 progress of the "lift" (scene shrinks into the space above the score card). */
  private lift = 0;
  private liftTarget = 0;
  /** Height of the score card when lifted. */
  cardH = 0;
  private pointerId: number | null = null;
  private lastPt: Pt = { x: 0, y: 0 };
  private last = performance.now();
  onFrame: ((dt: number) => void) | null = null;

  mount(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
    this.measureInsets();
    this.resize();
    addEventListener('resize', () => {
      this.measureInsets();
      this.resize();
    });
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    addEventListener('pointermove', (e) => this.onMove(e));
    addEventListener('pointerup', (e) => this.onUp(e));
    addEventListener('pointercancel', (e) => this.onUp(e));
    requestAnimationFrame((n) => this.frame(n));
  }

  private measureInsets() {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const cs = getComputedStyle(probe);
    this.insets = {
      top: parseFloat(cs.paddingTop) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
      right: parseFloat(cs.paddingRight) || 0,
    };
    probe.remove();
  }

  resize() {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.fx.w = this.w;
    this.fx.h = this.h;
    const top = Math.max(this.insets.top, 12) + this.bannerH;
    const bottom = Math.max(this.insets.bottom, 12) + 18;
    this.area.x = this.insets.left;
    this.area.y = top;
    this.area.w = this.w - this.insets.left - this.insets.right;
    this.area.h = Math.max(200, this.h - top - bottom);
  }

  setRun(run: ChallengeRun | null, tint?: string) {
    this.run?.dispose?.();
    this.run = run;
    this.started = false;
    this.paused = false;
    this.t = 0;
    this.lift = 0;
    this.liftTarget = 0;
    this.tint = tint;
    this.fx.clear();
    this.pointerId = null;
  }

  start() {
    this.started = true;
    this.run?.start?.();
  }

  /** Freeze the run while the quit popup is open. A finger still down is lifted first so nothing keeps pouring. */
  pause() {
    if (!this.run || !this.started || this.paused) return;
    if (this.pointerId !== null) {
      this.pointerId = null;
      this.run.up?.(this.lastPt);
    }
    this.run.pause?.();
    this.paused = true;
  }

  resume() {
    this.paused = false;
  }

  /** Copy of the play area as it is on screen right now (device pixels), for share cards. */
  snapshot(): HTMLCanvasElement {
    const a = this.area;
    const c = document.createElement('canvas');
    const d = this.dpr;
    c.width = Math.max(1, Math.round(a.w * d));
    c.height = Math.max(1, Math.round(a.h * d));
    c.getContext('2d')!.drawImage(this.canvas, a.x * d, a.y * d, a.w * d, a.h * d, 0, 0, c.width, c.height);
    return c;
  }

  /** Ease the scene up to make room for a bottom card of `cardH` px (0 = back to full). */
  setLift(cardH: number) {
    this.cardH = cardH;
    this.liftTarget = cardH > 0 ? 1 : 0;
  }

  private liftTransform() {
    const k = easeInOutCubic(this.lift);
    if (k <= 0 || this.cardH <= 0) return { s: 1, ty: 0, k };
    const a = this.area;
    const availBottom = this.h - this.cardH - 8;
    const availH = availBottom - a.y;
    const s = clamp(availH / a.h, 0.56, 1);
    const sk = 1 + (s - 1) * k;
    // scale about the top-center of the area
    return { s: sk, ty: 0, k };
  }

  private toScene(e: PointerEvent): Pt {
    return { x: e.clientX, y: e.clientY };
  }

  private onDown(e: PointerEvent) {
    if (!this.run || !this.started || this.paused) return;
    if (this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.lastPt = this.toScene(e);
    this.run.down?.(this.lastPt);
  }
  private onMove(e: PointerEvent) {
    if (!this.run || !this.started || this.paused || e.pointerId !== this.pointerId) return;
    this.lastPt = this.toScene(e);
    const evs = (e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() ?? [];
    if (evs.length > 1) for (const ce of evs) this.run.move?.(this.toScene(ce));
    else this.run.move?.(this.toScene(e));
  }
  private onUp(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    if (!this.run || !this.started) return;
    this.run.up?.(this.toScene(e));
  }

  private frame(now: number) {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.clock += dt;
    if (this.started && !this.paused) this.t += dt;
    this.lift += (this.liftTarget - this.lift) * Math.min(1, dt * 7);
    if (Math.abs(this.liftTarget - this.lift) < 0.001) this.lift = this.liftTarget;
    this.onFrame?.(dt);
    try {
      if (!this.paused) this.run?.update(dt, this.t);
    } catch (err) {
      console.error(err);
    }
    this.fx.update(dt);

    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    paper(g, this.w, this.h, this.tint);
    if (this.run) {
      const { s } = this.liftTransform();
      g.save();
      g.translate(this.fx.sx, this.fx.sy);
      if (s !== 1) {
        const cx = this.area.x + this.area.w / 2;
        g.translate(cx, this.area.y);
        g.scale(s, s);
        g.translate(-cx, -this.area.y);
      }
      try {
        this.run.draw(g);
      } catch (err) {
        console.error(err);
      }
      g.restore();
    }
    g.save();
    g.translate(this.fx.sx, this.fx.sy);
    this.fx.draw(g);
    g.restore();
    tickMinis(this.clock);
    requestAnimationFrame((n) => this.frame(n));
  }
}

export const stage = new Stage();
