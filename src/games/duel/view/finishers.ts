/**
 * The match-ending sequences, as the winner's body performs them. The plan
 * (finaleplan.ts) says which of the hero's own moves is struck when; here are
 * the poses that are nobody's ordinary move, and what puts it all together:
 * each move winds up out of the end of the one before, lands on its tick, and
 * the hero is drawn where that blow meets the rival, wherever the two stood
 * when it began.
 */
import type { FighterId } from '../config/fighters';
import type { MoveSlot } from '../sim/types';
import { actAt, finalePlan, slotTick, suffering, type FinaleKey, type FinalePlan, type Reel, type Suffering } from './finaleplan';
import { Hand } from './hands';
import type { Acts } from './acts';
import type { Moments } from './moments';
import { Limb, type AnimInfo, type AnimKeys } from './poses';
import { P, POSE_N, copyLegs, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';
import { play, type Key } from './track';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const pulse = (t: number, a: number, b: number, c: number, e: number) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (e - c)));
const TAU = Math.PI * 2;

export interface Finale {
  key: FinaleKey; plan: FinalePlan; hits: number[]; len: number;
  /** The stretches made for this, by name; the first key of each is whatever the body was doing. */
  own: Record<string, Key[]>;
  /** Metres to the rival at each blow, so that it touches (measured on the body: see FighterModel). */
  meet: number[];
  /** Which stretch is playing, the last pose drawn, and the one this stretch began from. */
  at: number; was: number; last: Pose; from: Pose;
}

