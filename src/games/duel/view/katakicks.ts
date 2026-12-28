/**
 * Kicks and knees, step by step, for the heroes who fight with their legs.
 *
 * Written for the right leg, which stands behind and is the one nearer the
 * camera; `mirrored` gives the left. Left is +, ahead is towards the rival.
 * Every kick goes through the same stations: the weight goes on to the other
 * foot, the knee comes up folded (chamber), the hips turn over while the
 * standing foot turns out on its ball, the leg opens at the target, folds
 * again, and is put down.
 */
import type { FighterId, GuestId, MoveKey } from '../config/fighters';
import { SHAFT, SLIDE_SHAFT } from './katashaft';
import { MOVES } from '../sim/moves';
import type { MoveSlot } from '../sim/types';
import { Hand } from './hands';
import { AIR, AIR_AGAIN } from './katair';
import { WIRE } from './katawire';
import { buildKata, mirrored, type Arm, type Kata, type Step, type Technique } from './kata';
import type { Dims, Pose } from './rig';

const HandR = 2, FootL = 3, FootR = 4;

// ------------------------------------------------------------------ arms
/** Fist at the chin, elbow down before the ribs. */
const GUARD: Arm = [[0.3, -0.8, 0.5], [-0.3, 0.9, 0.38]];
/** The same, lower and further out: ready, but loose. */
const LOOSE: Arm = [[0.45, -0.72, 0.5], [-0.05, 0.35, 0.92]];
/** Thrown down and back, against the leg that goes up and forward. */
const SWEPT: Arm = [[0.5, -0.65, -0.55], [0.4, -0.8, -0.4]];
/** Held wide, for balance. */
const WIDE: Arm = [[0.92, -0.25, 0.1], [0.9, 0.12, 0.35]];
/** Drawn across the body, winding it up. */
const WOUND: Arm = [[0.05, -0.55, 0.8], [-0.85, 0.2, 0.45]];
/** Tight against the body, for a fast turn. */
const TIGHT: Arm = [[0.2, -0.88, 0.4], [-0.6, 0.62, 0.45]];
/** Reaching for the neck of the rival. */
const TAKE: Arm = [[0.15, 0.1, 1], [-0.12, 0.2, 1]];
/** What was taken pulled down past the hip. */
const PULL: Arm = [[0.35, -0.75, 0.15], [-0.05, -0.35, 0.95]];
/** Behind, trailing: a dancer's arm with a blade at the end of it. */
const TRAIL: Arm = [[0.75, -0.35, -0.5], [0.8, 0.05, -0.55]];


// ------------------------------------------------------------------ kicks

/** Push kick: knee to the chest, then the hips go through behind the ball of the foot. */
const pushKick = (o: { high?: number; lean?: number; a: Arm; b: Arm }): Step[] => {
  const h = o.high ?? 0.18, l = o.lean ?? 0.45;
  return [
    { at: 0.3, hips: [-0.15, 0.12, 0], go: [0.04, -0.08], chest: [-0.3, 0.16, 0], L: [0.11, 0.2, 0.35, 0], R: { t: [-0.1, -0.75, 0.55], s: [0, -0.7, -0.7], toe: 0.5 }, armL: o.a, armR: o.b },
    { at: 0.62, near: 3.2, hips: [0.05, -0.12, 0.05], go: [0.08, -0.03], chest: [-0.1, 0.1, 0], L: [0.11, 0.2, 0.75, 0.12], R: { t: [-0.06, 0.62, 0.8], s: [0, -0.93, 0.05], toe: -0.15 }, armL: o.a, armR: o.b },
    { at: 1, hips: [0.45, -l, 0.05], go: [0.3, -0.03], chest: [0.1, -l * 0.62, 0], L: [0.11, 0.2, 1.0, 0.32], R: { t: [-0.02, h, 1], s: [-0.02, h - 0.02, 1], cap: [0.1, 1, -0.2], toe: -0.3 }, armL: o.a, armR: SWEPT, look: 1, stop: true },
    { at: 1.14, near: 3, hips: [0.5, -l, 0.05], go: [0.31, -0.04], chest: [0.12, -l * 0.6, 0], L: [0.11, 0.2, 1.0, 0.3], R: { t: [-0.02, h - 0.02, 1], s: [-0.02, h - 0.08, 1], cap: [0.1, 1, -0.2], toe: -0.25 }, armL: o.a, armR: SWEPT },
    { at: 1.42, hips: [0.15, -0.1, 0.04], go: [0.14, -0.04], chest: [-0.05, 0.02, 0], L: [0.11, 0.2, 0.7, 0.05], R: { t: [-0.05, 0.4, 0.9], s: [0, -0.95, -0.15], toe: 0.2 }, armL: o.a, armR: o.b },
    { at: 1.72, hips: [-0.2, 0.06, 0], go: [0.03, -0.09], chest: [-0.35, 0.12, 0], L: [0.11, 0.24, 0.35, 0], R: { t: [-0.12, -0.92, 0.1], s: [-0.02, -0.8, -0.55], toe: 0.35 }, armL: o.a, armR: o.b },
  ];
};

/**
 * Turning kick: the knee comes up and round to the side, the standing heel
 * turns to face the rival, the hip rolls right over, and only then does the
 * shin whip through.
 */
