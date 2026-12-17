// Slide the puck onto the bullseye: grab the stone anywhere, swipe it up the ice and let go (or cross the red line).
// Launch velocity = finger velocity over the last ~80 ms. Friction = constant + speed-proportional drag, gentle rail
// bounces. Score from the final distance to the centre vs the house's outer ring. Reveal: rings light up in turn,
// a dashed ruler measures the distance.
//
// Physics runs in lane-width units with a fixed 240 Hz step from the release state → deterministic from the input.

import type { ChallengeDef, ChallengeEnv, Pt } from '../core/types.ts';
import { PAL, SHADOW, alpha, clamp, easeOutBack, easeOutCubic, invLerp, lerp, rrPath, shade, sticker, text } from '../core/draw.ts';

const TAU = Math.PI * 2;
const DT = 1 / 240;
const PR = 0.1; // puck radius (lane widths)
const HOG = 0.64; // release line
const REST_V = 0.27;
const FR_A = 0.9; // constant friction (units/s²)
const FR_B = 1.6; // drag (1/s)
const MAX_SPEED = 9;
const HOUSE_M = 1.83; // outer ring radius in metres (a real 12-foot house)

interface Sample {
  x: number;
  y: number;
  t: number;
}

/** Score from distance / outer-ring radius: centre 100, inner ring (0.4) 90, outer ring edge 60, 0 by 2×. */
function slideScore(rr: number): number {
  if (rr <= 0.4) return 100 - 25 * rr;
  if (rr <= 1) return 90 - 50 * (rr - 0.4);
  const k = clamp((rr - 1) / 1, 0, 1);
  return 60 * (1 - k * k * (3 - 2 * k));
}

