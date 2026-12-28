/**
 * Who they are when they are not hitting anybody. The guests (Strait, Quip,
 * Raze, Kiln) fight with somebody else's moves, but stand, arrive, show off and
 * celebrate in their own way; that is here. So are two things all twelve have of
 * their own: the rhythm they breathe and shift their weight in, and how they go
 * down when they are beaten.
 *
 * Everything is told as keys on ticks (track.ts). An entrance is over by tick
 * 80 (the round begins at 90), a taunt lasts 50, and a victory has settled into
 * its last pose by 120; what lives on in that pose is added on the clock.
 */
import type { FinaleKey } from './finaleplan';
import { Hand } from './hands';
import type { Occasion } from './moments';
import type { AnimInfo } from './poses';
import { P, legIK, makePose, type Dims, type Pose, type PoseSpec } from './rig';
import { play, type Key } from './track';

type Mk = (o: PoseSpec) => Pose;
type Stand = PoseSpec & { fl: [number, number]; fr: [number, number] };
export type Guest = 'strait' | 'quip' | 'raze' | 'kiln';

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
/** Up from 0 at `a` to 1 at `b`, down again from `c` to `e`. */
const pulse = (t: number, a: number, b: number, c: number, e: number) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (e - c)));
/** The same for both arms. */
const both = (x: number, z: number, y: number, e: number, more: PoseSpec = {}): PoseSpec => ({ aLx: x, aLz: z, aLy: y, eL: e, aRx: x, aRz: z, aRy: y, eR: e, ...more });

export const isGuest = (who: FinaleKey): who is Guest => who === 'strait' || who === 'quip' || who === 'raze' || who === 'kiln';

// ------------------------------------------------------------------ standing

/** How the guests stand. */
export const GUEST_STANCE: Record<Guest, Stand> = {
  // Upright and side-on, nothing wasted: the front forearm lies low across the belt, the rear fist waits by the jaw.
  strait: { py: -0.045, pelY: -0.72, chY: -0.1, spX: -0.02, chX: 0.05, aLx: 0.42, aLz: 0.3, aLy: -0.28, eL: 1.12, aLt: 0.3, aRx: 0.86, aRz: 0.24, aRy: -0.22, eR: 2.12, aRt: 0.3, tLz: 0.05, tRz: 0.05, fl: [0.23, 0], fr: [-0.24, 0.025] },
  // All on one hip: a knife held out at the rival like a finger, the other fist resting on the belt.
  quip: { py: -0.05, pelY: -0.4, chY: -0.05, spX: -0.06, chX: 0.03, roll: 0.05, spZ: -0.12, aLx: 1.22, aLz: 0.22, aLy: 0.1, eL: 0.5, flL: 1, aRx: -0.34, aRz: 0.78, aRy: -0.32, eR: 1.5, tLz: 0.08, tRz: 0.08, fl: [0.25, 0.01], fr: [-0.15, 0.03] },
  // Bent low between his own arms, both held well out to the sides so that the talons touch nothing of his.
  raze: { py: -0.25, pelY: -0.35, chY: 0, spX: 0.44, chX: 0.14, hdX: -0.3, aLx: 0.72, aLz: 0.72, aLy: 0.1, eL: 0.95, aRx: 0.42, aRz: 0.86, aRy: 0.12, eR: 1.05, tLz: 0.24, tRz: 0.24, fl: [0.4, 0], fr: [-0.38, 0.03] },
  // A chimney: straight up, feet wide, the great hands hanging open at the height of the belt.
  kiln: { py: -0.07, pelY: -0.42, chY: 0.04, spX: 0.1, chX: 0.08, aLx: 0.42, aLz: 0.36, aLy: -0.05, eL: 0.78, aRx: 0.12, aRz: 0.4, aRy: -0.05, eR: 0.7, tLz: 0.17, tRz: 0.17, fl: [0.28, 0], fr: [-0.28, 0] },
};
export const GUEST_HANDS: Record<Guest, [Hand, Hand]> = { strait: [Hand.Ready, Hand.Ready], quip: [Hand.Grip, Hand.Grip], raze: [Hand.Claw, Hand.Claw], kiln: [Hand.Relaxed, Hand.Relaxed] };

/** Breath: radians a second, how deep, and how far the shoulders go up with it; then the shift of weight: radians a second, and how far. */
export interface Rhythm { breath: number; deep: number; lift: number; sway: number; far: number }
export const RHYTHM: Record<FinaleKey, Rhythm> = {
  ironroot: { breath: 1.45, deep: 1.7, lift: 0.05, sway: 0.62, far: 1.15 }, zephyra: { breath: 2.9, deep: 0.8, lift: 0, sway: 1.15, far: 0.8 }, helia: { breath: 1.75, deep: 0.9, lift: 0.015, sway: 0.7, far: 0.6 },
  foldwalker: { breath: 0.85, deep: 0.55, lift: 0, sway: 0.4, far: 0.25 }, tessel: { breath: 2.2, deep: 0.75, lift: 0, sway: 1.0, far: 1.5 }, ramjack: { breath: 1.6, deep: 1, lift: 0.03, sway: 0.85, far: 0.8 },
  thunderhead: { breath: 1.65, deep: 1.45, lift: 0.035, sway: 0.75, far: 1.0 }, highwire: { breath: 2.4, deep: 0.7, lift: 0, sway: 1.25, far: 1.2 },
  strait: { breath: 1.5, deep: 0.6, lift: 0.01, sway: 0.95, far: 0.7 }, quip: { breath: 2.5, deep: 0.7, lift: 0.01, sway: 2.1, far: 1.0 }, raze: { breath: 3.5, deep: 1.7, lift: 0.045, sway: 0.9, far: 2.1 }, kiln: { breath: 1.05, deep: 3.1, lift: 0.13, sway: 0.5, far: 0.8 },
};

/** Heels off the floor in the stance (m), lead and rear; small steps: how many a second, and how far (m). */
export const GUEST_FEET: Record<Guest, { toes: [number, number]; step: [number, number] }> = {
  strait: { toes: [0, 0.025], step: [0.27, 0.05] }, quip: { toes: [0.01, 0.03], step: [0.7, 0.07] }, raze: { toes: [0, 0.03], step: [0.42, 0.1] }, kiln: { toes: [0, 0], step: [0.16, 0.05] },
};

/** What each guest cannot stop doing while they wait. Returns how far the feet are off the floor. */
export function guestIdle(out: Pose, who: Guest, time: number, info: AnimInfo): number {
  switch (who) {
    case 'strait': {
      // The low hand counts something out, twice, against his own belt; now and then he looks at it instead of the rival.
      const c = (time * 0.19) % 1, tap = pulse(c, 0.3, 0.33, 0.33, 0.37) + pulse(c, 0.38, 0.41, 0.41, 0.45);
      out[P.eL] += 0.22 * tap; out[P.hdZ] += 0.1 * pulse(c, 0.24, 0.32, 0.5, 0.62); info.lookX += 0.22 * pulse(c, 0.24, 0.32, 0.46, 0.56);
      return 0;
    }
    case 'quip': {
      // From hip to hip, head on one side, and the knife goes round the fingers every couple of seconds.
      const s = Math.sin(time * 2.1), c = (time * 0.42) % 1, f = ease((c - 0.1) / 0.32);
      out[P.spZ] += 0.11 * s; out[P.pelZ] -= 0.05 * s; out[P.hdZ] += 0.17 * Math.sin(time * 1.05 + 0.6); out[P.pelY] += 0.08 * s;
      out[P.flL] += f; out[P.wL] += 0.35 * pulse(c, 0.08, 0.2, 0.34, 0.46); out[P.aLx] += 0.16 * Math.sin(time * 1.05); out[P.aLy] += 0.12 * Math.cos(time * 1.6);
      return Math.max(0, Math.sin(time * 4.2)) * 0.016;
    }
    case 'raze': {
      // Prowls on the spot: the shoulders roll one after the other, the head stays where it is, the talons open and close.
      const s = Math.sin(time * 1.8), k = Math.cos(time * 1.8);
      out[P.chY] += 0.13 * s; out[P.aLx] += 0.16 * s; out[P.aRx] -= 0.16 * s; out[P.eL] -= 0.12 * k; out[P.eR] += 0.12 * k; out[P.py] -= 0.02 * (1 + k) * 0.5;
      info.flexL = 0.3 * Math.sin(time * 2.6); info.flexR = 0.3 * Math.sin(time * 2.6 + 1.4);
      return 0;
    }
    case 'kiln': {
      // The bellows: in, held, and out; what is in him glows with the draught.
      const b = Math.sin(time * RHYTHM.kiln.breath);
      out[P.aLz] += 0.06 * b; out[P.aRz] += 0.06 * b; out[P.hdX] -= 0.05 * b; info.glow += 0.22 * (0.5 + 0.5 * Math.sin(time * RHYTHM.kiln.breath - 0.5));
      return 0;
    }
  }
}

/**
 * Foldwalker stands as still as a painting. Then, every few seconds, he is seen
 * edge-on for a moment and is a hand's breadth from where he was. Returns the metres.
 */
export function flicker(time: number, info: AnimInfo): number {
  const n = Math.floor(time / 5.2), u = time - n * 5.2 - 4.1, k = pulse(u, 0, 0.06, 0.1, 0.17);
  if (k > 0) { info.thin = 1 - 0.92 * k; info.glow = 0.5 * k; info.planted = false; }
  return (n + (u > 0.08 ? 1 : 0)) % 2 ? 0.1 : 0;
}

// ------------------------------------------------------------------ the guests' three moments

export interface Own { intro: Key[]; taunt: Key[]; win: Key[]; /** For a round that is won when the match is not. */ nod: Key[]; d: Dims }

