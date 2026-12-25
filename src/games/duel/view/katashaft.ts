/**
 * Work with a long weapon, for the spear (Foldwalker) and the storm vane
 * (Thunderhead). Two rules run through all of it. The shaft is moved by the
 * feet and the hips; the arms only hold it to the body on the way. And it
 * runs through the front hand: a thrust is the rear fist driven up to the
 * front one, not two stiff arms pushed forward.
 *
 * `handR` is the rear fist, `shaft` the way the point (or the head) looks from
 * it, `grD` how far along the shaft the front hand holds, `slide` how far the
 * shaft has been pushed through the rear fist.
 */
import type { FighterId } from '../config/fighters';
import type { MoveSlot } from '../sim/types';
import type { Free, Step, Technique } from './kata';
import type { V3 } from './rig';

const HandR = 2, None = 0, FootR = 4;

/** Both hands on it: rear fist, direction, front hand ahead by `grD`, shaft pushed through by `slide`. */
const both = (handR: V3, shaft: V3, grD: number, slide = 0): Partial<Step> => ({ handR, shaft, set: { grL: 1, grD, slide } });

/** A thrust: sat back on the rear leg with the shaft drawn past the hip; the rear heel turns out and drives, the hips come square, and the point goes out on a straight line. `deep`: how long the step is. */
const thrust = (o: { deep: number; high: number; draw?: number; low?: number; out?: number }): Step[] => {
  const D = o.deep, y = o.high - 0.14 * o.deep, w = o.draw ?? 1, low = o.low ?? 0, x = o.out ?? 0;
  return [
    { at: 0.52, near: 4 + 3 * D, hips: [-1.2, -0.06 * w, 0], go: [-0.1 - 0.08 * w, -0.14 - 0.03 * w - low], chest: [-1.45, 0.02, 0], L: [0.1, 0.36, -0.15, 0, 0.0], R: [-0.13, -0.4, -1.3, 0], ...both([-0.3, 1.02 - low, -0.3 - 0.1 * w], [0.05, (y - 1.05) * 0.5, 1], 0.68), look: 1, stop: true },
    { at: 0.78, near: 2, hips: [-0.85, 0.08, 0], go: [0.04 + 0.1 * D, -0.15 - 0.05 * D - low], chest: [-0.9, 0.12, 0], L: [0.1, 0.45 + 0.3 * D, 0, 0, 0.05], R: [-0.13, -0.38, -1.0, 0.35], ...both([-0.24, 1.06 - low, -0.05], [0.03, (y - 1.05) * 0.5, 1], 0.55) },
    { at: 1, hips: [-0.15 + 0.2 * D, 0.12 + 0.16 * D, 0], go: [0.24 + 0.3 * D, -0.15 - 0.15 * D - low], chest: [-0.22 + 0.2 * D, 0.2 + 0.22 * D, 0], L: [0.1, 0.55 + 0.5 * D, 0.05, 0], R: [-0.12, -0.36, -0.6, 0.75 + 0.2 * D], ...both([-0.06, y, 0.5 + 0.46 * D], [0.01, (y - 1.2) * 0.15 - low * 1.1, 1], 0.24 + x * 0.1, 0.24 + 0.14 * D + x), look: 1, stop: true },
    { at: 1.16, near: 4, hips: [-0.12 + 0.2 * D, 0.12 + 0.15 * D, 0], go: [0.24 + 0.3 * D, -0.16 - 0.15 * D - low], chest: [-0.18 + 0.2 * D, 0.2 + 0.2 * D, 0], L: [0.1, 0.55 + 0.5 * D, 0.05, 0], R: [-0.12, -0.36, -0.55, 0.75 + 0.2 * D], ...both([-0.06, y - 0.01, 0.49 + 0.45 * D], [0.01, (y - 1.2) * 0.15 - 0.01 - low * 1.1, 1], 0.25 + x * 0.1, 0.24 + 0.14 * D + x) },
    { at: 1.52, near: 14, hips: [-0.65, 0.05, 0], go: [0.1 + 0.14 * D, -0.14 - 0.06 * D - low], chest: [-0.75, 0.1, 0], L: [0.1, 0.48 + 0.3 * D, 0, 0], R: [-0.13, -0.36, -0.9, 0.15], ...both([-0.26, 1.08 - low, -0.05], [0.0, 0.16, 1], 0.56) },
  ];
};

