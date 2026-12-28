/**
 * Blows struck in the air. There is nothing to push off from up there, so one
 * half of the body is thrown against the other: everything folds up first,
 * and what does not kick swings the opposite way when the kick goes out.
 * (Written like katakicks.ts; coming down is the landing's business.)
 */
import type { FighterId } from '../config/fighters';
import type { MoveSlot } from '../sim/types';
import { Hand } from './hands';
import { WIRE_AIR } from './katawire';
import { mirrored, type Arm, type Free, type Step, type Technique } from './kata';

const HandR = 2, HandL = 1, FootL = 3, FootR = 4;

const GUARD: Arm = [[0.3, -0.8, 0.5], [-0.3, 0.9, 0.38]];
const TIGHT: Arm = [[0.2, -0.88, 0.4], [-0.6, 0.62, 0.45]];
const WIDE: Arm = [[0.92, -0.2, 0.05], [0.9, 0.2, 0.25]];
const SWEPT: Arm = [[0.55, -0.6, -0.55], [0.5, -0.7, -0.45]];
const HIGH: Arm = [[0.62, 0.72, -0.1], [0.3, 0.95, 0.1]];
const tuckL: Free = { t: [0.12, 0.15, 0.9], s: [0.04, -0.75, -0.75], toe: 0.6 }, tuckR: Free = { t: [-0.12, 0.05, 0.9], s: [-0.04, -0.75, -0.75], toe: 0.6 };
/** Legs reaching for the floor again. */
const landL: Free = { t: [0.1, -0.85, 0.5], s: [0.02, -0.95, -0.15], toe: 0.1 }, landR: Free = { t: [-0.12, -0.95, 0.1], s: [-0.03, -0.85, -0.45], toe: 0.3 };

/** Flying side kick with the front leg: chest to the camera, the other shin folded under, edge of the foot first. */
const sideFly = (o: { down: number; lean: number; a?: Arm; b?: Arm; more?: Partial<Step>; hit?: Partial<Step> }): Step[] => [
  { at: 0.5, near: 2.4, hips: [-0.95, 0.15, 0], go: [-0.02, 0.02], chest: [-0.95, 0.35, 0], L: { t: [0.0, 0.45, 0.85], s: [-0.25, -0.6, -0.6], toe: -0.1 }, R: tuckR, armL: GUARD, armR: o.b ?? GUARD, ...o.more },
  { at: 1, hips: [-1.55, -o.lean, 0], go: [0.12, 0.02], chest: [-1.25, -o.lean * 0.75, 0], L: { t: [0, o.down, 1], s: [0, o.down - 0.02, 1], cap: [-0.8, 1, 0], toe: -0.3 }, R: { t: [-0.75, -0.25, 0.35], s: [0.5, -0.4, -0.25], toe: 0.7 }, armL: o.a ?? SWEPT, armR: o.b ?? GUARD, look: 1, stop: true, ...o.hit },
  { at: 1.45, near: 7, hips: [-1.45, -o.lean * 0.8, 0], go: [0.1, 0], chest: [-1.15, -o.lean * 0.5, 0], L: { t: [0, o.down - 0.05, 1], s: [0, o.down - 0.35, 0.95], cap: [-0.8, 1, 0], toe: -0.2 }, R: { t: [-0.65, -0.4, 0.3], s: [0.4, -0.6, -0.3], toe: 0.6 }, armL: o.a ?? SWEPT, armR: o.b ?? GUARD, ...o.hit, stop: undefined },
];

/** The other side of the string: the body goes on round, and the rear leg comes over the top of it. */
const roundFly = (o: { high: number; a?: Arm; b?: Arm }): Step[] => [
  { at: 0.55, near: 2.2, hips: [0.65, 0.1, 0], go: [0, 0.02], chest: [-0.1, 0.2, 0], L: tuckL, R: { t: [-0.75, 0.0, 0.6], s: [-0.35, -0.15, -0.9], toe: 0.7 }, armL: GUARD, armR: GUARD },
  { at: 1, hips: [1.5, -0.55, 0], go: [0.1, 0.02], chest: [0.75, -0.45, 0], L: { t: [0.3, -0.75, -0.3], s: [-0.1, -0.35, -0.9], toe: 0.8 }, R: { t: [0, o.high, 1], s: [0.06, o.high - 0.02, 1], cap: [1, 0.4, 0], toe: 0.7 }, armL: o.a ?? GUARD, armR: o.b ?? SWEPT, look: 1, stop: true },
  { at: 1.45, near: 7, hips: [2.0, -0.4, 0], go: [0.08, 0], chest: [1.0, -0.2, 0], L: { t: [0.3, -0.8, -0.1], s: [-0.1, -0.6, -0.75], toe: 0.6 }, R: { t: [0.35, o.high - 0.1, 0.9], s: [0.7, o.high - 0.4, 0.4], toe: 0.6 }, armL: o.a ?? GUARD, armR: o.b ?? SWEPT },
];

