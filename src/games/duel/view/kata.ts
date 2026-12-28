/**
 * Techniques: whole-body choreography for one move, for everything the clip
 * libraries have no clip of (kicks, knees, sweeps, blows in the air, work with
 * a long weapon).
 *
 * A technique is a row of steps. A step says where the body is, in the space
 * around the hero rather than joint by joint: how far the hips have turned and
 * which way they lean, the same for the chest, which foot stands where and
 * points where, and where the free leg's thigh and shin go. That is how a
 * kick is taught, and it is what the eye checks.
 *
 * Steps are laid over the move by `at`: 0…1 through the startup, 1 = the tick
 * it lands, 1…2 through the way home. Every joint runs through them on one
 * smooth curve of its own (it does not stop at a step unless the step is where
 * it turns back), arrives at the blow at speed, and stays there for the ticks
 * in which it is felt.
 */
import { Hand } from './hands';
import { flip } from './clips';
import type { AnimInfo } from './poses';
import { P, POSE_N, Rig, aimArm, aimChest, aimHips, aimLeg, aimShaft, armTo, likeness, standOn, type Dims, type Pose, type PoseSpec, type V3 } from './rig';

/** Standing on it: ball of the foot (to the left, ahead), where it points (+ = left), how far the heel is up (radians), and how high the whole foot is off the floor (m). */
export type Stand = readonly [left: number, ahead: number, turn: number, heel?: number, high?: number];
/** In the air: where thigh and shin point, how the foot is held (+ = toes away), which way the kneecap faces if the leg is straight. */
export interface Free { t: V3; s: V3; toe?: number; cap?: V3 }
/** Upper arm and forearm, seen from the chest: out to its own side, up, to the front. */
export type Arm = readonly [upper: V3, fore: V3];

export interface Step {
  at: number;
  /** Not more than this many ticks before the blow (or after it, past 1), however long the move is. */
  near?: number;
  /** Turn (+ = to the left), lean ahead, lean left; the place of the hips ahead of the hero's, and above standing height. */
  hips?: readonly [turn: number, ahead: number, left: number];
  /** Instead of `hips`: yaw, pitch and roll as they are (somersaults). */
  whirl?: readonly [yaw: number, pitch: number, roll: number];
  go?: readonly [ahead: number, up: number];
  chest?: readonly [turn: number, ahead: number, left: number];
  L?: Stand | Free; R?: Stand | Free;
  armL?: Arm; armR?: Arm;
  /** Or: where the fist is (to the left, above the floor, ahead), the elbow finding its own way. Stronger than `armL`, `armR`. */
  handL?: V3; handR?: V3;
  /** A long weapon points here (model space). */
  shaft?: V3;
  /** Joints by hand, on top of all that. */
  set?: PoseSpec;
  l?: Hand; r?: Hand;
  look?: number; lookX?: number;
  /** Comes to rest here. */
  stop?: boolean;
  /** Palms on the floor: left, ahead (the arm is stretched there). */
  palmL?: readonly [number, number]; palmR?: readonly [number, number];
  /** Drawn this far off the floor on top of the pose. */
  up?: number;
  /** The butt of a planted shaft: how firmly, and how far ahead of the hero (m). */
  butt?: readonly [firm: number, ahead: number];
  /** The simulation turns the hero round on this tick: the steps after this one are told from the new side. */
  turned?: number;
}

export interface Kata {
  /** Ticks. */
  t: Float32Array;
  p: Pose[];
  /** Where the way out of each step starts (the step itself, unless the hero was turned round there). */
  o: Pose[];
  /** Slopes of every joint on the way in to and out of each step. */
  a: Float32Array[]; b: Float32Array[];
  steps: Step[];
  /** Index of the blow. */
  hit: number;
  /** Whole turns made by the end of it. */
  whole: number;
  limb: number;
  /** How far the leg (or fist) that strikes may fold to stay outside a rival who is closer than it is long. */
  folds: boolean;
}
/** `whole`: turns made by the end; `folds`: see `Kata`. */
export interface Technique { steps: Step[]; limb: number; whole?: number; folds?: boolean }

const TAU = Math.PI * 2;
const isStand = (l: Stand | Free): l is Stand => Array.isArray(l);
const flipV = (v: V3): V3 => [-v[0], v[1], v[2]];
const flipLeg = (l: Stand | Free | undefined): Stand | Free | undefined => (!l ? l : isStand(l) ? [-l[0], l[1], -l[2], l[3], l[4]] : { ...l, t: flipV(l.t), s: flipV(l.s), cap: l.cap && flipV(l.cap) });
const flip3 = (v: readonly [number, number, number] | undefined, k: number) => v && ([-v[0], v[1], v[2] * k] as const);

