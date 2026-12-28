/**
 * Everything a fighter does that is not an attack or a plain stance: turning a
 * blow aside, slipping one, being hit, losing balance, arriving before a round
 * and enjoying having won it. Each hero has their own way of doing most of it.
 */
import type { FighterId } from '../config/fighters';
import type { AnimInfo, Reaction } from './poses';
import { Hand } from './hands';
import { play, type Key } from './track';
import { P, POSE_N, legIK, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
/** Up from 0 at `a` to 1 at `b`, down again from `c` to `e`. */
const pulse = (t: number, a: number, b: number, c: number, e: number) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (e - c)));

/** Tick of the entrance at which the bolt that brings Thunderhead lands, and of his victory at which the vane is struck on the floor. */
export const STRUCK = 12, RUNG = 73;

export interface Moments {
  /** Both arms up in front of the head. */
  cover: Pose;
  parry: Pose; ready: Pose; stagger: Pose; reach: Pose; guardHit: Pose;
  head: Pose; body: Pose; legs: Pose; twist: Pose; buckle: Pose; fold: Pose; lift: Pose;
  dodge: Pose[]; intro: Pose[]; win: Pose[];
  /** The gesture after a round that is not the match. */
  nod: Key[];
}
/** What a victory is worth: `small` = a round, not the match. */
export interface Occasion { small?: boolean }

export function buildMoments(id: FighterId, S: PoseSpec, d: Dims, win: PoseSpec): Moments {
  const mk = (o: PoseSpec) => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, ...o }, d);
  const free = (o: PoseSpec) => mk({ fl: undefined, fr: undefined, grL: 0, ...o });
  const py = S.py ?? 0, lead = S.fl![0], rear = S.fr![0], leg = (d.L1 + d.L2) / 0.83, low = -0.38 * leg;
  const loose: PoseSpec = { grL: 0 };
  return {
    ...defence(id, mk, py, lead, rear),
    cover: mk({ ...loose, px: -0.12, py: py - 0.1, spX: 0.12, chX: 0.12, hdX: 0.2, aLx: 1.35, aLz: 0.35, aLy: -0.4, eL: 1.95, aLt: 0.5, aRx: 1.2, aRz: 0.4, aRy: -0.4, eR: 2.0, aRt: 0.5, spP: 0.9, fl: [lead, 0], fr: [rear - 0.1, 0] }),
    stagger: mk({ ...loose, px: -0.2, py: py - 0.02, spX: -0.4, chX: -0.18, pelY: -0.2, chY: 0.2, spZ: 0.12, hdX: -0.2, aLx: 1.95, aLz: 0.75, eL: 0.4, aRx: -0.75, aRz: 0.9, eR: 0.4, spP: 0.8, fl: [0.16, 0.1], fr: [-0.42, 0] }),
    reach: mk({ ...loose, px: -0.08, py: py - 0.14, spX: 0.42, chX: 0.1, pelY: -0.3, chY: -0.2, hdX: 0.15, aLx: 0.95, aLz: 0.75, eL: 0.5, aRx: 0.35, aRz: 1.0, eR: 0.6, spP: 0.2, fl: [lead + 0.05, 0], fr: [rear - 0.1, 0.04] }),
    head: mk({ ...loose, px: -0.14, py: py - 0.06, spX: -0.36, chX: -0.2, chY: -0.4, spZ: 0.08, hdX: -0.6, aLx: 0.55, aLz: 0.85, eL: 0.6, aRx: -0.2, aRz: 0.8, eR: 0.7, spP: 0.5, fl: [lead + 0.02, 0], fr: [rear - 0.12, 0] }),
    body: mk({ ...loose, px: -0.3, py: py - 0.16, pelX: 0.32, spX: 0.5, chX: 0.24, chY: 0.15, hdX: -0.1, aLx: 1.35, aLz: 0.3, eL: 0.55, aRx: 1.15, aRz: 0.35, eR: 0.65, spP: 0.2, fl: [lead - 0.12, 0], fr: [rear - 0.14, 0.04] }),
    // The lead leg is swept back from under them and the body tips forward over it.
    legs: mk({ ...loose, px: -0.1, py: py - 0.12, roll: 0.14, tumble: 0.16, spX: 0.42, chX: 0.1, spZ: 0.24, chY: 0.3, hdX: 0.1, aLx: 1.5, aLz: 0.7, eL: 0.35, aRx: -0.6, aRz: 0.8, eR: 0.5, spP: 0.3, fl: undefined, tLx: -0.35, tLz: 0.3, kL: 1.25, fL: 0.7, fr: [rear + 0.16, 0] }),
    twist: mk({ ...loose, px: -0.12, py: py - 0.08, spX: 0.12, spZ: 0.22, chX: -0.1, hdX: 0.1, hdY: 0.7, aLx: 0.3, aLz: 1.0, eL: 0.6, aRx: 0.2, aRz: 1.15, eR: 0.5, spP: 0.6, fl: [0.14, 0.03], fr: [-0.2, 0] }),
    buckle: mk({ ...loose, px: 0.02, py: low * 0.8, pelX: -0.2, spX: -0.12, chX: 0.22, spZ: 0.14, hdX: 0.5, hdZ: 0.25, aLx: 0.12, aLz: 0.16, eL: 0.25, aRx: 0.05, aRz: 0.2, eR: 0.3, spP: 1.1, tLz: 0.12, tRz: 0.12, fl: [0.1, 0], fr: [-0.22, 0.05] }),
    fold: free({ py: -0.5 * leg, px: 0.05, spX: 0.42, chX: 0.3, spZ: 0.1, hdX: 0.55, tLx: 0.35, tLz: 0.1, kL: 1.85, fL: 0.9, tRx: 0.12, tRz: 0.12, kR: 1.65, fR: 0.9, aLx: 0.2, aLz: 0.12, eL: 0.2, aRx: 0.15, aRz: 0.16, eR: 0.2, spP: 1.3 }),
    lift: free({ py: 0.02, pelX: 0.3, spX: 0.3, chX: 0.2, hdX: -0.5, tLx: 0.9, kL: 0.7, fL: 0.5, tRx: 0.7, kR: 0.5, fR: 0.6, aLx: 1.5, aLz: 0.4, eL: 0.35, aRx: 1.35, aRz: 0.45, eR: 0.4, spP: 0.4 }),
    dodge: slips(id, mk, free, py, lead, rear, low),
    intro: arrivals(id, mk, free, low),
    win: triumphs(id, mk, free, win, low),
    nod: nods(id, mk, win),
  };
}

type Mk = (o: PoseSpec) => Pose;