const turningKick = (o: { high: number; lean: number; a: Arm; b: Arm; low?: number; whip?: number }): Step[] => {
  const h = o.high, l = o.lean, low = o.low ?? 0;
  return [
    { at: 0.26, hips: [0.1, 0.1, 0.05], go: [0.02, -0.1 - low], chest: [-0.35, 0.14, 0.05], L: [0.1, 0.18, 0.7, 0.05], R: { t: [-0.35, -0.85, 0.2], s: [-0.1, -0.65, -0.75], toe: 0.6 }, armL: o.a, armR: o.b },
    { at: 0.6, near: 3.4, hips: [0.95, -0.12, 0.12], go: [0.08, -0.03 - low], chest: [0.2, -0.08, 0.05], L: [0.1, 0.18, 1.5, 0.3], R: { t: [-0.62, 0.0 + h * 0.35, 0.72], s: [-0.45, -0.2 + h * 0.4, -0.85], toe: 0.75 }, armL: GUARD, armR: LOOSE },
    { at: 1, hips: [1.62, -l, 0], go: [0.2, 0.0 - low], chest: [0.95, -l * 0.95, -0.04], L: [0.1, 0.18, 2.35, 0.42], R: { t: [-0.04, h, 1], s: [0.04, h, 1], cap: [1, 0.25, 0], toe: 0.75 }, armL: o.a, armR: SWEPT, look: 1, stop: true },
    { at: 1.16, near: 4, hips: [1.95, -l * 0.95, 0], go: [0.2, -0.01 - low], chest: [1.15, -l * 0.9, -0.05], L: [0.1, 0.18, 2.5, 0.4], R: { t: [0.16, h - 0.04, 1], s: [0.42, h - 0.12, 0.9], toe: 0.75 }, armL: o.a, armR: SWEPT },
    { at: 1.45, hips: [1.05, -0.18, 0.04], go: [0.12, -0.04 - low], chest: [0.35, -0.1, 0], L: [0.1, 0.18, 1.7, 0.2], R: { t: [-0.3, 0.05, 0.85], s: [-0.25, -0.75, -0.6], toe: 0.6 }, armL: o.a, armR: o.b },
    { at: 1.76, hips: [0.05, 0.06, 0], go: [0.02, -0.09 - low], chest: [-0.4, 0.12, 0], L: [0.1, 0.24, 0.6, 0], R: { t: [-0.25, -0.95, 0.05], s: [-0.1, -0.75, -0.6], toe: 0.4 }, armL: o.a, armR: o.b },
  ];
};

/** Spinning back kick: over the lead foot, back to the rival, knee under the chest, and the heel straight out behind. */
const backKick = (o: { high: number; lean: number }): Step[] => [
  { at: 0.28, hips: [-0.95, 0.12, 0], go: [0.06, -0.12], chest: [-1.35, 0.16, 0], L: [0.04, 0.24, -0.9, 0.1], R: [-0.12, -0.22, -1.0, 0.5], armL: TIGHT, armR: TIGHT, look: 1 },
  { at: 0.62, near: 3.6, hips: [-2.35, 0.02, -0.15], go: [0.1, -0.06], chest: [-2.5, -0.1, -0.2], L: [0.05, 0.24, -2.3, 0.25], R: { t: [-0.45, -0.35, -0.55], s: [0.2, -0.75, 0.6], toe: 0 }, armL: TIGHT, armR: TIGHT, look: 0.7 },
  { at: 1, hips: [-3.02, -o.lean, 0], go: [0.2, -0.06], chest: [-2.75, -o.lean * 1.02, 0.02], L: [0.05, 0.24, -3.0, 0.15], R: { t: [-0.06, o.high, 1], s: [-0.06, o.high, 1], cap: [0.45, -1, 0.1], toe: -0.25 }, armL: TIGHT, armR: SWEPT, look: 0.9, stop: true },
  { at: 1.14, near: 4, hips: [-3.05, -o.lean, 0], go: [0.22, -0.06], chest: [-2.75, -o.lean, 0.02], L: [0.05, 0.24, -3.05, 0.15], R: { t: [-0.06, o.high - 0.02, 1], s: [-0.08, o.high - 0.1, 1], cap: [0.45, -1, 0.1], toe: -0.2 }, armL: TIGHT, armR: SWEPT, look: 0.9 },
  { at: 1.4, hips: [-3.9, -0.1, 0], go: [0.12, -0.07], chest: [-3.9, 0.0, 0], L: [0.06, 0.24, -4.0, 0.3], R: { t: [0.55, -0.35, 0.55], s: [0.2, -0.85, 0.1], toe: 0.3 }, armL: TIGHT, armR: TIGHT, look: 0.6 },
  { at: 1.7, hips: [-5.6, 0.08, 0], go: [0.05, -0.1], chest: [-5.9, 0.12, 0], L: [0.09, 0.26, -5.7, 0.1], R: { t: [-0.05, -0.95, 0.15], s: [-0.05, -0.8, -0.5], toe: 0.3 }, armL: GUARD, armR: LOOSE },
];

/** Spinning heel kick: the straight leg comes round behind the turn like the arm of a mill and hooks through the target. */
const heelMill = (o: { high: number; lean: number; a: Arm; b: Arm }): Step[] => [
  { at: 0.27, hips: [-1.0, 0.1, 0], go: [0.04, -0.13], chest: [-1.5, 0.14, 0], L: [0.04, 0.22, -0.9, 0.1], R: [-0.12, -0.24, -1.1, 0.5], armL: WOUND, armR: TIGHT, look: 1 },
  { at: 0.58, near: 4, hips: [-2.75, -0.15, 0.1], go: [0.08, -0.05], chest: [-3.1, -0.12, 0.1], L: [0.05, 0.22, -2.6, 0.35], R: { t: [0.62, -0.45, 0.3], s: [0.75, -0.55, 0.0], cap: [0.3, -0.6, -0.8], toe: 0.1 }, armL: TIGHT, armR: o.b, look: 0.6 },
  { at: 1, hips: [-4.15, -o.lean, 0.05], go: [0.16, -0.05], chest: [-4.1, -o.lean * 1.05, 0.05], L: [0.06, 0.22, -4.0, 0.42], R: { t: [0.1, o.high, 1], s: [0.06, o.high + 0.02, 1], cap: [1, -0.3, 0], toe: -0.15 }, armL: o.a, armR: o.b, look: 1, stop: true },
  { at: 1.18, near: 5, hips: [-4.75, -o.lean * 0.9, 0], go: [0.16, -0.05], chest: [-4.6, -o.lean * 0.85, 0], L: [0.06, 0.22, -4.4, 0.4], R: { t: [-0.5, o.high * 0.9, 0.85], s: [-0.95, o.high * 0.2, 0.2], toe: 0.1 }, armL: o.a, armR: o.b, look: 1 },
  { at: 1.5, hips: [-5.55, -0.06, 0], go: [0.08, -0.07], chest: [-5.75, 0, 0], L: [0.08, 0.23, -5.3, 0.2], R: { t: [-0.4, -0.45, 0.5], s: [-0.3, -0.8, -0.4], toe: 0.4 }, armL: GUARD, armR: TRAIL },
  { at: 1.78, hips: [-6.28, 0.08, 0], go: [0.03, -0.12], chest: [-6.75, 0.14, 0], L: [0.1, 0.26, -5.9, 0], R: { t: [-0.18, -0.95, 0], s: [-0.05, -0.8, -0.5], toe: 0.4 }, armL: LOOSE, armR: TRAIL },
];

