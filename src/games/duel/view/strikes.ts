/**
 * Close-combat strikes: the four keys (load, impact, carry-through, retract)
 * of every punch, elbow, knee and kick, for every hero.
 *
 * The rig stands side-on to the camera with the left side leading, so "lead"
 * is the left and "rear" the right (the side nearer the camera). A turning
 * kick turns the whole body with `yaw`, tips it with `roll` and swings the leg
 * out sideways, so that the shin really does come round and not up.
 */
import type { FighterId } from '../config/fighters';
import type { AnimId } from '../sim/types';
import type { Pose, PoseSpec } from './rig';

export type StrikeId = Extract<AnimId, 'cross' | 'hook' | 'backfist' | 'elbow' | 'palm' | 'shoulder' | 'headbutt' | 'knee' | 'frontkick' | 'roundhouse' | 'spinkick' | 'axekick' | 'flyknee' | 'slide' | 'leap'>;

/** Load, impact, carry-through, and (kicks) the leg folded back before it is put down. */
export interface StrikeSpec { a: PoseSpec; h: PoseSpec; f: PoseSpec; r?: PoseSpec }

/** Strikes that take a foot off the floor. */
export const OFF_FLOOR: ReadonlySet<AnimId> = new Set<AnimId>(['kick', 'knee', 'frontkick', 'roundhouse', 'spinkick', 'axekick', 'flyknee', 'slide', 'leap']);

/** Turning kicks thrown with the lead (left) leg, so the hero opens towards the camera instead of showing a caped back. */
export const LEAD_ROUND: ReadonlySet<FighterId> = new Set<FighterId>(['helia', 'foldwalker', 'ramjack']);