export function buildOwn(who: Guest, d: Dims): Own {
  const S = GUEST_STANCE[who], leg = (d.L1 + d.L2) / 0.83, low = -0.38 * leg;
  const mk: Mk = (o) => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, ...o }, d), stance = makePose(S, d);
  const Relaxed = Hand.Relaxed, Fist = Hand.Fist, Ready = Hand.Ready, Spread = Hand.Spread, Claw = Hand.Claw, Carry = Hand.Carry, Guard = Hand.Guard;
  switch (who) {
    case 'strait': {
      const easy: PoseSpec = { py: -0.015, pelY: -0.5, chY: 0, spX: 0, chX: 0.02, fl: [0.13, 0], fr: [-0.14, 0] };
      const hang = both(0.06, 0.16, 0, 0.32);
      // the wrap goes round the front wrist: one hand holds still, the other circles it
      const wrap: PoseSpec = { ...easy, spX: 0.06, chX: 0.06, aLx: 0.92, aLz: 0.2, aLy: -0.42, eL: 1.42 };
      const over = mk({ ...wrap, aRx: 1.05, aRz: 0.24, aRy: -0.5, eR: 1.62, aRt: 0.4 }), under = mk({ ...wrap, aRx: 0.72, aRz: 0.34, aRy: -0.5, eR: 1.5, aRt: -0.3 });
      const yawn: PoseSpec = { ...easy, spX: -0.12, chX: -0.1, aRx: 0.96, aRz: 0.3, aRy: -0.78, eR: 2.0, aRt: 0.9, aRb: 0.2, aLx: 0.05, aLz: 0.2, aLy: 0, eL: 0.4 };
      const off: PoseSpec = { ...easy, py: -0.02, spX: 0.05, chX: 0.05, aLx: 0.7, aLz: 0.16, aLy: -0.32, eL: 1.2, aLt: 0.5 };
      return {
        intro: [
          { t: 0, p: over, l: Ready, r: Claw, look: 0.05 }, { t: 9, p: under, l: Ready, r: Claw, look: 0.05 }, { t: 18, p: over, r: Claw, look: 0.05 }, { t: 26, p: under, r: Claw, look: 0.05 },
          // pulled tight, tried once in the palm
          { t: 33, p: mk({ ...wrap, aLx: 0.95, eL: 1.3, aLy: -0.3, aRx: 0.42, aRz: 0.55, aRy: -0.1, eR: 1.55 }), l: Carry, r: Fist, look: 0.2 }, { t: 37, p: mk({ ...wrap, aLx: 0.95, eL: 1.35, aLy: -0.42, aRx: 1.0, aRz: 0.26, aRy: -0.52, eR: 1.42 }), hit: true, l: Carry, r: Fist, look: 0.3 },
          // lets a blow that nobody has thrown go past his chin, and answers it; looks along the arm to see whether it is straight
          { t: 47, p: mk({ py: -0.09, px: -0.12, pelY: -0.75, spX: -0.36, chX: -0.12, hdX: -0.05, aLx: 0.5, aLz: 0.3, aLy: -0.25, eL: 1.2, aRx: 0.7, aRz: 0.3, aRy: -0.2, eR: 2.15 }), l: Ready, r: Fist, look: 1, rate: 30 },
          { t: 53, p: mk({ py: -0.09, px: 0.08, pelY: 0.1, chY: 0.4, spX: 0.16, aLx: 0.6, aLz: 0.3, aLy: -0.3, eL: 1.9, aRx: 1.62, aRz: 0.14, aRy: 0.6, eR: 0.06, fl: [0.3, 0], fr: [-0.26, 0.05] }), hit: true, l: Ready, r: Fist, look: 1, rate: 55 },
          { t: 62, p: mk({ py: -0.085, px: 0.07, pelY: 0.1, chY: 0.38, spX: 0.14, hdZ: 0.16, aLx: 0.6, aLz: 0.3, aLy: -0.3, eL: 1.9, aRx: 1.6, aRz: 0.15, aRy: 0.58, eR: 0.1, fl: [0.3, 0], fr: [-0.26, 0.05] }), l: Ready, r: Fist, look: 1 }, { t: 76, p: stance, l: Ready, r: Ready, rate: 24 },
        ],
        // The back of a hand to a long yawn, shaken off; then the hands come up again because they have to.
        taunt: [
          { t: 0, p: stance }, { t: 11, p: mk({ ...yawn, hdX: -0.1 }), l: Relaxed, r: Guard, look: 0.3 }, { t: 25, p: mk({ ...yawn, py: -0.005, spX: -0.17, chX: -0.16, hdX: -0.28, hdZ: 0.1, aLz: 0.34 }), l: Spread, r: Guard, look: 0.05, rate: 16 },
          { t: 33, p: mk({ ...easy, spX: 0.05, hdX: 0.1, hdZ: -0.12, aRx: 0.55, aRz: 0.62, aRy: 0.1, eR: 1.1, aRb: 0.6, aLx: 0.06, aLz: 0.18, aLy: 0, eL: 0.35 }), l: Relaxed, r: Relaxed, look: 0.6, rate: 34 }, { t: 40, p: mk({ ...easy, ...hang, hdZ: 0.12 }), l: Relaxed, r: Relaxed, look: 1 }, { t: 50, p: stance, l: Ready, r: Ready },
        ],
        // Leaves the right hand out where it landed, looks at it, shakes the sting out of the fingers; then both hands go behind his back and he waits, as he has all night. (One foot taps: see `own`.)
        win: [
          { t: 0, p: stance }, { t: 9, p: mk({ py: -0.09, px: 0.08, pelY: 0.1, chY: 0.4, spX: 0.16, aLx: 0.6, aLz: 0.3, aLy: -0.3, eL: 1.9, aRx: 1.55, aRz: 0.14, aRy: 0.6, eR: 0.06, fl: [0.3, 0], fr: [-0.26, 0.05] }), hit: true, l: Ready, r: Fist, look: 0.8, rate: 50 }, { t: 30, p: mk({ py: -0.08, px: 0.06, pelY: 0.05, chY: 0.35, spX: 0.1, hdZ: 0.14, aLx: 0.5, aLz: 0.3, aLy: -0.3, eL: 1.7, aRx: 1.5, aRz: 0.16, aRy: 0.55, eR: 0.12, fl: [0.3, 0], fr: [-0.26, 0.03] }), l: Ready, r: Fist, look: 0.6 },
          { t: 48, p: mk({ ...easy, spX: 0.05, hdX: 0.25, aLx: 0.06, aLz: 0.2, aLy: 0, eL: 0.35, aRx: 0.85, aRz: 0.35, aRy: -0.25, eR: 1.35, aRb: 0.3 }), l: Relaxed, r: Spread, look: 0.05, rate: 20 }, { t: 66, p: mk({ ...easy, spX: 0.03, hdX: 0.2, aLx: 0.06, aLz: 0.2, aLy: 0, eL: 0.35, aRx: 0.7, aRz: 0.45, aRy: 0, eR: 1.2 }), l: Relaxed, r: Relaxed, look: 0.05, rate: 20 },
          { t: 96, p: mk({ ...easy, py: 0, pelY: -0.35, spX: -0.12, chX: -0.16, hdX: -0.08, aLx: -0.8, aLz: 0.24, aLy: -0.95, eL: 0.75, aRx: -0.8, aRz: 0.24, aRy: -0.95, eR: 0.75, fl: [0.15, 0], fr: [-0.1, 0] }), l: Relaxed, r: Relaxed, look: 0.15, rate: 15 },
        ],
        // One nod across the ring, and a turn of the wrap taken in: it is not over yet.
        nod: [
          { t: 0, p: stance }, { t: 16, p: mk({ ...easy, ...hang }), l: Relaxed, r: Relaxed, look: 0.9, rate: 18 }, { t: 28, p: mk({ ...easy, ...hang, py: -0.03, spX: 0.1, chX: 0.1, hdX: 0.4 }), look: 0.2, rate: 18 }, { t: 42, p: mk({ ...easy, ...hang }), look: 0.7, rate: 18 },
          { t: 60, p: mk({ ...off, aRx: 0.7, aRz: 0.28, aRy: -0.6, eR: 1.3, aRt: 0.3 }), l: Guard, r: Claw, look: 0.12, rate: 18 }, { t: 78, p: mk({ ...off, aRx: 0.35, aRz: 0.65, aRy: -0.1, eR: 1.1, aRt: 0.3 }), l: Guard, r: Claw, look: 0.12, rate: 18 }, { t: 96, p: mk({ ...off, aRx: 0.7, aRz: 0.28, aRy: -0.58, eR: 1.3, aRt: 0.3 }), l: Guard, r: Fist, look: 0.12, rate: 14 },
        ], d,
      };
    }
    case 'quip': {
      const stroll: PoseSpec = { py: -0.03, pelY: -0.1, chY: 0, spX: -0.1, chX: -0.04, roll: 0, fl: [0.12, 0], fr: [-0.12, 0] };
      const wave: PoseSpec = { ...stroll, aLx: 0.35, aLz: 1.25, aLy: 0.1, eL: 0.7, flL: 1, aRx: 0.9, aRz: 1.5, aRy: 0.1, eR: 1.25, flR: 1 };
      const bow: PoseSpec = { py: -0.13, px: -0.04, pelY: -0.2, chY: 0.05, spX: 0.72, chX: 0.22, roll: 0, spZ: 0, hdX: 0.2, aLx: 0.75, aLz: 0.22, aLy: -0.72, eL: 1.45, flL: 0, aRx: -0.55, aRz: 1.05, aRy: 0, eR: 0.3, flR: 1, fl: [0.3, 0], fr: [-0.2, 0.02] };
      const hipL: PoseSpec = { py: -0.07, pelY: -0.15, chY: 0.05, spX: 0.02, roll: 0.07, spZ: -0.2, fl: [0.16, 0], fr: [-0.17, 0.03] }, hipR: PoseSpec = { ...hipL, roll: -0.07, spZ: 0.2, fl: [0.16, 0.03], fr: [-0.17, 0] };
      const chatter: PoseSpec = { aLx: 0.85, aLz: 0.65, aLy: 0.1, eL: 1.45, flL: 1, aRx: 0.85, aRz: 0.65, aRy: 0.1, eR: 1.45, flR: 1 };
      return {
        intro: [
          // strolls in waving to the people who have not come to see them, notices the rival, bows much too low
          { t: 0, p: mk(wave), look: 0.0 }, { t: 12, p: mk({ ...wave, aRz: 1.75, eR: 0.75, spZ: 0.08, hdY: -0.8, hdZ: -0.15 }), look: 0.0 }, { t: 24, p: mk({ ...wave, aRz: 1.5, eR: 1.3, spZ: -0.06, hdY: -0.6 }), look: 0.0 },
          { t: 31, p: mk({ ...stroll, py: -0.02, spX: -0.16, chX: -0.06, ...both(0.7, 0.95, 0.1, 1.3), flL: 1, flR: 1 }), look: 1, rate: 45 },
          { t: 43, p: mk(bow), look: 0.2 }, { t: 51, p: mk({ ...bow, spX: 0.78, hdX: -0.35, hdZ: 0.25, flR: 2 }), look: 0.5 }, { t: 63, p: mk({ py: -0.03, flL: 2, flR: 2, spX: -0.12 }), look: 1, rate: 34 }, { t: 74, p: mk({ flL: 3, flR: 2, aLt: 0 }) },
        ],
        // Both knives yap at the rival like a pair of puppets, the hips going the other way; then one of them points.
        taunt: [
          { t: 0, p: stance }, { t: 8, p: mk({ ...hipL, ...chatter, hdZ: 0.24 }), look: 0.8, rate: 40 }, { t: 14, p: mk({ ...hipR, ...chatter, aLx: 1.05, eL: 1.75, aRx: 0.7, eR: 1.2, hdZ: -0.24 }), look: 0.8, rate: 40 }, { t: 20, p: mk({ ...hipL, ...chatter, aLx: 0.7, eL: 1.2, aRx: 1.05, eR: 1.75, hdZ: 0.24 }), look: 0.8, rate: 40 },
          { t: 26, p: mk({ ...hipR, ...chatter, aLx: 1.05, eL: 1.75, aRx: 0.7, eR: 1.2, hdZ: -0.24 }), look: 0.8, rate: 40 }, { t: 33, p: mk({ py: -0.09, px: 0.07, pelY: -0.55, spX: 0.16, spZ: 0, roll: 0, aLx: 1.5, aLz: 0.12, aLy: 0.45, eL: 0.12, flL: 1, aRx: -0.3, aRz: 0.8, aRy: -0.35, eR: 1.5, hdZ: 0.2, fl: [0.32, 0], fr: [-0.16, 0.04] }), hit: true, look: 1 },
          { t: 41, p: mk({ py: -0.09, px: 0.07, pelY: -0.55, spX: 0.14, spZ: 0, roll: 0, aLx: 1.45, aLz: 0.14, aLy: 0.42, eL: 0.2, flL: 1, hdZ: -0.2, fl: [0.32, 0], fr: [-0.16, 0.04] }), look: 1 }, { t: 50, p: mk({ flL: 2 }) },
        ],
        // One bow to the left, one to the right, one for luck; then ankles crossed, leaning on nothing at all, a knife going round overhead.
        win: [
          { t: 0, p: stance }, { t: 14, p: mk({ ...stroll, spX: -0.12, ...both(0.4, 1.4, 0, 0.35), flL: 1, flR: 1 }), look: 0.2, rate: 34 }, { t: 26, p: mk({ ...bow, pelY: 0.35, chY: 0.3 }), look: 0 }, { t: 38, p: mk({ ...stroll, spX: -0.12, ...both(0.4, 1.4, 0, 0.35), flL: 1, flR: 1 }), look: 0.2, rate: 34 },
          { t: 50, p: mk({ ...bow, pelY: -0.75, chY: -0.3 }), look: 0 }, { t: 62, p: mk({ ...stroll, spX: -0.16, hdX: -0.2, ...both(0.5, 1.7, 0, 0.3), flL: 1, flR: 1 }), look: 0.1, rate: 34 }, { t: 74, p: mk({ ...bow, pelY: -0.2 }), look: 0, rate: 34 },
          { t: 98, p: mk({ py: -0.03, px: 0, pelY: -0.35, chY: 0.05, spX: -0.08, chX: -0.02, roll: 0.09, spZ: -0.24, hdZ: 0.22, aLx: -0.3, aLz: 0.8, aLy: -0.4, eL: 1.55, flL: 0, aRx: 2.35, aRz: 0.45, aRy: 0.1, eR: 0.75, flR: 1, fl: [-0.09, 0], fr: [0.1, 0], fL: 0.3, tLz: -0.12, tRz: -0.12 }), look: 0.35, rate: 18 },
        ],
        // A knife pointed at the one on the floor, a look round for witnesses, and the largest shrug in the city.
        nod: [
          { t: 0, p: stance }, { t: 10, p: mk({ py: -0.06, pelY: -0.45, spX: 0.12, aLx: 1.2, aLz: 0.2, aLy: 0.3, eL: 0.15, flL: 1, hdZ: 0.15 }), hit: true, look: 0.8, rate: 34 }, { t: 26, p: mk({ py: -0.06, pelY: -0.4, spX: 0.1, aLx: 1.15, aLz: 0.22, aLy: 0.3, eL: 0.2, flL: 1, hdY: -0.9, hdZ: -0.12 }), look: 0, rate: 26 },
          { t: 44, p: mk({ ...stroll, pelY: -0.3, spX: -0.1, ...both(0.3, 0.42, 0.65, 1.25), aLt: -1.1, aRt: -1.1, cLz: 0.3, cRz: 0.3, flL: 1, flR: 1, hdZ: 0.26 }), look: 0.1, rate: 30 }, { t: 62, p: mk({ ...stroll, pelY: -0.3, spX: -0.1, ...both(0.3, 0.42, 0.65, 1.25), aLt: -1.1, aRt: -1.1, cLz: 0.26, cRz: 0.26, flL: 1, flR: 1, hdZ: -0.22 }), look: 0.1 },
          { t: 84, p: mk({ ...hipL, aLx: -0.3, aLz: 0.8, aLy: -0.4, eL: 1.55, flL: 0, aRx: 0.1, aRz: 0.35, aRy: 0, eR: 0.5, flR: 1, hdZ: 0.18 }), look: 0.4, rate: 18 },
        ], d,
      };
    }
    case 'raze': {
      const stalk: PoseSpec = { py: -0.33, pelY: -0.15, chY: 0, spX: 0.78, chX: 0.2, hdX: -0.6, aLx: 0.95, aLz: 0.55, aLy: 0.1, eL: 0.35, aRx: 0.8, aRz: 0.6, aRy: 0.1, eR: 0.4, fl: [0.34, 0], fr: [-0.34, 0.03] };
      const rear: PoseSpec = { py: -0.1, pelY: -0.2, chY: 0, spX: 0.02, chX: -0.04, ...both(-0.1, 0.85, 0, 0.8), fl: [0.3, 0], fr: [-0.3, 0] };
      const line: PoseSpec = { py: low * 1.02, px: 0.06, pelY: -0.1, chY: 0.1, spX: 0.72, chX: 0.16, hdX: -0.45, aLx: 0.2, aLz: 0.8, aLy: 0.1, eL: 1.0, fl: [0.32, 0], fr: [-0.32, 0.05] };
      // on his haunches, forearms over his knees, talons hanging clear in front
      const haunch: PoseSpec = { py: -0.49 * leg, px: -0.06, pelY: -0.15, chY: 0, spX: 0.62, chX: 0.16, hdX: -0.45, ...both(0.95, 0.5, 0, 0.55), tLz: 0.42, tRz: 0.42, fl: [0.16, 0], fr: [-0.14, 0.05] };
      return {
        intro: [
          // comes in bent double, talons a finger's breadth off the floor; stops, shakes himself, and sinks into his guard
          { t: 0, p: mk({ ...stalk, chY: 0.2 }), l: Spread, r: Spread, look: 1 }, { t: 12, p: mk({ ...stalk, chY: -0.22, aLx: 0.75, aRx: 1.0 }), l: Spread, r: Spread, look: 1 }, { t: 24, p: mk({ ...stalk, chY: 0.2, aLx: 1.0, aRx: 0.75 }), l: Spread, r: Spread, look: 1 }, { t: 34, p: mk({ ...stalk, py: -0.36, chY: 0 }), l: Fist, r: Fist, look: 1 },
          { t: 43, p: mk(rear), l: Fist, r: Fist, look: 0.6, rate: 40 }, { t: 56, p: mk({ ...rear, py: -0.12, spX: 0.1 }), l: Spread, r: Spread, look: 0.5, rate: 60 }, { t: 74, p: stance, l: Claw, r: Claw, rate: 26 },
        ],
        // Draws a line on the floor between them with one talon, looks up from it, head on one side.
        taunt: [
          { t: 0, p: stance }, { t: 11, p: mk({ ...line, chY: 0.35, aRx: 0.95, aRz: 0.2, aRy: -0.35, eR: 0.3 }), l: Claw, r: Spread, look: 0.2 }, { t: 17, p: mk({ ...line, chY: 0.3, aRx: 0.95, aRz: 0.2, aRy: -0.3, eR: 0.22 }), r: Spread, look: 0.2 }, { t: 29, p: mk({ ...line, chY: -0.35, aRx: 0.95, aRz: 0.55, aRy: 0.4, eR: 0.15 }), hit: true, r: Spread, look: 0.2 },
          { t: 35, p: mk({ ...line, chY: -0.3, aRx: 0.6, aRz: 0.85, aRy: 0.2, eR: 0.9, hdZ: 0.3 }), r: Claw, look: 1 }, { t: 41, p: mk({ ...line, chY: -0.25, aRx: 0.6, aRz: 0.85, aRy: 0.2, eR: 1.0, hdZ: 0.34 }), r: Fist, look: 1 }, { t: 50, p: stance, l: Claw, r: Claw },
        ],
        // Turns once on the spot, looking for somebody else to fight; there is nobody, so he squats down and waits.
        win: [
          { t: 0, p: stance }, { t: 16, p: mk({ ...stalk, py: -0.3, chY: 0.35, hdZ: 0.1 }), l: Fist, r: Fist, look: 0.1 }, { t: 34, p: mk({ ...stalk, py: -0.3, chY: -0.4, hdZ: -0.1 }), l: Spread, r: Spread, look: 0.1 }, { t: 52, p: mk({ ...rear, spX: -0.06, chX: -0.08, hdX: -0.2, ...both(-0.2, 1.0, 0, 0.7) }), l: Fist, r: Fist, look: 0.1 },
          { t: 66, p: mk({ ...rear, spX: 0, chX: 0.04, ...both(-0.1, 0.8, 0, 0.6) }), l: Claw, r: Claw, look: 0.2 }, { t: 94, p: mk(haunch), l: Relaxed, r: Relaxed, look: 0, rate: 15 },
        ],
        // Draws the talons of one hand down across those of the other, as one hones a knife; and stays low.
        nod: [
          { t: 0, p: stance }, { t: 16, p: mk({ ...stalk, py: -0.2, spX: 0.3, hdX: -0.2, aLx: 1.2, aLz: 0.2, aLy: -0.3, eL: 1.0, aRx: 1.7, aRz: 0.2, aRy: -0.35, eR: 0.95 }), l: Spread, r: Spread, look: 0.2, rate: 24 }, { t: 26, p: mk({ ...stalk, py: -0.24, spX: 0.36, hdX: -0.25, aLx: 1.35, aLz: 0.25, aLy: -0.2, eL: 1.0, aRx: 0.45, aRz: 0.75, aRy: 0.1, eR: 0.4 }), hit: true, l: Spread, r: Spread, look: 0.2, rate: 45 },
          { t: 44, p: mk({ ...stalk, py: -0.2, spX: 0.3, hdX: -0.2, aLx: 1.7, aLz: 0.2, aLy: -0.35, eL: 0.95, aRx: 1.2, aRz: 0.2, aRy: -0.3, eR: 1.0 }), l: Spread, r: Spread, look: 0.2, rate: 24 }, { t: 54, p: mk({ ...stalk, py: -0.24, spX: 0.36, hdX: -0.25, aLx: 0.45, aLz: 0.75, aLy: 0.1, eL: 0.4, aRx: 1.35, aRz: 0.25, aRy: -0.2, eR: 1.0 }), hit: true, l: Spread, r: Spread, look: 0.2, rate: 45 },
          { t: 78, p: mk({ py: -0.2, spX: 0.36, hdZ: 0.16, ...both(0.4, 0.8, 0.1, 0.8) }), l: Claw, r: Claw, look: 0.6, rate: 16 },
        ], d,
      };
    }
    case 'kiln': {
      const trudge: PoseSpec = { py: -0.06, pelY: -0.2, chY: 0, spX: 0.24, chX: 0.16, hdX: 0.25, ...both(0.12, 0.26, 0, 0.35), fl: [0.18, 0], fr: [-0.18, 0] };
      const full: PoseSpec = { py: -0.045, pelY: -0.3, chY: 0, spX: -0.1, chX: -0.16, hdX: -0.15, ...both(0.0, 0.52, 0, 0.55), cLz: 0.2, cRz: 0.2, fl: [0.27, 0], fr: [-0.27, 0] };
      const irons = both(0.85, 0.12, -0.5, 1.15);
      const empty: PoseSpec = { py: -0.12, pelY: -0.35, chY: 0, spX: 0.36, chX: 0.22, hdX: 0.1, ...both(0.35, 0.34, 0, 0.5), fl: [0.28, 0], fr: [-0.28, 0] };
      const offer: PoseSpec = { py: -0.06, pelY: -0.25, chY: 0, spX: -0.1, chX: -0.14, ...both(0.25, 0.95, 0.1, 0.5), aLt: -1.1, aRt: -1.1, fl: [0.28, 0], fr: [-0.28, 0] };
      const palm: PoseSpec = { py: -0.04, pelY: -0.35, chY: 0.05, spX: 0.05, chX: 0.06, aLx: 0.06, aLz: 0.3, aLy: 0, eL: 0.3, aRx: 0.66, aRz: 0.22, aRy: -0.42, eR: 1.5, aRt: -1.4, fl: [0.23, 0], fr: [-0.23, 0] };
      return {
        intro: [
          // two heavy steps, head down, wrists together as if the irons still held them (the walking is in `own`); they do not: he opens like a furnace door, and the head comes up last
          { t: 0, p: mk({ ...trudge, ...irons, spZ: 0.08 }), l: Fist, r: Fist, look: 0 }, { t: 17, p: mk({ ...trudge, ...irons, spZ: -0.08 }), l: Fist, r: Fist, look: 0 }, { t: 34, p: mk({ ...trudge, ...irons, spX: 0.34, aLx: 1.0, aRx: 1.0 }), l: Fist, r: Fist, look: 0 },
          { t: 42, p: mk({ ...full, spX: -0.18, chX: -0.2, hdX: -0.25, ...both(0.35, 1.25, 0.2, 0.45) }), hit: true, l: Fist, r: Fist, look: 0.1, rate: 40 }, { t: 56, p: mk({ ...full, spX: -0.16, chX: -0.2, hdX: -0.2, ...both(0.3, 1.15, 0.2, 0.5) }), l: Spread, r: Spread, look: 0.2, rate: 18 }, { t: 76, p: stance, l: Relaxed, r: Relaxed, look: 0.9, rate: 20 },
        ],
        // Opens his arms and offers the whole of his chest. Waits. Nobody? The arms come down again.
        taunt: [
          { t: 0, p: stance }, { t: 13, p: mk(offer), l: Spread, r: Spread, look: 0.7 }, { t: 24, p: mk({ ...offer, py: -0.05, spX: -0.15, chX: -0.18, hdZ: 0.16, ...both(0.25, 1.05, 0.1, 0.4), aLt: -1.1, aRt: -1.1 }), l: Spread, r: Spread, look: 0.7, rate: 16 },
          { t: 33, p: mk({ ...offer, spX: -0.12, hdZ: -0.12 }), l: Carry, r: Carry, look: 0.8, rate: 18 }, { t: 41, p: mk({ py: -0.06, spX: 0.12, chX: 0.1, ...both(0.2, 0.42, 0, 0.6) }), l: Relaxed, r: Relaxed, look: 0.8 }, { t: 50, p: stance, l: Relaxed, r: Relaxed },
        ],
        // Throws his arms and his head back and lets the heat out at the top, like a chimney; then holds a hand up before his eyes and watches the cracks in it cool; closes it; opens it again to see.
        win: [
          { t: 0, p: stance }, { t: 22, p: mk(empty), l: Relaxed, r: Relaxed, look: 0.3, rate: 14 }, { t: 46, p: mk({ ...full, spX: -0.2, chX: -0.22, hdX: -0.45, ...both(0.15, 0.95, 0.1, 0.45) }), l: Spread, r: Spread, look: 0, rate: 13 }, { t: 56, p: mk({ ...full, spX: -0.2, chX: -0.22, hdX: -0.45, ...both(0.15, 0.95, 0.1, 0.45) }), l: Spread, r: Spread, look: 0, rate: 13 }, { t: 82, p: mk(palm), l: Relaxed, r: Carry, look: 0, rate: 12 },
          { t: 106, p: mk({ ...palm, hdX: 0.28, hdZ: 0.1 }), l: Relaxed, r: Carry, look: 0, rate: 12 },
        ],
        // Claps the dust off his hands, twice, slowly, like a man who has set down something heavy.
        nod: [
          { t: 0, p: stance }, { t: 20, p: mk({ ...full, spX: 0.04, chX: 0.04, ...both(0.95, 0.5, 0, 0.95) }), l: Guard, r: Guard, look: 0.1, rate: 18 }, { t: 28, p: mk({ ...full, spX: 0.1, chX: 0.08, hdX: 0.12, ...both(0.95, 0.12, -0.45, 1.0) }), hit: true, l: Guard, r: Guard, look: 0.1, rate: 40 }, { t: 44, p: mk({ ...full, spX: 0.04, chX: 0.04, ...both(0.95, 0.42, 0, 0.95) }), l: Guard, r: Guard, look: 0.1, rate: 18 },
          { t: 52, p: mk({ ...full, spX: 0.1, chX: 0.08, hdX: 0.12, ...both(0.95, 0.12, -0.45, 1.0) }), hit: true, l: Guard, r: Guard, look: 0.1, rate: 40 }, { t: 80, p: mk({ ...full, spX: -0.06, chX: -0.08 }), l: Relaxed, r: Relaxed, look: 0.5, rate: 13 },
        ], d,
      };
    }
  }
}

