/**
 * Thunderhead's storm-vane forms: the keys of every strike he throws with the
 * polearm, and the ones that run on the simulation's clock (the vault of Storm
 * Leap, the kick off the planted shaft, the two summonings).
 *
 * The shaft lies through the right fist (`spP` pitch, `spW` yaw towards his
 * left, `slide` how far it is pushed through); the left hand follows it at
 * `grD`. The butt end leads when the head points back over the left shoulder
 * (`spW` near π). Swings keep to one turning sense, so that each blow of a
 * string winds up out of the one before it.
 */
import type { MoveSlot } from '../sim/types';
import type { AnimInfo } from './poses';
import { P, lerpPose, type Pose, type PoseSpec } from './rig';

export type StormKey = 'butt' | 'buttLow' | 'arc' | 'arcback' | 'scoop' | 'crossram' | 'vaultkick' | 'polevault' | 'shaftArc' | 'shaftChop' | 'chopAir' | 'sweep' | 'airkick' | 'summon' | 'crown';
/** Load, impact, carry-through; `on` says which body it is laid over. */
export interface StormSpec { on: 'stand' | 'crouch' | 'air'; a: PoseSpec; h: PoseSpec; f: PoseSpec }

/** Vane held diagonally across the body, weight low, the head up in front. */
export const STORM_STANCE: PoseSpec & { fl: [number, number]; fr: [number, number] } = {
  py: -0.15, pelY: -0.62, chY: -0.12, spX: 0.16, chX: 0.04, tLz: 0.14, tRz: 0.16,
  aLx: 1.15, aLz: 0.2, aLy: 0.1, eL: 0.8, aRx: -0.15, aRz: 0.42, aRy: 0.05, eR: 0.85,
  spP: 0.92, spW: 0.12, slide: -0.06, grL: 1, grD: 0.52, fl: [0.38, 0], fr: [-0.37, 0],
};