/** The same technique with the other side. */
export function mirrored(steps: Step[]): Step[] {
  return steps.map((q) => ({
    ...q, hips: flip3(q.hips, -1), chest: flip3(q.chest, -1), whirl: q.whirl && [-q.whirl[0], q.whirl[1], -q.whirl[2]], L: flipLeg(q.R), R: flipLeg(q.L), armL: q.armR, armR: q.armL, handL: q.handR && flipV(q.handR), handR: q.handL && flipV(q.handL), l: q.r, r: q.l,
    palmL: q.palmR && [-q.palmR[0], q.palmR[1]], palmR: q.palmL && [-q.palmL[0], q.palmL[1]],
  }));
}

/** Work a technique out for one body and one move: `s` ticks to the blow, `act` more in which it can hit, `rec` to recover. */
export function buildKata(q: Technique, base: Pose, d: Dims, s: number, act: number, rec: number): Kata {
  const n = q.steps.length + 2, t = new Float32Array(n), p: Pose[] = [base];
  const from: Pose[] = [base];
  let hit = 0;
  const span = act + rec, rig = new Rig(d);
  for (let k = 0; k < q.steps.length; k++) {
    const e = q.steps[k], was = from[k], o = was.slice();
    if (e.set) for (const c in e.set) o[P[c as keyof typeof P]] = (e.set as Record<string, number>)[c];
    if (e.go) { o[P.px] = e.go[0]; o[P.py] = e.go[1]; }
    if (e.whirl) { o[P.yaw] = e.whirl[0]; o[P.tumble] = e.whirl[1]; o[P.roll] = e.whirl[2]; o[P.pelX] = o[P.pelY] = o[P.pelZ] = 0; }
    else if (e.hips) aimHips(o, ...e.hips);
    if (e.chest) aimChest(o, ...e.chest);
    for (let i = 0; i < 2; i++) {
      const l = i ? e.R : e.L, side = i as 0 | 1;
      if (!l) continue;
      if (isStand(l)) standOn(o, side, d, l[0], l[1], l[2], l[3] ?? 0, was, l[4] ?? 0);
      else { aimLeg(o, side, l.t, l.s, l.cap, was); o[i ? P.fR : P.fL] = l.toe ?? 0.3; o[i ? P.yR : P.yL] = o[i ? P.oR : P.oL] = 0; }
      const arm = i ? e.armR : e.armL;
      if (arm) { aimArm(o, side, arm[0], arm[1], was); collar(o, side, arm); }
    }
    for (let i = 0; i < 2; i++) { const arm = i ? e.armR : e.armL; if (arm && !(i ? e.R : e.L)) { aimArm(o, i as 0 | 1, arm[0], arm[1], was); collar(o, i as 0 | 1, arm); } }
    if (e.shaft) aimShaft(o, e.shaft, was);
    for (let i = 0; i < 2; i++) { const at = i ? e.handR : e.handL; if (at) { const arm = armTo(rig, o, i as 0 | 1, at); aimArm(o, i as 0 | 1, arm[0], arm[1], was); collar(o, i as 0 | 1, arm); } }
    p.push(o);
    if (e.turned !== undefined) { const q2 = o.slice(); flip(q2); q2[P.spW] = -q2[P.spW]; q2[P.yaw] += Math.PI; for (let c = 0; c < POSE_N; c++) if (WHOLE[c]) q2[c] -= TAU * Math.round(q2[c] / TAU); from.push(q2); } else from.push(o);
    t[k + 1] = e.at <= 1 ? Math.max(e.at * s, e.near === undefined ? 0 : s - e.near) : s + Math.min((e.at - 1) * span, e.near ?? 1e9);
    if (e.at === 1) hit = k + 1;
  }
  const end = base.slice(), whole = q.whole ?? 0, last = p[n - 2];
  end[P.yaw] += whole * TAU; likeness(end, last);
  for (const c of [P.tumble, P.roll, P.spW, P.spP] as const) end[c] += TAU * Math.round((last[c] - end[c]) / TAU);
  p.push(end); from.push(end); t[n - 1] = s + span;
  for (let k = 1; k < n; k++) if (t[k] <= t[k - 1]) t[k] = t[k - 1] + 0.5;
  const a: Float32Array[] = [], b: Float32Array[] = [];
  for (let k = 0; k < n; k++) {
    const A = new Float32Array(POSE_N), B = new Float32Array(POSE_N);
    if (k > 0 && k < n - 1) for (let i = 0; i < POSE_N; i++) {
      const x = (p[k][i] - from[k - 1][i]) / (t[k] - t[k - 1]), y = (p[k + 1][i] - from[k][i]) / (t[k + 1] - t[k]);
      if (k === hit) { A[i] = x * 1.35; B[i] = 0; } else if (!q.steps[k - 1].stop && q.steps[k - 1].turned === undefined && x * y > 0) A[i] = B[i] = (2 * x * y) / (x + y);
    }
    a.push(A); b.push(B);
  }
  return { t, p, o: from, a, b, steps: q.steps, hit, whole, limb: q.limb, folds: q.folds ?? true };
}

