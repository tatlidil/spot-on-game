import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

/**
 * Tiny key/value store. In-memory cache, write-through to localStorage on web
 * and to Capacitor Preferences (UserDefaults) on native, which iOS never evicts.
 */
const cache = new Map<string, string>();
const native = Capacitor.isNativePlatform();

export const Store = {
  async init(keys: string[]) {
    for (const k of keys) {
      let v: string | null = null;
      try {
        v = native ? (await Preferences.get({ key: k })).value : localStorage.getItem(k);
      } catch {
        /* storage blocked */
      }
      if (v !== null) cache.set(k, v);
    }
  },
  get<T>(key: string, fallback: T): T {
    const raw = cache.get(key);
    if (raw === undefined) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    const raw = JSON.stringify(value);
    cache.set(key, raw);
    try {
      if (native) void Preferences.set({ key, value: raw });
      else localStorage.setItem(key, raw);
    } catch {
      /* quota / blocked */
    }
  },
  remove(key: string) {
    cache.delete(key);
    try {
      if (native) void Preferences.remove({ key });
      else localStorage.removeItem(key);
    } catch {
      /* blocked */
    }
  },
};
