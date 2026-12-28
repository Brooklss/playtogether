/**
 * Which authored clip gives which moment of the fight its body.
 *
 * The heroes' own poses (poses.ts, strikes.ts and the rest) say who they are:
 * the stance, the guard, what the arms do in a move. The clips say how a
 * trained body does it: how the hips load and turn, how far the legs go down
 * into a lunge, how a step carries a blow, how somebody falls. So a move takes
 * its hips and legs (`lo`) from one clip, and trunk and arms (`up`) from the
 * same clip, another one, or its own pose.
 *
 * Time belongs to the simulation. A blow in a clip has a point where it is
 * loaded (`k`) and one where it lands (`h`, where the hand is fastest and
 * furthest); `warp` lays them over the move so that `h` falls on the first
 * tick that can hit, whatever the startup, and the way home fills the recovery.
 */
import type { FighterId, GuestId, MoveKey } from '../config/fighters';
import type { AnimId, MoveSlot } from '../sim/types';
import { add as mixAdd, flip, mix, sample, type ClipSet } from './clips';
import type { FinaleKey } from './finaleplan';
import type { AnimInfo } from './poses';
import { P, POSE_N, Part, legFK, legReach, type Dims, type Pose } from './rig';
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

/** A blow in a clip, in its frames (30 a second): first useful frame, loaded, landing, end of the follow-through, back up. */
interface Beat { c: string; s: number; k: number; h: number; f: number; e: number; /** It ends on the other foot: the rear one has stepped through. */ through?: boolean; /** He pirouettes on the way; only the end of the turn is wanted. */ turns?: boolean }

const JAB: Beat = { c: 'Punch_Jab', s: 2, k: 4, h: 6, f: 10, e: 20 };
const CROSS: Beat = { c: 'Punch_Cross', s: 3, k: 5, h: 8, f: 13, e: 26 };
/** A deep overhand hook out of a long step. */
const HOOK: Beat = { c: 'Melee_Hook', s: 0, k: 4.4, h: 8, f: 11, e: 14 };
/** Down into a coil, then up and across with a step. */
const RISING: Beat = { c: 'Sword_Regular_A', s: 1, k: 5, h: 7.3, f: 10, e: 13, through: true };
/** Out of the end of the last one, forward and down: the blow that comes back. */
const RETURN: Beat = { c: 'Sword_Regular_B', s: 1, k: 5, h: 7.5, f: 10, e: 16, through: true };
/** Off the floor and down on top of them. */
const LEAPING: Beat = { c: 'Sword_Regular_C', s: 6, k: 15.5, h: 19.8, f: 26, e: 44, turns: true };
/** Turned right round and flung forward. */
const WHIRL: Beat = { c: 'Sword_Dash', s: 1, k: 6, h: 9.3, f: 14, e: 38, through: true };
/** High behind the head and down through the target. */
const CLEAVE: Beat = { c: 'Sword_Attack', s: 4, k: 9.6, h: 12.4, f: 17, e: 32, through: true };
const PITCH: Beat = { c: 'OverhandThrow', s: 2, k: 8, h: 11, f: 15, e: 32 };
/** Bent back, arm high; then everything pulled down. */
const HAUL: Beat = { c: 'Zombie_Scratch', s: 6, k: 15, h: 18.4, f: 23, e: 42 };
/** Lead side first out of a crouched turn: barges, lead hands. */
const BARGE: Beat = { c: 'Shield_Dash', s: 0, k: 0.4, h: 3, f: 9, e: 21 };

/** The open hand raised and sent forward: powers that are cast rather than struck. */
const CAST: Beat = { c: 'Spell_Simple_Enter', s: 0, k: 5, h: 14, f: 16, e: 16 };

/** How a move uses them: `lo` with depth `d` (1 = as deep as the clip), `up` with weight `u`; `arms`: which arms come from `up`. */
export interface Body { lo?: Beat; d?: number; up?: Beat; u?: number; arms?: number }

const FULL = Part.Arms;

