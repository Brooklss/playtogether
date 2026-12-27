/**
 * Highwire's rigger acrobatics: kicks thrown off a cable she holds overhead,
 * and everything she does on the line itself.
 *
 * What runs on its own clock is written as techniques (kata.ts). What runs on
 * the simulation's (how long the drum takes to reel her in, when she passes
 * over a rival's head, each swing of Cat's Cradle) is a handful of poses and
 * `wire`, which goes from one to the other by where she is and how she moves.
 * The cable is drawn by cables.ts.
 */
import type { MoveSlot } from '../sim/types';
import { MOVE_DATA } from '../sim/moves';
import { Hand } from './hands';
import type { Arm, Free, Step, Technique } from './kata';
import type { AnimInfo, AnimKeys } from './poses';
import { P, POSE_N, lerpPose, type Pose, type PoseSpec, type V3 } from './rig';

const FootL = 3, FootR = 4;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// ------------------------------------------------------------------ techniques

/** Up along the line, one fist over the other. */
const LINE_L: Arm = [[0.16, 0.95, 0.28], [-0.05, 1, 0.12]], LINE_R: Arm = [[0.12, 0.92, 0.4], [-0.1, 0.95, 0.3]];
const WIDE: Arm = [[0.92, -0.2, 0.05], [0.9, 0.2, 0.25]];
const LOOSE: Arm = [[0.45, -0.72, 0.5], [-0.05, 0.35, 0.92]];
const SWEPT: Arm = [[0.55, -0.6, -0.55], [0.5, -0.7, -0.45]];
const line: Partial<Step> = { armL: LINE_L, armR: LINE_R, l: Hand.Fist, r: Hand.Fist };

/** A leg as a body turned `a` radians forwards feels it: so far to its front, so far down its own length, `out` to the side. */
const from = (a: number, front: number, down: number, out = 0): V3 => [out, -Math.sin(a) * front - Math.cos(a) * down, Math.cos(a) * front - Math.sin(a) * down];

/** Bar swing: hands on the cable, the weight taken off the feet, knees to the chest, and both boots driven out while she lies back under her own hands. */
const barSwing: Step[] = [
  { at: 0.3, hips: [-0.2, 0.22, 0], go: [-0.1, -0.05], chest: [-0.3, 0.05, 0], L: [0.1, 0.12, 0.1, 0.35], R: [-0.1, -0.26, -0.2, 0.6], ...line, look: 0.9 },
  { at: 0.66, near: 3.6, hips: [-0.15, -0.25, 0], go: [-0.02, 0.2], chest: [-0.2, -0.1, 0], L: { t: [0.1, 0.45, 0.9], s: [0.02, -0.7, -0.35], toe: -0.1 }, R: { t: [-0.1, 0.35, 0.95], s: [-0.02, -0.75, -0.4], toe: -0.1 }, ...line, look: 0.9 },
  { at: 1, hips: [0, -0.95, 0], go: [0.34, 0.22], chest: [0, -0.62, 0], L: { t: [0.09, 0.12, 1], s: [0.05, 0.14, 1], cap: [0, 1, -0.1], toe: -0.3 }, R: { t: [-0.08, 0.05, 1], s: [-0.05, 0.07, 1], cap: [0, 1, 0], toe: -0.3 }, ...line, look: 1, stop: true },
  { at: 1.16, near: 4, hips: [0, -0.98, 0], go: [0.38, 0.22], chest: [0, -0.62, 0], L: { t: [0.1, 0.1, 1], s: [0.05, 0.06, 1], cap: [0, 1, -0.1], toe: -0.25 }, R: { t: [-0.09, 0.02, 1], s: [-0.05, -0.02, 1], cap: [0, 1, 0], toe: -0.25 }, ...line, look: 1 },
  { at: 1.46, near: 11, hips: [-0.1, -0.2, 0], go: [0.16, 0.12], chest: [-0.15, 0, 0], L: { t: [0.1, -0.35, 0.9], s: [0.02, -0.9, -0.3], toe: 0.2 }, R: { t: [-0.1, -0.7, 0.5], s: [-0.02, -0.8, -0.6], toe: 0.4 }, armL: LINE_L, armR: WIDE, l: Hand.Fist, r: Hand.Spread },
  { at: 1.72, hips: [-0.35, 0.18, 0], go: [0.06, -0.16], chest: [-0.4, 0.3, 0], L: [0.1, 0.28, 0.2, 0], R: [-0.11, -0.2, -0.3, 0.45], armL: LOOSE, armR: WIDE },
];

