// Generative background music for Spot On!, all in F major.
//
//   menu  : light bossa at 116 bpm. Nylon plucks in the bossa comping rhythm, upright bass on 1 and the "and" of 2,
//           brush/shaker/rim kit, an electric-piano melody built from a motif that is repeated, answered and
//           re-rolled, over a Markov chain of 4-bar sections (I-vi-ii-V, II7, IV-iii-ii-V, ...). Never the same
//           16 bars twice, but always recognisably the same tune.
//   party : the same harmony and the same theme motif at 132 bpm: marimba off-beat comping, bouncing bass,
//           claps on 2 and 4, a glockenspiel doubling the melody.
//   play  : a sparse soft pulse at 92 bpm: a quiet pad, a muted marimba on 1 and 3, a faint off-beat tick and a
//           rare high kalimba note. Leaves the whole stage to the challenge sounds.
//
// Modes crossfade (each mode plays into its own bus). Scheduling is look-ahead: pump(until) schedules every eighth
// note up to `until` on the audio clock (the live wrapper calls it every 50 ms; offline renders call it directly).

import type { Engine } from './engine.ts';
import { clamp, holdAt, majorStep, mtof, pick, rnd } from './notes.ts';

export type MusicMode = 'menu' | 'play' | 'party' | 'none';

interface Chord {
  bass: number;
  fifth: number;
  voicing: number[];
  /** Chord tones as F-major scale degrees (F = 0). */
  tones: number[];
  /** Degrees altered by semitones for this chord (G7 has B natural, D7 F#, Bb7 Ab). */
  alt?: Record<number, number>;
}

const CH: Record<string, Chord> = {
  F: { bass: 41, fifth: 48, voicing: [57, 60, 64, 67], tones: [0, 2, 4, 6] },
  Dm7: { bass: 50, fifth: 45, voicing: [53, 57, 60, 64], tones: [5, 0, 2, 4] },
  Gm7: { bass: 43, fifth: 50, voicing: [53, 57, 58, 62], tones: [1, 3, 5, 0] },
  C7: { bass: 48, fifth: 43, voicing: [52, 55, 58, 62], tones: [4, 6, 1, 3] },
  G7: { bass: 43, fifth: 50, voicing: [53, 57, 59, 64], tones: [1, 3, 5, 0], alt: { 3: 1 } },
  Bbmaj7: { bass: 46, fifth: 41, voicing: [57, 60, 62, 65], tones: [3, 5, 0, 2] },
  Am7: { bass: 45, fifth: 40, voicing: [55, 60, 64, 67], tones: [2, 4, 6, 1] },
  D7: { bass: 50, fifth: 45, voicing: [54, 57, 60, 64], tones: [5, 0, 2, 4], alt: { 0: 1 } },
  Bb7: { bass: 46, fifth: 41, voicing: [56, 60, 62, 64], tones: [3, 5, 0, 2], alt: { 2: -1 } },
  C7sus: { bass: 48, fifth: 43, voicing: [53, 55, 58, 62], tones: [4, 0, 1, 3] },
};

/** 4-bar sections; a bar holds one chord or two (half a bar each). */
const SECTIONS: Record<string, string[][]> = {
  A1: [['F'], ['Dm7'], ['Gm7'], ['C7']],
  A2: [['F'], ['F'], ['G7'], ['Gm7', 'C7']],
  B: [['Bbmaj7'], ['Am7'], ['Gm7'], ['C7sus', 'C7']],
  C: [['F'], ['Bb7'], ['Am7', 'D7'], ['Gm7', 'C7']],
  D: [['Dm7'], ['G7'], ['Gm7'], ['C7']],
};
const NEXT: Record<string, string[]> = {
  A1: ['A2', 'B', 'C', 'A2'],
  A2: ['B', 'A1', 'D', 'C'],
  B: ['A1', 'C', 'A2'],
  C: ['A1', 'A2', 'D'],
  D: ['A1', 'B'],
};
const PLAY_PROGS: string[][] = [
  ['F', 'Bbmaj7'],
  ['F', 'Dm7', 'Bbmaj7', 'C7sus'],
  ['F', 'Am7', 'Bbmaj7', 'F'],
];

interface Note {
  /** Eighth-note position within the 2-bar motif (0..15). */
  pos: number;
  /** Length in eighths. */
  len: number;
  /** Contour, in scale degrees relative to the phrase anchor. */
  deg: number;
}

interface Layer {
  mode: Exclude<MusicMode, 'none'>;
  bus: GainNode;
  /** Seconds per eighth note. */
  e8: number;
  nextAt: number;
  /** Global eighth counter since the layer started. */
  step: number;
  section: string;
  /** Bars of the current section left to play, as chord names. */
  bars: string[][];
  bar: string[];
  /** Play mode: chord list and index. */
  playProg: string[];
  playIdx: number;
  /** Melody notes scheduled for the current 2-bar window: absolute eighth step → note. */
  phrase: Map<number, { midi: number; len: number }>;
  phraseVariant: number;
  stopAt: number;
}