const HEROES: Record<FighterId, Partial<Record<MoveSlot, Body>>> = {
  ironroot: {
    light: { up: JAB, arms: FULL, lo: BARGE, d: 0.55 }, light2: { up: CROSS, arms: FULL, lo: HOOK, d: 0.5 }, light3: { lo: BARGE, d: 0.55 },
    heavy: { up: HOOK, arms: FULL, lo: HOOK, d: 0.62 }, heavy2: { lo: LEAPING, d: 0.9 },
    forwardLight: { lo: BARGE, d: 0.9 }, dashAttack: { lo: BARGE, d: 1 }, forwardHeavy: { lo: PITCH, d: 0.7 }, crouchHeavy: { lo: RISING, d: 0.8 },
    special1: { up: HAUL, arms: FULL, lo: HAUL, d: 0.8 },
  },
  zephyra: {
    light: { up: RISING, arms: FULL, lo: RISING, d: 0.8 }, light2: { up: RETURN, arms: FULL, lo: RETURN, d: 0.8 },
    heavy2: { up: WHIRL, arms: FULL, lo: WHIRL, d: 0.9 }, forwardLight: { up: CLEAVE, arms: FULL, lo: CLEAVE, d: 0.9 },
    special1: { up: PITCH, arms: FULL, lo: PITCH, d: 0.85 },
  },
  helia: {
    light: { up: JAB, arms: FULL, lo: BARGE, d: 0.45 }, light2: { lo: HOOK, d: 0.3 },
  },
  foldwalker: {
    light: { lo: CLEAVE, d: 0.4 }, light2: { lo: RETURN, d: 0.45 }, light3: { lo: HOOK, d: 0.7 }, heavy: { lo: RISING, d: 0.75 }, heavy2: { lo: LEAPING, d: 0.8 },
    forwardLight: { lo: HOOK, d: 0.55 }, special1: { lo: HOOK, d: 0.7 },
  },
  tessel: {
    light: { lo: CLEAVE, d: 0.6 }, light2: { lo: BARGE, d: 0.6 }, crouchHeavy: { lo: RISING, d: 0.85 }, special1: { lo: CLEAVE, d: 0.65 }, special2: { up: CAST, u: 0.75, arms: FULL, lo: BARGE, d: 0.35 },
  },
  ramjack: {
    light: { up: JAB, arms: FULL, lo: BARGE, d: 0.5 }, light2: { lo: BARGE, d: 0.5 }, light3: { lo: RISING, d: 0.8 },
    heavy: { up: CROSS, arms: FULL, lo: HOOK, d: 0.75 }, heavy2: { lo: BARGE, d: 0.75 }, forwardLight: { lo: CLEAVE, d: 0.7 }, dashAttack: { lo: BARGE, d: 1 },
    forwardHeavy: { lo: LEAPING, d: 0.85 }, crouchHeavy: { lo: RISING, d: 0.85 }, special1: { lo: CLEAVE, d: 0.65 },
  },
  thunderhead: {
    light: { lo: CLEAVE, d: 0.35 }, light2: { lo: RISING, d: 0.55 }, light3: { lo: RETURN, d: 0.6 }, heavy: { lo: RISING, d: 0.8 }, heavy2: { lo: RISING, d: 0.9 },
    forwardLight: { lo: CLEAVE, d: 0.6 }, dashAttack: { lo: BARGE, d: 0.9 }, special1: { lo: HAUL, d: 0.7 },
  },
  highwire: {}, // all of hers are techniques (katakicks.ts, katawire.ts)
};

/** Guests: the hero's bodies for the hero's blows, and others for the powers that are their own (undefined = the poses alone). */
const GUESTS: Record<GuestId, Partial<Record<MoveSlot, Body>>> = {
  // the right hand is drawn back for as long as he waits, and goes off all at once
  strait: { ...HEROES.ramjack, special1: { up: CROSS, arms: FULL, lo: HOOK, d: 0.65 }, special2: undefined },
  // the throw that is not one is the same throw, to the finger
  quip: { ...HEROES.zephyra, special2: { up: PITCH, arms: FULL, lo: PITCH, d: 0.85 } },
  raze: { ...HEROES.ironroot, special1: undefined },
  kiln: { ...HEROES.ironroot, special1: { lo: LEAPING, d: 0.8 }, special2: { lo: CLEAVE, d: 0.75 } },
};
const BODY: Record<MoveKey, Partial<Record<MoveSlot, Body>>> = { ...HEROES, ...GUESTS };

export const bodyOf = (id: MoveKey, slot: MoveSlot | null, _anim: AnimId): Body | undefined => (slot ? BODY[id][slot] : undefined);

