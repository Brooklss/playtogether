/**
 * Where a held rival is, tick by tick, for each `ThrowStyle`. Only plain
 * arithmetic (no sin/cos), so every machine gets the same numbers.
 */
import type { ThrowStyle } from './types';

/** Rest of a throw's data; `MoveData.throw`. Ticks count from the start of the move. */
export interface ThrowData {
  style: ThrowStyle;
  /** The rival ends up on the other side of the thrower. */
  swap: boolean;
  release: number;
  /** Hits before the release (the knees). The last hit, at `release`, is the rest of the damage. */
  early: { at: number; dmg: number }[];
  /** Recovery after the grab's active ticks when it caught nobody. */
  whiff: number;
  /** Speed at the release: away from the thrower and up. */
  out: { vx: number; vy: number };
  /** They are let go by being driven into the floor. */
  floor: boolean;
}

/**
 * A grab at the end of a chain that goes on for as long as there are `slams` (Kiln's Fired Again): the rival is hauled in
 * and brought down again and again, each time harder. Ticks count from the start of the move; `MoveData.chain`.
 */
export interface ChainData {
  /** How far past the two bodies the chain reaches (m), and the ticks after the grab he stands open for if it catches nobody. */
  reach: number;
  whiff: number;
  slams: Slam[];
  /** With less than this share of his health left he does not leave out the slam marked `extra`. */
  under: number;
  /** Speed the last one sends them off with: away and up. */
  out: { vx: number; vy: number };
}
export interface Slam {
  at: number;
  /** Damage, and what it is instead when the extra one is in the row. Rising either way. */
  dmg: number;
  low: number;
  stop: number;
  /** Where they come down, in metres ahead of him (negative = behind), and how high they go on the way. */
  dx: number;
  high: number;
  /** Dragged there along the floor and only then hoisted. */
  drag?: boolean;
  extra?: boolean;
}

/** Smooth 0…1 as `p` runs from `a` to `b`. */
const ease = (p: number, a: number, b: number) => {
  const k = p <= a ? 0 : p >= b ? 1 : (p - a) / (b - a);
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * When a back throw swaps sides, the thrower turns round half-way through the
 * hold (the rival is right above them then). Suplex and spin do not turn: the
 * suplex drops the rival behind, the spin turns to face them on release.
 */
export const TURN_AT = 0.5;
export const turns = (s: ThrowStyle) => s === 'slam' || s === 'toss' || s === 'shoulder';

/**
 * The rival's place at `p` (0 = grabbed, 1 = released): `dx` metres in front
 * of the thrower along the way they face at that moment, feet at height `y`.
 * `gap` is the distance at which the two bodies stand chest to chest, `h` the
 * thrower's height.
 */
export function throwPose(t: ThrowData, p: number, gap: number, h: number, startup: number): { dx: number; y: number } {
  switch (t.style) {
    case 'slam':
      return { dx: p < TURN_AT ? mix(gap, 0, ease(p, 0.22, 0.5)) : mix(0, gap + 0.15, ease(p, 0.68, 1)), y: h * 0.95 * (ease(p, 0.22, 0.52) - ease(p, 0.72, 1)) };
    case 'toss':
      return { dx: p < TURN_AT ? mix(gap, 0, ease(p, 0.22, 0.5)) : mix(0, gap, ease(p, 0.5, 1)), y: 0.9 * ease(p, 0.22, 0.6) };
    case 'suplex':
      return { dx: gap * (1 - ease(p, 0.25, 0.65) - ease(p, 0.6, 1)), y: h * 0.7 * (ease(p, 0.22, 0.62) - ease(p, 0.68, 1)) };
    case 'shoulder':
      return { dx: p < TURN_AT ? mix(gap, 0, ease(p, 0.22, 0.42)) : mix(0, gap, ease(p, 0.78, 1)), y: mix(h * 0.72 * ease(p, 0.22, 0.42), 0.9, ease(p, 0.78, 1)) };
    case 'knees': {
      // Held by the neck; each knee lifts them a little.
      let y = 0;
      for (const e of t.early) y = Math.max(y, 0.16 - 0.08 * Math.abs(p - (e.at - startup) / (t.release - startup)) * (t.release - startup) / 2);
      return { dx: gap * 0.92, y };
    }
    case 'spin': {
      // Seen from the side: in front, behind, in front (and behind again when swapping sides).
      const n = t.swap ? 3 : 2;
      const from = 0.2, k = p <= from ? 0 : ((p - from) / (1 - from)) * n;
      const half = Math.min(n - 1, Math.floor(k));
      const e = ease(k - half, 0, 1);
      return { dx: gap * (half % 2 === 0 ? mix(1, -1, e) : mix(-1, 1, e)), y: 0.4 * ease(p, 0.2, 0.5) };
    }
  }
}

/** The rival's place on the chain at tick `t`; `from` is how far ahead of him they were caught, on tick `start`. */
export function chainPose(c: ChainData, t: number, start: number, from: number): { dx: number; y: number } {
  let k = 0;
  while (k < c.slams.length - 1 && t > c.slams[k].at) k++;
  const to = c.slams[k], was = k ? c.slams[k - 1] : null, x0 = was ? was.dx : from, t0 = was ? was.at + 4 : start;
  const u = t <= t0 ? 0 : t >= to.at ? 1 : (t - t0) / (to.at - t0);
  // Up at a haul, down like a stone.
  const v = to.drag ? Math.max(0, (u - 0.55) / 0.45) : u, y = v < 0.6 ? ease(v, 0, 0.6) : 1 - ((v - 0.6) / 0.4) * ((v - 0.6) / 0.4);
  return { dx: mix(x0, to.dx, to.drag ? ease(u, 0, 0.62) : ease(u, 0.15, 0.85)), y: to.high * y };
}
