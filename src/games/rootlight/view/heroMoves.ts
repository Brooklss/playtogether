/**
 * How the heroes hold their bodies: for everything they can do, where feet,
 * hands, hips and weapon want to be. No springs and no drawing here; heroes.ts
 * lets the joints chase these goals and heroArt.ts draws the result.
 *
 * All places are seen from a figure that looks right, feet at 0,0.
 */
import type { HeroLook } from './heroes';

export interface Body { leg: number; hip: number; arm: number; a: number; b: number; lift: number; stance: number; bob: number }
/** Length of a leg, height of hip and shoulder, reach of a step forwards and back, how high feet go, share of a step on the ground. */
export const BODY: [Body, Body] = [
  { leg: 0.45, hip: 0.43, arm: 0.8, a: 0.34, b: 0.36, lift: 0.27, stance: 0.27, bob: 0.05 },
  { leg: 0.74, hip: 0.71, arm: 1.16, a: 0.46, b: 0.54, lift: 0.4, stance: 0.31, bob: 0.055 },
];

export interface Goal {
  foot: [number, number, number][]; hand: [number, number][]; hipX: number; hipY: number; lean: number; nod: number; twist: number;
  /** Angle of the sword; null = let it swing. */
  arm: number;
  /** How quickly the joints follow: 1/s. */
  legs: number; arms: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const soft = (k: number) => { const q = clamp(k, 0, 1); return q * q * (3 - 2 * q); };
/** Quick start, gentle end. */
const out = (k: number) => 1 - (1 - clamp(k, 0, 1)) ** 3;

/** Smooth way through key places: [time, x, y, angle]. */
function through(keys: number[][], t: number): [number, number, number] {
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const p1 = keys[i], p2 = keys[i + 1], p0 = keys[Math.max(0, i - 1)], p3 = keys[Math.min(keys.length - 1, i + 2)], k = clamp((t - p1[0]) / (p2[0] - p1[0]), 0, 1);
  const at = (c: number) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * k + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * k * k + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * k * k * k);
  return [at(1), Math.max(0, at(2)), at(3)];
}

/** Gait for a speed: how far feet reach, how long they stay down. */
export function gait(b: Body, speed: number) {
  const run = soft((speed - 2.2) / 4), some = Math.min(1, speed / 2);
  return { run, a: b.a * lerp(0.62, 1, run) * some, b: b.b * lerp(0.62, 1, run) * some, lift: b.lift * lerp(0.32, 1, run) * some, st: lerp(0.58, b.stance, run) };
}
/** Way covered by a whole cycle (two steps), so that feet on the ground don't slide. */
export const stride = (b: Body, speed: number) => { const g = gait(b, speed); return Math.max(0.5, (g.a + g.b) / g.st); };

/** One foot in the cycle, p = 0..1, 0 = heel touches the ground in front. */
function step(g: ReturnType<typeof gait>, p: number): [number, number, number] {
  if (p < g.st) {
    const k = p / g.st, up = Math.max(0, (k - 0.62) / 0.38);
    return [lerp(g.a, -g.b, k), up * 0.06 * g.run, k < 0.2 ? 0.34 * g.run * (1 - k / 0.2) : -0.6 * up * lerp(0.5, 1, g.run)];
  }
  return through([[0, -g.b, 0.06 * g.run, -0.6 * lerp(0.5, 1, g.run)], [0.2, -g.b * 1.02, g.lift * 0.85, -1.35 * g.run - 0.4], [0.48, -g.b * 0.12, g.lift, -1.0 * g.run - 0.2], [0.78, g.a * 1.06, g.lift * 0.62, -0.05], [1, g.a, 0, 0.34 * g.run]], (p - g.st) / (1 - g.st));
}

