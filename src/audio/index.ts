// Spot On! sound: the live singleton the game talks to.
//
//   import { sfx } from './audio/index.ts';
//   window.addEventListener('pointerdown', () => sfx.unlock());   // every pointerdown is fine (cheap after the first)
//   sfx.setVolumes(0.8, 1); sfx.music('menu'); sfx.tap();
//
// Every method is safe at any time: before unlock() sounds are skipped (volumes and the wanted music mode are
// remembered and applied on unlock), they never throw, and spamming them every frame is rate-limited inside.
// iOS: the AudioContext is created and resumed inside unlock() (a user gesture); suspend()/resume() follow the app
// going to the background; an 'interrupted' context (call, Siri, alarm) is resumed on the next tap.

import type { Sfx, Tier } from './api.ts';
import { Bank } from './sounds.ts';
import type { MusicMode } from './music.ts';
import { clamp, finite } from './notes.ts';

export type { Sfx, Tier } from './api.ts';
export { tierOf } from './api.ts';
export { Bank } from './sounds.ts';
export type { MusicMode } from './music.ts';

/** Build a sound bank on any context (e.g. an OfflineAudioContext, to render and measure). */
export function createBank(ctx: BaseAudioContext, opts: { limiter?: boolean } = {}): Bank {
  return new Bank(ctx, { live: false, ...opts });
}

const DEV = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
const PUMP_MS = 50;
const LOOKAHEAD = 0.3;

class LiveSfx implements Sfx {
  private ctx: AudioContext | null = null;
  private bank: Bank | null = null;
  private vol = { music: 1, sfx: 1 };
  private mode: MusicMode = 'none';
  private ducked = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private resumeAt = 0;
  private failed = false;
  private backgrounded = false;

  // ---------------------------------------------------------------- lifecycle

  unlock(): void {
    try {
      if (this.failed) return;
      if (!this.ctx) {
        if (typeof window === 'undefined') return;
        const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
        const AC = w.AudioContext ?? w.webkitAudioContext;
        if (!AC) {
          this.failed = true;
          return;
        }
        // iOS 16.4+: mix with the player's own music and respect the silent switch, like most games.
        try {
          const nav = navigator as unknown as { audioSession?: { type: string } };
          if (nav.audioSession) nav.audioSession.type = 'ambient';
        } catch {
          /* not supported */
        }
        let ctx: AudioContext;
        try {
          ctx = new AC({ latencyHint: 'interactive' });
        } catch {
          ctx = new AC();
        }
        this.ctx = ctx;
        const bank = new Bank(ctx, { live: true });
        this.bank = bank;
        bank.setVolumes(this.vol.music, this.vol.sfx);
        if (this.ducked) bank.duck(true);
        if (this.mode !== 'none') bank.music(this.mode);
        this.listen(ctx);
        this.startPump();
      }
      this.kick(true);
    } catch (err) {
      if (DEV) console.warn('[audio] unlock failed', err);
    }
  }

  setVolumes(music: number, sfx: number): void {
    this.vol.music = clamp(finite(music, this.vol.music), 0, 1);
    this.vol.sfx = clamp(finite(sfx, this.vol.sfx), 0, 1);
    this.run((b) => b.setVolumes(this.vol.music, this.vol.sfx), true);
  }

