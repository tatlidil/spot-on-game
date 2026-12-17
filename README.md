# Spot On!

A family game of 5–10 second precision challenges for iPhone: draw a perfect circle, cut the cake exactly in half,
pour to the line. Every attempt is scored from 0 to 100% and then the game shows you the physical truth.

<p>
  <img src="docs/screenshots/circle.png" width="240" alt="Draw a perfect circle">
  <img src="docs/screenshots/halve.png" width="240" alt="Cut it exactly in half">
  <img src="docs/screenshots/pour.png" width="240" alt="Pour it to the line">
</p>

## What it does

- 14 one-finger challenges: circle, halve, pour, stopwatch, balloon, color memory, balance point, straight line,
  angle, count, keep the beat, spot memory, square, and slide-the-puck.
- Every score comes with a reveal that shows the error: the ideal circle drawn over yours, the two cake halves slid
  apart with their area split, a ruler zooming in on the liquid level, the remembered color next to the target.
- Daily 5: the same five challenges and variants for every player on a given date, one scored attempt, a streak and
  an emoji share line.
- Endless (3 hearts, rising pass bar), Party (2–6 players pass the phone and play identical variants) and Practice
  (personal bests and medals).
- Fully offline. Spot the dog hosts and reacts to every score.

## Tech

- **Vite + TypeScript**, one full-screen Canvas 2D stage for the challenges, DOM for menus, **Capacitor 8** for iOS.
- **Challenge plug-in contract** (`src/core/types.ts`): each challenge is one file in `src/challenges/` that exports a
  `ChallengeDef` with `create(env)` returning a run (`start`, `update`, `draw`, pointer handlers, `dispose`). The
  registry (`src/challenges/index.ts`) picks them up with `import.meta.glob`, so adding a challenge never touches a
  shared list.
- **Deterministic variants**: every random choice inside a challenge comes from the seeded `env.rng`
  (`src/core/rng.ts`), so the Daily 5 and Party rounds are identical across devices without a server.
- **Scoring is geometry, not judgement**: radial deviation from a best-fit circle, polygon area split by the swipe
  line, OKLab perceptual distance for colors, timing error for the beat. Scores are tuned so decent attempts land
  around 75–92% and 100.0% is near impossible.
- **Stage** (`src/game/stage.ts`): pointer routing in CSS pixels, a shared particle/shake/confetti system
  (`src/core/fx.ts`), and the scene easing up above the score card so the reveal stays visible.
- **Art and audio in code**: Spot (10 moods) and the 14 challenge icons are Canvas paths (`src/art/`); every sound
  effect and the music loop are synthesised with Web Audio (`src/audio/`).
- Rules and design reasoning are in [`DESIGN.md`](DESIGN.md).

## Project layout

| Path | What |
|---|---|
| `src/core/` | Challenge contract, seeded RNG, sticker drawing kit, effects, score tiers |
| `src/challenges/` | One file per challenge, auto-registered |
| `src/game/` | Stage (canvas + input), round flow (intro, reveal, score card), modes |
| `src/ui/` | DOM screens, share cards, live mini canvases |
| `src/art/`, `src/audio/` | Canvas-drawn art, procedural sound and music |
| `src/meta/`, `src/services/` | Profile, settings, storage (Capacitor Preferences on iOS), haptics, share sheet |
| `tools/checks/` | Headless per-challenge checks against the lab page |
| `tools/` | Lab harness, end-to-end walk, art/audio/icon/splash renderers |
| `lab.html`, `art.html`, `audio.html` | Dev pages: one challenge in isolation, art gallery, sound lab |
| `ios/` | Capacitor iOS project |

## Run it

Requires Node 24+.

```bash
npm ci
npm run dev        # http://localhost:5410  (/lab.html?c=<id> runs one challenge on its own)
npm run build      # type-check + production build into dist/
```

iOS (Xcode 26+):

```bash
npm run build && npx cap sync ios
open ios/App/App.xcodeproj
```

Set your own Apple Team ID in Xcode (Signing & Capabilities) before building to a device; `DEVELOPMENT_TEAM` is
left empty in this repository.

## Tests

```bash
npm run dev        # in one terminal
npm test           # in another
```

`npm test` runs the type check, 14 headless check scripts in `tools/checks/` (13 challenges plus a round-flow check:
near-perfect and sloppy inputs per challenge, invalid input, score ranges), a lab check for the circle challenge,
and an end-to-end walk through every mode at 390x844, 375x667 and 430x932, 18 browser runs in total. The checks use
puppeteer-core with Chrome; set `CHROME_PATH` if Chrome is not at the default macOS location.

## How it was built

Spot On! is a personal project. It was built with an AI-directed workflow: I set the product direction, the design
rules and the acceptance tests, and Claude Code agents wrote most of the implementation under that review.

## License

Copyright (c) 2026 Onur Tatlidil. All rights reserved. The source is published for review only.

The bundled Fredoka font is licensed separately under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