/** How each hero turns a blow aside, the coiled pose it leaves them in, and the guard giving under a hit. */
function defence(id: FighterId, mk: Mk, py: number, lead: number, rear: number): Pick<Moments, 'parry' | 'ready' | 'guardHit'> {
  const give: PoseSpec = { px: -0.2, py: py - 0.12, spX: -0.02, chX: 0.16, hdX: 0.2, fl: [lead - 0.04, 0], fr: [rear - 0.18, 0] };
  const arms: PoseSpec = { aLx: 1.05, aLz: 0.24, aLy: -0.5, eL: 2.3, aRx: 0.95, aRz: 0.24, aRy: -0.5, eR: 2.3 };
  switch (id) {
    // Stone forearm swatted across like a gate; the other fist already drawn.
    case 'ironroot': return {
      parry: mk({ px: 0.05, py: py - 0.05, pelY: 0.2, chY: 0.55, spX: 0.14, aLx: 1.15, aLz: 0.5, aLy: -0.6, eL: 1.55, aRx: -0.45, aRz: 0.55, eR: 1.8, fl: [lead + 0.08, 0] }),
      ready: mk({ px: -0.03, py: py - 0.1, pelY: -0.7, chY: -0.45, spX: 0.22, aLx: 0.9, aLz: 0.45, eL: 1.5, aRx: -0.5, aRz: 0.7, eR: 1.85 }),
      guardHit: mk({ ...give, ...arms, eL: 2.05, eR: 2.05 }) };
    // Both blades cross-swept upwards, one arm ending high, the other low and loaded.
    case 'zephyra': return {
      parry: mk({ px: 0.02, py: py + 0.02, pelY: 0.1, chY: 0.45, spX: 0.02, aLx: 2.0, aLz: 0.55, eL: 0.7, flL: 1, aRx: 0.3, aRz: 0.95, eR: 0.7, flR: 1 }),
      ready: mk({ px: -0.05, py: py - 0.12, pelY: -0.9, chY: -0.5, spX: 0.32, aLx: 1.2, aLz: 0.2, eL: 0.9, flL: 1, aRx: -0.5, aRz: 0.9, eR: 1.5, flR: 1 }),
      guardHit: mk({ ...give, ...arms }) };
    // An open palm brushes the blow past her shoulder; she barely moves.
    case 'helia': return {
      parry: mk({ px: 0, pelY: -0.1, chY: 0.4, spX: -0.04, aLx: 1.4, aLz: 0.25, aLy: -0.35, eL: 0.95, aLt: 0.9, aLb: 0.8, aRx: -0.1, aRz: 0.4, eR: 1.7 }),
      ready: mk({ px: 0, py: py - 0.03, pelY: -0.5, chY: -0.25, spX: 0.04, aLx: 1.2, aLz: 0.35, eL: 1.1, aLt: 0.8, aLb: 0.7, aRx: 0.35, aRz: 0.55, eR: 2.0 }),
      guardHit: mk({ ...give, ...arms }) };
    // The shaft turns a tight circle: point down and outward, then straight back on the line.
    case 'foldwalker': return {
      parry: mk({ px: 0.02, pelY: -0.35, chY: 0.35, spX: 0.08, aRx: 0.95, aRz: 0.5, eR: 1.2, spP: 1.15, spW: 0.55, slide: 0.05, grL: 1, grD: 0.5 }),
      ready: mk({ px: -0.05, py: py - 0.05, pelY: -1.0, chY: -0.3, spX: 0.1, aRx: -0.75, aRz: 0.55, eR: 1.4, spP: 0.08, spW: -0.02, slide: -0.05, grL: 1, grD: 0.5 }),
      guardHit: mk({ ...give, aRx: 0.7, aRz: 0.4, eR: 1.65, spP: 1.05, spW: 0.4, slide: 0.05, grL: 1, grD: 0.52 }) };
    // Caught full on the middle of the shaft and rolled off over the head of the vane.
    case 'thunderhead': return {
      parry: mk({ px: 0.08, py: py - 0.1, pelY: -0.1, chY: 0.2, spX: 0.02, aRx: 1.55, aRz: 0.35, eR: 0.5, spP: 1.85, spW: 0.45, slide: -0.18, grL: 1, grD: 0.58, fl: [lead + 0.12, 0] }),
      ready: mk({ px: -0.06, py: py - 0.1, pelY: -1.05, chY: -0.5, spX: 0.14, aRx: 0.4, aRz: 0.9, eR: 1.3, spP: 0.55, spW: -1.5, slide: 0, grL: 1, grD: 0.38 }),
      guardHit: mk({ ...give, aRx: 0.55, aRz: 0.45, eR: 1.5, spP: 1.5, spW: 0.6, slide: -0.12, grL: 1, grD: 0.56 }) };
    // Snapped aside off a hand's breadth of cable pulled tight between both fists.
    case 'highwire': return {
      parry: mk({ px: 0.02, py: py - 0.04, pelY: -0.15, chY: 0.3, spX: -0.02, aLx: 1.85, aLz: 0.45, aLy: 0.05, eL: 0.75, aRx: 1.05, aRz: 0.55, aRy: 0.05, eR: 1.0 }),
      ready: mk({ px: -0.06, py: py - 0.08, pelY: -0.95, chY: -0.4, spX: 0.02, aLx: 1.5, aLz: 0.4, eL: 0.5, aRx: -0.45, aRz: 0.7, eR: 1.1 }),
      guardHit: mk({ ...give, ...arms }) };
    // Launcher forearm knocks it upward while she drops beneath it.
    case 'tessel': return {
      parry: mk({ px: 0.04, py: py - 0.1, pelY: 0.35, chY: 0.45, spX: 0.16, aRx: 1.95, aRz: 0.45, aRy: 0.2, eR: 1.35, aLx: 0.2, aLz: 0.6, eL: 1.4 }),
      ready: mk({ px: -0.02, py: py - 0.16, pelY: -0.3, chY: -0.35, spX: 0.36, aRx: 0.3, aRz: 0.6, eR: 1.7, aLx: 0.9, aLz: 0.4, eL: 1.2 }),
      guardHit: mk({ ...give, ...arms }) };
    // A short piston jolt outward with the lead housing.
    default: return {
      parry: mk({ px: 0.06, py: py - 0.04, pelY: -0.55, chY: -0.55, spX: 0.12, aLx: 1.2, aLz: 0.75, aLy: 0.15, eL: 1.35, aRx: 0.5, aRz: 0.35, eR: 2.05 }),
      ready: mk({ px: 0, py: py - 0.08, pelY: -0.75, chY: -0.35, spX: 0.2, aLx: 1.0, aLz: 0.35, eL: 1.8, aRx: 0.0, aRz: 0.45, eR: 2.0 }),
      guardHit: mk({ ...give, ...arms, eL: 2.05, eR: 2.05 }) };
  }
}