/** The same turn made low: a hand goes down as the hips go over the top, and the heel comes round like a stone on a string. */
const lowWheel = (o: { high: number }): Step[] => [
  { at: 0.27, hips: [-1.1, 0.35, 0], go: [0.02, -0.28], chest: [-1.7, 0.55, 0], L: [0.05, 0.2, -1.0, 0.2], R: [-0.14, -0.26, -1.2, 0.6], armL: WOUND, armR: LOOSE, look: 1 },
  { at: 0.56, near: 4, hips: [-2.6, -0.35, 0.1], go: [0.04, -0.2], chest: [-3.0, -1.05, 0.1], L: [0.06, 0.2, -2.6, 0.45], R: { t: [0.55, -0.45, 0.45], s: [0.6, -0.5, 0.3], cap: [0.3, -0.6, -0.8], toe: 0.1 }, armL: [[0.3, -0.1, 0.95], [0.1, -0.1, 1]], armR: WIDE, l: Hand.Brace, palmL: [0.12, -0.42], look: 0.4 },
  { at: 1, hips: [-4.0, -1.0, 0.05], go: [0.1, -0.16], chest: [-3.9, -1.75, 0.05], L: [0.07, 0.2, -3.9, 0.5], R: { t: [0.1, o.high, 1], s: [0.06, o.high, 1], cap: [1, -0.4, 0], toe: -0.15 }, armL: [[0.3, 0.1, 0.95], [0.1, 0.1, 1]], armR: WIDE, l: Hand.Brace, palmL: [0.14, -0.42], look: 0.8, stop: true },
  { at: 1.18, near: 5, hips: [-4.7, -0.9, 0], go: [0.1, -0.17], chest: [-4.5, -1.55, 0], L: [0.07, 0.2, -4.4, 0.5], R: { t: [-0.55, o.high * 0.8, 0.8], s: [-0.8, o.high * 0.3, 0.4], toe: 0.1 }, armL: [[0.3, 0.1, 0.95], [0.1, 0.1, 1]], armR: WIDE, l: Hand.Brace, palmL: [0.14, -0.4], look: 0.8 },
  { at: 1.5, hips: [-5.6, -0.1, 0], go: [0.06, -0.24], chest: [-5.7, 0.1, 0], L: [0.09, 0.22, -5.4, 0.3], R: { t: [-0.5, -0.5, 0.3], s: [-0.3, -0.8, -0.4], toe: 0.4 }, armL: LOOSE, armR: WIDE },
  { at: 1.78, hips: [-6.3, 0.2, 0], go: [0.02, -0.22], chest: [-6.7, 0.36, 0], L: [0.1, 0.26, -5.9, 0], R: { t: [-0.2, -0.95, -0.1], s: [-0.05, -0.8, -0.55], toe: 0.4 }, armL: LOOSE, armR: LOOSE },
];

/** Axe kick: a straight leg swung up past the shoulder, a breath at the top, and the heel pulled down with the hips behind it. */
const axeKick = (o: { a: Arm; b: Arm; arc?: number }): Step[] => {
  const c = o.arc ?? 0;
  return [
    { at: 0.22, hips: [-0.25, 0.12, 0], go: [0.02, -0.16], chest: [-0.5, 0.2, 0], L: [0.1, 0.18, 0.25, 0], R: [-0.12, -0.3, -0.5, 0.5], armL: LOOSE, armR: TRAIL },
    { at: 0.42, hips: [0.1, -0.1, 0], go: [0.05, -0.05], chest: [-0.15, 0.0, 0], L: [0.1, 0.18, 0.6, 0.15], R: { t: [-0.12 - c, -0.2, 1], s: [-0.1 - c, -0.45, 0.9], toe: 0.3 }, armL: o.a, armR: o.b },
    { at: 0.68, near: 7, hips: [0.42, -0.3, 0.02], go: [0.06, 0.02], chest: [0.1, -0.08, 0], L: [0.1, 0.18, 0.95, 0.45], R: { t: [-0.1, 0.96, 0.42], s: [-0.06, 0.98, 0.3], cap: [0.3, 0.3, -1], toe: 0.25 }, armL: o.a, armR: o.b, look: 1, stop: true },
    { at: 0.84, near: 3, hips: [0.45, -0.3, 0.02], go: [0.1, 0.03], chest: [0.12, -0.1, 0], L: [0.1, 0.18, 1.0, 0.5], R: { t: [-0.04, 0.95, 0.55], s: [-0.02, 0.97, 0.45], cap: [0.2, 0.5, -1], toe: -0.1 }, armL: o.a, armR: o.b, look: 1 },
    { at: 1, hips: [0.5, -0.16, 0], go: [0.26, -0.05], chest: [0.2, 0.12, 0], L: [0.1, 0.18, 1.0, 0.25], R: { t: [-0.02, 0.36, 1], s: [-0.02, 0.24, 1], cap: [0.1, 1, -0.3], toe: -0.35 }, armL: SWEPT, armR: SWEPT, look: 1, stop: true },
    { at: 1.2, near: 5, hips: [0.45, 0.1, 0], go: [0.32, -0.13], chest: [0.3, 0.35, 0], L: [0.1, 0.18, 0.95, 0.4], R: { t: [-0.04, -0.12, 1], s: [-0.02, -0.7, 0.8], toe: -0.15 }, armL: SWEPT, armR: SWEPT },
    { at: 1.42, near: 9, hips: [0.3, 0.16, 0], go: [0.38, -0.2], chest: [0.2, 0.34, 0], L: [0.1, 0.18, 0.7, 0.6], R: [-0.1, 0.66, 0.1, 0], armL: GUARD, armR: LOOSE },
    { at: 1.72, hips: [-0.2, 0.08, 0], go: [0.12, -0.12], chest: [-0.4, 0.16, 0], L: [0.1, 0.22, 0.3, 0.1], R: { t: [-0.14, -0.96, 0.15], s: [-0.04, -0.8, -0.45], toe: 0.35 }, armL: GUARD, armR: LOOSE },
  ];
};

