/**
 * Pen and paint for Rootlight. Everything that is drawn by hand (heroes, trees,
 * ruins, far hills) goes through this: a shape gets flat colour, one step of
 * shadow, a few hatches and specks, and a thick, slightly uneven ink line.
 *
 * Coordinates are world units with y up; whoever makes the canvas sets the scale.
 */
export type Pt = readonly [number, number];
export type Ctx = CanvasRenderingContext2D;

export const INK = '#2b1722';

export interface Style {
  /** Colour of the shadow side; none = flat. */
  shade?: string;
  /** Where the light side lies: the shadow keeps this much away from it. */
  dx?: number; dy?: number;
  /** Thickness of the line, 1 = normal, 0 = no line. */
  line?: number;
  /** 0 = straight cuts, 1 = round. */
  round?: number;
  /** Little dots of ink. */
  specks?: number;
  /** Short scratches. */
  hatch?: number;
  open?: boolean;
  /** How crooked, in units. */
  rough?: number;
}

/** Repeatable chance. */
export function rng(seed: number) {
  let s = (seed * 2654435761 + 12345) >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export class Pen {
  /** Width of a normal line. */
  w = 0.036;
  ink = INK;
  /** Pixels per unit for finished pieces; 0 = always draw everything anew. */
  res = 0;
  private n = 0;
  private pieces = new Map<string, HTMLCanvasElement>();
  constructor(public g: Ctx, public seed = 1) { g.lineJoin = 'miter'; g.miterLimit = 2.6; g.lineCap = 'round'; }

  /** Start counting shapes again, so that each keeps its own crooked corners. */
  begin(seed = this.seed) { this.seed = seed; this.n = 0; }

  /** Trace points; corners stay corners when `round` is 0. */
  trace(p: readonly Pt[], closed = true, round = 0.35, rough = 0.009) {
    const g = this.g, n = p.length, r = rng(this.seed * 131 + ++this.n * 17), q: number[] = [];
    for (let i = 0; i < n; i++) q.push(p[i][0] + (r() - 0.5) * 2 * rough, p[i][1] + (r() - 0.5) * 2 * rough);
    g.beginPath();
    if (!closed) {
      g.moveTo(q[0], q[1]);
      for (let i = 1; i < n - 1; i++) { const mx = (q[i * 2] + q[i * 2 + 2]) / 2, my = (q[i * 2 + 1] + q[i * 2 + 3]) / 2; g.quadraticCurveTo(q[i * 2], q[i * 2 + 1], mx, my); }
      g.lineTo(q[n * 2 - 2], q[n * 2 - 1]);
      return;
    }
    // Each corner is cut a little; `round` says how much.
    const k = Math.max(0.02, Math.min(0.5, round * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n, x = q[i * 2], y = q[i * 2 + 1];
      const x0 = x + (q[a * 2] - x) * k, y0 = y + (q[a * 2 + 1] - y) * k, x1 = x + (q[b * 2] - x) * k, y1 = y + (q[b * 2 + 1] - y) * k;
      if (i) g.lineTo(x0, y0); else g.moveTo(x0, y0);
      g.quadraticCurveTo(x, y, x1, y1);
    }
    g.closePath();
  }

  shape(p: readonly Pt[], fill: string, s: Style = {}) {
    const g = this.g, at = this.n, again = () => { this.n = at; this.trace(p, true, s.round, s.rough); }, line = s.line ?? 1;
    if (line > 0) {
      // Twice, the second time a bit lower: the line gets thick and thin.
      const w = this.w * line;
      g.lineJoin = (s.round ?? 0.35) > 0.6 ? 'round' : 'miter';
      g.strokeStyle = g.fillStyle = this.ink; g.lineWidth = w * 2;
      again(); g.stroke();
      g.save(); g.translate(w * 0.3, -w * 0.55); g.lineWidth = w * 1.8; again(); g.stroke(); g.restore();
    }
    again();
    g.fillStyle = s.shade ?? fill; g.fill();
    if (!s.shade && !s.specks && !s.hatch) return;
    g.save(); g.clip();
    if (s.shade) { g.translate(s.dx ?? 0.05, s.dy ?? 0.05); again(); g.fillStyle = fill; g.fill(); g.translate(-(s.dx ?? 0.05), -(s.dy ?? 0.05)); }
    if (s.specks || s.hatch) this.dirt(p, s.specks ?? 0, s.hatch ?? 0);
    g.restore();
  }

  /** Dots and scratches somewhere in the box around these points. */
  private dirt(p: readonly Pt[], specks: number, hatch: number) {
    const g = this.g, r = rng(this.seed * 77 + this.n * 31);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    g.fillStyle = g.strokeStyle = this.ink;
    for (let i = 0; i < specks; i++) { const s = this.w * (0.12 + r() * r() * 0.42); g.beginPath(); g.ellipse(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), s, s * (0.6 + r() * 0.6), r() * 3, 0, 7); g.fill(); }
    g.lineWidth = this.w * 0.42;
    for (let i = 0; i < hatch; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), l = this.w * (0.8 + r() * 1.8); g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.7, y + l * (0.5 + r() * 0.5)); g.stroke(); }
  }

  /** An arm, a leg, a branch: thick line through points, from r0 to r1. */
  limb(p: readonly Pt[], r0: number, r1: number, fill: string, s: Style = {}) { this.shape(tube(p, r0, r1), fill, { round: 0.7, rough: 0.003, ...s }); }

  oval(x: number, y: number, rx: number, ry: number, fill: string, s: Style = {}) {
    const p: Pt[] = [];
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; p.push([x + Math.cos(a) * rx, y + Math.sin(a) * ry]); }
    this.shape(p, fill, { round: 1, rough: Math.min(rx, ry) * 0.05, ...s });
  }

  /** One stroke of the brush: thin, thick, thin. */
  stroke(p: readonly Pt[], width: number, color = this.ink) {
    const n = p.length, out: Pt[] = [], back: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, w = width * 0.5 * (0.25 + 0.75 * Math.sin((i / (n - 1)) * Math.PI));
      out.push([p[i][0] - (dy / l) * w, p[i][1] + (dx / l) * w]); back.unshift([p[i][0] + (dy / l) * w, p[i][1] - (dx / l) * w]);
    }
    this.trace([...out, ...back], true, 0.8, 0); this.g.fillStyle = color; this.g.fill();
  }

  /** Flat colour without a line. */
  flat(p: readonly Pt[], fill: string, round = 0.4) { this.trace(p, true, round, 0); this.g.fillStyle = fill; this.g.fill(); }
  dot(x: number, y: number, r: number, fill: string, ry = r) { const g = this.g; g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, 7); g.fill(); }

  /** Draw in a turned and moved frame. */
  at(x: number, y: number, a: number, fn: () => void, sx = 1, sy = sx) { const g = this.g; g.save(); g.translate(x, y); g.rotate(a); if (sx !== 1 || sy !== 1) g.scale(sx, sy); fn(); g.restore(); }

  /**
   * Like `at`, for something that only moves and turns: it is drawn once, kept
   * under its name (`key` = everything it depends on) and from then on put down
   * like a paper cut-out. `box` = [left, bottom, right, top] around it.
   */
  piece(name: string, key: string, x: number, y: number, a: number, box: readonly [number, number, number, number], fn: () => void, sx = 1, sy = sx) {
    const keep = this.n, draw = () => { this.n = 0; for (const c of name) this.n = this.n * 5 + c.charCodeAt(0) % 97; fn(); this.n = keep; };
    if (!this.res) { this.at(x, y, a, draw, sx, sy); return; }
    const id = `${name} ${key}`, [x0, y0, x1, y1] = box; let c = this.pieces.get(id);
    if (!c) {
      if (this.pieces.size > 90) this.pieces.delete(this.pieces.keys().next().value!);
      c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0) * this.res); c.height = Math.ceil((y1 - y0) * this.res);
      const g = c.getContext('2d')!, was = this.g; g.miterLimit = was.miterLimit; g.lineCap = was.lineCap; g.setTransform(this.res, 0, 0, -this.res, -x0 * this.res, y1 * this.res);
      this.g = g; draw(); this.g = was;
    }
    // Used last = thrown away last.
    this.pieces.delete(id); this.pieces.set(id, c);
    const g = this.g; g.save(); g.translate(x, y); g.rotate(a); g.scale(sx, -sy); g.drawImage(c, x0, -y1, c.width / this.res, c.height / this.res); g.restore();
  }
}