/** Two or three keys of each hero's evasion. */
function slips(id: FighterId, mk: Mk, free: Mk, py: number, lead: number, rear: number, low: number): Pose[] {
  switch (id) {
    // No finesse: shoulder down, straight through.
    case 'ironroot': return [mk({ px: 0.2, py: py - 0.16, pelY: -0.95, chY: -0.45, spX: 0.5, spZ: 0.22, aLx: 0.5, aLz: 0.3, aLy: -0.5, eL: 2.05, aRx: 0.2, aRz: 0.45, eR: 1.8, fl: [lead + 0.2, 0], fr: [rear, 0.04] })];
    // A low whirl on the ball of one foot, scarf and blades streaming.
    case 'zephyra': return [mk({ py: low, px: 0.06, spX: 0.62, aLx: 0.3, aLz: 1.2, eL: 0.35, aRx: 0.3, aRz: 1.2, eR: 0.35, fl: [0.14, 0], fr: [-0.14, 0.06] })];
    // Slips the head off the line by a hand's breadth, once each way.
    case 'helia': return [
      mk({ px: -0.1, py: py - 0.14, pelY: -0.55, chY: -0.35, spX: -0.22, spZ: 0.45, aLx: 0.95, aLz: 0.35, eL: 2.1, aRx: 0.8, aRz: 0.35, eR: 2.2 }),
      mk({ px: 0.16, py: py - 0.2, pelY: 0.2, chY: 0.35, spX: 0.52, spZ: -0.42, aLx: 0.95, aLz: 0.35, eL: 2.1, aRx: 0.8, aRz: 0.35, eR: 2.2 })];
    // Closes up like a sheet of paper round the upright spear.
    case 'foldwalker': return [mk({ px: 0, py: py - 0.04, pelY: -1.35, chY: -0.35, spX: 0.04, aRx: 1.0, aRz: 0.12, aRy: -0.3, eR: 1.4, spP: 1.52, spW: 0, slide: -0.25, grL: 1, grD: 0.35, aLx: 0.9, aLz: 0.1, eL: 1.6, fl: [0.1, 0], fr: [-0.1, 0] })];
    // Sinks and pivots behind the upright vane, letting it go past on the far side of the shaft.
    case 'thunderhead': return [
      mk({ px: -0.06, py: py - 0.16, pelY: -1.15, chY: -0.45, spX: 0.3, spZ: 0.3, aRx: 1.15, aRz: 0.35, eR: 0.7, spP: 1.55, spW: 0, slide: 0, grL: 1, grD: 0.3, fl: [0.26, 0], fr: [-0.32, 0] }),
      mk({ px: 0.18, py: py - 0.2, pelY: 0.35, chY: 0.35, spX: 0.4, spZ: -0.28, aRx: 0.9, aRz: 0.5, eR: 0.7, spP: 1.3, spW: -0.5, slide: 0, grL: 1, grD: 0.36, fl: [0.36, 0], fr: [-0.26, 0.04] })];
    // Bent back under it until her braid brushes the floor, one hand down behind her.
    case 'highwire': return [mk({ px: 0.12, py: py - 0.3, tumble: -0.35, pelY: -0.2, chY: 0.15, pelX: -0.35, spX: -0.6, chX: -0.4, hdX: -0.5, aLx: 2.5, aLz: 0.7, eL: 0.3, aRx: -0.9, aRz: 0.55, eR: 0.15, aRb: 0.8, tLz: 0.14, tRz: 0.14, fl: [0.36, 0], fr: [-0.02, 0.09] })];
    // Hands down, heels over: the arms carry her while the legs go round.
    case 'tessel': return [
      free({ py: -0.02, spX: 0.12, chX: 0, aLx: 2.95, aLz: 0.28, eL: 0.12, aRx: 2.95, aRz: 0.28, eR: 0.12, aLb: 1.2, aRb: 1.2, tLx: 0.75, kL: 0.3, fL: 0.6, tRx: -0.4, kR: 0.5, fR: 0.7 }),
      mk({ py: low, spX: 0.5, aLx: 0.5, aLz: 0.8, eL: 0.6, aRx: 0.5, aRz: 0.8, eR: 0.6, fl: [0.2, 0], fr: [-0.2, 0] })];
    // Drops the whole helmet under it, fists up, and comes back up on the other side.
    default: return [
      mk({ px: 0.05, py: low * 0.95, pelY: -0.3, spX: 0.52, spZ: 0.24, aLx: 1.0, aLz: 0.3, eL: 2.05, aRx: 0.9, aRz: 0.3, eR: 2.05 }),
      mk({ px: 0.12, py: low * 0.8, pelY: -0.1, spX: 0.45, spZ: -0.28, aLx: 1.0, aLz: 0.3, eL: 2.05, aRx: 0.9, aRz: 0.3, eR: 2.05 })];
  }
}

function arrivals(id: FighterId, mk: Mk, free: Mk, low: number): Pose[] {
  switch (id) {
    case 'ironroot': return [ // rolled up like something that fell off the mountain; full height, shoulders back; both fists brought down
      mk({ py: low * 1.25, px: 0.02, pelY: -0.25, chY: 0, spX: 0.98, chX: 0.34, hdX: 0.6, aLx: 1.15, aLz: 0.3, aLy: -0.6, eL: 1.75, aRx: 1.0, aRz: 0.3, aRy: -0.6, eR: 1.8, fl: [0.26, 0], fr: [-0.24, 0.05] }),
      mk({ py: 0, pelY: -0.3, chY: 0, spX: -0.2, chX: -0.2, hdX: -0.25, aLx: -0.1, aLz: 0.95, eL: 0.85, aRx: -0.1, aRz: 1.0, eR: 0.85, fl: [0.2, 0], fr: [-0.2, 0] }),
      mk({ py: -0.14, pelY: -0.3, chY: 0, spX: 0.26, chX: 0.12, hdX: -0.15, aLx: 0.55, aLz: 0.4, aLy: -0.1, eL: 0.6, aRx: 0.5, aRz: 0.42, aRy: -0.1, eR: 0.6, fl: [0.28, 0], fr: [-0.28, 0] })];
    case 'zephyra': return [ // both blades spun out to the sides; crossed low; flung open
      mk({ py: -0.03, pelY: -0.4, spX: -0.04, aLx: 0.95, aLz: 0.65, eL: 0.9, aRx: 0.8, aRz: 0.75, eR: 1.0, fl: [0.1, 0], fr: [-0.1, 0.05] }),
      mk({ py: -0.24, pelY: -0.2, spX: 0.5, hdX: -0.25, aLx: 0.85, aLz: 0.02, aLy: -0.75, eL: 0.75, flL: 1, aRx: 0.75, aRz: 0.02, aRy: -0.75, eR: 0.8, flR: 1, fl: [0.38, 0], fr: [-0.36, 0.05] }),
      mk({ py: -0.2, pelY: -0.2, spX: 0.2, hdX: -0.1, aLx: 0.35, aLz: 1.35, eL: 0.15, flL: 1, aRx: 0.2, aRz: 1.35, eR: 0.15, flR: 1, fl: [0.38, 0], fr: [-0.36, 0.05] })];
    case 'helia': return [ // hanging in the light; touching down
      free({ pelY: -0.3, spX: -0.1, chX: -0.08, hdX: 0.2, aLx: 0.25, aLz: 0.75, eL: 0.35, aLt: -0.6, aRx: 0.2, aRz: 0.8, eR: 0.35, aRt: -0.6, tLx: 0.5, kL: 0.95, fL: 0.9, tRx: 0.02, kR: 0.2, fR: 0.95 }),
      mk({ py: -0.16, pelY: -0.3, spX: 0.16, aLx: 0.1, aLz: 0.7, eL: 0.4, aRx: 0, aRz: 0.75, eR: 0.4, fl: [0.14, 0], fr: [-0.16, 0.03] })];
    case 'foldwalker': return [ // sideways, thin; striding out; spear struck upright on the floor
      mk({ py: -0.06, pelY: -1.35, spX: 0.05, aRx: 0.9, aRz: 0.15, eR: 1.5, spP: 1.5, slide: -0.2, grL: 1, grD: 0.35, fl: [0.06, 0], fr: [-0.06, 0] }),
      mk({ py: -0.05, pelY: -0.6, spX: 0.08, aRx: 1.35, aRz: 0.4, eR: 0.8, spP: 1.5, slide: -0.4, grL: 0, aLx: -0.2, aLz: 0.4, eL: 0.5, fl: [0.34, 0], fr: [-0.24, 0.07] }),
      mk({ py: -0.03, pelY: -0.45, spX: -0.02, aRx: 1.0, aRz: 0.5, eR: 0.85, spP: 1.52, slide: -0.56, grL: 0, aLx: -0.1, aLz: 0.35, eL: 0.6, fl: [0.16, 0], fr: [-0.16, 0] })];
    case 'thunderhead': return [ // crouched under the bolt, both hands on the planted vane; rising; the vane swung up into the crook of the arm
      mk({ py: low * 1.05, pelY: -0.1, chY: 0, spX: 0.55, chX: 0.12, hdX: 0.35, aRx: 1.75, aRz: 0.25, eR: 0.55, spP: 1.55, spW: 0, slide: 0, grL: 1, grD: 0.22, fl: [0.3, 0], fr: [-0.3, 0.04] }),
      mk({ py: -0.03, pelY: -0.3, chY: 0.05, spX: -0.06, chX: -0.08, hdX: -0.12, aRx: 1.3, aRz: 0.4, eR: 0.5, spP: 1.54, spW: 0, slide: 0, grL: 0, aLx: 0.05, aLz: 0.35, eL: 0.4, fl: [0.22, 0], fr: [-0.22, 0] }),
      mk({ py: -0.08, pelY: -0.5, chY: -0.1, spX: 0.08, aRx: 0.9, aRz: 0.6, eR: 0.8, spP: 1.2, spW: -1.0, slide: 0.05, grL: 0, aLx: 0.7, aLz: 0.3, eL: 1.0, fl: [0.3, 0], fr: [-0.28, 0] })];
    case 'highwire': return [ // down a line from above, one foot in the loop of it; caught on bent knees; the slack flicked loose
      free({ tumble: -0.06, spX: 0, pelY: -0.35, hdX: 0.25, aLx: 2.95, aLz: 0.1, eL: 0.2, aRx: 0.1, aRz: 0.95, eR: 0.35, tLx: 0.3, kL: 0.35, fL: 0.3, tRx: 0.95, kR: 1.7, fR: 0.6 }),
      mk({ py: low * 0.95, pelY: -0.4, spX: 0.5, hdX: -0.25, aLx: 1.9, aLz: 0.3, eL: 0.4, aRx: -0.4, aRz: 0.95, eR: 0.35, fl: [0.3, 0], fr: [-0.26, 0.06] }),
      mk({ py: -0.03, pelY: -0.45, spX: -0.06, aLx: 1.7, aLz: 0.45, eL: 0.6, aRx: 0.5, aRz: 0.5, eR: 1.4, fl: [0.18, 0], fr: [-0.16, 0.02] })];
    case 'tessel': return [ // riding the line in; low landing with a hand on the floor
      mk({ py: -0.12, tumble: 0.22, pelY: 0.2, chY: 0.3, spX: 0.1, aRx: 1.75, aRz: 0.1, aRy: 0.4, eR: 0.12, aLx: 1.0, aLy: -0.4, eL: 1.4, fl: [0.02, 0.02], fr: [-0.4, 0.1] }),
      mk({ py: low * 1.12, pelY: 0.1, spX: 0.78, chX: 0.1, hdX: -0.4, aRx: -0.5, aRz: 0.7, eR: 0.5, aLx: 0.95, aLz: 0.2, eL: 0.1, tLz: 0.2, tRz: 0.35, fl: [0.3, 0], fr: [-0.3, 0.04] })];
    default: return [ // powered down, hunched; vents open, chest out, fists clenched; then each ram run out to its stop
      mk({ py: -0.1, pelY: -0.1, chY: 0, spX: 0.34, chX: 0.16, hdX: 0.4, aLx: 0.2, aLz: 0.22, eL: 0.3, aRx: 0.15, aRz: 0.25, eR: 0.3, fl: [0.12, 0], fr: [-0.12, 0] }),
      mk({ py: -0.02, pelY: -0.1, chY: 0, spX: -0.16, chX: -0.14, hdX: -0.1, aLx: -0.15, aLz: 0.55, eL: 1.2, aRx: -0.2, aRz: 0.6, eR: 1.2, fl: [0.24, 0], fr: [-0.24, 0] }),
      mk({ py: -0.06, pelY: -0.55, chY: -0.35, spX: 0.06, hdZ: 0.12, aLx: 1.6, aLz: 0.16, aLy: 0.6, eL: 0.06, aRx: -0.3, aRz: 0.6, eR: 1.5, fl: [0.26, 0], fr: [-0.24, 0] }),
      mk({ py: -0.06, pelY: 0.15, chY: 0.35, spX: 0.06, hdZ: -0.12, aRx: 1.6, aRz: 0.16, aRy: 0.6, eR: 0.06, aLx: -0.3, aLz: 0.6, eL: 1.5, fl: [0.26, 0], fr: [-0.24, 0] })];
  }
}