/** Knee: the head is taken in both hands and pulled down on to it; up on the toes, hips driven through. */
const kneeUp = (high: number): Step[] => [
  { at: 0.4, hips: [-0.3, 0.2, 0], go: [0.06, -0.14], chest: [-0.15, 0.3, 0], L: [0.1, 0.24, 0.2, 0], R: [-0.12, -0.24, -0.3, 0.6], armL: TAKE, armR: TAKE, l: Hand.Claw, r: Hand.Claw, look: 1 },
  { at: 0.72, near: 2.4, hips: [-0.05, 0.02, 0], go: [0.18, -0.06], chest: [0, 0.12, 0], L: [0.1, 0.24, 0.45, 0.2], R: { t: [-0.1, -0.2, 0.95], s: [0, -0.55, -0.85], toe: 0.9 }, armL: TAKE, armR: TAKE },
  { at: 1, hips: [0.5, -0.42, 0], go: [0.4, 0.04], chest: [0.15, 0.02, 0], L: [0.1, 0.24, 0.8, 0.6], R: { t: [0.04, high, 0.9], s: [0, -0.72, -0.7], toe: 1.0 }, armL: PULL, armR: PULL, l: Hand.Claw, r: Hand.Claw, look: 0.7, stop: true },
  { at: 1.16, near: 4, hips: [0.52, -0.4, 0], go: [0.4, 0.05], chest: [0.15, -0.02, 0], L: [0.1, 0.24, 0.8, 0.62], R: { t: [0.04, high, 0.9], s: [0, -0.8, -0.6], toe: 0.95 }, armL: PULL, armR: PULL, lookX: -0.2 },
  { at: 1.45, hips: [0.1, -0.04, 0], go: [0.2, -0.05], chest: [-0.1, 0.08, 0], L: [0.1, 0.24, 0.5, 0.1], R: { t: [-0.08, -0.25, 0.9], s: [0, -0.9, -0.35], toe: 0.5 }, armL: GUARD, armR: LOOSE },
  { at: 1.75, hips: [-0.3, 0.06, 0], go: [0.04, -0.08], chest: [-0.45, 0.1, 0], L: [0.1, 0.24, 0.25, 0], R: { t: [-0.14, -0.96, 0.05], s: [-0.03, -0.8, -0.5], toe: 0.4 }, armL: GUARD, armR: GUARD },
];

/** Leaping knee: a deep dip on the front foot, both off the floor, the trailing leg straight out behind the rising knee, caught on bent legs. */
const leapKnee = (o: { up: number; take?: boolean; crouch?: number }): Step[] => {
  const g = o.take === false ? LOOSE : TAKE, dip = o.crouch ?? 0.2;
  return [
    { at: 0.3, hips: [-0.35, 0.35, 0], go: [0.02, -dip], chest: [-0.3, 0.55, 0], L: [0.1, 0.26, 0.15, 0.1], R: [-0.12, -0.24, -0.3, 0.6], armL: SWEPT, armR: SWEPT, look: 1 },
    { at: 0.62, near: 4, hips: [-0.15, 0.12, 0], go: [0.1, 0.0], chest: [-0.1, 0.2, 0], L: [0.1, 0.18, 0.2, 0.85], R: { t: [-0.1, -0.35, 0.95], s: [0, -0.6, -0.8], toe: 0.9 }, armL: g, armR: g, l: Hand.Claw, r: Hand.Claw, look: 1 },
    { at: 1, hips: [0.35, -0.22, 0], go: [0.3, o.up], chest: [0.1, 0.12, 0], L: { t: [0.06, -0.88, -0.35], s: [0.02, -0.75, -0.65], toe: 1.0 }, R: { t: [0.03, 0.5, 1], s: [0, -0.7, -0.75], toe: 1.0 }, armL: PULL, armR: PULL, l: Hand.Claw, r: Hand.Claw, look: 0.8, stop: true },
    { at: 1.22, near: 6, hips: [0.3, -0.1, 0], go: [0.34, o.up * 0.7], chest: [0.05, 0.1, 0], L: { t: [0.06, -0.9, -0.2], s: [0.02, -0.8, -0.5], toe: 0.7 }, R: { t: [0.0, 0.1, 1], s: [0, -0.85, -0.45], toe: 0.6 }, armL: WIDE, armR: WIDE },
    { at: 1.42, near: 11, hips: [0, 0.22, 0], go: [0.24, -0.2], chest: [-0.05, 0.42, 0], L: [0.1, 0.02, 0.2, 0.5], R: [-0.11, 0.42, 0.1, 0], armL: LOOSE, armR: SWEPT, stop: true },
    { at: 1.76, hips: [-0.35, 0.1, 0], go: [0.08, -0.12], chest: [-0.5, 0.16, 0], L: [0.1, 0.24, 0.2, 0], R: { t: [-0.14, -0.96, 0.1], s: [-0.03, -0.85, -0.45], toe: 0.3 }, armL: GUARD, armR: GUARD },
  ];
};