/** Dropping knee: hips forward, the shin folded hard under it, both fists hauled down past the ribs. */
const kneeFly = (o: { high: number }): Step[] => [
  { at: 0.5, near: 2.4, hips: [-0.25, 0.3, 0], go: [-0.04, 0.02], chest: [-0.2, 0.2, 0], L: { t: [0.1, -0.5, 0.8], s: [0.02, -0.7, -0.7], toe: 0.7 }, R: { t: [-0.1, -0.7, 0.4], s: [0, -0.3, -0.95], toe: 0.9 }, armL: HIGH, armR: HIGH, l: Hand.Claw, r: Hand.Claw },
  { at: 1, hips: [0.3, -0.25, 0], go: [0.18, 0.04], chest: [0.1, 0.3, 0], L: { t: [0.08, -0.85, -0.45], s: [0.02, -0.45, -0.9], toe: 1 }, R: { t: [0.02, o.high, 1], s: [0, -0.55, -0.85], toe: 1 }, armL: [[0.35, -0.8, 0.1], [0, -0.1, 1]], armR: [[0.35, -0.8, 0.1], [0, -0.1, 1]], l: Hand.Fist, r: Hand.Fist, look: 1, stop: true },
  { at: 1.5, near: 8, hips: [0.25, -0.1, 0], go: [0.14, 0], chest: [0.1, 0.2, 0], L: landL, R: { t: [0, -0.1, 1], s: [0, -0.8, -0.6], toe: 0.7 }, armL: WIDE, armR: WIDE },
];

/** Falling fist: thrown from behind the ear by the whole side of the body, legs scissoring the other way. */
const fistFly = (): Step[] => [
  { at: 0.5, near: 2.4, hips: [-0.8, 0.0, 0], go: [-0.04, 0.02], chest: [-1.0, -0.15, 0], L: tuckL, R: { t: [-0.1, -0.85, -0.3], s: [0, -0.4, -0.9], toe: 0.8 }, armL: [[0.2, -0.2, 0.95], [-0.1, 0.4, 0.9]], armR: [[0.85, 0.2, -0.45], [-0.25, 0.75, -0.2]] },
  { at: 1, hips: [0.35, 0.22, 0], go: [0.12, 0], chest: [0.75, 0.5, 0], L: { t: [0.1, -0.7, 0.15], s: [0, -0.35, -0.95], toe: 0.7 }, R: { t: [-0.1, -0.2, 0.9], s: [0, -0.8, -0.6], toe: 0.6 }, armL: [[0.5, -0.7, -0.5], [-0.1, 0.1, 1]], armR: [[0.25, -0.3, 0.95], [0.1, -0.35, 0.95]], r: Hand.Fist, look: 1, stop: true },
  { at: 1.5, near: 7, hips: [0.35, 0.3, 0], go: [0.1, 0], chest: [0.95, 0.6, 0], L: landL, R: { t: [-0.1, -0.6, 0.7], s: [0, -0.85, -0.45], toe: 0.4 }, armL: SWEPT, armR: [[0.0, -0.7, 0.7], [-0.4, -0.8, 0.4]] },
];