/** Head or point swung right round the front from over the rear shoulder: the hips open it, the chest pulls it, and it goes on past until the body has stopped it. `fall`: how steeply it comes down. */
const crescent = (o: { deep: number; fall: number; high: number }): Step[] => [
  { at: 0.5, near: 7, hips: [-1.25, -0.1, 0], go: [-0.16, -0.1], chest: [-1.75, -0.1, 0.05], L: [0.12, 0.34, -0.3, 0.25], R: [-0.14, -0.4, -1.5, 0], ...both([-0.36, 1.22, -0.2], [-0.35, 0.75, -0.6], 0.4), look: 1, stop: true },
  { at: 0.78, near: 2.6, hips: [-0.55, 0.05, 0], go: [0.06, -0.16], chest: [-1.05, 0.08, 0], L: [0.14, 0.5 + 0.15 * o.deep, 0, 0, 0.03], R: [-0.14, -0.4, -1.0, 0.35], ...both([-0.38, 1.25, 0.12], [-0.95, 0.42, 0.05], 0.36, 0.05) },
  { at: 1, hips: [0.25, 0.22, 0], go: [0.24 + 0.12 * o.deep, -0.2 - 0.06 * o.deep], chest: [0.4, 0.34, 0], L: [0.14, 0.6 + 0.2 * o.deep, 0.15, 0], R: [-0.14, -0.38, -0.55, 0.8], ...both([-0.14, o.high - 0.02, 0.5], [-0.1, -0.02 - 0.12 * o.fall, 1], 0.28, 0.22), look: 1, stop: true },
  { at: 1.2, near: 6, hips: [0.6, 0.26, 0], go: [0.26 + 0.12 * o.deep, -0.22 - 0.06 * o.deep], chest: [1.05, 0.4, -0.05], L: [0.14, 0.6 + 0.2 * o.deep, 0.2, 0], R: [-0.13, -0.36, -0.2, 0.95], ...both([0.12, 1.02, 0.42], [0.9, -0.25 - 0.3 * o.fall, 0.45], 0.3, 0.18) },
  { at: 1.55, near: 16, hips: [-0.2, 0.12, 0], go: [0.16, -0.17], chest: [-0.1, 0.18, 0], L: [0.12, 0.52, 0.05, 0], R: [-0.14, -0.38, -0.7, 0.3], ...both([-0.08, 1.05, 0.28], [0.45, 0.3, 0.85], 0.42, 0.05) },
];

/** Brought up over the crown of the head on a high front leg, and down with the drop of the whole body into a long stance. */
const felling = (o: { sink: number }): Step[] => [
  { at: 0.3, hips: [-0.5, 0.0, 0], go: [0.0, -0.1], chest: [-0.6, -0.05, 0], L: { t: [0.1, -0.35, 0.95], s: [0.02, -0.95, -0.15], toe: 0.1 }, R: [-0.13, -0.24, -0.8, 0.35], ...both([-0.2, 1.45, 0.2], [0.1, 0.95, 0.25], 0.42), look: 1 },
  { at: 0.62, near: 4.5, hips: [-0.4, -0.22, 0], go: [0.06, 0.04], chest: [-0.45, -0.45, 0], L: { t: [0.1, 0.12, 0.98], s: [0.02, -0.95, -0.25], toe: 0.2 }, R: [-0.13, -0.16, -0.6, 0.75], ...both([-0.12, 1.86, -0.05], [-0.05, 0.55, -0.85], 0.38), look: 0.9, stop: true },
  { at: 1, hips: [0.05, 0.4, 0], go: [0.4, -0.3 - o.sink], chest: [0.2, 0.68, 0], L: [0.12, 0.84, 0.05, 0], R: [-0.13, -0.32, -0.5, 0.95], ...both([-0.04, 0.98, 0.72], [0.02, -0.3, 0.95], 0.26, 0.2), look: 0.9, stop: true },
  { at: 1.2, near: 7, hips: [0.08, 0.45, 0], go: [0.41, -0.34 - o.sink], chest: [0.22, 0.76, 0], L: [0.12, 0.84, 0.05, 0], R: [-0.13, -0.32, -0.45, 0.95], ...both([-0.04, 0.84, 0.68], [0.02, -0.42, 0.9], 0.26, 0.2) },
  { at: 1.6, hips: [-0.45, 0.14, 0], go: [0.2, -0.2], chest: [-0.5, 0.2, 0], L: [0.11, 0.56, 0, 0], R: [-0.13, -0.36, -0.8, 0.2], ...both([-0.18, 1.0, 0.2], [0.02, 0.1, 1], 0.45) },
];

/** The other end: the rear foot steps through with the rear hand, and the butt comes up over it into the chin while the point drops away behind. */
const buttOver = (o: { high: number; step: number }): Step[] => [
  { at: 0.5, near: 3, hips: [-0.75, 0.08, 0], go: [0.0, -0.13], chest: [-0.95, 0.1, 0], L: [0.1, 0.34, 0.2, 0], R: [-0.13, -0.28, -0.8, 0.5], ...both([-0.26, 0.95, 0.12], [0.35, 0.93, 0.15], 0.48), look: 1 },
  { at: 1, hips: [0.55, 0.12, 0], go: [0.24, -0.1], chest: [0.85, 0.12, 0], L: [0.1, 0.28, 0.7, 0.25], R: [-0.13, 0.12 + o.step, 0.1, 0.35], ...both([-0.12, o.high, 0.56], [0.6, 0.02, -0.8], 0.42, 0), look: 1, stop: true },
  { at: 1.18, near: 4, hips: [0.65, 0.12, 0], go: [0.25, -0.1], chest: [0.98, 0.12, 0], L: [0.1, 0.28, 0.75, 0.25], R: [-0.13, 0.12 + o.step, 0.15, 0.3], ...both([-0.1, o.high + 0.02, 0.55], [0.6, -0.08, -0.78], 0.42, 0) },
  { at: 1.6, hips: [-0.4, 0.08, 0], go: [0.08, -0.13], chest: [-0.5, 0.12, 0], L: [0.1, 0.36, 0.1, 0], R: { t: [-0.14, -0.96, 0.05], s: [-0.04, -0.85, -0.5], toe: 0.3 }, ...both([-0.24, 1.0, 0.05], [0.3, 0.8, 0.5], 0.5) },
];