/** Outline of a thick line through points. */
export function tube(p: readonly Pt[], r0: number, r1: number): Pt[] {
  const n = p.length, l: Pt[] = [], r: Pt[] = [];
  let dx = 1, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], x = b[0] - a[0], y = b[1] - a[1], d = Math.hypot(x, y);
    if (d > 1e-5) { dx = x / d; dy = y / d; }
    const w = r0 + ((r1 - r0) * i) / (n - 1), [px, py] = p[i];
    if (i === 0) { l.push([px - dx * w * 0.8, py - dy * w * 0.8]); }
    l.push([px - dy * w, py + dx * w]); r.unshift([px + dy * w, py - dx * w]);
    if (i === n - 1) l.push([px + dx * w * 0.8, py + dy * w * 0.8]);
  }
  return [...l, ...r];
}

/** Middle joint between a and b for bones of length l1 and l2; `side` says which way it bends. */
export function joint(a: Pt, b: Pt, l1: number, l2: number, side: number): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.max(0.02, Math.min(l1 + l2 - 0.002, Math.hypot(dx, dy))), k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), l = Math.hypot(dx, dy) || 1;
  return [a[0] + (dx / l) * k - (dy / l) * h * side, a[1] + (dy / l) * k + (dx / l) * h * side];
}

/** Edge with irregular teeth, for torn cloth and rough rock: from a to b, teeth to the right of the way. */
export function torn(a: Pt, b: Pt, n: number, deep: number, seed: number): Pt[] {
  const r = rng(seed), out: Pt[] = [], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  for (let i = 0; i <= n; i++) { const k = i / n, d = (i % 2 ? 1 : 0.15) * deep * (0.5 + r() * 0.7); out.push([a[0] + dx * k + (dy / l) * d, a[1] + dy * k - (dx / l) * d]); }
  return out;
}

/** Mix two "#rrggbb" colours. */
export function mix(a: string, b: string, k: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16), c = (i: number) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0');
  return `#${c(1)}${c(3)}${c(5)}`;
}
