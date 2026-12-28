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
import type { AnimId, FighterState, MoveDef, MoveSlot, ReelKind } from '../sim/types';
import { MOVES } from '../sim/moves';
import { buildActs, burst, clash, dazed, hurl, laden, pickUp, restless, taunt, type Acts } from './acts';
import { buildFinale, finale, type Finale } from './finishers';
import type { FinaleKey } from './finaleplan';
import { GUEST_FEET, GUEST_HANDS, GUEST_STANCE, RHYTHM, buildDefeat, buildOwn, fallen, flicker, guestIdle, isGuest, laid, own as ownWay, type Defeat, type Guest, type Own } from './character';
import { buildMoments, dodge, entrance, parry, reel, stagger, victory, type Moments } from './moments';
import { buildHelds, buildHolds, type Helds, type Holds } from './holds';
import { clipsFor, flip, type ClipSet } from './clips';
import { bodyOf, braced, breathing, charged, crouched, floored, foldedOver, hopped, landing, leapt, risen, rockedBack, setGuard, slid, sprint, strikeBody, stride, thrownBack, tumbled } from './clipmap';
import { shuffle } from './katasteps';
import { STORM_STANCE, stormKeys, storm, vault, type StormKey, type StormSpec } from './stormforms';
import { wire, wirePoses, type WireKey } from './katawire';
import { LEAD_ROUND, OFF_FLOOR, strikeSpecs, type StrikeId } from './strikes';
import { Hand } from './hands';
import { playKata } from './kata';
import { buildKatas, type Katas } from './katakicks';
import { P, POSE_N, Part, copyLegs, legIK, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';

/** `r`, if there is one, is passed through on the way back to the stance (a kick folds before the foot is put down). */
export interface AnimKeys { a: Pose; h: Pose; h2: Pose; f: Pose; r?: Pose }

/** Attack keys beyond the plain AnimIds: the same kind of move done high, low, long or in the air. */
type KeyId = AnimId | 'slashBack' | 'shaftArc' | 'shaftChop' | 'shaftVault' | 'slashHeavy' | 'slashLow' | 'slashAir' | 'stabLow' | 'stabHeavy' | 'stabLong' | 'stabAir' | 'eyebeamAir' | 'haul' | 'highNoon' | 'buttLow' | 'chopAir';

export interface PoseSet {
  /** Authored clips, worked out for this body (null = they did not load: poses alone). */
  clips: ClipSet | null;
  stance: Pose; crouch: Pose; block: Pose; crouchBlock: Pose;
  rise: Pose; fall: Pose; dash: Pose; backdash: Pose; hover: Pose; pulled: Pose; arched: Pose;
  launched: Pose; down: Pose; kneel: Pose; slump: Pose; thrown: Pose;
  /** Reactions, evasions, entrances and victories. */
  moments: Moments;
  /** Both sides of a throw. */
  holds: Holds; helds: Helds;
  keys: Record<KeyId, AnimKeys>;
  acts: Acts; finale: Finale;
  /** Moves with choreography of their own (kata.ts), by slot. */
  katas: Katas;
  /** Highwire: what she does on the line, by where she is on it (katawire.ts). */
  wire: Record<WireKey, Pose> | null;
  /** Knees out of a clinch: right, then left. */
  kneeing: [AnimKeys, AnimKeys];
  /** The other side's blow of an air string. */
  airOther: AnimKeys;
  /** Whose body this is; the hands of their stance; what a guest does in place of the hero whose moves they use; and how they go down. */
  who: FinaleKey; hands: [Hand, Hand]; own: Own | null; defeat: Defeat;
  lead: number; rear: number;
  /** Fights with a spear or a polearm. */
  shaft: boolean;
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
  /** The shape each hand is in (hands.ts), how fast it takes it (1/s), how much the fingers stir on their own (0…1), and a stretch (-1) or clench (+1) on top. */
  handL: Hand;
  handR: Hand;
  handRate: number;
  life: number;
  flexL: number;
  flexR: number;
  /** Feet stand on the floor (the model keeps them there and lifts them to step). */
  planted: boolean;
  /** How strongly the head turns to face the rival (0…1), and its pitch when it does (+ = down). */
  look: number;
  lookX: number;
  /** The right hand's weapon has been thrown. */
  thrown: boolean;
  /** Extra glow of the suit's vents and seams (0 = none). */
  glow: number;
  /** Seen edge-on through a fold: width of the figure (1 = normal). */
  thin: number;
  /** How tall the rival is, as `size` is for this hero. Set by the model. */
  foe: number;
  /** Metres the hero is drawn off the floor on top of the simulation's height. */
  up: number;
  /** Drawn `gap` metres from the rival (negative = on their far side) as far as `close` (0…1) says. */
  gap: number;
  close: number;
  /** Both hands are needed: the weapon goes on the back, the daggers in their sheaths. */
  stow: boolean;
  /** This is the second light of an air string: the other side strikes. */
  other: boolean;
  /** Clash: -1 = being pushed over … 1 = pushing the rival over; and what is left of it (1 → 0). Set by the model. */
  shove: number;
  left: number;
  /** The rival is on the end of the hero's line, being brought in. Set by the model. */
  hauling: boolean;
  /** Something is in the hands; and it is being thrown high rather than flat. Set by the model. */
  loaded: boolean;
  lob: boolean;
  /** The polearm's butt stands on the floor: how firmly (0…1), and how many metres in front of the body. */
  plantW: number;
  plantZ: number;
  /** How much of the hips and legs comes from a clip, which turns the hips itself (0…1). */
  own: number;
  /** Just come down from a jump: 0 … 1 (1 = that is over). Set by the model. */
  land: number;
  /** Palms on the floor, left and right: how firmly, and where (m to the left, and ahead). */
  palm: [{ w: number; x: number; z: number }, { w: number; x: number; z: number }];
  /** The hero's size against the standard body (`costume.height`). Set by the model. */
  size: number;
}

export const newAnimInfo = (): AnimInfo => ({ rate: 14, legs: 0, limb: Limb.None, swing: 0, vis: 1, phase: -1, u: 0, handL: Hand.Ready, handR: Hand.Ready, handRate: 16, life: 0, flexL: 0, flexR: 0, planted: true, look: 0.8, lookX: 0, thrown: false, glow: 0, thin: 1, plantW: 0, plantZ: 0.4, own: 0, land: 1, palm: [{ w: 0, x: 0, z: 0 }, { w: 0, x: 0, z: 0 }], size: 1, foe: 1, up: 0, gap: 1, close: 0, stow: false, other: false, shove: 0, left: 1, loaded: false, lob: false, hauling: false });

export const ANIM_LIMB: Record<AnimId, Limb> = {
  jab: Limb.HandL, strike: Limb.HandR, kick: Limb.FootL, sweep: Limb.FootR, uppercut: Limb.HandR, overhead: Limb.HandR,
  lunge: Limb.HandR, spin: Limb.HandR, slam: Limb.HandR, cast: Limb.HandR, throw: Limb.HandR, airkick: Limb.FootL,
  dive: Limb.HandR, flurry: Limb.HandR, vanish: Limb.None, crown: Limb.HandR,
  slash: Limb.HandR, stab: Limb.HandR, toss: Limb.HandR, eyebeam: Limb.None, tether: Limb.HandR, summon: Limb.HandR, blast: Limb.HandR, rise: Limb.HandR, salvo: Limb.None,
  cross: Limb.HandR, hook: Limb.HandL, backfist: Limb.HandL, elbow: Limb.HandR, palm: Limb.HandR, shoulder: Limb.None, headbutt: Limb.None, knee: Limb.FootR,
  frontkick: Limb.FootR, roundhouse: Limb.FootR, spinkick: Limb.FootR, axekick: Limb.FootR, flyknee: Limb.FootR, slide: Limb.FootR, leap: Limb.HandR,
  butt: Limb.HandR, arc: Limb.HandR, arcback: Limb.HandR, scoop: Limb.HandR, crossram: Limb.None, vaultkick: Limb.FootL, polevault: Limb.HandR,
  barswing: Limb.FootR, anchor: Limb.None, overswing: Limb.FootR, cradle: Limb.FootR,
};

/** Reach the plain animation already covers; anything longer steps the body in. */
const BASE_REACH: Partial<Record<AnimId, number>> = {
  jab: 0.8, strike: 1.1, kick: 1.0, sweep: 1.1, uppercut: 0.7, overhead: 1.0, lunge: 1.3, spin: 0.9,
  throw: 0.8, airkick: 1.0, slash: 1.0, flurry: 1.2,
  cross: 1.0, hook: 0.85, backfist: 1.0, elbow: 0.85, palm: 1.05, shoulder: 0.9, headbutt: 0.8, knee: 0.85, frontkick: 1.2, roundhouse: 1.15, spinkick: 1.2, axekick: 1.1, flyknee: 0.95, slide: 1.2, leap: 1.1,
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
    case 'ironroot': return { ...base, py: -0.15, pelY: -0.5, spX: 0.26, chX: 0.1, chY: 0.05, aLx: 0.92, eL: 1.5, aLz: 0.36, aLy: -0.05, aLt: 0.35, aRx: 0.6, eR: 1.95, aRz: 0.46, aRy: -0.12, aRt: 0.3, tLz: 0.2, tRz: 0.2, fl: [0.38, 0], fr: [-0.36, 0.02] };
    // Coiled and low on the balls of her feet, blades reversed: one drawn back high, one low in front.
    case 'zephyra': return { ...base, py: -0.12, pelY: -0.7, chY: -0.1, spX: 0.3, chX: 0.06, aLx: 1.0, eL: 1.15, aLz: 0.3, aLy: -0.25, wL: 0.25, aRx: -0.35, eR: 1.75, aRz: 0.75, aRy: 0.15, wR: 0.2, fl: [0.36, 0], fr: [-0.32, 0.05] };
    // Relaxed shoulders and lowered fists leave the gaze clear for Sunlance.
    case 'helia': return { ...base, py: -0.05, pelY: -0.5, chY: -0.02, spX: 0.1, chX: 0.03, aLx: 0.56, aLz: 0.36, aLy: -0.05, eL: 0.65, aLt: 0.45, aRx: -0.19, aRz: 0.35, aRy: -0.13, eR: 0.45, aRt: 0.35, fl: [0.22, 0.02], fr: [-0.22, 0.045] };
    // Side-on behind the spear: rear hand at the hip, lead hand on the shaft, point at the rival's throat.
    case 'foldwalker': return { ...base, py: -0.1, pelY: -0.85, chY: -0.15, spX: 0.1, chX: 0.02, aLx: 1.0, eL: 0.7, aLz: 0.15, aLy: 0.2, aRx: -0.5, eR: 1.3, aRz: 0.55, aRy: 0.1, spP: 0.16, spW: -0.03, grL: 1, grD: 0.52, slide: 0, fl: [0.38, 0], fr: [-0.34, 0] };
    // Low and loose on bent knees, hands open: the lead one feeling for distance, the launcher arm drawn in behind it.
    case 'tessel': return { ...base, py: -0.14, pelY: -0.3, chY: 0.02, spX: 0.24, chX: 0.07, aLx: 1.0, eL: 1.12, aLz: 0.26, aLy: -0.05, aLt: 0.55, aLb: 0.35, aRx: 0.5, eR: 1.75, aRz: 0.42, aRy: -0.1, aRt: 0.5, aRb: 0.25, tLz: 0.1, tRz: 0.1, fl: [0.31, 0.01], fr: [-0.29, 0.05] };
    // Squared-up and heavy: forearm housings up and apart like a pair of rams.
    case 'ramjack': return { ...base, py: -0.09, pelY: -0.3, chY: -0.05, spX: 0.18, chX: 0.06, aLx: 0.95, eL: 1.7, aLz: 0.3, aLy: -0.05, aLt: 0.3, aRx: 0.68, eR: 1.95, aRz: 0.36, aRy: -0.12, aRt: 0.3, tLz: 0.16, tRz: 0.16, fl: [0.27, 0], fr: [-0.28, 0.02] };
    // Planted wide behind the hammer, which crosses him from the right hip to above the left shoulder.
    case 'thunderhead': return { ...base, ...STORM_STANCE, spW: 0.44, spP: 0.31, slide: 0, grD: 0.32 };
    // Light on her toes with the weight behind her, as on a beam: the lead hand out low and open for balance, the other by the drum at her hip.
    case 'highwire': return { ...base, py: -0.19, pelY: -0.81, chY: -0.06, spX: 0.27, chX: 0.1, hdX: -0.22, aLx: 1.22, eL: 0.55, aLz: 0.34, aLy: 0.05, aLt: 0.7, aLb: 0.35, aRx: -0.63, eR: 1.18, aRz: 0.74, aRy: 0.05, aRt: 0.3, fl: [0.36, 0.015], fr: [-0.24, 0.06] };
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
    case 'ramjack': return { ...S, py: -0.03, spX: -0.1, chX: -0.06, pelY: -0.15, hdX: -0.2, aRx: 2.75, aRz: 0.6, eR: 0.55, aLx: 2.75, aLz: 0.6, eL: 0.55, fl: [0.24, 0], fr: [-0.24, 0] };
    // Leaning on the hammer, its head on the floor beside him; chin up to the weather, the other palm out to feel it.
    case 'thunderhead': return { ...S, py: -0.02, spX: -0.08, chX: -0.08, chY: 0.05, hdX: -0.15, pelY: -0.4, aRx: 0.42, aRz: 0.5, eR: 0.75, spP: -1.5, spW: 0, slide: 0.14, grL: 0, aLx: 0.7, aLz: 0.45, eL: 1.05, aLt: -1.5, fl: [0.22, 0], fr: [-0.2, 0] };
    // Hung off her own line by one hand, ankles crossed, the other hand on her hip, in no hurry to come down.
    case 'highwire': return { ...S, py: 0, tumble: -0.08, spX: -0.04, spZ: 0.12, roll: 0.05, pelY: -0.35, chY: 0.05, hdX: 0.05, aLx: -0.2, aLz: 0.75, aLy: -0.45, eL: 1.6, aRx: 2.95, aRz: 0.16, eR: 0.1, fl: undefined, fr: undefined, tLx: 0.42, tLz: -0.1, kL: 0.75, fL: 0.6, tRx: 0.12, tRz: -0.06, kR: 0.3, fR: 0.75 };
  }
}