export function stormKeys(py: number, cy: number, lead: number, rear: number): Record<StormKey, StormSpec> {
  const flat: PoseSpec = { aLt: 0, aRt: 0, aLb: 0, aRb: 0 };
  return {
    // Rear hand punches the butt out, lead hand hauls the head back over the shoulder.
    butt: { on: 'stand',
      a: { ...flat, px: -0.05, py: py - 0.03, pelY: -0.95, chY: -0.4, spX: 0.1, aRx: -0.55, aRz: 0.55, eR: 1.45, spP: 0.75, spW: 1.3, slide: -0.1, grL: 1, grD: 0.44 },
      h: { ...flat, px: 0.22, py: py - 0.05, pelY: 0.3, chY: 0.5, spX: 0.24, aRx: 1.35, aRz: 0.18, aRy: 0.25, eR: 0.42, spP: 0.2, spW: 2.92, slide: -0.2, grL: 1, grD: 0.42, fl: [lead + 0.2, 0], fr: [rear + 0.08, 0.05] },
      f: { ...flat, px: 0.22, py: py - 0.05, pelY: 0.38, chY: 0.6, spX: 0.24, aRx: 1.25, aRz: 0.2, aRy: 0.2, eR: 0.55, spP: 0.24, spW: 2.98, slide: -0.2, grL: 1, grD: 0.42, fl: [lead + 0.2, 0], fr: [rear + 0.08, 0.05] } },
    buttLow: { on: 'crouch',
      a: { ...flat, px: -0.05, pelY: -0.9, chY: -0.35, spX: 0.5, aRx: -0.5, aRz: 0.6, eR: 1.4, spP: 0.8, spW: 1.4, slide: -0.1, grL: 1, grD: 0.44 },
      h: { ...flat, px: 0.16, py: cy - 0.05, pelY: 0.25, chY: 0.45, spX: 0.72, aRx: 1.05, aRz: 0.24, aRy: 0.2, eR: 0.35, spP: 0.42, spW: 2.95, slide: -0.2, grL: 1, grD: 0.42 },
      f: { ...flat, px: 0.16, py: cy - 0.05, pelY: 0.3, chY: 0.5, spX: 0.7, aRx: 0.95, aRz: 0.26, aRy: 0.2, eR: 0.5, spP: 0.46, spW: 2.98, slide: -0.2, grL: 1, grD: 0.42 } },
    // The head comes round level from behind the left shoulder, right across the front.
    arc: { on: 'stand',
      a: { ...flat, px: 0.02, py: py - 0.05, pelY: 0.35, chY: 0.65, spX: 0.16, aRx: 1.0, aRz: 0.15, aRy: -0.55, eR: 1.1, spP: 0.32, spW: 2.35, slide: 0.0, grL: 1, grD: 0.36 },
      h: { ...flat, px: 0.24, py: py - 0.09, pelY: -0.35, chY: -0.1, spX: 0.26, aRx: 1.3, aRz: 0.4, aRy: 0.1, eR: 0.4, spP: 0.08, spW: 0.12, slide: 0.12, grL: 1, grD: 0.32, fl: [lead + 0.24, 0], fr: [rear + 0.06, 0.04] },
      f: { ...flat, px: 0.24, py: py - 0.09, pelY: -0.8, chY: -0.5, spX: 0.22, aRx: 0.9, aRz: 0.75, aRy: 0.45, eR: 0.55, spP: 0.0, spW: -1.05, slide: 0.1, grL: 1, grD: 0.36, fl: [lead + 0.24, 0], fr: [rear + 0.06, 0.04] } },
    // Brought back from the low right, rising through the rival, with the charge let go at the top.
    arcback: { on: 'stand',
      a: { ...flat, px: -0.02, py: py - 0.14, pelY: -1.1, chY: -0.75, spX: 0.3, spZ: 0.12, aRx: 0.15, aRz: 0.85, aRy: 0.5, eR: 0.75, spP: -0.32, spW: -1.75, slide: 0.05, grL: 1, grD: 0.36, fr: [rear - 0.04, 0] },
      h: { ...flat, px: 0.28, py: py - 0.08, pelY: 0.25, chY: 0.5, spX: 0.14, aRx: 1.6, aRz: 0.25, aRy: 0.2, eR: 0.25, spP: 0.22, spW: 0.0, slide: 0.2, grL: 1, grD: 0.28, fl: [lead + 0.3, 0], fr: [rear + 0.08, 0.06] },
      f: { ...flat, px: 0.28, py: py - 0.04, pelY: 0.55, chY: 0.9, spX: 0.02, chX: -0.06, aRx: 1.85, aRz: 0.15, aRy: -0.35, eR: 0.45, spP: 0.72, spW: 1.15, slide: 0.18, grL: 1, grD: 0.3, fl: [lead + 0.3, 0], fr: [rear + 0.08, 0.07] } },
    // The whole weight of it, from high behind the right shoulder down through the ribs.
    shaftArc: { on: 'stand',
      a: { ...flat, px: -0.18, py: py - 0.02, pelY: -1.2, chY: -0.85, spX: -0.08, spZ: 0.1, aRx: 1.35, aRz: 1.15, aRy: 0.5, eR: 1.35, spP: 0.85, spW: -2.25, slide: -0.05, grL: 1, grD: 0.34, fl: [lead - 0.06, 0.04], fr: [rear - 0.08, 0] },
      h: { ...flat, px: 0.34, py: py - 0.19, pelY: 0.25, chY: 0.45, spX: 0.4, chX: 0.06, aRx: 1.38, aRz: 0.28, aRy: 0.2, eR: 0.22, spP: -0.04, spW: 0.0, slide: 0.3, grL: 1, grD: 0.26, fl: [lead + 0.4, 0], fr: [rear - 0.02, 0.05] },
      f: { ...flat, px: 0.36, py: py - 0.22, pelY: 0.65, chY: 1.0, spX: 0.46, chX: 0.08, aRx: 1.05, aRz: 0.15, aRy: -0.45, eR: 0.45, spP: -0.42, spW: 1.25, slide: 0.26, grL: 1, grD: 0.26, fl: [lead + 0.4, 0], fr: [rear - 0.02, 0.08] } },
    // Head dragged low behind him, then hauled under and up until he stands beneath it.
    scoop: { on: 'stand',
      a: { ...flat, px: -0.08, py: py - 0.24, pelY: -0.9, chY: -0.5, spX: 0.5, spZ: 0.14, aRx: -0.55, aRz: 0.55, eR: 0.35, spP: -2.35, spW: 0.12, slide: 0.05, grL: 0.25, grD: -0.34, aLx: 0.55, aLz: 0.25, eL: 0.9 },
      h: { ...flat, px: 0.28, py: py - 0.08, pelY: 0.1, chY: 0.35, spX: 0.12, aRx: 1.15, aRz: 0.2, eR: 0.3, spP: 0.22, spW: 0.05, slide: 0.22, grL: 1, grD: 0.3, fl: [lead + 0.28, 0], fr: [rear + 0.06, 0.06] },
      f: { ...flat, px: 0.24, py: 0.02, pelY: 0.2, chY: 0.5, spX: -0.22, chX: -0.14, hdX: -0.3, aRx: 2.35, aRz: 0.2, eR: 0.35, spP: 1.5, spW: 0.05, slide: 0.16, grL: 1, grD: 0.34, fl: [lead + 0.22, 0], fr: [rear + 0.12, 0.12] } },
    // Shaft clamped across the chest, all of him behind it.
    crossram: { on: 'stand',
      a: { ...flat, px: -0.06, py: py - 0.1, pelY: -0.35, chY: 0, spX: 0.3, aRx: 0.35, aRz: 0.5, eR: 1.5, spP: 1.25, spW: 0.9, slide: -0.1, grL: 1, grD: 0.42 },
      h: { ...flat, px: 0.36, py: py - 0.14, pelY: -0.15, chY: 0.05, spX: 0.52, chX: 0.1, aRx: 0.95, aRz: 0.3, eR: 0.85, spP: 1.18, spW: 0.6, slide: -0.1, grL: 1, grD: 0.36, fl: [lead + 0.36, 0], fr: [rear, 0.06] },
      f: { ...flat, px: 0.38, py: py - 0.12, pelY: -0.1, chY: 0.1, spX: 0.46, chX: 0.08, aRx: 1.05, aRz: 0.3, eR: 0.6, spP: 1.22, spW: 0.6, slide: -0.1, grL: 1, grD: 0.36, fl: [lead + 0.36, 0], fr: [rear, 0.06] } },
    // Butt set in the floor ahead, both hands high on the shaft, and the whole body swung out feet first.
    vaultkick: { on: 'stand',
      a: { ...flat, px: 0.02, py: py - 0.2, pelY: -0.4, chY: -0.05, spX: 0.4, aRx: 0.85, aRz: 0.25, eR: 1.05, spP: 1.75, spW: 0, slide: -0.3, grL: 1, grD: 0.24, fl: [lead, 0], fr: [rear, 0.04] },
      h: { ...flat, px: 0.12, py: 0.24, tumble: -0.92, pelY: -0.1, chY: 0.05, spX: 0.16, chX: 0.1, hdX: 0.3, aRx: 0.55, aRz: 0.25, eR: 0.9, spP: 0.9, spW: 0, slide: -0.4, grL: 1, grD: 0.24, fl: undefined, fr: undefined, tLx: 0.72, tLz: 0.05, kL: 0.08, fL: -0.2, tRx: 0.66, tRz: 0.05, kR: 0.14, fR: -0.2 },
      f: { ...flat, px: 0.18, py: 0.16, tumble: -0.7, pelY: -0.1, chY: 0.05, spX: 0.3, chX: 0.1, hdX: 0.2, aRx: 0.6, aRz: 0.25, eR: 0.9, spP: 1.0, spW: 0, slide: -0.4, grL: 1, grD: 0.24, fl: undefined, fr: undefined, tLx: 0.8, tLz: 0.05, kL: 0.4, fL: 0, tRx: 0.75, tRz: 0.05, kR: 0.5, fR: 0 } },
    // Storm Leap's last part: hauled back over the crown of the head, and all of it brought down (the way up is `vault`).
    polevault: { on: 'air',
      a: { ...flat, py: 0.02, tumble: 0.12, spX: -0.3, chX: -0.16, pelY: -0.15, chY: 0, hdX: 0.1, aRx: 2.75, aRz: 0.3, eR: 0.95, spP: 2.45, spW: 0, slide: 0.1, grL: 1, grD: 0.32, tLx: 1.5, kL: 2.1, tRx: 0.7, kR: 1.9 },
      h: { ...flat, py: 0, tumble: 0.2, spX: 0.62, chX: 0.2, pelY: 0, chY: 0.12, aRx: 1.5, aRz: 0.18, eR: 0.15, spP: -0.18, spW: 0, slide: 0.28, grL: 1, grD: 0.28, tLx: 1.1, kL: 1.0, fL: 0.2, tRx: -0.25, kR: 0.7, fR: 0.6 },
      f: { ...flat, px: 0.2, py: py - 0.3, tumble: 0, spX: 0.85, chX: 0.2, pelY: 0.05, chY: 0.18, aRx: 1.0, aRz: 0.2, eR: 0.2, spP: -0.42, spW: 0, slide: 0.24, grL: 1, grD: 0.3, fl: [lead + 0.28, 0], fr: [rear - 0.06, 0.04] } },
    // Overhead, on the ground: not used by a move of his, kept for whoever asks for a plain overhead.
    shaftChop: { on: 'stand',
      a: { ...flat, px: 0, py: 0.0, spX: -0.28, chX: -0.14, aRx: 2.7, aRz: 0.3, eR: 0.9, spP: 2.3, spW: 0, slide: 0.05, grL: 1, grD: 0.36 },
      h: { ...flat, px: 0.28, py: py - 0.2, pelY: 0.1, chY: 0.2, spX: 0.62, chX: 0.16, aRx: 1.35, aRz: 0.2, eR: 0.25, spP: -0.25, spW: 0, slide: 0.24, grL: 1, grD: 0.3, fl: [lead + 0.34, 0] },
      f: { ...flat, px: 0.28, py: py - 0.26, pelY: 0.12, chY: 0.24, spX: 0.74, chX: 0.18, aRx: 1.05, aRz: 0.2, eR: 0.3, spP: -0.42, spW: 0, slide: 0.24, grL: 1, grD: 0.3, fl: [lead + 0.34, 0] } },
    // The same out of a jump, one hand sliding down to the other.
    chopAir: { on: 'air',
      a: { ...flat, spX: -0.3, chX: -0.12, chY: -0.25, aRx: 2.75, aRz: 0.35, eR: 1.15, spP: 2.6, spW: -0.1, slide: 0.0, grL: 1, grD: 0.44, tLx: 1.25, kL: 2.0, tRx: 0.6, kR: 1.8 },
      h: { ...flat, spX: 0.55, chX: 0.18, chY: 0.18, aRx: 1.35, aRz: 0.18, eR: 0.2, spP: -0.5, spW: 0, slide: 0.24, grL: 1, grD: 0.26, tLx: 0.9, kL: 1.2, tRx: -0.3, kR: 1.0 },
      f: { ...flat, spX: 0.75, chX: 0.22, chY: 0.24, aRx: 0.95, aRz: 0.2, eR: 0.3, spP: -0.95, spW: 0, slide: 0.24, grL: 1, grD: 0.26, tLx: 1.0, kL: 1.4, tRx: -0.3, kR: 1.1 } },
    sweep: { on: 'crouch',
      a: { ...flat, px: -0.06, py: cy - 0.05, pelY: -1.15, chY: -0.75, spX: 0.5, aRx: 0.1, aRz: 0.9, aRy: 0.5, eR: 0.7, spP: -0.1, spW: -2.0, slide: 0.05, grL: 1, grD: 0.36 },
      h: { ...flat, px: 0.16, py: cy - 0.1, pelY: 0.1, chY: 0.4, spX: 0.72, aRx: 0.8, aRz: 0.32, eR: 0.25, spP: -0.36, spW: 0.05, slide: 0.24, grL: 1, grD: 0.28, fl: [lead + 0.28, 0] },
      f: { ...flat, px: 0.18, py: cy - 0.1, pelY: 0.5, chY: 0.95, spX: 0.7, aRx: 0.75, aRz: 0.15, aRy: -0.35, eR: 0.35, spP: -0.3, spW: 1.35, slide: 0.24, grL: 1, grD: 0.28, fl: [lead + 0.28, 0] } },
    airkick: { on: 'air',
      a: { ...flat, tLx: 1.5, kL: 2.1, tRx: 1.0, kR: 2.0, spX: 0.24, chY: -0.2, aRx: 0.5, aRz: 0.45, eR: 1.1, spP: 1.2, spW: 0.2, grL: 1, grD: 0.5 },
      h: { ...flat, spX: -0.32, pelX: -0.1, chY: 0.3, tLx: 0.98, kL: 0.05, fL: -0.1, tRx: 1.3, kR: 2.2, aRx: 0.1, aRz: 0.7, eR: 0.9, spP: 1.75, spW: 0.3, grL: 1, grD: 0.45 },
      f: { ...flat, spX: -0.26, pelX: -0.1, chY: 0.3, tLx: 0.9, kL: 0.2, fL: 0, tRx: 1.3, kR: 2.2, aRx: 0.1, aRz: 0.7, eR: 0.95, spP: 1.8, spW: 0.3, grL: 1, grD: 0.45 } },
    // Call Down: a dip, then the vane driven up at the sky at the full length of both arms, and held there ringing.
    summon: { on: 'stand',
      a: { ...flat, px: -0.04, py: py - 0.14, pelY: -0.45, chY: -0.1, spX: 0.3, hdX: -0.2, aRx: 0.5, aRz: 0.4, eR: 1.5, spP: 1.25, spW: 0.1, slide: -0.1, grL: 1, grD: 0.42 },
      h: { ...flat, px: 0.06, py: 0.02, pelY: -0.3, chY: 0.05, spX: -0.2, chX: -0.16, hdX: -0.45, aRx: 2.6, aRz: 0.24, eR: 0.35, spP: 1.5, spW: 0, slide: 0.1, grL: 1, grD: 0.3, fl: [lead - 0.04, 0], fr: [rear + 0.12, 0.08] },
      f: { ...flat, px: 0.06, py: 0.0, pelY: -0.3, chY: 0.08, spX: -0.22, chX: -0.16, hdX: -0.45, aRx: 2.7, aRz: 0.24, eR: 0.25, spP: 1.46, spW: 0, slide: 0.12, grL: 1, grD: 0.3, fl: [lead - 0.04, 0], fr: [rear + 0.12, 0.07] } },
    // The Herd Arrives: the vane whirled flat overhead (the turning is `herd`), then its butt driven into the floor.
    crown: { on: 'stand',
      a: { ...flat, px: 0, py: 0.0, pelY: -0.1, chY: 0, spX: -0.16, chX: -0.12, hdX: -0.35, aRx: 2.75, aRz: 0.3, eR: 0.3, spP: 0.08, spW: 0, slide: -0.15, grL: 0, aLx: 1.6, aLz: 1.1, eL: 0.5, aLt: 0.6, fl: [0.26, 0], fr: [-0.26, 0] },
      h: { ...flat, px: 0.04, py: py - 0.2, pelY: 0, chY: 0.05, spX: 0.16, chX: 0.06, hdX: -0.2, aRx: 0.8, aRz: 0.3, eR: 1.05, spP: 1.55, spW: 0, slide: -0.1, grL: 1, grD: 0.28, fl: [lead, 0], fr: [rear, 0] },
      f: { ...flat, px: 0.04, py: py - 0.1, pelY: 0, chY: 0.05, spX: -0.1, chX: -0.1, hdX: -0.4, aRx: 0.95, aRz: 0.3, eR: 0.85, spP: 1.55, spW: 0, slide: 0, grL: 1, grD: 0.3, fl: [lead, 0], fr: [rear, 0] } },
  };
}

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