const BAR = 8;

export class Music {
  private e: Engine;
  private layers: Layer[] = [];
  private cur: Layer | null = null;
  /** The theme: shared by menu and party, re-rolled now and then. */
  private motif: Note[] = makeMotif();
  private motifAge = 0;
  private lastMidi = 81;

  constructor(e: Engine) {
    this.e = e;
  }

  mode(): MusicMode {
    return this.cur?.mode ?? 'none';
  }

  /** Switch mode at time `t` with a crossfade. Same mode again is a no-op. */
  set(mode: MusicMode, t: number): void {
    if ((this.cur?.mode ?? 'none') === mode) return;
    const old = this.cur;
    if (old) {
      const g = old.bus.gain;
      holdAt(g, t);
      g.setTargetAtTime(0, t, mode === 'none' ? 0.45 : 0.3);
      old.stopAt = t + 0.05;
    }
    this.cur = null;
    if (mode === 'none') return;
    const bus = this.e.ctx.createGain();
    bus.gain.setValueAtTime(0, t);
    bus.gain.linearRampToValueAtTime(1, t + (old ? 1.2 : 0.4));
    bus.connect(this.e.musicIn);
    const bpm = mode === 'party' ? 132 : mode === 'play' ? 92 : 116;
    const L: Layer = {
      mode,
      bus,
      e8: 30 / bpm,
      nextAt: t + 0.06,
      step: 0,
      section: 'A1',
      bars: SECTIONS.A1.slice(),
      bar: ['F'],
      playProg: pick(PLAY_PROGS),
      playIdx: 0,
      phrase: new Map(),
      phraseVariant: 0,
      stopAt: Infinity,
    };
    this.layers.push(L);
    this.cur = L;
  }

  /** Schedule everything up to `until` (audio-clock seconds). */
  pump(until: number, live: boolean): void {
    const now = this.e.ctx.currentTime;
    for (const L of this.layers.slice()) {
      if (L.stopAt !== Infinity) {
        if (now > L.stopAt + 4 || (!live && until > L.stopAt + 4)) {
          try {
            L.bus.disconnect();
          } catch {
            /* ignore */
          }
          this.layers.splice(this.layers.indexOf(L), 1);
        }
        continue;
      }
      // After a stall (timers throttled, context resumed) skip ahead instead of firing a backlog.
      if (live && L.nextAt < now - 0.1) L.nextAt = now + 0.05;
      let guard = 0;
      while (L.nextAt < until && guard++ < (live ? 64 : 1e7)) {
        this.stepLayer(L, L.nextAt);
        L.step++;
        L.nextAt += L.e8;
      }
    }
  }

  // ---------------------------------------------------------------- per-eighth scheduling