/** The hands in the stance, left and right (a weapon in the hand comes before this). */
const HANDS: Record<FighterId, [Hand, Hand]> = {
  ironroot: [Hand.Ready, Hand.Ready], zephyra: [Hand.Grip, Hand.Grip], helia: [Hand.Ready, Hand.Ready], foldwalker: [Hand.Guard, Hand.Grip],
  tessel: [Hand.Guard, Hand.Guard], ramjack: [Hand.Ready, Hand.Ready], thunderhead: [Hand.Guard, Hand.Grip],
  highwire: [Hand.Spread, Hand.Ready],
};
/** A hand on its way to a blow: a fist is still loose, an open hand still gathered. */
const loaded = (h: Hand): Hand => (h === Hand.Fist ? Hand.Relaxed : h === Hand.Ready ? Hand.Ready : h === Hand.Claw || h === Hand.Brace ? Hand.Spread : Hand.Ready);
/** The hands of a blow, left and right. */
const HAND_OF: Partial<Record<AnimId, [Hand, Hand]>> = {
  jab: [Hand.Fist, Hand.Ready], strike: [Hand.Ready, Hand.Fist], uppercut: [Hand.Ready, Hand.Fist], overhead: [Hand.Fist, Hand.Fist], lunge: [Hand.Fist, Hand.Fist],
  spin: [Hand.Blade, Hand.Blade], slam: [Hand.Fist, Hand.Fist], cast: [Hand.Spread, Hand.Spread], throw: [Hand.Claw, Hand.Claw], flurry: [Hand.Fist, Hand.Fist],
  vanish: [Hand.Ready, Hand.Ready], crown: [Hand.Spread, Hand.Spread], slash: [Hand.Ready, Hand.Blade], stab: [Hand.Ready, Hand.Blade], toss: [Hand.Guard, Hand.Guard],
  eyebeam: [Hand.Spread, Hand.Spread], tether: [Hand.Claw, Hand.Fist], summon: [Hand.Ready, Hand.Claw], blast: [Hand.Ready, Hand.Spread], rise: [Hand.Blade, Hand.Fist], salvo: [Hand.Fist, Hand.Fist],
  cross: [Hand.Ready, Hand.Fist], hook: [Hand.Fist, Hand.Ready], backfist: [Hand.Fist, Hand.Ready], elbow: [Hand.Ready, Hand.Fist], palm: [Hand.Fist, Hand.Guard], shoulder: [Hand.Fist, Hand.Fist],
  headbutt: [Hand.Claw, Hand.Claw], knee: [Hand.Claw, Hand.Claw], flyknee: [Hand.Claw, Hand.Claw], sweep: [Hand.Guard, Hand.Brace], slide: [Hand.Guard, Hand.Brace], leap: [Hand.Ready, Hand.Fist],
  dive: [Hand.Blade, Hand.Blade],
};

/** Left for right and right for left. */
function swapped(p: Pose, arms: boolean): Pose {
  const q = p.slice(), sw = (a: number, b: number) => { q[a] = p[b]; q[b] = p[a]; };
  sw(P.tLx, P.tRx); sw(P.tLz, P.tRz); sw(P.kL, P.kR); sw(P.fL, P.fR);
  if (arms) { sw(P.aLx, P.aRx); sw(P.aLz, P.aRz); sw(P.aLy, P.aRy); sw(P.eL, P.eR); sw(P.wL, P.wR); sw(P.aLt, P.aRt); sw(P.aLb, P.aRb); q[P.pelY] = -p[P.pelY]; }
  q[P.chY] = -p[P.chY];
  return q;
}

/** The second light of an air string, from the other side: the other leg, the other blade, or a fist after a knee. */
function otherSide(id: FighterId, keys: Record<KeyId, AnimKeys>, air: (o: PoseSpec) => Pose): AnimKeys {
  const both = (k: AnimKeys, arms: boolean): AnimKeys => ({ a: swapped(k.a, arms), h: swapped(k.h, arms), f: swapped(k.f, arms), h2: swapped(k.h2, arms) });
  if (id === 'ironroot' || id === 'ramjack') {
    const h = air({ spX: 0.36, chX: 0.1, pelY: 0.35, chY: 0.6, aRx: 1.75, aRz: 0.2, aRy: 0.45, eR: 0.2, aRt: 1.1, aLx: 0.3, aLz: 0.55, eL: 1.6, tLx: 0.95, kL: 1.5, tRx: -0.25, kR: 0.9 });
    return { a: air({ spX: 0.02, pelY: -0.6, chY: -0.55, aRx: 0.55, aRz: 0.85, eR: 2.0, aLx: 1.2, eL: 1.2, tLx: 1.0, kL: 1.7, tRx: 0.4, kR: 1.5 }), h, f: h, h2: h };
  }
  if (id === 'zephyra') {
    const h = air({ spX: 0.12, chX: -0.08, pelY: -0.5, chY: -0.5, aLx: 1.75, aLz: 0.7, aLy: 0.5, eL: 0.15, flL: 1, aRx: 0.1, aRz: 0.9, eR: 1.0, tLx: 0.2, kL: 1.1, tRx: 1.0, kR: 1.5 });
    return { a: air({ spX: 0.4, chY: 0.6, pelY: 0.2, aLx: 0.7, aLz: 0.1, aLy: -0.8, eL: 1.5, flL: 1, aRx: 0.4, aRz: 0.6, eR: 1.2, tLx: 1.0, kL: 1.8, tRx: 0.6, kR: 1.7 }), h, f: h, h2: h };
  }
  return both(keys.airkick, id !== 'foldwalker' && id !== 'thunderhead');
}

/**
 * Throw the whole body into a blow of the hands: sink and coil further on the
 * load, turn, lean and step further on the hit, and come up onto the rear toes.
 */
function committed(q: { a: PoseSpec; h: PoseSpec; f: PoseSpec }, S: Stand): { a: PoseSpec; h: PoseSpec; f: PoseSpec } {
  const more = (o: PoseSpec, turn: number, lean: number, step: number): PoseSpec => {
    const n: PoseSpec = { ...o }, from = (k: 'pelY' | 'chY' | 'spX' | 'spZ' | 'px' | 'py', g: number, lo: number, hi: number) => { const b = S[k] ?? 0, v = o[k] ?? b; n[k] = Math.max(lo, Math.min(hi, b + (v - b) * g)); };
    from('pelY', turn, -1.35, 0.85); from('chY', turn, -0.95, 1.05); from('spX', lean, -0.4, 0.7); from('spZ', 1.35, -0.5, 0.6);
    n.px = (o.px ?? 0) + (step ? 0.1 : -0.05); n.py = Math.max(-0.34, (o.py ?? S.py ?? 0) - (step ? 0.035 : 0.06));
    // the shoulders turn further, so the arms open by as much: the fist stays on its line
    const over = (n.pelY ?? 0) + (n.chY ?? 0) - (o.pelY ?? S.pelY ?? 0) - (o.chY ?? S.chY ?? 0);
    if (step) { n.aRy = (o.aRy ?? 0) + over; n.aLy = (o.aLy ?? 0) - over; }
    const fl = o.fl ?? S.fl, fr = o.fr ?? S.fr;
    n.fl = [fl[0] + step, fl[1]]; n.fr = [fr[0] + step * 0.55, step ? Math.max(0.09, fr[1]) : fr[1]];
    return n;
  };
  return { ...q, a: more(q.a, 1.2, 1.2, 0), h: more(q.h, 1.3, 1.45, 0.16), f: more(q.f, 1.3, 1.45, 0.16) };
}