/** `phase` counts whole cycles, `t` seconds, `rest` seconds of standing still, `land` 1 → 0 after a landing. */
export function pose(id: number, s: HeroLook, phase: number, t: number, rest: number, land: number): Goal {
  const B = id === 0, b = BODY[id], f = s.face, fvx = s.vx * f, speed = Math.abs(s.vx), A = b.arm;
  const o: Goal = { foot: [[-0.13, 0, 0], [0.13, 0, 0]], hand: [[0, 0], [0, 0]], hipX: 0, hipY: b.hip, lean: 0, nod: 0, twist: 0, arm: -2.5, legs: 18, arms: 16 };
  const put = (i: number, x: number, y: number) => { o.hand[i] = [x, y]; }, feet = (x0: number, y0: number, a0: number, x1: number, y1: number, a1: number) => { o.foot = [[x0, y0, a0], [x1, y1, a1]]; };
  const cyc = (v: number) => v - Math.floor(v);

  if (s.climb) {
    const q = Math.sin(phase * Math.PI * 2), k = B ? 0.1 : 0.17;
    feet(0.1, 0.12 + q * k, 0.3, 0.14, 0.12 - q * k, 0.3); put(0, 0.2, A + 0.16 - q * k); put(1, 0.22, A + 0.16 + q * k);
    o.hipX = -0.04; o.twist = q * 0.04; o.nod = 0.15;
  } else if (s.wall) {
    feet(0.22, 0.02, 1.0, 0.25, 0.26, 1.2); put(0, 0.32, A + 0.02); put(1, 0.36, A + 0.27); o.lean = -0.12; o.hipX = -0.05; o.nod = -0.2; o.legs = o.arms = 30;
  } else if (s.swim) {
    const q = phase * Math.PI * 2;
    feet(-0.3 + Math.sin(q) * 0.1, 0.12 + Math.sin(q) * 0.16, -0.9, -0.28 - Math.sin(q) * 0.1, 0.12 - Math.sin(q) * 0.16, -0.9);
    put(0, 0.36 * Math.cos(q * 0.5), A + 0.02 + Math.sin(q * 0.5) * 0.26); put(1, 0.36 * Math.cos(q * 0.5 + Math.PI), A + 0.02 + Math.sin(q * 0.5 + Math.PI) * 0.26); o.lean = clamp(fvx * 0.15, -1.15, 1.15); o.nod = -o.lean * 0.4;
  } else if (s.hook) {
    const dx = (s.hook.x - s.x) * f, dy = s.hook.y - s.y - 0.7, l = Math.hypot(dx, dy) || 1, sw = clamp(fvx * 0.05, -0.5, 0.5);
    for (const i of [0, 1]) put(i, (dx / l) * 0.42, A + (dy / l) * 0.42 - i * 0.1);
    feet(-sw * 0.7 - 0.12, 0.04 + Math.abs(sw) * 0.2, -0.5, -sw * 0.4 + 0.12, 0.1 + Math.abs(sw) * 0.35, -0.3); o.lean = clamp((dx / l) * 0.5 + sw * 0.3, -0.6, 0.6); o.arms = 34;
  } else if (s.zip) {
    feet(-0.42, 0.14, -0.9, -0.26, 0.26, -0.7); put(0, -0.32, A - 0.2); put(1, 0.12, A + 0.5); o.lean = -0.5; o.nod = 0.35; o.arm = -2.3; o.arms = 34;
  } else if (s.dash) {
    const up = clamp(s.vy / 24, -1, 1);
    feet(-0.62, 0.3 - up * 0.25, -1.3, -0.42, 0.5 - up * 0.2, -1.2); put(0, -0.36, A - 0.3 - up * 0.1); put(1, 0.4, A - 0.22 + up * 0.3); o.lean = 1.0 - up * 0.7; o.hipY += 0.06; o.nod = -0.45 + up * 0.2; o.arm = Math.PI + 0.12 + up * 1.1; o.legs = o.arms = 45;
  } else if (s.ground && s.push) {
    const g = gait(b, speed + 1), p = [cyc(phase), cyc(phase + 0.5)]; o.foot = p.map((q) => { const v = step(g, q); return [v[0] - 0.14, v[1], v[2]]; }); for (const i of [0, 1]) put(i, 0.4, A - 0.02 + i * 0.07); o.lean = 0.42; o.hipY -= 0.05; o.legs = 40; o.nod = -0.1;
  } else if (s.ground && fvx < -2.2) {
    // Turning round at speed: heels in the ground.
    feet(-0.1, 0.02, -0.5, 0.46, 0, 0.3); put(0, -0.34, A - 0.08); put(1, 0.36, A + 0.1); o.lean = -0.34; o.hipY -= B ? 0.05 : 0.1; o.hipX = -0.06; o.nod = 0.2; o.arm = -2.75; o.legs = o.arms = 30;
  } else if (s.ground && speed > 0.5) {
    const g = gait(b, speed), p0 = cyc(phase), p1 = cyc(phase + 0.5), c = Math.cos(p0 * Math.PI * 2 - 0.25);
    o.foot = [step(g, p0), step(g, p1)];
    o.hipY += -0.045 * g.run - Math.cos(4 * Math.PI * (p0 - g.st * 0.42)) * b.bob * lerp(0.35, 1, g.run);
    o.lean = lerp(0.04, 0.27, g.run) + clamp(speed * 0.006, 0, 0.1) + Math.cos(4 * Math.PI * p0) * 0.025 * g.run; o.nod = -o.lean * 0.45; o.twist = -c * 0.055 * g.run;
    const swing = (k: number): [number, number] => [k * (B ? 0.27 : 0.34) * lerp(0.4, 1, g.run) + 0.04, A - lerp(0.36, 0.22, g.run) + Math.abs(k) * 0.06 + (k > 0 ? k * 0.14 * g.run : 0)];
    o.hand = [swing(-c), swing(c)];
    if (!B) { put(0, -0.22 - c * 0.07, A - 0.36 + Math.sin(p0 * 4 * Math.PI) * 0.02); o.arm = lerp(-2.6, -2.98, g.run) + Math.sin(p0 * 4 * Math.PI) * 0.06; }
    o.legs = 55; o.arms = 30;
  } else if (s.ground) {
    // Standing: weight on one leg, breathing; Filo rests the blade on his shoulder after a while.
    const br = Math.sin(t * 2.2 + id);
    o.hipY += br * 0.008 - 0.012; o.lean = B ? 0 : -0.03; o.twist = br * 0.006;
    if (B) { feet(-0.13, 0, 0, 0.13, 0, 0); put(0, -0.25, A - 0.36 + br * 0.012); put(1, 0.26, A - 0.35 + br * 0.012); if (rest > 4) { const w = soft((rest - 4) * 2) * soft((8.2 - (rest % 9)) * 2); put(1, lerp(0.26, 0.2, w), lerp(A - 0.35, A + 0.3 + Math.sin(t * 9) * 0.02, w)); o.nod = -0.12 * w; } } else {
      feet(-0.15, 0, 0, 0.15, 0, 0); const w = s.armed ? 0 : soft((rest - 0.9) * 2.2);
      put(0, lerp(-0.22, 0.13, w), lerp(A - 0.42, A - 0.2 + br * 0.01, w)); put(1, lerp(0.24, -0.1, w), lerp(A - 0.4, A - 0.42, w)); o.arm = lerp(-2.5, -3.66 + br * 0.015, w); o.arms = 12;
    }
    if (s.armed) {
      feet(B ? -0.2 : -0.27, 0, 0, B ? 0.2 : 0.27, 0, 0); o.hipY -= B ? 0.03 : 0.07; o.lean = 0.1; o.nod = -0.05;
      if (!B) { put(0, 0.17, A - 0.34 + br * 0.015); put(1, 0.3, A - 0.3 + br * 0.015); o.arm = 0.86 + br * 0.03; o.arms = 20; }
    }
  } else {
    // In the air: long on the way up, knees high at the top, arms up on the way down.
    const u = clamp(s.vy / 13, -1, 1), up = Math.max(0, u), dn = Math.max(0, -u), top = 1 - Math.abs(u), L = b.leg;
    feet(-0.16 * up - 0.14 * top - L * 0.3 * dn, L * (-0.04 * up + 0.3 * top + 0.12 * dn) + 0.02, -0.75 * up - 0.3 * top + 0.15 * dn, 0.1 * up + 0.2 * top + L * 0.28 * dn, L * (0.44 * up + 0.4 * top + 0.02 * dn), -0.25 * up + 0.25 * dn);
    put(0, -0.3 * up - 0.3 * top - 0.34 * dn, A - 0.3 * up - 0.12 * top + 0.16 * dn); put(1, 0.26 * up + 0.32 * top + 0.36 * dn, A + 0.24 * up - 0.02 * top + 0.22 * dn);
    o.lean = clamp(fvx * 0.022, -0.2, 0.24) + 0.06 * up - 0.04 * dn; o.nod = -0.15 * up + 0.16 * dn; o.arm = -2.55 - s.vy * 0.03; o.legs = 15;
    if (s.glide) { put(0, -0.24, A + 0.36); put(1, 0.26, A + 0.36); const w = Math.sin(t * 5) * 0.05; feet(-0.16 + w, 0.05, -0.6, 0.06 + w, 0.1, -0.5); o.lean = clamp(fvx * 0.03, -0.25, 0.25); }
  }
  if (land > 0.02 && s.ground) { const q = land * land; o.hipY -= q * b.leg * (speed > 3 ? 0.2 : 0.42); if (speed < 3) { o.foot[0][0] -= q * 0.08; o.foot[1][0] += q * 0.1; o.lean += q * 0.22; o.hand[0][0] -= q * 0.12; o.hand[1][1] -= q * 0.1; } }

  // Bow: the string hand goes to the cheek, the other one points.
  if (B && s.draw >= 0 && !s.climb) {
    const c = Math.cos(s.aim), n = Math.sin(s.aim), back = 0.4 - 0.6 * s.draw;
    put(1, 0.05 + c * 0.42, A - 0.02 + n * 0.42); put(0, 0.05 + c * back, A - 0.02 + n * back + 0.03 * s.draw);
    if (s.ground && speed < 0.5) feet(-0.25, 0, 0, 0.25, 0, 0);
    o.lean = -0.1 - n * 0.16; o.nod = 0.1 + n * 0.4; o.hipY -= s.ground ? 0.04 : 0; o.twist = 0.05; o.arms = 36;
  } else if (B && s.armed && s.ground) put(1, 0.32, A - 0.2);

  if (s.act && !B) cut(o, s, b, A);
  return o;
}