/** Low and wide along the floor: the weapon sweeps the feet, the hips turn under it, and the hand goes on until the shaft points behind. */
const scythe = (o: { slide: number }): Step[] => [
  { at: 0.48, near: 7, hips: [-1.25, 0.25, 0], go: [-0.08, -0.4], chest: [-1.7, 0.5, 0], L: [0.13, 0.36, -0.3, 0.1], R: [-0.14, -0.34, -1.4, 0.35], ...both([-0.38, 0.74, -0.1], [-0.55, -0.12, -0.8], 0.36), look: 1, stop: true },
  { at: 0.78, near: 2.6, hips: [-0.6, 0.3, 0], go: [0.04, -0.44], chest: [-1.0, 0.65, 0], L: [0.13, 0.5, 0, 0], R: [-0.14, -0.36, -1.0, 0.7], ...both([-0.4, 0.62, 0.15], [-0.95, -0.24, 0.25], 0.34, 0.05) },
  { at: 1, hips: [0.15, 0.32, 0], go: [0.16, -0.47], chest: [0.15, 0.8, 0], L: [0.13, 0.56, 0.1, 0], R: [-0.14, -0.38, -0.6, 0.9], ...both([-0.16, 0.6, 0.46], [-0.08, -0.36, 0.95], 0.28, o.slide), look: 1, stop: true },
  { at: 1.2, near: 7, hips: [0.6, 0.3, 0], go: [0.16, -0.46], chest: [0.95, 0.72, 0], L: [0.13, 0.56, 0.25, 0], R: [-0.14, -0.38, -0.2, 0.95], ...both([0.12, 0.64, 0.42], [0.92, -0.25, 0.3], 0.3, o.slide * 0.8) },
  { at: 1.55, hips: [-0.3, 0.3, 0], go: [0.08, -0.4], chest: [-0.3, 0.5, 0], L: [0.12, 0.42, 0.05, 0], R: [-0.14, -0.36, -0.8, 0.4], ...both([-0.14, 0.8, 0.22], [0.35, 0.3, 0.9], 0.45) },
];

const airL: Free = { t: [0.1, 0.25, 0.95], s: [0.02, -0.75, -0.65], toe: 0.6 };

/** Run on to the planted spear, up it with the knees to the chest, over the top, and down with the whole length of it. */
const poleDrop: Step[] = [
  { at: 0.2, hips: [-0.45, 0.3, 0], go: [0.06, -0.24], chest: [-0.45, 0.45, 0], L: [0.1, 0.42, 0, 0], R: [-0.13, -0.24, -0.6, 0.7], ...both([-0.12, 1.2, 0.42], [0.02, 0.98, -0.05], 0.3, -0.35), butt: [1, 0.62], look: 1 },
  { at: 0.36, hips: [-0.3, -0.12, 0], go: [0.12, 0.2], chest: [-0.35, 0.12, 0], L: { t: [0.1, 0.35, 0.92], s: [0.02, -0.6, 0.6], toe: 0.3 }, R: { t: [-0.12, -0.75, 0.2], s: [-0.02, -0.85, -0.5], toe: 0.9 }, ...both([-0.1, 1.42, 0.4], [0.02, 0.98, -0.12], 0.26, -0.5), butt: [1, 0.55], look: 0.9 },
  { at: 0.56, hips: [-0.35, -0.3, 0], go: [0.18, 0.52], chest: [-0.3, 0.2, 0], L: { t: [0.1, 0.72, 0.7], s: [0.02, -0.35, 0.85], toe: 0.3 }, R: { t: [-0.12, 0.45, 0.85], s: [-0.02, -0.6, 0.6], toe: 0.4 }, ...both([-0.1, 1.72, 0.42], [0.02, 0.98, -0.1], 0.24, -0.55), butt: [0.9, 0.46], look: 0.9 },
  { at: 0.78, near: 5.5, hips: [-0.3, -0.2, 0], go: [0.16, 0.55], chest: [-0.35, -0.4, 0], L: airL, R: { t: [-0.12, -0.75, -0.35], s: [-0.02, -0.2, -1], toe: 1 }, ...both([-0.12, 2.35, -0.05], [-0.05, 0.6, -0.8], 0.34, 0), butt: [0, 0.46], look: 0.8 },
  { at: 1, hips: [0.05, 0.42, 0], go: [0.3, 0.12], chest: [0.2, 0.75, 0], L: { t: [0.1, -0.35, 0.95], s: [0.02, -0.95, -0.1], toe: 0 }, R: { t: [-0.12, -0.8, -0.45], s: [-0.02, -0.55, -0.85], toe: 1 }, ...both([-0.04, 1.35, 0.68], [0.02, -0.3, 0.95], 0.28, 0.18), look: 0.9, stop: true },
  { at: 1.2, near: 6, hips: [0.05, 0.45, 0], go: [0.36, -0.36], chest: [0.2, 0.8, 0], L: [0.12, 0.72, 0.05, 0], R: [-0.13, -0.24, -0.4, 0.95], ...both([-0.04, 0.8, 0.66], [0.02, -0.4, 0.92], 0.28, 0.18), look: 0.8 },
  { at: 1.6, hips: [-0.45, 0.16, 0], go: [0.18, -0.2], chest: [-0.5, 0.25, 0], L: [0.11, 0.52, 0, 0], R: [-0.13, -0.34, -0.8, 0.2], ...both([-0.18, 1.0, 0.2], [0.02, 0.12, 1], 0.45) },
];