/** `whose`: whose finishing sequence (guests have their own). */
export function buildPoses(id: FighterId, d: Dims, whose: FinaleKey = id): PoseSet {
  const S = stanceOf(id), py = S.py ?? 0;
  const lead = S.fl[0], rear = S.fr[0];
  const leg = (d.L1 + d.L2) / 0.83;
  const spear = id === 'foldwalker' || id === 'thunderhead', knives = id === 'zephyra', big = id === 'ironroot' || id === 'ramjack';
  const cy = -0.38 * leg;
  // A guest stands in a way of their own; the blows are still thrown from the stance they were made for.
  const guest = isGuest(whose) ? whose : null, G = guest ? GUEST_STANCE[guest] : S;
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
  key('jab', mkP({ px: -0.08, py: py - 0.05, pelY: -0.45, chY: -0.02, spX: -0.02, spZ: 0.06, aLx: 0.6, eL: 2.25, aLz: 0.3, aRx: 0.85, eR: 2.1 }),
    mkP({ px: 0.26, py: py - 0.05, pelY: -0.95, chY: -0.62, spX: 0.3, spZ: -0.05, aLx: 1.84, aLz: 0.05, aLy: 1.35, eL: 0.05, aRx: 0.75, aRz: 0.35, eR: 2.15, fl: [lead + 0.3, 0], fr: [rear + 0.1, 0.07] }),
    mkP({ px: 0.24, py: py - 0.05, pelY: -0.88, chY: -0.55, spX: 0.27, aLx: 1.62, eL: 0.35, aLz: 0.1, aLy: 1.1, aRx: 0.75, aRz: 0.35, eR: 2.15, fl: [lead + 0.3, 0], fr: [rear + 0.12, 0.05] }));
  key('strike', mkP({ px: -0.12, py: py - 0.07, pelY: -0.95, chY: -0.75, spX: -0.02, spZ: 0.08, aRx: -0.55, aRz: 0.75, eR: 1.75, ...(spear ? {} : { aLx: 1.2, eL: 0.9, aLz: 0.2 }), fr: [rear - 0.04, 0] }),
    mkP({ px: 0.26, py: py - 0.12, pelY: 0.45, chY: 0.75, spX: 0.34, chX: 0.08, spZ: -0.06, aRx: 1.88, aRz: 0.2, aRy: 0.8, eR: big ? 0.3 : 0.12, ...offL, aLx: -0.35, fl: [lead + 0.26, 0], fr: [rear + 0.04, 0.05] }),
    mkP({ px: 0.28, py: py - 0.12, pelY: 0.6, chY: 1.0, spX: 0.36, aRx: 1.7, aRz: 0.05, aRy: 0.2, eR: 0.6, ...offL, aLx: -0.4, fl: [lead + 0.26, 0], fr: [rear + 0.04, 0.06] }));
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
  // A grab that finds nobody: both hands shot out, closed on air, and drawn back. (One that connects is played by holds.ts.)
  key('throw', mkP({ px: -0.04, py: py - 0.06, spX: 0.2, pelY: -0.3, chY: 0, aLx: 0.6, eL: 1.5, aLz: 0.5, aRx: 0.4, eR: 1.6, aRz: 0.5, grL: 0 }),
    mkP({ px: 0.26, py: py - 0.1, spX: 0.36, pelY: -0.1, chY: 0.05, aLx: 1.75, aRx: 1.7, eL: 0.25, eR: 0.25, aLz: 0.28, aRz: 0.28, grL: 0, fl: [lead + 0.2, 0], fr: [rear + 0.06, 0.04] }),
    mkP({ px: 0.22, py: py - 0.1, spX: 0.42, pelY: -0.1, chY: 0.05, aLx: 1.3, aRx: 1.25, eL: 1.0, eR: 1.0, aLz: 0.1, aRz: 0.1, aLy: -0.4, aRy: -0.4, grL: 0, fl: [lead + 0.2, 0], fr: [rear + 0.06, 0.03] }));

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
    mkP({ px: 0.14, py: py - 0.05, pelY: 0.3, chY: 0.45, spX: 0.24, aRx: 1.75, aRz: 0.1, aRy: 0.65, eR: 0.1, aRt: 1.3, aRb: 0.9, aLx: 1.6, aLz: 0.15, aLy: -0.45, eL: 0.4, aLt: 1.3, aLb: 0.7, grL: 0, fl: [lead + 0.14, 0] }));
  key('crown', mkP({ py: py + 0.02, spX: -0.25, chX: -0.12, hdX: -0.3, aLx: 0.6, aLz: 1.9, eL: 0.4, aRx: 0.6, aRz: 1.9, eR: 0.4, grL: 0, fl: [lead + 0.06, 0], fr: [rear - 0.06, 0] }),
    mkP({ px: 0.2, py: py - 0.1, spX: 0.4, pelY: 0.2, chY: 0.6, aRx: 1.45, aRz: 0.05, eR: 0.05, ...offL, aLx: -0.3, fl: [lead + 0.26, 0] }));
  // Arm thrown up to the sky, then the sky pulled down with it.
  key('summon', mkP({ py: py + 0.05, px: -0.03, spX: -0.28, chX: -0.16, spZ: 0.1, pelY: -0.2, hdX: -0.45, aRx: 2.95, aRz: 0.2, eR: 0.2, ...offL, aLx: 0.1, aLz: 0.6, eL: 1.1, grL: 0, fr: [rear, 0.05] }),
    mkP({ px: 0.12, py: py - 0.16, spX: 0.42, chX: 0.12, pelY: 0.15, chY: 0.35, aRx: 0.95, aRz: 0.3, eR: 1.15, ...offL, aLx: -0.45, aLz: 0.6, eL: 1.0, grL: 0, fl: [lead + 0.12, 0] }),
    mkP({ px: 0.12, py: py - 0.2, spX: 0.5, chX: 0.14, pelY: 0.2, chY: 0.4, aRx: 0.55, aRz: 0.4, eR: 1.35, ...offL, aLx: -0.45, aLz: 0.65, eL: 1.0, grL: 0, fl: [lead + 0.12, 0] }));
  // Palm cannon: loaded at the hip, thrust out open, kicked back by the shot.
  key('blast', mkP({ px: -0.1, py: py - 0.08, pelY: -0.9, chY: -0.6, spX: 0.08, aRx: -0.6, aRz: 0.45, eR: 1.7, aRt: 0.8, aRb: 0.6, aLx: 1.1, eL: 0.9, aLz: 0.3, grL: 0 }),
    mkP({ px: 0.2, py: py - 0.1, pelY: 0.4, chY: 0.65, spX: 0.24, aRx: 1.8, aRz: 0.05, aRy: 0.95, eR: 0.04, aRt: 1.5, aRb: 1.35, aLx: -0.2, aLz: 0.5, eL: 1.6, grL: 0, fl: [lead + 0.22, 0] }),
    mkP({ px: 0.06, py: py - 0.08, pelY: 0.1, chY: 0.2, spX: -0.04, chX: -0.1, aRx: 1.55, aRz: 0.15, aRy: 0.3, eR: 0.6, aRt: 1.5, aRb: 1.35, aLx: 0.1, aLz: 0.6, eL: 1.5, grL: 0, fl: [lead + 0.22, 0] }));
  // Launcher arm punched out along the line, the other hand locked on the wrist; then hauling.
  key('tether', mkP({ px: -0.1, py: py - 0.05, pelY: -0.7, chY: -0.5, spX: 0.1, aRx: -0.35, aRz: 0.35, eR: 1.7, aLx: 0.9, eL: 1.2, grL: 0 }),
    mkP({ px: 0.18, py: py - 0.08, pelY: 0.35, chY: 0.5, spX: 0.26, aRx: 1.82, aRz: 0.06, aRy: 0.8, eR: 0.03, aRt: 1.2, aLx: 1.5, aLy: -0.6, aLz: 0.05, eL: 0.7, grL: 0, fl: [lead + 0.2, 0] }));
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
  // First cut: up from the hip and across, opening the whole body, the other blade thrown back for balance.
  key('slash', mkP({ px: -0.1, py: py - 0.1, pelY: -1.05, chY: -0.65, spX: 0.42, spZ: 0.16, aRx: 0.1, aRz: 0.75, aRy: 0.35, eR: 1.1, wR: 0.2, aLx: 1.2, eL: 1.5, aLz: 0.2 }),
    mkP({ px: 0.26, py: py + 0.02, pelY: 0.35, chY: 0.75, spX: 0.12, chX: -0.04, spZ: -0.1, aRx: 1.85, aRz: 0.3, aRy: 0.35, eR: 0.12, wR: 0.3, flR: 1, aLx: -0.65, aLz: 0.75, eL: 0.6, fl: [lead + 0.24, 0], fr: [rear + 0.14, 0.09] }),
    mkP({ px: 0.27, py: py + 0.03, pelY: 0.55, chY: 1.0, spX: 0.0, chX: -0.1, spZ: -0.14, aRx: 2.3, aRz: 0.25, aRy: -0.3, eR: 0.5, wR: 0.3, flR: 1, aLx: -0.8, aLz: 0.8, eL: 0.6, fl: [lead + 0.24, 0], fr: [rear + 0.16, 0.1] }));
  // The other hand's cut comes down from where the first one ended, sinking into a long step.
  key('slashBack', mkP({ px: 0.12, py: py + 0.03, pelY: 0.4, chY: 0.8, spX: -0.02, aLx: 2.3, aLz: 0.35, aLy: -0.5, eL: 1.5, wL: 0.2, flL: 1, aRx: 1.2, aRz: 0.3, eR: 1.4, flR: 1, fl: [lead + 0.12, 0.05], fr: [rear + 0.16, 0.04] }),
    mkP({ px: 0.36, py: py - 0.14, pelY: -0.95, chY: -0.6, spX: 0.5, chX: 0.06, spZ: 0.1, aLx: 1.55, aLz: 0.2, aLy: 0.8, eL: 0.1, wL: 0.2, flL: 1, aRx: -0.55, aRz: 0.95, eR: 0.7, fl: [lead + 0.42, 0], fr: [rear + 0.14, 0.09] }),
    mkP({ px: 0.38, py: py - 0.16, pelY: -1.2, chY: -0.85, spX: 0.56, chX: 0.08, spZ: 0.12, aLx: 0.75, aLz: 0.55, aLy: 1.1, eL: 0.25, wL: 0.2, flL: 1, aRx: -0.65, aRz: 1.05, eR: 0.7, fl: [lead + 0.42, 0], fr: [rear + 0.14, 0.09] }));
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
    mkP({ px: 0.2, pelY: 0.3, chY: 0.6, spX: 0.36, aRx: 1.88, aRz: 0.05, aRy: 0.75, eR: 0.05, wR: 0.4, flR: 1, ...offL, aLx: -0.3, aLz: 0.5, eL: 0.9, grL: 0, fl: [lead + 0.22, 0], fr: [rear + 0.06, 0.06] }),
    mkP({ px: 0.22, pelY: 0.45, chY: 0.85, spX: 0.5, aRx: 0.85, aRz: 0, aRy: -0.6, eR: 0.35, wR: 0.5, flR: 1, ...offL, aLx: -0.4, aLz: 0.5, eL: 0.9, grL: 0, fl: [lead + 0.22, 0], fr: [rear + 0.08, 0.1] }));
  key('dive', mkA({ tumble: -0.1, spX: 0.1, tLx: 1.6, kL: 2.2, tRx: 1.4, kR: 2.2, aLx: 2.4, aRx: 2.6, eL: 1.0, eR: 1.0, aLz: 0.4, aRz: 0.4, grL: 0 }),
    knives
      // blades first: laid out flat behind both points
      ? mkA({ tumble: 1.8, spX: -0.08, chX: -0.1, hdX: -0.75, pelY: 0, chY: 0, aLx: 2.8, aRx: 2.85, aLz: 0.08, aRz: 0.08, eL: 0.08, eR: 0.08, flL: -0.6, flR: -0.6, tLx: -0.15, kL: 0.15, tRx: 0.1, kR: 0.75, fL: 0.8, fR: 0.8 })
      : mkA({ tumble: -0.38, spX: 0.1, tLx: 0.55, kL: 0, fL: 0.2, tRx: 0.9, kR: 1.4, aLx: -0.3, aRx: -0.3, aLz: 0.7, aRz: 0.7, eL: 0.5, eR: 0.5, grL: 0 }));
  if (knives) key('flurry', mkP({ px: 0.05, py: py - 0.04, pelY: -0.5, chY: -0.4, spX: 0.3, aRx: 1.1, aRz: 0.9, eR: 1.6, aLx: 1.2, aLz: 0.1, eL: 1.7 }),
    mkP({ px: 0.18, pelY: 0.3, chY: 0.7, spX: 0.35, aRx: 1.85, aRy: 0.6, eR: 0.15, aLx: 0.6, aLz: 1.0, eL: 1.5, fl: [lead + 0.14, 0] }), undefined,
    mkP({ px: 0.18, pelY: -0.75, chY: -0.6, spX: 0.35, aLx: 1.85, aLy: 0.9, eL: 0.15, aRx: 0.6, aRz: 1.0, eR: 1.5, fl: [lead + 0.14, 0] }));
  else key('flurry', mkP({ px: 0, py: py - 0.06, pelY: -0.5, chY: -0.35, spX: 0.24, aRx: -0.2, aRz: 0.4, eR: 1.9, aLx: 0.6, eL: 2.0, grL: 0 }),
    mkP({ px: 0.2, py: py - 0.08, pelY: 0.4, chY: 0.6, spX: 0.32, aRx: 1.86, aRz: 0.12, aRy: 0.85, eR: 0.05, aLx: -0.2, aLz: 0.4, eL: 1.9, grL: 0, fl: [lead + 0.2, 0] }), undefined,
    mkP({ px: 0.2, py: py - 0.08, pelY: -0.8, chY: -0.6, spX: 0.32, aLx: 1.86, aLz: 0.12, aLy: 1.2, eL: 0.05, aRx: -0.2, aRz: 0.4, eR: 1.9, grL: 0, fl: [lead + 0.2, 0] }));

  // ---- the spear (or, bare-handed, a straight spear-hand)
  const g: PoseSpec = spear ? { grL: 1 } : { grL: 0, aLx: -0.2, aLz: 0.4, eL: 1.4 };
  key('stab', mkP({ px: -0.08, pelY: -1.05, chY: -0.3, spX: 0.08, aRx: -0.85, aRz: 0.55, eR: 1.45, spP: 0.08, spW: -0.02, slide: -0.05, grD: 0.5, ...g }),
    mkP({ px: 0.22, py: py - 0.05, pelY: -0.45, chY: 0.1, spX: 0.26, aRx: 0.7, aRz: 0.2, aRy: -0.1, eR: 0.65, spP: 0.06, spW: 0.02, slide: 0.1, grD: 0.42, ...g, fl: [lead + 0.22, 0] }));
  key('stabHeavy', mkP({ px: -0.2, py: py - 0.08, pelY: -1.2, chY: -0.45, spX: 0.02, aRx: -1.05, aRz: 0.55, eR: 1.35, spP: 0.05, spW: -0.02, slide: -0.1, grD: 0.48, ...g, fr: [rear - 0.06, 0] }),
    mkP({ px: 0.42, py: py - 0.16, pelY: 0.1, chY: 0.45, spX: 0.4, aRx: 1.15, aRz: 0.12, aRy: -0.25, eR: 0.25, spP: 0.05, spW: 0, slide: 0.22, grD: 0.3, ...g, fl: [lead + 0.5, 0], fr: [rear + 0.02, 0.06] }));
  // One hand at the very butt, the body stretched out behind the point.
  key('stabLong', mkP({ px: -0.26, py: py - 0.12, pelY: -1.3, chY: -0.5, spX: 0.0, aRx: -1.1, aRz: 0.55, eR: 1.3, spP: 0.05, spW: -0.02, slide: -0.12, grD: 0.48, ...g, fr: [rear - 0.08, 0] }),
    mkP({ px: 0.55, py: py - 0.2, pelY: 0.45, chY: 0.65, spX: 0.5, aRx: 1.12, aRz: 0.05, aRy: -0.15, eR: 0.04, spP: 0.04, spW: 0, slide: 0.58, grL: 0, aLx: -0.9, aLz: 0.5, eL: 0.2, fl: [lead + 0.66, 0], fr: [rear - 0.05, 0.05] }));
  // The whole length swung level from behind the shoulder; its far end does the work.
  key('shaftArc', mkP({ px: -0.14, py: py - 0.08, pelY: -1.05, chY: -0.75, spX: 0.05, aRx: 0.35, aRz: 1.0, aRy: 0.5, eR: 1.2, spP: 0.22, spW: -1.9, slide: 0, grL: 1, grD: 0.34, fr: [rear - 0.04, 0] }),
    mkP({ px: 0.26, py: py - 0.12, pelY: 0.2, chY: 0.4, spX: 0.28, aRx: 1.45, aRz: 0.3, aRy: 0.2, eR: 0.35, spP: 0.04, spW: 0.05, slide: 0.24, grL: 1, grD: 0.26, fl: [lead + 0.3, 0], fr: [rear + 0.04, 0.05] }),
    mkP({ px: 0.28, py: py - 0.12, pelY: 0.55, chY: 0.85, spX: 0.3, aRx: 1.3, aRz: 0.15, aRy: -0.4, eR: 0.5, spP: -0.08, spW: 1.15, slide: 0.22, grL: 1, grD: 0.26, fl: [lead + 0.3, 0], fr: [rear + 0.04, 0.06] }));
  // Carried on up from the arc, over the head and down like an axe.
  key('shaftChop', mkP({ px: 0.04, py: 0.0, pelY: -0.3, chY: -0.1, spX: -0.26, chX: -0.14, aRx: 2.6, aRz: 0.3, eR: 0.9, spP: 2.15, spW: 0, slide: 0.05, grL: 1, grD: 0.36, fl: [lead + 0.05, 0.05], fr: [rear, 0] }),
    mkP({ px: 0.3, py: py - 0.22, pelY: 0.1, chY: 0.25, spX: 0.62, chX: 0.16, aRx: 1.35, aRz: 0.2, eR: 0.25, spP: -0.3, spW: 0, slide: 0.24, grL: 1, grD: 0.3, fl: [lead + 0.36, 0], fr: [rear + 0.02, 0.05] }),
    mkP({ px: 0.3, py: py - 0.27, pelY: 0.15, chY: 0.3, spX: 0.74, chX: 0.18, aRx: 1.1, aRz: 0.2, eR: 0.3, spP: -0.42, spW: 0, slide: 0.24, grL: 1, grD: 0.3, fl: [lead + 0.36, 0], fr: [rear + 0.02, 0.05] }));
  // Up the planted shaft, tucked over the top of it, and down with the point.
  key('shaftVault', mkA({ ...plain, py: 0.38, tumble: 0.1, spX: 0.4, aRx: 1.7, aRz: 0.2, eR: 0.7, spP: 1.45, spW: 0, slide: -0.62, grL: 1, grD: 0.35, tLx: 1.9, kL: 2.1, tRx: 1.4, kR: 2.0 }),
    mkA({ ...plain, py: 0.12, spX: 0.5, chX: 0.15, pelY: -0.1, chY: 0.25, aRx: 1.5, aRz: 0.2, eR: 0.3, spP: -0.5, spW: 0, slide: 0.12, grL: 1, grD: 0.32, tLx: 1.2, kL: 1.4, tRx: -0.35, kR: 0.8 }),
    mkP({ px: 0.28, py: py - 0.24, pelY: 0, chY: 0.25, spX: 0.66, chX: 0.16, aRx: 1.15, aRz: 0.2, eR: 0.35, spP: -0.55, spW: 0, slide: 0.12, grL: 1, grD: 0.32, fl: [lead + 0.34, 0], fr: [rear, 0.05] }));
  key('stabLow', mkC({ px: -0.06, pelY: -1.0, chY: -0.3, aRx: -0.75, aRz: 0.55, eR: 1.4, spP: -0.12, spW: -0.02, slide: -0.05, grD: 0.5, ...g }),
    mkC({ px: 0.18, py: cy - 0.04, pelY: -0.4, chY: 0.15, spX: 0.55, aRx: 0.6, aRz: 0.25, eR: 0.45, spP: -0.3, spW: 0.02, slide: 0.12, grD: 0.42, ...g }));
  key('stabAir', mkA({ spX: -0.2, chY: -0.3, pelY: -0.8, aRx: 2.3, aRz: 0.4, eR: 1.4, spP: -0.75, spW: 0, slide: -0.1, grD: 0.4, ...g, tLx: 1.2, kL: 2.0, tRx: 0.7, kR: 1.8 }),
    mkA({ spX: 0.5, chX: 0.15, pelY: -0.2, chY: 0.2, aRx: 1.05, aRz: 0.2, eR: 0.35, spP: -0.95, spW: 0, slide: 0.12, grD: 0.32, ...g, tLx: 0.9, kL: 1.7, tRx: -0.1, kR: 1.2 }));
  // Without a shaft to follow, the thrusting arm itself goes out level.
  if (!spear) for (const k of ['stab', 'stabHeavy', 'stabLong'] as KeyId[]) for (const h of [keys[k].h, keys[k].f]) { h[P.aRx] = 1.55 + h[P.spX]; h[P.eR] = 0.05; h[P.aRt] = 1.4; }
  key('vanish', mkC({ ...plain, py: cy - 0.1, spX: 0.7, aLx: 0.7, eL: 2.0, aLy: -0.6, aRx: 0.3, eR: 1.9, aRy: -0.4, spP: 0.9, grL: spear ? 1 : 0, grD: 0.4 }),
    spear ? keys.stab.h.slice() : keys.strike.h.slice());

  const strikes = strikeSpecs(id, S, lead, rear, d.hipY);
  for (const k of ['cross', 'hook', 'backfist', 'elbow', 'palm', 'shoulder', 'headbutt'] as StrikeId[]) if (!(spear && k === 'backfist')) strikes[k] = committed(strikes[k], S);
  for (const k in strikes) { const q = strikes[k as StrikeId]; key(k as KeyId, mk(q.a), mk(q.h), mk(q.f)); if (q.r) keys[k as KeyId].r = mk(q.r); }

  // Straight punches turn over on the way out: thumb up at the chin, knuckles level at the end.
  if (!knives) {
    const turn = (k: KeyId, c: number, load: number, end: number) => { const q = keys[k]; if (!q) return; q.a[c] = load; q.h[c] = end; q.f[c] = end * 0.7; };
    turn('jab', P.aLt, -0.1, 1.3); turn('hook', P.aLt, 0.2, 0.75); turn('leap', P.aRt, -0.2, 1.0);
    if (!spear) { turn('cross', P.aRt, -0.2, 1.35); if (!big) turn('strike', P.aRt, -0.2, 1.1); keys.flurry.h[P.aRt] = keys.flurry.h2[P.aLt] = 1.3; keys.flurry.a[P.aRt] = -0.2; }
  }

  if (id === 'thunderhead') {
    const forms = stormKeys(py, cy, lead, rear), on = { stand: mk, crouch: mkC, air: mkA };
    for (const k in forms) { const q: StormSpec = forms[k as StormKey], make = on[q.on]; key(k as KeyId, make(q.a), make(q.h), make(q.f)); }
    keys.polevault.f = mk(forms.polevault.f);
  }

  if (id === 'ramjack') for (const a of ['jab', 'strike', 'flurry'] as KeyId[]) for (const h of [keys[a].h, keys[a].h2]) h[P.px] += 0.06;
  if (big) for (const k in keys) for (const h of [keys[k as KeyId].h, keys[k as KeyId].f]) { h[P.aLz] = Math.max(h[P.aLz], 0.12); h[P.aRz] = Math.max(h[P.aRz], 0.12); }

  const guard: PoseSpec = id === 'thunderhead'
    // the shaft pushed out in both fists, a gatepost between him and the blow
    ? { ...plain, aRx: 0.8, aRz: 0.4, eR: 1.05, spP: 1.32, spW: 0.5, slide: -0.12, grL: 1, grD: 0.56, chX: 0.08, chY: 0.05 }
    : spear
    // shaft held across the body
    ? { ...plain, aRx: 0.95, aRz: 0.35, eR: 1.35, spP: 0.95, spW: 0.35, slide: 0.05, grL: 1, grD: 0.52, chX: 0.06, chY: 0.1 }
    : big ? { ...plain, aLx: 1.3, eL: 2.0, aLz: 0.28, aLy: -0.35, aRx: 1.2, eR: 2.05, aRz: 0.28, aRy: -0.35, chX: 0.1 }
      : { ...plain, aLx: 1.35, eL: 2.2, aLz: 0.26, aLy: -0.45, aRx: 1.2, eR: 2.25, aRz: 0.24, aRy: -0.45, chX: 0.08 };
  const loose: PoseSpec = { ...plain, grL: 0 };
  const fin = MOVES[whose].finisher;
  const fall = mkA({ tLx: 0.5, kL: 0.6, tRx: 0.05, kR: 0.7, fL: 0.2, fR: 0.4, spX: 0.02, ...(spear ? { spP: 0.35 } : { aLz: 0.75, aRz: 0.8, aLx: 0.5, aRx: 0.3, eL: 0.9, eR: 0.9 }) });
  const katas = buildKatas(id, d, { stand: makePose(S, d), crouch: makePose(C, d), air: fall }, whose);
  // Finishers, clinches and Crown Arts are put together from single blows: give them the trained ones.
  const learn = (k: KeyId, slot: MoveSlot, load: number) => { const q = katas[slot]; if (q) keys[k] = { a: q.p[load].slice(), h: q.p[q.hit].slice(), f: q.p[q.hit + 1].slice(), h2: q.p[q.hit].slice() }; };
  if (id === 'helia') { learn('knee', 'light3', 2); learn('spinkick', 'heavy2', 2); }
  if (id === 'zephyra') learn('roundhouse', 'light3', 2);
  if (id === 'foldwalker') { learn('stab', 'light', 1); learn('stabHeavy', 'light3', 1); learn('stabLong', 'special1', 1); learn('backfist', 'light2', 1); learn('sweep', 'crouchHeavy', 1); }
  if (id === 'thunderhead') { learn('shaftArc', 'heavy', 1); learn('scoop', 'heavy2', 1); }
  if (id === 'highwire') { learn('roundhouse', 'light2', 2); learn('spinkick', 'light3', 2); learn('barswing', 'heavy', 2); }
  const onLine = id === 'highwire' ? wirePoses(py, lead, rear) : null;
  const wires = onLine && (Object.fromEntries(Object.entries(onLine).map(([k, q]) => [k, (q.on === 'air' ? mkA : mk)(q.p)])) as Record<WireKey, Pose>);
  const other = (k: AnimKeys): AnimKeys => { const m = (p: Pose) => { const q = p.slice(); flip(q); return q; }; return { a: m(k.a), h: m(k.h), f: m(k.f), h2: m(k.h2) }; };
  return {
    clips: clipsFor(d),
    katas, wire: wires, kneeing: [keys.knee, other(keys.knee)],
    acts: buildActs(id, S, d),
    finale: buildFinale(id, S, d, keys, fin.hitTicks ?? [30, 90], fin.startup + fin.active + fin.recovery, whose),
    airOther: otherSide(id, keys, mkA),
    who: whose, hands: guest ? GUEST_HANDS[guest] : HANDS[id], own: guest && buildOwn(guest, d), defeat: buildDefeat(whose, S, d),
    stance: makePose(G, d),
    crouch: makePose(C, d),
    block: mk({ px: -0.06, py: py - 0.05, spX: (S.spX ?? 0) + 0.08, ...guard }),
    crouchBlock: mkC({ ...guard, spX: (C.spX ?? 0) + 0.02 }),
    rise: mkA({ tLx: 1.15, kL: 1.8, tRx: 0.35, kR: 1.3, fR: 0.7, spX: (S.spX ?? 0) + 0.06, ...(spear ? {} : { aLz: 0.35, aRz: 0.45 }) }),
    fall,
    dash: mk({ px: 0.12, py: py - 0.08, spX: 0.5, chX: 0.1, ...(spear ? { spP: 0.0 } : { aLx: -0.35, aLz: 0.35, eL: 0.9, aRx: -0.4, aRz: 0.4, eR: 0.9 }) }),
    backdash: mk({ px: -0.1, py: py + 0.02, spX: -0.3, chX: -0.1, ...(spear ? { spP: 0.25 } : { aLx: 0.8, aLz: 0.5, eL: 0.8, aRz: 0.6 }), fl: [lead + 0.16, 0.2], fr: [rear - 0.1, 0.1] }),
    hover: mkA({ ...plain, py: 0.02, spX: -0.03, chX: -0.04, pelY: -0.25, aLx: 0.15, aLz: 0.5, eL: 0.45, aRx: 0.05, aRz: 0.55, eR: 0.45, aLt: -0.4, aRt: -0.4, tLx: 0.62, kL: 1.15, fL: 0.7, tRx: -0.02, kR: 0.22, fR: 0.85, tLz: 0.05, tRz: 0.05 }),
    // Hauled in by the chest: hips and chest lead, head, arms and heels drag behind.
    pulled: mk({ ...loose, px: 0.16, py: py - 0.14, tumble: 0.3, pelX: -0.1, spX: 0.12, chX: -0.28, pelY: 0, chY: 0.15, aLx: -0.45, aLz: 0.75, eL: 0.35, aRx: -0.8, aRz: 0.95, eR: 0.45, spP: 0.5, fl: [-0.1, 0.02], fr: [-0.42, 0.08] }),
    arched: mkA({ ...loose, spX: -0.55, chX: -0.35, pelX: -0.1, pelY: 0, chY: 0, hdX: -0.55, aLx: -0.5, aLz: 1.15, eL: 0.5, aRx: -0.5, aRz: 1.2, eR: 0.5, tLx: -0.3, kL: 0.9, tRx: -0.4, kR: 1.1, spP: 0.8 }),
    launched: mkA({ ...loose, spX: -0.25, chX: -0.1, hdX: -0.4, tLx: 0.8, kL: 0.8, tRx: 0.45, kR: 0.5, aLx: 1.3, aLz: 0.9, eL: 0.4, aRx: 1.0, aRz: 1.0, eR: 0.45, spP: 0.9 }),
    down: makePose({ py: 0.12 - d.hipY, tumble: -Math.PI / 2, pelY: -0.1, spX: 0.06, chX: 0.02, hdX: 0.3, hdY: 0.4, aLx: 0.35, aLz: 1.1, eL: 0.5, aRx: 0.15, aRz: 0.9, eR: 0.4, spP: 1.45, spW: 0, tLx: 0.3, kL: 0.55, tLz: 0.14, tRx: 0.05, kR: 0.12, tRz: 0.12, fL: 0.3, fR: 0.5 }, d),
    kneel: mk({ ...loose, py: -0.47 * leg, spX: 0.45, fl: [0.28, 0], fr: undefined, tRx: -0.05, kR: 1.55, fR: 0.4, aLx: 0.7, aLz: 0.2, eL: 1.2, aRx: 0.3, aRz: 0.4, eR: 0.3, spP: 1.2 }),
    slump: mk({ ...loose, py: -0.5 * leg, spX: 0.7, hdX: 0.6, pelX: 0.1, fl: [0.25, 0], fr: undefined, tRx: 0.05, kR: 1.6, fR: 0.5, aLx: 0.1, aLz: 0.1, eL: 0.2, aRx: 0.1, aRz: 0.15, eR: 0.2, spP: 1.3 }),
    thrown: mkA({ ...loose, spX: -0.2, hdX: -0.4, tLx: 0.9, kL: 1.4, tRx: 0.4, kR: 1.0, aLx: 1.9, aLz: 0.9, eL: 0.5, aRx: 1.7, aRz: 0.8, eR: 0.5, spP: 0.9 }),
    moments: buildMoments(id, S, d, { ...plain, ...winOf(id, S) }),
    holds: buildHolds(S, d), helds: buildHelds(S, d),
    keys, lead: G.fl[0], rear: G.fr[0], shaft: spear,
  };
}