function triumphs(id: FighterId, mk: Mk, free: Mk, win: PoseSpec, low: number): Pose[] {
  const end = mk({ ...win });
  switch (id) {
    // Lifts a fist, drives it into the ground, then rises with the arms folded.
    case 'ironroot': return [
      mk({ py: -0.05, spX: -0.24, chX: -0.12, pelY: -0.4, aRx: 2.8, aRz: 0.3, eR: 0.6, aLx: 0.4, aLz: 0.5, eL: 1.2 }),
      mk({ py: low * 1.25, px: 0.05, pelY: 0, chY: 0.1, spX: 0.92, chX: 0.2, hdX: -0.5, aRx: 1.0, aRz: 0.12, eR: 0.15, aLx: 0.3, aLz: 0.6, eL: 1.3, fl: [0.34, 0], fr: [-0.3, 0.05] }),
      mk({ py: -0.03, pelY: -0.35, spX: -0.08, chX: -0.08, hdX: -0.12, aLx: 0.42, aLz: 0.34, aLy: -0.75, eL: 1.7, aRx: 0.34, aRz: 0.36, aRy: -0.75, eR: 1.6, fl: [0.22, 0], fr: [-0.22, 0] })];
    // A full pirouette with the blades out, a curtsey, and one blade laid along the shoulder.
    case 'zephyra': return [
      mk({ py: 0.075, spX: -0.04, pelY: 0, chY: 0, aLx: 0.2, aLz: 1.45, eL: 0.15, flL: 1, aRx: 0.2, aRz: 1.45, eR: 0.15, flR: 1, fl: undefined, tLx: 0.02, kL: 0.1, fL: 0.36, fr: undefined, tRx: 0.5, tRz: 0.35, kR: 1.6, fR: 0.8 }),
      mk({ py: -0.14, spX: 0.42, pelY: -0.4, hdX: 0.1, aLx: -0.3, aLz: 1.0, eL: 0.3, flL: 1, aRx: 0.9, aRz: 0.05, aRy: -0.7, eR: 1.3, flR: 1, fl: [0.26, 0], fr: [-0.28, 0.06] }), end];
    // Rises off the floor, gathers the light to her chest and opens it out over her head.
    case 'helia': return [
      free({ spX: 0.12, chX: 0.08, pelY: -0.25, hdX: 0.25, aLx: 0.9, aLz: 0.25, aLy: -0.6, eL: 1.8, aRx: 0.9, aRz: 0.25, aRy: -0.6, eR: 1.8, tLx: 0.7, kL: 1.2, fL: 0.8, tRx: 0.2, kR: 0.6, fR: 0.9 }),
      free({ spX: -0.14, chX: -0.12, pelY: -0.2, hdX: -0.3, aLx: 0.7, aLz: 2.3, eL: 0.3, aRx: 0.7, aRz: 2.3, eR: 0.3, tLx: 0.45, kL: 0.95, fL: 0.9, tRx: -0.05, kR: 0.15, fR: 1.0 })];
    // Two turns of the spear overhead, a wide cut to the floor, and the spear planted.
    case 'foldwalker': return [
      mk({ py: -0.02, spX: -0.08, pelY: -0.2, hdX: -0.15, aRx: 2.75, aRz: 0.25, eR: 0.45, spP: 0.05, slide: -0.25, grL: 0, aLx: 0.5, aLz: 0.9, eL: 0.6, fl: [0.18, 0], fr: [-0.18, 0] }),
      mk({ py: low * 0.9, px: 0.05, pelY: 0.2, chY: 0.4, spX: 0.34, aRx: 1.1, aRz: 0.5, eR: 0.2, spP: -0.32, spW: -0.3, slide: 0.05, grL: 0, aLx: -0.4, aLz: 0.9, eL: 0.4, fl: [0.42, 0], fr: [-0.38, 0.04] }), end];
    // The hammer whirled overhead as the thunder rolls, struck on the floor, and turned over to lean on: his free palm feels for the first drops.
    case 'thunderhead': return [
      mk({ py: -0.02, spX: -0.14, chX: -0.1, pelY: -0.1, chY: 0, hdX: -0.3, aRx: 2.8, aRz: 0.28, eR: 0.3, spP: 0.06, slide: -0.18, grL: 0, aLx: 1.2, aLz: 1.2, eL: 0.6, fl: [0.24, 0], fr: [-0.24, 0] }),
      mk({ py: low * 0.75, px: 0.04, pelY: -0.1, chY: 0.1, spX: 0.4, hdX: 0.1, aRx: 1.3, aRz: 0.3, eR: 0.5, spP: 1.55, spW: 0, slide: 0, grL: 1, grD: 0.24, fl: [0.32, 0], fr: [-0.3, 0.04] }), end];
    // Slings the hook up into the dark, tugs twice to see that it holds, and goes up on it.
    case 'highwire': return [
      mk({ py: -0.16, px: -0.06, pelY: -0.8, chY: -0.45, spX: 0.2, hdX: -0.3, aRx: -0.75, aRz: 0.4, eR: 0.3, aLx: 1.3, aLz: 0.3, eL: 0.8, fl: [0.28, 0], fr: [-0.3, 0] }),
      mk({ py: 0.0, px: 0.04, pelY: -0.1, chY: 0.2, spX: -0.16, chX: -0.1, hdX: -0.45, aRx: 2.85, aRz: 0.15, eR: 0.15, aLx: 2.4, aLz: 0.3, eL: 0.9, fl: [0.22, 0], fr: [-0.16, 0.05] }), end];
    // One standing back flip, a finger-snap at the wrist launcher, weight on one hip.
    case 'tessel': return [
      mk({ py: low, spX: 0.5, aLx: -0.6, aLz: 0.4, eL: 0.3, aRx: -0.6, aRz: 0.4, eR: 0.3, fl: [0.12, 0], fr: [-0.12, 0] }),
      free({ spX: 0.7, chX: 0.25, hdX: 0.4, tLx: 2.1, kL: 2.3, fL: 0.6, tRx: 2.0, kR: 2.3, fR: 0.6, aLx: 1.2, aLz: 0.35, eL: 1.3, aRx: 1.2, aRz: 0.35, eR: 1.3 }), end];
    // Three short piston punches at nothing, a stamp, both rams up.
    default: return [
      mk({ py: -0.1, px: 0.06, pelY: -0.7, chY: -0.4, spX: 0.24, aLx: 1.82, aLz: 0.14, aLy: 0.85, eL: 0.08, aRx: 0.3, aRz: 0.35, eR: 2.05 }),
      mk({ py: -0.1, px: 0.1, pelY: 0.35, chY: 0.5, spX: 0.24, aRx: 1.82, aRz: 0.14, aRy: 0.75, eR: 0.08, aLx: 0.3, aLz: 0.35, eL: 2.05 }), end];
  }
}