export function buildFinale(id: FighterId, S: PoseSpec, d: Dims, K: Record<string, AnimKeys>, hits: number[], len: number, key: FinaleKey = id): Finale {
  const mk = (o: PoseSpec): Pose => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, ...o }, d);
  const air = (o: PoseSpec): Pose => mk({ py: 0, fl: undefined, fr: undefined, tLx: 0.7, kL: 1.3, fL: 0.4, tRx: 0.3, kR: 1.2, fR: 0.5, ...o });
  const both = (x: number, z: number, y: number, e: number, more: PoseSpec = {}): PoseSpec => ({ aLx: x, aLz: z, aLy: y, eL: e, aRx: x, aRz: z, aRy: y, eR: e, ...more });
  const py = S.py ?? 0, lead = S.fl![0], rear = S.fr![0], leg = (d.L1 + d.L2) / 0.83, low = -0.38 * leg;
  const h = hits, last = h[h.length - 1], F = Hand.Fist, wide = Hand.Spread, claw = Hand.Claw;
  const wideFeet: PoseSpec = { fl: [0.28, 0], fr: [-0.28, 0] };
  const plan = finalePlan(key), own: Record<string, Key[]> = {};
  /** Keys of the stretch `name`, on ticks of the whole sequence. */
  const put = (name: string, ...k: Key[]) => { const t = plan.acts.find((a) => a.keys === name)!.t; own[name] = [{ t, p: mk({}) }, ...k]; };
  switch (key) {
    case 'ironroot': {
      const up = mk({ py: py + 0.1, spX: -0.16, chX: -0.1, pelY: -0.2, chY: 0, ...both(2.3, 0.75, 0, 0.9), fl: undefined, tLx: 1.75, kL: 1.9, tLz: 0.12, fr: [-0.06, 0] });
      const stamp = mk({ px: 0.14, py: py - 0.2, spX: 0.52, chX: 0.12, pelY: -0.1, chY: 0, ...both(0.35, 0.85, 0, 0.5), fl: [0.52, 0], fr: [-0.3, 0] });
      const open = mk({ py: -0.02, spX: -0.2, chX: -0.2, hdX: -0.25, pelY: 0, chY: 0, ...both(1.0, 1.5, 0, 0.35, { aLt: -0.4, aRt: -0.4 }), ...wideFeet });
      const wider = mk({ py: -0.06, spX: -0.26, chX: -0.26, hdX: -0.15, pelY: 0, chY: 0, ...both(1.15, 1.62, 0.1, 0.3, { aLt: -0.4, aRt: -0.4 }), ...wideFeet });
      const clap = mk({ px: 0.16, py: py - 0.06, spX: 0.24, chX: 0.12, hdX: 0.1, pelY: 0, chY: 0, ...both(1.75, 0.2, -0.5, 0.62), fl: [lead + 0.12, 0], fr: [rear - 0.05, 0] });
      const rest = mk({ px: 0.04, py: -0.05, pelY: -0.3, spX: 0.04, chX: 0.02, ...both(0.35, 0.45, -0.1, 0.8), ...wideFeet });
      put('stamp', { t: h[3] - 7, p: up, l: F, r: F }, { t: h[3], p: stamp, hit: true, l: F, r: F, limb: Limb.FootL, look: 0.5 });
      put('clap', { t: h[3] + 6, p: stamp, l: F, r: F }, { t: h[3] + 18, p: open, l: wide, r: wide, look: 0.9 }, { t: last - 5, p: wider, l: claw, r: claw, look: 0.9, rate: 24 }, { t: last, p: clap, hit: true, l: F, r: F, limb: Limb.HandR }, { t: last + 14, p: clap, l: F, r: F, look: 0.5 }, { t: len, p: rest, l: Hand.Ready, r: Hand.Ready });
      break;
    }
    case 'raze': {
      const right = K.slash, left = K.slashBack, cross = K.slashHeavy;
      put('rakeR', { t: h[0] - 9, p: right.a, l: claw, r: claw }, { t: h[0], p: right.h, hit: true, l: claw, r: claw, limb: Limb.HandR });
      put('rakeL', { t: h[0] + 5, p: right.f, l: claw, r: claw }, { t: h[1] - 7, p: left.a, l: claw, r: claw }, { t: h[1], p: left.h, hit: true, l: claw, r: claw, limb: Limb.HandL });
      put('rakeX', { t: h[1] + 5, p: left.f, l: claw, r: claw }, { t: h[2] - 7, p: cross.a, l: claw, r: claw }, { t: h[2], p: cross.h, hit: true, l: claw, r: claw, limb: Limb.HandR });
      const dig = mk({ px: 0.02, py: low * 1.05, spX: 0.5, pelY: -0.2, chY: 0, ...both(-0.35, 0.3, -0.1, 1.25), fl: [lead + 0.12, 0], fr: [rear, 0.02] });
      const gaff = mk({ px: 0.18, py: py - 0.08, spX: 0.2, chX: 0.02, pelY: -0.05, chY: 0, ...both(1.05, 0.16, -0.1, 0.85), fl: [lead + 0.18, 0], fr: [rear + 0.05, 0.04] });
      const raise = mk({ px: 0.08, py: 0.0, spX: -0.12, chX: -0.1, hdX: -0.25, pelY: 0, chY: 0, ...both(1.6, 0.14, -0.1, 0.5), ...wideFeet });
      const strain = mk({ px: 0.05, py: -0.03, spX: -0.16, chX: -0.16, hdX: -0.2, pelY: 0, chY: 0, ...both(1.62, 0.24, 0.05, 0.62), ...wideFeet });
      const tear = mk({ px: 0.1, py: -0.08, spX: 0.0, chX: -0.26, hdX: -0.1, pelY: 0, chY: 0, ...both(1.55, 1.55, 0.2, 0.18), fl: [0.32, 0], fr: [-0.34, 0] });
      const rest = mk({ px: 0.0, py: -0.12, spX: 0.24, chX: 0.1, pelY: -0.2, chY: 0, ...both(0.35, 0.75, 0.1, 0.55), ...wideFeet });
      put('gaff', { t: h[3] - 7, p: dig, l: Hand.Blade, r: Hand.Blade }, { t: h[3], p: gaff, hit: true, l: Hand.Blade, r: Hand.Blade, limb: Limb.HandR });
      put('tear', { t: h[3] + 5, p: gaff, l: claw, r: claw }, { t: h[3] + 22, p: raise, l: claw, r: claw, look: 0.9, rate: 30 }, { t: last - 5, p: strain, l: claw, r: claw, look: 0.9, rate: 24 }, { t: last, p: tear, hit: true, l: claw, r: claw, limb: Limb.HandR }, { t: last + 16, p: tear, l: claw, r: claw, look: 0.3 }, { t: len, p: rest, l: claw, r: claw });
      break;
    }
    case 'kiln': {
      const reach = mk({ px: 0.08, py: py - 0.12, spX: 0.42, chX: 0.1, pelY: 0, chY: 0, ...both(1.15, 0.85, 0.1, 0.5), fl: [lead + 0.16, 0], fr: [rear, 0.03] });
      const seize = mk({ px: 0.08, py: py - 0.1, spX: 0.26, chX: 0.14, pelY: 0, chY: 0, ...both(1.1, 0.42, -0.75, 1.0), ...wideFeet });
      const hoist = mk({ px: 0.02, py: 0.0, spX: -0.12, chX: -0.02, hdX: 0.05, pelY: 0, chY: 0, ...both(0.98, 0.4, -0.8, 1.1), ...wideFeet });
      const loose = mk({ px: 0.02, py: -0.02, spX: -0.18, chX: -0.1, hdX: -0.2, pelY: 0, chY: 0, ...both(0.98, 0.5, -0.7, 1.05), ...wideFeet });
      const crush = mk({ px: 0.06, py: -0.1, spX: 0.1, chX: 0.26, hdX: 0.25, pelY: 0, chY: 0, ...both(0.95, 0.24, -1.0, 1.4), fl: [0.32, 0], fr: [-0.32, 0] });
      const rest = mk({ px: 0, py: -0.06, spX: 0.1, chX: 0.0, pelY: -0.15, chY: 0, ...both(0.2, 0.55, 0, 0.55), ...wideFeet });
      put('seize', { t: h[3] - 8, p: reach, l: wide, r: wide }, { t: h[3], p: seize, hit: true, l: claw, r: claw, limb: Limb.HandR });
      put('crush', { t: h[3] + 20, p: hoist, l: claw, r: claw, look: 0.5, rate: 26 }, { t: last - 6, p: loose, l: claw, r: claw, look: 0.3, rate: 22 }, { t: last, p: crush, hit: true, l: F, r: F, limb: Limb.HandR, look: 0.3 }, { t: last + 15, p: crush, l: F, r: F, look: 0.3 }, { t: len, p: rest, l: Hand.Relaxed, r: Hand.Relaxed });
      break;
    }
    case 'zephyra': {
      const land = mk({ px: 0, py: low, pelY: -0.3, chY: 0, spX: 0.62, chX: 0.1, hdX: -0.2, aLx: 0.1, aLz: 1.3, eL: 0.15, flL: 1, aRx: 0.1, aRz: 1.3, eR: 0.15, flR: 1, fl: [0.42, 0], fr: [-0.4, 0.05] });
      const through = air({ spX: 0.5, chX: 0.1, hdX: -0.3, pelY: -0.2, chY: 0, tumble: 0.35, aLx: 0.2, aLz: 1.3, eL: 0.2, flL: 1, aRx: 0.2, aRz: 1.3, eR: 0.2, flR: 1, tLx: 1.0, kL: 1.2, tRx: -0.4, kR: 0.6 });
      const still = mk({ py: -0.03, pelY: -0.2, chY: 0, spX: 0.02, hdX: 0.32, aLx: 0.95, aLz: 0.1, aLy: -0.45, eL: 1.25, flL: 1, aRx: 0.95, aRz: 0.1, aRy: -0.45, eR: 1.15, flR: 1, fl: [0.08, 0], fr: [-0.1, 0] });
      const snap = mk({ py: -0.06, pelY: -0.2, chY: 0, spX: -0.06, chX: -0.1, hdX: -0.05, aLx: 0.15, aLz: 0.95, eL: 0.15, flL: 1, aRx: 0.15, aRz: 0.95, eR: 0.15, flR: 1, fl: [0.14, 0], fr: [-0.16, 0] });
      put('past', { t: h[4] + 9, p: through, look: 0, air: true, rate: 45 }, { t: h[4] + 18, p: land, look: 0, rate: 45 }, { t: h[4] + 34, p: still, look: 0 }, { t: last - 4, p: still, look: 0 }, { t: last, p: snap, hit: true, look: 0, limb: Limb.HandR }, { t: len, p: snap, look: 0 });
      break;
    }
    case 'quip': {
      // Behind them, bent to their ear, both edges resting where the collar opens.
      const about = (p: Pose) => { p[P.yaw] += Math.PI; return p; };
      const lean = about(mk({ px: 0.02, py: py - 0.1, spX: 0.5, chX: 0.16, hdX: -0.05, hdZ: 0.3, pelY: 0, chY: 0, ...both(1.5, 0.42, -0.45, 0.6, { flL: 1, flR: 1 }), ...wideFeet }));
      const chat = about(mk({ px: 0.04, py: py - 0.12, spX: 0.56, chX: 0.16, hdX: 0.05, hdZ: -0.22, pelY: 0, chY: 0.08, ...both(1.55, 0.4, -0.48, 0.62, { flL: 1, flR: 1 }), ...wideFeet }));
      const cross = about(mk({ px: 0.0, py: py - 0.02, spX: 0.16, chX: 0.02, pelY: 0, chY: 0, ...both(1.4, 0.08, -0.75, 0.95, { flL: 1, flR: 1 }), ...wideFeet }));
      const shut = about(mk({ px: 0.06, py: py - 0.08, spX: 0.2, chX: -0.14, pelY: 0, chY: 0, ...both(1.1, 1.25, 0.2, 0.15, { flL: 1, flR: 1 }), fl: [0.3, 0], fr: [-0.32, 0] }));
      const bow = about(mk({ px: 0, py: py + 0.06, spX: 0.42, chX: 0.12, hdX: 0.3, pelY: 0, chY: 0, aLx: 0.95, aLz: 0.1, aLy: -0.9, eL: 1.5, flL: 1, aRx: -0.2, aRz: 0.95, eR: 0.3, flR: 1, fl: [0.2, 0], fr: [-0.14, 0.02] }));
      put('scissors', { t: h[4] + 16, p: lean, look: 0 }, { t: h[4] + 25, p: chat, look: 0, rate: 24 }, { t: h[4] + 33, p: lean, look: 0, rate: 24 }, { t: last - 5, p: cross, look: 0 }, { t: last, p: shut, hit: true, look: 0, limb: Limb.HandR }, { t: last + 16, p: shut, look: 0 }, { t: len, p: bow, look: 0 });
      break;
    }
    case 'helia': {
      const draw = air({ py: 0.02, spX: 0.24, chX: 0.16, hdX: 0.3, pelY: -0.2, chY: 0, ...both(1.0, 0.16, -0.65, 1.75), tLx: 1.35, kL: 2.0, tRx: 1.0, kR: 2.0, fL: 0.7, fR: 0.7 });
      const blaze = air({ spX: -0.3, chX: -0.26, hdX: -0.1, pelY: 0, chY: 0, ...both(0.6, 1.7, 0, 0.18, { aLt: -0.8, aRt: -0.8 }), tLx: 0.35, kL: 0.9, fL: 0.8, tRx: -0.05, kR: 0.4, fR: 0.9 });
      put('gather', { t: h[3] + 14, p: draw, l: F, r: F, air: true, look: 0.4 }, { t: h[3] + 21, p: draw, l: F, r: F, air: true, look: 0.4 }, { t: h[3] + 30, p: blaze, l: wide, r: wide, air: true, look: 0.9, rate: 34 });
      break;
    }
    case 'foldwalker': {
      const calm = mk({ py: -0.02, pelY: -0.5, spX: 0, hdX: 0.05, aRx: 1.05, aRz: 0.45, eR: 0.85, spP: 1.52, spW: 0, slide: -0.1, grL: 0, aLx: 0.1, aLz: 0.3, eL: 0.5, fl: [0.14, 0], fr: [-0.16, 0] });
      put('level', { t: h[3] + 17, p: calm, l: Hand.Relaxed, look: 0.9 }, { t: h[3] + 30, p: calm, l: Hand.Relaxed, look: 0.9 });
      break;
    }
    case 'ramjack': {
      const cordA = mk({ py: py - 0.08, pelY: -0.3, spX: 0.36, aLx: 0.6, aLz: 0.3, aLy: -0.45, eL: 1.25, aRx: 0.6, aRz: 0.2, aRy: -0.5, eR: 1.05, fl: [0.3, 0], fr: [-0.3, 0] });
      const cordB = mk({ py: py - 0.05, pelY: -0.6, chY: -0.6, spX: 0.1, aLx: 0.7, aLz: 0.35, aLy: -0.3, eL: 1.3, aRx: -0.55, aRz: 0.8, aRy: 0.2, eR: 1.8, fl: [0.3, 0], fr: [-0.3, 0] });
      put('cord', { t: h[4] + 13, p: cordA, l: claw, r: F }, { t: h[4] + 17, p: cordB, hit: true, l: claw, r: F }, { t: h[4] + 23, p: cordA, l: claw, r: F }, { t: h[4] + 27, p: cordB, hit: true, l: claw, r: F }, { t: h[4] + 34, p: cordB, l: F, r: F });
      break;
    }
    case 'strait': {
      // Straight up, hands down, one breath; the rear hand is wound back in while the other finds the distance.
      const tall = mk({ py: -0.01, pelY: -0.45, chY: 0, spX: -0.03, chX: -0.08, hdX: 0.05, ...both(0.08, 0.2, 0, 0.35), fl: [0.16, 0], fr: [-0.16, 0] });
      const nod = mk({ py: -0.03, pelY: -0.45, chY: 0, spX: 0.04, chX: 0.02, hdX: 0.3, ...both(0.1, 0.18, 0, 0.45), fl: [0.18, 0], fr: [-0.18, 0] });
      put('count', { t: h[4] + 17, p: tall, l: Hand.Relaxed, r: Hand.Relaxed, look: 0.9 }, { t: h[4] + 27, p: nod, l: Hand.Relaxed, r: Hand.Relaxed, look: 0.8, rate: 20 }, { t: h[4] + 34, p: nod, l: F, r: F, look: 0.9 });
      break;
    }
    case 'thunderhead': {
      const sky = mk({ py: 0.0, spX: -0.18, chX: -0.14, hdX: -0.45, pelY: -0.15, chY: 0, aRx: 2.85, aRz: 0.2, eR: 0.15, spP: 1.5, spW: 0, slide: 0, grL: 0, aLx: 0.4, aLz: 1.0, eL: 0.5, ...wideFeet });
      const call = mk({ px: 0.06, py: py - 0.12, spX: 0.24, chX: 0.1, pelY: 0.1, chY: 0.2, aRx: 1.35, aRz: 0.25, eR: 0.3, spP: -0.15, spW: 0, slide: 0, grL: 0, aLx: -0.3, aLz: 0.75, eL: 0.6, fl: [0.34, 0], fr: [-0.3, 0] });
      const whirl = mk({ py: -0.02, spX: -0.16, chX: -0.12, hdX: -0.3, pelY: -0.1, chY: 0, aRx: 2.8, aRz: 0.28, eR: 0.3, spP: 0.08, spW: 0, slide: -0.18, grL: 0, aLx: 1.5, aLz: 1.1, eL: 0.5, fl: [0.26, 0], fr: [-0.26, 0] });
      const squat = mk({ py: low * 0.9, spX: 0.4, hdX: -0.4, pelY: -0.3, chY: 0, aRx: 1.9, aRz: 0.3, eR: 0.9, spP: 1.5, spW: 0, slide: 0, grL: 1, grD: 0.3, fl: [0.26, 0], fr: [-0.26, 0.04] });
      const above = air({ spX: -0.36, chX: -0.2, hdX: 0.1, pelY: -0.1, chY: 0, aRx: 2.8, aRz: 0.3, eR: 0.8, spP: 2.3, spW: 0, slide: 0.1, grL: 1, grD: 0.32, tLx: 1.3, kL: 2.0, tRx: 0.5, kR: 1.9 });
      const rest = mk({ py: -0.04, pelY: -0.4, spX: -0.02, chX: -0.04, aRx: 1.25, aRz: 0.42, eR: 0.5, spP: 1.52, spW: 0, slide: 0, grL: 0, aLx: 0.05, aLz: 0.4, eL: 0.5, fl: [0.2, 0], fr: [-0.2, 0] });
      const pv = K.polevault, sink = pv.h.slice(); copyLegs(sink, pv.f);
      const round = -TAU * 2, spun = whirl.slice(); spun[P.spW] = round;
      const on = (p: Pose) => { const q = p.slice(); q[P.spW] += round; return q; };
      put('ask', { t: h[3] - 7, p: sky, l: wide, look: 0.3 }, { t: h[3] - 4, p: sky, l: wide, look: 0.3 }, { t: h[3], p: call, hit: true, l: wide, limb: Limb.HandR });
      put('storm', { t: h[3] + 9, p: whirl, l: wide, rate: 40, look: 0.6 }, { t: last - 24, p: spun, l: wide, rate: 60, look: 0.6 }, { t: last - 18, p: on(squat), rate: 50 }, { t: last - 8, p: on(above), air: true, look: 0.6, rate: 40 }, { t: last, p: on(sink), hit: true, limb: Limb.HandR }, { t: last + 14, p: on(pv.f) }, { t: len, p: on(rest), l: Hand.Relaxed });
      break;
    }
    case 'highwire': {
      const far: PoseSpec = { aLx: 2.75, aLz: 0.1, eL: 0.25, aRx: 2.05, aRz: 0.16, eR: 0.9 }, near: PoseSpec = { aLx: 1.95, aLz: 0.16, eL: 1.2, aRx: 2.85, aRz: 0.1, eR: 0.2 };
      const pullA = mk({ py: py - 0.02, pelY: -0.35, spX: -0.12, chX: -0.06, hdX: -0.3, ...far, fl: [0.24, 0], fr: [-0.26, 0] }), pullB = mk({ py: py - 0.12, pelY: -0.1, chY: 0.12, spX: -0.02, hdX: -0.35, ...near, fl: [0.26, 0], fr: [-0.26, 0] });
      const jump = air({ py: 0.02, spX: -0.02, hdX: -0.35, aLx: 2.9, aLz: 0.1, eL: 0.2, aRx: 2.8, aRz: 0.1, eR: 0.35, tLx: 1.5, kL: 2.0, tRx: 0.9, kR: 2.0 });
      const drop = mk({ px: 0.02, py: low * 1.15, pelY: -0.2, chY: 0, spX: 0.5, chX: 0.1, hdX: -0.25, aLx: 1.35, aLz: 0.12, eL: 0.35, aRx: 1.15, aRz: 0.12, eR: 0.3, fl: [0.3, 0], fr: [-0.28, 0.06] });
      const done = mk({ py: -0.01, pelY: -0.45, spX: -0.05, spZ: -0.05, hdX: -0.1, aLx: -0.2, aLz: 0.7, aLy: -0.4, eL: 1.5, aRx: 2.7, aRz: 0.3, eR: 0.45, fl: [0.14, 0], fr: [-0.12, 0.02] });
      const f: Partial<Key> = { l: F, r: F, look: 0.5 };
      put('hoist', { t: h[3] + 12, p: pullA, ...f }, { t: h[3] + 19, p: pullB, ...f, rate: 40 }, { t: h[3] + 26, p: pullA, ...f }, { t: h[3] + 33, p: pullB, ...f, rate: 40 }, { t: last - 13, p: pullA, ...f }, { t: last - 6, p: jump, ...f, air: true }, { t: last, p: drop, hit: true, l: F, r: F, limb: Limb.HandL }, { t: last + 16, p: drop, l: F, r: F, look: 0.7 }, { t: len, p: done, l: Hand.Ready, r: F });
      break;
    }
  }
  return { key, plan, hits, len, own, meet: h.map((_, k) => plan.acts.find((a) => a.k === k)?.gap ?? 1), at: -1, was: 1e9, last: mk({}), from: mk({}) };
}

