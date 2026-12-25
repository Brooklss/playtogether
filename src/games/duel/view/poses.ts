/**
 * Every pose a fighter can strike, and the function that turns a fighter's
 * simulation state into the pose to aim for this frame. How the body gets
 * there (springs, lag, impacts, footwork) is motion.ts.
 *
 * An attack has four keys: anticipation `a`, strike `h`, where the strike
 * drifts to while it is held `f`, and an alternate strike `h2` for moves that
 * repeat. Between them every part of the body runs on its own clock: the hips
 * go first, then belly, chest, shoulder, elbow and hand, so each blow travels
 * up through the figure.
 */
import type { FighterId } from '../config/fighters';
import type { AnimId, FighterState, MoveDef, MoveSlot } from '../sim/types';
import { P, POSE_N, copyLegs, legIK, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';

export interface AnimKeys { a: Pose; h: Pose; h2: Pose; f: Pose }

/** Attack keys beyond the plain AnimIds: the same kind of move done high, low, long or in the air. */
type KeyId = AnimId | 'slashHeavy' | 'slashLow' | 'slashAir' | 'stabLow' | 'stabHeavy' | 'stabLong' | 'stabAir' | 'eyebeamAir' | 'haul' | 'highNoon';

export interface PoseSet {
  stance: Pose; crouch: Pose; block: Pose; crouchBlock: Pose;
  rise: Pose; fall: Pose; dash: Pose; backdash: Pose; hover: Pose; pulled: Pose; arched: Pose;
  hit: Pose; hitLow: Pose; launched: Pose; down: Pose; kneel: Pose; slump: Pose; thrown: Pose;
  win: Pose; salute: Pose;
  keys: Record<KeyId, AnimKeys>;
  lead: number; rear: number;
}

/** Which limb draws the swing trail (HandR = the right fist, nearer the camera). */
export const enum Limb { None = 0, HandL = 1, HandR = 2, FootL = 3, FootR = 4 }

/** What the driver tells the model besides the pose. */
export interface AnimInfo {
  /** Stiffness of the joint springs (1/s): how fast the body answers. */
  rate: number;
  /** The same for the legs alone, when they are walking or running (0 = as the rest). */
  legs: number;
  limb: Limb;
  /** 0 = before the swing, 1 = in it (startup end … early recovery). */
  swing: number;
  /** Body scale for 'vanish' (1 = normal). */
  vis: number;
  /** 'startup' | 'active' | 'recovery' as 0/1/2, -1 when not attacking. */
  phase: number;
  /** 0…1 through the current phase. */
  u: number;
  /** How open each hand is (0 = fist, 1 = open palm). */
  openL: number;
  openR: number;
  /** Feet stand on the floor (the model keeps them there and lifts them to step). */
  planted: boolean;
  /** How strongly the head turns to face the rival (0…1), and its pitch when it does (+ = down). */
  look: number;
  lookX: number;
  /** The right hand's dagger has been thrown. */
  thrown: boolean;
}

export const newAnimInfo = (): AnimInfo => ({ rate: 14, legs: 0, limb: Limb.None, swing: 0, vis: 1, phase: -1, u: 0, openL: 0, openR: 0, planted: true, look: 0.8, lookX: 0, thrown: false });

export const ANIM_LIMB: Record<AnimId, Limb> = {
  jab: Limb.HandL, strike: Limb.HandR, kick: Limb.FootL, sweep: Limb.FootR, uppercut: Limb.HandR, overhead: Limb.HandR,
  lunge: Limb.HandR, spin: Limb.HandR, slam: Limb.HandR, cast: Limb.HandR, throw: Limb.HandR, airkick: Limb.FootL,
  dive: Limb.HandR, flurry: Limb.HandR, vanish: Limb.None, crown: Limb.HandR,
  slash: Limb.HandR, stab: Limb.HandR, toss: Limb.HandR, eyebeam: Limb.None, tether: Limb.HandR, summon: Limb.HandR, blast: Limb.HandR, rise: Limb.HandR, salvo: Limb.None,
};

/** Reach the plain animation already covers; anything longer steps the body in. */
const BASE_REACH: Partial<Record<AnimId, number>> = {
  jab: 0.8, strike: 1.1, kick: 1.0, sweep: 1.1, uppercut: 0.7, overhead: 1.0, lunge: 1.3, spin: 0.9,
  throw: 0.8, airkick: 1.0, slash: 1.0, flurry: 1.2,
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const easeOut = (t: number) => { const u = clamp01(t); return 1 - (1 - u) * (1 - u) * (1 - u); };

/** Ticks each channel runs behind (+) or ahead (-) of the move's own clock. */
const DELAY = (() => {
  const d = new Float32Array(POSE_N);
  const set = (v: number, ...k: number[]) => { for (const i of k) d[i] = v; };
  set(-1.6, P.px, P.py, P.yaw, P.tumble, P.roll, P.pelX, P.pelY, P.pelZ);
  set(-1.2, P.tLx, P.tLz, P.tRx, P.tRz); set(-0.5, P.kL, P.kR); set(0.1, P.fL, P.fR);
  set(-0.9, P.spX, P.spY, P.spZ); set(-0.4, P.chX, P.chY, P.chZ);
  set(0, P.aLx, P.aLz, P.aLy, P.aRx, P.aRz, P.aRy, P.spP, P.spW, P.grL, P.grD);
  set(0.5, P.eL, P.eR, P.slide); set(0.9, P.wL, P.wR, P.aLt, P.aRt, P.aLb, P.aRb, P.flL, P.flR);
  return d;
})();

type Stand = PoseSpec & { fl: [number, number]; fr: [number, number] };

/**
 * Each fighter's own stance. The rig is side-on to the camera: the left leg
 * leads, the right arm is the one nearer the camera.
 */
function stanceOf(id: FighterId): Stand {
  const base = { py: -0.05, pelY: -0.4, spX: 0.06, chY: 0.05, aLz: 0.12, aRz: 0.18, tLz: 0.06, tRz: 0.06 };
  switch (id) {
    // A boulder with legs: wide and low, one stone fist forward and low, the other cocked by the hip.
    case 'ironroot': return { ...base, py: -0.15, pelY: -0.5, spX: 0.26, chX: 0.1, chY: 0.05, aLx: 0.75, eL: 1.35, aLz: 0.42, aLy: 0.1, aRx: 0.15, eR: 1.6, aRz: 0.55, aRy: -0.1, tLz: 0.2, tRz: 0.2, fl: [0.38, 0], fr: [-0.36, 0] };
    // Coiled and low on the balls of her feet, blades reversed: one drawn back high, one low in front.
    case 'zephyra': return { ...base, py: -0.12, pelY: -0.7, chY: -0.1, spX: 0.3, chX: 0.06, aLx: 1.0, eL: 1.15, aLz: 0.3, aLy: -0.25, wL: 0.25, aRx: -0.35, eR: 1.75, aRz: 0.75, aRy: 0.15, wR: 0.2, fl: [0.36, 0], fr: [-0.32, 0.05] };
    // Tall, open and unhurried: chest high, arms low and away from the body, palms turned out.
    case 'helia': return { ...base, py: -0.015, pelY: -0.35, chY: 0.05, spX: -0.08, chX: -0.06, aLx: 0.35, aLz: 0.42, eL: 0.45, aLt: -0.6, aLb: 0.3, aRx: 0.05, aRz: 0.5, eR: 0.5, aRt: -0.6, aRb: 0.3, fl: [0.16, 0], fr: [-0.17, 0] };
    // Side-on behind the spear: rear hand at the hip, lead hand on the shaft, point at the rival's throat.
    case 'foldwalker': return { ...base, py: -0.1, pelY: -0.85, chY: -0.15, spX: 0.1, chX: 0.02, aLx: 1.0, eL: 0.7, aLz: 0.15, aLy: 0.2, aRx: -0.5, eR: 1.3, aRz: 0.55, aRy: 0.1, spP: 0.16, spW: -0.03, grL: 1, grD: 0.52, slide: 0, fl: [0.38, 0], fr: [-0.34, 0] };
    // Technical: knees bent, launcher arm levelled along the line of fire, free hand steadying it.
    case 'tessel': return { ...base, py: -0.13, pelY: 0.15, chY: 0.2, spX: 0.18, chX: 0.06, aLx: 0.85, eL: 1.45, aLz: 0.18, aLy: -0.5, aRx: 0.95, eR: 0.75, aRz: 0.12, aRy: -0.15, aRt: 1.2, wR: 0.05, tLz: 0.1, tRz: 0.1, fl: [0.28, 0], fr: [-0.28, 0] };
    // Squared-up and heavy: forearm housings up and apart like a pair of rams.
    case 'ramjack': return { ...base, py: -0.09, pelY: -0.2, chY: -0.05, spX: 0.16, chX: 0.06, aLx: 0.95, eL: 1.75, aLz: 0.34, aLy: -0.05, aRx: 0.65, eR: 1.95, aRz: 0.4, aRy: -0.05, tLz: 0.16, tRz: 0.16, fl: [0.26, 0], fr: [-0.28, 0] };
  }
}

/** Victory poses. */
function winOf(id: FighterId, S: PoseSpec): PoseSpec {
  switch (id) {
    // Stone fists knocked together before the chest, chin up.
    case 'ironroot': return { ...S, py: -0.06, pelY: -0.1, chY: 0.05, spX: -0.1, chX: -0.12, hdX: -0.2, aLx: 0.3, aLz: 0.75, eL: 1.6, aLy: -0.6, aRx: 0.3, aRz: 0.75, eR: 1.6, aRy: -0.6, fl: [0.22, 0], fr: [-0.22, 0] };
    // One blade over her shoulder, the other pointed at the camera's floor, hip out.
    case 'zephyra': return { ...S, py: -0.015, spX: -0.08, chX: -0.05, pelY: -0.55, roll: 0.05, spZ: -0.1, hdX: -0.12, aRx: 1.9, aRz: 0.65, eR: 2.0, wR: 0.2, aLx: 0.35, aLz: 0.55, eL: 0.3, flL: 1, fl: [0.12, 0], fr: [-0.1, 0] };
    // Arms opened wide to the light, up on her toes.
    case 'helia': return { ...S, py: 0.02, spX: -0.16, chX: -0.14, pelY: -0.3, hdX: -0.3, aLx: 0.5, aLz: 1.35, eL: 0.25, aLt: -1.2, aRx: 0.5, aRz: 1.35, eR: 0.25, aRt: -1.2, fl: [0.08, 0.05], fr: [-0.08, 0.05] };
    // The spear planted upright beside him, free hand resting at the belt.
    case 'foldwalker': return { ...S, py: -0.01, spX: -0.04, chX: -0.03, chY: 0.05, hdX: 0.08, pelY: -0.45, aRx: 1.05, aRz: 0.55, eR: 0.75, spP: 1.5, spW: 0, slide: -0.5, grL: 0, aLx: -0.15, aLz: 0.55, eL: 1.5, aLy: -0.4, fl: [0.12, 0], fr: [-0.14, 0] };
    // Launcher blown cool by the shoulder, weight on one hip.
    case 'tessel': return { ...S, py: -0.02, spX: -0.05, pelY: -0.35, roll: 0.05, spZ: -0.08, aLx: -0.1, aLz: 0.6, aLy: -0.3, eL: 1.55, aRx: 0.95, aRz: 0.3, aRy: -0.2, eR: 2.0, aRt: 0.2, fl: [0.15, 0], fr: [-0.12, 0] };
    // Both rams up.
    case 'ramjack': return { ...S, py: -0.03, spX: -0.1, chX: -0.06, pelY: -0.15, hdX: -0.2, aRx: 2.2, aRz: 0.75, eR: 1.1, aLx: 2.2, aLz: 0.75, eL: 1.1, fl: [0.24, 0], fr: [-0.24, 0] };
  }
}

/** Hands held open in the stance (0 = fist, 1 = open), left and right. */
const OPEN: Record<FighterId, [number, number]> = { ironroot: [0, 0], zephyra: [0, 0], helia: [0.85, 0.85], foldwalker: [0, 0], tessel: [0.5, 0.35], ramjack: [0, 0] };

export function buildPoses(id: FighterId, d: Dims): PoseSet {
  const S = stanceOf(id), py = S.py ?? 0;
  const lead = S.fl[0], rear = S.fr[0];
  const leg = (d.L1 + d.L2) / 0.83;
  const spear = id === 'foldwalker', knives = id === 'zephyra', big = id === 'ironroot' || id === 'ramjack';
  const cy = -0.38 * leg;
  const mk = (o: PoseSpec) => makePose({ ...S, ...o }, d);
  const C: PoseSpec = { ...S, py: cy, spX: (S.spX ?? 0) + 0.28, fl: [lead + 0.05, 0], fr: [rear - 0.04, 0] };
  const AIR: PoseSpec = { ...S, py: 0, fl: undefined, fr: undefined, tLx: 0.55, kL: 1.0, fL: 0.3, tRx: 0.2, kR: 0.9, fR: 0.4, tLz: 0.08, tRz: 0.08 };
  const mkC = (o: PoseSpec) => makePose({ ...C, ...o }, d);
  const mkA = (o: PoseSpec) => makePose({ ...AIR, ...o }, d);
  const keys = {} as Record<KeyId, AnimKeys>;
  const key = (k: KeyId, a: Pose, h: Pose, f?: Pose, h2?: Pose) => { keys[k] = { a, h, f: f ?? h, h2: h2 ?? h }; };
  // The arm that is not hitting: guard for brawlers, still on the shaft for the spear.
  const offL: PoseSpec = spear ? {} : { aLx: 0.45, aLz: 0.55, eL: 1.5, aLt: 0, aLb: 0 };
  const plain: PoseSpec = { aRt: 0, aRb: 0, aLt: 0, aLb: 0 };
  const mkP = (o: PoseSpec) => mk({ ...plain, ...o });

  // ---- fists
  key('jab', mkP({ px: -0.04, pelY: -0.65, chY: -0.28, spX: 0.02, aLx: 0.55, eL: 2.2, aLz: 0.2 }),
    mkP({ px: 0.14, py: py - 0.03, pelY: -0.15 - 0.55, chY: -0.45, spX: 0.2, aLx: 1.74, aLz: 0.05, aLy: 0.1, eL: 0.05, aRx: 0.3, eR: 2.0, fl: [lead + 0.14, 0] }),
    mkP({ px: 0.12, pelY: -0.65, chY: -0.4, spX: 0.18, aLx: 1.62, eL: 0.28, aLz: 0.08, aRx: 0.35, eR: 2.0, fl: [lead + 0.14, 0] }));
  key('strike', mkP({ px: -0.12, py: py - 0.07, pelY: -0.95, chY: -0.75, spX: -0.02, spZ: 0.08, aRx: -0.55, aRz: 0.75, eR: 1.75, ...(spear ? {} : { aLx: 1.2, eL: 0.9, aLz: 0.2 }), fr: [rear - 0.04, 0] }),
    mkP({ px: 0.26, py: py - 0.12, pelY: 0.45, chY: 0.75, spX: 0.34, chX: 0.08, spZ: -0.06, aRx: 1.88, aRz: 0.2, aRy: -0.25, eR: big ? 0.3 : 0.12, ...offL, aLx: -0.35, fl: [lead + 0.26, 0], fr: [rear + 0.04, 0.05] }),
    mkP({ px: 0.28, py: py - 0.12, pelY: 0.6, chY: 1.0, spX: 0.36, aRx: 1.7, aRz: 0.05, aRy: -0.6, eR: 0.6, ...offL, aLx: -0.4, fl: [lead + 0.26, 0], fr: [rear + 0.04, 0.06] }));
  key('uppercut', mkC({ ...plain, py: cy - 0.03, pelY: -0.8, chY: -0.55, aRx: -0.45, aRz: 0.3, eR: 1.25, spX: 0.5, spZ: 0.1 }),
    mkP({ px: 0.1, py: 0.03, spX: -0.16, chX: -0.1, pelY: 0.25, chY: 0.6, hdX: -0.3, aRx: 2.55, aRz: 0.12, aRy: -0.2, eR: 0.5, flR: 1, ...offL, aLx: -0.3, fl: [lead + 0.08, 0], fr: [rear + 0.08, 0.13] }),
    mkP({ px: 0.1, py: 0.05, spX: -0.24, chX: -0.14, pelY: 0.4, chY: 0.75, hdX: -0.35, aRx: 2.95, aRz: 0.1, eR: 0.25, flR: 1, ...offL, aLx: -0.4, fl: [lead + 0.08, 0.02], fr: [rear + 0.1, 0.16] }));
  key('overhead', mkP({ py: py + 0.04, spX: -0.34, chX: -0.18, hdX: -0.1, aRx: 2.75, aLx: 2.75, eR: 1.1, eL: 1.1, aRz: 0.35, aLz: 0.35, grL: 0 }),
    mkP({ px: 0.16, py: py - 0.14, spX: 0.62, chX: 0.22, aRx: 1.1, aLx: 1.1, eR: 0.2, eL: 0.2, aRz: 0.18, aLz: 0.18, aRy: -0.2, aLy: -0.2, grL: 0, fl: [lead + 0.2, 0] }),
    mkP({ px: 0.18, py: py - 0.2, spX: 0.85, chX: 0.28, aRx: 0.6, aLx: 0.6, eR: 0.3, eL: 0.3, aRz: 0.22, aLz: 0.22, grL: 0, fl: [lead + 0.2, 0] }));
  // Shoulder first: the whole body behind the lead pauldron.
  key('lunge', mkP({ px: -0.16, py: py - 0.12, spX: 0.2, pelY: -0.9, chY: -0.4, aLx: 0.5, eL: 2.1, aLz: 0.2, aRx: -0.5, eR: 1.4, fr: [rear - 0.12, 0] }),
    mkP({ px: 0.34, py: py - 0.14, spX: 0.62, chX: 0.1, pelY: -1.0, chY: -0.45, spZ: 0.1, aLx: 0.65, aLz: 0.35, eL: 2.2, aLy: -0.5, aRx: -0.75, aRz: 0.35, eR: 1.0, fl: [0.78, 0], fr: [-0.42, 0.06] }));
  key('spin', mkP({ py: py - 0.18, spX: 0.3, chY: -0.7, aLx: 0.6, eL: 2.0, aRx: 0.6, eR: 1.8, aLy: -0.6, aRy: -0.6 }),
    mkP({ py: 0.04, spX: -0.1, pelY: 0, aLz: 1.35, aRz: 1.3, aRx: 0.9, aLx: 0.4, eL: 0.2, eR: 0.2, grL: 0, fl: undefined, fr: undefined, tLx: 0.3, kL: 0.5, tRx: 0.1, kR: 0.6, fL: 0.4, fR: 0.4 }));
  key('slam', mkP({ py: py + 0.05, spX: -0.38, chX: -0.2, hdX: -0.2, aRx: 2.85, aLx: 2.85, eR: 0.7, eL: 0.7, aRz: 0.3, aLz: 0.3, grL: 0 }),
    mkP({ px: 0.1, py: py - 0.32, spX: 0.95, chX: 0.25, pelY: -0.1, chY: 0, aRx: 0.85, aLx: 0.85, eR: 0.12, eL: 0.12, aRz: 0.16, aLz: 0.16, grL: 0, fl: [lead + 0.12, 0], fr: [rear - 0.06, 0] }),
    mkP({ px: 0.1, py: py - 0.35, spX: 1.0, chX: 0.28, pelY: -0.1, chY: 0, aRx: 0.7, aLx: 0.7, eR: 0.3, eL: 0.3, aRz: 0.24, aLz: 0.24, grL: 0, fl: [lead + 0.12, 0], fr: [rear - 0.06, 0] }));
  key('throw', mkP({ px: 0.2, py: py - 0.05, spX: 0.28, chY: 0.05, pelY: -0.1, aLx: 1.35, aRx: 1.3, eL: 0.5, eR: 0.5, aLz: 0.3, aRz: 0.3, grL: 0 }),
    mkP({ px: 0.0, py: py - 0.08, yaw: 0.55, spX: 0.2, spZ: -0.2, pelY: 0.4, chY: 0.85, aRx: 1.0, aRz: 0.35, eR: 0.5, aLx: 1.1, aLz: 0.4, eL: 0.6, grL: 0 }),
    mkP({ px: 0.0, py: py - 0.1, yaw: 0.7, spX: 0.35, spZ: -0.22, pelY: 0.5, chY: 0.95, aRx: 0.6, aRz: 0.55, eR: 0.35, aLx: 0.7, aLz: 0.6, eL: 0.4, grL: 0 }));

  // ---- legs: chamber the knee, snap, then bring it back
  key('kick', mkP({ px: -0.02, spX: -0.02, pelY: -0.6, fl: undefined, tLx: 1.6, kL: 2.2, fL: 0.4, tLz: 0.05, fr: [-0.02, 0], ...offL, aRx: 0.2, aRz: 0.5, eR: 1.7 }),
    mkP({ px: 0.1, py: py + 0.02, spX: -0.32, chX: -0.05, pelX: -0.12, pelY: -1.0, chY: 0.35, fl: undefined, tLx: 1.52, kL: 0.05, fL: -0.1, tLz: 0.05, fr: [-0.1, 0.03], ...offL, aLx: -0.2, aLz: 0.8, eL: 0.7, aRx: 0.5, aRz: 0.55, eR: 1.4 }),
    mkP({ px: 0.08, spX: -0.24, pelY: -0.8, chY: 0.2, fl: undefined, tLx: 1.45, kL: 0.6, fL: 0.1, tLz: 0.05, fr: [-0.1, 0], ...offL, aRz: 0.55, eR: 1.4 }));
  key('sweep', mkC({ ...plain, py: cy - 0.06, yaw: -0.4, spX: 0.5, chY: -0.4, ...(spear ? { spP: -0.1, spW: -0.9, grL: 1 } : { aLx: 0.6, aLz: 0.6 }) }),
    spear
      // the shaft itself scythes along the floor
      ? mkC({ py: cy - 0.08, px: 0.1, spX: 0.62, chY: 0.55, pelY: 0.1, aRx: 0.7, aRz: 0.35, eR: 0.35, spP: -0.32, spW: 0.35, slide: 0.12, grL: 1, grD: 0.4, fl: [lead + 0.2, 0] })
      : mkC({ ...plain, py: cy - 0.14, yaw: 0.55, spX: 0.5, pelY: 0, fr: undefined, tRx: 1.22, kR: 0.05, tRz: 0.3, fR: 0.2, fl: [0.12, 0], aLx: 0.35, aLz: 0.9, eL: 0.4, aRx: -0.2, aRz: 0.7, eR: 0.6 }),
    spear ? mkC({ py: cy - 0.08, px: 0.12, spX: 0.6, chY: 0.9, pelY: 0.3, aRx: 0.75, aRz: 0.2, eR: 0.4, spP: -0.28, spW: 0.95, slide: 0.12, grL: 1, grD: 0.4, fl: [lead + 0.2, 0] }) : undefined);
  key('airkick', mkA({ ...plain, tLx: 1.5, kL: 2.2, tRx: 1.0, kR: 2.1, spX: 0.2, chY: -0.2, ...offL, aRx: 0.3, eR: 1.6 }),
    mkA({ ...plain, spX: -0.3, pelX: -0.1, chY: 0.3, tLx: 0.95, kL: 0.05, fL: 0.35, tRx: 1.25, kR: 2.3, ...offL, aLx: -0.2, aLz: 0.8, eL: 0.6, aRx: 0.3, aRz: 0.7, eR: 0.9 }));

  // ---- casting
  key('cast', mkP({ px: -0.08, pelY: -0.7, chY: -0.55, spX: 0.02, aRx: -0.45, aRz: 0.4, eR: 1.3, aLx: 0.9, eL: 1.0, grL: 0 }),
    mkP({ px: 0.14, py: py - 0.05, pelY: 0.3, chY: 0.45, spX: 0.24, aRx: 1.7, aRz: 0.2, eR: 0.1, aRt: 1.3, aRb: 0.9, aLx: 1.55, aLz: 0.25, eL: 0.4, aLt: 1.3, aLb: 0.7, grL: 0, fl: [lead + 0.14, 0] }));
  key('crown', mkP({ py: py + 0.02, spX: -0.25, chX: -0.12, hdX: -0.3, aLx: 0.6, aLz: 1.9, eL: 0.4, aRx: 0.6, aRz: 1.9, eR: 0.4, grL: 0, fl: [lead + 0.06, 0], fr: [rear - 0.06, 0] }),
    mkP({ px: 0.2, py: py - 0.1, spX: 0.4, pelY: 0.2, chY: 0.6, aRx: 1.45, aRz: 0.05, eR: 0.05, ...offL, aLx: -0.3, fl: [lead + 0.26, 0] }));
  // Arm thrown up to the sky, then the sky pulled down with it.
  key('summon', mkP({ py: py + 0.05, px: -0.03, spX: -0.28, chX: -0.16, spZ: 0.1, pelY: -0.2, hdX: -0.45, aRx: 2.95, aRz: 0.2, eR: 0.2, ...offL, aLx: 0.1, aLz: 0.6, eL: 1.1, grL: 0, fr: [rear, 0.05] }),
    mkP({ px: 0.12, py: py - 0.16, spX: 0.42, chX: 0.12, pelY: 0.15, chY: 0.35, aRx: 0.95, aRz: 0.3, eR: 1.15, ...offL, aLx: -0.45, aLz: 0.6, eL: 1.0, grL: 0, fl: [lead + 0.12, 0] }),
    mkP({ px: 0.12, py: py - 0.2, spX: 0.5, chX: 0.14, pelY: 0.2, chY: 0.4, aRx: 0.55, aRz: 0.4, eR: 1.35, ...offL, aLx: -0.45, aLz: 0.65, eL: 1.0, grL: 0, fl: [lead + 0.12, 0] }));
  // Palm cannon: loaded at the hip, thrust out open, kicked back by the shot.
  key('blast', mkP({ px: -0.1, py: py - 0.08, pelY: -0.9, chY: -0.6, spX: 0.08, aRx: -0.6, aRz: 0.45, eR: 1.7, aRt: 0.8, aRb: 0.6, aLx: 1.1, eL: 0.9, aLz: 0.3, grL: 0 }),
    mkP({ px: 0.2, py: py - 0.1, pelY: 0.4, chY: 0.65, spX: 0.24, aRx: 1.78, aRz: 0.05, aRy: -0.1, eR: 0.04, aRt: 1.5, aRb: 1.35, aLx: -0.2, aLz: 0.5, eL: 1.6, grL: 0, fl: [lead + 0.22, 0] }),
    mkP({ px: 0.06, py: py - 0.08, pelY: 0.1, chY: 0.2, spX: -0.04, chX: -0.1, aRx: 1.55, aRz: 0.15, eR: 0.6, aRt: 1.5, aRb: 1.35, aLx: 0.1, aLz: 0.6, eL: 1.5, grL: 0, fl: [lead + 0.22, 0] }));
  // Launcher arm punched out along the line, the other hand locked on the wrist; then hauling.
  key('tether', mkP({ px: -0.1, py: py - 0.05, pelY: -0.7, chY: -0.5, spX: 0.1, aRx: -0.35, aRz: 0.35, eR: 1.7, aLx: 0.9, eL: 1.2, grL: 0 }),
    mkP({ px: 0.18, py: py - 0.08, pelY: 0.35, chY: 0.5, spX: 0.26, aRx: 1.82, aRz: 0.06, aRy: -0.12, eR: 0.03, aRt: 1.2, aLx: 1.5, aLy: -0.6, aLz: 0.05, eL: 0.7, grL: 0, fl: [lead + 0.2, 0] }));
  key('haul', // a = right hand far, left hand pulling; h = the other way about
    mkP({ px: -0.1, py: py - 0.14, pelY: 0.45, chY: 0.4, spX: -0.14, chX: -0.08, spZ: 0.05, aRx: 1.4, aRz: 0.08, eR: 0.35, aLx: 0.0, aLz: 0.3, eL: 1.75, grL: 0, fl: [lead + 0.16, 0], fr: [rear - 0.06, 0] }),
    mkP({ px: -0.16, py: py - 0.16, pelY: -0.45, chY: -0.35, spX: -0.2, chX: -0.08, spZ: -0.05, aRx: -0.1, aRz: 0.3, eR: 1.75, aLx: 1.4, aLz: 0.08, eL: 0.35, grL: 0, fl: [lead + 0.16, 0], fr: [rear - 0.06, 0] }));
  key('salvo', mkP({ py: py + 0.02, spX: -0.15, chX: -0.08, pelY: 0, chY: 0, aLx: -0.3, aLz: 0.6, eL: 1.2, aRx: -0.3, aRz: 0.6, eR: 1.2, grL: 0 }),
    mkP({ px: -0.04, py: py - 0.24, spX: 0.92, chX: 0.22, pelY: 0, chY: 0, aLx: 1.0, aLz: 0.5, eL: 0.9, aRx: 1.0, aRz: 0.5, eR: 0.9, grL: 0, fl: [lead + 0.08, 0], fr: [rear - 0.08, 0] }));
  // Feet dug in, chest and chin behind the beam, arms swept back.
  key('eyebeam', mkP({ px: -0.08, py: py - 0.02, spX: -0.2, chX: -0.14, pelY: -0.15, chY: 0, hdX: -0.2, aLx: 0.7, aLz: 0.5, eL: 1.9, aRx: 0.7, aRz: 0.5, eR: 1.9, grL: 0 }),
    mkP({ px: 0.12, py: py - 0.13, spX: 0.34, chX: 0.12, pelY: -0.1, chY: 0, aLx: -0.7, aLz: 0.45, eL: 0.35, aRx: -0.7, aRz: 0.45, eR: 0.35, aLt: 0.8, aRt: 0.8, grL: 0, fl: [lead + 0.22, 0], fr: [rear - 0.12, 0] }));
  key('eyebeamAir', mkA({ spX: -0.2, chX: -0.14, pelY: -0.15, chY: 0, aLx: 0.6, aLz: 0.6, eL: 1.7, aRx: 0.6, aRz: 0.6, eR: 1.7, tLx: 0.9, kL: 1.5, tRx: 0.3, kR: 1.0 }),
    mkA({ ...plain, spX: 0.42, chX: 0.16, pelY: -0.1, chY: 0, aLx: -0.8, aLz: 0.55, eL: 0.3, aRx: -0.8, aRz: 0.55, eR: 0.3, tLx: 0.35, kL: 0.9, fL: 0.7, tRx: -0.25, kR: 0.7, fR: 0.8 }));
  key('highNoon', mkA({ ...plain, spX: -0.3, chX: -0.2, hdX: -0.5, pelY: 0, chY: 0, aLx: 0.3, aLz: 1.7, eL: 0.2, aRx: 0.3, aRz: 1.7, eR: 0.2, tLx: 0.3, kL: 0.8, fL: 0.7, tRx: 0, kR: 0.4, fR: 0.8 }),
    mkA({ ...plain, spX: 0.5, chX: 0.22, pelY: 0, chY: 0, aLx: -0.5, aLz: 1.05, eL: 0.25, aRx: -0.5, aRz: 1.05, eR: 0.25, tLx: 0.1, kL: 0.7, fL: 0.8, tRx: -0.35, kR: 0.5, fR: 0.8 }));
  // A rocket: one fist leading, everything else in line behind it.
  key('rise', mkC({ ...plain, py: cy, spX: 0.55, aRx: 0.1, eR: 2.1, aRz: 0.2, aLx: -0.4, eL: 0.6, aLz: 0.35, grL: 0 }),
    mkA({ ...plain, tumble: 0.1, spX: -0.12, chX: -0.08, pelY: 0.1, chY: 0.35, hdX: -0.4, aRx: 3.0, aRz: 0.1, eR: 0.05, aLx: -0.25, aLz: 0.22, eL: 0.25, tLx: 0.55, kL: 1.35, fL: 0.7, tRx: -0.1, kR: 0.1, fR: 0.9, grL: 0 }));

  // ---- blades
  key('slash', mkP({ px: -0.05, pelY: -0.95, chY: -0.5, spX: 0.12, aRx: 0.9, aRz: 1.15, eR: 1.7, wR: 0.2, aLx: 0.7, eL: 1.6 }),
    mkP({ px: 0.2, py: py - 0.03, pelY: 0.15, chY: 0.55, spX: 0.28, aRx: 1.62, aRz: 0.1, aRy: -0.5, eR: 0.2, wR: 0.3, ...offL, aLx: -0.1, fl: [lead + 0.16, 0] }),
    mkP({ px: 0.2, pelY: 0.35, chY: 0.85, spX: 0.3, aRx: 1.35, aRz: 0, aRy: -1.1, eR: 0.7, wR: 0.3, ...offL, aLx: -0.2, fl: [lead + 0.16, 0] }));
  // Both blades drawn across at once, ending wide open.
  key('slashHeavy', mkP({ px: -0.12, py: py - 0.08, pelY: -0.3, chY: -0.1, spX: 0.4, chX: 0.15, aRx: 1.15, aRz: 0, aRy: -0.95, eR: 1.5, aLx: 1.3, aLz: 0, aLy: -0.95, eL: 1.4 }),
    mkP({ px: 0.3, py: py - 0.07, pelY: 0.1, chY: 0.1, spX: 0.05, chX: -0.14, aRx: 1.35, aRz: 0.75, eR: 0.2, aLx: 1.25, aLz: 0.65, eL: 0.2, fl: [lead + 0.3, 0], fr: [rear + 0.05, 0.05] }),
    mkP({ px: 0.3, py: py - 0.05, pelY: 0.15, chY: 0.15, spX: -0.06, chX: -0.2, aRx: 0.7, aRz: 1.3, eR: 0.2, aLx: 0.6, aLz: 1.2, eL: 0.2, fl: [lead + 0.3, 0], fr: [rear + 0.05, 0.05] }));
  key('slashLow', mkC({ pelY: -0.9, chY: -0.45, aRx: 0.3, aRz: 0.9, eR: 1.4 }),
    mkC({ px: 0.16, py: cy - 0.05, pelY: 0.15, chY: 0.55, spX: 0.75, aRx: 0.95, aRz: 0.15, aRy: -0.3, eR: 0.1, ...offL, aLx: -0.3 }),
    mkC({ px: 0.16, py: cy - 0.05, pelY: 0.3, chY: 0.85, spX: 0.75, aRx: 0.75, aRy: -0.9, eR: 0.35, ...offL, aLx: -0.4 }));
  key('slashAir', mkA({ spX: -0.25, chY: -0.3, aRx: 2.7, aRz: 0.4, eR: 1.1, aLx: 2.5, aLz: 0.4, eL: 1.1, tLx: 1.1, kL: 1.9, tRx: 0.6, kR: 1.7 }),
    mkA({ spX: 0.6, chX: 0.2, chY: 0.2, aRx: 0.95, aRz: 0.1, aRy: -0.3, eR: 0.15, aLx: 1.15, aLz: 0.1, aLy: -0.2, eL: 0.2, tLx: 0.75, kL: 0.9, tRx: -0.3, kR: 0.9 }),
    mkA({ spX: 0.8, chX: 0.25, chY: 0.3, aRx: 0.35, aRy: -0.5, eR: 0.3, aLx: 0.5, eL: 0.3, tLx: 0.9, kL: 1.3, tRx: -0.3, kR: 1.1 }));
  key('toss', mkP({ px: -0.1, pelY: -0.95, chY: -0.6, spX: -0.16, chX: -0.08, aRx: 2.3, aRz: 0.55, eR: 2.0, wR: -0.4, flR: 1, aLx: 1.35, aLz: 0.1, eL: 0.35, grL: 0 }),
    mkP({ px: 0.2, pelY: 0.3, chY: 0.6, spX: 0.36, aRx: 1.88, aRz: 0.05, aRy: -0.15, eR: 0.05, wR: 0.4, flR: 1, ...offL, aLx: -0.3, aLz: 0.5, eL: 0.9, grL: 0, fl: [lead + 0.22, 0], fr: [rear + 0.06, 0.06] }),
    mkP({ px: 0.22, pelY: 0.45, chY: 0.85, spX: 0.5, aRx: 0.85, aRz: 0, aRy: -0.6, eR: 0.35, wR: 0.5, flR: 1, ...offL, aLx: -0.4, aLz: 0.5, eL: 0.9, grL: 0, fl: [lead + 0.22, 0], fr: [rear + 0.08, 0.1] }));
  key('dive', mkA({ tumble: -0.1, spX: 0.1, tLx: 1.6, kL: 2.2, tRx: 1.4, kR: 2.2, aLx: 2.4, aRx: 2.6, eL: 1.0, eR: 1.0, aLz: 0.4, aRz: 0.4, grL: 0 }),
    knives
      // blades first: laid out flat behind both points
      ? mkA({ tumble: 1.8, spX: -0.08, chX: -0.1, hdX: -0.75, pelY: 0, chY: 0, aLx: 2.8, aRx: 2.85, aLz: 0.08, aRz: 0.08, eL: 0.08, eR: 0.08, flL: -0.6, flR: -0.6, tLx: -0.15, kL: 0.15, tRx: 0.1, kR: 0.75, fL: 0.8, fR: 0.8 })
      : mkA({ tumble: -0.38, spX: 0.1, tLx: 0.55, kL: 0, fL: 0.2, tRx: 0.9, kR: 1.4, aLx: -0.3, aRx: -0.3, aLz: 0.7, aRz: 0.7, eL: 0.5, eR: 0.5, grL: 0 }));
  if (knives) key('flurry', mkP({ px: 0.05, py: py - 0.04, pelY: -0.5, chY: -0.4, spX: 0.3, aRx: 1.1, aRz: 0.9, eR: 1.6, aLx: 1.2, aLz: 0.1, eL: 1.7 }),
    mkP({ px: 0.18, pelY: 0.3, chY: 0.7, spX: 0.35, aRx: 1.85, aRy: -0.6, eR: 0.15, aLx: 0.6, aLz: 1.0, eL: 1.5, fl: [lead + 0.14, 0] }), undefined,
    mkP({ px: 0.18, pelY: -0.75, chY: -0.6, spX: 0.35, aLx: 1.85, aLy: -0.6, eL: 0.15, aRx: 0.6, aRz: 1.0, eR: 1.5, fl: [lead + 0.14, 0] }));
  else key('flurry', mkP({ px: 0, py: py - 0.06, pelY: -0.5, chY: -0.35, spX: 0.24, aRx: -0.2, aRz: 0.4, eR: 1.9, aLx: 0.6, eL: 2.0, grL: 0 }),
    mkP({ px: 0.2, py: py - 0.08, pelY: 0.4, chY: 0.6, spX: 0.32, aRx: 1.82, aRz: 0.12, eR: 0.05, aLx: -0.2, aLz: 0.4, eL: 1.9, grL: 0, fl: [lead + 0.2, 0] }), undefined,
    mkP({ px: 0.2, py: py - 0.08, pelY: -0.8, chY: -0.6, spX: 0.32, aLx: 1.82, aLz: 0.12, eL: 0.05, aRx: -0.2, aRz: 0.4, eR: 1.9, grL: 0, fl: [lead + 0.2, 0] }));

  // ---- the spear (or, bare-handed, a straight spear-hand)
  const g: PoseSpec = spear ? { grL: 1 } : { grL: 0, aLx: -0.2, aLz: 0.4, eL: 1.4 };
  key('stab', mkP({ px: -0.08, pelY: -1.05, chY: -0.3, spX: 0.08, aRx: -0.85, aRz: 0.55, eR: 1.45, spP: 0.08, spW: -0.02, slide: -0.05, grD: 0.5, ...g }),
    mkP({ px: 0.22, py: py - 0.05, pelY: -0.45, chY: 0.1, spX: 0.26, aRx: 0.7, aRz: 0.2, aRy: -0.1, eR: 0.65, spP: 0.06, spW: 0.02, slide: 0.1, grD: 0.42, ...g, fl: [lead + 0.22, 0] }));
  key('stabHeavy', mkP({ px: -0.2, py: py - 0.08, pelY: -1.2, chY: -0.45, spX: 0.02, aRx: -1.05, aRz: 0.55, eR: 1.35, spP: 0.05, spW: -0.02, slide: -0.1, grD: 0.48, ...g, fr: [rear - 0.06, 0] }),
    mkP({ px: 0.42, py: py - 0.16, pelY: 0.1, chY: 0.45, spX: 0.4, aRx: 1.15, aRz: 0.12, aRy: -0.25, eR: 0.25, spP: 0.05, spW: 0, slide: 0.22, grD: 0.3, ...g, fl: [lead + 0.5, 0], fr: [rear + 0.02, 0.06] }));
  // One hand at the very butt, the body stretched out behind the point.
  key('stabLong', mkP({ px: -0.26, py: py - 0.12, pelY: -1.3, chY: -0.5, spX: 0.0, aRx: -1.1, aRz: 0.55, eR: 1.3, spP: 0.05, spW: -0.02, slide: -0.12, grD: 0.48, ...g, fr: [rear - 0.08, 0] }),
    mkP({ px: 0.55, py: py - 0.2, pelY: 0.45, chY: 0.65, spX: 0.5, aRx: 1.12, aRz: 0.05, aRy: -0.15, eR: 0.04, spP: 0.04, spW: 0, slide: 0.58, grL: 0, aLx: -0.9, aLz: 0.5, eL: 0.2, fl: [lead + 0.66, 0], fr: [rear - 0.05, 0.05] }));
  key('stabLow', mkC({ px: -0.06, pelY: -1.0, chY: -0.3, aRx: -0.75, aRz: 0.55, eR: 1.4, spP: -0.12, spW: -0.02, slide: -0.05, grD: 0.5, ...g }),
    mkC({ px: 0.18, py: cy - 0.04, pelY: -0.4, chY: 0.15, spX: 0.55, aRx: 0.6, aRz: 0.25, eR: 0.45, spP: -0.3, spW: 0.02, slide: 0.12, grD: 0.42, ...g }));
  key('stabAir', mkA({ spX: -0.2, chY: -0.3, pelY: -0.8, aRx: 2.3, aRz: 0.4, eR: 1.4, spP: -0.75, spW: 0, slide: -0.1, grD: 0.4, ...g, tLx: 1.2, kL: 2.0, tRx: 0.7, kR: 1.8 }),
    mkA({ spX: 0.5, chX: 0.15, pelY: -0.2, chY: 0.2, aRx: 1.05, aRz: 0.2, eR: 0.35, spP: -0.95, spW: 0, slide: 0.12, grD: 0.32, ...g, tLx: 0.9, kL: 1.7, tRx: -0.1, kR: 1.2 }));
  // Without a shaft to follow, the thrusting arm itself goes out level.
  if (!spear) for (const k of ['stab', 'stabHeavy', 'stabLong'] as KeyId[]) for (const h of [keys[k].h, keys[k].f]) { h[P.aRx] = 1.55 + h[P.spX]; h[P.eR] = 0.05; h[P.aRt] = 1.4; }
  key('vanish', mkC({ ...plain, py: cy - 0.1, spX: 0.7, aLx: 0.7, eL: 2.0, aLy: -0.6, aRx: 0.3, eR: 1.9, aRy: -0.4, spP: 0.9, grL: spear ? 1 : 0, grD: 0.4 }),
    spear ? keys.stab.h.slice() : keys.strike.h.slice());

  if (id === 'ramjack') for (const a of ['jab', 'strike', 'flurry'] as KeyId[]) for (const h of [keys[a].h, keys[a].h2]) h[P.px] += 0.06;
  if (big) for (const k in keys) for (const h of [keys[k as KeyId].h, keys[k as KeyId].f]) { h[P.aLz] = Math.max(h[P.aLz], 0.12); h[P.aRz] = Math.max(h[P.aRz], 0.12); }

  const guard: PoseSpec = spear
    // shaft held across the body
    ? { ...plain, aRx: 0.95, aRz: 0.35, eR: 1.35, spP: 0.95, spW: 0.35, slide: 0.05, grL: 1, grD: 0.52, chX: 0.06, chY: 0.1 }
    : big ? { ...plain, aLx: 1.3, eL: 2.0, aLz: 0.28, aLy: -0.35, aRx: 1.2, eR: 2.05, aRz: 0.28, aRy: -0.35, chX: 0.1 }
      : { ...plain, aLx: 1.35, eL: 2.2, aLz: 0.26, aLy: -0.45, aRx: 1.2, eR: 2.25, aRz: 0.24, aRy: -0.45, chX: 0.08 };
  const loose: PoseSpec = { ...plain, grL: 0 };
  return {
    stance: makePose(S, d),
    crouch: makePose(C, d),
    block: mk({ px: -0.06, py: py - 0.05, spX: (S.spX ?? 0) + 0.08, ...guard }),
    crouchBlock: mkC({ ...guard, spX: (C.spX ?? 0) + 0.02 }),
    rise: mkA({ tLx: 1.15, kL: 1.8, tRx: 0.35, kR: 1.3, fR: 0.7, spX: (S.spX ?? 0) + 0.06, ...(spear ? {} : { aLz: 0.35, aRz: 0.45 }) }),
    fall: mkA({ tLx: 0.5, kL: 0.6, tRx: 0.05, kR: 0.7, fL: 0.2, fR: 0.4, spX: 0.02, ...(spear ? { spP: 0.35 } : { aLz: 0.75, aRz: 0.8, aLx: 0.5, aRx: 0.3, eL: 0.9, eR: 0.9 }) }),
    dash: mk({ px: 0.12, py: py - 0.08, spX: 0.5, chX: 0.1, ...(spear ? { spP: 0.0 } : { aLx: -0.35, aLz: 0.35, eL: 0.9, aRx: -0.4, aRz: 0.4, eR: 0.9 }) }),
    backdash: mk({ px: -0.1, py: py + 0.02, spX: -0.3, chX: -0.1, ...(spear ? { spP: 0.25 } : { aLx: 0.8, aLz: 0.5, eL: 0.8, aRz: 0.6 }), fl: [lead + 0.16, 0.2], fr: [rear - 0.1, 0.1] }),
    hover: mkA({ ...plain, py: 0.02, spX: -0.03, chX: -0.04, pelY: -0.25, aLx: 0.15, aLz: 0.5, eL: 0.45, aRx: 0.05, aRz: 0.55, eR: 0.45, aLt: -0.4, aRt: -0.4, tLx: 0.62, kL: 1.15, fL: 0.7, tRx: -0.02, kR: 0.22, fR: 0.85, tLz: 0.05, tRz: 0.05 }),
    // Hauled in by the chest: hips and chest lead, head, arms and heels drag behind.
    pulled: mk({ ...loose, px: 0.16, py: py - 0.14, tumble: 0.3, pelX: -0.1, spX: 0.12, chX: -0.28, pelY: 0, chY: 0.15, aLx: -0.45, aLz: 0.75, eL: 0.35, aRx: -0.8, aRz: 0.95, eR: 0.45, spP: 0.5, fl: [-0.1, 0.02], fr: [-0.42, 0.08] }),
    arched: mkA({ ...loose, spX: -0.55, chX: -0.35, pelX: -0.1, pelY: 0, chY: 0, hdX: -0.55, aLx: -0.5, aLz: 1.15, eL: 0.5, aRx: -0.5, aRz: 1.2, eR: 0.5, tLx: -0.3, kL: 0.9, tRx: -0.4, kR: 1.1, spP: 0.8 }),
    hit: mk({ ...loose, px: -0.12, py: py - 0.08, spX: -0.36, chX: -0.18, chY: -0.5, spZ: 0.08, hdX: -0.5, hdY: -0.35, aLx: 0.55, aLz: 0.85, eL: 0.6, aRx: -0.2, aRz: 0.8, eR: 0.7, spP: 0.5, fl: [lead + 0.02, 0], fr: [rear - 0.1, 0] }),
    // Folded over a body blow.
    hitLow: mk({ ...loose, px: -0.16, py: py - 0.12, pelX: 0.25, spX: 0.5, chX: 0.2, chY: 0.35, hdX: 0.35, hdY: 0.3, aLx: 0.95, aLz: 0.4, eL: 0.7, aRx: 0.8, aRz: 0.45, eR: 0.8, spP: 0.3, fl: [lead - 0.04, 0], fr: [rear - 0.1, 0] }),
    launched: mkA({ ...loose, spX: -0.25, chX: -0.1, hdX: -0.4, tLx: 0.8, kL: 0.8, tRx: 0.45, kR: 0.5, aLx: 1.3, aLz: 0.9, eL: 0.4, aRx: 1.0, aRz: 1.0, eR: 0.45, spP: 0.9 }),
    down: makePose({ py: 0.12 - d.hipY, tumble: -Math.PI / 2, pelY: -0.1, spX: 0.06, chX: 0.02, hdX: 0.3, hdY: 0.4, aLx: 0.35, aLz: 1.1, eL: 0.5, aRx: 0.15, aRz: 0.9, eR: 0.4, spP: 1.45, spW: 0, tLx: 0.3, kL: 0.55, tLz: 0.14, tRx: 0.05, kR: 0.12, tRz: 0.12, fL: 0.3, fR: 0.5 }, d),
    kneel: mk({ ...loose, py: -0.47 * leg, spX: 0.45, fl: [0.28, 0], fr: undefined, tRx: -0.05, kR: 1.55, fR: 0.4, aLx: 0.7, aLz: 0.2, eL: 1.2, aRx: 0.3, aRz: 0.4, eR: 0.3, spP: 1.2 }),
    slump: mk({ ...loose, py: -0.5 * leg, spX: 0.7, hdX: 0.6, pelX: 0.1, fl: [0.25, 0], fr: undefined, tRx: 0.05, kR: 1.6, fR: 0.5, aLx: 0.1, aLz: 0.1, eL: 0.2, aRx: 0.1, aRz: 0.15, eR: 0.2, spP: 1.3 }),
    thrown: mkA({ ...loose, spX: -0.2, hdX: -0.4, tLx: 0.9, kL: 1.4, tRx: 0.4, kR: 1.0, aLx: 1.9, aLz: 0.9, eL: 0.5, aRx: 1.7, aRz: 0.8, eR: 0.5, spP: 0.9 }),
    win: makePose({ ...plain, ...winOf(id, S) }, d),
    salute: saluteOf(id, mk),
    keys, lead, rear,
  };
}

/** What each hero does before a round. */
function saluteOf(id: FighterId, mk: (o: PoseSpec) => Pose): Pose {
  switch (id) {
    case 'ironroot': return mk({ spX: -0.1, chX: -0.1, aLx: 0.6, aLz: 0.75, eL: 1.9, aLy: -0.7, aRx: 0.6, aRz: 0.75, eR: 1.9, aRy: -0.7 });
    case 'zephyra': return mk({ spX: 0.05, aLx: 1.2, aLz: 0.7, eL: 0.5, flL: 1, aRx: 1.2, aRz: 0.9, eR: 0.5, flR: 1 });
    case 'helia': return mk({ py: 0.02, spX: -0.12, aLx: 0.3, aLz: 0.9, eL: 0.4, aRx: 2.4, aRz: 0.5, eR: 0.7 });
    case 'foldwalker': return mk({ py: -0.02, spX: -0.02, pelY: -0.5, aRx: 1.0, aRz: 0.5, eR: 0.8, spP: 1.5, spW: 0, slide: -0.5, grL: 0, aLx: 0.7, eL: 1.9, aLy: -0.5 });
    case 'tessel': return mk({ py: -0.03, spX: 0.05, aRx: 0.9, eR: 1.9, aRz: 0.25, aRt: 0, aLx: 1.05, aLy: -0.7, eL: 1.4 });
    default: return mk({ spX: -0.05, aLx: 1.0, aLz: 0.5, eL: 1.4, aLy: -0.75, aRx: 1.0, aRz: 0.5, eR: 1.4, aRy: -0.75 });
  }
}

const LIGHT_SLOTS: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['light', 'crouchLight', 'airLight']);

/** Which set of keys a move uses. */
function keyFor(ps: PoseSet, def: MoveDef, slot: MoveSlot, air: boolean): AnimKeys | undefined {
  let k: KeyId = def.anim;
  const low = slot === 'crouchLight' || slot === 'crouchHeavy';
  if (k === 'slash') k = low ? 'slashLow' : air ? 'slashAir' : slot === 'heavy' ? 'slashHeavy' : k;
  else if (k === 'stab') k = low ? 'stabLow' : air ? 'stabAir' : slot === 'special1' ? 'stabLong' : slot === 'heavy' ? 'stabHeavy' : k;
  else if (k === 'eyebeam') k = slot === 'crownArt' ? 'highNoon' : air ? 'eyebeamAir' : k;
  return ps.keys[k] ?? ps.keys.strike;
}

/**
 * Write the pose `fs` should be in into `out`. `walk` is the walk-cycle phase
 * the model keeps; `time` a free-running clock in seconds for idles; `react`
 * says how the last hit landed (-1…1 = which way it turned them, `heavy` 0…1).
 */
export function targetPose(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef | undefined, time: number, walk: number, info: AnimInfo, react: { side: number; heavy: number; low: boolean }) {
  info.rate = 14; info.legs = 0; info.limb = Limb.None; info.swing = 0; info.vis = 1; info.phase = -1; info.u = 0; info.openL = OPEN[id][0]; info.openR = OPEN[id][1];
  info.planted = true; info.look = 0.8; info.lookX = 0; info.thrown = false;
  const t = Math.max(0, fs.stateTicks || 0);
  const armed = id === 'foldwalker' || id === 'zephyra' || id === 'ironroot';
  if (!armed && (fs.state === 'hit' || fs.state === 'launched' || fs.state === 'down' || fs.state === 'ko' || fs.state === 'thrown' || fs.state === 'getup' || fs.state === 'pulled' || fs.state === 'wallBounce')) { info.openL = 0.6; info.openR = 0.6; }
  if (fs.state === 'win') { info.openL = id === 'helia' ? 1 : 0; info.openR = info.openL; }
  const breath = Math.sin(time * (id === 'ramjack' ? 1.6 : 2.3));
  const fwd = (fs.vx || 0) * (fs.facing || 1);
  switch (fs.state) {
    case 'attack': {
      const k = def && fs.move ? keyFor(ps, def, fs.move, fs.y > 0.3 || fs.move === 'airLight' || fs.move === 'airHeavy') : undefined;
      if (!def || !k) { idle(out, id, ps, d, time, breath); break; }
      attack(out, id, ps, d, fs, def, k, t, time, info);
      break;
    }
    case 'walk': case 'intro': {
      if (fs.state === 'intro' && Math.abs(fs.vx) < 0.2) {
        const k = ease(t / 18) * (1 - ease((t - 70) / 20));
        lerpPose(out, ps.stance, ps.salute, k);
        out[P.chX] += breath * 0.02;
        info.rate = 11;
        break;
      }
      out.set(ps.stance);
      gait(out, ps, d, walk, STRIDE.walk, id === 'zephyra' ? 0.08 : 0.1); info.legs = 75;
      const s = Math.sin(walk), c = Math.cos(walk), back = fwd < 0 ? -1 : 1;
      out[P.py] -= 0.018 * Math.abs(s);
      out[P.spX] += 0.05 * back;
      out[P.pelY] += 0.12 * c; out[P.chY] -= 0.16 * c;   // hips and shoulders swing against each other
      out[P.pelZ] += 0.05 * s; out[P.spZ] -= 0.05 * s;
      out[P.aLx] -= 0.12 * c; out[P.aRx] += 0.12 * c;
      info.rate = 18;
      break;
    }
    case 'crouch':
      out.set(ps.crouch);
      out[P.chX] += breath * 0.025; out[P.py] += breath * 0.006;
      info.rate = 19;
      break;
    case 'jump': {
      lerpPose(out, ps.rise, ps.fall, ease(0.45 - fs.vy / 7));
      out[P.tumble] = 0.09 * Math.max(-1.5, Math.min(1.5, fwd / 3));
      if (id === 'zephyra' && fs.vy > 0) { out[P.kL] += 0.35; out[P.kR] += 0.4; out[P.spX] += 0.15; }
      // reach for the floor just before landing
      if (fs.vy < -3 && fs.y < 0.7) { out[P.kL] *= 0.5; out[P.tRx] += 0.15; }
      info.rate = 15; info.planted = false;
      break;
    }
    case 'dash':
      out.set(ps.dash);
      gait(out, ps, d, walk, STRIDE.dash, 0.19); info.legs = 90;
      out[P.pelY] += 0.25 * Math.cos(walk); out[P.chY] -= 0.25 * Math.cos(walk);
      info.rate = 24;
      break;
    case 'backdash':
      out.set(ps.backdash);
      if (t > 9) { legIK(out, 0, ps.lead, 0, d); legIK(out, 1, ps.rear, 0, d); }
      info.rate = 26; info.legs = 45;
      break;
    case 'block':
      out.set(ps.block);
      out[P.chX] += breath * 0.015;
      info.rate = 34;
      break;
    case 'crouchBlock':
      out.set(ps.crouchBlock);
      info.rate = 34;
      break;
    case 'hit': {
      // Snapped away, then a spring back to guard, stepping back under the push.
      const H = 0.6 + 0.6 * react.heavy, len = 14 + 12 * react.heavy;
      const u = Math.max(0, t - 3) / len, k = H * Math.exp(-3.2 * u) * Math.cos(2.4 * u);
      lerpPose(out, ps.stance, react.low ? ps.hitLow : ps.hit, Math.max(0, Math.min(1, k)));
      out[P.chY] += react.side * 0.45 * k; out[P.hdY] += react.side * 0.6 * k; out[P.spZ] += react.side * 0.14 * k;
      if (H > 1) { out[P.spX] += (react.low ? 0.15 : -0.12) * k; out[P.py] -= 0.05 * k; }
      if (Math.abs(fwd) > 0.6) { gait(out, ps, d, walk, STRIDE.hit, 0.08); info.legs = 60; }
      info.rate = t < 4 ? 60 : 20; info.look = 0.8 * (1 - clamp01(k));
      break;
    }
    case 'pulled': {
      out.set(ps.pulled);
      const w = time * 17;
      out[P.aLz] += 0.3 * Math.sin(w); out[P.aRz] += 0.35 * Math.sin(w * 0.9 + 2); out[P.aLx] += 0.35 * Math.cos(w * 0.8);
      out[P.chY] += 0.15 * Math.sin(w * 0.6);
      legIK(out, 0, -0.12 + 0.12 * Math.sin(w), 0.02 + 0.05 * Math.max(0, Math.cos(w)), d);
      legIK(out, 1, -0.42 + 0.1 * Math.sin(w + 2.4), 0.03 + 0.07 * Math.max(0, Math.cos(w + 2.4)), d);
      out[P.hdX] = -0.35;
      info.rate = 24; info.look = 0;
      break;
    }
    case 'launched': {
      out.set(ps.launched);
      // Angular momentum from the blow, then laid out for the fall; limbs trail the motion.
      const spin = Math.min(1.5, Math.max(0.55, Math.abs(fs.vx) * 0.16));
      out[P.tumble] = -(0.3 + spin * (1 - Math.exp(-t * 0.055)) * 0.95);
      const drag = Math.max(-1, Math.min(1, -fs.vy / 8));
      out[P.aLx] += drag * 0.9; out[P.aRx] += drag * 0.8; out[P.tLx] += drag * 0.4; out[P.tRx] += drag * 0.35; out[P.kL] += 0.4 * (1 - drag); out[P.hdX] -= drag * 0.15;
      out[P.aLz] += 0.22 * Math.sin(time * 9); out[P.aRz] += 0.22 * Math.sin(time * 8 + 1);
      out[P.spZ] = react.side * 0.15;
      info.rate = 15; info.planted = false; info.look = 0;
      break;
    }
    case 'wallBounce': {
      // Bent back off the wall, then thrown over in one slow backward roll.
      const k = ease((t - 7) / 12);
      lerpPose(out, ps.arched, ps.launched, k);
      out[P.tumble] = -0.15 - Math.max(0, t - 5) * 0.105;
      out[P.aLz] += 0.3 * Math.sin(time * 10) * k; out[P.aRz] += 0.3 * Math.sin(time * 9 + 2) * k;
      info.rate = t < 6 ? 50 : 18; info.planted = false; info.look = 0;
      break;
    }
    case 'down': {
      out.set(ps.down);
      const b = Math.exp(-t * 0.13);
      out[P.py] += 0.13 * b * Math.abs(Math.sin(t * 0.3));
      out[P.kL] += 0.5 * b; out[P.tLx] += 0.35 * b; out[P.tRx] += 0.25 * b; out[P.aRz] += 0.5 * b * Math.sin(t * 0.3); out[P.aLz] += 0.4 * b * Math.sin(t * 0.3 + 0.6);
      out[P.chX] += breath * 0.03;
      info.rate = t < 10 ? 26 : 13; info.planted = false; info.look = 0;
      break;
    }
    case 'getup': {
      const u = t / 24;
      if (u < 0.5) lerpPose(out, ps.down, ps.kneel, ease(u / 0.5));
      else lerpPose(out, ps.kneel, ps.stance, ease((u - 0.5) / 0.5));
      if (u < 0.5) out[P.chY] += 0.5 * Math.sin(u * 2 * Math.PI);
      info.rate = 16; info.look = clamp01(u * 1.4 - 0.4); info.planted = u > 0.6;
      break;
    }
    case 'thrown': {
      out.set(ps.thrown);
      out[P.tumble] = -Math.min(2.6, t * 0.1);
      out[P.aLz] += 0.35 * Math.sin(time * 11); out[P.aRz] += 0.35 * Math.sin(time * 10 + 2);
      info.rate = 20; info.planted = false; info.look = 0;
      break;
    }
    case 'hover': {
      out.set(ps.hover);
      const lean = Math.max(-1, Math.min(1, fwd / 2.4)), b = Math.sin(time * 2.1);
      out[P.py] += 0.045 * b; out[P.tumble] = 0.2 * lean;
      out[P.tLx] += 0.1 * Math.sin(time * 1.6) - 0.15 * lean; out[P.tRx] += 0.07 * Math.sin(time * 1.6 + 1.3) - 0.2 * lean; out[P.kR] += 0.1 * Math.sin(time * 1.6);
      out[P.aLz] += 0.07 * Math.sin(time * 2.1 - 0.7); out[P.aRz] += 0.07 * Math.sin(time * 2.1 - 0.9);
      out[P.pelZ] += 0.04 * Math.sin(time * 1.1);
      info.rate = 9; info.planted = false; info.lookX = 0.25;
      break;
    }
    case 'ko': {
      info.look = 0;
      if (fs.y > 0.25) {
        out.set(ps.launched);
        out[P.tumble] = -Math.min(1.5, 0.4 + t * 0.05);
        info.rate = 12; info.planted = false;
        break;
      }
      const u = t / 50;
      if (u < 0.3) lerpPose(out, ps.stance, ps.slump, ease(u / 0.3));
      else lerpPose(out, ps.slump, ps.down, ease((u - 0.3) / 0.55));
      if (u > 0.3) info.planted = false;
      info.rate = 12;
      break;
    }
    case 'win': {
      lerpPose(out, ps.stance, ps.win, ease(t / 24));
      winWiggle(out, id, time, ease(t / 24));
      info.rate = 11; info.look = 0.25; info.planted = id !== 'zephyra' && id !== 'helia';
      break;
    }
    default:
      idle(out, id, ps, d, time, breath);
  }
  // Never hand NaN to the skeleton.
  for (let i = 0; i < POSE_N; i++) if (!Number.isFinite(out[i])) out[i] = ps.stance[i];
}

/** Breathing, a slow shift of weight from leg to leg, and each hero's own restlessness. */
function idle(out: Pose, id: FighterId, ps: PoseSet, d: Dims, time: number, breath: number) {
  out.set(ps.stance);
  const slow = Math.sin(time * 0.85), late = Math.sin(time * (id === 'ramjack' ? 1.6 : 2.3) - 0.8);
  out[P.chX] -= breath * 0.03; out[P.spX] += breath * 0.018;
  out[P.py] += breath * 0.007 - 0.012 * Math.abs(slow);
  out[P.px] += slow * 0.035; out[P.pelZ] += slow * 0.035; out[P.spZ] -= slow * 0.04; out[P.chY] += slow * 0.05;
  out[P.aLx] += late * 0.04; out[P.aRx] += late * 0.035; out[P.aLz] -= breath * 0.02; out[P.aRz] -= breath * 0.02;
  out[P.eL] += late * 0.04; out[P.eR] += late * 0.04; out[P.spP] += late * 0.025 + slow * 0.02;
  let hop = 0;
  if (id === 'zephyra') {
    // Never still: a quick bounce, blades turning over in her fingers now and then.
    hop = Math.max(0, Math.sin(time * 6.4)) * 0.028;
    out[P.py] += hop * 0.8 - 0.01;
    const c = (time * 0.23) % 1, f = ease(c / 0.05) * (1 - ease((c - 0.16) / 0.05));
    out[P.flL] += f; out[P.wL] += 0.3 * f;
  } else if (id === 'ramjack') {
    const s = Math.floor(time * 4) / 4;
    out[P.hdY] += Math.sin(s * 1.3) * 0.1; out[P.py] += Math.sin(s * 3) * 0.008;
  } else if (id === 'ironroot') { out[P.spZ] += slow * 0.03; out[P.aRx] += slow * 0.08; }
  else if (id === 'helia') { out[P.py] += 0.012 * Math.sin(time * 1.4); out[P.aLb] += 0.15 * late; out[P.aRb] += 0.15 * late; }
  else if (id === 'foldwalker') { out[P.spW] += 0.03 * Math.sin(time * 1.3); out[P.slide] += 0.02 * slow; }
  else if (id === 'tessel') { out[P.wR] += Math.sin(time * 1.7) * 0.08; out[P.eL] += 0.1 * Math.max(0, Math.sin(time * 1.1)); }
  // Feet stay where they are while the body moves over them.
  legIK(out, 0, ps.lead, hop * 0.5, d); legIK(out, 1, ps.rear, id === 'zephyra' ? 0.05 + hop * 0.5 : 0, d);
}

/** Half the length of a step, by gait. A foot on the floor covers four of these per cycle at the speed of the body. */
export const STRIDE = { walk: 0.24, dash: 0.36, hit: 0.18 };

/** Two steps per cycle: each foot rides back with the floor for half of it, then swings forward clear of it. */
function gait(out: Pose, ps: PoseSet, d: Dims, phase: number, stride: number, lift: number) {
  for (let i = 0; i < 2; i++) {
    let c = phase / (Math.PI * 2) + i * 0.5; c -= Math.floor(c);
    const swing = c >= 0.5, u = swing ? (c - 0.5) * 2 : c * 2;
    const z = swing ? -stride + 2 * stride * ease(u) : stride - 2 * stride * u;
    legIK(out, i as 0 | 1, (i ? ps.rear : ps.lead) + z, swing ? Math.sin(u * Math.PI) * lift : 0, d);
  }
}

/** Damped spring from 1 to 0 that swings a little past the end. */
const settle = (v: number) => (v <= 0 ? 1 : v >= 1 ? 0 : Math.exp(-4.6 * v) * (Math.cos(5 * v) + 0.86 * Math.sin(5 * v)) * (1 - v * v * v));

/** Blend base → a → h → f → base with a separate clock for every channel. */
function phases(out: Pose, base: Pose, a: Pose, h: Pose, f: Pose, t: number, s: number, act: number, r: number, heavy: boolean) {
  const snap = Math.min(heavy ? 4.5 : 3, Math.max(2, s * 0.4)), wind = s - snap;
  const spread = Math.min(1.25, s / 9);
  for (let i = 0; i < POSE_N; i++) {
    const x = t - DELAY[i] * spread, B = base[i], A = a[i], H = h[i], F = f[i];
    if (x < wind) { const u = ease(x / wind); out[i] = B + (A - B) * u; } else if (x < s) { const u = (x - wind) / snap; out[i] = A + (H - A) * u * u * (1.6 - 0.6 * u); } else {
      const y = x - s, over = 0.11 * Math.exp(-y * 0.3) * Math.sin(Math.min(Math.PI, y * 0.8));
      const held = H + (F - H) * ease(y / Math.max(5, act * 0.6 + r * 0.25)) + (H - A) * over;
      const v = (x - s - act - r * 0.06) / (r * 0.94);
      out[i] = B + (held - B) * settle(v);
    }
  }
}

function attack(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef, k: AnimKeys, tick: number, time: number, info: AnimInfo) {
  const s = Math.max(1, def.startup || 0), a = Math.max(1, def.active || 0), r = Math.max(1, def.recovery || 0);
  const slot = fs.move as MoveSlot, anim = def.anim, heavy = !LIGHT_SLOTS.has(slot);
  const crouchSlot = slot === 'crouchLight' || slot === 'crouchHeavy';
  const airSlot = slot === 'airLight' || slot === 'airHeavy', air = airSlot || fs.y > 0.3;
  const base = crouchSlot ? ps.crouch : air ? (id === 'helia' && !airSlot ? ps.hover : ps.fall) : ps.stance;
  info.limb = ANIM_LIMB[anim] ?? Limb.HandR;
  if (anim === 'sweep' && id === 'foldwalker') info.limb = Limb.HandR;
  if (tick < s) { info.phase = 0; info.u = tick / s; info.swing = info.u < 0.6 ? 0 : (info.u - 0.6) / 0.4; }
  else if (tick < s + a) { info.phase = 1; info.u = (tick - s) / a; info.swing = 1; }
  else { info.phase = 2; info.u = clamp01((tick - s - a) / r); info.swing = 1 - clamp01(info.u / 0.4); }
  info.rate = info.phase === 2 ? 38 : 70;
  info.planted = !air && anim !== 'kick' && !(anim === 'sweep' && id !== 'foldwalker') && anim !== 'rise' && anim !== 'spin';
  // Hands: powers come from open ones.
  const grip = id === 'foldwalker' || id === 'zephyra' || id === 'ironroot';
  const palm = !grip && (anim === 'cast' || anim === 'crown' || anim === 'throw' || anim === 'eyebeam');
  info.openL = palm ? 1 : anim === 'blast' ? 0.2 : 0; info.openR = palm || (anim === 'blast' && !grip) ? 1 : 0;
  // The springs answer about two ticks late, so look that far ahead.
  const t = tick + (info.phase === 2 ? 1 : 1.7);
  phases(out, base, k.a, k.h, k.f, t, s, a, r, heavy);

  const y = tick - s; // ticks since it first could hit
  switch (anim) {
    case 'flurry': {
      if (info.phase === 0) { if (id === 'zephyra' && tick > 5) { out[P.spX] += 0.25; gait(out, ps, d, time * 24, 0.32, 0.16); info.legs = 90; } break; }
      if (info.phase === 2) break;
      const beat = id === 'ramjack' ? a / 4 : 5, n = Math.floor(y / beat), u = (y / beat) % 1;
      const to = n % 2 ? k.h2 : k.h, from = n % 2 ? k.h : k.h2;
      // each blow winds out of the one before it
      for (let i = 0; i < POSE_N; i++) { const v = clamp01(u * 1.9 - DELAY[i] * 0.16 - 0.12); out[i] = from[i] + (to[i] - from[i]) * v * v * (3 - 2 * v); }
      if (y > a - 7) for (let i = 0; i < POSE_N; i++) out[i] += ((id === 'zephyra' ? ps.keys.slashHeavy.h[i] : k.h[i]) - out[i]) * ease((y - a + 7) / 4);
      if (fs.y > 0.3) { copyLegs(out, ps.rise); out[P.py] = 0; }
      info.limb = n % 2 ? Limb.HandL : Limb.HandR;
      info.rate = 60;
      break;
    }
    case 'spin':
      if (info.phase === 1) out[P.yaw] = y * 0.55;
      else if (info.phase === 2) { const spun = a * 0.55, whole = Math.ceil(spun / (Math.PI * 2)) * Math.PI * 2; out[P.yaw] = spun + (whole - spun) * easeOut(info.u); }
      break;
    case 'vanish': {
      const back = 15 / 18; // the simulation moves him at tick 15 of 18
      if (info.phase === 0) info.vis = info.u < back ? 1 - ease((info.u - 0.3) / (back - 0.35)) : ease((info.u - back) / (1 - back));
      if (info.phase === 0 && info.u >= back - 0.06) for (let i = 0; i < POSE_N; i++) out[i] = k.h[i] * 0.4 + ps.keys.stab.a[i] * 0.6;
      break;
    }
    case 'stab':
      if (slot === 'crownArt' && info.phase === 1) {
        // A new thrust from every side: re-cock after each blink, strike just before the next.
        const c = ((tick - 15) % 8 + 8) % 8, u = tick < 15 ? 1 : clamp01((c - 1) / 3), v = u * u;
        const h = Math.floor((tick - 15) / 8) % 2 ? ps.keys.stab : ps.keys.stabHeavy;
        for (let i = 0; i < POSE_N; i++) out[i] = h.a[i] + (h.h[i] - h.a[i]) * v;
      }
      break;
    case 'tether': {
      const at = Math.min(a * 0.45, 7);
      if (info.phase === 1 && y > at) {
        // Hand over hand for as long as it takes (the simulation may hold this tick).
        const w = Math.sin(time * 11), q = ease((y - at) / 4), h = ps.keys.haul, m = 0.5 + 0.5 * Math.sign(w) * Math.pow(Math.abs(w), 0.6);
        for (let i = 0; i < POSE_N; i++) out[i] += (h.a[i] + (h.h[i] - h.a[i]) * m - out[i]) * q;
        out[P.py] -= 0.03 * Math.abs(Math.cos(time * 11));
        info.rate = 26; info.limb = Limb.None;
      }
      break;
    }
    case 'eyebeam': {
      const on = info.phase === 1 ? 1 : info.phase === 0 ? ease((info.u - 0.75) / 0.25) : 1 - ease(info.u / 0.3);
      info.look = 1;
      if (slot === 'crownArt') { info.lookX = 0.95 * on - 0.5 * (1 - on) * (info.phase === 0 ? 1 : 0); out[P.py] += 0.03 * Math.sin(time * 2.4); out[P.chY] += on * 0.2 * Math.sin((info.u - 0.5) * 2.6); }
      else info.lookX = (air ? 0.52 : 0.06) * on - (1 - on) * (info.phase === 0 ? 0.25 : 0);
      // the beam shakes the whole frame and pushes her back
      out[P.chX] += on * 0.012 * Math.sin(time * 71); out[P.hdZ] += on * 0.01 * Math.sin(time * 83); out[P.px] -= on * 0.05 * clamp01(info.u);
      out[P.aLz] += on * 0.05 * Math.sin(time * 31); out[P.aRz] += on * 0.05 * Math.sin(time * 29 + 1);
      break;
    }
    case 'salvo':
      if (info.phase === 1) { const c = (y % 5) / 5, q = Math.exp(-c * 3.2); out[P.py] -= 0.045 * q; out[P.spX] += 0.09 * q; out[P.px] -= 0.03 * q; }
      info.lookX = -0.1;
      break;
    case 'slam':
      if (slot === 'crownArt' && info.phase === 1) {
        // Fists stay in the ground, driving each spike up; then one more blow calls the boulder.
        const c = (y % 5) / 5;
        if (y < 32) { out[P.py] -= 0.035 * Math.exp(-c * 3); out[P.chX] += 0.05 * Math.exp(-c * 3); }
        else { const q = y < 39 ? ease((y - 32) / 6) : 1 - clamp01((y - 39) / 3) ** 2; for (let i = 0; i < POSE_N; i++) out[i] += (k.a[i] - out[i]) * 0.85 * q; }
      }
      break;
    case 'crown':
      if (info.phase === 1) { const pulse = Math.sin(y * 0.7); out[P.spX] += pulse * 0.08; out[P.aRx] += pulse * 0.25; out[P.chY] += pulse * 0.15; }
      break;
    case 'lunge':
      if (info.phase === 1 || (info.phase === 0 && info.u > 0.5)) { gait(out, ps, d, time * 22, 0.34, 0.17); info.legs = 90; }
      break;
    case 'toss': info.thrown = info.phase === 1 || (info.phase === 2 && info.u < 0.7); break;
    case 'uppercut': info.lookX = info.phase === 0 ? 0 : -0.35; break;
    case 'summon': info.lookX = info.phase === 0 ? -0.55 * ease(info.u * 1.6) : 0.05; break;
    case 'rise': info.lookX = info.phase === 0 ? 0 : -0.7 * (1 - info.u * (info.phase === 2 ? 1 : 0)); break;
    case 'dive': if (id === 'zephyra' && info.phase > 0) { info.look = 0; out[P.roll] = 0; } break;
  }
  // In a crouch or in the air, an upper-body move keeps the legs it has.
  const ownLegs = anim === 'sweep' || anim === 'uppercut' || anim === 'vanish' || anim === 'slash' || anim === 'stab';
  if (crouchSlot && anim === 'kick') {
    // a low poke: folded over the standing leg, foot along the floor
    const e = out[P.tLx] / 1.5;
    copyLegs(out, ps.crouch);
    legIK(out, 0, ps.lead + 0.42 * clamp01(e - 0.35), 0.03 + 0.06 * clamp01(1 - e), d);
    out[P.spX] = ps.crouch[P.spX] - 0.15; info.planted = false;
  } else if (crouchSlot && !ownLegs) copyLegs(out, ps.crouch);
  if (air && !airSlot && (anim === 'toss' || anim === 'cast' || anim === 'summon' || anim === 'blast')) copyLegs(out, ps.fall);
  if (airSlot && anim === 'overhead') { copyLegs(out, ps.fall); out[P.tLx] += 0.5; out[P.kL] += 0.7; }
  if (air) out[P.py] = Math.max(out[P.py], 0);

  // Longer reach than the animation gives: go in further. Spear thrusts really travel.
  const have = anim === 'stab' ? 1.75 : BASE_REACH[anim];
  const extra = have === undefined ? 0 : (def.reach || 0) - have;
  if (extra > 0 && !air && slot !== 'crownArt') {
    const w = info.phase === 0 ? clamp01((info.u - 0.65) / 0.35) ** 2 : info.phase === 1 ? 1 : settle(info.u);
    out[P.px] += Math.min(anim === 'stab' ? 0.75 : 0.35, extra * (anim === 'stab' ? 0.4 : 0.3)) * w;
  }
  if (!heavy && anim !== 'flurry') info.swing *= 0.5;
}

function winWiggle(out: Pose, id: FighterId, time: number, k: number) {
  const s = Math.sin(time * 3);
  switch (id) {
    case 'ironroot': { const q = Math.max(0, Math.sin(time * 4.2)) ** 6 * (Math.sin(time * 0.9) > 0 ? 1 : 0); out[P.aLz] += 0.35 * q * k; out[P.aRz] += 0.35 * q * k; out[P.chX] += Math.sin(time * 2) * 0.03 * k; break; } // knocks the fists together
    case 'zephyra': out[P.py] += Math.abs(Math.sin(time * 5)) * 0.03 * k; out[P.wR] += s * 0.25 * k; break;
    case 'helia': out[P.py] += (0.06 + 0.04 * Math.sin(time * 2)) * k; out[P.aLz] += s * 0.05 * k; out[P.aRz] += s * 0.05 * k; break;
    case 'foldwalker': out[P.spX] += Math.sin(time * 1.2) * 0.03 * k; break;
    case 'tessel': out[P.eR] += s * 0.12 * k; break;
    case 'ramjack': { const q = Math.max(0, Math.sin(time * 6)); out[P.eL] += 0.35 * q * k; out[P.eR] += 0.35 * q * k; out[P.py] -= 0.02 * q * k; break; }
  }
}