/**
 * The frame of a blow at tick `t` of a move that lands at `s`, can hit for `a`
 * more ticks and recovers for `r`. The last stretch, from loaded to landing,
 * plays about as fast as it was made; what startup is left over goes into
 * the load, or if there is too little, the clip is joined later.
 */
function warp(b: Beat, t: number, s: number, a: number, r: number): number {
  const strike = Math.min(s * 0.62, (b.h - b.k) * 2 * 1.05), wind = s - strike;
  if (t < wind) { const from = Math.max(b.s, b.k - wind * 0.95); return from + (b.k - from) * ease(t / wind); }
  if (t < s) { const u = (t - wind) / strike; return b.k + (b.h - b.k) * (0.7 * u + 0.3 * u * u); }
  const y = Math.max(0, t - s - 1.4), follow = Math.max(3, (b.f - b.h) * 2); // the body arrives, and only then goes on through
  if (y < follow) { const u = y / follow; return b.h + (b.f - b.h) * (1 - (1 - u) * (1 - u)); }
  return b.f + (b.e - b.f) * ease((y - follow) / Math.max(4, a + r - 1.4 - follow));
}

// ------------------------------------------------------------------ laying clips over poses

const U = new Float32Array(POSE_N), V = new Float32Array(POSE_N);
const a0 = [new THREE.Vector3(), new THREE.Vector3()], a1 = new THREE.Vector3(), f0 = [new THREE.Quaternion(), new THREE.Quaternion()], f1 = new THREE.Quaternion();

/**
 * Give `out` the hips and legs of `src`, by `w`. The upper body stays turned
 * the way it was (the waist takes up the difference), and the feet are mixed as
 * places on the floor, not as angles, so that both stand at every mix.
 */
export function lower(out: Pose, src: Pose, w: number, d: Dims, info: AnimInfo) {
  if (w <= 0.001) return;
  const tx = out[P.tumble] + out[P.pelX], ty = out[P.yaw] + out[P.pelY], tz = out[P.roll] + out[P.pelZ];
  for (let i = 0; i < 2; i++) legFK(out, i as 0 | 1, d, a0[i], f0[i]);
  const yaw = out[P.yaw], tip = out[P.tumble];
  mix(out, src, w, Part.Hips | Part.Legs);
  // a shaft is aimed from the hips: it keeps its line
  out[P.spW] -= out[P.yaw] - yaw; out[P.spP] += out[P.tumble] - tip;
  for (let i = 0; i < 2; i++) { legFK(src, i as 0 | 1, d, a1, f1); a0[i].lerp(a1, w); f0[i].slerp(f1, w); }
  out[P.pelX] = tx - out[P.tumble]; out[P.pelY] = ty - out[P.yaw]; out[P.pelZ] = tz - out[P.roll];
  for (let i = 0; i < 2; i++) legReach(out, i as 0 | 1, d, a0[i], f0[i]);
  info.own = Math.max(info.own, w);
}

/** Give `out` the trunk of `src`, and the arms named, by `w`; it ends up turned as it is in `src`. */
export function upper(out: Pose, src: Pose, w: number, arms: number) {
  if (w <= 0.001) return;
  mix(out, src, w, Part.Trunk | Part.Head | arms);
  out[P.pelX] += (src[P.tumble] + src[P.pelX] - out[P.tumble] - out[P.pelX]) * w;
  out[P.pelY] += (src[P.yaw] + src[P.pelY] - out[P.yaw] - out[P.pelY]) * w;
  out[P.pelZ] += (src[P.roll] + src[P.pelZ] - out[P.roll] - out[P.pelZ]) * w;
}

/**
 * Lay the clips of a move over the pose `out` that its own keys give at tick
 * `t`.
 */
export function strikeBody(out: Pose, set: ClipSet, b: Body, t: number, s: number, a: number, r: number, d: Dims, info: AnimInfo) {
  const into = ease(t / Math.max(1.5, Math.min(5, s * 0.55))), home = t < s + a ? 0 : ease((t - s - a - r * 0.18) / (r * 0.8)), w = into * (1 - home);
  if (b.up) {
    const c = set.get(b.up.c);
    if (c) {
      sample(V, c, warp(b.up, t, s, a, r));
      upper(out, V, w * (b.u ?? 1), b.arms ?? 0);
    }
  }
  if (b.lo) {
    const c = set.get(b.lo.c), k = b.d ?? 1;
    if (!c) return;
    sample(V, c, warp(b.lo, t, s, a, r));
    if (b.lo.turns) V[P.yaw] = Math.max(-1.1, V[P.yaw] - TAU);
    // half way between two stances with different feet in front there is no stance at all: go over fully, but not so deep
    if (b.lo.through) { shallower(V, k, d); lower(out, V, w, d, info); } else lower(out, V, w * k, d, info);
  }
}