/** Let go: dropped under her hands, then heels over head backwards; the rear boot is what they meet on the way. */
const letGo: Step[] = [
  { at: 0.34, hips: [-0.1, 0.42, 0], go: [0.02, -0.32], chest: [-0.1, 0.62, 0], L: [0.1, 0.2, 0.1, 0.1], R: [-0.1, -0.1, -0.1, 0.4], armL: SWEPT, armR: SWEPT, look: 1 },
  { at: 0.68, near: 3.8, whirl: [0, -0.35, 0], go: [0.08, 0.12], chest: [0, -0.4, 0], L: { t: [0.1, -0.95, -0.1], s: [0.02, -0.9, -0.35], toe: 0.8 }, R: { t: [-0.06, -0.35, 0.95], s: [-0.02, -0.85, 0.45], toe: 0.3 }, ...line, look: 0.6 },
  { at: 1, whirl: [0, -1.15, 0], go: [0.24, 0.34], chest: [0, -1.4, 0], L: { t: [0.12, 0.0, 1], s: [0.03, -0.8, 0.2], toe: 0.5 }, R: { t: [-0.03, 0.72, 0.8], s: [-0.03, 0.82, 0.66], cap: [0, 0.6, -0.8], toe: -0.1 }, armL: WIDE, armR: WIDE, look: 0.2, stop: true },
  { at: 1.22, near: 5, whirl: [0, -2.6, 0], go: [0.12, 0.62], chest: [0, -2.9, 0], L: { t: from(-2.6, 0.9, 0.35, 0.1), s: from(-2.6, 0.2, 0.95, 0.03), toe: 0.6 }, R: { t: from(-2.6, 0.45, 0.9, -0.05), s: from(-2.6, 0.35, 0.95, -0.03), toe: 0.4 }, armL: WIDE, armR: WIDE, look: 0 },
  { at: 1.42, near: 10, whirl: [0, -4.3, 0], go: [0.02, 0.5], chest: [0, -4.0, 0], L: { t: from(-4.3, 0.95, 0.05, 0.1), s: from(-4.3, -0.6, 0.7, 0.03), toe: 0.6 }, R: { t: from(-4.3, 0.9, 0.2, -0.1), s: from(-4.3, -0.5, 0.8, -0.03), toe: 0.6 }, armL: LOOSE, armR: LOOSE, look: 0 },
  { at: 1.64, near: 16, whirl: [-0.1, -5.85, 0], go: [0.02, -0.12], chest: [-0.1, -5.7, 0], L: [0.11, 0.16, 0.1, 0.3], R: [-0.11, -0.16, -0.2, 0.5], armL: WIDE, armR: WIDE, look: 0.6 },
  { at: 1.82, whirl: [-0.3, -6.1, 0], go: [0.02, -0.24], chest: [-0.3, -5.75, 0], L: [0.11, 0.28, 0.1, 0], R: [-0.11, -0.22, -0.3, 0.35], armL: LOOSE, armR: WIDE, look: 0.9 },
];