/**
 * Legs for a body that comes in from `D` metres away: `u` 0…1 of the way, in so many
 * steps. The foot on the floor stays where it was set down. `w` = how much of the
 * walk is left in them.
 */
function march(out: Pose, d: Dims, D: number, u: number, steps: number, lift: number, w: number, info: AnimInfo) {
  if (w <= 0) return;
  const s = D / steps, was = [out[P.tLx], out[P.kL], out[P.fL], out[P.tRx], out[P.kR], out[P.fR]], at = [P.tLx, P.kL, P.fL, P.tRx, P.kR, P.fR];
  for (const i of [0, 1] as const) {
    const p = (u * steps + i) % 2, q = p - 1;
    legIK(out, i, out[P.px] + (p < 1 ? s * (0.5 - p) : s * (ease(q) - 0.5)), p < 1 ? 0 : lift * Math.sin(q * Math.PI), d);
  }
  for (let k = 0; k < 6; k++) out[at[k]] = was[k] + (out[at[k]] - was[k]) * w;
  info.planted = false; info.rate = Math.max(info.rate, 38);
}

/** Play one of a guest's moments; `t` in ticks, `time` in seconds for whatever goes on in the last pose. */
export function own(out: Pose, who: Guest, o: Own, what: 'intro' | 'taunt' | 'win', t: number, time: number, info: AnimInfo & Occasion) {
  if (what === 'win' && info.small) {
    play(out, o.nod, t, info);
    info.life = 0.4; out[P.yaw] -= 0.45 * ease((t - 10) / 40); out[P.chX] -= 0.02 * RHYTHM[who].deep * Math.sin(time * RHYTHM[who].breath);
    if (who === 'raze') info.glow = 0.7 * (pulse(t, 16, 22, 26, 40) + pulse(t, 44, 50, 54, 72));
    if (who === 'kiln') info.glow = 0.6 * (pulse(t, 26, 28, 30, 44) + pulse(t, 50, 52, 54, 74));
    return;
  }
  play(out, o[what], t, info);
  info.life = what === 'taunt' ? 0.5 : 0.4;
  if (what === 'win') {
    // the last pose is given to the audience
    if (who !== 'quip') out[P.yaw] -= 0.6 * ease((t - 74) / 40); else out[P.yaw] -= 0.7 * ease((t - 82) / 26);
    out[P.chX] -= 0.02 * RHYTHM[who].deep * Math.sin(time * RHYTHM[who].breath);
  }
  const hold = what === 'win' ? ease((t - 100) / 20) : 0;
  switch (who) {
    case 'strait':
      if (what === 'intro' && t < 28) { const w = t * 0.36; out[P.aRx] += 0.1 * Math.sin(w); out[P.wR] += 0.3 * Math.cos(w); }
      if (what === 'win' && t > 46 && t < 66) { const w = pulse(t, 46, 50, 58, 66); out[P.wR] += 0.55 * w * Math.sin(t * 1.5); out[P.aRt] += 0.3 * w * Math.sin(t * 1.5 + 1); } // that stung
      if (hold > 0) { // two taps of the front foot, a pause; up and down on his heels in between
        const u = (time * 0.4) % 1, tap = pulse(u, 0.1, 0.15, 0.16, 0.21) + pulse(u, 0.26, 0.31, 0.32, 0.37);
        out[P.fL] -= 0.32 * tap * hold; out[P.hdZ] += 0.07 * Math.sin(time * 0.8) * hold; out[P.spX] += 0.02 * Math.sin(time * 1.3) * hold;
      }
      break;
    case 'quip':
      if (what === 'intro') { const u = ease(t / 34) * 0.6 + clamp01(t / 34) * 0.4; march(out, o.d, 1.15, u, 3, 0.1, 1 - ease((t - 31) / 6), info); out[P.px] -= 1.15 * (1 - u); if (t < 30) { out[P.py] += 0.02 * Math.abs(Math.sin(t * 0.3)); out[P.aRy] += 0.2 * Math.sin(t * 0.5); } }
      if (hold > 0) { const c = (time * 0.55) % 1; out[P.flR] += 2 * ease(c / 0.6) * (hold >= 1 ? 1 : 0); out[P.wR] += 0.3 * Math.sin(time * 3.4) * hold; out[P.hdZ] += 0.12 * Math.sin(time * 1.3) * hold; out[P.spZ] += 0.03 * Math.sin(time * 1.3 + 1) * hold; }
      break;
    case 'raze':
      if (what === 'intro') {
        const u = ease(t / 36) * 0.5 + clamp01(t / 36) * 0.5; march(out, o.d, 1.35, u, 3, 0.09, 1 - ease((t - 33) / 7), info);
        out[P.px] -= 1.35 * (1 - u);
        const shake = pulse(t, 42, 45, 52, 60); // like a wet dog: from the head down
        out[P.hdZ] += 0.34 * shake * Math.sin(t * 1.25); out[P.chY] += 0.26 * shake * Math.sin(t * 1.25 - 0.9); out[P.spZ] += 0.1 * shake * Math.sin(t * 1.25 - 1.6);
        info.glow = 0.9 * pulse(t, 38, 44, 50, 66);
      }
      if (what === 'taunt') info.glow = 0.9 * pulse(t, 17, 24, 30, 42);
      if (what === 'win') { if (t < 60) out[P.yaw] -= TAU * ease((t - 8) / 44); const s = Math.sin(time * 0.7); out[P.hdY] += (0.55 * Math.sign(s) * ease(Math.abs(s) * 2.4)) * hold; out[P.hdZ] += 0.1 * Math.sin(time * 0.7 + 0.8) * hold; info.flexL = 0.3 * Math.sin(time * 2) * hold; info.flexR = 0.3 * Math.sin(time * 2 + 1.3) * hold; }
      break;
    case 'kiln':
      if (what === 'intro') {
        const u = ease(t / 15) * 0.5 + ease((t - 17) / 15) * 0.5; march(out, o.d, 1.05, u, 2, 0.12, 1 - ease((t - 32) / 6), info);
        out[P.px] -= 1.05 * (1 - u);
        out[P.py] -= 0.05 * (pulse(t, 11, 15, 16, 22) + pulse(t, 28, 32, 33, 39)); // every step goes down through him
        info.glow = 1.9 * pulse(t, 36, 42, 54, 76);
      }
      if (what === 'taunt') info.glow = 1.1 * pulse(t, 6, 20, 32, 46);
      if (what === 'win') {
        info.glow = 1.8 * pulse(t, 24, 46, 62, 124) + 0.2 * hold * (0.5 + 0.5 * Math.sin(time * 1.05));
        if (hold > 0) { const c = (time * 0.17) % 1; info.handR = c > 0.35 && c < 0.7 ? Hand.Fist : Hand.Carry; info.handRate = 3; out[P.aRt] += 0.3 * hold * Math.sin(time * 0.9); }
      }
  }
}