/** The same stance, higher and shorter (`k` = 1: as it is). */
function shallower(p: Pose, k: number, d: Dims) {
  for (let i = 0; i < 2; i++) legFK(p, i as 0 | 1, d, a0[i], f0[i]);
  const mid = (a0[0].z + a0[1].z) / 2, s = 0.45 + 0.55 * k;
  p[P.py] *= 0.25 + 0.75 * k; p[P.px] = mid + (p[P.px] - mid) * s;
  for (let i = 0; i < 2; i++) { a0[i].z = mid + (a0[i].z - mid) * s; legReach(p, i as 0 | 1, d, a0[i], f0[i]); }
}

// ------------------------------------------------------------------ everything that is not a blow

/** Metres (hero's scale) that one cycle of each gait covers. */
const CYCLE = { walk: 1.3, jog: 4.9, sprint: 5.4 };
/** Speeds (hero's scale, m/s) at which the clips were made. */
const PACE = { walk: 1.0, jog: 5.2 };

/** How much of a run there is in going at `v` (0 = a walk). */
const runs = (v: number) => clamp01((Math.abs(v) - PACE.walk) / (PACE.jog - PACE.walk));
/** Metres one cycle of the feet covers at speed `v`. */
export const cycleOf = (v: number, dash: boolean) => (dash ? CYCLE.sprint : CYCLE.walk + (CYCLE.jog - CYCLE.walk) * runs(v));

const at = (set: ClipSet, name: string, frame: number, into: Pose = U): Pose => { const c = set.get(name); if (c) sample(into, c, frame); return into; };
/** A looping clip at a phase in radians. */
const turnOf = (set: ClipSet, name: string, phase: number, into: Pose = U): Pose => { const c = set.get(name); if (c) sample(into, c, (phase / TAU) * c.frames); return into; };

/** Walking and running under a guard: legs and hips from the clips, mixed by speed, the upper body riding on them. */
export function stride(out: Pose, set: ClipSet, phase: number, v: number, d: Dims, info: AnimInfo, sway: number) {
  const q = runs(v), py = out[P.py];
  turnOf(set, 'Walk_Loop', phase); turnOf(set, 'Jog_Fwd_Loop', phase, V);
  const chest = (U[P.chY] * (1 - q) + V[P.chY] * q) + (U[P.yaw] * (1 - q) + V[P.yaw] * q), bob = U[P.py] * (1 - q) + V[P.py] * q;
  lower(out, U, 1, d, info); lower(out, V, q, d, info);
  // the hero keeps some of the depth of the stance, and the guard rolls a little with the shoulders
  for (let i = 0; i < 2; i++) legFK(out, i as 0 | 1, d, a0[i], f0[i]);
  out[P.py] = Math.min(out[P.py], bob + py * 0.45);
  for (let i = 0; i < 2; i++) legReach(out, i as 0 | 1, d, a0[i], f0[i]);
  out[P.pelY] += chest * sway; out[P.pelX] += 0.05 * q * Math.sign(v);
}

/** The dash: a sprint, arms and all if they are free. */
export function sprint(out: Pose, set: ClipSet, phase: number, d: Dims, info: AnimInfo, arms: number, w: number) {
  turnOf(set, 'Sprint_Loop', phase);
  U[P.chX] += 0.12;
  upper(out, U, w * (arms ? 0.9 : 0.35), arms); lower(out, U, w, d, info);
}