/** Zip kick: off the run on to the line, laid out flat behind both boots; caught on one hand and the balls of the feet. */
const zipKick: Step[] = [
  { at: 0.42, hips: [-0.35, 0.05, 0], go: [0, -0.08], chest: [-0.35, 0.25, 0], L: { t: [0.1, 0.2, 0.95], s: [0.02, -0.75, -0.3], toe: 0 }, R: [-0.1, 0.02, -0.2, 0.7], ...line, look: 1 },
  { at: 1, hips: [-0.35, -1.3, 0.1], go: [0.24, 0.12], chest: [-0.25, -0.95, 0.1], L: { t: [0.08, 0.0, 1], s: [0.04, 0.02, 1], cap: [-0.2, 1, 0], toe: -0.35 }, R: { t: [-0.07, -0.06, 1], s: [-0.04, -0.04, 1], cap: [-0.2, 1, 0], toe: -0.35 }, ...line, look: 1, stop: true },
  { at: 1.32, near: 8, hips: [-0.3, -1.2, 0.1], go: [0.28, 0.06], chest: [-0.25, -0.85, 0.1], L: { t: [0.1, 0.0, 1], s: [0.04, -0.1, 1], cap: [-0.2, 1, 0], toe: -0.25 }, R: { t: [-0.08, -0.1, 1], s: [-0.04, -0.25, 0.95], cap: [-0.2, 1, 0], toe: -0.2 }, ...line },
  { at: 1.62, hips: [-0.3, 0.3, 0], go: [0.18, -0.42], chest: [-0.4, 0.75, 0], L: [0.12, 0.4, 0.1, 0.1], R: [-0.12, -0.02, -0.4, 0.7], armL: [[0.3, -0.9, 0.5], [0.05, -1, 0.3]], armR: SWEPT, l: Hand.Brace, palmL: [0.3, 0.62], look: 0.9 },
  { at: 1.84, hips: [-0.4, 0.18, 0], go: [0.06, -0.18], chest: [-0.45, 0.35, 0], L: [0.11, 0.3, 0.15, 0], R: [-0.11, -0.16, -0.3, 0.45], armL: LOOSE, armR: LOOSE },
];

const high: Free = { t: [0.1, 0.35, 0.9], s: [0.02, -0.7, -0.45], toe: 0.2 };
/** Free swing: one hand on the line, the body hung sideways off it, legs scissored; the front one does the work. */
const scissor: Step[] = [
  { at: 0.5, near: 2.2, hips: [-0.5, -0.05, 0.1], go: [-0.02, 0.04], chest: [-0.45, 0.1, 0.1], L: high, R: { t: [-0.1, -0.6, -0.6], s: [0, -0.3, -0.95], toe: 0.8 }, armL: LOOSE, armR: LINE_R, r: Hand.Fist, look: 1 },
  { at: 1, hips: [-0.7, -0.6, 0.15], go: [0.12, 0.05], chest: [-0.6, -0.4, 0.1], L: { t: [0.02, -0.18, 1], s: [0.0, -0.22, 1], cap: [-0.3, 1, 0], toe: -0.15 }, R: { t: [-0.1, -0.8, -0.65], s: [-0.04, -0.6, -0.85], cap: [0, 0.4, -1], toe: 0.9 }, armL: SWEPT, armR: LINE_R, r: Hand.Fist, look: 1, stop: true },
  { at: 1.5, near: 7, hips: [-0.4, -0.15, 0.05], go: [0.08, 0], chest: [-0.35, 0, 0], L: { t: [0.1, -0.75, 0.6], s: [0.02, -0.95, -0.1], toe: 0.1 }, R: { t: [-0.12, -0.95, 0.05], s: [-0.03, -0.85, -0.45], toe: 0.3 }, armL: WIDE, armR: LINE_R, r: Hand.Fist },
];

/** Dead weight: knees to the chin, then dropped straight down behind both heels. */
const drop: Step[] = [
  { at: 0.56, near: 3.4, hips: [-0.1, 0.1, 0], go: [-0.04, 0.12], chest: [-0.1, 0.45, 0], L: { t: [0.12, 0.75, 0.75], s: [0.03, -0.85, 0.1], toe: -0.2 }, R: { t: [-0.12, 0.7, 0.8], s: [-0.03, -0.85, 0.05], toe: -0.2 }, ...line, look: 0.9, lookX: 0.3 },
  { at: 1, hips: [0, -0.35, 0], go: [0.12, 0.06], chest: [0, -0.12, 0], L: { t: [0.1, -0.72, 0.72], s: [0.04, -0.76, 0.7], cap: [0, 0.7, 0.7], toe: -0.35 }, R: { t: [-0.09, -0.78, 0.68], s: [-0.04, -0.82, 0.62], cap: [0, 0.7, 0.7], toe: -0.35 }, ...line, look: 0.8, lookX: 0.4, stop: true },
  { at: 1.5, near: 7, hips: [0, -0.1, 0], go: [0.08, 0], chest: [0, 0.15, 0], L: { t: [0.1, -0.7, 0.65], s: [0.02, -0.95, 0], toe: 0 }, R: { t: [-0.1, -0.85, 0.45], s: [-0.02, -0.95, -0.15], toe: 0.1 }, armL: WIDE, armR: WIDE },
];