const LIGHT_SLOTS: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['light', 'light2', 'crouchLight', 'airLight']);

/** How the last hit landed: which way it turned them (±1), how hard it was (0…1), and where. */
export interface Reaction { side: number; heavy: number; reel: ReelKind; /** Off the feet since the last blow (so a knock-out finds them on the floor). */ lying: boolean; /** How far they already lay back in the air when they were hit again (radians). */ tip: number }

/** Which set of keys a move uses. */
function keyFor(ps: PoseSet, def: MoveDef, slot: MoveSlot, air: boolean): AnimKeys | undefined {
  let k: KeyId = def.anim;
  const low = slot === 'crouchLight' || slot === 'crouchHeavy';
  if (k === 'slash') k = low ? 'slashLow' : air ? 'slashAir' : slot === 'heavy' || slot === 'heavy2' ? 'slashHeavy' : slot === 'light2' ? 'slashBack' : k;
  else if (k === 'stab') k = low ? 'stabLow' : air ? 'stabAir' : slot === 'special1' ? 'stabLong' : slot === 'heavy' || slot === 'light3' ? 'stabHeavy' : k;
  else if (k === 'butt' && low) k = 'buttLow';
  else if (k === 'overhead' && air && ps.keys.chopAir) k = 'chopAir';
  else if (ps.shaft && k === 'strike') k = 'shaftArc';
  else if (ps.shaft && k === 'overhead') k = 'shaftChop';
  else if (ps.shaft && k === 'leap') k = 'shaftVault';
  else if (k === 'eyebeam') k = slot === 'crownArt' ? 'highNoon' : air ? 'eyebeamAir' : k;
  return ps.keys[k] ?? ps.keys.strike;
}

