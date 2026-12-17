// Shared juice: particles, confetti, floating labels, screen shake, flashes. The session updates and draws fx on top
// of the running challenge every frame, so challenges just fire and forget.

import { FONT, PAL, alpha, clamp, easeOutBack, easeOutCubic } from './draw.ts';

type Kind = 'dot' | 'confetti' | 'star' | 'puff' | 'crumb' | 'drop' | 'heart';

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  life: number;
  max: number;
  size: number;
  color: string;
  rot: number;
  vr: number;
}

interface Label {
  text: string;
  x: number;
  y: number;
  color: string;
  size: number;
  life: number;
  max: number;
}

interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  color: string;
  life: number;
  max: number;
  lw: number;
}

export interface BurstOpts {
  n?: number;
  colors?: string[];
  speed?: number;
  kind?: Kind;
  gravity?: number;
  size?: number;
  life?: number;
  /** Emission direction in radians and spread; default full circle. */
  dir?: number;
  spread?: number;
}

const CONFETTI = [PAL.coral, PAL.sun, PAL.mint, PAL.sky, PAL.violet, PAL.pink, PAL.tangerine, PAL.lime];

export class Fx {
  private ps: Particle[] = [];
  private labels: Label[] = [];
  private rings: Ring[] = [];
  private shakeAmt = 0;
  private flashA = 0;
  private flashColor = '#fff';
  /** Current shake offset; the session translates the whole scene by it. */
  sx = 0;
  sy = 0;
  w = 400;
  h = 800;

  burst(x: number, y: number, o: BurstOpts = {}) {
    const n = o.n ?? 16;
    const colors = o.colors ?? CONFETTI;
    const speed = o.speed ?? 260;
    const kind = o.kind ?? 'dot';
    for (let i = 0; i < n; i++) {
      const a = o.dir !== undefined ? o.dir + (Math.random() - 0.5) * (o.spread ?? 1) : Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.75);
      const life = (o.life ?? 0.9) * (0.7 + Math.random() * 0.6);
      this.ps.push({
        kind,
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        g: o.gravity ?? (kind === 'puff' ? -30 : kind === 'star' ? 120 : 700),
        drag: kind === 'puff' ? 3.5 : kind === 'confetti' ? 1.6 : 1.2,
        life,
        max: life,
        size: (o.size ?? 6) * (0.7 + Math.random() * 0.6),
        color: colors[(Math.random() * colors.length) | 0],
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 14,
      });
    }
    if (this.ps.length > 700) this.ps.splice(0, this.ps.length - 700);
  }

  /** Confetti cannons from both bottom corners. */
  confetti(amount = 1) {
    const n = Math.round(70 * amount);
    for (const side of [-1, 1]) {
      const x = side < 0 ? -10 : this.w + 10;
      this.burst(x, this.h * 0.78, {
        n,
        kind: 'confetti',
        speed: 1100,
        dir: side < 0 ? -Math.PI * 0.32 : -Math.PI * 0.68,
        spread: 0.7,
        gravity: 900,
        size: 8,
        life: 2.6,
      });
    }
  }

  /** Star sparkle storm (≥ 99). */
  sparkle(x: number, y: number, n = 40) {
    this.burst(x, y, { n, kind: 'star', colors: [PAL.sun, '#fff', PAL.sky, PAL.pink], speed: 520, gravity: 160, size: 9, life: 1.5 });
  }

  label(x: number, y: number, text: string, color: string = PAL.ink, size = 22, life = 1.1) {
    this.labels.push({ text, x, y, color, size, life, max: life });
  }

  ring(x: number, y: number, color: string = PAL.ink, r0 = 6, r1 = 60, life = 0.5, lw = 4) {
    this.rings.push({ x, y, r0, r1, color, life, max: life, lw });
  }

  shake(amount: number) {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  flash(color = '#fff', a = 0.6) {
    this.flashColor = color;
    this.flashA = Math.max(this.flashA, a);
  }

  clear() {
    this.ps.length = 0;
    this.labels.length = 0;
    this.rings.length = 0;
    this.shakeAmt = 0;
    this.flashA = 0;
  }

  update(dt: number) {
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.ps.splice(i, 1);
        continue;
      }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy = p.vy * d + p.g * dt;
      if (p.kind === 'confetti') p.vx += Math.sin(p.rot * 1.3) * 60 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.life -= dt;
      l.y -= 40 * dt;
      if (l.life <= 0) this.labels.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 40 - this.shakeAmt * dt * 6);
    this.sx = (Math.random() - 0.5) * 2 * this.shakeAmt;
    this.sy = (Math.random() - 0.5) * 2 * this.shakeAmt;
    this.flashA = Math.max(0, this.flashA - dt * 2.5);
  }

  draw(g: CanvasRenderingContext2D) {
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      g.save();
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.color;
      g.lineWidth = r.lw * (1 - k * 0.6);
      g.beginPath();
      g.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * easeOutCubic(k), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    for (const p of this.ps) {
      const a = clamp(p.life / (p.max * 0.35), 0, 1);
      g.save();
      g.globalAlpha = a;
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      switch (p.kind) {
        case 'confetti':
          g.scale(1, Math.cos(p.rot * 2.2));
          g.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
          break;
        case 'star':
          star(g, 0, 0, p.size * (0.5 + a * 0.5), p.size * 0.42 * (0.5 + a * 0.5));
          g.fill();
          break;
        case 'puff': {
          const k = 1 - p.life / p.max;
          g.globalAlpha = a * 0.55;
          g.beginPath();
          g.arc(0, 0, p.size * (1 + k * 1.8), 0, Math.PI * 2);
          g.fill();
          break;
        }
        case 'crumb':
          g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
          break;
        case 'drop':
          g.beginPath();
          g.ellipse(0, 0, p.size * 0.5, p.size * 0.8, 0, 0, Math.PI * 2);
          g.fill();
          break;
        case 'heart':
          heart(g, 0, 0, p.size);
          g.fill();
          break;
        default:
          g.beginPath();
          g.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          g.fill();
      }
      g.restore();
    }
    for (const l of this.labels) {
      const k = 1 - l.life / l.max;
      const s = easeOutBack(Math.min(1, k * 5));
      g.save();
      g.globalAlpha = clamp(l.life / (l.max * 0.3), 0, 1);
      g.translate(l.x, l.y);
      g.scale(s, s);
      g.font = `700 ${l.size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 6;
      g.strokeStyle = PAL.ink;
      g.strokeText(l.text, 0, 0);
      g.fillStyle = l.color;
      g.fillText(l.text, 0, 0);
      g.restore();
    }
    if (this.flashA > 0.01) {
      g.save();
      g.fillStyle = alpha(this.flashColor.startsWith('#') ? this.flashColor : '#ffffff', this.flashA);
      g.fillRect(-50, -50, this.w + 100, this.h + 100);
      g.restore();
    }
  }
}

export function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, r2: number, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 ? r2 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath();
}

export function heart(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.beginPath();
  g.moveTo(x, y + s * 0.35);
  g.bezierCurveTo(x - s * 0.9, y - s * 0.25, x - s * 0.45, y - s * 0.95, x, y - s * 0.4);
  g.bezierCurveTo(x + s * 0.45, y - s * 0.95, x + s * 0.9, y - s * 0.25, x, y + s * 0.35);
  g.closePath();
}