/** Both fists hauled back over the head, the whole body bent like a bow; then folded shut on the rival. */
const hammerFly = (o: { wide: number }): Step[] => [
  { at: 0.58, near: 4, hips: [0, -0.35, 0], go: [-0.06, 0.04], chest: [0, -0.75, 0], L: { t: [0.14, -0.85, -0.4], s: [0.04, -0.15, -1], toe: 0.9 }, R: { t: [-0.14, -0.85, -0.45], s: [-0.04, -0.15, -1], toe: 0.9 }, armL: [[o.wide, 0.95, -0.15], [-0.35, 0.3, -0.9]], armR: [[o.wide, 0.95, -0.15], [-0.35, 0.3, -0.9]], l: Hand.Fist, r: Hand.Fist, look: 0.9, stop: true },
  { at: 1, hips: [0, 0.5, 0], go: [0.12, 0.02], chest: [0, 1.0, 0], L: { t: [0.14, 0.1, 0.95], s: [0.04, -0.85, -0.5], toe: 0.5 }, R: { t: [-0.14, 0.0, 0.95], s: [-0.04, -0.85, -0.5], toe: 0.5 }, armL: [[0.1, 0.1, 1], [-0.12, -0.25, 1]], armR: [[0.1, 0.1, 1], [-0.12, -0.25, 1]], l: Hand.Fist, r: Hand.Fist, look: 0.8, stop: true },
  { at: 1.45, near: 7, hips: [0, 0.4, 0], go: [0.12, 0], chest: [0, 0.95, 0], L: { t: [0.14, -0.4, 0.8], s: [0.04, -0.9, -0.3], toe: 0.3 }, R: { t: [-0.14, -0.6, 0.6], s: [-0.04, -0.9, -0.3], toe: 0.3 }, armL: [[0.15, -0.7, 0.65], [-0.12, -0.8, 0.4]], armR: [[0.15, -0.7, 0.65], [-0.12, -0.8, 0.4]], l: Hand.Fist, r: Hand.Fist },
];

/** Head over heels, one leg left behind; it comes over last, and straight. */
const wheelFly: Step[] = [
  { at: 0.42, whirl: [0, 1.7, 0], go: [0.0, 0.08], chest: [0, 2.6, 0], L: { t: [0.14, 0.35, 0.3], s: [0.04, 0.4, -0.9], toe: 0.7 }, R: { t: [-0.1, 0.2, -1], s: [-0.05, 0.6, -0.8], toe: 0.6 }, armL: TIGHT, armR: TIGHT, look: 0 },
  { at: 0.74, near: 2, whirl: [0, 4.0, 0], go: [0.04, 0.1], chest: [0, 4.9, 0], L: { t: [0.14, 0.35, 0.6], s: [0.04, -0.7, 0.4], toe: 0.6 }, R: { t: [-0.06, 1, -0.1], s: [-0.03, 1, 0.1], cap: [0, 0.2, 1], toe: 0.1 }, armL: WIDE, armR: WIDE, look: 0 },
  { at: 1, whirl: [0.25, 5.75, 0], go: [0.12, 0.04], chest: [0.1, 6.2, 0], L: { t: [0.12, -0.3, 0.8], s: [0.02, -0.4, -0.9], toe: 0.7 }, R: { t: [-0.03, 0.1, 1], s: [-0.03, 0.0, 1], cap: [0, 1, 0], toe: -0.3 }, armL: SWEPT, armR: SWEPT, look: 0.6, stop: true },
  { at: 1.45, near: 7, whirl: [0.2, 6.2, 0], go: [0.1, 0], chest: [0.05, 6.6, 0], L: landL, R: { t: [-0.04, -0.45, 1], s: [-0.03, -0.75, 0.7], toe: -0.1 }, armL: WIDE, armR: WIDE, look: 0.9 },
];

/** A cut in passing: one blade up from the hip across the front, the body opening round it like a leaf in the wind. */
const cutFly = (): Step[] => [
  { at: 0.5, near: 1.8, hips: [-0.9, 0.3, 0], go: [-0.02, 0.02], chest: [-1.35, 0.45, 0], L: tuckL, R: { t: [-0.12, -0.6, 0.7], s: [0, -0.4, -0.9], toe: 0.8 }, armL: GUARD, armR: [[0.3, -0.75, -0.55], [0.1, -0.85, 0.35]], set: { flR: 1 } },
  { at: 1, hips: [0.2, 0.1, 0], go: [0.1, 0.02], chest: [0.6, 0.25, 0], L: { t: [0.1, 0.05, 0.9], s: [0.02, -0.75, -0.7], toe: 0.8 }, R: { t: [-0.1, -0.75, -0.6], s: [0, -0.35, -0.95], toe: 1 }, armL: [[0.8, -0.2, -0.55], [0.85, 0.0, -0.5]], armR: [[0.25, -0.05, 1], [0.15, 0.05, 1]], set: { flR: 1 }, look: 1, stop: true },
  { at: 1.5, near: 7, hips: [0.5, 0.05, 0], go: [0.08, 0], chest: [1.1, 0.1, 0], L: landL, R: { t: [-0.1, -0.85, -0.3], s: [0, -0.6, -0.8], toe: 0.7 }, armL: [[0.8, -0.2, -0.55], [0.85, 0.0, -0.5]], armR: [[-0.3, 0.35, 0.85], [-0.75, 0.5, 0.3]], set: { flR: 1 } },
];