  private stepLayer(L: Layer, t: number): void {
    const s = L.step;
    const pos = s % BAR; // eighth within the bar
    if (pos === 0) this.newBar(L);
    if (!this.e.musicAudible()) return;
    const hum = () => t + rnd(-0.006, 0.006);
    if (L.mode === 'play') return this.stepPlay(L, t, pos);

    const party = L.mode === 'party';
    const chordName = L.bar.length > 1 && pos >= 4 ? L.bar[1] : L.bar[0];
    const ch = CH[chordName];
    const half = L.bar.length > 1 && pos === 4;
    const o = { cat: 'music' as const, dest: L.bus };

    // --- drums
    const acc = [1, 0.55, 0.8, 0.55, 0.95, 0.55, 0.8, 0.6][pos];
    this.e.shaker(hum(), (party ? 0.18 : 0.11) * acc * rnd(0.8, 1.1), party ? 0.05 : 0.07, { ...o, pan: 0.35 });
    if (pos === 2 || pos === 6) {
      if (party) this.e.clap(hum(), 0.45, { ...o, pan: -0.1 });
      else this.e.brush(hum(), 0.09, 0.18, { ...o, pan: -0.25 });
    }
    if (pos === 0 || pos === 4 || (party && pos === 7 && Math.random() < 0.3)) this.e.kick(t, party ? 0.06 : 0.05, o);
    const s16 = s % 16;
    if ([0, 3, 6, 10, 12].includes(s16) && (party || Math.random() < 0.75)) {
      this.e.wood(hum(), party ? 1500 : 1750, party ? 0.09 : 0.1, { ...o, pan: -0.4, decay: 0.05 });
    }

    // --- bass
    if (party) {
      const seq = [ch.bass, 0, ch.fifth, 0, ch.bass + 12, 0, ch.fifth, 0];
      let m = seq[pos];
      if (half) m = ch.bass;
      if (pos === 7 && Math.random() < 0.45) m = this.nextRoot(L) - 1; // chromatic pickup
      if (m) this.e.bass(t, mtof(m), 0.055, pos === 7 ? 0.2 : 0.45, o);
    } else {
      if (pos === 0 || half) this.e.bass(t, mtof(ch.bass), 0.06, 0.8, o);
      else if (pos === 3 && L.bar.length === 1) this.e.bass(t, mtof(ch.fifth), 0.05, 1.1, o);
      else if (pos === 7 && Math.random() < 0.2) this.e.bass(t, mtof(ch.fifth), 0.035, 0.25, o);
    }

    // --- comping
    if (party) {
      if (pos % 2 === 1 || (pos === 0 && Math.random() < 0.3)) {
        const top = ch.voicing.slice(1);
        top.forEach((m, i) => this.e.marimba(hum() + i * 0.004, mtof(m + 12), 0.045, { ...o, decay: 0.3, bright: 0.3, pan: 0.2 }));
      }
    } else if ([0, 3, 6, 10, 13].includes(s16) || (half && s16 % 8 === 4)) {
      const strong = s16 === 0 || s16 === 6 || s16 === 10;
      ch.voicing.forEach((m, i) =>
        this.e.pluck(t + i * 0.011 + rnd(0, 0.004), mtof(m), 0.06 * (strong ? 1 : 0.8) * rnd(0.85, 1.1), {
          ...o,
          decay: strong ? 0.9 : 0.55,
          bright: 0.25,
          pan: -0.15 + i * 0.1,
        }),
      );
    }

    // --- melody
    const note = L.phrase.get(s);
    if (note) {
      const f = mtof(note.midi);
      const len = note.len * L.e8;
      if (party) {
        this.e.marimba(t, f, 0.12, { ...o, decay: Math.min(0.7, 0.25 + len), bright: 0.6, pan: 0.05 });
        if (Math.random() < 0.7) this.e.glock(t, f * 2, 0.035, { ...o, decay: 0.5, pan: 0.25 });
      } else {
        this.e.epiano(t, f, 0.11 * rnd(0.85, 1.05), { ...o, decay: clamp(0.6 + len * 1.2, 0.6, 2.2), pan: 0.1 });
        if (L.phraseVariant === 2 && note.len >= 2) this.e.glock(t, f * 2, 0.022, { ...o, decay: 0.7, pan: 0.3 });
      }
    }
  }

  private stepPlay(L: Layer, t: number, pos: number): void {
    const ch = CH[L.playProg[L.playIdx % L.playProg.length]];
    const o = { cat: 'music' as const, dest: L.bus };
    const barDur = L.e8 * BAR;
    const newChord = pos === 0 && L.step % (BAR * 2) === 0;
    if (newChord) {
      ch.voicing.forEach((m, i) => this.e.pad(t, mtof(m + 12), 0.007, barDur * 2 - 0.6, { ...o, attack: 0.8, release: 1.6, pan: -0.3 + i * 0.2 }));
    }
    if (pos === 0 || pos === 4) {
      const m = pos === 0 ? ch.bass : ch.fifth;
      const mm = m + 24 > 74 ? m + 12 : m + 24;
      this.e.marimba(t, mtof(mm), pos === 0 ? 0.12 : 0.085, { ...o, decay: 0.4, bright: 0.15 });
    }
    if (pos % 2 === 1) this.e.shaker(t, 0.06 * rnd(0.7, 1.1), 0.04, { ...o, pan: 0.4 });
    if (pos === 2 && Math.random() < 0.18) {
      const d = pick(ch.tones) + 7 + (Math.random() < 0.4 ? 7 : 0);
      this.e.kalimba(t, mtof(this.degMidi(d, ch)), 0.08, { ...o, decay: 1.2, pan: rnd(-0.4, 0.4) });
    }
  }

  private newBar(L: Layer): void {
    if (L.mode === 'play') {
      if (L.step > 0 && L.step % (BAR * 2) === 0) {
        L.playIdx++;
        if (L.playIdx % L.playProg.length === 0 && Math.random() < 0.35) L.playProg = pick(PLAY_PROGS);
      }
      return;
    }
    if (L.bars.length === 0) {
      L.section = pick(NEXT[L.section]);
      L.bars = SECTIONS[L.section].slice();
    }
    L.bar = L.bars.shift() ?? ['F'];
    // Plan the melody for 2-bar windows at the start of each window.
    const barIdx = Math.floor(L.step / BAR);
    if (barIdx % 2 === 0) this.planPhrase(L, barIdx);
  }

  /** Root of the chord after the current bar (for bass pickups). */
  private nextRoot(L: Layer): number {
    const nb = L.bars[0] ?? SECTIONS[NEXT[L.section][0]][0];
    return CH[nb[0]].bass;
  }