  suspend(): void {
    this.backgrounded = true;
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      // Continuous sounds would be stuck on return: stop them now.
      this.bank?.penStop();
      this.bank?.pourStop();
      this.bank?.inflateStop();
      this.bank?.slide(0);
      this.stopPump();
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    } catch (err) {
      if (DEV) console.warn('[audio] suspend', err);
    }
  }

  resume(): void {
    this.backgrounded = false;
    if (!this.ctx) return;
    this.startPump();
    this.kick(false);
  }

  // ---------------------------------------------------------------- music

  music(mode: 'menu' | 'play' | 'party' | 'none'): void {
    const m: MusicMode = mode === 'menu' || mode === 'play' || mode === 'party' ? mode : 'none';
    this.mode = m;
    this.run((b) => b.music(m), true);
  }

  duck(on: boolean): void {
    this.ducked = !!on;
    this.run((b) => b.duck(this.ducked), true);
  }

  // ---------------------------------------------------------------- sounds

  tap(): void { this.play((b) => b.tap()); }
  back(): void { this.play((b) => b.back()); }
  pop(): void { this.play((b) => b.pop()); }
  whoosh(): void { this.play((b) => b.whoosh()); }
  toggle(on: boolean): void { this.play((b) => b.toggle(!!on)); }
  intro(): void { this.play((b) => b.intro()); }
  go(): void { this.play((b) => b.go()); }

  penStart(): void { this.play((b) => b.penStart()); }
  penLevel(speed: number): void { this.play((b) => b.penLevel(speed)); }
  penStop(): void { this.run((b) => b.penStop(), true); }

  slice(): void { this.play((b) => b.slice()); }
  thud(weight?: number): void { this.play((b) => b.thud(weight)); }
  clink(): void { this.play((b) => b.clink()); }
  snap(): void { this.play((b) => b.snap()); }

  pourStart(): void { this.play((b) => b.pourStart()); }
  pourLevel(level: number): void { this.play((b) => b.pourLevel(level)); }
  pourStop(): void { this.run((b) => b.pourStop(), true); }

  inflateStart(): void { this.play((b) => b.inflateStart()); }
  inflateLevel(size: number): void { this.play((b) => b.inflateLevel(size)); }
  inflateStop(): void { this.run((b) => b.inflateStop(), true); }
  balloonPop(): void { this.play((b) => b.balloonPop()); }
  squeak(): void { this.play((b) => b.squeak()); }

  tick(accent?: boolean): void { this.play((b) => b.tick(!!accent)); }
  buttonClick(): void { this.play((b) => b.buttonClick()); }
  beat(accent: boolean): void { this.play((b) => b.beat(!!accent)); }
  tapHit(offsetMs: number): void { this.play((b) => b.tapHit(offsetMs)); }

  flash(): void { this.play((b) => b.flash()); }
  hide(): void { this.play((b) => b.hide()); }
  reveal(): void { this.play((b) => b.reveal()); }
  slider(value: number): void { this.play((b) => b.slider(value)); }
  slide(speed: number): void { this.play((b) => b.slide(speed)); }
  bump(): void { this.play((b) => b.bump()); }
  count(i: number): void { this.play((b) => b.count(i)); }

  scoreTick(p: number): void { this.play((b) => b.scoreTick(p)); }
  stamp(tier: Tier): void { this.play((b) => b.stamp(tier)); }
  confetti(): void { this.play((b) => b.confetti()); }
  heartLost(): void { this.play((b) => b.heartLost()); }
  newBest(): void { this.play((b) => b.newBest()); }
  fanfare(): void { this.play((b) => b.fanfare()); }
  pass(): void { this.play((b) => b.pass()); }

  // ---------------------------------------------------------------- for the audio lab

  /** The live bank (null before unlock). */
  liveBank(): Bank | null {
    return this.bank;
  }

  state(): string {
    return this.ctx ? this.ctx.state : 'locked';
  }

  // ---------------------------------------------------------------- internals

  /** Run a one-shot effect only when it can be heard now (no burst of stale sounds after a resume). */
  private play(fn: (b: Bank) => void): void {
    const b = this.bank;
    if (!b || !b.sfxAudible()) return;
    this.run(fn);
  }

  private run(fn: (b: Bank) => void, always = false): void {
    const b = this.bank;
    const ctx = this.ctx;
    if (!b || !ctx) return;
    if (!always) {
      if (this.backgrounded || (typeof document !== 'undefined' && document.hidden)) return;
      const st = ctx.state as string;
      if (st === 'closed' || st === 'interrupted') return;
      // 'suspended' right after a resume request is fine (iOS resolves it a few ms later); otherwise skip.
      if (st === 'suspended' && performance.now() - this.resumeAt > 1500) return;
    }
    try {
      fn(b);
    } catch (err) {
      if (DEV) console.warn('[audio]', err);
    }
  }

  private startPump(): void {
    if (this.timer !== null || !this.bank) return;
    const tick = () => {
      const b = this.bank;
      const ctx = this.ctx;
      if (!b || !ctx || ctx.state !== 'running') return;
      try {
        b.pump(ctx.currentTime + LOOKAHEAD);
      } catch (err) {
        if (DEV) console.warn('[audio] pump', err);
      }
    };
    this.timer = setInterval(tick, PUMP_MS);
    tick();
  }

  private stopPump(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Try to (re)start the context. `gesture` = inside a user gesture, so also play a silent buffer. */
  private kick(gesture: boolean): void {
    const ctx = this.ctx;
    if (!ctx || this.backgrounded) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if ((ctx.state as string) === 'closed') return;
    if (ctx.state !== 'running') {
      this.resumeAt = performance.now();
      try {
        ctx.resume().catch(() => {});
      } catch {
        /* ignore */
      }
    }
    if (gesture) {
      try {
        // Old iOS trick: starting any buffer inside the gesture fully unlocks output.
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.connect(ctx.destination);
        s.onended = () => s.disconnect();
        s.start(0);
      } catch {
        /* ignore */
      }
    }
  }

  private listen(ctx: AudioContext): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    // After an interruption iOS needs a gesture to resume: retry on every tap while not running.
    const onGesture = () => {
      if (ctx.state !== 'running') this.kick(true);
    };
    for (const ev of ['pointerdown', 'touchend', 'keydown']) {
      window.addEventListener(ev, onGesture, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        try {
          if (ctx.state === 'running') ctx.suspend().catch(() => {});
        } catch {
          /* ignore */
        }
      } else if (!this.backgrounded) this.kick(false);
    });
    ctx.addEventListener('statechange', () => {
      const st = ctx.state as string;
      if ((st === 'interrupted' || st === 'suspended') && !document.hidden && !this.backgrounded) this.kick(false);
    });
  }
}

/** The game's sound. */
export const sfx: Sfx = new LiveSfx();

/** For the audio lab only: the same singleton with its lab accessors. */
export const sfxDebug = sfx as LiveSfx;