// ------------------------------------------------------------------ beaten

export interface Defeat {
  /** From their feet to where they stay, on ticks. */
  fall: Key[];
  /** How the limbs come to rest when a blow has laid them on their back; and how much further from the floor a thick body lies than a slim one (m). */
  lie: Pose; thick: number;
}

/** Fields the lying body keeps from the way it fell: the place and the turn of the hips. */
const HIPS_LAST = P.roll;

export function buildDefeat(who: FinaleKey, S: PoseSpec, d: Dims): Defeat {
  const leg = (d.L1 + d.L2) / 0.83, none: PoseSpec = { aLt: 0, aRt: 0, aLb: 0, aRb: 0, grL: 0, spW: 0, slide: 0, flL: 0, flR: 0 };
  /** On their feet. */
  const up: Mk = (o) => makePose({ ...S, ...none, ...o }, d);
  /** On the floor, or on the way to it: nothing of the stance is left. */
  const at: Mk = (o) => makePose({ ...none, pelY: 0, spX: 0.05, tLz: 0.1, tRz: 0.1, aLz: 0.2, aRz: 0.2, spP: 1.45, ...o }, d);
  /** Height of the hips (as `py`) with the knees on the floor and the thighs `a` off the upright; and that many metres off the floor. */
  const knees = (a: number) => d.L1 * Math.cos(a) + 0.07 - d.hipY, off = (h: number) => h - d.hipY;
  /** Both knees down, shins flat behind them. */
  const kneel = (a: number, o: PoseSpec = {}): PoseSpec => ({ py: knees(a), px: -d.L1 * Math.sin(a) + 0.04, tLx: a, kL: Math.PI / 2 + a, fL: 1.15, tRx: a - 0.06, kR: Math.PI / 2 + a - 0.06, fR: 1.15, ...o });
  const back: PoseSpec = { tumble: -Math.PI / 2, px: -0.42, py: off(0.12), spX: 0.04, hdX: 0.2 };
  /** On the right side, the front towards us. */
  const side: PoseSpec = { tumble: 0, yaw: -Math.PI / 2, roll: Math.PI / 2, py: off(0.15), px: -0.35 };
  const front: PoseSpec = { tumble: Math.PI / 2, py: off(0.13), px: -0.55, spX: -0.04, hdX: -0.1, tLx: -0.02, kL: 0.08, fL: 1.2, tRx: 0, kR: 0.12, fR: 1.2 };
  const Relaxed = Hand.Relaxed, Fist = Hand.Fist, Spread = Hand.Spread, Claw = Hand.Claw, Brace = Hand.Brace, Carry = Hand.Carry;
  const R = { l: Relaxed, r: Relaxed, look: 0 } as const, D = { ...R, air: true } as const;
  switch (who) {
    // Will not go. Stands and rocks; one knee; both; and then the whole of him, face down, like a wall that has been undermined.
    case 'ironroot': return { thick: 0.09,
      fall: [
        { t: 0, p: up({ px: -0.08, spX: -0.14, chX: -0.08, hdX: -0.2, ...both(0.3, 0.6, 0, 0.6) }), l: Claw, r: Claw, look: 0 }, { t: 14, p: up({ py: -0.16, px: 0.02, spX: 0.36, chX: 0.16, hdX: 0.4, ...both(0.3, 0.36, 0, 0.5) }), ...R, rate: 14 },
        { t: 28, p: at({ py: -0.43 * leg, spX: 0.42, chX: 0.16, hdX: 0.4, fl: [0.3, 0], tRx: -0.05, kR: 1.6, fR: 1.0, aLx: 0.85, aLz: 0.3, eL: 0.7, aRx: 0.55, aRz: 0.25, eR: 0.15 }), l: Fist, r: Fist, look: 0, air: true, rate: 30 }, { t: 40, p: at({ ...kneel(0.2), spX: 0.35, chX: 0.2, hdX: 0.5, ...both(0.4, 0.3, 0, 0.4) }), ...D, rate: 18 },
        { t: 56, p: at({ ...front, px: -0.8, py: off(0.27), hdX: 0, hdY: 0.8, aLx: 2.75, aLz: 0.35, eL: 0.35, aRx: 0.25, aRz: 0.5, eR: 0.3, tLz: 0.18, tRz: 0.18 }), ...D, hit: true }, { t: 70, p: at({ ...front, px: -0.8, py: off(0.22), hdX: 0, hdY: 0.9, aLx: 2.8, aLz: 0.4, eL: 0.3, aRx: 0.2, aRz: 0.5, eR: 0.25, tLz: 0.2, tRz: 0.2 }), ...D, rate: 22 },
      ],
      lie: at({ spX: 0.02, hdX: 0.15, hdY: 0.5, aLx: 0, aLz: 1.35, eL: 0.2, aRx: 0.05, aRz: 0.8, eR: 0.2, tLx: 0.08, kL: 0.12, tLz: 0.28, fL: 0.4, tRx: 0.05, kR: 0.1, tRz: 0.28, fR: 0.4 }) };
    // Goes down the way she was taught to: one knee, blades laid down at her sides, head bowed; only then does she tip over.
    case 'zephyra': return { thick: 0,
      fall: [
        { t: 0, p: up({ px: -0.1, spX: 0.1, chX: 0.12, hdX: 0.2, ...both(0.2, 0.5, 0, 0.5) }), look: 0 }, { t: 14, p: at({ py: -0.45 * leg, spX: 0.24, chX: 0.1, hdX: 0.1, fl: [0.26, 0], tRx: -0.05, kR: 1.6, fR: 1.0, aLx: 0.5, aLz: 0.3, eL: 0.9, aRx: -0.1, aRz: 0.45, eR: 0.3 }), look: 0.3, air: true, rate: 22 },
        { t: 28, p: at({ ...kneel(0.95), spX: 0.2, chX: 0.12, hdX: 0.55, ...both(0.35, 0.28, -0.1, 0.35) }), look: 0, air: true, rate: 20 }, { t: 42, p: at({ ...kneel(0.95), spX: 0.28, chX: 0.16, hdX: 0.65, ...both(0.3, 0.26, -0.1, 0.3) }), look: 0, air: true, rate: 14 },
        { t: 62, p: at({ ...side, spX: 0.25, chX: 0.12, hdX: 0.3, hdZ: 0.2, tLx: 0.95, tLz: -0.24, kL: 1.5, fL: 0.6, tRx: 0.6, tRz: 0, kR: 1.2, fR: 0.7, aLx: 0.75, aLz: 0, eL: 0.6, aRx: 1.6, aRz: 0, eR: 0.5 }), look: 0, air: true, rate: 24 },
      ],
      lie: at({ spX: 0.06, hdX: 0.25, hdY: -0.5, aLx: 0.08, aLz: 0.3, eL: 0.2, aRx: 0.05, aRz: 0.85, eR: 0.2, tLx: 0.12, kL: 0.2, tLz: 0.02, fL: 0.7, tRx: 0.55, kR: 1.1, tRz: 0.3, fR: 0.7 }) };
    // The light goes out of her: up on her toes for a moment as if she would fly, and then down backwards, slowly, one arm coming to rest over her brow.
    case 'helia': return { thick: 0,
      fall: [
        { t: 0, p: up({ px: -0.06, spX: -0.12, hdX: -0.2, ...both(0.2, 0.6, 0, 0.5) }), l: Spread, r: Spread, look: 0 }, { t: 14, p: up({ py: 0, spX: -0.24, chX: -0.16, hdX: -0.45, ...both(-0.15, 0.7, 0, 0.35), fl: undefined, fr: undefined, tLx: 0.15, kL: 0.35, fL: 0.9, tRx: -0.1, kR: 0.3, fR: 0.9 }), up: 0.12, ...D, rate: 16 },
        { t: 30, p: at({ tumble: -0.7, px: -0.2, py: -0.35, spX: -0.12, chX: -0.1, hdX: -0.4, ...both(0.5, 1.0, 0, 0.35), tLx: 0.5, kL: 1.0, fL: 0.9, tRx: 0.15, kR: 0.7, fR: 0.9 }), up: 0.1, ...D, rate: 18 },
        { t: 50, p: at({ ...back, tLx: 0.75, kL: 1.45, tLz: 0.05, fL: 0.6, tRx: 0.05, kR: 0.1, fR: 0.7, aLx: 0.1, aLz: 1.2, eL: 0.35, aRx: 1.3, aRz: 0.7, eR: 1.3 }), ...D, rate: 18 }, { t: 72, p: at({ ...back, hdY: 0.45, tLx: 0.7, kL: 1.4, tLz: 0.0, fL: 0.6, tRx: 0.05, kR: 0.1, fR: 0.7, aLx: 0.1, aLz: 1.3, eL: 0.35, aRx: 2.1, aRz: 0.5, aRy: -0.3, eR: 2.0 }), ...D, rate: 12 },
      ],
      lie: at({ spX: 0.02, hdX: 0.1, hdY: 0.45, aLx: 0.1, aLz: 1.3, eL: 0.35, aRx: 2.1, aRz: 0.5, aRy: -0.3, eR: 2.0, tLx: 0.7, kL: 1.4, tLz: 0, fL: 0.6, tRx: 0.05, kR: 0.1, fR: 0.7 }) };
    // The spear is set on the floor and holds; he slides down it to his knees, forehead to the shaft, and does not lie down.
    case 'foldwalker': {
      const shaft: PoseSpec = { spP: 1.5, spW: 0, slide: 0 };
      return { thick: 0,
        fall: [
          { t: 0, p: up({ ...shaft, px: -0.08, spX: 0.05, aRx: 1.15, aRz: 0.35, eR: 0.8, aLx: 0.3, aLz: 0.6, eL: 0.5 }), l: Spread, look: 0 }, { t: 12, p: up({ ...shaft, py: -0.12, px: -0.04, spX: 0.28, chX: 0.1, hdX: 0.3, aRx: 1.4, aRz: 0.3, eR: 0.7, grL: 1, grD: 0.24 }), l: Hand.Grip, look: 0, rate: 18 },
          { t: 30, p: at({ ...shaft, py: -0.43 * leg, spX: 0.24, chX: 0.1, hdX: 0.3, fl: [0.26, 0], tRx: -0.05, kR: 1.6, fR: 1.0, aRx: 1.55, aRz: 0.25, eR: 0.75, aLx: 0.6, aLz: 0.3, eL: 0.6 }), l: Relaxed, look: 0, air: true, rate: 20 },
          { t: 52, p: at({ ...shaft, ...kneel(0.75), spX: 0.34, chX: 0.18, hdX: 0.5, aRx: 1.5, aRz: 0.2, eR: 1.05, aLx: 0.55, aLz: 0.25, eL: 0.5 }), l: Relaxed, look: 0, air: true, rate: 14 },
          { t: 76, p: at({ ...shaft, ...kneel(0.95), spX: 0.42, chX: 0.2, hdX: 0.55, aRx: 1.45, aRz: 0.2, eR: 1.2, aLx: 0.4, aLz: 0.2, eL: 0.4, grL: 0 }), l: Relaxed, look: 0, air: true, rate: 12 },
        ],
        lie: at({ spX: 0.02, hdX: 0.1, aLx: 0.1, aLz: 0.3, eL: 0.15, aRx: 0.1, aRz: 0.95, eR: 0.2, spP: 1.5, spW: 0, tLx: 0.03, kL: 0.05, tLz: 0.03, fL: 0.6, tRx: 0.03, kR: 0.05, tRz: 0.03, fR: 0.6 }) };
    }
    // Spun half round, on to hands and knees; one arm still goes out along the floor for something, and stops.
    case 'tessel': return { thick: 0,
      fall: [
        { t: 0, p: up({ px: -0.1, chY: 0.5, spX: 0.2, hdX: 0.2, ...both(0.5, 0.7, 0, 0.6) }), l: Spread, r: Spread, look: 0 }, { t: 13, p: up({ py: -0.24, pelY: 0.35, chY: 0.5, spX: 0.55, chX: 0.16, hdX: 0.3, ...both(0.7, 0.4, 0, 0.5) }), l: Spread, r: Spread, look: 0, rate: 26 },
        { t: 26, p: at({ tumble: 1.0, px: -0.42, py: off(0.44), spX: 0.2, chX: 0.12, hdX: -0.1, ...both(1.35, 0.15, 0, 0.12, { aLb: 1.1, aRb: 1.1 }), tLx: 1.0, kL: 1.55, fL: 1.1, tRx: 0.9, kR: 1.5, fR: 1.1 }), l: Brace, r: Brace, look: 0, air: true, rate: 36 }, { t: 40, p: at({ tumble: 1.05, px: -0.44, py: off(0.42), spX: 0.24, chX: 0.16, hdX: 0.4, ...both(1.3, 0.2, 0, 0.35, { aLb: 1.0, aRb: 1.0 }), tLx: 1.0, kL: 1.55, fL: 1.1, tRx: 0.9, kR: 1.5, fR: 1.1 }), l: Brace, r: Brace, look: 0, air: true, rate: 14 },
        { t: 54, p: at({ ...front, px: -0.7, hdY: -0.9, aLx: 0.02, aLz: 0.45, eL: 0.15, aRx: 2.95, aRz: 0.25, eR: 0.4, tLx: 0.04, kL: 0.3, tLz: 0.35 }), l: Relaxed, r: Spread, look: 0, air: true, rate: 28 }, { t: 74, p: at({ ...front, px: -0.7, hdY: -0.9, aLx: 0.02, aLz: 0.45, eL: 0.15, aRx: 3.12, aRz: 0.12, eR: 0.04, tLx: 0.04, kL: 0.3, tLz: 0.35 }), l: Relaxed, r: Spread, look: 0, air: true, rate: 10 }, { t: 88, p: at({ ...front, px: -0.7, hdY: -0.9, aLx: 0.02, aLz: 0.45, eL: 0.15, aRx: 3.08, aRz: 0.16, eR: 0.12, tLx: 0.04, kL: 0.3, tLz: 0.35 }), ...D, rate: 12 },
      ],
      lie: at({ spX: 0.1, chY: -0.25, hdX: 0.2, hdY: -0.6, aLx: 0.1, aLz: 0.35, eL: 0.25, aRx: 0.3, aRz: 1.5, eR: 0.15, tLx: 0.5, kL: 0.95, tLz: -0.12, fL: 0.6, tRx: 0.15, kR: 0.3, tRz: 0.2, fR: 0.6 }) };
    // The power fails: two jolts, everything locks, and he goes over backwards in one piece; the arms are the last to know.
    case 'ramjack': {
      const lock = both(0.75, 0.42, 0, 1.25);
      return { thick: 0.05,
        fall: [
          { t: 0, p: up({ px: -0.06, spX: -0.04, ...both(0.6, 0.45, 0, 1.4) }), l: Claw, r: Claw, look: 0 }, { t: 9, p: up({ py: -0.02, px: -0.04, pelY: -0.15, chY: 0, spX: 0.16, chX: 0.12, hdX: 0.3, ...lock, fl: [0.12, 0], fr: [-0.12, 0] }), hit: true, l: Claw, r: Claw, look: 0 }, { t: 19, p: up({ py: -0.01, px: -0.06, pelY: -0.12, chY: 0, spX: -0.02, chX: 0, hdX: 0, ...lock, fl: [0.1, 0], fr: [-0.1, 0] }), hit: true, l: Claw, r: Claw, look: 0 },
          { t: 27, p: at({ tumble: -0.25, px: -0.24, py: -0.02, ...lock, tLx: 0.08, kL: 0.05, fL: 0.05, tRx: -0.04, kR: 0.05, fR: 0.05 }), l: Claw, r: Claw, look: 0, air: true, rate: 22 }, { t: 42, p: at({ ...back, px: -0.75, py: off(0.2), hdX: 0, ...lock, tLx: 0.04, kL: 0.05, fL: 0.1, tRx: 0.0, kR: 0.05, fR: 0.1 }), hit: true, l: Claw, r: Claw, look: 0, air: true },
          { t: 60, p: at({ ...back, px: -0.75, py: off(0.18), hdX: 0, ...lock, tLx: 0.04, kL: 0.05, fL: 0.1, tRx: 0.0, kR: 0.05, fR: 0.1 }), l: Claw, r: Claw, look: 0, air: true }, { t: 74, p: at({ ...back, px: -0.75, py: off(0.18), hdX: 0, hdZ: 0.2, ...both(0.12, 0.5, 0, 0.3), tLx: 0.04, kL: 0.05, fL: 0.35, tRx: 0.0, kR: 0.05, fR: 0.35 }), hit: true, ...D },
        ],
        lie: at({ spX: 0, hdX: 0, hdZ: 0.2, aLx: 0.75, aLz: 0.4, eL: 1.2, aRx: 0.12, aRz: 0.5, eR: 0.3, tLx: 0.04, kL: 0.05, fL: 0.2, tRx: 0, kR: 0.05, fR: 0.2 }) };
    }
    // Sits down hard behind his hammer, its head on the floor between his knees, and the head sinks: a storm that has blown itself out.
    case 'thunderhead': {
      const sit: PoseSpec = { py: off(0.2), px: -0.42, fl: [0.28, 0], fr: [0.2, 0], tLz: 0.34, tRz: 0.34 };
      return { thick: 0.05,
        fall: [
          { t: 0, p: up({ px: -0.1, spX: -0.1, hdX: -0.2, aRx: 0.4, aRz: 0.5, eR: 0.6, spP: 0.3, aLx: 0.3, aLz: 0.7, eL: 0.5 }), l: Spread, look: 0 }, { t: 14, p: up({ py: -0.2, px: -0.12, spX: 0.3, chX: 0.1, hdX: 0.25, aRx: 0.7, aRz: 0.3, eR: 0.4, spP: -0.9, aLx: 0.4, aLz: 0.5, eL: 0.5 }), ...R, rate: 18 },
          { t: 30, p: at({ ...sit, spX: 0.1, chX: 0.1, hdX: 0.1, aRx: 1.05, aRz: 0.2, eR: 0.5, spP: -0.45, aLx: 0.5, aLz: 0.5, eL: 0.4 }), ...D, hit: true }, { t: 46, p: at({ ...sit, spX: 0.36, chX: 0.2, hdX: 0.3, aRx: 1.05, aRz: 0.15, eR: 0.7, spP: -0.42, aLx: 0.9, aLz: 0.35, eL: 0.6 }), ...D, rate: 16 },
          { t: 72, p: at({ ...sit, spX: 0.5, chX: 0.28, hdX: 0.6, aRx: 0.95, aRz: 0.15, eR: 0.7, spP: -0.42, aLx: 0.85, aLz: 0.4, eL: 0.45 }), ...D, rate: 10 },
        ],
        lie: at({ spX: 0.03, hdX: 0.15, hdY: 0.35, aLx: 0.3, aLz: 0.3, aLy: -0.75, eL: 1.2, aRx: 0.05, aRz: 1.05, eR: 0.15, spP: 1.42, spW: 0, tLx: 0.6, kL: 1.2, tLz: 0.35, fL: 0.6, tRx: 0.08, kR: 0.12, tRz: 0.2, fR: 0.5 }) };
    }
    // Like something let go of from above: the ankles cross, one slow turn as she sinks, and she lies along one side with a leg stretched out.
    case 'highwire': return { thick: 0,
      fall: [
        { t: 0, p: up({ px: -0.06, spX: -0.1, hdX: -0.2, aLx: 1.6, aLz: 0.5, eL: 0.5, aRx: 0.3, aRz: 0.9, eR: 0.4 }), l: Spread, r: Spread, look: 0 }, { t: 14, p: up({ py: -0.08, spX: 0.06, spZ: 0.2, hdZ: 0.3, yaw: -0.5, aLx: 2.3, aLz: 0.4, eL: 0.6, aRx: 0.1, aRz: 0.7, eR: 0.3, fl: [-0.04, 0], fr: [0.08, 0] }), l: Relaxed, r: Relaxed, look: 0, rate: 20 },
        { t: 32, p: at({ ...kneel(0.85), yaw: -1.1, roll: 0.25, spX: 0.1, spZ: 0.3, hdZ: 0.4, hdX: 0.2, aLx: 1.7, aLz: 0.4, eL: 0.9, aRx: 0.1, aRz: 0.6, eR: 0.2 }), ...D, rate: 18 },
        { t: 54, p: at({ ...side, spX: 0.05, spZ: -0.12, hdX: 0.15, hdZ: -0.1, tLx: 1.05, tLz: -0.26, kL: 1.7, fL: 0.7, tRx: -0.05, tRz: 0, kR: 0.1, fR: 0.8, aLx: 1.1, aLz: 0.1, eL: 0.9, aRx: 2.9, aRz: 0, eR: 0.25 }), ...D, rate: 20 }, { t: 74, p: at({ ...side, spX: 0.1, spZ: -0.12, hdX: 0.25, hdZ: -0.1, tLx: 1.0, tLz: -0.28, kL: 1.6, fL: 0.7, tRx: -0.05, tRz: 0, kR: 0.08, fR: 0.8, aLx: 0.95, aLz: -0.05, eL: 0.75, aRx: 2.95, aRz: 0, eR: 0.2 }), ...D, rate: 12 },
      ],
      lie: at({ spX: 0.02, spZ: 0.22, hdX: 0.05, hdZ: 0.2, aLx: 2.7, aLz: 0.7, eL: 0.8, aRx: 0.05, aRz: 1.1, eR: 0.4, tLx: 0.3, kL: 0.75, tLz: 0.35, fL: 0.7, tRx: 0.08, kR: 0.12, tRz: -0.1, fR: 0.8 }) };
    // Finds that he is sitting down. Thinks about it, one hand behind him. Lies back: he has been counted out before.
    case 'strait': {
      const sit: PoseSpec = { py: off(0.17), px: -0.45, fl: [0.22, 0], tRx: 1.42, kR: 0.3, fR: 0.2, tLz: 0.12, tRz: 0.16 };
      return { thick: 0.03,
        fall: [
          { t: 0, p: up({ px: -0.1, spX: -0.12, hdX: -0.3, ...both(0.5, 0.4, 0, 1.0) }), ...R }, { t: 12, p: up({ py: -0.2, px: -0.16, spX: 0.22, hdX: 0.1, ...both(0.3, 0.45, 0, 0.5), fl: [0.18, 0], fr: [-0.2, 0] }), ...R, rate: 24 }, { t: 24, p: at({ ...sit, spX: 0.0, hdX: 0.1, aLx: 0.6, aLz: 0.4, eL: 0.5, aRx: -0.65, aRz: 0.4, eR: 0.15 }), l: Relaxed, r: Brace, look: 0, hit: true, air: true },
          { t: 46, p: at({ ...sit, spX: 0.04, chX: 0.08, hdX: 0.25, hdZ: 0.12, aLx: 0.85, aLz: 0.25, eL: 0.45, aRx: -0.62, aRz: 0.4, eR: 0.2 }), l: Relaxed, r: Brace, look: 0, air: true, rate: 14 },
          { t: 70, p: at({ ...back, hdX: 0.1, hdY: 0.3, tLx: 0.8, kL: 1.55, fL: 0.55, tRx: 0.05, kR: 0.1, fR: 0.5, tRz: 0.16, aLx: 0.3, aLz: 0.3, aLy: -0.75, eL: 1.25, aRx: 0, aRz: 1.0, eR: 0.15 }), ...D, rate: 16 },
        ],
        lie: at({ spX: 0.03, hdX: 0.1, hdY: 0.3, tLx: 0.8, kL: 1.55, fL: 0.55, tRx: 0.05, kR: 0.1, fR: 0.5, tRz: 0.16, aLx: 0.3, aLz: 0.3, aLy: -0.75, eL: 1.25, aRx: 0, aRz: 1.0, eR: 0.15 }) };
    }
    // Dies for the back row: a hand to the heart, a hand to the brow, half a turn, down on one knee, still going; and one last twitch of a foot.
    case 'quip': return { thick: 0,
      fall: [
        { t: 0, p: up({ px: -0.06, spX: 0.1, hdX: 0.1, ...both(0.6, 0.5, -0.2, 1.2) }), look: 0.2 }, { t: 12, p: up({ py: -0.04, px: -0.06, spX: -0.22, chX: -0.14, hdX: -0.35, aLx: 0.95, aLz: 0.25, aLy: -0.6, eL: 1.75, aRx: 1.7, aRz: 0.9, aRy: 0, eR: 2.0, fl: [0.16, 0], fr: [-0.2, 0] }), look: 0, rate: 26 },
        { t: 24, p: up({ py: -0.12, yaw: -0.5, spX: -0.28, chX: -0.16, spZ: 0.16, hdX: -0.4, hdZ: 0.2, aLx: 0.95, aLz: 0.25, aLy: -0.6, eL: 1.8, aRx: 1.85, aRz: 1.1, aRy: 0, eR: 1.6, fl: [0.12, 0], fr: [-0.26, 0] }), look: 0, rate: 20 },
        { t: 38, p: at({ py: -0.43 * leg, yaw: -0.6, spX: -0.12, chX: -0.1, hdX: -0.35, fl: [0.28, 0], tRx: -0.05, kR: 1.6, fR: 1.0, aLx: 0.95, aLz: 0.25, aLy: -0.6, eL: 1.75, aRx: 2.3, aRz: 0.6, eR: 0.4 }), look: 0, air: true, rate: 24 },
        { t: 56, p: at({ ...back, tLx: 1.0, kL: 1.9, fL: 0.5, tRx: 0.35, kR: 0.4, tRz: 0.2, fR: 0.6, aLx: 0.5, aLz: 0.15, aLy: -0.3, eL: 1.7, aRx: 2.6, aRz: 0.75, eR: 0.45 }), look: 0, air: true, hit: true }, { t: 72, p: at({ ...back, hdY: 0.7, tLx: 0.95, kL: 1.85, fL: 0.5, tRx: 0.05, kR: 0.1, tRz: 0.24, fR: 0.6, aLx: 0.02, aLz: 0.75, eL: 0.2, aRx: 2.6, aRz: 0.95, eR: 0.35 }), look: 0, air: true, rate: 14 },
      ],
      lie: at({ spX: 0.02, hdX: 0.1, hdY: 0.7, tLx: 0.95, kL: 1.85, fL: 0.5, tRx: 0.05, kR: 0.1, tRz: 0.24, fR: 0.6, aLx: 0.02, aLz: 0.75, eL: 0.2, aRx: 2.6, aRz: 0.95, eR: 0.35 }) };
    // Down on all fours, talons in the floor, and up again, nearly; the arms give first. He lies on them.
    case 'raze': {
      const four: PoseSpec = { tumble: 0.95, px: -0.46, py: off(0.46), spX: 0.1, chX: 0.06, tLx: 0.95, kL: 1.5, fL: 1.1, tRx: 0.75, kR: 1.4, fR: 1.1, tLz: 0.24, tRz: 0.24 };
      return { thick: 0.07,
        fall: [
          { t: 0, p: up({ px: -0.1, spX: 0.2, hdX: -0.3, ...both(0.4, 0.9, 0, 0.7) }), l: Spread, r: Spread, look: 0 }, { t: 13, p: at({ ...four, hdX: 0.3, ...both(1.15, 0.6, 0, 0.45) }), l: Brace, r: Brace, look: 0, air: true, hit: true }, { t: 26, p: at({ ...four, py: off(0.43), spX: 0.24, chX: 0.12, hdX: 0.45, ...both(1.1, 0.65, 0, 0.7) }), l: Brace, r: Brace, look: 0, air: true, rate: 16 },
          { t: 44, p: at({ ...four, tumble: 0.7, py: off(0.52), px: -0.36, spX: 0.0, chX: -0.04, hdX: -0.4, tLx: 0.7, tRx: 0.5, ...both(1.2, 0.6, 0, 0.3) }), l: Claw, r: Claw, look: 0, air: true, rate: 13 }, { t: 56, p: at({ ...front, px: -0.85, py: off(0.22), hdY: 0.8, aLx: 2.3, aLz: 0.75, eL: 0.95, aRx: 2.3, aRz: 0.75, eR: 0.95, tLx: 0.12, kL: 0.4, tLz: 0.4 }), ...D, hit: true },
          { t: 70, p: at({ ...front, px: -0.85, py: off(0.2), hdY: 0.9, aLx: 2.4, aLz: 0.8, eL: 0.85, aRx: 2.45, aRz: 0.8, eR: 0.7, tLx: 0.1, kL: 0.35, tLz: 0.42 }), ...D, rate: 18 },
        ],
        lie: at({ spX: 0.08, hdX: 0.15, hdY: 0.6, ...both(0, 1.1, 0, 0.3), tLx: 0.45, kL: 0.95, tLz: 0.5, fL: 0.6, tRx: 0.3, kR: 0.65, tRz: 0.45, fR: 0.6 }) };
    }
    // Nobody has seen him lie down. He goes to his knees, sits back on his heels, and the fire in him goes out.
    case 'kiln': return { thick: 0.1,
      fall: [
        { t: 0, p: up({ px: -0.06, spX: 0.0, hdX: -0.1, ...both(0.2, 0.5, 0, 0.5) }), l: Carry, r: Carry, look: 0 }, { t: 16, p: up({ py: -0.14, spX: 0.3, chX: 0.16, hdX: 0.3, ...both(0.25, 0.32, 0, 0.35) }), ...R, rate: 13 }, { t: 30, p: at({ ...kneel(0.15), spX: 0.28, chX: 0.16, hdX: 0.25, ...both(0.3, 0.38, 0, 0.35), tLz: 0.24, tRz: 0.24 }), ...D, hit: true },
        { t: 50, p: at({ ...kneel(0.55), spX: 0.12, chX: 0.0, hdX: -0.15, ...both(0.2, 0.4, 0, 0.3), tLz: 0.26, tRz: 0.26 }), ...D, rate: 10 }, { t: 80, p: at({ ...kneel(0.85), spX: 0.36, chX: 0.26, hdX: 0.6, ...both(0.42, 0.34, 0, 0.3), tLz: 0.28, tRz: 0.28 }), ...D, rate: 9 },
      ],
      lie: at({ spX: 0.02, hdX: 0.1, ...both(0.05, 0.55, 0, 0.25), tLx: 0.04, kL: 0.08, tLz: 0.2, fL: 0.5, tRx: 0.04, kR: 0.08, tRz: 0.2, fR: 0.5 }) };
  }
}