/**
 * Write the pose `fs` should be in into `out`. `walk` is the walk-cycle phase
 * the model keeps; `time` a free-running clock in seconds for idles; `react`
 * says how the last hit landed (-1…1 = which way it turned them, `heavy` 0…1).
 */
export function targetPose(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef | undefined, time: number, walk: number, info: AnimInfo, react: Reaction, from: Pose | null = null) {
  info.rate = 14; info.legs = 0; info.limb = Limb.None; info.swing = 0; info.vis = 1; info.phase = -1; info.u = 0; info.handL = ps.hands[0]; info.handR = ps.hands[1]; info.handRate = 16; info.life = 0.25; info.flexL = 0; info.flexR = 0;
  info.planted = true; info.look = 0.8; info.lookX = 0; info.thrown = false; info.glow = 0; info.thin = 1; info.plantW = 0; info.own = 0; info.up = 0; info.close = 0; info.stow = false; info.palm[0].w = info.palm[1].w = 0;
  const t = Math.max(0, fs.stateTicks || 0);
  if ((fs.state === 'hit' || fs.state === 'launched' || fs.state === 'down' || fs.state === 'ko' || fs.state === 'thrown' || fs.state === 'getup' || fs.state === 'pulled' || fs.state === 'wallBounce')) { info.handL = info.handR = fs.state === 'launched' || fs.state === 'wallBounce' ? Hand.Spread : fs.state === 'down' || fs.state === 'ko' ? Hand.Relaxed : fs.state === 'getup' && t < 5 ? Hand.Brace : fs.state === 'getup' ? ps.hands[0] : Hand.Claw; info.handRate = 13; }
  const breath = Math.sin(time * (id === 'ramjack' ? 1.6 : 2.3));
  const fwd = (fs.vx || 0) * (fs.facing || 1);
  // With clips: which arms may follow them (a shaft keeps both; what is carried does too).
  const C = ps.clips, arms = ps.shaft || fs.holding >= 0 ? 0 : Part.Arms;
  switch (fs.state) {
    case 'attack': {
      const k = def && fs.move ? keyFor(ps, def, fs.move, fs.y > 0.3 || fs.move === 'airLight' || fs.move === 'airHeavy') : undefined;
      if (!def || !k) { idle(out, id, ps, d, time, breath, info); break; }
      attack(out, id, ps, d, fs, def, info.other && fs.move === 'airLight' ? ps.airOther : k, t, time, info, from);
      break;
    }
    case 'intro':
      if (ps.own) ownWay(out, ps.who as Guest, ps.own, 'intro', t, time, info); else entrance(out, id, ps.moments, ps.stance, t, info);
      break;
    case 'walk': {
      // Fighting footwork: the leading foot steps, the other closes up behind it; they never cross and the hips stay turned.
      out.set(ps.stance);
      if (fs.holding < 0) { shuffle(out, id, walk, fwd / info.size, ps.lead, ps.rear, ps.shaft, d, info, t); break; }
      if (C) {
        stride(out, C, walk, fwd / info.size, d, info, 0.5); info.legs = 110; info.rate = 26;
        break;
      }
      gait(out, ps, d, walk, STRIDE.walk, id === 'zephyra' ? 0.06 : 0.075, SHUFFLE.floor, SHUFFLE.gap); info.legs = 80;
      const s = Math.sin(walk), c = Math.cos(walk), back = fwd < 0 ? -1 : 1;
      out[P.py] -= 0.012 + 0.016 * c;
      out[P.px] += 0.03 * back; out[P.spX] += back > 0 ? 0.07 : -0.06;
      out[P.chY] -= 0.05 * c; out[P.spZ] -= 0.03 * s;
      out[P.eL] += 0.05 * c; out[P.eR] += 0.05 * s;
      info.rate = 18;
      break;
    }
    case 'crouch':
      out.set(ps.crouch);
      out[P.chX] += breath * 0.025; out[P.py] += breath * 0.006;
      if (C) crouched(out, C, time, 0.45, d, info);
      info.rate = 24;
      break;
    case 'jump': {
      lerpPose(out, ps.rise, ps.fall, ease(0.45 - fs.vy / 7));
      out[P.tumble] = 0.09 * Math.max(-1.5, Math.min(1.5, fwd / 3));
      if (id === 'highwire' && Math.abs(fs.vx) > 7.5 && t < 24) {
        // Off the wall: both feet leave it together and she goes over once, tucked.
        const u = ease(t / 22), tuck = Math.sin(Math.PI * u);
        out[P.tumble] = -Math.PI * 2 * u; out[P.tLx] += 1.2 * tuck; out[P.tRx] += 1.4 * tuck; out[P.kL] += 0.9 * tuck; out[P.kR] += 0.9 * tuck; out[P.spX] += 0.4 * tuck;
        info.rate = 60; info.planted = false; info.look = 0; info.handL = info.handR = Hand.Spread;
        break;
      }
      if (id === 'zephyra' && fs.vy > 0) { out[P.kL] += 0.35; out[P.kR] += 0.4; out[P.spX] += 0.15; }
      // reach for the floor just before landing
      if (fs.vy < -3 && fs.y < 0.7) {
        out[P.kL] *= 0.5; out[P.tRx] += 0.15;
        if (!ps.shaft) { out[P.aLz] += 0.25; out[P.aRz] += 0.25; out[P.aLb] += 0.4; out[P.aRb] += 0.4; } // arms out, palms down, ready for the floor
      }
      info.handL = info.handR = fs.vy > 2 ? Hand.Ready : fs.vy < -3 ? Hand.Spread : Hand.Guard; info.handRate = 13;
      info.rate = 15; info.planted = false;
      if (C) { leapt(out, C, t, fs.vy, fs.y, id !== 'ironroot' && id !== 'ramjack', d, info, arms); info.rate = 32; }
      break;
    }
    case 'dash':
      out.set(ps.dash);
      if (C) { sprint(out, C, walk, d, info, arms, ease(t / 3)); info.legs = 120; info.rate = 45; break; }
      gait(out, ps, d, walk, STRIDE.dash, 0.19); info.legs = 90;
      out[P.pelY] += 0.25 * Math.cos(walk); out[P.chY] -= 0.25 * Math.cos(walk);
      info.rate = 24;
      break;
    case 'backdash':
      out.set(ps.backdash);
      if (C) { hopped(out, C, t, BACKDASH_TICKS, d, info); info.rate = 45; break; }
      if (t > 9) { legIK(out, 0, ps.lead, 0, d); legIK(out, 1, ps.rear, 0, d); }
      info.rate = 26; info.legs = 45;
      break;
    case 'block':
      // Pushed back, the guard gives and the feet catch the weight; then it firms up again.
      lerpPose(out, ps.block, ps.moments.guardHit, clamp01(-fwd / 2.5));
      out[P.chX] += breath * 0.015;
      if (C) setGuard(out, C, t, 0.5, d, info);
      else if (fwd < -0.6) { gait(out, ps, d, walk, STRIDE.hit, 0.06); info.legs = 60; }
      info.rate = 34;
      break;
    case 'crouchBlock':
      out.set(ps.crouchBlock);
      if (C) crouched(out, C, time, 0.45, d, info);
      info.rate = 34;
      break;
    case 'hit': {
      reel(out, ps.moments, ps.stance, t, react, info);
      if (C) {
        const hard = react.heavy, off = ease((t - 9 - 8 * hard) / (10 + 6 * hard));
        if (react.reel === 'body' || react.reel === 'lift') foldedOver(out, C, (0.62 + 0.38 * hard) * (1 - off), d, info, arms);
        else if (react.reel === 'head') rockedBack(out, C, 2.8 + t * 0.7, (0.7 + 0.15 * hard) * (1 - off), react.side, arms);
        else if (react.reel === 'spin') rockedBack(out, C, 3.2 + t * 0.5, 0.9 * (1 - ease((t - 3) / 9)), react.side, arms);
        break;
      }
      if (Math.abs(fwd) > 0.6 && react.reel !== 'legs' && react.reel !== 'crumple') { gait(out, ps, d, walk, STRIDE.hit, 0.08); info.legs = 60; }
      break;
    }
    case 'parry': parry(out, ps.moments, ps.stance, t, info); break;
    case 'stagger': stagger(out, ps.moments, ps.stance, t, time, STAGGER_TICKS, d, info); if (C) rockedBack(out, C, 2 + t * 0.7, 0.9 * (1 - ease((t - 14) / 12)), 1, arms); break;
    case 'dodge': dodge(out, id, ps.moments, ps.stance, t, DODGE_TICKS, info);
      if (C && (id === 'helia' || id === 'ramjack')) { out.set(ps.stance); tumbled(out, C, clamp01((t + 1) / DODGE_TICKS), ((fs as FighterState & { dodgeDir?: number }).dodgeDir ?? fs.facing) * fs.facing, d, info, arms); info.rate = 90; }
      else if (C && id === 'ironroot') charged(out, C, t, 0.85 * ease(t / 4) * (1 - ease((t - 15) / 7)), d, info);
      break;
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
      // Folded round the blow first, then opened out by the flight.
      if (react.reel === 'body' || react.reel === 'lift') { const k = (1 - ease((t - 4) / 12)) * (1 - 0.6 * clamp01(react.tip)); for (let i = 0; i < POSE_N; i++) out[i] += (ps.moments.lift[i] - out[i]) * k; }
      // Angular momentum from the blow, then laid out for the fall; limbs trail the motion.
      const spin = Math.min(1.5, Math.max(0.55, Math.abs(fs.vx) * 0.16));
      out[P.tumble] = -Math.min(1.75, 0.3 + react.tip * 0.85 + spin * (1 - Math.exp(-t * 0.055)) * 0.95);
      // each blow of a juggle jerks the body round it
      if (react.tip > 0.05) { const j = Math.exp(-t * 0.22); out[P.spX] += 0.5 * j; out[P.tLx] += 0.6 * j; out[P.tRx] += 0.5 * j; out[P.chY] += react.side * 0.45 * j; out[P.hdX] -= 0.4 * j; }
      const drag = Math.max(-1, Math.min(1, -fs.vy / 8));
      out[P.aLx] += drag * 0.9; out[P.aRx] += drag * 0.8; out[P.tLx] += drag * 0.4; out[P.tRx] += drag * 0.35; out[P.kL] += 0.4 * (1 - drag); out[P.hdX] -= drag * 0.15;
      out[P.aLz] += 0.22 * Math.sin(time * 9); out[P.aRz] += 0.22 * Math.sin(time * 8 + 1);
      out[P.spZ] = react.side * 0.15;
      info.rate = t < 9 ? 32 : 16; info.planted = false; info.look = 0;
      if (C) {
        const jerk = react.tip > 0.05 ? Math.exp(-t * 0.2) : 0;
        thrownBack(out, C, react.tip > 0.05 ? t + 8 : t, fs.vy, ease(1.15 - fs.y) * ease((2 - fs.vy) / 5), d, info, arms, react.heavy);
        // the limbs trail the flight; each further blow of a juggle folds him round it again
        out[P.aLz] += 0.15 * Math.sin(time * 9); out[P.aRz] += 0.15 * Math.sin(time * 8 + 1); out[P.aLx] += drag * 0.4; out[P.aRx] += drag * 0.35;
        if (jerk > 0) { out[P.chX] += 0.45 * jerk; out[P.tLx] += 0.5 * jerk; out[P.tRx] += 0.4 * jerk; out[P.pelY] += react.side * 0.5 * jerk; out[P.hdX] -= 0.5 * jerk; }
        // up there the turn goes on: head back and under at the top of it, a shoulder ahead of the other, and level again for the floor
        const top = clamp01((fs.y - 0.35) / 1.2) * Math.max(0, 1 - Math.abs(fs.vy) / 12) * (0.55 + 0.45 * react.heavy);
        out[P.tumble] -= 0.75 * top; out[P.yaw] += react.side * 0.55 * top; out[P.roll] += react.side * 0.3 * top; out[P.hdX] -= 0.3 * top;
        out[P.aLz] += 0.5 * top; out[P.aRz] += 0.4 * top; out[P.tLx] += 0.25 * top; out[P.kR] += 0.5 * top;
        info.rate = t < 6 ? 60 : 34;
      }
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
      lay(out, ps, t, breath);
      info.rate = t < 10 ? 26 : 13; info.planted = false; info.look = 0;
      if (C) { floored(out, C, t, d, info, arms, true); out[P.chX] += breath * 0.02; info.rate = 60; }
      break;
    }
    case 'getup': {
      // Quick: a hand to the floor, the knees under, and up (the simulation gives it ten ticks; the springs finish it).
      const u = t / 10;
      if (u < 0.45) lerpPose(out, ps.down, ps.kneel, ease(u / 0.45));
      else lerpPose(out, ps.kneel, ps.stance, ease((u - 0.45) / 0.55));
      if (u < 0.45) out[P.chY] += 0.5 * Math.sin((u / 0.45) * Math.PI);
      info.rate = 30; info.look = clamp01(u * 1.4 - 0.4); info.planted = u > 0.6;
      if (C) { lerpPose(out, ps.down, ps.stance, ease(u)); risen(out, C, t, 10, d, info, arms); info.planted = u > 0.45; info.rate = 48; }
      break;
    }
    case 'thrown': {
      // On the end of a chain (a throw has poses of its own and writes over this): hauled off their feet, flat on the floor
      // whenever they are down on it, and thrown about by the swing in between.
      out.set(ps.thrown);
      out[P.tumble] = -Math.PI / 2 - 0.35 * Math.sin(Math.min(1, fs.y) * Math.PI / 2);
      lerpPose(out, ps.down, out, ease(fs.y / 0.7));
      if (t < 13) lerpPose(out, ps.pulled, out, ease((t - 3) / 9));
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
      if (id === 'ramjack') {
        out[P.tLx] *= 0.32; out[P.kL] *= 0.38;
        out[P.aLx] -= 0.28; out[P.aRx] -= 0.28;
        out[P.chX] += 0.12; info.glow = 0.55;
      }
      info.handL = b > 0.2 ? Hand.Spread : Hand.Guard; info.handR = Math.sin(time * 2.1 - 0.9) > 0 ? Hand.Spread : Hand.Guard; info.handRate = 5; info.life = 1;
      info.rate = 9; info.planted = false; info.lookX = 0.25;
      break;
    }
    case 'ko': {
      info.look = 0;
      if (react.lying && fs.y <= 0.25) { lay(out, ps, t, breath * Math.max(0, 1 - t / 200)); info.rate = t < 10 ? 26 : 13; info.planted = false; if (C) { floored(out, C, t, d, info, arms, false); info.rate = 60; } laid(out, ps.defeat, ps.who, t, time, fs.health <= 0 ? 1 : 0.1, info); break; }
      if (fs.y > 0.25) {
        out.set(ps.launched);
        out[P.tumble] = -Math.min(1.5, 0.4 + t * 0.05);
        info.rate = 12; info.planted = false;
        if (C) { thrownBack(out, C, t, fs.vy, ease(1.15 - fs.y) * ease((2 - fs.vy) / 5), d, info, arms, 1); info.rate = 34; }
        break;
      }
      // Beaten on the feet: the last blow still rocks them, and then each goes down in their own way.
      reel(FIRST, ps.moments, ps.stance, Math.min(t, 6), react, info);
      fallen(out, ps.defeat, ps.who, t, time, FIRST, fs.health <= 0 ? 1 : 0.1, info);
      break;
    }
    case 'win': if (ps.own) ownWay(out, ps.who as Guest, ps.own, 'win', t, time, info); else victory(out, id, ps.moments, ps.stance, t, time, info); break;
    case 'clash': clash(out, ps.acts, id, t, info.shove, info.left, fs.vx || 0, time, d, info); break;
    case 'burst': burst(out, ps.acts, ps.stance, t, BURST_TICKS, info); break;
    case 'taunt': if (ps.own) ownWay(out, ps.who as Guest, ps.own, 'taunt', t, time, info); else taunt(out, ps.acts, id, t, info); break;
    case 'dazed':
      if (fs.y > 0.15) { // still on the way down from the last blow
        out.set(ps.launched); out[P.tumble] = -0.25; out[P.kL] += 0.3; info.handL = info.handR = Hand.Spread; info.rate = 22; info.planted = false; info.look = 0;
        break;
      }
      dazed(out, ps.acts, id, ps.stance, t, d, info); break;
    case 'grab':
      if (info.loaded) hurl(out, ps.acts, ps.stance, t, info.lob, info); else pickUp(out, ps.acts, ps.stance, t, info);
      info.stow = true;
      break;
    default:
      idle(out, id, ps, d, time, breath, info);
      if (C) { breathing(out, C, time, id === 'foldwalker' ? 0.4 : 1, ps.who); if (info.land < 1) { landing(out, C, info.land, d, info); info.rate = 40; } else if (t < 16) info.rate = 26; }
      restless(out, id, time, ease((t - 24) / 30), info, ps.who);
  }
  if (fs.holding >= 0 && fs.state !== 'grab') { laden(out, ps.acts, 1, walk, fs.state === 'walk' ? 1 : 0, time, info); info.stow = true; }
  if (!info.stow) weaponHands(out, id, ps, info);
  // Never hand NaN to the skeleton.
  for (let i = 0; i < POSE_N; i++) if (!Number.isFinite(out[i])) out[i] = ps.stance[i];
}