export function strikeSpecs(id: FighterId, S: PoseSpec, lead: number, rear: number, hipY: number): Record<StrikeId, StrikeSpec> {
  const py = S.py ?? 0, spear = id === 'foldwalker' || id === 'thunderhead', knives = id === 'zephyra', big = id === 'ironroot' || id === 'ramjack';
  // How deep they sit into a punch, and how far the hips and shoulders turn through it.
  const sink = big ? 0.08 : knives ? 0.06 : 0.04, twist = big ? 1.1 : id === 'helia' ? 0.95 : 1;
  const w = knives ? 0.35 : 0;
  // The hand that is not hitting stays by the jaw. The spear's shaft stays in the right hand; the left comes off it to strike.
  const gL: PoseSpec = { aLx: 1.05, aLz: 0.3, aLy: -0.35, eL: 2.25, aLt: 0, aLb: 0, grL: spear ? 1 : 0, grD: 0.42 };
  const gR: PoseSpec = spear ? { aRx: -0.35, aRz: 0.5, eR: 1.35, spP: 0.75, spW: 0.1 } : { aRx: 0.95, aRz: 0.32, aRy: -0.3, eR: 2.25, aRt: 0, aRb: 0 };
  const flat: PoseSpec = { aLt: 0, aRt: 0, aLb: 0, aRb: 0 };
  const o = {} as Record<StrikeId, StrikeSpec>;

  // Rear straight: the back heel turns out, the hip arrives before the fist, the chin tucks behind the shoulder.
  o.cross = {
    a: { ...flat, ...gL, px: -0.05, py: py - sink, pelY: -0.85, chY: -0.45, spX: 0.1, aRx: 0.75, aRz: 0.4, eR: 2.25, wR: 0 },
    h: { ...flat, ...gL, px: 0.2, py: py - sink - 0.03, pelY: 0.45 * twist, chY: 0.55 * twist, spX: 0.24, chX: 0.06, spZ: -0.05, aRx: 1.86, aRz: 0.1, aRy: 0.85, eR: big ? 0.16 : 0.04, wR: w, fl: [lead + 0.18, 0], fr: [rear + 0.12, 0.07] },
    f: { ...flat, ...gL, px: 0.2, py: py - sink - 0.03, pelY: 0.5 * twist, chY: 0.62 * twist, spX: 0.26, chX: 0.06, aRx: 1.72, aRz: 0.14, aRy: 0.7, eR: 0.45, wR: w, fl: [lead + 0.18, 0], fr: [rear + 0.12, 0.07] },
  };
  // Lead hook: loaded by the cross, elbow level with the fist, the whole trunk swings it across.
  o.hook = {
    a: { ...flat, ...gR, px: 0.06, py: py - sink - 0.05, pelY: 0.4, chY: 0.55, spX: 0.24, spZ: 0.14, aLx: 0.25, aLz: 1.0, aLy: 0.25, eL: 1.5, grL: 0, fl: [lead + 0.1, 0], fr: [rear + 0.08, 0.02] },
    h: { ...flat, ...gR, px: 0.2, py: py - sink, pelY: -0.75 * twist, chY: -0.5 * twist, spX: 0.14, spZ: -0.06, aLx: 0.12, aLz: 1.5, aLy: -0.62, eL: 1.35, wL: w, grL: 0, fl: [lead + 0.18, 0.05], fr: [rear + 0.1, 0] },
    f: { ...flat, ...gR, px: 0.18, py: py - sink, pelY: -0.95 * twist, chY: -0.75 * twist, spX: 0.14, spZ: -0.08, aLx: 0.12, aLz: 1.42, aLy: -0.95, eL: 1.65, wL: w, grL: 0, fl: [lead + 0.18, 0.05], fr: [rear + 0.1, 0] },
  };
  // Backfist: the elbow points first, then the forearm unrolls. The spearman lets go with the shaft instead: the butt whips over.
  o.backfist = spear ? {
    a: { ...flat, px: -0.04, py: py - 0.05, pelY: -0.95, chY: -0.5, spX: 0.08, aRx: 0.55, aRz: 0.7, eR: 1.7, spP: 0.5, spW: 0.35, slide: 0.1, grL: 1, grD: 0.3 },
    h: { ...flat, px: 0.2, py: py - 0.05, pelY: 0.25, chY: 0.6, spX: 0.22, aRx: 1.62, aRz: 0.3, aRy: -0.2, eR: 0.35, spP: 0.1, spW: 2.95, slide: 0.05, grL: 0, aLx: -0.25, aLz: 0.6, eL: 1.3, fl: [lead + 0.2, 0], fr: [rear + 0.08, 0.05] },
    f: { ...flat, px: 0.2, py: py - 0.05, pelY: 0.35, chY: 0.75, spX: 0.22, aRx: 1.4, aRz: 0.35, aRy: -0.3, eR: 0.5, spP: -0.1, spW: 3.2, slide: 0.05, grL: 0, aLx: -0.3, aLz: 0.6, eL: 1.3, fl: [lead + 0.2, 0], fr: [rear + 0.08, 0.05] },
  } : {
    a: { ...flat, ...gR, px: 0, py: py - sink, pelY: 0.35, chY: 0.6, spX: 0.2, aLx: 0.35, aLz: 1.35, aLy: -1.55, eL: 2.35 },
    h: { ...flat, ...gR, px: 0.18, py: py - 0.02, pelY: -0.8, chY: -0.55, spX: 0.02, spZ: 0.1, aLx: 0.2, aLz: 1.55, aLy: -0.1, eL: 0.12, wL: w, aLt: -0.4, aRx: 0.55, aRz: 0.45, fl: [lead + 0.18, 0], fr: [rear + 0.06, 0] },
    f: { ...flat, ...gR, px: 0.18, py: py - 0.02, pelY: -0.95, chY: -0.75, spX: 0, spZ: 0.1, aLx: 0.15, aLz: 1.35, aLy: 0.15, eL: 0.4, wL: w, aLt: -0.4, aRx: 0.55, aRz: 0.45, fl: [lead + 0.18, 0], fr: [rear + 0.06, 0] },
  };
  // Stepping elbow: fist to the own chest, forearm level, the point of the elbow cutting across.
  o.elbow = {
    a: { ...flat, ...gL, px: 0, py: py - sink, pelY: -0.8, chY: -0.45, spX: 0.16, aRx: 0.35, aRz: 1.15, aRy: 0.3, eR: 2.35 },
    h: { ...flat, ...gL, px: 0.34, py: py - sink - 0.02, pelY: 0.5, chY: 0.7, spX: 0.24, spZ: -0.06, aRx: 0.2, aRz: 1.52, aRy: -0.42, eR: 2.4, fl: [lead + 0.34, 0], fr: [rear + 0.24, 0.07] },
    f: { ...flat, ...gL, px: 0.34, py: py - sink - 0.02, pelY: 0.65, chY: 0.95, spX: 0.26, spZ: -0.08, aRx: 0.2, aRz: 1.4, aRy: -0.75, eR: 2.4, fl: [lead + 0.34, 0], fr: [rear + 0.24, 0.07] },
  };
  // Palm to the breastbone out of a deep step, fingers back, the other hand drawn to the hip.
  o.palm = {
    a: { px: -0.08, py: py - 0.08, pelY: -0.9, chY: -0.5, spX: 0.1, aRx: -0.35, aRz: 0.45, eR: 2.0, aRt: 0.6, aRb: 0.7, aLx: 1.45, aLz: 0.15, eL: 0.5, aLt: 0.8, aLb: 0.6, grL: 0 },
    h: { px: 0.26, py: py - 0.15, pelY: 0.4, chY: 0.55, spX: 0.16, aRx: 1.7, aRz: 0.08, aRy: 0.85, eR: 0.06, aRt: 1.5, aRb: 1.3, aLx: -0.55, aLz: 0.4, eL: 1.7, aLt: 0, aLb: 0, grL: 0, fl: [lead + 0.32, 0], fr: [rear, 0.03] },
    f: { px: 0.28, py: py - 0.15, pelY: 0.48, chY: 0.65, spX: 0.2, aRx: 1.72, aRz: 0.08, aRy: 0.95, eR: 0.12, aRt: 1.5, aRb: 1.3, aLx: -0.55, aLz: 0.4, eL: 1.7, aLt: 0, aLb: 0, grL: 0, fl: [lead + 0.32, 0], fr: [rear, 0.03] },
  };
  // Shoulder barge: short, from the legs, the arm folded away out of danger.
  o.shoulder = {
    a: { ...flat, px: -0.12, py: py - 0.14, pelY: -0.55, chY: -0.1, spX: 0.22, aLx: 0.5, aLz: 0.2, eL: 2.2, aRx: 0.4, aRz: 0.4, eR: 1.9, grL: spear ? 1 : 0, fr: [rear - 0.06, 0] },
    h: { ...flat, px: 0.4, py: py - 0.16, pelY: -1.0, chY: -0.55, spX: 0.42, spZ: 0.42, chZ: 0.14, aLx: 0.3, aLz: 0.3, aLy: -0.7, eL: 2.3, aRx: 0.3, aRz: 0.5, eR: 1.7, grL: 0, fl: [lead + 0.36, 0], fr: [rear + 0.08, 0.05] },
    f: { ...flat, px: 0.42, py: py - 0.12, pelY: -1.05, chY: -0.6, spX: 0.32, spZ: 0.3, aLx: 0.3, aLz: 0.4, aLy: -0.6, eL: 2.2, aRx: 0.25, aRz: 0.5, eR: 1.6, grL: 0, fl: [lead + 0.36, 0], fr: [rear + 0.08, 0.05] },
  };
  // Hands take hold, the back bows, the brow drives through.
  o.headbutt = {
    a: { ...flat, px: 0.02, py: py + 0.01, pelY: -0.1, chY: 0, spX: -0.24, chX: -0.18, hdX: -0.4, aLx: 1.35, aLz: 0.25, eL: 0.65, aRx: 1.3, aRz: 0.25, eR: 0.65, grL: 0 },
    h: { ...flat, px: 0.3, py: py - 0.1, pelY: 0, chY: 0, spX: 0.42, chX: 0.16, hdX: 0.12, aLx: 1.2, aLz: 0.35, eL: 1.75, aRx: 1.15, aRz: 0.35, eR: 1.75, grL: 0, fl: [lead + 0.26, 0], fr: [rear + 0.08, 0.05] },
    f: { ...flat, px: 0.28, py: py - 0.11, pelY: 0, chY: 0, spX: 0.46, chX: 0.16, hdX: 0.05, aLx: 1.0, aLz: 0.4, eL: 1.8, aRx: 0.95, aRz: 0.4, eR: 1.8, grL: 0, fl: [lead + 0.26, 0], fr: [rear + 0.08, 0.05] },
  };

  // ---- knees and feet: chamber, snap, fold back, put down
  const up = Math.min(0, py) + 0.03; // standing tall on the support leg
  const reachIn: PoseSpec = { aLx: 1.75, aLz: 0.2, eL: 0.6, aLt: 0.6, aRx: 1.7, aRz: 0.2, eR: 0.6, aRt: 0.6, grL: 0 };
  const pullDown: PoseSpec = { aLx: 0.75, aLz: 0.4, eL: 1.5, aLt: 0.6, aRx: 0.7, aRz: 0.4, eR: 1.5, aRt: 0.6, grL: 0 };
  const shaftUp: PoseSpec = spear ? { aRx: 0.5, aRz: 0.7, eR: 1.5, spP: 1.15, spW: 0.1 } : {};
  o.knee = {
    a: { ...flat, ...reachIn, ...shaftUp, px: 0.04, py: py - 0.05, pelY: -0.45, chY: -0.05, spX: 0.24, fr: [rear - 0.05, 0.04] },
    h: { ...flat, ...pullDown, ...shaftUp, px: 0.34, py: up + 0.02, pelX: -0.2, pelY: 0.3, chY: -0.15, spX: -0.14, chX: 0.08, fl: [lead + 0.02, 0.07], fr: undefined, tRx: 1.98, tRz: 0.02, kR: 2.3, fR: 0.9 },
    f: { ...flat, ...pullDown, ...shaftUp, px: 0.33, py: up + 0.02, pelX: -0.2, pelY: 0.35, chY: -0.15, spX: -0.1, chX: 0.08, fl: [lead + 0.02, 0.06], fr: undefined, tRx: 1.85, tRz: 0.02, kR: 2.25, fR: 0.8 },
    r: { ...flat, ...gL, ...gR, px: 0.18, py: up, pelY: 0, spX: 0.06, fl: [lead, 0], fr: undefined, tRx: 1.1, kR: 1.7, fR: 0.3 },
  };
  o.frontkick = {
    a: { ...flat, ...gL, ...gR, px: 0, py: up - 0.02, pelY: -0.1, chY: -0.1, spX: 0.02, fl: [0.1, 0], fr: undefined, tRx: 2.0, tRz: 0.02, kR: 2.3, fR: -0.2 },
    h: { ...flat, ...gL, ...gR, px: 0.24, py: up - 0.01, pelX: -0.3, pelY: 0.35, chY: -0.25, spX: -0.28, chX: 0.12, fl: [0.12, 0.03], fr: undefined, tRx: 1.55, tRz: 0.02, kR: 0.03, fR: -0.25 },
    f: { ...flat, ...gL, ...gR, px: 0.26, py: up - 0.02, pelX: -0.3, pelY: 0.4, chY: -0.25, spX: -0.24, chX: 0.12, fl: [0.12, 0.02], fr: undefined, tRx: 1.5, tRz: 0.02, kR: 0.12, fR: -0.25 },
    r: { ...flat, ...gL, ...gR, px: 0.12, py: up, pelY: 0.1, spX: 0, fl: [0.12, 0], fr: undefined, tRx: 1.75, kR: 2.0, fR: 0.2 },
  };
  // Turning kick: support foot pivots, the hip rolls over, the shin whips flat through the target and folds back.
  const L = LEAD_ROUND.has(id), T = L ? -1 : 1; // turn towards the camera for the lead leg, away for the rear one
  const stand = (lean: number, z: number, lift = 0): PoseSpec => (L ? { fr: [z, lift], tRz: lean } : { fl: [z, lift], tLz: lean });
  const swing = (x: number, z: number, k: number, f: number): PoseSpec => (L ? { fl: undefined, tLx: x, tLz: z, kL: k, fL: f } : { fr: undefined, tRx: x, tRz: z, kR: k, fR: f });
  const armsRound: PoseSpec = spear ? { aRx: 0.3, aRz: 0.9, eR: 1.4, spP: 1.0, spW: -0.4, grL: 0, aLx: 0.9, aLz: 0.5, eL: 1.9 }
    : L ? { aLx: 0.15, aLz: 0.65, eL: 0.7, aRx: 1.15, aRz: 0.3, aRy: -0.35, eR: 2.2, grL: 0 } : { aRx: 0.15, aRz: 0.65, eR: 0.7, aLx: 1.15, aLz: 0.3, aLy: -0.35, eL: 2.2, grL: 0 };
  const tall = id === 'helia' ? 0.22 : id === 'tessel' ? 0.12 : 0; // some go for the head
  o.roundhouse = {
    a: { ...flat, ...armsRound, px: 0, py: up - 0.04, yaw: 0.55 * T, roll: -0.25 * T, pelY: 0, spY: 0, chY: 0.1 * T, spX: 0.1, ...stand(0.25, 0.04), ...swing(1.15, 0.7, 2.25, 0.8) },
    h: { ...flat, ...armsRound, px: 0.16, py: up - 0.05, yaw: 1.42 * T, roll: -(0.62 + tall) * T, pelY: 0, chY: -0.35 * T, spX: 0.05, spZ: 0.24 * T, ...stand(0.62 + tall, 0.05, 0.02), ...swing(0.12, 1.0, 0.06, 0.75) },
    f: { ...flat, ...armsRound, px: 0.16, py: up - 0.05, yaw: 1.72 * T, roll: -(0.58 + tall) * T, pelY: 0, chY: -0.45 * T, spX: 0.05, spZ: 0.24 * T, ...stand(0.58 + tall, 0.05, 0.02), ...swing(0.3, 0.95, 0.35, 0.75) },
    r: { ...flat, ...armsRound, px: 0.08, py: up - 0.03, yaw: 0.9 * T, roll: -0.28 * T, pelY: 0, chY: 0, spX: 0.1, ...stand(0.28, 0.05), ...swing(1.1, 0.6, 2.1, 0.7) },
  };
  // Spinning back kick: turn the back, look over the shoulder, drive the heel straight out. `yaw` is driven by the clock (see poses.ts).
  const tuck: PoseSpec = spear ? { aRx: 0.7, aRz: 0.5, eR: 1.9, spP: 1.2, spW: 0, grL: 0, aLx: 0.6, aLz: 0.3, aLy: -0.6, eL: 2.2 } : { aLx: 0.6, aLz: 0.3, aLy: -0.6, eL: 2.2, aRx: 0.55, aRz: 0.35, aRy: -0.5, eR: 2.15, grL: 0 };
  o.spinkick = {
    a: { ...flat, ...tuck, px: 0.06, py: up - 0.08, pelY: 0, chY: -0.35, spX: 0.25, fl: [0.08, 0], fr: undefined, tRx: 1.15, tRz: 0, kR: 2.2, fR: 0 },
    h: { ...flat, ...tuck, px: 0.18, py: up - 0.05, tumble: 0.72, pelY: 0, chY: -0.35, spX: 0.05, fl: undefined, tLx: 0.78, kL: 0.12, fL: 0.05, fr: undefined, tRx: -0.8, tRz: 0.02, kR: 0.06, fR: -0.15 },
    f: { ...flat, ...tuck, px: 0.2, py: up - 0.05, tumble: 0.7, pelY: 0, chY: -0.4, spX: 0.05, fl: undefined, tLx: 0.76, kL: 0.12, fL: 0.05, fr: undefined, tRx: -0.72, tRz: 0.08, kR: 0.25, fR: -0.1 },
    r: { ...flat, ...gL, ...gR, px: 0.1, py: up - 0.05, tumble: 0.1, pelY: 0, chY: -0.1, spX: 0.15, fl: [0.1, 0], fr: undefined, tRx: 0.9, tRz: 0.25, kR: 1.7, fR: 0.2 },
  };
  // Axe kick: the leg goes up past the face, then the heel drops with the hips behind it.
  o.axekick = {
    a: { ...flat, ...gL, ...gR, aLz: 0.7, eL: 1.4, px: 0.04, py: up, pelX: -0.35, pelY: 0.3, chY: -0.25, spX: -0.12, chX: 0.1, fl: [0.06, 0.05], fr: undefined, tRx: 2.85, tRz: 0.05, kR: 0.1, fR: 0.2 },
    h: { ...flat, ...gL, ...gR, aRx: 0.1, aRz: 0.8, eR: 1.0, px: 0.22, py: up - 0.05, pelX: -0.1, pelY: 0.35, chY: -0.3, spX: 0.12, chX: 0.1, fl: [0.1, 0.02], fr: undefined, tRx: 2.0, tRz: 0.03, kR: 0.06, fR: -0.35 },
    f: { ...flat, ...gL, ...gR, aRx: 0, aRz: 0.8, eR: 1.0, px: 0.3, py: py - 0.12, pelX: 0.1, pelY: 0.4, chY: -0.3, spX: 0.34, chX: 0.12, fl: [0.02, 0.05], fr: [0.72, 0] },
  };
  // Both feet leave the floor, the rear knee climbs into the chest, hands pull the target onto it.
  o.flyknee = {
    a: { ...flat, ...reachIn, ...shaftUp, px: 0.02, py: py - 0.2, pelY: -0.35, chY: -0.05, spX: 0.42, aLx: 0.6, aRx: 0.4, fl: [lead, 0], fr: [rear, 0.05] },
    h: { ...flat, ...pullDown, ...shaftUp, px: 0.3, py: 0.32, tumble: -0.05, pelX: -0.2, pelY: 0.25, chY: -0.1, spX: -0.12, fl: undefined, tLx: -0.3, tLz: 0.05, kL: 1.0, fL: 0.9, fr: undefined, tRx: 2.05, tRz: 0.02, kR: 2.35, fR: 0.9 },
    f: { ...flat, ...pullDown, ...shaftUp, px: 0.32, py: 0.26, pelX: -0.15, pelY: 0.3, chY: -0.1, spX: 0, fl: undefined, tLx: -0.1, tLz: 0.05, kL: 1.0, fL: 0.7, fr: undefined, tRx: 1.8, tRz: 0.02, kR: 2.2, fR: 0.7 },
  };
  // Along the floor on one hip: leading foot low and straight, the other leg folded under, a hand down behind.
  const floor = -(hipY - 0.12);
  o.slide = {
    a: { ...flat, px: -0.05, py: py - 0.3, tumble: -0.15, pelY: -0.3, chY: -0.1, spX: 0.4, aLx: 0.8, aLz: 0.4, eL: 1.0, aRx: -0.4, aRz: 0.6, eR: 0.8, grL: 0, fl: [0.1, 0.05], fr: [0.0, 0.03] },
    h: { ...flat, px: 0.02, py: floor, tumble: -0.62, pelY: -0.25, chY: 0.1, spX: 0.24, chX: 0.12, aLx: 1.2, aLz: 0.5, eL: 0.9, ...(spear ? { aRx: 0.35, aRz: 0.9, eR: 1.1, spP: 0.35, slide: 0.35 } : { aRx: -0.75, aRz: 0.5, eR: 0.35 }), grL: 0, fl: undefined, tLx: 1.72, tLz: 0.22, kL: 2.4, fL: 0.05, fr: undefined, tRx: 0.86, tRz: 0.04, kR: 0.04, fR: -0.2 },
    f: { ...flat, px: 0.05, py: floor, tumble: -0.55, pelY: -0.25, chY: 0.1, spX: 0.26, chX: 0.12, aLx: 1.0, aLz: 0.55, eL: 1.0, ...(spear ? { aRx: 0.35, aRz: 0.9, eR: 1.1, spP: 0.35, slide: 0.35 } : { aRx: -0.8, aRz: 0.5, eR: 0.35 }), grL: 0, fl: undefined, tLx: 1.72, tLz: 0.22, kL: 2.4, fL: 0.05, fr: undefined, tRx: 0.92, tRz: 0.04, kR: 0.08, fR: -0.2 },
    r: { ...flat, ...gL, ...gR, px: 0.12, py: -0.34, tumble: 0, pelY: -0.3, spX: 0.5, fl: [0.3, 0], fr: [-0.2, 0.05] },
  };
  // Off the back foot, fist behind the ear, over the top and down.
  o.leap = {
    a: { ...flat, px: -0.06, py: py - 0.16, pelY: -0.95, chY: -0.6, spX: 0.05, chX: -0.1, aRx: 1.9, aRz: 0.95, eR: 2.0, ...gL, aLx: 1.5, eL: 0.7, grL: 0, fl: [lead, 0], fr: [rear - 0.05, 0] },
    h: { ...flat, px: 0.3, py: 0.2, tumble: 0.12, pelY: 0.4, chY: 0.6, spX: 0.42, chX: 0.12, aRx: 1.85, aRz: 0.3, aRy: 0.6, eR: big ? 0.3 : 0.18, wR: w, aLx: -0.45, aLz: 0.6, eL: 1.3, grL: 0, spP: 0.3, fl: undefined, tLx: 1.25, kL: 1.5, fL: 0.3, fr: undefined, tRx: -0.5, kR: 0.75, fR: 0.8 },
    f: { ...flat, px: 0.34, py: 0.04, tumble: 0.1, pelY: 0.55, chY: 0.8, spX: 0.6, chX: 0.16, aRx: 1.1, aRz: 0.2, aRy: -0.5, eR: 0.4, wR: w, aLx: -0.5, aLz: 0.6, eL: 1.3, grL: 0, spP: 0.2, fl: undefined, tLx: 0.95, kL: 1.0, fL: 0.1, fr: undefined, tRx: -0.45, kR: 0.7, fR: 0.7 },
  };
  // Stone and steel do not fold as tight as bare arms.
  if (big) for (const k in o) for (const p of Object.values(o[k as StrikeId]) as PoseSpec[]) { if ((p.eL ?? 0) > 2.05) p.eL = 2.05; if ((p.eR ?? 0) > 2.05) p.eR = 2.05; p.aLz = Math.max(p.aLz ?? 0, 0.14); p.aRz = Math.max(p.aRz ?? 0, 0.14); }
  return o;
}

export type StrikeKeys = Record<StrikeId, { a: Pose; h: Pose; h2: Pose; f: Pose; r?: Pose }>;