/** Both blades carried up behind the head, then drawn down through the target as the knees come up to meet them. */
const talons: Step[] = [
  { at: 0.55, near: 3, hips: [-0.1, -0.3, 0], go: [-0.05, 0.03], chest: [-0.1, -0.65, 0], L: { t: [0.14, -0.8, -0.35], s: [0.02, -0.1, -1], toe: 1 }, R: { t: [-0.14, -0.9, -0.2], s: [-0.02, -0.2, -1], toe: 1 }, armL: [[0.45, 0.9, -0.1], [-0.1, 0.35, -0.9]], armR: [[0.45, 0.9, -0.1], [-0.1, 0.35, -0.9]], look: 1, stop: true },
  { at: 1, hips: [0, 0.55, 0], go: [0.12, 0.02], chest: [0, 0.85, 0], L: { t: [0.14, 0.2, 0.95], s: [0.02, -0.7, -0.75], toe: 0.9 }, R: { t: [-0.14, -0.5, 0.6], s: [-0.02, -0.4, -0.9], toe: 1 }, armL: [[0.15, -0.1, 1], [-0.05, -0.35, 0.95]], armR: [[0.15, -0.1, 1], [-0.05, -0.35, 0.95]], look: 0.9, stop: true },
  { at: 1.45, near: 7, hips: [0, 0.4, 0], go: [0.1, 0], chest: [0, 0.75, 0], L: landL, R: landR, armL: [[0.7, -0.6, -0.3], [0.75, -0.65, -0.35]], armR: [[0.7, -0.6, -0.3], [0.75, -0.65, -0.35]] },
];

/** The spear drawn up beside the head with both hands and driven down under the point of it, one knee riding high over the shaft. */
const plumb: Step[] = [
  { at: 0.55, near: 3, hips: [-0.7, -0.1, 0], go: [-0.04, 0.02], chest: [-1.0, -0.2, 0], L: tuckL, R: { t: [-0.14, -0.7, -0.1], s: [-0.02, -0.25, -1], toe: 0.9 }, handR: [-0.36, 1.72, -0.18], shaft: [0.12, -0.75, 0.75], set: { grL: 1, grD: 0.5, slide: -0.08 }, look: 1, stop: true },
  { at: 1, hips: [-0.15, 0.4, 0], go: [0.12, 0.02], chest: [0.2, 0.65, 0], L: { t: [0.14, 0.35, 0.9], s: [0.02, -0.75, -0.6], toe: 0.6 }, R: { t: [-0.12, -0.8, -0.55], s: [-0.02, -0.65, -0.75], toe: 1 }, handR: [-0.05, 1.08, 0.42], shaft: [0.03, -0.82, 0.62], set: { grL: 1, grD: 0.3, slide: 0.16 }, look: 1, stop: true },
  { at: 1.45, near: 7, hips: [-0.1, 0.35, 0], go: [0.1, 0], chest: [0.2, 0.55, 0], L: landL, R: { t: [-0.12, -0.9, -0.25], s: [-0.02, -0.7, -0.7], toe: 0.7 }, handR: [-0.08, 1.05, 0.38], shaft: [0.04, -0.75, 0.7], set: { grL: 1, grD: 0.32, slide: 0.1 } },
];