/** Shaft kept out of the way of a slide, across the hip in the near hand. */
const trail: Partial<Step> = { armR: undefined, handR: [-0.3, 0.5, -0.1], shaft: [-0.1, 0.45, 0.9], set: { grL: 0, slide: 0.2 } };

const SPEAR: Partial<Record<MoveSlot, Technique>> = {
  light: { steps: thrust({ deep: 0.1, high: 1.16, draw: 0.6 }), limb: HandR },
  light2: { steps: buttOver({ high: 1.32, step: 0.1 }), limb: HandR },
  light3: { steps: thrust({ deep: 0.75, high: 1.12 }), limb: HandR },
  heavy: { steps: crescent({ deep: 0.5, fall: 0.2, high: 1.3 }), limb: HandR },
  heavy2: { steps: felling({ sink: 0.02 }), limb: HandR },
  forwardLight: { steps: thrust({ deep: 0.4, high: 1.1, draw: 0.8 }), limb: HandR },
  forwardHeavy: { steps: poleDrop, limb: HandR },
  crouchLight: { steps: thrust({ deep: 0.05, high: 0.42, draw: 0.5, low: 0.26 }), limb: HandR },
  crouchHeavy: { steps: scythe({ slide: 0.25 }), limb: HandR },
  special1: { steps: thrust({ deep: 1.05, high: 1.2, draw: 1.4, out: 0.3 }), limb: HandR },
};

// ------------------------------------------------------------------ the storm vane

/** The head hauled level through the front from the far side, the rear hand pulling and the front one pushing. */
const pasture = (o: { deep: number }): Step[] => [
  { at: 0.48, near: 5, hips: [0.15, 0.08, 0], go: [-0.02, -0.17], chest: [0.65, 0.05, 0], L: [0.13, 0.36, 0.2, 0], R: [-0.14, -0.36, -0.5, 0.3], ...both([0.05, 1.12, 0.25], [0.75, 0.55, -0.35], 0.42), look: 1, stop: true },
  { at: 0.78, near: 2.2, hips: [-0.25, 0.14, 0], go: [0.1, -0.2], chest: [0.25, 0.14, 0], L: [0.13, 0.5 + o.deep * 0.3, 0.1, 0, 0.03], R: [-0.14, -0.36, -0.7, 0.4], ...both([0.0, 1.15, 0.38], [0.95, 0.22, 0.35], 0.4, 0.05) },
  { at: 1, hips: [-0.7, 0.2, 0], go: [0.24 + o.deep * 0.2, -0.24], chest: [-0.45, 0.24, 0], L: [0.13, 0.56 + o.deep * 0.35, -0.1, 0], R: [-0.14, -0.36, -1.0, 0.45], ...both([-0.14, 1.18, 0.48], [0.1, 0.02, 1], 0.36, 0.14), look: 1, stop: true },
  { at: 1.18, near: 5, hips: [-1.05, 0.2, 0], go: [0.24 + o.deep * 0.2, -0.25], chest: [-1.15, 0.24, 0], L: [0.13, 0.56 + o.deep * 0.35, -0.2, 0], R: [-0.14, -0.36, -1.3, 0.35], ...both([-0.36, 1.12, 0.22], [-0.85, -0.1, 0.5], 0.4, 0.08) },
  { at: 1.55, hips: [-0.8, 0.12, 0], go: [0.08, -0.17], chest: [-0.95, 0.16, 0], L: [0.13, 0.44, 0, 0], R: [-0.14, -0.38, -1.0, 0.1], ...both([-0.3, 1.02, 0.0], [-0.2, 0.75, 0.65], 0.48) },
];

