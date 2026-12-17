import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { settings } from '../meta/settings.ts';
import type { Haptic } from '../core/types.ts';

const native = Capacitor.isNativePlatform();

function vib(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

let lastTick = 0;

export const haptic: Haptic = {
  tick() {
    if (!settings.haptics) return;
    const now = performance.now();
    if (now - lastTick < 40) return;
    lastTick = now;
    native ? void Haptics.impact({ style: ImpactStyle.Light }) : vib(5);
  },
  thud() {
    if (!settings.haptics) return;
    native ? void Haptics.impact({ style: ImpactStyle.Medium }) : vib(14);
  },
  heavy() {
    if (!settings.haptics) return;
    native ? void Haptics.impact({ style: ImpactStyle.Heavy }) : vib(30);
  },
  success() {
    if (!settings.haptics) return;
    native ? void Haptics.notification({ type: NotificationType.Success }) : vib([20, 40, 30]);
  },
  warning() {
    if (!settings.haptics) return;
    native ? void Haptics.notification({ type: NotificationType.Warning }) : vib([30, 60, 30]);
  },
};