/** A hand with a weapon in it holds the weapon, whatever else is going on; loosely while the weapon turns or runs through it. */
function weaponHands(out: Pose, id: FighterId, ps: PoseSet, info: AnimInfo) {
  if (id === 'zephyra') {
    const turning = (v: number) => { const c = v - Math.floor(v); return c > 0.06 && c < 0.94; };
    info.handL = turning(out[P.flL]) ? Hand.Slide : Hand.Grip;
    if (!info.thrown) info.handR = turning(out[P.flR]) ? Hand.Slide : Hand.Grip;
  } else if (ps.shaft) {
    info.handR = info.thrown ? Hand.Spread : Hand.Grip;
    if (out[P.grL] > 0.4) info.handL = Hand.Grip;
  }
}

/** On the floor: a bounce, limbs flopping after it, then only breathing. */
function lay(out: Pose, ps: PoseSet, t: number, breath: number) {
  out.set(ps.down);
  const b = Math.exp(-t * 0.13);
  out[P.py] += 0.13 * b * Math.abs(Math.sin(t * 0.3));
  out[P.kL] += 0.5 * b; out[P.tLx] += 0.35 * b; out[P.tRx] += 0.25 * b; out[P.aRz] += 0.5 * b * Math.sin(t * 0.3); out[P.aLz] += 0.4 * b * Math.sin(t * 0.3 + 0.6);
  out[P.chX] += breath * 0.03;
}

/** How far each heel is off the floor in the stance (m), lead and rear. */
const TOES: Record<FighterId, [number, number]> = { ironroot: [0, 0.02], zephyra: [0, 0.05], helia: [0.02, 0.045], foldwalker: [0, 0.02], tessel: [0.01, 0.05], ramjack: [0, 0.02], thunderhead: [0, 0.02], highwire: [0.015, 0.06] };
/** Steps per second (half cycles in, half out) and how far, in metres. */
const IDLE_STEP: Record<FighterId, [number, number]> = { ironroot: [0.22, 0.05], zephyra: [0.62, 0.09], helia: [0.36, 0.07], foldwalker: [0.3, 0], tessel: [0.46, 0.08], ramjack: [0.26, 0.05], thunderhead: [0.24, 0.07], highwire: [0.5, 0.08] };

