// The art module: Spot (the host) and the challenge icons. Contract in ./api.ts.
import type { ArtApi } from './api.ts';
import { drawSpot } from './spot.ts';
import { drawIcon } from './icons.ts';

export const art: ArtApi = { drawSpot, drawIcon };
export { ICON_COLORS } from './icons.ts';
export type { Mood, ArtApi } from './api.ts';
