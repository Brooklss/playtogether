/**
 * Throws, played by two bodies at once. The simulation says where the held
 * rival stands (sim/throws.ts); this says what both bodies do about it.
 *
 * Time runs as `p`: 0 at the grab, 1 at the release, more in the follow
 * through. The turn of the pair is `heading`: how far the thrower has turned
 * from the way they faced at the grab, always towards the camera first. The
 * thrower's hands are then solved onto the rival's body (fighters.ts), so the
 * grips hold whatever the two sizes are.
 */
import type { ThrowStyle } from '../sim/types';
import { P, POSE_N, legIK, makePose, type Dims, type Pose, type PoseSpec } from './rig';

export type Grip = 'neck' | 'chest' | 'waist' | 'thigh' | 'wrist';

interface ThrowerKey { p: number; pose: Pose }
/** `h` = height of the hips above the floor, in metres for a thrower of standard size; `tip` = pitch of the body (+ = head towards its own front). */
interface HeldKey { p: number; h: number; tip: number; pose: Pose }
export interface Hold { by: ThrowerKey[]; end: Pose; grips: [Grip, Grip]; from: number; to: number }
export interface Held { on: HeldKey[] }
export type Holds = Record<ThrowStyle, Hold>;
export type Helds = Record<ThrowStyle, Held>;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const span = (p: number, a: number, b: number) => ease((p - a) / (b - a));

/** The flying body's last turn: which way up it is let go, and where it has to end (flat on its back). */
export const FLAT: Record<ThrowStyle, number> = { slam: -Math.PI / 2, toss: 1.5 * Math.PI, suplex: 1.5 * Math.PI, shoulder: 1.5 * Math.PI, knees: -Math.PI / 2, spin: 1.5 * Math.PI };

/** How far the pair has turned from the direction of the grab, in radians. */
export function heading(style: ThrowStyle, p: number, swap: boolean): number {
  switch (style) {
    case 'spin': {
      const n = swap ? 3 : 2, k = Math.min(n, (clamp01((p - 0.2) / 0.8)) * n), half = Math.min(n - 1, Math.floor(k));
      return Math.PI * (half + ease(k - half) * 0.45 + (k - half) * 0.55);
    }
    // the simulation turns the thrower round at p = 0.5: they face the camera just then
    case 'slam': return swap ? (Math.PI / 2) * (span(p, 0.26, 0.5) + span(p, 0.5, 0.72)) : 0;
    case 'toss': return swap ? (Math.PI / 2) * (span(p, 0.16, 0.5) + span(p, 0.5, 0.82)) : 1.25 * (span(p, 0.14, 0.44) - span(p, 0.52, 0.9));
    case 'shoulder': return swap ? (p < 0.5 ? (Math.PI / 2) * ((p - 0.36) / 0.14) ** 2 * (p > 0.36 ? 1 : 0) : Math.PI / 2 + 2.5 * Math.PI * (1 - (1 - clamp01((p - 0.5) / 0.42)) ** 1.6)) : TAU * span(p, 0.4, 0.86);
    default: return 0;
  }
}