/** Breathing, a slow shift of weight from leg to leg, and each hero's own restlessness. */
function idle(out: Pose, id: FighterId, ps: PoseSet, d: Dims, time: number, breath: number, info: AnimInfo) {
  out.set(ps.stance);
  // Everybody breathes and shifts their weight in a rhythm of their own.
  const M = RHYTHM[ps.who], late = Math.sin(time * M.breath - 0.8), calm = ps.who === 'foldwalker' ? 0.3 : 1; let slow = Math.sin(time * M.sway);
  breath = Math.sin(time * M.breath);
  out[P.chX] -= breath * 0.03 * M.deep; out[P.spX] += breath * 0.018 * M.deep; out[P.cLz] += M.lift * (0.5 + 0.5 * breath); out[P.cRz] += M.lift * (0.5 + 0.5 * breath);
  slow *= M.far;
  out[P.py] += breath * 0.007 * M.deep - 0.012 * Math.abs(slow);
  out[P.px] += slow * 0.035; out[P.pelZ] += slow * 0.035; out[P.spZ] -= slow * 0.04; out[P.chY] += slow * 0.05;
  out[P.aLx] += late * 0.04; out[P.aRx] += late * 0.035; out[P.aLz] -= breath * 0.02; out[P.aRz] -= breath * 0.02;
  out[P.eL] += late * 0.04; out[P.eR] += late * 0.04; out[P.spP] += late * 0.025 + slow * 0.02;
  // The hands are never quite still: each drifts in its own small circle, and the wrists follow late.
  const cl = calm * Math.sin(time * 1.9 + 0.6), cr = Math.sin(time * 1.53 + 2.2);
  out[P.aLx] += 0.05 * cl; out[P.eL] += calm * 0.07 * Math.sin(time * 1.9 - 0.5); out[P.aLy] += calm * 0.035 * Math.cos(time * 1.3); out[P.wL] += calm * 0.1 * Math.sin(time * 1.9 - 1.2);
  if (!ps.shaft) { out[P.aRx] += 0.045 * cr; out[P.eR] += 0.06 * Math.sin(time * 1.53 + 1.2); out[P.aRy] += 0.03 * Math.cos(time * 1.1 + 1); out[P.wR] += 0.1 * Math.sin(time * 1.53 + 0.6); }
  let hop = 0, float = 0, aside = 0;
  if (isGuest(ps.who)) { hop = guestIdle(out, ps.who, time, info); out[P.py] += hop * 0.8; }
  else if (id === 'zephyra') {
    // Never still: a quick bounce, blades turning over in her fingers now and then.
    hop = Math.max(0, Math.sin(time * 6.4)) * 0.028;
    out[P.py] += hop * 0.8 - 0.01;
    const c = (time * 0.23) % 1, f = ease(c / 0.05) * (1 - ease((c - 0.16) / 0.05));
    out[P.flL] += f; out[P.wL] += 0.3 * f;
  } else if (id === 'ramjack') {
    const s = Math.floor(time * 4) / 4;
    out[P.hdY] += Math.sin(s * 1.3) * 0.1; out[P.py] += Math.sin(s * 3) * 0.008;
  } else if (id === 'ironroot') { out[P.spZ] += slow * 0.03; out[P.aRx] += slow * 0.08; }
  else if (id === 'helia') {
    // a light bounce; and every so often gravity simply lets go of her for a second or two
    hop = Math.max(0, Math.sin(time * 5.2)) * 0.016; out[P.py] += hop * 0.8;
    const c = (time * 0.105 + 0.3) % 1; float = ease((c - 0.62) / 0.07) * (1 - ease((c - 0.86) / 0.08));
  }
  else if (id === 'foldwalker') { aside = flicker(time, info); out[P.px] += aside; }
  // The hammer rides the wind: it leans, and is brought back.
  else if (id === 'thunderhead') { out[P.spP] += 0.05 * Math.sin(time * 1.1) + 0.02 * Math.sin(time * 2.7); out[P.spW] += 0.06 * Math.sin(time * 0.8 + 1); out[P.spZ] += slow * 0.02; }
  else if (id === 'tessel') { out[P.wR] += Math.sin(time * 1.7) * 0.08; out[P.eL] += 0.1 * Math.max(0, Math.sin(time * 1.1)); }
  // Balancing, always a little: what the hips lose one way the lead arm gives back the other.
  else if (id === 'highwire') { const b = Math.sin(time * 1.25) * 0.7 + Math.sin(time * 2.9 + 1) * 0.3; out[P.spZ] += 0.05 * b; out[P.pelZ] -= 0.04 * b; out[P.aLz] += 0.12 * b; out[P.aLx] += 0.06 * Math.cos(time * 1.25); out[P.eR] += 0.05 * b; hop = Math.max(0, Math.sin(time * 5.6)) * 0.014; out[P.py] += hop * 0.8; }
  // Small steps: in, and out again, each hero at their own pace. One foot moves, then the other.
  const feet = isGuest(ps.who) ? GUEST_FEET[ps.who] : null, toes = feet ? feet.toes : TOES[id], w = feet ? feet.step : IDLE_STEP[id], c = (time * w[0]) % 1, z = (at: number) => w[1] * (ease((c - at) / 0.07) - ease((c - at - 0.5) / 0.07));
  const zl = z(0.12), zr = z(0.2);
  out[P.px] += (zl + zr) / 2;
  // Otherwise the feet stay where they are while the body moves over them.
  legIK(out, 0, ps.lead + zl + aside, hop * 0.5 + toes[0], d); legIK(out, 1, ps.rear + zr + aside, hop * 0.5 + toes[1], d);
  if (float > 0) {
    info.up = 0.06 * float * (1 + 0.25 * Math.sin(time * 3)); info.planted = float < 0.3;
    out[P.fL] += 0.55 * float; out[P.fR] += 0.65 * float; out[P.tLx] += 0.12 * float; out[P.kL] += 0.2 * float; out[P.kR] += 0.12 * float; out[P.aLz] += 0.1 * float; out[P.aRz] += 0.1 * float;
  }
}

/** Half the length of a step, by gait. A foot on the floor covers four of these per cycle at the speed of the body. */
export const STRIDE = { walk: 0.17, dash: 0.36, hit: 0.18 };
/** The walking shuffle: the share of a cycle each foot stands, and how far the rear foot runs behind the leading one. */
export const SHUFFLE = { floor: 0.7, gap: 0.34 };
/** How long the simulation keeps a fighter in these states (ticks); the view only paces itself by them. */
const STAGGER_TICKS = 30, DODGE_TICKS = 22, BACKDASH_TICKS = 16, BURST_TICKS = 24;

/** Two steps per cycle: each foot rides back with the floor for half of it, then swings forward clear of it. */
function gait(out: Pose, ps: PoseSet, d: Dims, phase: number, stride: number, lift: number, floor = 0.5, gap = 0.5) {
  for (let i = 0; i < 2; i++) {
    let c = phase / (Math.PI * 2) - i * gap; c -= Math.floor(c);
    const swing = c >= floor, u = swing ? (c - floor) / (1 - floor) : c / floor;
    const z = swing ? -stride + 2 * stride * ease(u) : stride - 2 * stride * u;
    legIK(out, i as 0 | 1, (i ? ps.rear : ps.lead) + z, swing ? Math.sin(u * Math.PI) * lift : 0, d);
  }
}

/** Coming home from a heavy blow: the weight has to be fetched back, so it takes the whole of the recovery. */
const fetch = (v: number) => 1 - ease((v - 0.06) / 0.86);
/** Damped spring from 1 to 0 that swings a little past the end. */
const settle = (v: number) => (v <= 0 ? 1 : v >= 1 ? 0 : Math.exp(-4.6 * v) * (Math.cos(5 * v) + 0.86 * Math.sin(5 * v)) * (1 - v * v * v));

/**
 * Blend from → a → h → f (→ r) → base with a separate clock for every channel.
 * `from` is where the body was when the move began: the stance, or, inside a
 * string, the end of the blow before, which is then this one's wind-up.
 */
function phases(out: Pose, from: Pose, base: Pose, k: AnimKeys, h: Pose, t: number, s: number, act: number, r: number, heavy: boolean) {
  const { a, f, r: back } = k;
  const snap = Math.min(heavy ? 4.5 : 3, Math.max(2, s * 0.4)), wind = Math.max(0.5, s - snap);
  const spread = Math.min(1.25, s / 9);
  for (let i = 0; i < POSE_N; i++) {
    const x = t - DELAY[i] * spread, B = base[i], A = a[i], H = h[i], F = f[i];
    if (x < wind) { const u = ease(x / wind), S = from[i]; out[i] = S + (A - S) * u; } else if (x < s) { const u = (x - wind) / snap; out[i] = A + (H - A) * u * u * (1.6 - 0.6 * u); } else {
      // it stays on the rival for the tick or two in which the blow is felt, and only then drifts on
      const y = Math.max(0, x - s - 1.8), over = 0.11 * Math.exp(-y * 0.3) * Math.sin(Math.min(Math.PI, y * 0.8));
      const held = H + (F - H) * ease(y / Math.max(5, act * 0.6 + r * 0.25)) + (H - A) * over;
      const v = (x - s - act - r * 0.06) / (r * 0.94);
      if (back) {
        const w = v / 0.34;
        out[i] = w < 1 ? held + (back[i] - held) * ease(w) : B + (back[i] - B) * settle((v - 0.34) / 0.66);
      } else out[i] = B + (held - B) * (heavy ? fetch(v) : settle(v));
    }
  }
}

/** The turn of a spinning back kick: round with the back to the rival at impact, and on round to the front. */
function spinYaw(t: number, s: number, act: number, r: number): number {
  if (t < s) { const u = clamp01(t / s); return 0.22 * Math.sin(Math.min(1, u * 3) * Math.PI) - Math.PI * u * u * (1.7 - 0.7 * u); }
  const v = clamp01((t - s - act * 0.7) / (act * 0.3 + r * 0.62));
  return -Math.PI - Math.PI * ease(v);
}

/** Second and later hits of one move: draw back half way after each and land again on the next tick given. */
function again(out: Pose, k: AnimKeys, t: number, at: number[]) {
  for (let n = 1; n < at.length; n++) {
    const p = at[n - 1], q = at[n];
    if (t <= p + 1 || t > q) continue;
    const u = (t - p - 1) / Math.max(1, q - p - 1), w = u < 0.55 ? ease(u / 0.55) : 1 - ((u - 0.55) / 0.45) ** 2;
    for (let i = 0; i < POSE_N; i++) out[i] += (k.a[i] * 0.6 + k.h[i] * 0.4 - out[i]) * w;
    return;
  }
}

/** How fast the body takes up a new move: out of the middle of another one it needs a few ticks to turn its weight round. */
const settling = (tick: number, from: Pose | null) => (from ? 42 + 53 * clamp01((tick - 0.5) / 3) : 95);

/** The winner as they would be in an ordinary move (inside a finishing sequence). */
const GHOST = {} as FighterState;
const FIRST: Pose = new Float32Array(POSE_N);
const NO_REACTION: Reaction = { side: 1, heavy: 0, reel: 'none', lying: false, tip: 0 };

/**
 * Kiln's Fired Again, blow by blow: both hands shot out after the chain; hand over hand; up over his head and down with
 * everything he has, turned right round for the one behind him. `mask`: whether the chain has caught anybody (bit 0; on the
 * turntable, where nobody can say, it has). He glows a little more with each one.
 */
function chained(out: Pose, ps: PoseSet, from: Pose, def: MoveDef, t: number, mask: number | undefined, info: AnimInfo) {
  const K = ps.keys, hit = def.hitTicks!, S = def.startup, end = S + def.active + def.recovery, held = mask === undefined || !!(mask & 1);
  // tick, pose, how far he has turned round (half turns), and whether it is a blow (it arrives at speed)
  const row: [number, Pose, number, boolean?][] = [[0, from, 0], [S - 7, K.throw.a, 0], [S, K.throw.h, 0, true]];
  if (held || t <= S + 1) {
    row.push([S + 4, K.throw.f, 0], [S + 9, K.haul.h, 0], [hit[0] - 6, K.slam.a, 0], [hit[0], K.slam.h, 0, true], [hit[0] + 5, K.slam.f, 0]);
    row.push([hit[1] - 11, K.slam.a, 0], [hit[1] - 5, K.slam.a, 0.6], [hit[1], K.slam.h, 1, true], [hit[1] + 5, K.slam.f, 1]);
    row.push([hit[1] + 11, K.haul.a, 0.8], [hit[2] - 9, K.haul.h, 0.15], [hit[2] - 5, K.slam.a, 0], [hit[2], K.slam.h, 0, true]);
    row.push([hit[3] - 7, K.slam.a, 0], [hit[3], K.slam.h, 0, true], [hit[4] - 6, K.overhead.a, 0], [hit[4], K.slam.h, 0, true], [hit[4] + 8, K.slam.f, 0], [end, ps.stance, 0]);
  } else row.push([S + 8, K.throw.f, 0], [S + 20, K.overhead.f, 0], [S + 40, ps.stance, 0]);
  let k = 0;
  while (k < row.length - 2 && t >= row[k + 1][0]) k++;
  const a = row[k], b = row[k + 1], v = clamp01((t - a[0]) / Math.max(1, b[0] - a[0])), u = b[3] ? v * v * (1.4 - 0.4 * v) : ease(v), turn = a[2] + (b[2] - a[2]) * ease(v);
  lerpPose(out, a[1], b[1], u);
  out[P.yaw] += Math.PI * turn;
  let n = 0;
  if (held) for (const x of hit) if (t > x) n++;
  info.glow = 0.25 + 0.32 * n;
  info.limb = Limb.HandR; info.swing = b[3] ? v : 0; info.rate = 70; info.planted = turn === 0 || turn === 1;
  info.look = turn > 0.05 ? 0 : 0.7; info.handL = info.handR = t < S ? Hand.Spread : t < end - 14 ? Hand.Fist : ps.hands[1]; info.handRate = 30;
  if (!held && t > S + 6) info.handL = info.handR = Hand.Relaxed;
}