/** One gesture each, for a round that is won when the match is not: done within a second, and then they stand and wait. */
function nods(id: FighterId, mk: Mk, win: PoseSpec): Key[] {
  const stance = mk({}), stand: PoseSpec = { py: -0.02, pelY: -0.35, chY: 0, spX: -0.04, chX: -0.04, fl: [0.16, 0], fr: [-0.15, 0] };
  switch (id) {
    // Knocks twice on his own chest, as on a door.
    case 'ironroot': {
      const knock: PoseSpec = { ...stand, fl: [0.22, 0], fr: [-0.22, 0], aLx: 0.1, aLz: 0.5, eL: 0.6, aRx: 0.75, aRz: 0.34, aRy: -0.85, eR: 1.7 }, out: PoseSpec = { ...knock, aRx: 0.6, aRz: 0.75, aRy: -0.2, eR: 1.35 };
      return [{ t: 0, p: stance }, { t: 18, p: mk(out), look: 0.4 }, { t: 25, p: mk({ ...knock, spX: 0.05, chX: 0.06 }), hit: true, look: 0.4 }, { t: 38, p: mk(out), look: 0.4 }, { t: 45, p: mk({ ...knock, spX: 0.05, chX: 0.06 }), hit: true, look: 0.4 }, { t: 66, p: mk({ ...knock, spX: -0.12, chX: -0.12, hdX: -0.2 }), look: 0.3, rate: 14 }];
    }
    // Crosses the blades, flicks both clean at the floor, and lets them hang.
    case 'zephyra': return [{ t: 0, p: stance }, { t: 16, p: mk({ py: -0.12, spX: 0.3, aLx: 0.85, aLz: 0.02, aLy: -0.7, eL: 0.9, flL: 1, aRx: 0.75, aRz: 0.02, aRy: -0.7, eR: 0.9, flR: 1, fl: [0.24, 0], fr: [-0.22, 0.04] }), look: 0.2, rate: 26 },
      { t: 23, p: mk({ py: -0.08, spX: 0.05, aLx: 0.1, aLz: 0.95, eL: 0.1, flL: 1, aRx: 0, aRz: 0.95, eR: 0.1, flR: 1, fl: [0.24, 0], fr: [-0.22, 0.04] }), hit: true, look: 0.2, rate: 45 }, { t: 40, p: mk({ py: -0.08, spX: 0.05, aLx: 0.1, aLz: 0.9, eL: 0.15, flL: 1, aRx: 0, aRz: 0.9, eR: 0.15, flR: 1, fl: [0.24, 0], fr: [-0.22, 0.04] }), look: 0.2 },
      { t: 64, p: mk({ ...stand, roll: 0.04, spZ: -0.08, hdX: -0.05, aLx: 0.05, aLz: 0.4, eL: 0.35, flL: 0, aRx: 0, aRz: 0.42, eR: 0.4, flR: 0, fl: [0.12, 0], fr: [-0.1, 0.01] }), look: 0.3, rate: 18 }];
    // Weighs a palmful of light at the height of her shoulder.
    case 'helia': return [{ t: 0, p: stance }, { t: 20, p: mk({ ...stand, spX: 0.02, aRx: 0.7, aRz: 0.4, eR: 1.3, aRt: -1.3, aLx: 0, aLz: 0.3, eL: 0.4 }), l: Hand.Relaxed, r: Hand.Carry, look: 0.1, rate: 18 }, { t: 48, p: mk({ ...stand, spX: -0.1, chX: -0.08, hdX: -0.12, aRx: 0.7, aRz: 0.55, aRy: 0.5, eR: 1.55, aRt: -1.4, aLx: -0.15, aLz: 0.7, aLy: -0.45, eL: 1.55, fl: [0.12, 0], fr: [-0.1, 0.02] }), l: Hand.Relaxed, r: Hand.Carry, look: 0.1, rate: 14 }];
    // Sets the spear down, lays a flat hand over the broken door in his chest, and bows to nobody in particular.
    case 'foldwalker': { const palm: PoseSpec = { aLx: 0.45, aLz: 0.32, aLy: -0.85, eL: 1.6 }; return [{ t: 0, p: stance }, { t: 22, p: mk({ ...win }), rate: 20, look: 0.5 }, { t: 44, p: mk({ ...win, spX: 0.36, chX: 0.18, hdX: 0.6, ...palm }), l: Hand.Blade, rate: 14, look: 0 }, { t: 74, p: mk({ ...win, ...palm }), l: Hand.Blade, rate: 12, look: 0.5 }]; }
    // The hammer goes up on his shoulder; a fist is laid to the mark on his chest.
    case 'thunderhead': {
      const up: PoseSpec = { ...stand, fl: [0.22, 0], fr: [-0.2, 0], aRx: 0.35, aRz: 0.4, eR: 1.7, spP: 2.5, spW: 0, slide: -0.32, grL: 0, aLx: 0.1, aLz: 0.4, eL: 0.5 };
      return [{ t: 0, p: stance }, { t: 24, p: mk(up), l: Hand.Relaxed, look: 0.4, rate: 20 }, { t: 40, p: mk({ ...up, aLx: 0.6, aLz: 0.6, aLy: -0.3, eL: 1.4 }), l: Hand.Fist, look: 0.4 }, { t: 47, p: mk({ ...up, spX: 0, aLx: 0.45, aLz: 0.32, aLy: -0.85, eL: 1.6 }), hit: true, l: Hand.Fist, look: 0.4 }, { t: 70, p: mk({ ...up, spX: -0.1, chX: -0.1, hdX: -0.15, aLx: 0.45, aLz: 0.32, aLy: -0.85, eL: 1.6 }), l: Hand.Fist, look: 0.3, rate: 14 }];
    }
    // A long stretch, as after a day up on the lines; then both hands on her hips.
    case 'highwire': return [{ t: 0, p: stance }, { t: 24, p: mk({ ...stand, py: 0, spX: -0.22, chX: -0.16, hdX: -0.3, aLx: 2.75, aLz: 0.25, eL: 0.5, aRx: 2.75, aRz: 0.25, eR: 0.5, fl: [0.1, 0.05], fr: [-0.08, 0.05] }), l: Hand.Spread, r: Hand.Spread, look: 0, rate: 16 }, { t: 34, p: mk({ ...stand, py: 0, spX: -0.22, chX: -0.16, spZ: 0.16, hdX: -0.3, aLx: 2.75, aLz: 0.25, eL: 0.4, aRx: 2.75, aRz: 0.25, eR: 0.4, fl: [0.1, 0.05], fr: [-0.08, 0.05] }), l: Hand.Spread, r: Hand.Spread, look: 0, rate: 16 },
      { t: 58, p: mk({ ...stand, roll: 0.06, spZ: -0.14, hdZ: 0.12, aLx: -0.2, aLz: 0.78, aLy: -0.45, eL: 1.6, aRx: -0.2, aRz: 0.78, aRy: -0.45, eR: 1.6, fl: [0.16, 0], fr: [-0.1, 0.02] }), l: Hand.Relaxed, r: Hand.Relaxed, look: 0.5, rate: 18 }];
    // Two fingers to the edge of the visor, and off it.
    case 'tessel': {
      const up: PoseSpec = { ...stand, aLx: -0.1, aLz: 0.6, aLy: -0.3, eL: 1.5, roll: 0.05, spZ: -0.06 };
      return [{ t: 0, p: stance }, { t: 18, p: mk({ ...up, aRx: 1.45, aRz: 0.75, aRy: -0.3, eR: 2.1 }), r: Hand.Blade, look: 0.9, rate: 26 }, { t: 32, p: mk({ ...up, aRx: 1.45, aRz: 0.75, aRy: -0.3, eR: 2.1, hdX: 0.1 }), r: Hand.Blade, look: 0.9 }, { t: 39, p: mk({ ...up, aRx: 1.55, aRz: 0.8, aRy: 0.3, eR: 0.75 }), hit: true, r: Hand.Blade, look: 0.9, rate: 45 }, { t: 52, p: mk({ ...up, aRx: 1.45, aRz: 0.75, aRy: 0.25, eR: 0.85 }), r: Hand.Blade, look: 0.8 }, { t: 76, p: mk({ ...up, aRx: 0.05, aRz: 0.3, eR: 0.4 }), r: Hand.Relaxed, look: 0.4, rate: 14 }];
    }
    // One ram run up to its stop, and let down by a notch.
    default: {
      const up: PoseSpec = { ...stand, fl: [0.24, 0], fr: [-0.24, 0], aLx: -0.25, aLz: 0.5, eL: 1.6 };
      return [{ t: 0, p: stance }, { t: 18, p: mk({ ...up, py: -0.13, spX: 0.24, aRx: 0.4, aRz: 0.4, eR: 2.05 }), r: Hand.Fist, l: Hand.Fist, look: 0.3 }, { t: 26, p: mk({ ...up, spX: -0.1, chX: -0.1, hdX: -0.15, aRx: 2.85, aRz: 0.3, eR: 0.1 }), hit: true, r: Hand.Fist, l: Hand.Fist, look: 0.2, rate: 50 }, { t: 46, p: mk({ ...up, spX: -0.1, chX: -0.1, hdX: -0.15, aRx: 2.85, aRz: 0.3, eR: 0.1 }), r: Hand.Fist, l: Hand.Fist, look: 0.2 }, { t: 53, p: mk({ ...up, spX: -0.06, chX: -0.06, hdX: -0.1, aRx: 2.6, aRz: 0.45, eR: 0.75 }), hit: true, r: Hand.Fist, l: Hand.Fist, look: 0.2, rate: 40 }];
    }
  }
}