export function buildHolds(S: PoseSpec, d: Dims): Holds {
  const base: PoseSpec = { ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, grL: 0, spP: 0.9, spW: 0, slide: -0.1 };
  const lead = S.fl![0], rear = S.fr![0], py = S.py ?? 0;
  const mk = (o: PoseSpec) => makePose({ ...base, ...o }, d);
  /** Leaning back past the feet: the legs are set for an upright body, then turned against the tilt. */
  const bridge = (o: PoseSpec) => { const q = mk(o); q[P.tLx] += q[P.tumble]; q[P.tRx] += q[P.tumble]; return q; };
  const clinch = mk({ px: 0.2, py: py - 0.08, pelY: -0.1, chY: 0.05, spX: 0.26, aLx: 1.45, aLz: 0.25, eL: 0.6, aRx: 1.35, aRz: 0.3, eR: 0.6, fl: [lead + 0.16, 0], fr: [rear + 0.06, 0] });
  const load = mk({ px: 0.18, py: py - 0.28, pelY: 0, chY: 0, spX: 0.55, aLx: 1.1, aLz: 0.3, eL: 0.7, aRx: 1.0, aRz: 0.3, eR: 0.7, fl: [0.38, 0], fr: [-0.22, 0] });
  const over = (o: PoseSpec) => mk({ py: 0, px: 0, pelY: 0, chY: 0, spX: -0.1, chX: -0.06, hdX: -0.2, aLx: 2.85, aLz: 0.22, eL: 0.35, aRx: 2.85, aRz: 0.22, eR: 0.35, fl: [0.2, 0], fr: [-0.2, 0], ...o });
  return {
    // Squat under, press them to arm's length, a beat to look at it, and down with the whole back.
    slam: {
      by: [{ p: 0, pose: clinch }, { p: 0.22, pose: load }, { p: 0.52, pose: over({}) }, { p: 0.7, pose: over({ py: 0.02, spX: -0.24, chX: -0.14, aLx: 2.95, aRx: 2.95, eL: 0.2, eR: 0.2 }) },
        { p: 1, pose: mk({ px: 0.26, py: py - 0.34, pelY: 0, chY: 0, spX: 0.95, chX: 0.24, hdX: -0.2, aLx: 1.0, aLz: 0.18, eL: 0.2, aRx: 1.0, aRz: 0.18, eR: 0.2, fl: [lead + 0.2, 0], fr: [rear - 0.1, 0] }) }],
      end: mk({ px: 0.2, py: py - 0.26, pelY: -0.1, chY: 0, spX: 0.7, chX: 0.12, aLx: 0.7, aLz: 0.35, eL: 0.6, aRx: 0.6, aRz: 0.4, eR: 0.6, fl: [lead + 0.16, 0], fr: [rear - 0.08, 0] }),
      grips: ['chest', 'thigh'], from: 0, to: 0.99,
    },
    // Hip in, back turned, bent under them, and pulled over by the sleeve.
    toss: {
      by: [{ p: 0, pose: clinch }, { p: 0.3, pose: mk({ px: 0.16, py: py - 0.24, pelY: -0.15, chY: 0.1, spX: 0.4, aLx: 1.5, aLz: 0.3, eL: 0.8, aRx: 1.2, aRz: 0.5, eR: 0.8, fl: [0.26, 0], fr: [-0.2, 0] }) },
        { p: 0.55, pose: mk({ px: 0.08, py: py - 0.1, pelY: 0, chY: 0.1, spX: 0.72, chX: 0.2, aLx: 1.3, aLz: 0.3, eL: 0.9, aRx: 1.2, aRz: 0.5, eR: 0.9, fl: [0.22, 0], fr: [-0.24, 0] }) },
        { p: 1, pose: mk({ px: 0.18, py: py - 0.12, pelY: 0.25, chY: 0.5, spX: 0.5, spZ: -0.12, aLx: 1.2, aLz: 0.3, eL: 0.4, aRx: 1.45, aRz: 0.2, aRy: 0.3, eR: 0.25, fl: [lead + 0.2, 0], fr: [rear, 0.04] }) }],
      end: mk({ px: 0.16, py: py - 0.12, pelY: 0.3, chY: 0.7, spX: 0.46, aLx: 0.4, aLz: 0.5, eL: 0.9, aRx: 0.9, aRz: 0.1, aRy: -0.4, eR: 0.5, fl: [lead + 0.2, 0], fr: [rear, 0.04] }),
      grips: ['wrist', 'waist'], from: 0, to: 0.96,
    },
    // Locked round the waist, hips under, and the whole spine bent backwards into a bridge.
    suplex: {
      by: [{ p: 0, pose: clinch }, { p: 0.24, pose: mk({ px: 0.3, py: py - 0.3, pelY: 0, chY: 0, spX: 0.36, aLx: 1.2, aLz: 0.35, eL: 1.1, aRx: 1.15, aRz: 0.35, eR: 1.1, fl: [0.38, 0], fr: [-0.06, 0] }) },
        { p: 0.6, pose: bridge({ px: 0.1, py: 0.0, tumble: -0.35, pelY: 0, chY: 0, pelX: -0.2, spX: -0.42, chX: -0.25, hdX: -0.4, aLx: 1.5, aLz: 0.3, eL: 1.1, aRx: 1.5, aRz: 0.3, eR: 1.1, fl: [0.24, 0.04], fr: [-0.02, 0.05] }) },
        { p: 1, pose: bridge({ px: -0.12, py: -0.34, tumble: -1.05, pelY: 0, chY: 0, pelX: -0.25, spX: -0.62, chX: -0.35, hdX: -0.6, aLx: 2.3, aLz: 0.35, eL: 0.6, aRx: 2.3, aRz: 0.35, eR: 0.6, fl: [0.34, 0.04], fr: [0.1, 0.05] }) }],
      end: bridge({ px: -0.1, py: -0.46, tumble: -0.55, pelY: 0, chY: 0, spX: 0.3, hdX: 0.2, aLx: 0.6, aLz: 0.6, eL: 0.6, aRx: -0.4, aRz: 0.6, eR: 0.4, fl: [0.3, 0], fr: [0.05, 0] }),
      grips: ['waist', 'waist'], from: 0, to: 0.97,
    },
    // Up across both shoulders, round, and tipped off.
    shoulder: {
      by: [{ p: 0, pose: clinch }, { p: 0.22, pose: load }, { p: 0.42, pose: mk({ px: 0, py: py - 0.02, pelY: 0, chY: 0, spX: 0.24, chX: 0.12, hdX: 0.2, aLx: 1.3, aLz: 1.35, eL: 1.5, aRx: 1.3, aRz: 1.35, eR: 1.5, fl: [0.2, 0], fr: [-0.2, 0] }) },
        { p: 0.78, pose: mk({ px: 0, py: py - 0.1, pelY: 0, chY: 0, spX: 0.2, chX: 0.1, hdX: 0.2, aLx: 1.35, aLz: 1.35, eL: 1.4, aRx: 1.35, aRz: 1.35, eR: 1.4, fl: [0.2, 0], fr: [-0.2, 0] }) },
        { p: 1, pose: mk({ px: 0.16, py: py - 0.12, pelY: 0.1, chY: 0.1, spX: 0.62, chX: 0.16, aLx: 1.85, aLz: 0.4, eL: 0.3, aRx: 1.85, aRz: 0.4, eR: 0.3, fl: [lead + 0.12, 0], fr: [rear, 0] }) }],
      end: mk({ px: 0.16, py: py - 0.12, spX: 0.45, aLx: 1.0, aLz: 0.5, eL: 0.6, aRx: 0.9, aRz: 0.5, eR: 0.6, fl: [lead + 0.12, 0], fr: [rear, 0] }),
      grips: ['thigh', 'chest'], from: 0, to: 0.95,
    },
    // Both hands behind the neck (the knees themselves are played on top), then two palms in the chest.
    knees: {
      by: [{ p: 0, pose: clinch }, { p: 0.9, pose: mk({ px: 0.1, py: py - 0.06, spX: 0.05, pelY: -0.3, chY: 0.1, aLx: 1.7, aLz: 0.25, eL: 1.2, aRx: 1.7, aRz: 0.25, eR: 1.2, fl: [lead, 0], fr: [rear, 0.03] }) },
        { p: 1, pose: mk({ px: 0.3, py: py - 0.12, pelY: 0, chY: 0, spX: 0.32, aLx: 1.75, aLz: 0.14, eL: 0.1, aLb: 1.2, aRx: 1.75, aRz: 0.14, eR: 0.1, aRb: 1.2, fl: [lead + 0.28, 0], fr: [rear + 0.04, 0.05] }) }],
      end: mk({ px: 0.28, py: py - 0.1, pelY: 0, chY: 0, spX: 0.3, aLx: 1.6, aLz: 0.18, eL: 0.35, aLb: 1.0, aRx: 1.6, aRz: 0.18, eR: 0.35, aRb: 1.0, fl: [lead + 0.28, 0], fr: [rear + 0.04, 0.04] }),
      grips: ['neck', 'neck'], from: 0, to: 0.9,
    },
    // Sat back against the pull, round on the heels, and open hands at the end of it.
    spin: {
      by: [{ p: 0, pose: clinch }, { p: 0.26, pose: mk({ px: -0.08, py: py - 0.12, pelY: 0, chY: 0, spX: -0.12, aLx: 1.45, aLz: 0.05, eL: 0.2, aRx: 1.45, aRz: 0.05, eR: 0.2, fl: [0.2, 0], fr: [-0.2, 0] }) },
        { p: 0.85, pose: mk({ px: -0.16, py: py - 0.16, pelY: 0, chY: 0, spX: -0.24, chX: -0.06, aLx: 1.4, aLz: 0.05, eL: 0.08, aRx: 1.4, aRz: 0.05, eR: 0.08, fl: [0.22, 0], fr: [-0.2, 0] }) },
        { p: 1, pose: mk({ px: 0.06, py: py - 0.08, pelY: 0, chY: 0.1, spX: 0.1, aLx: 1.75, aLz: 0.4, eL: 0.1, aRx: 1.75, aRz: 0.4, eR: 0.1, fl: [lead + 0.08, 0], fr: [rear, 0] }) }],
      end: mk({ px: 0.12, py: py - 0.08, pelY: 0.1, chY: 0.4, spX: 0.26, aLx: 1.2, aLz: 0.6, eL: 0.4, aRx: 1.35, aRz: 0.4, eR: 0.3, fl: [lead + 0.12, 0], fr: [rear, 0.03] }),
      grips: ['wrist', 'wrist'], from: 0, to: 0.97,
    },
  };
}