/** A jump by its speed upwards: off the floor, tucked, legs coming out for the landing. `ninja`: the tighter, sharper one. */
export function leapt(out: Pose, set: ClipSet, t: number, vy: number, y: number, ninja: boolean, d: Dims, info: AnimInfo, arms: number) {
  const up = Math.min(ninja ? 12 : 15, 2.4 + t * 0.62), name = ninja ? 'NinjaJump_Start' : 'Jump_Start';
  at(set, name, up);
  const land = ease((-vy - 2.5) / 4) * ease((1.5 - y) / 1.1);
  if (land > 0) { at(set, 'Jump_Land', 0, V); mix(U, V, land, Part.All); }
  U[P.py] = Math.max(-0.02, U[P.py]);
  upper(out, U, arms ? 0.72 : 0.4, arms); lower(out, U, 1, d, info);
}

/** Coming down: the knees take it, and the body follows. `k` = 0 at the landing … 1 when it is over. */
export function landing(out: Pose, set: ClipSet, k: number, d: Dims, info: AnimInfo) {
  at(set, 'Jump_Land', 2.5 + 15 * k);
  const w = 0.85 * ease(k / 0.12 + 0.35) * (1 - ease((k - 0.35) / 0.65));
  upper(out, U, w * 0.45, 0); lower(out, U, w, d, info);
}

/** Head over heels along the floor. `u` 0…1; `dir` -1 = backwards. */
export function tumbled(out: Pose, set: ClipSet, u: number, dir: number, d: Dims, info: AnimInfo, arms: number) {
  const f = dir < 0 ? 29 - 26 * u : 3 + 26 * u;
  at(set, 'Roll', f);
  // the dive at the start of the clip is flattened: he goes under the blow, not over it
  U[P.py] -= 0.42 * ease((f - 2) / 4) * (1 - ease((f - 11) / 5));
  const w = ease(u / 0.14) * (1 - ease((u - 0.8) / 0.2));
  // home from the far side of the turn
  if (w < 1 && u > 0.5 && dir > 0) U[P.tumble] -= TAU;
  if (w < 1 && u < 0.5 && dir < 0) U[P.tumble] -= TAU;
  const turn = U[P.tumble];
  upper(out, U, w, arms); lower(out, U, w, d, info);
  if (w >= 1) out[P.tumble] = turn;
  info.planted = u > 0.82; info.look = u > 0.82 ? 0.8 : 0;
}

/** A slide on one hip: down over the startup `s`, along the floor, and up again. */
export function slid(out: Pose, set: ClipSet, t: number, s: number, a: number, r: number, d: Dims, info: AnimInfo, arms: number) {
  if (t < s + a) { at(set, 'Slide_Start', 2 + Math.min(1, t / (s + 1)) * 12 + Math.max(0, t - s - 1) * 0.5); }
  else at(set, 'Slide_Exit', 2 + 11 * ease((t - s - a) / (r * 0.8)));
  const w = ease(t / 3) * (1 - ease((t - s - a - r * 0.5) / (r * 0.5)));
  upper(out, U, w, arms); lower(out, U, w, d, info);
}

/** Knocked off the feet: folded round the blow, legs flung up, over on to the back. `low`: how near the floor (0…1) while falling. */
export function thrownBack(out: Pose, set: ClipSet, t: number, vy: number, low: number, d: Dims, info: AnimInfo, arms: number, hard: number) {
  const rise = Math.min(4.6, 2 + t * (0.26 + 0.1 * hard)), f = vy > 0 ? rise : Math.max(rise, Math.min(7.4, 4.6 - vy * 0.22));
  at(set, 'Hit_Knockback', f);
  const tall = d.hipY - 0.17;
  U[P.py] = -0.02 - tall * low; // the simulation carries the body; close to the floor it is the back that lands, not the feet
  upper(out, U, 1, arms); lower(out, U, 1, d, info);
}

/** On the floor: the bounce, the limbs falling after it; then, if `up`, gathering to rise. */
export function floored(out: Pose, set: ClipSet, t: number, d: Dims, info: AnimInfo, arms: number, up: boolean) {
  at(set, 'Hit_Knockback', 8 + t * 0.85);
  if (up && t > 15) { at(set, 'LayToIdle', 2 + (t - 15) * 0.72, V); mix(U, V, ease((t - 15) / 6), Part.All); }
  upper(out, U, 1, arms); lower(out, U, 1, d, info);
}

/** From the floor to the guard in `len` ticks: rolled up on to the feet, then straightened by the legs. */
export function risen(out: Pose, set: ClipSet, t: number, len: number, d: Dims, info: AnimInfo, arms: number) {
  const u = clamp01(t / len);
  at(set, 'LayToIdle', 11 + 19 * u);
  const w = 1 - ease((u - 0.62) / 0.6);
  upper(out, U, w, arms); lower(out, U, w, d, info);
}