/** The way up of Storm Leap: running it down, set in the floor, hanging off it, and round over the top of it. */
export interface VaultPoses { set: PoseSpec; hang: PoseSpec; over: PoseSpec }
export const vaultPoses = (py: number, lead: number, rear: number): VaultPoses => ({
  set: { px: 0.16, py: py - 0.12, pelY: -0.35, chY: 0, spX: 0.42, aRx: 1.35, aRz: 0.2, eR: 0.8, spP: 2.2, spW: 0, slide: -0.5, grL: 1, grD: 0.26, fl: [lead + 0.2, 0], fr: [rear - 0.04, 0.05] },
  hang: { px: 0, py: 0, tumble: -0.35, pelY: -0.2, chY: 0, spX: 0.05, hdX: 0.2, aRx: 1.5, aRz: 0.25, eR: 0.75, spP: 1.8, spW: 0, slide: -0.6, grL: 1, grD: 0.22, fl: undefined, fr: undefined, tLx: 1.7, tLz: 0.08, kL: 1.5, fL: 0.3, tRx: 0.5, tRz: 0.08, kR: 1.2, fR: 0.6 },
  over: { px: 0, py: 0.05, tumble: 0.95, pelY: -0.5, chY: 0.1, spX: 0.15, hdX: -0.5, aRx: 0.75, aRz: 0.35, eR: 0.35, spP: 2.2, spW: 0, slide: -0.75, grL: 1, grD: 0.2, fl: undefined, fr: undefined, tLx: 1.2, tLz: 0.35, kL: 1.3, fL: 0.5, tRx: 0.35, tRz: 0.45, kR: 0.7, fR: 0.8 },
});