/** What a held body does: the poses of the victim, built once for each hero. */
export function buildHelds(S: PoseSpec, d: Dims): Helds {
  const mk = (o: PoseSpec) => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, grL: 0, spP: 0.9, spW: 0, slide: 0, px: 0, py: 0, pelY: 0, chY: 0, fl: undefined, fr: undefined, ...o }, d);
  const legs = (tl: number, kl: number, tr: number, kr: number): PoseSpec => ({ tLx: tl, kL: kl, fL: 0.5, tRx: tr, kR: kr, fR: 0.6, tLz: 0.12, tRz: 0.12 });
  // caught: jerked in by the chest, hands grabbing at the arms that hold them
  const caught = mk({ spX: 0.1, chX: -0.12, hdX: 0.1, ...legs(0.4, 0.6, -0.05, 0.4), fL: 0.15, fR: 0.3, aLx: 1.2, aLz: 0.5, eL: 1.1, aRx: 1.1, aRz: 0.55, eR: 1.1 });
  const plank = mk({ spX: -0.3, chX: -0.2, hdX: -0.45, ...legs(0.35, 0.7, -0.05, 0.9), aLx: 0.5, aLz: 1.3, eL: 0.5, aRx: 0.3, aRz: 1.4, eR: 0.5 });
  const flat = mk({ spX: 0.05, chX: 0.05, hdX: 0.25, ...legs(0.8, 0.7, 0.5, 0.4), aLx: 1.0, aLz: 1.2, eL: 0.4, aRx: 0.9, aRz: 1.2, eR: 0.5 });
  const draped = mk({ spX: 0.55, chX: 0.35, hdX: 0.4, ...legs(0.75, 0.6, 0.6, 0.9), aLx: 1.9, aLz: 0.3, eL: 0.4, aRx: 1.8, aRz: 0.35, eR: 0.5 });
  const flung = mk({ spX: -0.2, chX: -0.1, hdX: -0.3, ...legs(0.7, 0.8, 0.2, 0.5), aLx: 1.6, aLz: 0.9, eL: 0.4, aRx: 1.4, aRz: 1.0, eR: 0.4 });
  const stiff = mk({ spX: 0.06, chX: 0.0, hdX: 0.3, ...legs(0.2, 0.5, -0.15, 0.6), aLx: 0.7, aLz: 1.0, eL: 0.5, aRx: 0.6, aRz: 1.1, eR: 0.5 });
  const bowed = mk({ spX: 0.42, chX: 0.2, hdX: 0.3, pelX: 0.1, ...legs(0.75, 0.95, 0.45, 0.85), fL: 0.05, fR: 0.15, aLx: 0.95, aLz: 0.45, eL: 0.9, aRx: 0.8, aRz: 0.5, eR: 0.9 });
  const towed = mk({ spX: -0.12, chX: -0.1, hdX: -0.35, ...legs(0.15, 0.35, -0.3, 0.6), aLx: 2.3, aLz: 0.6, eL: 0.4, aRx: 2.95, aRz: 0.05, eR: 0.05 });
  // yanked off balance by the arm, before it all leaves the floor
  const led = mk({ spX: 0.3, chX: 0.1, hdX: 0.1, ...legs(0.5, 0.5, -0.4, 0.4), fL: 0.1, fR: 0.4, aLx: 0.5, aLz: 1.0, eL: 0.5, aRx: 1.85, aRz: 0.1, eR: 0.08 });
  const stand = d.hipY;
  const k = (p: number, h: number, tip: number, pose: Pose): HeldKey => ({ p, h, tip, pose });
  return {
    slam: { on: [k(0, stand, 0, caught), k(0.24, stand, -0.25, caught), k(0.52, 2.12, -1.5, plank), k(0.72, 2.2, -1.65, plank), k(1, 0.17, -Math.PI / 2, flat)] },
    toss: { on: [k(0, stand, 0, caught), k(0.24, stand, 0.35, caught), k(0.56, 1.38, 1.75, draped), k(1, 1.25, 3.5, flung)] },
    suplex: { on: [k(0, stand, 0, caught), k(0.24, stand + 0.05, 0.05, caught), k(0.6, 1.72, 1.15, stiff), k(0.85, 1.25, 2.3, stiff), k(1, 0.66, 2.95, stiff)] },
    shoulder: { on: [k(0, stand, 0, caught), k(0.22, stand, 0.4, caught), k(0.42, 1.72, 1.6, draped), k(0.8, 1.7, 1.6, draped), k(1, 1.35, 3.0, flung)] },
    knees: { on: [k(0, stand, 0.05, caught), k(0.15, stand - 0.05, 0.3, bowed), k(0.92, stand - 0.05, 0.26, bowed), k(1, stand, -0.35, flung)] },
    spin: { on: [k(0, stand, 0, caught), k(0.22, stand - 0.04, 0.2, led), k(0.55, 1.12, 1.15, towed), k(1, 1.3, 1.3, towed)] },
  };
}