/** Beaten on the feet. `first` is what the last blow made of them; `ember` how much glow there is to lose. */
export function fallen(out: Pose, D: Defeat, who: FinaleKey, t: number, time: number, first: Pose, ember: number, info: AnimInfo) {
  play(out, D.fall, t, info);
  if (t < 7) { const w = ease(t / 7); for (let i = 0; i < out.length; i++) out[i] = first[i] + (out[i] - first[i]) * w; info.rate = 45; }
  info.life = 0; info.limb = 0; info.swing = 0;
  const end = D.fall[D.fall.length - 1].t, still = Math.max(0, 1 - Math.max(0, t - end) / 240), b = ease((t - end) / 20) * still * Math.sin(time * RHYTHM[who].breath);
  out[P.chX] -= 0.025 * b;
  if (who === 'foldwalker') { info.plantW = ease((t - 2) / 8); info.plantZ = 0.42; }
  if (who === 'ramjack') { const j = pulse(t, 5, 7, 10, 14) + pulse(t, 15, 17, 20, 24); out[P.hdZ] += 0.12 * j * Math.sin(t * 2.4); out[P.chY] += 0.05 * j * Math.sin(t * 2.9); info.glow = 1.2 * j - 0.1 * ease((t - 20) / 20); }
  if (who === 'quip') { const k = pulse(t, 92, 95, 95, 99) + 0.6 * pulse(t, 101, 104, 104, 108); out[P.tLx] += 0.3 * k; out[P.kL] -= 0.5 * k; }
  if (who === 'kiln') info.glow = 0.7 * pulse(t, 30, 44, 50, 70) - ember * ease((t - 56) / 50);
  if (who === 'helia') info.glow = -0.1 * ease((t - 20) / 40);
}

/** Beaten in the air or thrown down: `out` is where the fall has left them; the limbs settle in their own way. */
export function laid(out: Pose, D: Defeat, who: FinaleKey, t: number, time: number, ember: number, info: AnimInfo) {
  const w = ease((t - 12) / 34);
  for (let i = HIPS_LAST + 1; i < out.length; i++) out[i] += (D.lie[i] - out[i]) * w;
  out[P.py] += D.thick * ease(t / 14);
  out[P.chX] -= 0.02 * w * Math.max(0, 1 - t / 300) * Math.sin(time * RHYTHM[who].breath);
  info.life = 0;
  if (who === 'kiln') info.glow = -ember * ease((t - 30) / 50); else if (who === 'ramjack' || who === 'helia') info.glow = -0.1 * ease((t - 20) / 40);
}