/** Ticks of Storm Leap at which the shaft is set in the floor, and leaves it (sim/moves.ts: `lift`). */
const SET = 8, FREE = 22;
/** Metres in front of him at which the butt goes in. */
const PLANT = 0.85;

/** Storm Leap up to the moment the vane is swung back for the blow. `fwd` is his speed forwards. */
export function vault(out: Pose, v: { set: Pose; hang: Pose; over: Pose }, from: Pose, load: Pose, t: number, fwd: number, info: AnimInfo) {
  if (t > 28) return;
  if (t < SET) lerpPose(out, from, v.set, ease(t / (SET - 1)));
  else if (t < 14) lerpPose(out, v.set, v.hang, ease((t - SET) / 5));
  else if (t < FREE) lerpPose(out, v.hang, v.over, ease((t - 14) / 7));
  else lerpPose(out, v.over, load, ease((t - FREE) / 6));
  const w = ease((t - 4) / 4) * (1 - ease((t - FREE) / 2));
  info.plantW = w; info.plantZ = PLANT - Math.max(0, fwd) * Math.max(0, t - SET) / 60;
  info.look = t < 12 || t > 24 ? 0.7 : 0.35; info.rate = 60; info.planted = t < SET;
}

/** What is added to the plain keys on the simulation's clock. `y` = ticks since the move could first hit. */
export function storm(out: Pose, anim: string, slot: MoveSlot, tick: number, s: number, act: number, info: AnimInfo, time: number) {
  switch (anim) {
    case 'vaultkick': {
      // The butt goes in as he drops, and stays there until his feet are back under him.
      const len = s + act;
      info.plantW = ease((tick - s * 0.35) / 6) * (1 - ease((tick - len - 5) / 6)); info.plantZ = 0.62;
      info.look = 0.6;
      break;
    }
    case 'summon': {
      const on = ease((tick - s + 5) / 5) * (1 - ease((tick - s - act - 8) / 8));
      out[P.spW] += on * 0.07 * Math.sin(time * 38); out[P.spP] += on * 0.035 * Math.sin(time * 47); out[P.aRx] += on * 0.03 * Math.sin(time * 41);
      info.lookX = -0.55 * on; info.glow = 1.1 * on;
      break;
    }
    case 'crown': {
      if (tick < s - 5) {
        // two whole turns overhead, from hand to hand
        const u = clamp01((tick - 3) / (s - 8));
        out[P.spW] = -2 * TAU * u * (0.4 + 0.6 * u); out[P.spP] = out[P.spP] * (1 - ease(tick / 5)) + 0.1 * Math.sin(u * 14);
      } else out[P.spW] = 0;
      info.plantW = ease((tick - s + 4) / 3) * (1 - ease((tick - s - act - 6) / 7)); info.plantZ = 0.42;
      info.lookX = -0.5; info.glow = 0.8 + 0.8 * ease((tick - s + 6) / 6);
      break;
    }
    case 'arcback': info.glow = slot === 'light3' ? 1.1 * ease((tick - s + 4) / 4) * (1 - ease((tick - s - act) / 8)) : 0; break;
    case 'polevault': info.glow = 0.9 * ease((tick - 20) / 8); break;
  }
}