export const WIRE: Partial<Record<MoveSlot, Technique>> = {
  heavy: { steps: barSwing, limb: FootR }, heavy2: { steps: letGo, limb: FootR, folds: false }, dashAttack: { steps: zipKick, limb: FootR },
};
export const WIRE_AIR: Partial<Record<MoveSlot, Technique>> = { airLight: { steps: scissor, limb: FootL }, airHeavy: { steps: drop, limb: FootR } };

// ------------------------------------------------------------------ on the line

export type WireKey = 'cast' | 'throwOut' | 'ride' | 'arrive' | 'hang' | 'over' | 'drop' | 'swingBack' | 'swingThrough' | 'rig' | 'fling' | 'plant';
export interface WireSpec { on: 'stand' | 'air'; p: PoseSpec }

export function wirePoses(py: number, lead: number, rear: number): Record<WireKey, WireSpec> {
  const flat: PoseSpec = { aLt: 0, aRt: 0, aLb: 0, aRb: 0, grL: 0 };
  const up: PoseSpec = { ...flat, aLx: 2.95, aLz: 0.1, eL: 0.12, aRx: 2.85, aRz: 0.1, eR: 0.4 };
  return {
    // the hook swung back beside the hip on a hand's length of cable, the other hand feeding it
    cast: { on: 'stand', p: { ...flat, px: -0.12, py: py - 0.12, pelY: -0.85, chY: -0.55, spX: 0.22, spZ: 0.08, aRx: -0.85, aRz: 0.4, eR: 0.35, aLx: 0.95, aLz: 0.2, aLy: -0.3, eL: 1.2, fl: [lead + 0.05, 0], fr: [rear - 0.08, 0] } },
    // and let go underarm, long and low, the whole side behind it
    throwOut: { on: 'stand', p: { ...flat, px: 0.24, py: py - 0.16, pelY: 0.35, chY: 0.55, spX: 0.36, spZ: -0.05, aRx: 1.72, aRz: 0.06, aRy: 0.7, eR: 0.05, aRt: 0.9, aLx: 0.1, aLz: 0.45, eL: 1.55, fl: [lead + 0.36, 0], fr: [rear + 0.04, 0.07] } },
    // reeled in: laid back on the harness, both hands on the cable at the chest, boots first
    ride: { on: 'air', p: { ...flat, py: 0, tumble: -0.72, spX: 0.22, chX: 0.08, pelY: -0.1, chY: 0.05, hdX: 0.35, aLx: 1.45, aLz: 0.06, eL: 0.55, aRx: 1.2, aRz: 0.12, eR: 1.05, tLx: 1.05, kL: 0.62, fL: -0.2, tRx: 0.85, kR: 0.5, fR: -0.2, tLz: 0.06, tRz: 0.06 } },
    arrive: { on: 'air', p: { ...flat, py: 0, px: 0.12, tumble: -0.85, spX: 0.1, pelY: -0.1, chY: 0.05, hdX: 0.4, aLx: 1.3, aLz: 0.35, eL: 0.4, aRx: 0.6, aRz: 0.75, eR: 0.5, tLx: 0.88, kL: 0.05, fL: -0.3, tRx: 0.78, kR: 0.05, fR: -0.3, tLz: 0.07, tRz: 0.07 } },
    hang: { on: 'air', p: { ...up, py: 0, tumble: -0.18, spX: -0.02, pelY: -0.25, chY: 0, hdX: -0.15, tLx: 1.35, kL: 1.75, fL: 0.4, tRx: 0.55, kR: 1.5, fR: 0.6 } },
    over: { on: 'air', p: { ...up, py: 0, tumble: 0.12, spX: 0.4, chX: 0.12, pelY: -0.1, chY: 0, hdX: 0.35, tLx: 2.15, kL: 1.9, fL: 0.3, tRx: 1.95, kR: 1.95, fR: 0.3 } },
    // one hand still on the line, the heel driven down and out
    drop: { on: 'air', p: { ...flat, py: 0, tumble: -0.42, roll: 0.05, spX: 0.12, pelY: 0.25, chY: -0.1, hdX: 0.35, aLx: 2.9, aLz: 0.12, eL: 0.12, aRx: -0.35, aRz: 0.95, eR: 0.35, tLx: 1.35, kL: 2.0, fL: 0.5, tRx: 1.12, kR: 0.04, fR: -0.3, tRz: 0.02 } },
    swingBack: { on: 'air', p: { ...up, py: 0, tumble: 0.42, spX: -0.12, chX: -0.08, pelY: -0.1, chY: 0, hdX: -0.05, tLx: 0.25, kL: 1.35, fL: 0.7, tRx: -0.05, kR: 1.1, fR: 0.8 } },
    swingThrough: { on: 'air', p: { ...up, aLx: 2.55, aRx: 2.45, py: 0, tumble: -0.72, spX: 0.14, pelY: 0, chY: 0, hdX: 0.45, tLx: 1.0, kL: 0.06, fL: -0.3, tRx: 0.86, kR: 0.08, fR: -0.3, tLz: 0.07, tRz: 0.07 } },
    // Cat's Cradle: both fists full of line, crossed at the belt …
    rig: { on: 'stand', p: { ...flat, px: -0.04, py: py - 0.18, pelY: -0.4, chY: -0.1, spX: 0.46, chX: 0.14, hdX: -0.1, aLx: 0.75, aLz: 0.05, aLy: -0.75, eL: 1.3, aRx: 0.75, aRz: 0.05, aRy: -0.75, eR: 1.3, fl: [lead + 0.04, 0], fr: [rear - 0.04, 0] } },
    // … and all of it thrown at once, high, low and wide
    fling: { on: 'stand', p: { ...flat, px: 0.12, py: py - 0.06, pelY: 0.1, chY: 0.1, spX: -0.12, chX: -0.16, hdX: 0.0, aLx: 1.5, aLz: 1.0, eL: 0.12, aRx: 1.75, aRz: 0.55, eR: 0.08, fl: [lead + 0.26, 0], fr: [rear + 0.02, 0.05] } },
    plant: { on: 'stand', p: { ...flat, px: 0.02, py: py - 0.3, pelY: -0.4, chY: 0, spX: 0.55, hdX: -0.25, aLx: 0.75, aLz: 0.5, eL: 0.4, aRx: -0.35, aRz: 0.9, eR: 0.4, fl: [lead + 0.02, 0], fr: [rear - 0.04, 0.05] } },
  };
}