/** Brought back the other way and rising: from beside the rear knee up through the rival and on over the far shoulder. */
const lash: Step[] = [
  { at: 0.46, near: 6, hips: [-1.3, 0.2, 0.08], go: [-0.06, -0.3], chest: [-1.75, 0.35, 0.05], L: [0.13, 0.36, -0.3, 0.1], R: [-0.14, -0.4, -1.4, 0.1], ...both([-0.38, 0.86, -0.12], [-0.6, -0.42, -0.65], 0.38), look: 1, stop: true },
  { at: 0.78, near: 2.2, hips: [-0.6, 0.18, 0], go: [0.08, -0.26], chest: [-1.0, 0.25, 0], L: [0.13, 0.54, 0, 0], R: [-0.14, -0.4, -1.0, 0.5], ...both([-0.4, 0.98, 0.14], [-0.92, -0.2, 0.3], 0.36, 0.05) },
  { at: 1, hips: [0.15, 0.1, 0], go: [0.26, -0.17], chest: [0.25, 0.12, 0], L: [0.13, 0.62, 0.1, 0], R: [-0.14, -0.38, -0.5, 0.8], ...both([-0.12, 1.24, 0.52], [-0.06, 0.12, 1], 0.32, 0.18), look: 1, stop: true },
  { at: 1.26, near: 7, hips: [0.55, -0.05, 0], go: [0.26, -0.1], chest: [0.95, -0.16, 0], L: [0.13, 0.62, 0.2, 0], R: [-0.13, -0.34, -0.1, 0.95], ...both([0.08, 1.5, 0.4], [0.62, 0.7, 0.35], 0.34, 0.14), look: 0.9 },
  { at: 1.6, hips: [-0.3, 0.06, 0], go: [0.12, -0.16], chest: [-0.35, 0.06, 0], L: [0.13, 0.48, 0, 0], R: [-0.14, -0.38, -0.8, 0.2], ...both([-0.12, 1.12, 0.15], [0.25, 0.92, 0.3], 0.48) },
];

/** The head dragged behind on the ground, got under them, and the legs stand up beneath it. */
const ridge: Step[] = [
  { at: 0.42, near: 8, hips: [-1.1, 0.35, 0], go: [-0.02, -0.38], chest: [-1.35, 0.6, 0], L: [0.13, 0.36, -0.2, 0], R: [-0.14, -0.42, -1.3, 0.2], ...both([-0.32, 0.72, -0.2], [-0.4, -0.38, -0.85], 0.36), look: 0.9, stop: true },
  { at: 0.76, near: 3, hips: [-0.6, 0.36, 0], go: [0.14, -0.44], chest: [-0.75, 0.62, 0], L: [0.13, 0.58, 0, 0], R: [-0.14, -0.34, -0.9, 0.7], ...both([-0.36, 0.6, 0.2], [-0.55, -0.42, 0.7], 0.34, 0.05) },
  { at: 1, hips: [-0.05, 0.05, 0], go: [0.28, -0.17], chest: [0.05, 0.1, 0], L: [0.13, 0.56, 0.05, 0], R: [-0.14, -0.26, -0.5, 0.8], ...both([-0.14, 1.18, 0.5], [0, 0.28, 0.95], 0.32, 0.2), look: 1, stop: true },
  { at: 1.22, near: 7, hips: [0.1, -0.22, 0], go: [0.24, 0.05], chest: [0.3, -0.42, 0], L: [0.12, 0.42, 0.1, 0.35], R: [-0.13, -0.12, -0.2, 0.95], ...both([-0.12, 1.74, 0.4], [0.05, 0.95, 0.35], 0.32, 0.12), look: 1, lookX: -0.35 },
  { at: 1.6, hips: [-0.5, 0.0, 0], go: [0.08, -0.12], chest: [-0.55, 0.0, 0], L: [0.12, 0.4, 0, 0], R: [-0.14, -0.34, -0.9, 0.15], ...both([-0.16, 1.2, 0.18], [0.12, 0.95, 0.25], 0.48) },
];

/** Short and straight with the butt: the head goes back over the shoulder, the rear hand punches out. */
const nudge = (o: { low: number; high: number }): Step[] => [
  { at: 0.52, near: 2.8, hips: [-1.0, 0.02, 0], go: [-0.06, -0.17 - o.low], chest: [-1.25, 0.05 + o.low, 0], L: [0.12, 0.38, 0, 0], R: [-0.14, -0.38, -1.2, 0], ...both([-0.32, 1.02 - o.low, -0.14], [0.55, 0.75, -0.1], 0.46), look: 1 },
  { at: 1, hips: [-0.05, 0.18, 0], go: [0.24, -0.2 - o.low], chest: [0.45, 0.22 + o.low * 1.4, 0], L: [0.12, 0.6, 0.1, 0], R: [-0.13, -0.3, -0.5, 0.75], ...both([-0.1, o.high, 0.62], [0.42, 0.3, -0.85], 0.42, -0.12), look: 1, stop: true },
  { at: 1.18, near: 4, hips: [0, 0.18, 0], go: [0.24, -0.21 - o.low], chest: [0.5, 0.22 + o.low * 1.4, 0], L: [0.12, 0.6, 0.1, 0], R: [-0.13, -0.3, -0.5, 0.75], ...both([-0.1, o.high, 0.6], [0.42, 0.34, -0.83], 0.42, -0.12) },
  { at: 1.6, hips: [-0.65, 0.12, 0], go: [0.06, -0.16 - o.low], chest: [-0.75, 0.15 + o.low, 0], L: [0.12, 0.44, 0, 0], R: [-0.14, -0.38, -0.9, 0.1], ...both([-0.26, 1.0 - o.low, 0.0], [0.4, 0.88, 0.2], 0.5) },
];

