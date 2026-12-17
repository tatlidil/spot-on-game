// Perfect Circle: draw one loop around the dot. Score = how constant your distance from the dot stayed.
// The reference challenge: other challenges follow its structure (state machine, live feedback, reveal).

import type { ChallengeDef, ChallengeEnv, Pt } from '../core/types.ts';
import { PAL, alpha, clamp, dashed, easeOutCubic, invLerp, lerp, stickerCircle, text } from '../core/draw.ts';

const MIN_R = 46;

/** Error ratio → stroke color: mint (true) … sun … tomato (way off). */
function errColor(e: number): string {
  const k = clamp(e / 0.12, 0, 1);
  const a = k < 0.5 ? [61, 214, 163] : [255, 201, 60];
  const b = k < 0.5 ? [255, 201, 60] : [232, 68, 58];
  const t = k < 0.5 ? k * 2 : (k - 0.5) * 2;
  return `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
}

function scoreOf(pts: Pt[], c: Pt, coverage: number) {
  // Resample by arc length so slow parts don't count more than fast ones.
  const rs: number[] = [];
  let acc = 0;
  const step = 4;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    acc += seg;
    while (acc >= step) {
      acc -= step;
      const k = seg > 0 ? 1 - acc / seg : 1;
      const x = lerp(pts[i - 1].x, pts[i].x, k);
      const y = lerp(pts[i - 1].y, pts[i].y, k);
      rs.push(Math.hypot(x - c.x, y - c.y));
    }
  }
  if (rs.length < 3) return { score: 0, R: 0, rel: 1 };
  const R = rs.reduce((s, r) => s + r, 0) / rs.length;
  const rms = Math.sqrt(rs.reduce((s, r) => s + (r - R) * (r - R), 0) / rs.length);
  const rel = rms / R;
  const gapPenalty = Math.max(0, (2 * Math.PI - coverage) / (2 * Math.PI)) * 60;
  const score = clamp(100 - rel * 250 - gapPenalty, 0, 100);
  return { score, R, rel };
}

export const circle: ChallengeDef = {
  id: 'circle',
  title: 'Perfect Circle',
  prompt: 'Draw a perfect circle',
  emoji: '⭕',
  color: PAL.coral,
  revealMs: 1300,
  create(env: ChallengeEnv) {
    let pts: Pt[] = [];
    let drawing = false;
    let done = false;
    let coverage = 0; // radians swept around the centre
    let lastAng = 0;
    let dir = 0; // +1 clockwise, -1 counter
    let live = 0;
    let revealT = 0;
    let R = 0;
    let warnT = 0;
    let warn = '';
    let lastTickQuarter = 0;
    let lastP: Pt | null = null;
    let lastMoveT = 0;
    let t = 0;

    const center = () => ({ x: env.area.x + env.area.w / 2, y: env.area.y + env.area.h * 0.47 });

    const reset = (msg: string) => {
      drawing = false;
      pts = [];
      coverage = 0;
      dir = 0;
      live = 0;
      warn = msg;
      warnT = 1.8;
      env.sfx.penStop();
      env.sfx.back();
      env.haptic.warning();
    };

    const finish = () => {
      drawing = false;
      done = true;
      env.sfx.penStop();
      const c = center();
      const s = scoreOf(pts, c, Math.abs(coverage));
      R = s.R;
      env.sfx.reveal();
      env.finish({ score: s.score, detail: `${(s.rel * 100).toFixed(1)}% wobble` });
    };

    return {
      start() {
        env.hint('One loop around the dot');
      },
      update(dt) {
        t += dt;
        if (warnT > 0) warnT -= dt;
        if (done) revealT += dt;
        if (drawing && t - lastMoveT > 0.08) env.sfx.penLevel(0);
      },
      down(p) {
        if (done) return;
        const c = center();
        if (Math.hypot(p.x - c.x, p.y - c.y) < MIN_R) {
          warn = 'Start a bit further out!';
          warnT = 1.5;
          return;
        }
        drawing = true;
        pts = [p];
        coverage = 0;
        dir = 0;
        lastAng = Math.atan2(p.y - c.y, p.x - c.x);
        lastTickQuarter = 0;
        lastP = p;
        lastMoveT = t;
        env.sfx.penStart();
      },
      move(p) {
        if (!drawing || done) return;
        const c = center();
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < MIN_R * 0.6) return reset('Too close to the dot!');
        const prev = lastP!;
        const seg = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (seg < 1.5) return;
        const dtm = Math.max(0.004, t - lastMoveT);
        env.sfx.penLevel(seg / dtm);
        lastMoveT = t;
        lastP = p;
        pts.push(p);
        const a = Math.atan2(p.y - c.y, p.x - c.x);
        let da = a - lastAng;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        lastAng = a;
        if (dir === 0 && Math.abs(coverage + da) > 0.35) dir = Math.sign(coverage + da);
        if (dir !== 0 && Math.sign(da) === -dir && Math.abs(da) > 0.25) return reset('Keep going one way!');
        coverage += da;
        const q = Math.floor(Math.abs(coverage) / (Math.PI / 2));
        if (q > lastTickQuarter) {
          lastTickQuarter = q;
          env.haptic.tick();
        }
        if (Math.abs(coverage) > Math.PI / 2) live = scoreOf(pts, c, 2 * Math.PI).score;
        if (Math.abs(coverage) >= 2 * Math.PI) {
          const meanR = pts.reduce((sum, q) => sum + Math.hypot(q.x - c.x, q.y - c.y), 0) / pts.length;
          if (meanR < 60) reset('Bigger!');
          else finish();
        }
      },
      up() {
        if (!drawing || done) return;
        const c = center();
        const meanR = pts.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / Math.max(1, pts.length);
        if (Math.abs(coverage) >= Math.PI * 1.8 && meanR < 60) reset('Bigger!');
        else if (Math.abs(coverage) >= Math.PI * 1.8) finish();
        else reset(pts.length < 6 ? 'Draw a full loop around the dot' : 'Close the circle!');
      },
      draw(g) {
        const c = center();
        const maxR = Math.min(env.area.w, env.area.h) * 0.46;
        // guide halo
        g.save();
        g.strokeStyle = alpha(PAL.ink, 0.06);
        g.lineWidth = 2;
        g.setLineDash([3, 9]);
        g.beginPath();
        g.arc(c.x, c.y, maxR * 0.62, 0, Math.PI * 2);
        g.stroke();
        g.restore();

        // the reveal: ideal circle sweeping in
        if (done && R > 0) {
          const k = easeOutCubic(revealT / 0.7);
          g.save();
          g.lineWidth = 3;
          g.strokeStyle = PAL.ink;
          g.setLineDash([10, 8]);
          g.beginPath();
          g.arc(c.x, c.y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
          g.stroke();
          g.restore();
        }

        // the stroke, colored by local error
        if (pts.length > 1) {
          const Rnow = done ? R : pts.reduce((s, p) => s + Math.hypot(p.x - c.x, p.y - c.y), 0) / pts.length;
          g.save();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          // shadow
          g.strokeStyle = alpha(PAL.ink, 0.15);
          g.lineWidth = 11;
          g.beginPath();
          pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y + 3) : g.moveTo(p.x, p.y + 3)));
          g.stroke();
          g.lineWidth = 9;
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            const e = Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - Rnow) / Math.max(Rnow, 1);
            g.strokeStyle = pts.length > 12 ? errColor(e) : PAL.coral;
            g.beginPath();
            g.moveTo(pts[i - 1].x, pts[i - 1].y);
            g.lineTo(p.x, p.y);
            g.stroke();
          }
          g.restore();
        }

        // the dot
        const pulse = done ? 0 : Math.sin(t * 3) * 1.5;
        stickerCircle(g, c.x, c.y, 11 + pulse, PAL.ink, { lw: 0, drop: 3 });
        g.fillStyle = PAL.white;
        g.beginPath();
        g.arc(c.x - 3, c.y - 3, 2.6, 0, Math.PI * 2);
        g.fill();

        // live score while drawing
        if (drawing && Math.abs(coverage) > Math.PI / 2) {
          text(g, `${live.toFixed(1)}%`, c.x, c.y + 44, { size: 30, weight: 700, color: errColor((100 - live) / 250), outline: 3, drop: 3 });
        }
        if (done && R > 0) {
          const k = invLerp(0.55, 0.9, revealT);
          if (k > 0) {
            g.save();
            g.globalAlpha = k;
            dashed(g, c.x, c.y, c.x + R * Math.cos(-0.6), c.y + R * Math.sin(-0.6), PAL.inkSoft, 2, 5);
            g.restore();
          }
        }
        if (warnT > 0) {
          g.save();
          g.globalAlpha = clamp(warnT / 0.4, 0, 1);
          text(g, warn, c.x, Math.min(env.area.y + env.area.h - 30, c.y + maxR * 0.85), { size: 22, weight: 700, color: PAL.tomato, outline: 0 });
          g.restore();
        }
      },
      dispose() {
        env.sfx.penStop();
      },
    };
  },
};