// ------------------------------------------------------------------ playing them

/** A parry: out in two ticks, held for a beat, then coiled to answer. */
export function parry(out: Pose, m: Moments, stance: Pose, t: number, info: AnimInfo) {
  if (t < 7) out.set(m.parry); else lerpPose(out, m.ready, stance, (t - 14) / 12);
  info.rate = t < 5 ? 85 : 30; info.look = 1;
}

/** Off balance: thrown back on the heels, two catching steps, bent over them, then up again. */
export function stagger(out: Pose, m: Moments, stance: Pose, t: number, time: number, len: number, d: Dims, info: AnimInfo) {
  const u = t / len;
  if (u < 0.45) lerpPose(out, m.stagger, m.reach, ease((u - 0.2) / 0.25)); else lerpPose(out, m.reach, stance, ease((u - 0.6) / 0.4));
  const wild = 1 - ease(u / 0.7);
  out[P.aLz] += 0.3 * wild * Math.sin(time * 13); out[P.aRz] += 0.3 * wild * Math.sin(time * 11 + 2); out[P.spZ] += 0.12 * wild * Math.sin(time * 9);
  // the feet hurry backwards to get under the body
  if (u < 0.55) {
    const w = (t / 9) * Math.PI;
    legIK(out, 0, 0.12 - 0.2 * Math.cos(w) * wild, 0.09 * Math.max(0, Math.sin(w)), d);
    legIK(out, 1, -0.38 + 0.2 * Math.cos(w) * wild, 0.09 * Math.max(0, -Math.sin(w)), d);
  }
  info.rate = t < 5 ? 55 : 22; info.look = 0.2 + 0.6 * ease((u - 0.4) / 0.4); if (wild > 0.3) info.handL = info.handR = Hand.Spread;
}

/** An evasion lasting `len` ticks. */
export function dodge(out: Pose, id: FighterId, m: Moments, stance: Pose, t: number, len: number, info: AnimInfo) {
  const u = clamp01(t / len), k = m.dodge, on = ease(u / 0.22) * (1 - ease((u - 0.72) / 0.28));
  info.rate = 55; info.look = 0.9;
  switch (id) {
    case 'zephyra': lerpPose(out, stance, k[0], on); out[P.yaw] = -TAU * ease((u - 0.05) / 0.8); info.look = 0.3; break;
    case 'tessel':
      // over the hands: a whole turn forwards, landing in a crouch
      if (u < 0.72) {
        lerpPose(out, stance, k[0], ease(u / 0.18));
        out[P.tumble] = TAU * ease(u / 0.74); info.planted = false; info.look = 0; info.handL = info.handR = Hand.Brace; info.handRate = 40;
      } else { lerpPose(out, k[1], stance, ease((u - 0.76) / 0.24)); }
      break;
    case 'helia': case 'ramjack': case 'thunderhead':
      lerpPose(out, k[0], k[1], ease((u - 0.3) / 0.3));
      for (let i = 0; i < POSE_N; i++) out[i] = stance[i] + (out[i] - stance[i]) * on;
      break;
    case 'foldwalker': lerpPose(out, stance, k[0], on); info.thin = 1 - 0.93 * on; info.glow = on; break;
    default: lerpPose(out, stance, k[0], on);
  }
}