/** What the sequence needs from poses.ts: write the pose of an ordinary move, `tick` ticks in, `up` metres off the floor, wound up out of `from`. */
export type PlaySlot = (slot: MoveSlot, tick: number, up: number, from: Pose) => void;

const _way = { gap: 1, up: 0 };
/** Where the hero stands on tick `t`: from one mark to the next, arriving at speed where a blow lands. */
export function wayAt(f: Finale, t: number) {
  const { way } = f.plan, H = f.hits;
  let t0 = -1, g0 = way[0]?.gap ?? 1, t1 = 1e9, g1 = g0, blow = false;
  const mark = (at: number, g: number, hit: boolean) => { if (at <= t && at > t0) { t0 = at; g0 = g; } if (at > t && at < t1) { t1 = at; g1 = g; blow = hit; } };
  for (const w of way) if (w.gap !== undefined) mark(w.t, w.gap, false);
  for (let k = 0; k < H.length; k++) mark(H[k], f.meet[k], true);
  if (t1 > 1e8) g1 = g0;
  const u = t1 > 1e8 ? 0 : clamp01((t - Math.max(0, t0)) / Math.max(1, t1 - Math.max(0, t0)));
  _way.gap = g0 + (g1 - g0) * (blow ? u * u * (1.5 - 0.5 * u) : ease(u));
  let a0 = 0, u0 = 0, a1 = 1e9, u1 = 0;
  for (const w of way) if (w.up !== undefined) { if (w.t <= t) { a0 = w.t; u0 = w.up; } else if (w.t < a1) { a1 = w.t; u1 = w.up; } }
  _way.up = a1 > 1e8 ? u0 : u0 + (u1 - u0) * ease((t - a0) / Math.max(1, a1 - a0));
  return _way;
}

