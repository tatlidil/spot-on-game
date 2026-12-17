import './style.css';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { App as CapApp } from '@capacitor/app';
import { Store } from './services/storage.ts';
import { loadSettings, settings } from './meta/settings.ts';
import { STORE_KEYS, loadProfile, profile } from './meta/profile.ts';
import { stage } from './game/stage.ts';
import { sfx } from './core/deps.ts';
import { homeScreen, partySetupScreen, settingsScreen, welcomeScreen } from './ui/screens.ts';
import { playDaily, playEndless, playParty, playPractice, playWarmup, showDailyResults } from './game/modes.ts';
import { todayKey } from './core/rng.ts';

async function boot() {
  await Store.init(STORE_KEYS);
  loadSettings();
  loadProfile();
  sfx.setVolumes(settings.music, settings.sfx);
  stage.mount(document.getElementById('stage') as HTMLCanvasElement);

  // Audio needs a gesture on iOS.
  const unlock = () => sfx.unlock();
  addEventListener('pointerdown', unlock, { capture: true });
  addEventListener('touchend', unlock, { capture: true });

  document.addEventListener('visibilitychange', () => (document.hidden ? sfx.suspend() : sfx.resume()));
  if (Capacitor.isNativePlatform()) {
    try {
      await StatusBar.setStyle({ style: Style.Light });
    } catch {
      /* not available */
    }
    CapApp.addListener('appStateChange', ({ isActive }) => (isActive ? sfx.resume() : sfx.suspend()));
  }
  try {
    await document.fonts.load("600 20px 'Fredoka'");
  } catch {
    /* fall back to system rounded */
  }
  document.body.classList.add('ready');
  void loop();
}

async function loop() {
  if (!profile.onboarded) {
    sfx.music('menu');
    await welcomeScreen();
    await playWarmup();
  }
  for (;;) {
    sfx.music('menu');
    const choice = await homeScreen();
    if (choice === 'daily') {
      const rec = profile.daily[todayKey()];
      if (rec?.done) await showDailyResults(todayKey());
      else await playDaily();
    } else if (choice === 'endless') {
      while ((await playEndless()) === 'again');
    } else if (choice === 'party') {
      for (;;) {
        sfx.music('party');
        const players = await partySetupScreen();
        if (!players) break;
        if ((await playParty(players)) === 'home') break;
      }
    } else if (choice === 'practice') {
      await playPractice();
    } else if (choice === 'settings') {
      await settingsScreen();
    }
  }
}

void boot();