export const slide: ChallengeDef = {
  id: 'slide',
  title: 'Curling Flick',
  prompt: 'Slide it onto the bullseye',
  emoji: '🥌',
  color: PAL.sky,
  revealMs: 1500,
  create(env: ChallengeEnv) {
    const rng = env.rng;
    const lvl = clamp(env.level, 0, 4);
    const R = 0.31 - 0.018 * lvl; // outer ring radius (lane widths)
    const distF = rng.range(0, 1);
    const tu = lvl === 0 ? 0 : rng.range(-0.14, 0.14);
    const handle = rng.pick([PAL.coral, PAL.sun, PAL.mint, PAL.violet]);
    const speck = Array.from({ length: 22 }, () => ({ a: rng.range(0, TAU), r: Math.sqrt(rng.next()) * 0.8, s: rng.range(0.6, 1.3) }));
    const iceSeed = Array.from({ length: 16 }, () => ({ u: rng.range(-0.45, 0.45), v: rng.next(), l: rng.range(0.08, 0.3), a: rng.range(-0.5, 0.5) }));

    // state
    let t = 0;
    let pos = { u: 0, v: REST_V };
    let vel = { u: 0, v: 0 };
    let ang = rng.range(0, TAU);
    let spin = 0;
    let grabbing = false;
    let sliding = false;
    let done = false;
    let returning = 0;
    let finger0: Pt = { x: 0, y: 0 };
    let samples: Sample[] = [];
    let simT = 0;
    let launchSpeed = 1;
    let revealT = 0;
    let warn = '';
    let warnT = 0;
    let trail: { u: number; v: number }[] = [];
    let ringsLit = 0;
    let finalD = 0;
    let bumpFlash = 0;
    let sprayT = 0;

    const layout = () => {
      const a = env.area;
      const laneW = Math.min(a.w * 0.74, a.h * 0.5, 330);
      const laneH = a.h * 0.97;
      const cx = a.x + a.w / 2;
      const bottom = a.y + a.h * 0.985;
      const Lu = laneH / laneW;
      const vMin = HOG + R + 0.45;
      const vMax = Math.max(vMin, Lu - R - 0.1);
      const target = { u: tu, v: lerp(vMin, vMax, distF) };
      const toS = (u: number, v: number) => ({ x: cx + u * laneW, y: bottom - v * laneW });
      return { a, laneW, laneH, cx, bottom, Lu, target, toS };
    };

    const warnMsg = (m: string) => {
      warn = m;
      warnT = 1.9;
      env.sfx.back();
      env.haptic.warning();
    };

    /** One fixed physics step. Returns true when the puck has stopped. */
    const stepPhys = (p: { u: number; v: number }, w: { u: number; v: number }, Lu: number, onBump?: (k: number) => void) => {
      const sp = Math.hypot(w.u, w.v);
      const dec = (FR_A + FR_B * sp) * DT;
      if (sp <= dec || sp < 0.015) {
        w.u = 0;
        w.v = 0;
        return true;
      }
      const k = (sp - dec) / sp;
      w.u *= k;
      w.v *= k;
      p.u += w.u * DT;
      p.v += w.v * DT;
      const lim = 0.5 - PR;
      if (p.u > lim || p.u < -lim) {
        p.u = clamp(p.u, -lim, lim) * 2 - p.u;
        p.u = clamp(p.u, -lim, lim);
        onBump?.(Math.abs(w.u));
        w.u = -w.u * 0.55;
        w.v *= 0.92;
      }
      if (p.v > Lu - PR) {
        p.v = Lu - PR;
        onBump?.(Math.abs(w.v));
        w.v = -w.v * 0.4;
      }
      if (p.v < PR) {
        p.v = PR;
        onBump?.(Math.abs(w.v));
        w.v = -w.v * 0.4;
      }
      return false;
    };

    const release = () => {
      grabbing = false;
      const L = layout();
      const now = performance.now();
      const last = samples[samples.length - 1];
      let first = samples[0];
      for (const s of samples) if (last.t - s.t <= 80) {
        first = s;
        break;
      }
      const dtS = Math.max(0.008, (last.t - first.t) / 1000);
      let vu = (last.x - first.x) / L.laneW / dtS;
      let vv = -(last.y - first.y) / L.laneW / dtS;
      // finger stopped before lifting → no throw
      if (now - last.t > 120) {
        vu = 0;
        vv = 0;
      }
      const moved = Math.hypot(pos.u, pos.v - REST_V);
      if (vv < 0.6) {
        returning = 1;
        warnMsg(moved < 0.05 ? 'Swipe up to slide it' : 'Flick it up toward the target!');
        return;
      }
      const sp = Math.hypot(vu, vv);
      if (sp > MAX_SPEED) {
        vu *= MAX_SPEED / sp;
        vv *= MAX_SPEED / sp;
      }
      vel = { u: vu, v: vv };
      launchSpeed = Math.hypot(vu, vv);
      spin = clamp(vu * 5, -7, 7) + (vu >= 0 ? 2.5 : -2.5);
      sliding = true;
      simT = now;
      trail = [{ ...pos }];
      env.haptic.thud();
      env.sfx.whoosh();
    };

    const finish = () => {
      sliding = false;
      done = true;
      revealT = 0;
      env.sfx.slide(0);
      const L = layout();
      finalD = Math.hypot(pos.u - L.target.u, pos.v - L.target.v);
      const rr = finalD / R;
      const score = slideScore(rr);
      const cm = rr * HOUSE_M * 100;
      const detail = cm < 1 ? 'dead centre!' : cm < 100 ? `${cm.toFixed(0)} cm from the centre` : `${(cm / 100).toFixed(2)} m from the centre`;
      ringsLit = rr <= 0.15 ? 4 : rr <= 0.4 ? 3 : rr <= 0.7 ? 2 : rr <= 1 + PR / R ? 1 : 0;
      env.haptic.thud();
      env.finish({ score, detail });
    };

    const ringRadii = () => [R, R * 0.7, R * 0.4, R * 0.15];

    const drawStone = (g: CanvasRenderingContext2D, x: number, y: number, rp: number, lift: number) => {
      g.save();
      // shadow
      g.fillStyle = SHADOW;
      g.beginPath();
      g.arc(x, y + 4 + lift * 4, rp, 0, TAU);
      g.fill();
      g.translate(0, -lift * 3);
      // granite body
      g.fillStyle = '#9E97AE';
      g.strokeStyle = PAL.ink;
      g.lineWidth = 3.5;
      g.beginPath();
      g.arc(x, y, rp, 0, TAU);
      g.fill();
      g.stroke();
      g.fillStyle = '#C3BDD0';
      g.beginPath();
      g.arc(x, y, rp * 0.78, 0, TAU);
      g.fill();
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = alpha(PAL.ink, 0.22);
      for (const s of speck) {
        g.beginPath();
        g.arc(Math.cos(s.a) * s.r * rp, Math.sin(s.a) * s.r * rp, s.s * 1.3, 0, TAU);
        g.fill();
      }
      g.strokeStyle = alpha(PAL.ink, 0.35);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, rp * 0.78, 0, TAU);
      g.stroke();
      // handle
      const hw = rp * 1.05;
      const hh = rp * 0.36;
      sticker(g, () => rrPath(g, -hw / 2, -hh / 2, hw, hh, hh / 2), handle, { lw: 3, drop: 3 });
      g.fillStyle = alpha('#FFFFFF', 0.6);
      rrPath(g, -hw / 2 + 4, -hh / 2 + 3, hw * 0.45, 3, 1.5);
      g.fill();
      sticker(g, () => {
        g.beginPath();
        g.arc(-hw * 0.32, 0, hh * 0.42, 0, TAU);
      }, shade(handle, -0.15), { lw: 2.5, drop: 0 });
      g.restore();
      // shine
      g.strokeStyle = alpha('#FFFFFF', 0.6);
      g.lineWidth = 3;
      g.lineCap = 'round';
      g.beginPath();
      g.arc(x, y, rp * 0.9, Math.PI * 1.1, Math.PI * 1.4);
      g.stroke();
      g.restore();
    };

    const run = {
      start() {
        env.hint('Swipe the stone up the ice');
      },
      update(dt: number) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (bumpFlash > 0) bumpFlash -= dt;
        const L = layout();
        if (returning > 0) {
          const k = 1 - Math.exp(-dt * 12);
          pos.u = lerp(pos.u, 0, k);
          pos.v = lerp(pos.v, REST_V, k);
          if (Math.hypot(pos.u, pos.v - REST_V) < 0.002) {
            pos = { u: 0, v: REST_V };
            returning = 0;
          }
        }
        if (sliding) {
          const now = performance.now();
          let stopped = false;
          let n = 0;
          while (simT + DT * 1000 <= now && n < 2400) {
            simT += DT * 1000;
            n++;
            stopped = stepPhys(pos, vel, L.Lu, (k) => {
              env.sfx.bump();
              env.haptic.tick();
              bumpFlash = 0.15;
              const s = L.toS(pos.u, pos.v);
              const side = pos.u > 0 ? 1 : -1;
              if (Math.abs(pos.u) > 0.5 - PR - 0.01) env.fx.burst(s.x + side * PR * L.laneW, s.y, { n: 6 + Math.round(k * 4), kind: 'puff', colors: ['#FFFFFF', '#DDF1FF'], speed: 120, size: 7, life: 0.5 });
            });
            const lt = trail[trail.length - 1];
            if (Math.hypot(pos.u - lt.u, pos.v - lt.v) > 0.03) trail.push({ ...pos });
            if (stopped) break;
          }
          const sp = Math.hypot(vel.u, vel.v);
          sprayT -= dt;
          if (sp > 1.2 && sprayT <= 0) {
            sprayT = 0.045;
            const s = L.toS(pos.u - (vel.u / sp) * PR, pos.v - (vel.v / sp) * PR);
            env.fx.burst(s.x, s.y, { n: 2, kind: 'puff', colors: ['#FFFFFF', '#E3F4FF'], speed: 60, size: 6, life: 0.45 });
          }
          ang += spin * (sp / Math.max(1, launchSpeed)) * dt;
          env.sfx.slide(clamp(sp / 4, 0, 1));
          if (stopped) finish();
        }
        if (done) {
          const prev = revealT;
          revealT += dt;
          // rings light up one by one from the outside in, up to the one the stone rests in
          for (let i = 0; i < ringsLit; i++) {
            const at = 0.15 + i * 0.16;
            if (prev < at && revealT >= at) env.sfx.count(i + 1);
          }
          if (prev < 0.15 && revealT >= 0.15 && ringsLit === 0) env.sfx.reveal();
        }
      },
      down(p: Pt) {
        if (done || sliding || grabbing) return;
        grabbing = true;
        returning = 0;
        finger0 = p;
        samples = [{ x: p.x, y: p.y, t: performance.now() }];
        env.haptic.tick();
      },
      move(p: Pt) {
        if (!grabbing) return;
        const now = performance.now();
        samples.push({ x: p.x, y: p.y, t: now });
        if (samples.length > 40) samples.shift();
        const L = layout();
        const u = clamp((p.x - finger0.x) / L.laneW, -0.5 + PR, 0.5 - PR);
        const v = REST_V - (p.y - finger0.y) / L.laneW;
        pos = { u, v: clamp(v, PR, HOG) };
        if (v >= HOG) release();
      },
      up(p: Pt) {
        if (!grabbing) return;
        samples.push({ x: p.x, y: p.y, t: performance.now() });
        release();
      },
      draw(g: CanvasRenderingContext2D) {
        const L = layout();
        const { laneW, cx, bottom, toS } = L;
        const top = bottom - L.laneH;
        const x0 = cx - laneW / 2;
        const bw = 10; // board width
        // boards (rails)
        sticker(g, () => rrPath(g, x0 - bw, top, laneW + bw * 2, L.laneH, 20), bumpFlash > 0 ? shade(PAL.sky, 0.25) : PAL.sky, { drop: 5 });
        // ice
        g.save();
        rrPath(g, x0, top + bw, laneW, L.laneH - bw * 2, 12);
        const ice = g.createLinearGradient(0, top, 0, bottom);
        ice.addColorStop(0, '#F5FBFF');
        ice.addColorStop(1, '#DDF0FC');
        g.fillStyle = ice;
        g.fill();
        g.lineWidth = 2.5;
        g.strokeStyle = alpha(PAL.ink, 0.8);
        g.stroke();
        g.clip();
        // ice streaks + sparkle
        g.strokeStyle = alpha('#FFFFFF', 0.9);
        g.lineCap = 'round';
        for (const s of iceSeed) {
          const p = toS(s.u, s.v * L.Lu);
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x + Math.cos(s.a - Math.PI / 2) * s.l * laneW * 0.3, p.y + Math.sin(s.a - Math.PI / 2) * s.l * laneW);
          g.stroke();
        }
        g.strokeStyle = alpha(PAL.sky, 0.25);
        for (const s of iceSeed.slice(0, 8)) {
          const p = toS(-s.u, (1 - s.v) * L.Lu);
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(p.x, p.y, s.l * laneW * 0.6, s.a, s.a + 0.8);
          g.stroke();
        }
        // centre line
        g.save();
        g.setLineDash([6, 8]);
        g.strokeStyle = alpha(PAL.ink, 0.15);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(cx, top + bw);
        g.lineTo(cx, bottom - bw);
        g.stroke();
        g.restore();
        // hog line (release by here)
        const hy = toS(0, HOG + PR).y;
        g.fillStyle = alpha(PAL.tomato, 0.85);
        g.fillRect(x0, hy - 3, laneW, 6);
        // the house
        const tg = toS(L.target.u, L.target.v);
        const rings = ringRadii();
        const cols = [PAL.blue, PAL.white, PAL.tomato, PAL.white];
        g.fillStyle = alpha(PAL.ink, 0.12);
        g.beginPath();
        g.arc(tg.x, tg.y + 4, R * laneW, 0, TAU);
        g.fill();
        rings.forEach((rr, i) => {
          const at = 0.15 + i * 0.16;
          const lit = done && i < ringsLit ? clamp(1 - (revealT - at) / 0.5, 0, 1) * (revealT >= at ? 1 : 0) : 0;
          g.fillStyle = cols[i];
          g.beginPath();
          g.arc(tg.x, tg.y, rr * laneW, 0, TAU);
          g.fill();
          if (lit > 0) {
            g.fillStyle = alpha(PAL.sun, 0.75 * lit);
            g.fill();
          }
          g.lineWidth = i === 0 ? 3.5 : 2.5;
          g.strokeStyle = PAL.ink;
          g.stroke();
        });
        // tee line
        g.strokeStyle = alpha(PAL.ink, 0.25);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x0, tg.y);
        g.lineTo(x0 + laneW, tg.y);
        g.stroke();
        // glow on the ring the stone rests in
        if (done && ringsLit > 0) {
          const rr = rings[ringsLit - 1] * laneW;
          const k = invLerp(0.15 + (ringsLit - 1) * 0.16, 0.15 + (ringsLit - 1) * 0.16 + 0.2, revealT);
          if (k > 0) {
            g.save();
            g.strokeStyle = PAL.sun;
            g.lineWidth = 5 + Math.sin(t * 8) * 1.5;
            g.globalAlpha = k;
            g.beginPath();
            g.arc(tg.x, tg.y, rr + 4, 0, TAU);
            g.stroke();
            g.restore();
          }
        }
        // trail: a frosty scrape in the ice
        if (trail.length > 1) {
          g.save();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.beginPath();
          trail.forEach((p, i) => {
            const s = toS(p.u, p.v);
            i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y);
          });
          const s = toS(pos.u, pos.v);
          g.lineTo(s.x, s.y);
          g.strokeStyle = alpha('#FFFFFF', 0.55);
          g.lineWidth = PR * laneW * 1.2;
          g.stroke();
          g.strokeStyle = alpha(PAL.sky, 0.22);
          g.lineWidth = 2;
          g.setLineDash([10, 7]);
          g.stroke();
          g.restore();
        }
        g.restore();

        // idle hint chevrons
        const ps = toS(pos.u, pos.v);
        if (!grabbing && !sliding && !done && returning === 0) {
          for (let i = 0; i < 3; i++) {
            const ph = (t * 1.4 - i * 0.22) % 1;
            const k = Math.sin(clamp(ph, 0, 1) * Math.PI);
            const y = ps.y - PR * laneW - 18 - i * 16 - ph * 6;
            g.save();
            g.globalAlpha = 0.25 + 0.6 * k;
            g.strokeStyle = PAL.sky;
            g.lineWidth = 5;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            g.beginPath();
            g.moveTo(ps.x - 11, y + 6);
            g.lineTo(ps.x, y - 4);
            g.lineTo(ps.x + 11, y + 6);
            g.stroke();
            g.restore();
          }
        }

        let labelAt: { x: number; y: number } | null = null;
        drawStone(g, ps.x, ps.y, PR * laneW, grabbing ? 1 : 0);

        // the reveal ruler, on top of the stone
        if (done) {
          const k = easeOutCubic(invLerp(0.55, 0.85, revealT));
          if (k > 0 && finalD * laneW > 3) {
            const ex = lerp(tg.x, ps.x, k);
            const ey = lerp(tg.y, ps.y, k);
            g.save();
            g.lineCap = 'round';
            g.strokeStyle = PAL.white;
            g.lineWidth = 7;
            g.beginPath();
            g.moveTo(tg.x, tg.y);
            g.lineTo(ex, ey);
            g.stroke();
            g.setLineDash([7, 6]);
            g.strokeStyle = PAL.ink;
            g.lineWidth = 3;
            g.stroke();
            g.restore();
            labelAt = { x: (tg.x + ps.x) / 2, y: (tg.y + ps.y) / 2 };
          }
          for (const [x, y] of [
            [tg.x, tg.y],
            [ps.x, ps.y],
          ] as const) {
            g.fillStyle = PAL.ink;
            g.beginPath();
            g.arc(x, y, 5, 0, TAU);
            g.fill();
            g.fillStyle = PAL.white;
            g.beginPath();
            g.arc(x, y, 2, 0, TAU);
            g.fill();
          }
        }


        if (done) {
          const kl = easeOutBack(invLerp(0.8, 1.05, revealT), 2.2);
          if (kl > 0.01) {
            const rr = finalD / R;
            const cm = rr * HOUSE_M * 100;
            const lab = cm < 1 ? 'Dead centre!' : cm < 100 ? `${cm.toFixed(0)} cm` : `${(cm / 100).toFixed(2)} m`;
            const fill = rr < 0.15 ? PAL.mint : rr < 0.4 ? PAL.sun : rr < 1 ? '#FFD9A8' : PAL.white;
            // keep the label off the stone: put it beside the ruler, toward the lane centre
            const base = labelAt ?? { x: tg.x, y: tg.y };
            const off = PR * laneW + 26;
            let lx = base.x + (ps.x >= tg.x ? -1 : 1) * (finalD * laneW > off * 1.6 ? 0 : off * 1.3);
            let ly = base.y - (finalD * laneW > off * 1.6 ? 26 : 0);
            lx = clamp(lx, x0 + 50, x0 + laneW - 50);
            ly = clamp(ly, top + 30, bottom - 30);
            g.save();
            g.translate(lx, ly);
            g.scale(kl, kl);
            g.font = `700 20px 'Fredoka', ui-rounded, system-ui, sans-serif`;
            const w = g.measureText(lab).width + 24;
            sticker(g, () => rrPath(g, -w / 2, -16, w, 32, 16), fill, { lw: 3, drop: 4 });
            text(g, lab, 0, 1, { size: 20, weight: 700 });
            g.restore();
          }
        }

        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, cx, toS(0, HOG + 0.25).y, { size: 20, weight: 600, color: PAL.tomato, outline: 4, outlineColor: PAL.paper, maxWidth: laneW + 40 });
          g.restore();
        }
      },
      dispose() {
        env.sfx.slide(0);
      },
    };
    // Test-only helpers for the dev server and VITE_SO_TEST builds; the condition is false in release builds, so they compile away.
    if (import.meta.env.DEV || import.meta.env.VITE_SO_TEST === '1') {
      Object.assign(run, {
        /** Test hooks: geometry and an offline predictor of where a launch ends up. */
        dbg: {
          get target() {
            return layout().target;
          },
          get laneW() {
            return layout().laneW;
          },
          get rest() {
            return layout().toS(0, REST_V);
          },
          R,
          predict(vu: number, vv: number, u0 = 0, v0 = HOG - 0.02) {
            const L = layout();
            const p = { u: u0, v: v0 };
            const w = { u: vu, v: vv };
            for (let i = 0; i < 20000; i++) if (stepPhys(p, w, L.Lu)) break;
            return { ...p, rr: Math.hypot(p.u - L.target.u, p.v - L.target.v) / R };
          },
        },
      });
    }
    return run;
  },
};