/** Sweep: down on the front leg, a hand to the floor, and the straight leg brought round along it. */
const floorSweep: Step[] = [
  { at: 0.35, hips: [-0.7, 0.3, 0.1], go: [0.02, -0.46], chest: [-1.0, 0.62, 0.05], L: [0.09, 0.16, 0.1, 0.6], R: { t: [-0.75, -0.42, -0.35], s: [-0.45, -0.75, -0.55], toe: 0.1 }, armL: LOOSE, armR: TRAIL, look: 0.8 },
  { at: 0.66, near: 3.6, hips: [0.45, 0.1, 0.25], go: [0.04, -0.52], chest: [0.5, 0.75, 0.4], L: [0.09, 0.16, 0.9, 0.85], R: { t: [-0.95, -0.3, 0.2], s: [-0.9, -0.42, 0.25], cap: [0.2, 0.9, 0.4], toe: 0.1 }, armL: [[0.2, -0.95, 0.35], [0.1, -1, 0.1]], armR: WIDE, l: Hand.Brace, palmL: [0.46, 0.08], look: 0.6 },
  { at: 1, hips: [1.5, -0.12, 0.3], go: [0.08, -0.53], chest: [1.35, 0.1, 0.85], L: [0.09, 0.16, 1.9, 0.95], R: { t: [-0.12, -0.3, 1], s: [-0.02, -0.4, 1], cap: [0.7, 0.8, 0.2], toe: 0.05 }, armL: [[0.2, -0.95, 0.35], [0.1, -1, 0.1]], armR: WIDE, l: Hand.Brace, palmL: [0.48, 0.05], look: 0.9, stop: true },
  { at: 1.2, near: 6, hips: [2.3, -0.1, 0.2], go: [0.08, -0.52], chest: [2.1, 0.0, 0.8], L: [0.09, 0.16, 2.4, 0.95], R: { t: [0.6, -0.34, 0.75], s: [0.75, -0.48, 0.55], cap: [0.3, 0.9, -0.4], toe: 0.1 }, armL: [[0.2, -0.95, 0.35], [0.1, -1, 0.1]], armR: WIDE, l: Hand.Brace, palmL: [0.46, 0.04], look: 0.9 },
  { at: 1.5, near: 14, hips: [1.0, 0.25, 0], go: [0.05, -0.46], chest: [0.4, 0.5, 0.1], L: [0.09, 0.2, 0.9, 0.7], R: { t: [-0.1, -0.35, 0.8], s: [-0.1, -0.85, -0.5], toe: 0.2 }, armL: GUARD, armR: LOOSE },
];

/** Low kick with the front leg from a crouch: the calf, or the knee. `stomp`: the sole of the foot driven down into it. */
const lowKick = (o: { stomp?: boolean; deep: number; a: Arm; b: Arm; palm?: boolean }): Step[] => o.stomp ? [
  { at: 0.5, near: 2.6, hips: [-0.75, 0.2, 0], go: [-0.02, -0.26 * o.deep], chest: [-0.75, 0.3, 0], R: [-0.1, -0.1, -0.9, 0], L: { t: [0.15, 0.1, 0.9], s: [0.05, -0.85, -0.15], toe: -0.2 }, armL: o.a, armR: o.b },
  { at: 1, hips: [-1.35, -0.3, 0], go: [0.1, -0.24 * o.deep], chest: [-0.9, -0.05, 0], R: [-0.1, -0.1, -1.7, 0.15], L: { t: [0.05, -0.38, 1], s: [0.04, -0.62, 1], cap: [-0.5, 1, 0.5], toe: -0.35 }, armL: SWEPT, armR: o.b, look: 1, stop: true },
  { at: 1.3, near: 4, hips: [-1.2, -0.2, 0], go: [0.08, -0.26 * o.deep], chest: [-0.85, 0.05, 0], R: [-0.1, -0.1, -1.6, 0.1], L: { t: [0.06, -0.3, 1], s: [0.04, -0.8, 0.7], toe: -0.2 }, armL: SWEPT, armR: o.b },
] : [
  { at: 0.5, near: 2.6, hips: [-0.7, 0.2, 0], go: [-0.02, -0.3 * o.deep], chest: [-0.5, 0.4, 0], R: [-0.1, -0.12, -0.9, 0.1], L: { t: [0.5, -0.35, 0.7], s: [0.35, -0.75, -0.6], toe: 0.6 }, armL: o.a, armR: o.b, palmR: o.palm ? [-0.4, -0.25] : undefined },
  { at: 1, hips: [-1.3, -0.35, -0.05], go: [0.1, -0.3 * o.deep], chest: [-1.0, o.palm ? -0.75 : -0.1, 0], R: [-0.1, -0.12, -1.9, 0.35], L: { t: [0.05, -0.42, 1], s: [-0.05, -0.55, 1], cap: [-1, 0.35, 0], toe: 0.55 }, armL: SWEPT, armR: o.b, look: 1, stop: true, r: o.palm ? Hand.Brace : undefined, palmR: o.palm ? [-0.42, -0.3] : undefined },
  { at: 1.3, near: 4, hips: [-1.3, -0.3, 0], go: [0.08, -0.32 * o.deep], chest: [-1.0, o.palm ? -0.6 : 0, 0], R: [-0.1, -0.12, -1.8, 0.3], L: { t: [0.0, -0.42, 1], s: [-0.25, -0.75, 0.6], toe: 0.5 }, armL: SWEPT, armR: o.b, palmR: o.palm ? [-0.42, -0.3] : undefined },
];