const _his: Suffering = { n: -1, w: 0, x: 0, up: 0, yaw: 0, tip: 0, since: 0 };

export function finale(out: Pose, f: Finale, id: FighterId, t: number, info: AnimInfo, slot: PlaySlot, began: Pose | null) {
  const h = f.hits, last = h[h.length - 1], p = f.plan, n = actAt(p, t), a = p.acts[n], way = wayAt(f, t), gap = way.gap, up = way.up;
  if (n !== f.at || t < f.was) { f.from.set(f.at >= 0 && t >= f.was ? f.last : began ?? f.own[a.keys ?? '']?.[0].p ?? f.last); f.at = n; }
  f.was = t;
  if (a.slot) slot(a.slot, slotTick(id, a, h, t), up, f.from);
  else {
    const K = f.own[a.keys!];
    for (const c of [P.yaw, P.tumble, P.roll, P.spP, P.spW] as const) f.from[c] -= TAU * Math.round((f.from[c] - K[1].p[c]) / TAU);
    K[0].p = f.from; K[0].l = K[1].l; K[0].r = K[1].r;
    play(out, K, t, info);
  }
  if (a.low && a.k !== undefined) { const w = a.low * pulse(t, h[a.k] - 6, h[a.k] - 1, h[a.k] + 4, h[a.k] + 12); out[P.py] -= w; out[P.spX] += w; out[P.spZ] += 0.6 * w; out[P.aLx] -= w; }
  if (a.high && a.k !== undefined) out[P.aRx] += (a.high + (a.high > 0 ? 1.7 * Math.max(0, info.foe / info.size - 1) : 0)) * pulse(t, h[a.k] - 6, h[a.k] - 1, h[a.k] + 8, h[a.k] + 18);
  f.last.set(out);
  if (a.turn) { out[P.yaw] += Math.PI; info.look = 0; }
  info.life = 0; info.up = up; if (up > 0.05) info.planted = false;
  // (measured from where they stood; they may have been knocked away from there)
  info.close = 1; info.gap = gap - suffering(p, t, last, _his).x;
  if (t > last && t < last + 5) info.rate = 60;
  const at = (k: number) => h[k];
  switch (f.key) {
    case 'ironroot': info.glow = 0.3 + 1.0 * pulse(t, at(3) - 8, at(3), at(3) + 4, at(3) + 14) + 1.6 * pulse(t, last - 28, last - 4, last + 4, last + 30); break;
    case 'raze': info.glow = 0.4 + 1.4 * pulse(t, at(3), last - 6, last + 4, last + 24); break;
    // every blow he lands costs him another crack
    case 'kiln': { let k = 0; for (const x of h) if (t > x) k++; info.glow = 0.3 + 0.35 * k + 2.4 * pulse(t, at(3) + 4, last - 4, last + 4, last + 34) + (t > at(3) && t < last ? 0.25 * Math.sin(t * 0.42) : 0); if (t > at(3) + 8 && t < last) out[P.chX] += 0.012 * Math.sin(t * 2.6); break; }
    case 'zephyra': case 'quip': info.glow = 0.4 + 1.2 * pulse(t, last - 6, last, last + 6, last + 24); break;
    case 'helia': info.glow = 0.2 + 2.6 * pulse(t, at(3) + 10, last - 10, last + 8, last + 30); break;
    case 'foldwalker': {
      // edge on through the fold, each time he is suddenly somewhere else
      let gone = 0; for (const x of [31, 50, 72, 98]) gone = Math.max(gone, pulse(t, x - 5, x - 1, x, x + 5));
      info.thin = 1 - 0.96 * gone; info.glow = gone * 1.4 + 1.2 * pulse(t, last - 16, last - 2, last + 4, last + 20); break;
    }
    case 'tessel': info.glow = 0.3 + 1.2 * pulse(t, at(3) + 14, at(3) + 20, last + 2, last + 22); break;
    case 'ramjack': {
      const on = pulse(t, at(4) + 25, at(4) + 30, last + 4, last + 26); info.glow = 0.3 + 2.2 * on + pulse(t, at(4) - 6, at(4), at(4) + 3, at(4) + 12);
      if (t < last - 1) { out[P.chX] += on * 0.02 * Math.sin(t * 2.9); out[P.spZ] += on * 0.018 * Math.sin(t * 2.3); } break;
    }
    case 'thunderhead': info.glow = 0.3 + 2.2 * Math.max(pulse(t, at(3) - 10, at(3) - 3, at(3) + 4, at(3) + 10), pulse(t, at(3) + 14, last - 12, last + 4, last + 28)); info.lookX = -0.4 * Math.max(pulse(t, at(2) + 8, at(3) - 6, at(3) - 3, at(3)), pulse(t, at(3) + 6, at(3) + 12, last - 22, last - 12)); break;
  }
}