/** The thrower's pose at `p` (after the release: `after` = 0…1 through the rest of the move). */
export function holdPose(out: Pose, h: Hold, p: number, after: number, stance: Pose) {
  if (after > 0) {
    const a = h.by[h.by.length - 1].pose, u = after < 0.45 ? ease(after / 0.45) : ease((after - 0.45) / 0.55);
    const x = after < 0.45 ? a : h.end, y = after < 0.45 ? h.end : stance;
    for (let i = 0; i < POSE_N; i++) out[i] = x[i] + (y[i] - x[i]) * u;
    return;
  }
  const K = h.by, n = reach(K, p);
  for (let i = 0; i < POSE_N; i++) out[i] = along(K[n - 2]?.p, K[n - 2]?.pose[i] ?? 0, K[n - 1].p, K[n - 1].pose[i], K[n].p, K[n].pose[i], K[n + 1]?.p, K[n + 1]?.pose[i] ?? 0, p);
}

/** Index of the key that ends the stretch `p` is in. */
function reach(K: readonly { p: number }[], p: number) { let n = 1; while (n < K.length - 1 && p > K[n].p) n++; return n; }
/**
 * One value on its way through the keys, between the second and the third of
 * the four given: it does not stop at a key it only passes through, turns back
 * softly at one where it turns back, and goes into the last at full speed.
 */