/** The shaft level across the chest like a gate, and a charge from the legs behind it. */
const gate: Step[] = [
  { at: 0.4, hips: [-0.7, 0.3, 0], go: [0.02, -0.26], chest: [-0.7, 0.4, 0], L: [0.13, 0.4, 0, 0], R: [-0.14, -0.42, -0.9, 0.5], ...both([-0.26, 1.0, 0.18], [0.55, 0.75, 0.1], 0.5, -0.1), look: 1 },
  { at: 1, hips: [-0.35, 0.42, 0], go: [0.26, -0.28], chest: [-0.2, 0.48, 0], L: [0.13, 0.6, 0, 0], R: [-0.14, -0.46, -0.6, 0.9], ...both([-0.26, 1.02, 0.6], [0.72, 0.66, 0.0], 0.5, -0.12), look: 1, stop: true },
  { at: 1.3, near: 7, hips: [-0.3, 0.3, 0], go: [0.28, -0.24], chest: [-0.1, 0.32, 0], L: [0.13, 0.6, 0.05, 0], R: [-0.14, -0.4, -0.5, 0.85], ...both([-0.24, 1.12, 0.74], [0.74, 0.66, 0.05], 0.5, -0.12) },
  { at: 1.62, hips: [-0.6, 0.15, 0], go: [0.1, -0.18], chest: [-0.7, 0.2, 0], L: [0.13, 0.46, 0, 0], R: [-0.14, -0.38, -0.9, 0.2], ...both([-0.22, 1.02, 0.16], [0.3, 0.92, 0.25], 0.5) },
];

/** Butt into the floor, both fists on the shaft, and the body swung up and out off it, feet first into the chest. */
const stile: Step[] = [
  { at: 0.3, hips: [-0.5, 0.25, 0], go: [0.0, -0.26], chest: [-0.5, 0.4, 0], L: [0.12, 0.34, 0, 0], R: [-0.14, -0.3, -0.8, 0.5], ...both([-0.12, 1.22, 0.32], [0.05, 0.98, 0.0], 0.3, -0.3), butt: [0.6, 0.56], look: 1 },
  { at: 0.55, hips: [-0.35, 0.35, 0], go: [0.1, -0.34], chest: [-0.3, 0.5, 0], L: [0.12, 0.42, 0, 0.2], R: [-0.13, -0.1, -0.5, 0.8], ...both([-0.12, 1.3, 0.44], [0.03, 1, -0.02], 0.26, -0.35), butt: [1, 0.6], look: 1, stop: true },
  { at: 0.8, near: 3.6, hips: [-0.25, -0.45, 0], go: [0.12, 0.02], chest: [-0.2, -0.15, 0], L: { t: [0.1, 0.62, 0.78], s: [0.02, -0.7, 0.35], toe: -0.1 }, R: { t: [-0.1, 0.55, 0.83], s: [-0.02, -0.75, 0.3], toe: -0.1 }, ...both([-0.1, 1.42, 0.42], [0.02, 1, -0.06], 0.24, -0.4), butt: [1, 0.6], look: 1 },
  { at: 1, hips: [-0.2, -1.0, 0], go: [0.26, -0.02], chest: [-0.15, -0.55, 0], L: { t: [0.07, 0.06, 1], s: [0.03, 0.03, 1], cap: [0, 1, 0], toe: -0.35 }, R: { t: [-0.07, 0.0, 1], s: [-0.03, -0.03, 1], cap: [0, 1, 0], toe: -0.35 }, ...both([-0.1, 1.38, 0.3], [0.02, 1, -0.1], 0.22, -0.4), butt: [1, 0.55], look: 1, stop: true },
  { at: 1.2, near: 5, hips: [-0.2, -0.95, 0], go: [0.26, 0.0], chest: [-0.15, -0.5, 0], L: { t: [0.07, 0.2, 1], s: [0.03, -0.25, 0.95], cap: [0, 1, 0], toe: -0.2 }, R: { t: [-0.07, 0.14, 1], s: [-0.03, -0.35, 0.92], cap: [0, 1, 0], toe: -0.2 }, ...both([-0.1, 1.36, 0.3], [0.02, 1, -0.1], 0.22, -0.4), butt: [1, 0.55], look: 1 },
  { at: 1.52, near: 12, hips: [-0.4, 0.2, 0], go: [0.18, -0.34], chest: [-0.4, 0.35, 0], L: [0.12, 0.4, 0, 0], R: [-0.13, 0.02, -0.5, 0.4], ...both([-0.12, 1.2, 0.36], [0.03, 1, 0.0], 0.3, -0.25), butt: [0.8, 0.52], stop: true },
  { at: 1.8, hips: [-0.6, 0.12, 0], go: [0.05, -0.18], chest: [-0.65, 0.16, 0], L: [0.12, 0.38, 0, 0], R: [-0.14, -0.32, -0.9, 0.2], ...both([-0.18, 1.05, 0.14], [0.1, 0.95, 0.4], 0.46), butt: [0, 0.5] },
];