/** The collar bone goes with the arm. */
function collar(o: Pose, i: 0 | 1, a: Arm) {
  const l = Math.hypot(...a[0]) || 1, up = a[0][1] / l, ahead = a[0][2] / l, f = a[1], m = Math.hypot(...f) || 1, long = Math.max(0, (f[0] * a[0][0] + f[1] * a[0][1] + f[2] * a[0][2]) / (l * m));
  o[i ? P.cRy : P.cLy] = ahead > 0 ? 0.32 * ahead * long : 0.22 * ahead; o[i ? P.cRz : P.cLz] = 0.3 * Math.max(0, up + 0.1);
}

/** Ticks each joint runs ahead (-) of the move: hips first, then the trunk; what strikes is on the beat. */
const EARLY = (() => {
  const e = new Float32Array(POSE_N), set = (v: number, ...k: number[]) => { for (const i of k) e[i] = v; };
  set(0.9, P.px, P.py, P.yaw, P.tumble, P.roll, P.pelX, P.pelY, P.pelZ); set(0.6, P.spX, P.spY, P.spZ); set(0.3, P.chX, P.chY, P.chZ);
  set(0.5, P.tLx, P.tLy, P.tLz, P.tRx, P.tRy, P.tRz);
  return e;
})();

/** Joints that may have gone round more than once. */
const WHOLE = (() => { const w = new Uint8Array(POSE_N); w[P.yaw] = w[P.tumble] = w[P.roll] = w[P.spP] = w[P.spW] = 1; return w; })();

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** What a technique tells the hands and feet besides the pose. */
export function playKata(out: Pose, K: Kata, from: Pose, tick: number, info: AnimInfo) {
  // the springs answer a little late, so look that far ahead
  let t = tick + 1.3;
  const { t: T, p, o, a, b } = K, n = T.length;
  for (let k = 1; k < n - 1; k++) { const at = K.steps[k - 1].turned; if (at !== undefined) t = tick < at ? Math.min(t, T[k] - 0.01) : Math.max(t, T[k]); }
  likeness(from, p[1]);
  let k0 = 0;
  const turns = K.steps.findIndex((q) => q.turned !== undefined);
  while (k0 < n - 2 && t >= T[k0 + 1]) k0++;
  for (let i = 0; i < POSE_N; i++) {
    // nothing runs ahead out of the blow: there the whole body is held together
    const x = t < T[K.hit] && turns < 0 ? Math.min(T[K.hit], t + EARLY[i] * Math.min(1, T[K.hit] / 9)) : t;
    let k = k0; while (k < n - 2 && x >= T[k + 1]) k++;
    const h = T[k + 1] - T[k], u = Math.min(1, Math.max(0, (x - T[k]) / h)), u2 = u * u, u3 = u2 * u;
    const B = p[k + 1][i], A = k ? o[k][i] : WHOLE[i] ? from[i] + TAU * Math.round((B - from[i]) / TAU) : from[i];
    out[i] = A * (2 * u3 - 3 * u2 + 1) + b[k][i] * h * (u3 - 2 * u2 + u) + B * (3 * u2 - 2 * u3) + a[k + 1][i] * h * (u3 - u2);
  }
  // ---- what goes with it
  const A = k0 ? K.steps[k0 - 1] : undefined, B = K.steps[k0], u = Math.min(1, Math.max(0, (t - T[k0]) / (T[k0 + 1] - T[k0]))), N = u > 0.4 && B ? B : A;
  const legs = (q: Step | undefined) => !q || (!!q.L && isStand(q.L) && !(q.L[4]! > 0.03)) || (!!q.R && isStand(q.R) && !(q.R[4]! > 0.03));
  info.planted = legs(A) && (u < 0.55 || legs(B));
  if (!legs(A) && legs(B)) info.planted = u > 0.8;
  if (N?.l !== undefined) info.handL = N.l;
  if (N?.r !== undefined) info.handR = N.r;
  const of = (q: Step | undefined, v: 'look' | 'lookX' | 'up', no: number) => q?.[v] ?? no, w = ease(u);
  info.look = of(A, 'look', 0.85) * (1 - w) + of(B, 'look', 0.85) * w;
  info.lookX = of(A, 'lookX', 0) * (1 - w) + of(B, 'lookX', 0) * w;
  info.up = of(A, 'up', 0) * (1 - w) + of(B, 'up', 0) * w;
  for (let i = 0; i < 2; i++) {
    const x = i ? A?.palmR : A?.palmL, y = i ? B?.palmR : B?.palmL, g = info.palm[i];
    g.w = (x ? 1 - w : 0) + (y ? w : 0);
    if (x || y) { const c = x ?? y!, e = y ?? x!; g.x = c[0] + (e[0] - c[0]) * w; g.z = c[1] + (e[1] - c[1]) * w; }
  }
  const x = A?.butt, y = B?.butt;
  if (x || y) { info.plantW = (x ? x[0] * (1 - w) : 0) + (y ? y[0] * w : 0); info.plantZ = x && y ? x[1] + (y[1] - x[1]) * w : (x ?? y)![1]; }
  info.own = 1;
  info.limb = K.limb;
}