/** Feet first under the guard: down on the far hip, that shin folded beneath, the near leg driven out along the floor behind the edge of its foot. */
const slideKick = (o: { b: Partial<Step>; up?: Partial<Step> }): Step[] => [
  { at: 0.42, hips: [-0.55, -0.1, 0.1], go: [0.0, -0.42], chest: [-0.5, 0.3, 0.05], L: { t: [0.3, -0.35, 0.85], s: [0.0, -0.85, -0.5], toe: 0.3 }, R: { t: [-0.15, -0.25, 0.95], s: [-0.05, -0.75, 0.55], toe: -0.1 }, armL: SWEPT, armR: LOOSE, look: 1, ...o.b },
  { at: 1, hips: [0.15, -0.95, 0.4], go: [0.04, -0.79], chest: [0.05, -0.55, 0.42], L: { t: [0.85, -0.02, 0.6], s: [-0.75, -0.06, -0.55], toe: 0.6 }, R: { t: [-0.04, -0.03, 1], s: [-0.02, -0.07, 1], cap: [-0.45, 1, 0], toe: -0.3 }, armL: [[0.6, -0.7, -0.4], [0.3, -0.9, -0.2]], armR: LOOSE, l: Hand.Brace, palmL: [0.55, -0.5], look: 1, stop: true, ...o.b },
  { at: 1.3, near: 8, hips: [0.15, -0.9, 0.4], go: [0.06, -0.79], chest: [0.05, -0.45, 0.42], L: { t: [0.85, -0.02, 0.6], s: [-0.75, -0.06, -0.55], toe: 0.6 }, R: { t: [-0.04, -0.01, 1], s: [-0.02, -0.12, 1], cap: [-0.45, 1, 0], toe: -0.2 }, armL: [[0.6, -0.7, -0.4], [0.3, -0.9, -0.2]], armR: LOOSE, l: Hand.Brace, palmL: [0.55, -0.46], ...o.b },
  { at: 1.62, hips: [-0.1, 0.25, 0.05], go: [0.2, -0.46], chest: [-0.1, 0.55, 0], L: { t: [0.15, -0.95, 0.15], s: [0.02, -0.3, -0.95], toe: 0.7 }, R: [-0.1, 0.48, 0.1, 0], armL: LOOSE, armR: LOOSE, ...(o.up ?? o.b) },
  { at: 1.84, hips: [-0.35, 0.12, 0], go: [0.08, -0.16], chest: [-0.4, 0.25, 0], L: { t: [0.1, -0.6, 0.75], s: [0.02, -0.95, -0.2], toe: 0.1 }, R: [-0.12, 0.0, -0.1, 0.35], armL: LOOSE, armR: LOOSE, ...(o.up ?? o.b) },
];

/** Cartwheel into the rival: hands down one after the other, legs over the top, and the first heel to come down comes down on them. */
const wheelKick: Step[] = [
  { at: 0.2, hips: [-1.15, 0.45, 0], go: [0.02, -0.22], chest: [-1.35, 1.1, 0], L: [0.06, 0.32, -1.0, 0], R: [-0.08, -0.34, -1.4, 0.4], armL: [[0.15, 1, 0.1], [0.05, 1, 0.1]], armR: [[0.4, 0.75, 0.2], [0.2, 0.95, 0.1]], l: Hand.Brace, r: Hand.Brace, look: 0.4 },
  { at: 0.44, whirl: [-1.57, 0, -1.75], go: [0.02, 0.02], chest: [-1.57, 1.95, 0], L: { t: [0, -0.75, -0.7], s: [0, -0.8, -0.6], cap: [-1, 0, 0], toe: 0.6 }, R: { t: [-0.06, 0.45, -0.9], s: [-0.04, 0.4, -0.9], cap: [-1, 0, 0], toe: 0.6 }, armL: [[0.12, 1, 0], [0.05, 1, 0]], armR: [[0.12, 1, 0.1], [0.05, 1, 0.1]], l: Hand.Brace, r: Hand.Brace, palmL: [0, 0.52], palmR: [-0.02, 0.2], look: 0 },
  { at: 0.72, near: 3.2, whirl: [-1.57, 0, -3.1], go: [0.18, 0.2], chest: [-1.57, 3.1, 0], L: { t: [0, 0.7, -0.75], s: [0, 0.6, -0.85], cap: [-1, 0, 0], toe: 0.6 }, R: { t: [-0.05, 0.85, 0.55], s: [-0.03, 0.85, 0.6], cap: [-1, 0, 0], toe: 0.2 }, armL: [[0.12, 1, 0], [0.05, 1, 0]], armR: [[0.12, 1, 0.05], [0.05, 1, 0.05]], l: Hand.Brace, r: Hand.Brace, palmL: [0, 0.42], palmR: [-0.02, 0.06], look: 0 },
  { at: 1, whirl: [-1.45, 0, -4.35], go: [0.12, 0.05], chest: [-1.5, 4.15, 0], L: { t: [0.02, 0.95, -0.15], s: [0.02, 0.75, -0.65], toe: 0.5 }, R: { t: [-0.03, 0.42, 1], s: [-0.02, 0.32, 1], cap: [-0.7, 0.8, 0], toe: -0.3 }, armL: WIDE, armR: [[0.3, 0.95, 0], [0.15, 1, 0]], r: Hand.Brace, palmR: [-0.02, -0.4], look: 0.2, stop: true },
  { at: 1.2, near: 4, whirl: [-1.35, 0, -4.9], go: [0.18, -0.04], chest: [-1.35, 4.75, 0], L: { t: [0.03, 0.75, 0.65], s: [0.02, 0.4, 0.8], toe: 0.4 }, R: { t: [-0.04, -0.25, 1], s: [-0.02, -0.65, 0.85], toe: -0.1 }, armL: WIDE, armR: WIDE, look: 0.5 },
  { at: 1.48, near: 10, whirl: [-0.95, 0.1, -5.95], go: [0.28, -0.26], chest: [-0.9, 6.15, 0], L: { t: [0.12, -0.2, 0.95], s: [0.02, -0.85, 0.2], toe: 0 }, R: [-0.08, 0.38, -0.7, 0.1], armL: LOOSE, armR: WIDE, look: 1 },
  { at: 1.78, whirl: [-0.45, 0.12, -6.2], go: [0.12, -0.2], chest: [-0.5, 6.6, 0], L: [0.1, 0.4, -0.1, 0], R: { t: [-0.14, -0.95, 0.05], s: [-0.03, -0.8, -0.5], toe: 0.3 }, armL: LOOSE, armR: LOOSE, look: 1 },
];