/** Storm Leap: the butt rammed into the floor on the run, up the shaft and over the top of it, the vane pulled out after him and swung back, and all of it brought down. (Where the butt stands is worked out in stormforms.ts: he travels past it.) */
const overTop: Step[] = [
  { at: 0.16, hips: [-0.4, 0.32, 0], go: [0.1, -0.24], chest: [-0.35, 0.48, 0], L: [0.12, 0.5, 0, 0], R: [-0.14, -0.3, -0.7, 0.6], ...both([-0.12, 1.32, 0.45], [0.03, 0.98, -0.1], 0.3, -0.4), look: 1 },
  { at: 0.27, hips: [-0.3, -0.05, 0], go: [0.06, 0.02], chest: [-0.3, 0.2, 0], L: { t: [0.1, -0.1, 1], s: [0.02, -0.95, 0.1], toe: 0.2 }, R: { t: [-0.12, -0.95, -0.25], s: [-0.02, -0.85, -0.5], toe: 1 }, ...both([-0.1, 1.5, 0.42], [0.02, 0.98, -0.1], 0.26, -0.5), look: 0.9 },
  { at: 0.38, hips: [-0.25, -0.55, 0], go: [0.02, 0.05], chest: [-0.2, -0.05, 0], L: { t: [0.1, 0.55, 0.82], s: [0.02, 0.1, 0.98], toe: 0.3 }, R: { t: [-0.12, 0.4, 0.9], s: [-0.02, -0.25, 0.95], toe: 0.4 }, ...both([-0.1, 1.3, 0.42], [0.02, 0.98, -0.12], 0.24, -0.6), look: 0.7 },
  { at: 0.56, hips: [-0.5, 0.85, 0], go: [0.0, 0.12], chest: [-0.4, 0.95, 0], L: { t: [0.35, 0.3, 0.6], s: [0.05, -0.55, -0.75], toe: 0.6 }, R: { t: [-0.3, -0.35, -0.8], s: [-0.1, 0.15, -0.9], toe: 0.9 }, ...both([-0.12, 0.85, 0.42], [0.02, 0.98, 0.1], 0.24, -0.7), look: 0.6 },
  { at: 0.76, near: 9, hips: [-0.25, -0.2, 0], go: [-0.04, 0.05], chest: [-0.35, -0.62, 0], L: { t: [0.14, 0.05, 0.95], s: [0.02, -0.7, -0.7], toe: 0.7 }, R: { t: [-0.14, -0.8, -0.4], s: [-0.02, -0.15, -1], toe: 1 }, ...both([-0.1, 1.86, -0.12], [-0.08, 0.45, -0.9], 0.34, 0.05), look: 0.9 },
  { at: 0.88, near: 4, hips: [-0.25, -0.28, 0], go: [-0.05, 0.06], chest: [-0.4, -0.72, 0], L: { t: [0.14, 0.15, 0.95], s: [0.02, -0.7, -0.7], toe: 0.7 }, R: { t: [-0.14, -0.8, -0.45], s: [-0.02, -0.1, -1], toe: 1 }, ...both([-0.1, 1.84, -0.16], [-0.08, 0.3, -0.95], 0.34, 0.05), look: 0.9, stop: true },
  { at: 1, hips: [0, 0.48, 0], go: [0.12, 0.02], chest: [0.15, 0.92, 0], L: { t: [0.14, 0.1, 0.98], s: [0.02, -0.85, -0.4], toe: 0.3 }, R: { t: [-0.14, -0.7, -0.5], s: [-0.02, -0.5, -0.85], toe: 1 }, ...both([-0.03, 1.12, 0.56], [0.02, -0.45, 0.9], 0.26, 0.24), look: 0.8, stop: true },
  { at: 1.4, near: 9, hips: [0.05, 0.45, 0], go: [0.28, -0.4], chest: [0.2, 0.85, 0], L: [0.13, 0.66, 0.05, 0], R: [-0.14, -0.34, -0.5, 0.9], ...both([-0.05, 0.72, 0.62], [0.02, -0.38, 0.92], 0.28, 0.2), look: 0.8 },
  { at: 1.74, hips: [-0.5, 0.18, 0], go: [0.1, -0.2], chest: [-0.55, 0.22, 0], L: [0.13, 0.46, 0, 0], R: [-0.14, -0.38, -0.9, 0.2], ...both([-0.2, 1.02, 0.15], [0.1, 0.8, 0.6], 0.46) },
];