/** Whole body into every cut: [lean from, to, hip forwards, hip down, back foot, front foot]. */
const SWING: Record<number, number[]> = { 1: [-0.16, 0.36, 0.13, 0.12, -0.42, 0.46], 2: [0.34, -0.02, 0.1, 0.09, -0.36, 0.44], 3: [-0.34, 0.56, 0.2, 0.18, -0.52, 0.56], 4: [0.16, -0.22, 0.03, 0.02, -0.24, 0.26], 6: [-0.26, 0.46, 0.14, 0.14, -0.48, 0.5] };
/** Every cut goes from one angle to another. */
export const CUT: [number, number][] = [[0, 0], [2.35, -1.05], [-1.75, 1.85], [2.95, -1.4], [-0.45, 2.8], [0.25, -1.65], [2.6, -0.5]];
/** How far a cut is, 0..1: a tiny moment of drawing back, then all at once. */
export const cutAt = (act: number, k: number) => (act === 5 ? out(k * 5) : k < 0.07 ? 0 : out((k - 0.07) / 0.36));

function cut(o: Goal, s: HeroLook, b: Body, A: number) {
  const e = cutAt(s.act, s.actT), [a0, a1] = CUT[s.act], a = lerp(a0, a1, e), back = soft((s.actT - 0.62) / 0.38);
  o.arm = a; o.arms = 60; o.legs = 34;
  if (s.act === 5) {
    // Both hands on the grip, knees up, blade straight down.
    o.hand = [[0.12, A - 0.12], [0.18, A - 0.04]]; o.foot = [[-0.24, 0.42, -0.7], [0.06, 0.5, -0.4]]; o.lean = 0.12; o.nod = 0.25; o.hipY += 0.04; return;
  }
  const m = SWING[s.act], reach = 0.36 + 0.12 * Math.sin(Math.min(1, e) * Math.PI);
  o.hand[0] = [0.06 + Math.cos(a) * reach, A - 0.06 + Math.sin(a) * reach];
  o.hand[1] = s.act === 3 || s.act === 6 ? [o.hand[0][0] - Math.cos(a) * 0.1, o.hand[0][1] - Math.sin(a) * 0.1] : [-0.3 + e * -0.04, A - 0.2 + e * 0.12];
  o.lean = lerp(lerp(m[0], m[1], e), o.lean, back); o.nod = -o.lean * 0.4; o.twist = lerp(-0.07, 0.07, e) * (1 - back);
  if (s.ground) { o.foot = [[lerp(-0.12, m[4], e), 0, -0.35 * e], [lerp(0.12, m[5], e), 0, 0]]; o.hipX = m[2] * e * (1 - back); o.hipY = b.hip - m[3] * e * (1 - back * 0.6); }
}