/** Over the rival's head, hands on their shoulders on the way, and down behind them already turning: the heel is there before they are round. */
const overKick: Step[] = [
  { at: 0.16, hips: [-0.1, 0.45, 0], go: [0.04, -0.34], chest: [-0.05, 0.8, 0], L: [0.1, 0.18, 0, 0.3], R: [-0.1, 0.05, 0, 0.5], armL: SWEPT, armR: SWEPT, look: 1 },
  { at: 0.42, whirl: [0, 2.3, 0], go: [0, 0.35], chest: [0, 2.7, 0], L: { t: [0.12, 0.35, -0.85], s: [0.04, 0.7, -0.6], toe: 0.6 }, R: { t: [-0.12, 0.55, -0.7], s: [-0.04, 0.35, -0.9], toe: 0.6 }, armL: [[0.15, 0.95, 0.3], [0.05, 1, 0.1]], armR: [[0.15, 0.95, 0.3], [0.05, 1, 0.1]], l: Hand.Brace, r: Hand.Brace, look: 0, up: 0.62 },
  { at: 0.66, whirl: [0, 4.6, 0], go: [0, 0.3], chest: [0, 5.0, 0], L: { t: [0.12, 0.65, 0.6], s: [0.04, -0.2, 0.9], toe: 0.4 }, R: { t: [-0.12, 0.75, 0.5], s: [-0.04, -0.1, 0.9], toe: 0.4 }, armL: WIDE, armR: WIDE, look: 0, up: 0.5 },
  { at: 0.84, whirl: [0.15, 6.15, 0], go: [0, -0.24], chest: [0.5, 6.55, 0], L: { t: [0.1, -0.55, 0.75], s: [0.02, -0.85, -0.45], toe: 0.4 }, R: [-0.1, 0.05, 0.4, 0.35], armL: WIDE, armR: WOUND, look: 0.2, up: 0, turned: 12 },
  // from here on: turned about, back to them, and the leg that was free goes straight out and up behind
  { at: 1, hips: [2.95, -0.95, 0], go: [0.06, -0.1], chest: [2.7, -1.25, 0], L: [0.06, 0.1, 2.9, 0.5], R: { t: [-0.06, 0.62, 1], s: [-0.05, 0.66, 1], cap: [0.3, -1, 0.3], toe: -0.2 }, armL: [[0.3, -0.2, 0.95], [0.1, -0.2, 1]], armR: SWEPT, look: 0.9, stop: true },
  { at: 1.18, near: 5, hips: [2.8, -0.85, 0], go: [0.08, -0.1], chest: [2.5, -1.1, 0], L: [0.06, 0.1, 2.8, 0.45], R: { t: [-0.1, 0.55, 1], s: [-0.12, 0.4, 1], cap: [0.3, -1, 0.3], toe: -0.1 }, armL: [[0.3, -0.2, 0.95], [0.1, -0.2, 1]], armR: SWEPT, look: 0.9 },
  { at: 1.5, near: 13, hips: [1.3, 0.05, 0], go: [0.05, -0.22], chest: [0.8, 0.2, 0], L: [0.08, 0.14, 1.4, 0.3], R: { t: [-0.45, -0.7, 0.35], s: [-0.1, -0.7, -0.6], toe: 0.5 }, armL: WIDE, armR: WIDE },
  { at: 1.76, hips: [-0.1, 0.2, 0], go: [0.02, -0.2], chest: [-0.4, 0.36, 0], L: [0.1, 0.24, 0.2, 0], R: { t: [-0.16, -0.95, -0.1], s: [-0.04, -0.8, -0.55], toe: 0.4 }, armL: LOOSE, armR: LOOSE },
];

/** Launcher: sat right down over the rear leg, then floor, knees, hips and shoulder one after another behind a fist that ends over the head, the hero up on their toes under it. */
const risingFist = (o: { deep: number; both?: boolean; knee?: number; set?: Step['set'] }): Step[] => {
  const chin: Arm = [[0.14, -0.12, 1], [-0.06, 0.92, 0.46]], end: Arm = [[0.12, 0.97, 0.2], [-0.02, 1, 0.0]], low: Arm = [[0.38, -0.82, -0.35], [0.0, -0.45, 0.9]], mid: Arm = [[0.25, -0.75, 0.45], [-0.1, 0.35, 0.95]];
  const off: Arm = [[0.5, -0.7, -0.5], [0.0, 0.25, 1]], k = o.knee ?? 0, fist = o.both ? {} : { r: Hand.Fist };
  return [
    { at: 0.5, near: 5, hips: [-0.95, 0.22, 0.1], go: [0.0, -0.3 - o.deep], chest: [-1.4, 0.42, 0.1], L: [0.12, 0.32, -0.1, 0], R: [-0.14, -0.3, -1.1, 0.25], armL: o.both ? low : GUARD, armR: low, set: o.set, look: 1, stop: true, ...fist },
    { at: 0.8, near: 2, hips: [-0.35, 0.12, 0], go: [0.14, -0.22 - o.deep * 0.6], chest: [-0.35, 0.22, 0], L: [0.12, 0.34, 0.1, 0], R: [-0.13, -0.24, -0.6, 0.7], armL: o.both ? mid : GUARD, armR: mid, set: o.set, ...fist },
    { at: 1, hips: [0.5, -0.12, 0], go: [0.24, 0.02], chest: [o.both ? 0.35 : 0.9, -0.22, -0.05], L: [0.11, 0.3, 0.45, 0.45], R: [-0.11, -0.1, 0, 0.95], armL: o.both ? chin : off, armR: chin, set: o.set, look: 0.9, lookX: -0.3, stop: true, ...fist },
    // (it meets the chin on the first tick it can land on, and goes on up through the others)
    { at: 1.1, near: 2.5, hips: [0.55, -0.14, 0], go: [0.24, 0.04], chest: [o.both ? 0.4 : 0.95, -0.26, -0.05], L: [0.11, 0.3, 0.45, 0.5], R: [-0.11, -0.1, 0, 0.95], armL: o.both ? chin : off, armR: chin, set: o.set, look: 0.9, lookX: -0.3, ...fist },
    { at: 1.2, near: 6, hips: [0.7, -0.2, 0], go: [0.24, 0.1], chest: [o.both ? 0.5 : 1.15, -0.36, -0.06], L: [0.11, 0.3, 0.55, 0.75], R: k > 0 ? { t: [-0.08, k - 0.5, 0.9], s: [0, -0.9, -0.5], toe: 0.8 } : [-0.1, -0.04, 0.2, 1.05], armL: o.both ? end : off, armR: end, set: o.set, look: 0.9, lookX: -0.4, ...fist },
    { at: 1.6, near: 20, hips: [0.05, 0.08, 0], go: [0.12, -0.14], chest: [0.05, 0.12, 0], L: [0.11, 0.3, 0.2, 0], R: [-0.13, -0.2, -0.5, 0.3], armL: LOOSE, armR: [[0.4, -0.1, 0.9], [-0.1, 0.85, 0.5]], set: o.set },
  ];
};