/** Everything of a step turned by `a` about the hero's own axis: for whirls, where feet, hands and shaft go round together. */
const about = (a: number, hand: V3, shaft: V3, grD: number, slide = 0): Partial<Step> => {
  const c = Math.cos(a), s = Math.sin(a), r = (v: V3): V3 => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  const l = r([0.17, 0, 0.13]), q = r([-0.17, 0, -0.13]);
  return { ...both(r(hand), r(shaft), grD, slide), L: [l[0], l[2], a + 0.1, 0.1], R: [q[0], q[2], a - 0.5, 0.3] };
};
/** The Herd Arrives: one whole turn under the vane, held out over the head in both fists and dragging the weather round after it; then its butt driven into the ground. */
const herd: Step[] = [
  { at: 0.16, hips: [0.35, 0.12, 0], go: [0, -0.22], chest: [0.75, 0.1, 0], ...about(0.3, [-0.2, 1.05, 0.3], [0.85, 0.35, -0.1], 0.46), look: 0.8, stop: true },
  { at: 0.34, hips: [-1.5, 0, 0], go: [0, -0.1], chest: [-1.4, -0.05, 0], ...about(-1.4, [-0.24, 1.66, 0.28], [0.95, 0.1, 0.25], 0.46), look: 0.3, lookX: -0.3 },
  { at: 0.5, hips: [-3.5, -0.05, 0], go: [0, -0.04], chest: [-3.4, -0.1, 0], ...about(-3.4, [-0.24, 1.78, 0.26], [0.95, 0.08, 0.25], 0.46), look: 0.1, lookX: -0.4 },
  { at: 0.66, hips: [-5.4, -0.05, 0], go: [0, -0.02], chest: [-5.3, -0.12, 0], ...about(-5.3, [-0.22, 1.82, 0.26], [0.9, 0.25, 0.25], 0.46), look: 0.4, lookX: -0.4 },
  { at: 0.84, near: 4, hips: [-6.5, -0.12, 0], go: [0, 0.03], chest: [-6.45, -0.25, 0], L: [0.14, 0.26, -6.2, 0.2], R: [-0.14, -0.26, -6.9, 0.5], ...both([-0.12, 1.78, 0.36], [0.02, 1, -0.02], 0.3, -0.05), look: 0.7, lookX: -0.4, stop: true },
  { at: 1, hips: [-6.45, 0.28, 0], go: [0.04, -0.36], chest: [-6.4, 0.42, 0], L: [0.14, 0.36, -6.25, 0], R: [-0.15, -0.32, -7, 0.25], ...both([-0.12, 1.02, 0.42], [0.02, 1, 0], 0.32, -0.15), butt: [1, 0.44], look: 0.6, stop: true },
  { at: 1.35, near: 9, hips: [-6.5, 0.02, 0], go: [0.03, -0.2], chest: [-6.45, -0.16, 0], L: [0.14, 0.36, -6.25, 0], R: [-0.15, -0.32, -7, 0.1], ...both([-0.13, 1.2, 0.4], [0.02, 1, 0], 0.32, -0.05), butt: [1, 0.44], look: 0.7, lookX: -0.55 },
  { at: 1.7, hips: [-6.65, 0.05, 0], go: [0.02, -0.17], chest: [-6.7, -0.05, 0], L: [0.13, 0.37, -6.28, 0], R: [-0.14, -0.35, -7.1, 0], ...both([-0.16, 1.14, 0.3], [0.05, 0.98, 0.12], 0.4), butt: [0.5, 0.42], lookX: -0.3 },
];

const VANE: Partial<Record<MoveSlot, Technique>> = {
  light: { steps: nudge({ low: 0, high: 1.26 }), limb: HandR },
  light2: { steps: pasture({ deep: 0 }), limb: HandR },
  light3: { steps: lash, limb: HandR },
  heavy: { steps: crescent({ deep: 1, fall: 1, high: 1.28 }), limb: HandR },
  heavy2: { steps: ridge, limb: HandR },
  forwardLight: { steps: pasture({ deep: 0.6 }), limb: HandR },
  forwardHeavy: { steps: stile, limb: FootR },
  dashAttack: { steps: gate, limb: None },
  crouchLight: { steps: nudge({ low: 0.24, high: 0.72 }), limb: HandR },
  crouchHeavy: { steps: scythe({ slide: 0.25 }), limb: HandR },
  special2: { steps: overTop, limb: HandR },
  crownArt: { steps: herd, limb: HandR, whole: -1 },
};

export { trail as SLIDE_SHAFT };
export const SHAFT: Partial<Record<FighterId, Partial<Record<MoveSlot, Technique>>>> = { foldwalker: SPEAR, thunderhead: VANE };
/** Slots whose blow is struck with the butt end. */
export const BUTT: Partial<Record<FighterId, readonly MoveSlot[]>> = { foldwalker: ['light2'], thunderhead: ['light', 'crouchLight'] };