function attack(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef, k: AnimKeys, tick: number, time: number, info: AnimInfo, from: Pose | null) {
  if (fs.move === 'finisher') {
    const F = ps.finale;
    info.phase = tick < F.hits[0] ? 0 : tick <= F.hits[F.hits.length - 1] ? 1 : 2; info.u = clamp01(tick / F.len);
    // The moves in it are the hero's own, each on its own clock.
    finale(out, F, tick, info, (slot, at, up, was) => { Object.assign(GHOST, fs, { move: slot, stateTicks: at, y: up, vx: 0 }); targetPose(out, id, ps, d, GHOST, MOVES[ps.who][slot], time, 0, info, NO_REACTION, was); }, from);
    return;
  }
  // The blow lands on the tick the simulation says it can.
  const s = Math.max(1, def.hitTicks?.[0] ?? def.startup ?? 0), a = Math.max(1, (def.startup || 0) + (def.active || 0) - s), r = Math.max(1, def.recovery || 0);
  const slot = fs.move as MoveSlot, anim = def.anim, heavy = !LIGHT_SLOTS.has(slot);
  const crouchSlot = slot === 'crouchLight' || slot === 'crouchHeavy';
  const airSlot = slot === 'airLight' || slot === 'airHeavy', air = airSlot || fs.y > 0.3;
  const base = crouchSlot ? ps.crouch : air ? ((id === 'helia' || id === 'ramjack') && !airSlot ? ps.hover : ps.fall) : ps.stance;
  info.limb = ANIM_LIMB[anim] ?? Limb.HandR;
  if (ps.shaft && (anim === 'sweep' || anim === 'backfist')) info.limb = Limb.HandR;
  if (slot === 'light2' && anim === 'slash') info.limb = Limb.HandL;
  if (anim === 'roundhouse' && LEAD_ROUND.has(id)) info.limb = Limb.FootL;
  if (tick < s) { info.phase = 0; info.u = tick / s; info.swing = info.u < 0.6 ? 0 : (info.u - 0.6) / 0.4; }
  else if (tick < s + a) { info.phase = 1; info.u = (tick - s) / a; info.swing = 1; }
  else { info.phase = 2; info.u = clamp01((tick - s - a) / r); info.swing = 1 - clamp01(info.u / 0.4); }
  info.rate = info.phase === 2 ? 38 : 70;
  info.planted = !air && !OFF_FLOOR.has(anim) && !(anim === 'sweep' && !ps.shaft) && anim !== 'vaultkick' && !(anim === 'polevault' && fs.y > 0.05) && anim !== 'rise' && anim !== 'spin';
  const hands = HAND_OF[anim];
  if (hands) {
    // Loose on the way, shut (or opened) in the last few ticks before contact, and let go again as the arm comes home.
    const on = (s < 8 || tick >= s - (heavy ? 6 : 4)) && !(info.phase === 2 && info.u > 0.35);
    info.handL = on ? hands[0] : tick < s ? loaded(hands[0]) : ps.hands[0];
    info.handR = on ? hands[1] : tick < s ? loaded(hands[1]) : ps.hands[1];
    info.handRate = on ? 40 : tick < s ? 24 : 15;
  }
  info.life = 0;
  if (ps.who === 'kiln' && slot === 'crownArt') { chained(out, ps, from ?? base, def, tick, (fs as FighterState & { hitMask?: number }).hitMask, info); return; }
  const own = info.other && slot === 'airLight' ? ps.katas.again : ps.katas[slot];
  if (own) {
    playKata(out, own, from ?? base, tick, info);
    info.rate = settling(tick, from); info.handRate = info.phase === 1 ? 40 : 24;
    if (id === 'thunderhead') { storm(out, anim, slot, tick, s, a, info); if (anim === 'polevault') vault(tick, (fs.vx || 0) * (fs.facing || 1), info); }
    if (!heavy) info.swing *= 0.5;
    return;
  }
  if (ps.wire && (anim === 'anchor' || anim === 'overswing' || anim === 'cradle')) {
    wire(out, ps.wire, ps.keys.haul, anim, ps.stance, ps.fall, tick, fs.y, (fs.vx || 0) * (fs.facing || 1), info.hauling, time, info);
    return;
  }
  // The springs answer about two ticks late, so look that far ahead.
  const t = tick + (info.phase === 2 ? 1 : 1.7);
  phases(out, from ?? base, base, k, k.h, t, s, a, r, heavy);
  const more = def.hitTicks && def.hitTicks.length > 1 && anim !== 'flurry' && slot !== 'crownArt' ? def.hitTicks : null;
  if (id === 'thunderhead') {
    storm(out, anim, slot, tick, s, a, info);
  }
  if (more && info.phase === 1 && slot !== 'light3') again(out, k, t, more);
  const body = ps.clips && !air ? bodyOf(ps.who, slot, anim) : undefined;
  if (body && ps.clips) {
    strikeBody(out, ps.clips, body, tick + (info.phase === 2 ? 0.8 : 1.1), s, a, r, d, info);
    if (info.phase < 2) info.rate = settling(tick, from);
  }

  const y = tick - s; // ticks since it first could hit
  switch (anim) {
    case 'flurry': {
      if (info.phase === 0) { if (ps.who === 'zephyra' && tick > 5) { out[P.spX] += 0.25; gait(out, ps, d, time * 24, 0.32, 0.16); info.legs = 90; } break; }
      if (info.phase === 2) break;
      const beat = id === 'ramjack' ? a / (def.hitTicks?.length ?? 4) : 5, n = Math.floor(y / beat), u = (y / beat) % 1;
      const to = n % 2 ? k.h2 : k.h, from = n % 2 ? k.h : k.h2;
      // each blow winds out of the one before it
      for (let i = 0; i < POSE_N; i++) { const v = clamp01(u * 1.9 - DELAY[i] * 0.16 - 0.12); out[i] = from[i] + (to[i] - from[i]) * v * v * (3 - 2 * v); }
      // Strait works downstairs: the same straights, sunk to the ribs
      if (ps.who === 'strait') { out[P.aLx] -= 0.34; out[P.aRx] -= 0.34; out[P.spX] += 0.12; out[P.py] -= 0.07; }
      if (y > a - 7) for (let i = 0; i < POSE_N; i++) out[i] += ((id === 'zephyra' ? ps.keys.slashHeavy.h[i] : k.h[i]) - out[i]) * ease((y - a + 7) / 4);
      if (fs.y > 0.3) { copyLegs(out, ps.rise); out[P.py] = 0; }
      info.limb = n % 2 ? Limb.HandL : Limb.HandR;
      info.rate = 60;
      break;
    }
    case 'spinkick': out[P.yaw] = spinYaw(t, s, a, r); info.look = info.phase === 0 && info.u < 0.5 ? 0.9 : 0.7; break;
    case 'axekick': case 'roundhouse':
      // Tessel gets there head over heels: hands to the floor, and the kick comes off the end of the wheel.
      if (id === 'tessel' && (slot === 'heavy' || slot === 'heavy2') && info.phase === 0) {
        const u = clamp01(t / s), w = ease(u / 0.2) * (1 - ease((u - 0.6) / 0.22)), q = ps.moments.dodge[0];
        for (let i = 0; i < POSE_N; i++) out[i] += (q[i] - out[i]) * w;
        out[P.tumble] = Math.PI * 2 * ease(u / 0.84) + k.h[P.tumble] * u; info.look = 0; info.handL = info.handR = Hand.Brace; info.handRate = 40;
      }
      break;
    case 'headbutt': info.look = info.phase === 2 ? 0.8 * info.u : 0; break;
    case 'flyknee': case 'leap':
      // If the simulation does not lift them, the leap itself does, a hand's breadth.
      if (fs.y > 0.05) out[P.py] = Math.min(out[P.py], 0.05);
      break;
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
      // the beam shakes the whole frame and pushes her back; the fingers claw against it
      info.flexL = on * (0.12 + 0.16 * Math.sin(time * 9)); info.flexR = on * (0.12 + 0.16 * Math.sin(time * 7.7 + 2)); out[P.wL] += on * 0.14 * Math.sin(time * 8); out[P.wR] += on * 0.14 * Math.sin(time * 6.9 + 1);
      out[P.chX] += on * 0.012 * Math.sin(time * 71); out[P.hdZ] += on * 0.01 * Math.sin(time * 83); out[P.px] -= on * 0.05 * clamp01(info.u);
      if (ps.clips && !air && slot !== 'crownArt') braced(out, ps.clips, 4, 0.55 * on, d, info);
      out[P.aLz] += on * 0.05 * Math.sin(time * 31); out[P.aRz] += on * 0.05 * Math.sin(time * 29 + 1);
      break;
    }
    case 'slide':
      if (ps.clips) { out.set(base); slid(out, ps.clips, tick + 1, s, a, r, d, info, ps.shaft ? 0 : Part.Arms); info.rate = 60; info.planted = info.phase === 2 && info.u > 0.75; }
      break;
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
    case 'toss': info.thrown = !(ps.who === 'quip' && slot === 'special2') && (info.phase === 1 || (info.phase === 2 && info.u < 0.7)); break;
    case 'uppercut': info.lookX = info.phase === 0 ? 0 : -0.35; break;
    case 'summon': info.lookX = info.phase === 0 ? -0.55 * ease(info.u * 1.6) : 0.05; break;
    case 'rise': info.lookX = info.phase === 0 ? 0 : -0.7 * (1 - info.u * (info.phase === 2 ? 1 : 0)); break;
    case 'dive': if (id === 'zephyra' && info.phase > 0) { info.look = 0; out[P.roll] = 0; } break;
  }
  // In a crouch or in the air, an upper-body move keeps the legs it has.
  const ownLegs = anim === 'sweep' || anim === 'uppercut' || anim === 'vanish' || anim === 'slash' || anim === 'stab' || anim === 'butt';
  if (crouchSlot && anim === 'kick') {
    // a low poke: folded over the standing leg, foot along the floor
    const e = out[P.tLx] / 1.5;
    copyLegs(out, ps.crouch);
    legIK(out, 0, ps.lead + 0.42 * clamp01(e - 0.35), 0.03 + 0.06 * clamp01(1 - e), d);
    out[P.spX] = ps.crouch[P.spX] - 0.15; info.planted = false;
  } else if (crouchSlot && !ownLegs) copyLegs(out, ps.crouch);
  if (air && !airSlot && (anim === 'toss' || anim === 'cast' || anim === 'summon' || anim === 'blast')) copyLegs(out, ps.fall);
  if (air && anim === 'blast') {
    copyLegs(out, ps.hover);
    out[P.spX] += 0.19 * info.swing;
    out[P.aRx] -= 0.21 * info.swing;
  }
  if (airSlot && anim === 'overhead') { copyLegs(out, ps.fall); out[P.tLx] += 0.5; out[P.kL] += 0.7; }
  if (air && anim !== 'slide' && anim !== 'polevault') out[P.py] = Math.max(out[P.py], 0);

  // Longer reach than the animation gives: go in further. Spear thrusts really travel.
  const have = anim === 'stab' ? 1.75 : BASE_REACH[anim];
  const extra = have === undefined ? 0 : (def.reach || 0) - have;
  if (extra > 0 && !air && slot !== 'crownArt') {
    const w = info.phase === 0 ? clamp01((info.u - 0.65) / 0.35) ** 2 : info.phase === 1 ? 1 : settle(info.u);
    out[P.px] += Math.min(anim === 'stab' ? 0.75 : 0.35, extra * (anim === 'stab' ? 0.4 : 0.3)) * w;
  }
  if (!heavy && anim !== 'flurry') info.swing *= 0.5;
}