/** Reeling on the ground from the last hit, by where it landed. */
export function reel(out: Pose, m: Moments, stance: Pose, t: number, react: Reaction, info: AnimInfo) {
  const hard = react.heavy, len = 14 + 12 * hard;
  const u = Math.max(0, t - 3) / len, s = react.side;
  let k = (0.75 + 0.45 * hard) * Math.exp(-3 * u) * Math.cos(Math.min(2.4 * u, 3));
  info.rate = t < 4 ? 62 : 20;
  switch (react.reel) {
    case 'body':
      // stays folded a moment longer: the breath has to come back
      k = Math.min(1.1, 0.85 + 0.35 * hard) * (1 - ease((t - 7 - 6 * hard) / (12 + 8 * hard)));
      blend(out, stance, m.body, k); out[P.py] += 0.05 * hard * Math.sin(Math.min(1, t / 6) * Math.PI);
      break;
    case 'legs':
      k = 1 - ease((t - 6 - 4 * hard) / 13);
      blend(out, stance, m.legs, k); info.planted = k < 0.4;
      break;
    case 'spin': {
      const n = 20 + 6 * hard;
      blend(out, stance, m.twist, 1 - ease((t - n * 0.7) / 10));
      const v = clamp01(t / n); out[P.yaw] = -s * TAU * (1 - (1 - v) * (1 - v));
      info.rate = 48; info.look = v < 1 ? 0 : 0.6;
      return;
    }
    case 'crumple':
      // the light goes out: sag at the knees, hang, then down on them
      if (t < 12) blend(out, m.body, m.buckle, ease((t - 3) / 10)); else blend(out, m.buckle, m.fold, ease((t - 14) / 14));
      out[P.spZ] += 0.06 * Math.sin(t * 0.24); info.rate = t < 3 ? 50 : 16; info.look = 0; info.planted = t < 14;
      return;
    case 'lift':
      blend(out, stance, m.lift, Math.max(0, k));
      break;
    default:
      blend(out, stance, m.head, Math.max(-0.12, k));
      out[P.chY] += s * 0.5 * k; out[P.hdY] += s * 0.8 * k; out[P.hdZ] += s * 0.3 * k; out[P.spZ] += s * 0.16 * k;
      // the hands fly up after the head, a moment too late
      { const c = 0.62 * pulse(t, 3, 9, 11 + 4 * hard, 20 + 8 * hard); for (let i = P.aLx; i <= P.wR; i++) out[i] += (m.cover[i] - out[i]) * c; }
  }
  info.handL = info.handR = t < 5 ? Hand.Spread : t < 14 + 6 * hard ? Hand.Guard : info.handL; info.handRate = t < 5 ? 30 : 15;
  info.look = 0.8 * (1 - clamp01(k));
}

/** Like lerpPose, but may go a little past either end. */
function blend(out: Pose, a: Pose, b: Pose, k: number) { for (let i = 0; i < POSE_N; i++) out[i] = a[i] + (b[i] - a[i]) * k; }

/** Arriving before a round; everyone is in their stance by tick 80. */
export function entrance(out: Pose, id: FighterId, m: Moments, stance: Pose, t: number, info: AnimInfo) {
  const k = m.intro; info.rate = 16;
  switch (id) {
    case 'ironroot': {
      // a boulder, for the better part of a second; something stirs in it; then it stands up, and up
      if (t < 48) lerpPose(out, k[0], k[1], ease((t - 24) / 20)); else if (t < 60) lerpPose(out, k[1], k[2], ease((t - 50) / 6)); else lerpPose(out, k[2], stance, ease((t - 61) / 15));
      const stir = pulse(t, 10, 12, 13, 18) + pulse(t, 18, 20, 21, 26);
      out[P.spX] -= 0.1 * stir; out[P.spZ] += 0.05 * stir * Math.sin(t * 1.9);
      info.handL = info.handR = Hand.Fist; info.look = t < 34 ? 0 : 0.7; info.rate = t < 48 ? 22 : 34;
      info.glow = 0.5 * stir + 1.1 * pulse(t, 26, 42, 52, 72); break;
    }
    case 'zephyra':
      if (t < 50) lerpPose(out, k[0], k[1], ease((t - 38) / 8)); else if (t < 60) lerpPose(out, k[1], k[2], ease((t - 50) / 4)); else lerpPose(out, k[2], stance, ease((t - 60) / 15));
      // three turns each, one hand after the other, caught point forward
      if (t < 40) { out[P.flL] = 1 - 6 * ease((t - 4) / 26) + 6; out[P.flR] = 1 - 6 * ease((t - 12) / 26) + 6; out[P.wL] += 0.3 * Math.sin(t * 0.5); out[P.wR] += 0.3 * Math.sin(t * 0.5 + 1); }
      out[P.py] += 0.02 * Math.abs(Math.sin(t * 0.16)); info.rate = 34; break;
    case 'helia': {
      const down = ease(t / 50);
      if (t < 52) out.set(k[0]); else lerpPose(out, k[1], stance, ease((t - 55) / 20));
      if (t < 52) { out[P.py] = 2.3 * (1 - down); out[P.pelZ] += 0.05 * Math.sin(t * 0.09); info.planted = false; info.lookX = 0.3 * (1 - down); info.rate = t < 48 ? 18 : 40; }
      info.glow = 0.7 * (1 - ease((t - 40) / 30)); break;
    }
    case 'foldwalker':
      info.vis = t < 3 ? 0 : 1; info.thin = 0.04 + 0.96 * ease((t - 5) / 14);
      if (t < 34) lerpPose(out, k[0], k[1], ease((t - 12) / 14)); else if (t < 56) lerpPose(out, k[1], k[2], ease((t - 34) / 7)); else lerpPose(out, k[2], stance, ease((t - 58) / 18));
      out[P.px] -= 0.5 * (1 - ease((t - 10) / 26)); out[P.slide] += 0.16 * pulse(t, 28, 34, 36, 40); // lifts it, then strikes the floor
      info.plantW = ease((t - 37) / 3) * (1 - ease((t - 56) / 6)); info.plantZ = 0.3;
      info.rate = 26; info.glow = pulse(t, 38, 40, 42, 58) * 0.8; break;
    case 'thunderhead': {
      // Nothing there; the bolt (see stage.ts); then him, bent under it, and the smoke going up.
      info.vis = t < STRUCK ? 0 : 1;
      if (t < 34) lerpPose(out, k[0], k[1], ease((t - 20) / 14)); else if (t < 58) lerpPose(out, k[1], k[2], ease((t - 46) / 12)); else lerpPose(out, k[2], stance, ease((t - 58) / 14));
      info.plantW = 1 - ease((t - 44) / 6); info.plantZ = 0.4;
      info.glow = t < STRUCK ? 0 : 2 * (1 - ease((t - STRUCK) / 40)); info.rate = t < 20 ? 60 : 24; info.lookX = 0.1; break;
    }
    case 'highwire': {
      const down = ease(t / 40);
      if (t < 42) out.set(k[0]); else if (t < 60) lerpPose(out, k[1], k[2], ease((t - 48) / 12)); else lerpPose(out, k[2], stance, ease((t - 62) / 14));
      if (t < 42) { out[P.py] = 3.1 * (1 - down); out[P.yaw] = -TAU * (1 - down); out[P.pelZ] += 0.05 * Math.sin(t * 0.12); info.planted = false; info.look = 0.3; info.lookX = 0.2; }
      info.handL = t < 62 ? Hand.Fist : info.handL; info.rate = t < 40 ? 30 : t < 48 ? 60 : 24; break;
    }
    case 'tessel':
      if (t < 26) out.set(k[0]); else if (t < 50) lerpPose(out, k[0], k[1], ease((t - 26) / 8)); else lerpPose(out, k[1], stance, ease((t - 54) / 18));
      out[P.px] -= 1.5 * (1 - ease(t / 30)); if (t < 26) out[P.eR] += 0.5 * ease(t / 26);
      info.rate = 30; info.glow = 0.6 * (1 - ease((t - 24) / 12)); info.planted = t > 30; break;
    default: {
      // power on; the left ram, the right one, both in order; guard
      if (t < 32) lerpPose(out, k[0], k[1], ease((t - 12) / 12)); else if (t < 44) lerpPose(out, k[1], k[2], ease((t - 32) / 4)); else if (t < 58) lerpPose(out, k[2], k[3], ease((t - 45) / 5)); else lerpPose(out, k[3], stance, ease((t - 58) / 12));
      if (t > 30 && t < 60) { info.handL = info.handR = Hand.Fist; const stop = pulse(t, 35, 36, 36, 41) + pulse(t, 49, 50, 50, 55); out[P.spX] -= 0.06 * stop; out[P.px] -= 0.03 * stop; }
      if (t > 16 && t < 32) { out[P.chX] += 0.012 * Math.sin(t * 2.1); out[P.spZ] += 0.01 * Math.sin(t * 1.7); }
      // squares up: one boot, then the other
      out[P.py] -= 0.03 * (pulse(t, 60, 62, 63, 67) + pulse(t, 68, 70, 71, 75));
      info.glow = 1.6 * pulse(t, 12, 22, 50, 66); info.rate = t > 30 && t < 58 ? 46 : 22;
    }
  }
}