// ------------------------------------------------------------------ who throws what

type Moves = Partial<Record<MoveSlot, Technique>>;

const KICKS: Partial<Record<FighterId, Moves>> = {
  ironroot: { crouchHeavy: { steps: risingFist({ deep: 0.14 }), limb: HandR }, crouchLight: { steps: lowKick({ stomp: true, deep: 1, a: GUARD, b: GUARD }), limb: FootL } },
  ramjack: { light3: { steps: risingFist({ deep: 0.02 }), limb: HandR }, crouchHeavy: { steps: risingFist({ deep: 0.12 }), limb: HandR }, crouchLight: { steps: lowKick({ stomp: true, deep: 1.1, a: TIGHT, b: GUARD }), limb: FootL } },
  zephyra: {
    crouchHeavy: { steps: risingFist({ deep: 0.16, both: true, knee: 0.55, set: { flL: 1, flR: 1 } }), limb: HandR },
    light3: { steps: turningKick({ high: 0.42, lean: 0.75, a: TRAIL, b: WOUND }), limb: FootR },
    heavy: { steps: heelMill({ high: 0.6, lean: 0.75, a: TRAIL, b: TRAIL }), limb: FootR, whole: -1 },
    forwardHeavy: { steps: axeKick({ a: TRAIL, b: TRAIL, arc: 0.35 }), limb: FootR },
    dashAttack: { steps: slideKick({ b: {} }), limb: FootR },
  },
  foldwalker: { dashAttack: { steps: slideKick({ b: SLIDE_SHAFT }), limb: FootR } },
  helia: {
    light3: { steps: kneeUp(0.45), limb: FootR },
    heavy: { steps: mirrored(turningKick({ high: 0.78, lean: 0.8, a: GUARD, b: GUARD })), limb: FootL },
    heavy2: { steps: backKick({ high: 0.32, lean: 0.95 }), limb: FootR, whole: -1 },
    forwardLight: { steps: pushKick({ high: 0.06, lean: 0.5, a: GUARD, b: GUARD }), limb: FootR },
    forwardHeavy: { steps: axeKick({ a: GUARD, b: LOOSE }), limb: FootR },
    dashAttack: { steps: leapKnee({ up: 0.22 }), limb: FootR },
    crouchLight: { steps: lowKick({ deep: 0.9, a: GUARD, b: GUARD }), limb: FootL },
    crouchHeavy: { steps: floorSweep, limb: FootR },
  },
  tessel: {
    crouchHeavy: { steps: risingFist({ deep: 0.2, knee: 0.75 }), limb: HandR },
    heavy: { steps: wheelKick, limb: FootR },
    heavy2: { steps: overKick, limb: FootR },
    dashAttack: { steps: slideKick({ b: {} }), limb: FootR },
    light3: { steps: lowWheel({ high: 0.42 }), limb: FootR, whole: -1 },
    forwardLight: { steps: mirrored(pushKick({ high: 0.12, lean: 0.3, a: LOOSE, b: WIDE })), limb: FootL },
    forwardHeavy: { steps: leapKnee({ up: 0.24, take: false, crouch: 0.34 }), limb: FootR },
    crouchLight: { steps: lowKick({ deep: 1.25, a: LOOSE, b: SWEPT, palm: true }), limb: FootL },
  },
  // long legs, upright, arms wide as on a beam; the blows off the cable are in katawire.ts
  highwire: {
    ...WIRE,
    light: { steps: mirrored(pushKick({ high: 0.02, lean: 0.24, a: LOOSE, b: WIDE })), limb: FootL },
    light2: { steps: turningKick({ high: 0.3, lean: 0.55, a: WIDE, b: LOOSE }), limb: FootR },
    light3: { steps: heelMill({ high: 0.66, lean: 0.95, a: WIDE, b: WIDE }), limb: FootR, whole: -1 },
    forwardLight: { steps: pushKick({ high: 0.34, lean: 0.75, a: WIDE, b: LOOSE }), limb: FootR },
    forwardHeavy: { steps: axeKick({ a: WIDE, b: WIDE, arc: 0.15 }), limb: FootR },
    crouchLight: { steps: lowKick({ deep: 1.15, a: WIDE, b: WIDE }), limb: FootL },
    crouchHeavy: { steps: lowWheel({ high: -0.84 }), limb: FootR, whole: -1 },
  },
};

/** What a guest does otherwise than the hero they grew out of. */
const GUESTS: Partial<Record<MoveKey, Moves>> = {
  // both talons dragged up from the floor, and he goes up on his toes after them
  raze: { special1: { steps: risingFist({ deep: 0.18, both: true }), limb: HandR } },
} satisfies Partial<Record<GuestId, Moves>>;

/** Every move of a hero that has a technique of its own; `again` = the second light of an air string. */
export interface Katas extends Partial<Record<MoveSlot, Kata>> { again?: Kata }

/** Work out every technique of one hero. `bases`: what each kind of move comes home to; `whose`: whose moves they have (a guest's differ from the hero's). */
export function buildKatas(id: FighterId, d: Dims, bases: { stand: Pose; crouch: Pose; air: Pose }, whose: MoveKey = id): Katas {
  const make = (q: Technique, slot: MoveSlot) => {
    const m = MOVES[whose][slot], s = m.hitTicks?.[0] ?? m.startup, base = slot.startsWith('crouch') ? bases.crouch : slot.startsWith('air') ? bases.air : bases.stand;
    return buildKata(q, base, d, s, m.startup + m.active - s, m.recovery);
  };
  const out: Katas = {}, all = { ...KICKS[id], ...SHAFT[id], ...AIR[id], ...GUESTS[whose] };
  for (const k in all) out[k as MoveSlot] = make(all[k as MoveSlot]!, k as MoveSlot);
  out.again = make(AIR_AGAIN[id], 'airLight');
  return out;
}
