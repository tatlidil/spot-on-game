# Spot On! — design

> **How good is your eye?** Draw it. Cut it. Pour it. Nail it.

## The pitch
A box of tiny precision challenges for your phone. Draw a perfect circle. Cut the cake exactly in half. Fill the glass
right to the line. Stop the watch at exactly 5.00. Every attempt takes 5–10 seconds and gets a score from 0 to 100%.
Then the game shows you the truth: the perfect circle drawn over yours, the two cake halves weighed against each other.

Spot, a little white dog with one black spot over his eye, hosts. He reacts to every score.

## Why this game (research, 2026-11-03)
- Precision games with a percentage score spread on their own. neal.fun's "Draw a perfect circle" reached millions
  through TikTok and posts like "my circle is 91.1% perfect, can you beat that?". A % score is instantly comparable,
  and that comparison makes people share it.
- A daily puzzle with an emoji share string (Wordle) is the proven way to spread through family and friend group chats.
  Spot On has a **Daily 5**: everyone in the world gets the same 5 challenges today, plays once, and shares a line.
- **Party mode** (pass the phone, 2–6 players) turns it into a dinner-table game for grandparents and kids together.
  This is the "7 to 70" promise: no reading, no reflexes, no gaming literacy needed; a 7-year-old can beat their
  grandfather at pouring a glass.
- Existing apps each do one thing (lots of single "perfect circle" apps, Shape Splitter for cutting). Nobody ships a
  polished collection with a daily, a party mode and real physical "truth reveals". That is the gap.
- Rejected ideas: radial-gravity merge on a tiny planet (Sputnika, Suika Game Planet already exist), robot vacuum
  "crumb to cosmos" (Robovac: Satisfaction Co., Tasty Planet), anything close to my other games
  (falling blocks = Dropamine, light chains at night = Lampwright).

## Rules of the product
- One finger. Every challenge is understood from a 6-word prompt plus the picture. No tutorials beyond that.
- 5–10 seconds per challenge. A Daily 5 takes about a minute.
- Every score reveal *shows* the error physically (overlay, scale, ruler, split), not just a number. The reveal is the
  shareable moment.
- Scores are honest and deterministic from the input. Decent attempts land 75–92%; 98%+ is rare and celebrated;
  100.0% is almost impossible (legendary).
- No ads, no in-app purchases, no accounts, no network, no tracking. No hidden or switched-off features.
- English only.

## Modes
- **Daily 5**: seeded by the local date (`YYYY-MM-DD`), same 5 challenges and same variants for everyone. One scored
  attempt per day; streak counter. Result card + share text, e.g.
  ```
  Spot On! Daily #12 · 88.4%
  ⭕97 🍰81 ⏱️93 🥛76 🎨95
  🟩🟨🟩🟧🟩
  ```
- **Endless**: random challenges back to back with 3 hearts. Each challenge has a bar (starts at 60%, +2 per round,
  capped at 90). Below the bar loses a heart. Score = total points. Best run is saved.
- **Party**: 2–6 named players with a color each. 5 rounds; every player plays the same challenge variant, the phone is
  passed between players ("Pass to MAYA"). Standings after every round, podium at the end.
- **Practice**: grid of all challenges with personal best + medal for each. Unlimited plays.

## Medals and tiers
| Score | Word | Medal | Share square |
|---|---|---|---|
| ≥ 99 | SPOT ON! | diamond | 🟦 |
| ≥ 95 | Superb | gold | 🟩 |
| ≥ 90 | Great | silver | 🟩 |
| ≥ 80 | Good | bronze | 🟨 |
| ≥ 60 | Okay | – | 🟧 |
| < 60 | Oops | – | 🟥 |

## Challenges (v1)
Each file in `src/challenges/` implements `ChallengeDef` from `src/core/types.ts`.

| id | Prompt | Score from | Reveal |
|---|---|---|---|
| circle | Draw a perfect circle | radial deviation of the stroke vs best-fit circle, closure gap | ideal circle drawn over, worst spots marked |
| halve | Cut it exactly in half | area split of a cake/pizza/cheese/toast polygon by the swipe line | the two pieces slide apart, % on each |
| stopwatch | Stop at exactly X.00 s | timing error (display hides after 1.5 s) | the real time ticks into view |
| pour | Fill it to the line | liquid level vs line (flow keeps going briefly after release) | level ruler zooms in |
| color | Remember this color | perceptual distance (OKLab) after rebuilding with 3 sliders | split swatch: target vs yours |
| balance | Find the balance point | tap position vs centre of mass of an uneven plank | plank balances or tips on your finger |
| angle | Make exactly N° | angle error | protractor overlay |
| line | Connect the dots dead straight | deviation from the straight segment | the straight line drawn over |
| count | How many? | log error of the guess (dots flash for 1.2 s) | the dots come back, numbered |
| balloon | Inflate it to the outline | size error; overinflating pops it (0%) | outline vs balloon |
| beat | Keep the beat | timing error of 8 taps after the metronome goes silent | your taps on a timeline vs the beat |
| spot | Where was it? | distance of the tap from where a target flashed | the target reappears with a ruler line |
| square | Draw a perfect square | corner/side deviation from best-fit square | ideal square drawn over |
| slide | Slide the puck onto the bullseye | distance from centre after a flick with friction | rings light up, distance shown |

## Look
- "Sticker on paper" style: warm off-white paper background (`#FFF5E6`) with a faint dot grid; objects are bold flat
  colors with a 3–4 px dark ink outline (`#2A1F3D`) and a hard offset shadow (ink at 18%, offset 0,4). Corners rounded.
- Each challenge owns one signature color from the palette in `src/core/draw.ts`.
- Typography: Fredoka (OFL, bundled), weights 500–700. Big numbers, tabular feel.
- Motion: everything eases (back-out for pops, cubic for slides). Score counts up with rising ticks, then a rubber
  stamp lands. Confetti for ≥ 95, a sparkle storm for ≥ 99.

## Sound
Procedural Web Audio (no files): toy-like, warm, playful — marimba, kalimba, pizzicato, claps, a felt-tip pencil
scratch, liquid glugs. Music is a light bossa/lounge loop for menus and a soft pulse during challenges, ducked under
the action. See `src/audio/`.