function along(p0: number | undefined, a0: number, p1: number, a1: number, p2: number, a2: number, p3: number | undefined, a3: number, p: number) {
  const h = p2 - p1, u = clamp01((p - p1) / h), s = (a2 - a1) / h, u2 = u * u, u3 = u2 * u;
  let m1 = 0, m2 = s * 1.7;
  if (p0 !== undefined) { const b = (a1 - a0) / (p1 - p0); m1 = b * s > 0 ? (2 * b * s) / (b + s) : 0; }
  if (p3 !== undefined) { const b = (a3 - a2) / (p3 - p2); m2 = b * s > 0 ? (2 * b * s) / (b + s) : 0; }
  return a1 * (2 * u3 - 3 * u2 + 1) + m1 * h * (u3 - 2 * u2 + u) + a2 * (3 * u2 - 2 * u3) + m2 * h * (u3 - u2);
}

/** Hand-off between the held body's pose and where the model should draw it. */
export const heldAt = { h: 0, tip: 0 };
export function heldPose(out: Pose, h: Held, p: number) {
  const K = h.on, n = reach(K, p), z = K[n - 2], A = K[n - 1], B = K[n], y = K[n + 1];
  for (let i = 0; i < POSE_N; i++) out[i] = along(z?.p, z?.pose[i] ?? 0, A.p, A.pose[i], B.p, B.pose[i], y?.p, y?.pose[i] ?? 0, p);
  heldAt.h = along(z?.p, z?.h ?? 0, A.p, A.h, B.p, B.h, y?.p, y?.h ?? 0, p); heldAt.tip = along(z?.p, z?.tip ?? 0, A.p, A.tip, B.p, B.tip, y?.p, y?.tip ?? 0, p);
  out[P.tumble] = heldAt.tip;
}

/** Quick steps on the spot while turning under a load. */
export function turnSteps(out: Pose, turned: number, d: Dims) {
  const c = turned * 2;
  legIK(out, 0, 0.14, 0.07 * Math.max(0, Math.sin(c)), d); legIK(out, 1, -0.14, 0.07 * Math.max(0, -Math.sin(c)), d);
}
