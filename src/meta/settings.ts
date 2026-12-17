import { Store } from '../services/storage.ts';

export interface Settings {
  music: number;
  sfx: number;
  haptics: boolean;
}

const KEY = 'so.settings';
export const settings: Settings = { music: 0.6, sfx: 0.9, haptics: true };

export function loadSettings() {
  Object.assign(settings, Store.get<Partial<Settings>>(KEY, {}));
}
export function saveSettings() {
  Store.set(KEY, settings);
}