  /**
   * Melody for the next two bars. Within a 4-bar section: bars 1-2 state the motif, bars 3-4 answer it (same
   * rhythm, contour shifted, ending on a chord tone) or rest. Some windows rest entirely so the tune breathes.
   */
  private planPhrase(L: Layer, barIdx: number): void {
    L.phrase.clear();
    const party = L.mode === 'party';
    const inSection = barIdx % 4; // 0 = call, 2 = answer
    if (inSection === 0) {
      this.motifAge++;
      if (this.motifAge > (party ? 6 : 4) && Math.random() < 0.4) {
        this.motif = makeMotif();
        this.motifAge = 0;
      }
    }
    const restChance = party ? 0.12 : inSection === 0 ? 0.22 : 0.35;
    if (Math.random() < restChance) return;
    L.phraseVariant = inSection === 0 ? (Math.random() < 0.3 ? 2 : 0) : 1;

    const bars = [L.bar, L.bars[0] ?? L.bar];
    const shift = inSection === 0 ? 0 : pick([1, 2, -1, 2]);
    const startStep = barIdx * BAR;
    let notes = this.motif;
    if (party && Math.random() < 0.5) notes = densify(notes);
    // Anchor: the chord tone of the first chord nearest to the previous melody note, so lines connect.
    const first = CH[bars[0][0]];
    const prevDeg = this.midiDeg(this.lastMidi);
    let anchor = nearestTone(prevDeg + shift, first.tones);
    anchor = clamp(anchor, 5, 11);
    notes.forEach((n, i) => {
      const bar = bars[n.pos >= BAR ? 1 : 0];
      const chName = bar.length > 1 && n.pos % BAR >= 4 ? bar[1] : bar[0];
      const ch = CH[chName];
      let d = anchor + n.deg;
      const last = i === notes.length - 1;
      // Long notes, downbeats and phrase ends sit on chord tones; passing notes may be any scale tone.
      if (n.len >= 2 || n.pos % 4 === 0 || last) d = nearestTone(d, ch.tones);
      d = clamp(d, 4, 13);
      const midi = this.degMidi(d, ch);
      L.phrase.set(startStep + n.pos, { midi, len: n.len });
      this.lastMidi = midi;
    });
  }

  private degMidi(d: number, ch: Chord): number {
    const base = ((d % 7) + 7) % 7;
    return 65 + majorStep(d) + (ch.alt?.[base] ?? 0);
  }

  private midiDeg(m: number): number {
    const rel = m - 65;
    let best = 0;
    let bd = 99;
    for (let d = -2; d < 18; d++) {
      const dd = Math.abs(majorStep(d) - rel);
      if (dd < bd) {
        bd = dd;
        best = d;
      }
    }
    return best;
  }
}

/** Nearest degree (in any octave) whose pitch class is one of `tones`. */
function nearestTone(d: number, tones: number[]): number {
  for (let k = 0; k < 4; k++) {
    for (const c of [d - k, d + k]) if (tones.includes(((c % 7) + 7) % 7)) return c;
  }
  return d;
}

/** A 2-bar motif: syncopated bossa-ish rhythm and a mostly stepwise contour. */
function makeMotif(): Note[] {
  const RHYTHMS: number[][][] = [
    // [pos, len] pairs over 16 eighths
    [[0, 2], [3, 1], [4, 3], [8, 1], [9, 2], [11, 5]],
    [[1, 1], [2, 2], [4, 1], [5, 3], [10, 2], [12, 4]],
    [[0, 3], [3, 3], [6, 2], [10, 1], [11, 1], [12, 4]],
    [[0, 1], [1, 1], [2, 1], [3, 3], [8, 1], [9, 1], [10, 1], [11, 5]],
    [[2, 2], [4, 2], [6, 2], [9, 3], [12, 4]],
    [[0, 2], [2, 1], [3, 5], [10, 2], [12, 2], [14, 2]],
  ];
  const r = pick(RHYTHMS);
  let deg = 0;
  return r.map(([pos, len], i) => {
    if (i > 0) deg += pick([-1, -1, 1, 1, 2, -2, 0, 3]);
    deg = clamp(deg, -3, 4);
    return { pos, len, deg };
  });
}

/** Party variation: split some long notes into a repeated pair (bouncier). */
function densify(ns: Note[]): Note[] {
  const out: Note[] = [];
  for (const n of ns) {
    if (n.len >= 3 && Math.random() < 0.6) {
      out.push({ pos: n.pos, len: 1, deg: n.deg });
      out.push({ pos: n.pos + 1, len: n.len - 1, deg: n.deg + pick([0, 1, -1]) });
    } else out.push(n);
  }
  return out;
}