const a = new Float32Array(POSE_N);
/** `y` = her height, `fwd` = her speed the way she faces. Everything that is not a technique: Anchor, Swing, Cat's Cradle. */
export function wire(out: Pose, k: Record<WireKey, Pose>, haul: AnimKeys, anim: string, base: Pose, fall: Pose, t: number, y: number, fwd: number, hauling: boolean, time: number, info: AnimInfo) {
  info.life = 0; info.handL = info.handR = Hand.Fist; info.handRate = 40; info.limb = 0; info.planted = y < 0.05;
  if (anim === 'anchor') {
    const m = MOVE_DATA.highwire.special1, S = m.def.startup, end = S + m.def.active + m.def.recovery, home = end - m.zip!.recovery;
    if (y > 0.04 || (t >= home && fwd < -0.4)) {
      // On the line, or just off the end of it.
      if (t < home) { out.set(k.ride); out[P.tLx] += 0.05 * Math.sin(time * 31); info.rate = 40; } else {
        const u = (t - home) / m.zip!.recovery;
        if (u < 0.22) out.set(k.arrive); else lerpPose(out, k.arrive, u < 0.6 ? fall : base, ease((u - 0.22) / 0.5));
        info.limb = u < 0.3 ? FootR : 0; info.phase = u < 0.2 ? 1 : 2; info.swing = u < 0.3 ? 1 : 0; info.rate = u < 0.3 ? 90 : 34;
      }
      info.planted = false; info.look = 1;
      return;
    }
    if (t < S - 4) lerpPose(out, base, k.cast, ease(t / 6)); else if (t < S + 1) { const u = clamp01((t + 1.6 - S + 4) / 4); lerpPose(out, k.cast, k.throwOut, u * u); } else lerpPose(out, k.throwOut, base, ease((t - S - 9) / 22));
    if (t < S - 3) { out[P.aRx] += 0.4 * Math.sin(t * 0.9); out[P.wR] += 0.4 * Math.cos(t * 0.9); } // the hook swings
    if (hauling) {
      const w = Math.sin(time * 13), v = 0.5 + 0.5 * Math.sign(w) * Math.pow(Math.abs(w), 0.6), q = ease((t - S - 3) / 4);
      for (let i = 0; i < POSE_N; i++) out[i] += (haul.a[i] + (haul.h[i] - haul.a[i]) * v - out[i]) * q;
    }
    info.handR = t < S ? Hand.Fist : t < S + 12 && !hauling ? Hand.Spread : Hand.Fist;
    info.rate = t < S - 4 ? 34 : t < S + 2 ? 85 : 30; info.look = 1;
    return;
  }
  if (anim === 'overswing') {
    const m = MOVE_DATA.highwire.special2, S = m.def.startup, L = m.lift!, A = S + m.def.active;
    if (t < L.from) { lerpPose(out, base, k.fling, ease(t / 5)); out[P.aLx] = 2.7; out[P.aLz] = 0.15; info.look = 0.5; info.lookX = -0.6; info.rate = 60; }
    else if (t < A && (y > 0.02 || t < L.to)) {
      lerpPose(out, k.hang, k.over, ease((t - L.to) / 9));
      const u = ease((t - S + 6) / 7);
      for (let i = 0; i < POSE_N; i++) out[i] += (k.drop[i] - out[i]) * u;
      info.limb = t > S - 6 ? FootR : 0; info.phase = t < S ? 0 : 1; info.swing = clamp01((t - S + 5) / 5); info.rate = 42; info.look = 0.9; info.lookX = 0.5; info.planted = false;
      if (t > S - 4) info.handR = Hand.Spread;
    } else { lerpPose(out, k.plant, base, ease((t - A) / m.def.recovery)); info.phase = 2; info.rate = t < A + 4 ? 60 : 32; info.handL = Hand.Spread; info.handR = Hand.Spread; }
    return;
  }
  // Cat's Cradle
  const m = MOVE_DATA.highwire.crownArt, W = m.passes!, S = m.def.startup, off = W.from - W.lead, end = W.from + W.every * W.count;
  if (t < off) {
    if (t < S - 4) lerpPose(out, base, k.rig, ease(t / 8)); else { const u = clamp01((t + 1.6 - S + 4) / 4); lerpPose(out, k.rig, k.fling, u * u); out[P.chX] += 0.04 * Math.sin(time * 40) * clamp01((t - S) / 6); }
    info.handL = info.handR = t < S - 1 ? Hand.Fist : t < S + 6 ? Hand.Spread : Hand.Fist; info.rate = t < S - 4 ? 34 : 80; info.look = 1; info.glow = ease(t / S);
  } else if (t < end && y > 0.02) {
    const u = t < W.from ? 0 : ((t - W.from) % W.every) / W.every;
    if (t < W.from) lerpPose(out, k.hang, k.swingBack, ease((t - off) / W.lead));
    else { lerpPose(out, k.swingBack, k.swingThrough, ease((u - 0.02) / 0.32)); lerpPose(a, k.swingThrough, k.swingBack, ease((u - 0.68) / 0.3)); if (u > 0.62) out.set(a); }
    const on = u > 0.12 && u < 0.72 && t >= W.from;
    info.limb = on ? FootR : 0; info.phase = 1; info.swing = on ? 1 : 0; info.rate = 46; info.look = 0.9; info.planted = false; info.glow = 0.6;
  } else {
    const u = (t - end) / m.def.recovery;
    if (y > 0.35) lerpPose(out, k.hang, fall, ease(u * 4)); else lerpPose(out, k.plant, base, ease((u - 0.45) / 0.5));
    info.phase = 2; info.rate = 34; info.planted = y < 0.05; info.handL = info.handR = Hand.Spread;
  }
}