// ------------------------------------------------------------------ the rival

/** The poses of whoever takes it, on their own body. */
export interface SufferPoses { acts: Acts; moments: Moments; arched: Pose; launched: Pose; down: Pose; kneel: Pose; slump: Pose; pulled: Pose }
const poseOf = (ps: SufferPoses, r: Reel): Pose => (r === 'dazed' ? ps.acts.dazed : r === 'arched' ? ps.arched : r === 'launched' ? ps.launched : r === 'down' ? ps.down : r === 'kneel' ? ps.kneel : r === 'slump' ? ps.slump : r === 'pulled' ? ps.pulled : ps.moments[r]);
const FREE: ReadonlySet<Reel> = new Set<Reel>(['lift', 'launched', 'arched', 'down']);

/**
 * What the sequence does to the rival, over the pose `out` they were in.
 * Returns where they are drawn (away from the hero, and off the floor), or
 * null before the first blow.
 */
export function suffer(out: Pose, ps: SufferPoses, key: FinaleKey, hits: number[], t: number, info: AnimInfo): Suffering | null {
  const p = finalePlan(key), s = suffering(p, t, hits[hits.length - 1], _his);
  if (s.n < 0) return null;
  const a = p.takes[s.n], A = poseOf(ps, a.at), B = poseOf(ps, a.to), q = s.since;
  if (a.to === 'dazed') { for (let i = 0; i < POSE_N; i++) out[i] = A[i] + (out[i] - A[i]) * s.w; } // back to swaying where they stand
  else lerpPose(out, A, B, s.w);
  out[P.yaw] += s.yaw; out[P.tumble] += s.tip;
  // the shock of it runs out through the limbs
  const j = Math.exp(-q * 0.2) * Math.sin(Math.min(q, 12) * 0.9);
  out[P.aLz] += 0.25 * j; out[P.aRz] += 0.25 * j; out[P.hdX] -= 0.25 * j; out[P.hdZ] += (s.n % 2 ? 0.2 : -0.2) * j;
  // hung in the air, everything loose drifts
  if (s.up > 0.15) { out[P.aLx] += 0.12 * Math.sin(t * 0.13); out[P.aRx] += 0.12 * Math.sin(t * 0.11 + 1); out[P.kL] += 0.12 * Math.sin(t * 0.12 + 2); out[P.kR] += 0.12 * Math.sin(t * 0.1); }
  info.rate = q < 5 ? 70 : 26; info.look = 0; info.lookX = 0; info.life = 0; info.plantW = 0;
  info.planted = s.up < 0.03 && !(FREE.has(a.at) && s.w < 0.7) && !(FREE.has(a.to) && s.w > 0.3);
  info.handL = info.handR = q < 14 ? Hand.Spread : Hand.Relaxed; info.handRate = 20;
  return s;
}