/** Having won: two or three seconds of movement that ends in a pose held for the picture; or, for a round, the one gesture. */
export function victory(out: Pose, id: FighterId, m: Moments, stance: Pose, t: number, time: number, info: AnimInfo & Occasion) {
  const k = m.win, breath = Math.sin(time * 2);
  if (info.small) {
    play(out, m.nod, t, info);
    // (half way round to the audience: the next round is a moment away)
    out[P.yaw] -= 0.45 * ease((t - 10) / 40); out[P.chX] -= 0.02 * breath;
    if (id === 'helia') { info.glow = 0.9 * ease((t - 24) / 26); out[P.aRx] += 0.05 * Math.sin(time * 2.3); }
    if (id === 'ironroot') info.glow = 0.6 * (pulse(t, 23, 25, 27, 36) + pulse(t, 43, 45, 48, 64));
    if (id === 'ramjack') info.glow = 0.3 + 0.9 * pulse(t, 22, 27, 34, 60);
    if (id === 'thunderhead') info.glow = 0.9 * pulse(t, 44, 47, 52, 84);
    if (id === 'foldwalker') { info.plantW = ease((t - 14) / 10); info.plantZ = -0.22; }
    return;
  }
  info.rate = 16; info.look = 0.3;
  switch (id) {
    case 'ironroot':
      if (t < 34) lerpPose(out, stance, k[0], ease(t / 24)); else if (t < 74) lerpPose(out, k[0], k[1], ease((t - 34) / 7)); else lerpPose(out, k[1], k[2], ease((t - 74) / 30));
      info.rate = t > 32 && t < 50 ? 50 : 14; info.glow = pulse(t, 40, 42, 60, 90); break;
    case 'zephyra':
      if (t < 50) { lerpPose(out, stance, k[0], ease(t / 10)); out[P.yaw] = -2 * TAU * ease((t - 6) / 42); } else if (t < 92) lerpPose(out, k[0], k[1], ease((t - 50) / 14)); else lerpPose(out, k[1], k[2], ease((t - 92) / 22));
      if (t > 96 && t < 124) out[P.flL] += 4 * ease((t - 98) / 22);
      info.rate = t < 124 ? 34 : 14; info.look = t < 50 ? 0 : 0.3; info.planted = t >= 50; break;
    case 'helia':
      if (t < 50) lerpPose(out, stance, k[0], ease(t / 28)); else lerpPose(out, k[0], k[1], ease((t - 50) / 26));
      out[P.py] = 0.55 * ease((t - 8) / 70) + 0.04 * Math.sin(time * 1.9); info.planted = false; info.handL = info.handR = t < 46 ? Hand.Claw : Hand.Spread;
      info.glow = 0.4 + 1.1 * ease((t - 48) / 24); info.look = 0.2; info.rate = 11; break;
    case 'foldwalker':
      if (t < 58) { lerpPose(out, stance, k[0], ease(t / 16)); out[P.spW] = -2 * TAU * ease((t - 8) / 50); } else if (t < 92) { lerpPose(out, k[0], k[1], ease((t - 58) / 9)); } else lerpPose(out, k[1], k[2], ease((t - 92) / 26));
      info.plantW = ease((t - 112) / 14); info.plantZ = -0.22;
      info.rate = t < 92 ? 34 : 14; break;
    case 'thunderhead':
      if (t < 66) { lerpPose(out, stance, k[0], ease(t / 14)); out[P.spW] = -4 * TAU * ease((t - 6) / 60); } else if (t < 96) lerpPose(out, k[0], k[1], ease((t - 66) / 7)); else { lerpPose(out, k[1], k[2], ease((t - 96) / 26)); out[P.aLx] += 0.05 * Math.sin(time * 1.3); out[P.aLt] += 0.12 * Math.sin(time * 0.9); }
      if (t >= 66) { out[P.spW] = 0; info.plantW = ease((t - 68) / 5) * (1 - ease((t - 92) / 8)); info.plantZ = 0.42; if (t > 110) info.handL = Hand.Carry; }
      info.rate = t < 90 ? 40 : 14; info.lookX = t < 66 ? -0.3 : 0; info.glow = 0.6 * ease(t / 40) * (1 - ease((t - 70) / 60)) + 1.4 * pulse(t, 70, 74, 80, 120); break;
    case 'highwire': {
      if (t < 22) lerpPose(out, stance, k[0], ease(t / 14)); else if (t < 58) { lerpPose(out, k[0], k[1], ease((t - 22) / 6)); const tug = pulse(t, 38, 40, 41, 45) + pulse(t, 47, 49, 50, 55); out[P.py] -= 0.07 * tug; out[P.eR] += 0.55 * tug; } else lerpPose(out, k[1], k[2], ease((t - 58) / 16));
      if (t >= 58) { out[P.py] = 0.62 * ease((t - 58) / 44); out[P.tumble] += 0.05 * Math.sin(time * 1.6); out[P.pelZ] += 0.04 * Math.sin(time * 1.6 + 1); out[P.kL] += 0.1 * Math.sin(time * 1.6 + 2); info.planted = false; }
      info.handR = Hand.Fist; info.handL = t < 58 ? Hand.Fist : Hand.Ready; info.lookX = t < 58 ? -0.5 : 0.1; info.rate = t < 58 ? 40 : 14; break;
    }
    case 'tessel':
      if (t < 16) lerpPose(out, stance, k[0], ease(t / 12));
      else if (t < 44) { const u = (t - 16) / 28; lerpPose(out, k[0], k[1], pulse(u, 0, 0.3, 0.65, 1)); out[P.py] += 3.6 * u * (1 - u) * (1 - k[0][P.py] * 0.2); out[P.tumble] = -TAU * ease(u * 0.94 + 0.03); info.planted = false; info.look = 0; }
      else if (t < 60) out.set(k[0]); else lerpPose(out, k[0], k[2], ease((t - 60) / 24));
      info.rate = t < 60 ? 55 : 15; break;
    default: {
      const beat = t < 48 ? Math.floor(t / 14) : 9;
      if (beat < 3) out.set(k[beat % 2]); else lerpPose(out, k[0], k[2], ease((t - 46) / 22));
      if (t > 64) { out[P.py] -= 0.05 * pulse(t, 66, 69, 70, 78); const q = Math.max(0, Math.sin(time * 6)); out[P.eL] += 0.3 * q; out[P.eR] += 0.3 * q; }
      info.rate = t < 46 ? 42 : 18; info.glow = 0.3 + 0.9 * pulse(t, 64, 70, 90, 130);
    }
  }
  // the last pose is given to the audience
  if (id !== 'zephyra' || t > 60) out[P.yaw] -= 0.6 * ease((t - 74) / 40);
  out[P.chX] -= 0.02 * breath;
}