/** Reeling: what the clip of a broken guard does to the trunk, hips and arms (leaning far back, arms thrown), turned towards `side`. */
export function rockedBack(out: Pose, set: ClipSet, f: number, w: number, side: number, arms: number) {
  at(set, 'Idle_Shield_Break', f); at(set, 'Idle_Shield_Break', 0, V);
  if (side < 0) { flip(U); flip(V); }
  for (let i = 0; i < POSE_N; i++) V[i] = U[i] - V[i];
  mixAdd(out, V, w, Part.Trunk | Part.Head | arms);
  out[P.pelX] += (V[P.tumble]) * w; out[P.pelY] += V[P.yaw] * w; out[P.px] += V[P.px] * w; out[P.py] += V[P.py] * w;
}

/** Folded over a blow to the body. */
export function foldedOver(out: Pose, set: ClipSet, k: number, d: Dims, info: AnimInfo, arms: number) {
  at(set, 'Hit_Knockback', 0.4);
  upper(out, U, k, arms); lower(out, U, k * 0.8, d, info);
}

/** Braced against a pull or a push: the legs of somebody shoving a wall. */
export function braced(out: Pose, set: ClipSet, frame: number, w: number, d: Dims, info: AnimInfo) { at(set, 'Push_Loop', frame); lower(out, U, w, d, info); }

/** The legs of a crouch, and of a guard set low behind a weapon. */
export function crouched(out: Pose, set: ClipSet, time: number, w: number, d: Dims, info: AnimInfo) { at(set, 'Crouch_Idle_Loop', time * 30); lower(out, U, w, d, info); }
export function setGuard(out: Pose, set: ClipSet, t: number, w: number, d: Dims, info: AnimInfo) { at(set, 'Sword_Block', Math.min(12, 1 + t * 0.9)); lower(out, U, w, d, info); }

/** Breath and small sway of somebody standing: what the clip adds to its own first frame. */
const REST: Partial<Record<FinaleKey, [string, number]>> = {
  strait: ['Idle_Loop', 0.7],
  quip: ['Idle_Loop', 1.6],
  raze: ['Crouch_Idle_Loop', 1.7],
  kiln: ['Idle_FoldArms_Loop', 0.55],
  foldwalker: ['Idle_Loop', 0.5],
  ironroot: ['Idle_FoldArms_Loop', 0.82],
  ramjack: ['Idle_Shield_Loop', 0.78],
  helia: ['Spell_Simple_Idle_Loop', 0.9],
  highwire: ['Crouch_Idle_Loop', 1.28],
  zephyra: ['Idle_Loop', 1.25],
};

export function breathing(out: Pose, set: ClipSet, time: number, w: number, id: FinaleKey) {
  // Only the motion relative to frame zero is added. Keep the fighter's guard and foot placement.
  const rest = REST[id];
  const name = rest && set.has(rest[0]) ? rest[0] : 'Idle_Loop';
  at(set, name, time * 30 * (rest?.[1] ?? 1)); at(set, name, 0, V);
  for (let i = 0; i < POSE_N; i++) V[i] = U[i] - V[i];
  mixAdd(out, V, w, Part.Trunk | Part.Arms);
}

/** Springing back out of reach: off both feet, low, and caught on bent knees. */
export function hopped(out: Pose, set: ClipSet, t: number, len: number, d: Dims, info: AnimInfo) {
  const u = clamp01(t / len), off = Math.sin(Math.PI * clamp01(u / 0.62));
  if (u < 0.62) at(set, 'NinjaJump_Start', 1 + 2.6 * ease(u / 0.35)); else at(set, 'Jump_Land', 2 + 9 * (u - 0.62) / 0.38);
  lower(out, U, 0.75 * ease(t / 2.5), d, info);
  info.up = 0.17 * off; info.planted = u > 0.6;
}

/** Shoulder down and straight on: the legs of a charge, held for as long as it lasts. */
export function charged(out: Pose, set: ClipSet, t: number, w: number, d: Dims, info: AnimInfo) { at(set, 'Shield_Dash', Math.min(9, t * 0.6)); lower(out, U, w, d, info); }