/** The vane swung up over the crown of the head at the end of both arms and brought down like a mast. */
const hail: Step[] = [
  { at: 0.56, near: 4, hips: [-0.3, -0.25, 0], go: [-0.05, 0.03], chest: [-0.45, -0.6, 0], L: { t: [0.14, -0.6, 0.55], s: [0.02, -0.35, -0.9], toe: 0.8 }, R: { t: [-0.14, -0.85, -0.35], s: [-0.02, -0.2, -1], toe: 0.9 }, handR: [-0.1, 1.86, -0.12], shaft: [-0.1, 0.5, -0.9], set: { grL: 1, grD: 0.34, slide: 0 }, look: 1, stop: true },
  { at: 1, hips: [0, 0.45, 0], go: [0.14, 0.02], chest: [0.15, 0.85, 0], L: { t: [0.14, 0.2, 0.95], s: [0.02, -0.8, -0.6], toe: 0.5 }, R: { t: [-0.14, -0.35, 0.75], s: [-0.02, -0.75, -0.65], toe: 0.7 }, handR: [-0.03, 1.12, 0.55], shaft: [0.02, -0.55, 0.85], set: { grL: 1, grD: 0.26, slide: 0.2 }, look: 0.9, stop: true },
  { at: 1.45, near: 7, hips: [0, 0.35, 0], go: [0.12, 0], chest: [0.15, 0.8, 0], L: landL, R: landR, handR: [-0.05, 0.92, 0.42], shaft: [0.05, -0.8, 0.55], set: { grL: 1, grD: 0.26, slide: 0.16 } },
];

type Moves = Partial<Record<MoveSlot, Technique>>;
const shaftKick = (more: Partial<Step>, hit: Partial<Step>, down: number): Technique => ({ steps: sideFly({ down, lean: 0.4, more: { armL: undefined, armR: undefined, ...more }, hit: { armL: undefined, armR: undefined, ...hit } }), limb: FootL });
// the shaft goes back and up on the far side of the kick, both hands on it, as a tightrope walker's pole would
const poleUp: Partial<Step> = { handR: [-0.24, 1.12, 0.02], shaft: [0.12, 0.85, 0.45], set: { grL: 1, grD: 0.4, slide: -0.05 } }, poleOut: Partial<Step> = { handR: [-0.32, 1.02, -0.22], shaft: [0.1, 0.92, -0.28], set: { grL: 1, grD: 0.42, slide: -0.05 } };

export const AIR: Record<FighterId, Moves> = {
  ironroot: { airLight: { steps: kneeFly({ high: -0.05 }), limb: FootR }, airHeavy: { steps: hammerFly({ wide: 0.45 }), limb: HandR } },
  ramjack: { airLight: { steps: kneeFly({ high: 0.05 }), limb: FootR }, airHeavy: { steps: hammerFly({ wide: 0.5 }), limb: HandR } },
  zephyra: { airLight: { steps: cutFly(), limb: HandR }, airHeavy: { steps: talons, limb: HandR } },
  helia: { airLight: { steps: sideFly({ down: -0.35, lean: 0.5 }), limb: FootL }, airHeavy: { steps: hammerFly({ wide: 0.3 }), limb: HandR } },
  tessel: { airLight: { steps: mirrored(roundFly({ high: -0.25, a: WIDE, b: SWEPT })), limb: FootL }, airHeavy: { steps: wheelFly, limb: FootR } },
  foldwalker: { airLight: shaftKick(poleUp, poleOut, -0.35), airHeavy: { steps: plumb, limb: HandR } },
  thunderhead: { airLight: shaftKick(poleUp, poleOut, -0.45), airHeavy: { steps: hail, limb: HandR } },
  highwire: WIRE_AIR,
};

/** The second light of an air string, from the other side. */
export const AIR_AGAIN: Record<FighterId, Technique> = {
  ironroot: { steps: fistFly(), limb: HandR }, ramjack: { steps: fistFly(), limb: HandR },
  zephyra: { steps: mirrored(cutFly()).map((q) => ({ ...q, set: { flL: 1 } })), limb: HandL },
  helia: { steps: roundFly({ high: -0.2 }), limb: FootR },
  tessel: { steps: sideFly({ down: -0.3, lean: 0.7, a: WIDE, b: WIDE }), limb: FootL },
  foldwalker: { steps: roundFly({ high: -0.25 }).map((q) => ({ ...q, armL: undefined, armR: undefined, ...(q.at === 1 ? poleOut : poleUp) })), limb: FootR },
  thunderhead: { steps: roundFly({ high: -0.35 }).map((q) => ({ ...q, armL: undefined, armR: undefined, ...(q.at === 1 ? poleOut : poleUp) })), limb: FootR },
  highwire: { steps: roundFly({ high: 0.0, a: WIDE, b: HIGH }), limb: FootR },
};
