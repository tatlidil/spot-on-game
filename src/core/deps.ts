// Art and audio are separate modules; this file is the single place the app gets them from.

import type { Sfx } from '../audio/api.ts';
import type { ArtApi } from '../art/api.ts';
import { PAL, stickerCircle } from './draw.ts';

const audioMods = import.meta.glob<{ sfx: Sfx }>('../audio/index.ts', { eager: true });
const artMods = import.meta.glob<{ art: ArtApi }>('../art/index.ts', { eager: true });

const noopSfx = new Proxy({}, { get: () => () => {} }) as Sfx;
const fallbackArt: ArtApi = {
  drawSpot(g, x, y, size) {
    stickerCircle(g, x, y, size * 0.4, PAL.white);
  },
  drawIcon(g, _id, x, y, size) {
    stickerCircle(g, x, y, size * 0.4, PAL.coral);
  },
};

const raw: Sfx = Object.values(audioMods)[0]?.sfx ?? noopSfx;
type MusicMode = Parameters<Sfx['music']>[0];
let mode: MusicMode = 'none';
/** The sound singleton, with the current music mode remembered so a round can silence it and restore it. */
const extra = {
  music(m: MusicMode) {
    mode = m;
    raw.music(m);
  },
  musicMode: () => mode,
};
export const sfx = new Proxy(raw, {
  get(target, prop) {
    if (prop in extra) return extra[prop as keyof typeof extra];
    const v = (target as unknown as Record<string | symbol, unknown>)[prop];
    return typeof v === 'function' ? v.bind(target) : v;
  },
}) as Sfx & { musicMode(): MusicMode };
export const art: ArtApi = Object.values(artMods)[0]?.art ?? fallbackArt;
