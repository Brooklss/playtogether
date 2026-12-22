/**
 * Every pose a fighter can strike, and the function that turns a fighter's
 * simulation state into the pose to aim for this frame.
 *
 * Attacks are three keys: the stance, an anticipation pose reached during
 * `startup`, and the hit pose held through `active`; `recovery` settles back.
 * Each fighter has their own stance, grip and victory pose; the attack keys
 * are shared and then adjusted per fighter where their style asks for it.
 */
import type { FighterId } from '../config/fighters';
import type { AnimId, FighterState, MoveDef, MoveSlot } from '../sim/types';
import { P, POSE_N, copyLegs, legIK, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';

export interface AnimKeys { a: Pose; h: Pose; h2: Pose }

export interface PoseSet {
  stance: Pose; crouch: Pose; block: Pose; crouchBlock: Pose;
  rise: Pose; fall: Pose; dash: Pose; backdash: Pose;
  hit: Pose; launched: Pose; down: Pose; kneel: Pose; slump: Pose; thrown: Pose;
  win: Pose; salute: Pose;
  keys: Record<AnimId, AnimKeys>;
  lead: number; rear: number;
}

/** Which limb draws the swing trail (HandR = the right fist, nearer the camera). */
export const enum Limb { None = 0, HandL = 1, HandR = 2, FootL = 3, FootR = 4 }

/** What the driver tells the model besides the pose. */
export interface AnimInfo {
  /** Blend speed towards the target (1/s). */
  rate: number;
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
}

export const ANIM_LIMB: Record<AnimId, Limb> = {
  jab: Limb.HandL, strike: Limb.HandR, kick: Limb.FootL, sweep: Limb.FootR, uppercut: Limb.HandR, overhead: Limb.HandR,
  lunge: Limb.HandR, spin: Limb.HandR, slam: Limb.HandR, cast: Limb.HandR, throw: Limb.HandR, airkick: Limb.FootL,
  dive: Limb.FootL, flurry: Limb.HandR, vanish: Limb.None, crown: Limb.HandR,
};

/** Reach the plain animation already covers; anything longer steps the body in. */
const BASE_REACH: Record<AnimId, number> = {
  jab: 0.8, strike: 1.1, kick: 1.0, sweep: 1.1, uppercut: 0.7, overhead: 1.0, lunge: 1.3, spin: 0.9,
  slam: 1.0, cast: 1.0, throw: 0.8, airkick: 1.0, dive: 1.0, flurry: 0.8, vanish: 99, crown: 1.2,
};


const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const easeOut = (t: number) => { const u = clamp01(t); return 1 - (1 - u) * (1 - u) * (1 - u); };

/**
 * Each fighter's own fighting stance. The rig is side-on to the camera: the
 * left leg leads, the right arm is the one nearer the camera.
 */
function stanceOf(id: FighterId): PoseSpec & { fl: [number, number]; fr: [number, number] } {
  const base = { py: -0.05, pelY: -0.4, spX: 0.06, chY: 0.05, hdY: 0.35, aLz: 0.12, aRz: 0.18, tLz: 0.06, tRz: 0.06 };
  switch (id) {
    // Planted and wide, low centre of gravity, heavy fists held out in front.
    case 'ironroot': return { ...base, py: -0.12, pelY: -0.35, spX: 0.16, chX: 0.06, hdX: -0.1, hdY: 0.3, aLx: 1.05, eL: 1.85, aLz: 0.3, aLy: -0.25, aRx: 0.8, eR: 2.0, aRz: 0.35, aRy: -0.3, wR: 0.1, tLz: 0.16, tRz: 0.16, fl: [0.34, 0], fr: [-0.32, 0] };
    // Light on her toes, open hands, lead hand reaching.
    case 'zephyra': return { ...base, py: -0.03, pelY: -0.5, spX: 0.05, hdY: 0.45, aLx: 1.15, eL: 1.15, aLz: 0.15, aLy: -0.15, wL: -0.35, aRx: 0.55, eR: 1.9, aRz: 0.3, aRy: -0.3, wR: -0.3, fl: [0.22, 0.03], fr: [-0.2, 0.05] };
    // Upright, one hand raised and glowing, the other guarding.
    case 'helia': return { ...base, py: -0.03, pelY: -0.3, spX: -0.02, hdY: 0.3, hdX: -0.04, aLx: 0.95, eL: 1.9, aLz: 0.15, aLy: -0.2, aRx: 1.55, aRz: 1.0, eR: 1.1, aRy: 0.2, wR: -0.7, fl: [0.2, 0], fr: [-0.18, 0] };
    // Tall and side-on, lead arm extended like a fencer, rear fist by the chin.
    case 'foldwalker': return { ...base, py: -0.03, pelY: -0.75, chY: -0.15, spX: -0.02, chX: -0.03, hdY: 0.85, hdX: 0.04, aLx: 1.35, eL: 0.25, aLz: 0.05, aLy: 0.15, wL: -0.15, aRx: 0.75, eR: 2.2, aRz: 0.3, aRy: -0.35, fl: [0.24, 0], fr: [-0.24, 0] };
    // Low and technical: knees bent, both hands forward and open, ready to place tiles.
    case 'tessel': return { ...base, py: -0.14, pelY: -0.35, spX: 0.24, chX: 0.06, hdX: -0.18, hdY: 0.35, aLx: 1.2, eL: 1.25, aLz: 0.22, aLy: -0.3, wL: -0.3, aRx: 0.8, eR: 1.7, aRz: 0.35, aRy: -0.3, wR: -0.35, tLz: 0.1, tRz: 0.1, fl: [0.3, 0], fr: [-0.28, 0] };
    // Squared-up boxer: chin down, fists by the face, elbows in.
    case 'ramjack': return { ...base, py: -0.08, pelY: -0.2, chY: -0.05, spX: 0.12, chX: 0.05, hdX: -0.15, hdY: 0.2, aLx: 1.05, eL: 2.3, aLz: 0.12, aLy: -0.4, aRx: 0.95, eR: 2.35, aRz: 0.14, aRy: -0.4, tLz: 0.1, tRz: 0.1, fl: [0.22, 0], fr: [-0.24, 0] };
  }
}

/** Victory poses. */
function winOf(id: FighterId, S: PoseSpec): PoseSpec {
  switch (id) {
    // Both fists down by the hips, chest out, chin up.
    case 'ironroot': return { ...S, py: -0.02, pelY: -0.15, chY: 0.1, spX: -0.1, chX: -0.08, hdX: -0.2, hdY: 0.15, aLx: -0.1, aLz: 0.55, eL: 1.6, aLy: 0.9, aRx: -0.1, aRz: 0.55, eR: 1.6, aRy: 0.9, fl: [0.18, 0], fr: [-0.18, 0] };
    // One arm up, the other out, up on her toes.
    case 'zephyra': return { ...S, py: 0.0, spX: -0.12, hdX: -0.25, pelY: -0.6, aRx: 2.9, aRz: 0.2, eR: 0.15, wR: 0.1, aLx: 0.3, aLz: 1.25, eL: 0.25, fr: [-0.1, 0.12] };
    // Raised open hand, palm to the sky.
    case 'helia': return { ...S, py: -0.02, spX: -0.08, pelY: -0.4, hdY: 0.1, hdX: -0.3, aRx: 2.7, aRz: 0.25, eR: 0.35, wR: -0.6, aLx: -0.1, aLz: 0.35, eL: 0.4 };
    // A slight bow, one arm across the chest.
    case 'foldwalker': return { ...S, py: -0.03, spX: 0.45, hdX: 0.3, hdY: 0.2, pelY: -0.5, aLx: 0.9, eL: 2.2, aLy: -0.6, aLz: 0.05, aRx: 0.1, eR: 0.3, aRz: 0.45, fl: [0.15, 0], fr: [-0.14, 0] };
    // Arms folded, weight on one hip.
    case 'tessel': return { ...S, py: -0.02, spX: -0.04, pelY: -0.5, roll: 0.05, hdX: -0.05, hdY: 0.25, aLx: 0.5, aLz: 0.3, aLy: -1.05, eL: 1.75, aRx: 0.42, aRz: 0.3, aRy: -1.05, eR: 1.8, fl: [0.15, 0], fr: [-0.12, 0] };
    // Both fists up.
    case 'ramjack': return { ...S, py: -0.02, spX: -0.1, pelY: -0.3, hdX: -0.25, hdY: 0.1, aRx: 2.6, aRz: 0.4, eR: 0.5, aLx: 2.6, aLz: 0.4, eL: 0.5, fl: [0.2, 0], fr: [-0.2, 0] };
  }
}

/** Hands held open in the stance (0 = fist, 1 = open), left and right. */
const OPEN: Record<FighterId, [number, number]> = { ironroot: [0, 0], zephyra: [0.8, 0.6], helia: [0.1, 1], foldwalker: [0.85, 0], tessel: [0.7, 0.7], ramjack: [0, 0] };

export function buildPoses(id: FighterId, d: Dims): PoseSet {
  const S = stanceOf(id);
  const lead = S.fl[0], rear = S.fr[0];
  const legScale = (d.L1 + d.L2) / 0.83;
  const cy = -0.4 * legScale;
  const mk = (o: PoseSpec) => makePose({ ...S, ...o }, d);
  const C: PoseSpec = { ...S, py: cy, spX: (S.spX ?? 0) + 0.3, hdX: -0.25, aLx: 0.85, eL: 2.0, aRx: Math.max(0.4, S.aRx ?? 0), fl: [lead + 0.06, 0], fr: [rear - 0.06, 0] };
  const AIR: PoseSpec = { ...S, py: 0, fl: undefined, fr: undefined, tLx: 0.55, kL: 1.0, fL: 0.3, tRx: 0.2, kR: 0.9, fR: 0.4, tLz: 0.08, tRz: 0.08 };
  const mkC = (o: PoseSpec) => makePose({ ...C, ...o }, d);
  const mkA = (o: PoseSpec) => makePose({ ...AIR, ...o }, d);

  const blockArms: PoseSpec = { aLx: 1.45, eL: 2.45, aLz: 0.28, aLy: -0.25, aRx: 1.35, eR: 2.5, aRz: 0.18, aRy: -0.2, hdX: 0.18, chX: 0.06 };
  const keys = {} as Record<AnimId, AnimKeys>;
  const key = (anim: AnimId, a: Pose, h: Pose, h2?: Pose) => { keys[anim] = { a, h, h2: h2 ?? h }; };

  key('jab', mk({ chY: -0.12, aLx: 0.8, eL: 2.2 }),
    mk({ px: 0.08, chY: -0.35, spX: 0.14, hdY: 0.55, aLx: 1.55, aLz: 0.04, aLy: -0.12, eL: 0.05, wL: 0, fl: [lead + 0.1, 0] }));
  key('strike', mk({ px: -0.06, py: (S.py ?? 0) - 0.04, spX: -0.1, chY: -0.6, hdY: 0.75, aRx: 2.5, aRz: 0.35, eR: 0.9, wR: 0.5, aLx: 1.1, eL: 1.2 }),
    mk({ px: 0.22, py: (S.py ?? 0) - 0.09, spX: 0.4, chY: 0.65, hdY: -0.2, aRx: 1.35, aRz: 0.08, aRy: -0.15, eR: 0.05, wR: 0, aLx: 0.3, aLz: 0.5, eL: 1.0, fl: [lead + 0.25, 0], fr: [rear - 0.05, 0] }));
  key('kick', mk({ spX: -0.12, fl: undefined, tLx: 1.45, kL: 2.1, fL: 0.3, fr: [-0.04, 0], aLx: 0.5, aLz: 0.5, eL: 1.3, aRz: 0.45 }),
    mk({ px: 0.08, spX: -0.32, pelX: -0.05, fl: undefined, tLx: 1.5, kL: 0.05, fL: 0.6, fr: [-0.15, 0], aLx: 0.4, aLz: 0.75, eL: 0.6, aRz: 0.7, eR: 0.9 }));
  key('sweep', mkC({ py: cy - 0.1, yaw: -0.35, spX: 0.5, aLx: 0.4, aLz: 0.6 }),
    mkC({ py: cy - 0.16, yaw: 0.55, spX: 0.55, pelY: 0, fr: undefined, tRx: 1.22, kR: 0.05, tRz: 0.3, fR: 0.4, fl: [0.12, 0], aLx: 0.35, aLz: 0.9, eL: 0.4, aRx: 0.6, aRz: 0.6 }));
  key('uppercut', mkC({ chY: -0.5, aRx: -0.3, aRz: 0.3, eR: 1.6, wR: 0.3, spX: 0.45 }),
    mk({ py: 0.06, spX: -0.15, chY: 0.55, hdX: -0.2, aRx: 2.75, aRz: 0.05, aRy: -0.2, eR: 0.35, wR: 0, aLx: 0.3, aLz: 0.4, eL: 1.2, fl: [lead + 0.1, 0], fr: [rear, 0.1] }));
  key('overhead', mk({ py: (S.py ?? 0) + 0.04, spX: -0.25, hdX: -0.15, aRx: 2.9, aLx: 2.7, eR: 0.7, eL: 0.7, aRz: 0.15, aLz: 0.15, wR: 0.4 }),
    mk({ px: 0.15, py: (S.py ?? 0) - 0.15, spX: 0.65, hdX: 0.1, aRx: 1.0, aLx: 1.0, eR: 0.1, eL: 0.2, aRz: 0.05, aLz: 0.05, aRy: -0.25, aLy: -0.25, wR: 0, chY: 0.2, fl: [lead + 0.2, 0] }));
  key('lunge', mk({ px: -0.12, py: (S.py ?? 0) - 0.12, spX: 0.15, chY: -0.5, hdY: 0.6, aRx: -0.4, eR: 1.4, wR: 0.4, aLx: 1.2, eL: 0.8, fr: [rear - 0.1, 0] }),
    mk({ px: 0.36, py: (S.py ?? 0) - 0.16, spX: 0.35, chY: 0.65, hdY: -0.25, aRx: 1.58, aRz: 0, aRy: -0.12, eR: 0, wR: 0, aLx: -0.4, aLz: 0.3, eL: 0.4, fl: [0.9, 0], fr: [-0.22, 0] }));
  key('spin', mk({ py: (S.py ?? 0) - 0.2, spX: 0.3, aLx: 0.6, eL: 2.2, aRx: 0.6, eR: 2.0, aLy: -0.6, aRy: -0.6, fl: [lead, 0], fr: [rear, 0] }),
    mk({ py: 0.04, spX: -0.1, hdX: -0.2, pelY: 0, aLz: 1.4, aRz: 1.3, aRx: 1.2, eL: 0.2, eR: 0.2, wR: 0.2, fl: undefined, fr: undefined, tLx: 0.3, kL: 0.5, tRx: 0.1, kR: 0.6, fL: 0.4, fR: 0.4 }));
  key('slam', mk({ py: (S.py ?? 0) + 0.03, spX: -0.3, aRx: 2.95, aLx: 2.95, eR: 0.5, eL: 0.5, wR: 0.3, hdX: -0.2 }),
    mk({ px: 0.12, py: (S.py ?? 0) - 0.3, spX: 0.95, pelX: 0.2, hdX: -0.3, aRx: 1.0, aLx: 1.0, eR: 0, eL: 0, aRy: -0.3, aLy: -0.3, wR: 0, fl: [lead + 0.15, 0], fr: [rear - 0.1, 0] }));
  key('cast', mk({ chY: -0.55, hdY: 0.6, spX: -0.05, aRx: -0.5, aRz: 0.3, eR: 1.0, wR: 0.3, aLx: 1.2, eL: 0.4, aLy: -0.2 }),
    mk({ px: 0.12, chY: 0.5, hdY: -0.1, spX: 0.2, aRx: 1.5, aRz: 0.05, aRy: -0.15, eR: 0.08, wR: 0, aLx: 0.2, aLz: 0.5, eL: 0.6, fl: [lead + 0.12, 0] }));
  key('throw', mk({ px: 0.18, spX: 0.25, chY: 0, hdY: 0.35, aLx: 1.45, aRx: 1.4, eL: 0.4, eR: 0.4, aLy: -0.2, aRy: -0.2 }),
    mk({ px: 0.05, yaw: 0.9, spX: -0.15, chY: 0.9, aRx: 2.0, aRz: 0.4, eR: 0.5, aLx: 1.7, aLz: 0.2, eL: 0.6, wR: 0.5 }));
  key('airkick', mkA({ tLx: 1.4, kL: 2.2, tRx: 1.2, kR: 2.3, spX: 0.1, aLx: 0.6, aRx: 0.6, eL: 1.6, eR: 1.6 }),
    mkA({ spX: -0.35, tLx: 0.8, kL: 0.05, fL: 0.5, tRx: 1.4, kR: 2.4, aLz: 0.8, aRz: 0.8, eL: 0.5, eR: 0.5, aLx: 0.3, aRx: 0.3 }));
  key('dive', mkA({ tumble: 0.2, tLx: 1.6, kL: 2.3, tRx: 1.5, kR: 2.3, aLx: 2.5, aRx: 2.5, eL: 0.5, eR: 0.5 }),
    mkA({ tumble: -0.38, spX: 0.1, tLx: 0.55, kL: 0, fL: 0.6, tRx: 0.75, kR: 0.5, aLx: 2.4, aRx: 2.2, aLz: 0.4, aRz: 0.4, eL: 0.2, eR: 0.2, wR: 1.2 }));
  key('flurry', mk({ chY: -0.2, aLx: 0.9, eL: 2.2, aRx: 0.9, eR: 2.2, py: (S.py ?? 0) - 0.05 }),
    mk({ px: 0.1, chY: -0.35, hdY: 0.55, aLx: 1.55, eL: 0.05, aRx: 0.8, eR: 2.2 }),
    mk({ px: 0.12, chY: 0.4, hdY: 0, aRx: 1.55, eR: 0.05, wR: 0, aLx: 0.8, eL: 2.2 }));
  key('vanish', mkC({ py: cy - 0.12, spX: 0.65, aLx: 0.6, eL: 2.3, aLy: -0.7, aRx: 0.6, eR: 2.3, aRy: -0.7, hdX: 0.4 }),
    mkC({ py: cy - 0.2, spX: 0.75, aLx: 0.5, eL: 2.4, aLy: -0.8, aRx: 0.5, eR: 2.4, aRy: -0.8, hdX: 0.5 }));
  key('crown', mk({ py: (S.py ?? 0) + 0.02, spX: -0.3, chX: -0.1, hdX: -0.35, aLx: 0.6, aLz: 2.3, eL: 0.3, aRx: 0.6, aRz: 2.3, eR: 0.3, wR: 1.2, fl: [lead + 0.08, 0], fr: [rear - 0.08, 0] }),
    mk({ px: 0.22, py: (S.py ?? 0) - 0.12, spX: 0.45, chY: 0.7, hdY: -0.2, aRx: 1.45, aRz: 0.05, aRy: -0.12, eR: 0, wR: 0, aLx: 0.2, aLz: 0.7, eL: 0.8, fl: [lead + 0.3, 0], fr: [rear - 0.08, 0] }));

  // ---- per-fighter adjustments
  if (id === 'zephyra') {
    // Kicks are her thing: higher, and the flurry is all feet.
    keys.kick.h[P.tLx] = 1.95; keys.kick.h[P.spX] = -0.45;
    keys.flurry.h = mk({ px: 0.05, spX: -0.4, fl: undefined, tLx: 1.85, kL: 0.1, fL: 0.6, fr: [-0.1, 0.04], aLz: 0.9, aRz: 0.6, aRx: 1.2, wR: 1.6 });
    keys.flurry.h2 = mk({ px: 0.1, yaw: 0.5, spX: -0.35, fr: undefined, tRx: 1.7, kR: 0.1, fR: 0.6, fl: [0.05, 0.04], aLz: 0.9, aRz: 0.9, aRx: 0.8, wR: 1.6 });
    keys.spin.h[P.aRx] = 2.8; keys.spin.h[P.eR] = 0.1; keys.spin.h[P.wR] = 0.2;
  }
  if (id === 'helia') keys.cast.h[P.aLx] = 1.3;
  if (id === 'tessel') { keys.cast.h[P.wR] = -0.3; keys.cast.h[P.eR] = 0.3; keys.cast.h[P.aRx] = 1.45; }
  if (id === 'ramjack') {
    // Piston punches: the whole body drives through.
    for (const a of ['jab', 'strike', 'lunge'] as AnimId[]) { keys[a].h[P.px] += 0.08; keys[a].h[P.spX] += 0.08; }
  }

  const W = winOf(id, S);
  const stance = makePose(S, d);
  if (id === 'zephyra') { stance[P.fL] += 0.45; stance[P.fR] += 0.55; }
  return {
    stance,
    crouch: makePose(C, d),
    block: mk({ px: -0.04, py: (S.py ?? 0) - 0.03, spX: (S.spX ?? 0) + 0.1, ...blockArms }),
    crouchBlock: mkC({ ...blockArms, spX: (C.spX ?? 0) + 0.05 }),
    rise: mkA({ tLx: 1.1, kL: 1.8, tRx: 0.6, kR: 1.5, aLx: 0.9, aRx: Math.max(0.6, S.aRx ?? 0), spX: 0.1 }),
    fall: mkA({ tLx: 0.45, kL: 0.5, tRx: 0.15, kR: 0.6, fL: 0.2, fR: 0.25, aLz: 0.45, aRz: 0.5, spX: -0.05 }),
    dash: mk({ px: 0.1, py: (S.py ?? 0) - 0.08, spX: 0.45, hdX: -0.3, aLx: -0.4, aLz: 0.3, eL: 0.6, aRx: -0.3, aRz: 0.35, eR: 0.6 }),
    backdash: mk({ px: -0.06, py: (S.py ?? 0) + 0.03, spX: -0.25, hdX: 0.15, aLx: 0.6, aLz: 0.6, eL: 0.9, aRz: 0.6, fl: [lead + 0.15, 0.18], fr: [rear - 0.05, 0.1] }),
    hit: mk({ px: -0.1, py: (S.py ?? 0) - 0.06, spX: -0.35, chX: -0.1, chY: -0.3, hdX: -0.45, hdY: 0.1, aLx: 0.3, aLz: 0.9, eL: 0.6, aRx: 0.1, aRz: 0.8, eR: 0.5, fl: [lead + 0.1, 0] }),
    launched: mkA({ spX: -0.3, hdX: -0.5, tLx: 0.7, kL: 0.9, tRx: 0.3, kR: 0.5, aLx: 1.6, aLz: 1.0, eL: 0.4, aRx: 1.3, aRz: 1.1, eR: 0.5 }),
    down: makePose({ py: 0.1 - d.hipY, tumble: -Math.PI / 2, pelY: -0.1, spX: 0.06, chX: 0.02, hdX: 0.3, hdY: 0.4, aLx: 0.5, aLz: 1.1, eL: 0.6, aRx: 0.3, aRz: 0.9, eR: 0.4, wR: 0.6, tLx: 0.25, kL: 0.45, tLz: 0.12, tRx: 0.05, kR: 0.12, tRz: 0.1, fL: 0.3, fR: 0.5 }, d),
    kneel: mk({ py: -0.47 * legScale, spX: 0.45, hdX: -0.1, fl: [0.28, 0], fr: undefined, tRx: -0.05, kR: 1.55, fR: 0.4, aLx: 0.7, aLz: 0.2, eL: 1.2, aRx: 0.3, aRz: 0.4, eR: 0.3 }),
    slump: mk({ py: -0.5 * legScale, spX: 0.7, hdX: 0.6, pelX: 0.1, fl: [0.25, 0], fr: undefined, tRx: 0.05, kR: 1.6, fR: 0.5, aLx: 0.1, aLz: 0.1, eL: 0.2, aRx: 0.1, aRz: 0.15, eR: 0.2 }),
    thrown: mkA({ spX: -0.2, hdX: -0.4, tLx: 0.9, kL: 1.4, tRx: 0.4, kR: 1.0, aLx: 2.2, aLz: 0.9, eL: 0.5, aRx: 2.0, aRz: 0.8, eR: 0.5 }),
    win: makePose(W, d),
    salute: mk({ spX: -0.05, chX: -0.08, hdX: 0.25, hdY: 0.1, aLx: 0.4, aLz: 0.15, eL: 1.9, aLy: -0.6 }),
    keys,
    lead, rear,
  };
}

/** Scratch pose so the driver never allocates. */
const tmp = new Float32Array(POSE_N);

const LIGHT_SLOTS: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['light', 'crouchLight', 'airLight']);

/**
 * Write the pose `fs` should be in into `out`. `walk` is the walk-cycle phase
 * the model keeps; `time` a free-running clock in seconds for idles.
 */
export function targetPose(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef | undefined, time: number, walk: number, info: AnimInfo) {
  info.rate = 14; info.limb = Limb.None; info.swing = 0; info.vis = 1; info.phase = -1; info.u = 0; info.openL = OPEN[id][0]; info.openR = OPEN[id][1];
  const t = Math.max(0, fs.stateTicks || 0);
  const limp = fs.state === 'hit' || fs.state === 'launched' || fs.state === 'down' || fs.state === 'ko' || fs.state === 'thrown' || fs.state === 'getup';
  if (limp) { info.openL = 0.5; info.openR = 0.5; }
  if (fs.state === 'win') { info.openL = id === 'helia' ? 0.3 : 0; info.openR = id === 'helia' || id === 'zephyra' ? 1 : 0; }
  const breath = Math.sin(time * (id === 'ramjack' ? 1.6 : 2.3));
  switch (fs.state) {
    case 'attack': {
      if (!def || !fs.move || !ps.keys[def.anim]) { idle(out, id, ps, time, breath); break; }
      attack(out, id, ps, d, fs, def, t, time, info);
      break;
    }
    case 'walk': case 'intro': {
      if (fs.state === 'intro' && Math.abs(fs.vx) < 0.2) {
        const k = ease(t / 18) * (1 - ease((t - 70) / 20));
        lerpPose(out, ps.stance, ps.salute, k);
        out[P.chX] += breath * 0.02;
        break;
      }
      out.set(ps.stance);
      walkLegs(out, ps, d, walk, 0.2, 0.1);
      out[P.py] -= 0.02 * Math.abs(Math.cos(walk));
      out[P.aLx] -= 0.14 * Math.sin(walk);
      out[P.aRx] += 0.1 * Math.sin(walk);
      out[P.spZ] += 0.03 * Math.sin(walk);
      break;
    }
    case 'crouch':
      out.set(ps.crouch);
      out[P.chX] += breath * 0.02;
      break;
    case 'jump': {
      lerpPose(out, ps.rise, ps.fall, ease(0.45 - fs.vy / 7));
      // Zephyra tucks tighter and leans into the jump.
      if (id === 'zephyra' && fs.vy > 0) { out[P.tumble] = 0.25; out[P.kL] += 0.3; out[P.kR] += 0.3; }
      info.rate = 16;
      break;
    }
    case 'dash':
      out.set(ps.dash);
      walkLegs(out, ps, d, walk, 0.32, 0.18);
      info.rate = 18;
      break;
    case 'backdash':
      out.set(ps.backdash);
      info.rate = 20;
      break;
    case 'block':
      out.set(ps.block);
      info.rate = 30;
      break;
    case 'crouchBlock':
      out.set(ps.crouchBlock);
      info.rate = 30;
      break;
    case 'hit': {
      const k = t < 3 ? t / 3 : 1 - ease((t - 3) / 18);
      lerpPose(out, ps.stance, ps.hit, k);
      info.rate = 40;
      break;
    }
    case 'launched': {
      out.set(ps.launched);
      out[P.tumble] = -Math.min(1.45, 0.35 + t * 0.05);
      out[P.aLz] += 0.3 * Math.sin(time * 9);
      out[P.aRz] += 0.3 * Math.sin(time * 8 + 1);
      out[P.tLx] += 0.25 * Math.sin(time * 7);
      info.rate = 12;
      break;
    }
    case 'down':
      out.set(ps.down);
      out[P.chX] += breath * 0.03;
      info.rate = 9;
      break;
    case 'getup': {
      const u = t / 24;
      if (u < 0.5) lerpPose(out, ps.down, ps.kneel, ease(u / 0.5));
      else lerpPose(out, ps.kneel, ps.stance, ease((u - 0.5) / 0.5));
      info.rate = 12;
      break;
    }
    case 'thrown': {
      out.set(ps.thrown);
      out[P.tumble] = -Math.min(2.6, t * 0.1);
      out[P.aLz] += 0.35 * Math.sin(time * 11);
      out[P.aRz] += 0.35 * Math.sin(time * 10 + 2);
      info.rate = 18;
      break;
    }
    case 'ko': {
      if (fs.y > 0.25) {
        out.set(ps.launched);
        out[P.tumble] = -Math.min(1.5, 0.4 + t * 0.05);
        info.rate = 10;
        break;
      }
      const u = t / 50;
      if (u < 0.3) lerpPose(out, ps.stance, ps.slump, ease(u / 0.3));
      else lerpPose(out, ps.slump, ps.down, easeOut((u - 0.3) / 0.7));
      info.rate = 7;
      break;
    }
    case 'win': {
      lerpPose(out, ps.stance, ps.win, ease(t / 20));
      winWiggle(out, id, time, ease(t / 20));
      info.rate = 10;
      break;
    }
    default:
      idle(out, id, ps, time, breath);
  }
  // Never hand NaN to the skeleton.
  for (let i = 0; i < POSE_N; i++) if (!Number.isFinite(out[i])) out[i] = ps.stance[i];
}

function idle(out: Pose, id: FighterId, ps: PoseSet, time: number, breath: number) {
  out.set(ps.stance);
  out[P.chX] += breath * 0.025;
  out[P.py] += breath * 0.008;
  out[P.aLx] += breath * 0.03;
  out[P.aRx] += breath * 0.025;
  out[P.px] += Math.sin(time * 0.9) * 0.015;
  out[P.hdX] -= breath * 0.015;
  if (id === 'zephyra') {
    // Bounces on her toes.
    const b = Math.abs(Math.sin(time * 4.2));
    out[P.py] += b * 0.035 - 0.015;
  } else if (id === 'ramjack') {
    // Ticks like clockwork: a stepped bob.
    const s = Math.floor(time * 4) / 4;
    out[P.py] += Math.sin(s * 3) * 0.012;
    out[P.hdY] += Math.sin(s * 1.3) * 0.08;
  } else if (id === 'ironroot') {
    out[P.spZ] += Math.sin(time * 0.8) * 0.03;
  } else if (id === 'foldwalker') {
    out[P.hdY] += Math.sin(time * 0.6) * 0.1;
  } else if (id === 'tessel') {
    out[P.wR] += Math.sin(time * 1.7) * 0.08;
  }
}

function walkLegs(out: Pose, ps: PoseSet, d: Dims, phase: number, stride: number, lift: number) {
  const s = Math.sin(phase), c = Math.cos(phase);
  legIK(out, 0, ps.lead + stride * s, Math.max(0, c) * lift, d);
  legIK(out, 1, ps.rear - stride * s, Math.max(0, -c) * lift, d);
}

function attack(out: Pose, id: FighterId, ps: PoseSet, d: Dims, fs: FighterState, def: MoveDef, t: number, time: number, info: AnimInfo) {
  const k = ps.keys[def.anim];
  const s = Math.max(1, def.startup || 0), a = Math.max(1, def.active || 0), r = Math.max(1, def.recovery || 0);
  const slot = fs.move as MoveSlot;
  const crouchSlot = slot === 'crouchLight' || slot === 'crouchHeavy';
  const airSlot = slot === 'airLight' || slot === 'airHeavy';
  const base = crouchSlot ? ps.crouch : airSlot || fs.y > 0.3 ? ps.fall : ps.stance;
  info.rate = 30;
  info.limb = ANIM_LIMB[def.anim];
  // Punches close the fists; powers come from an open palm.
  const palm = def.anim === 'cast' || def.anim === 'crown' || def.anim === 'throw';
  info.openL = palm ? 0.6 : 0; info.openR = palm ? 1 : 0;
  let hit = k.h;
  if (def.anim === 'flurry') hit = Math.floor(t / 4) % 2 === 0 ? k.h : k.h2;

  if (t < s) {
    const u = t / s;
    info.phase = 0; info.u = u;
    if (u < 0.65) lerpPose(out, base, k.a, ease(u / 0.65));
    else lerpPose(out, k.a, hit, easeOut((u - 0.65) / 0.35));
    info.swing = u < 0.6 ? 0 : (u - 0.6) / 0.4;
    if (def.anim === 'crown') {
      // Gathering power: a tremble that grows.
      const tr = 0.03 * u;
      out[P.chX] += Math.sin(time * 47) * tr;
      out[P.aLz] += Math.sin(time * 53) * tr;
      out[P.aRz] += Math.sin(time * 41) * tr;
    }
    if (def.anim === 'vanish') info.vis = 1 - ease((u - 0.45) / 0.55);
  } else if (t < s + a) {
    const u = (t - s) / a;
    info.phase = 1; info.u = u;
    out.set(hit);
    if (def.anim === 'flurry') {
      // Each jab snaps out and back.
      const f = (t % 4) / 4;
      lerpPose(tmp, k.a, hit, f < 0.5 ? f * 2 : 1 - (f - 0.5));
      out.set(tmp);
    }
    if (def.anim === 'spin') out[P.yaw] = (t - s) * 0.55;
    if (def.anim === 'crown') {
      // A long art: keep the body working through every hit.
      if (id === 'zephyra') out.set(Math.floor(t / 5) % 2 === 0 ? ps.keys.flurry.h : ps.keys.flurry.h2);
      else if (id === 'ramjack') { out.set(ps.dash); walkLegs(out, ps, d, time * 16, 0.32, 0.18); out[P.aLx] = 1.2; out[P.aRx] = 1.2; out[P.eL] = 1.6; out[P.eR] = 1.6; }
      else {
        const pulse = Math.sin((t - s) * 0.7);
        out[P.spX] += pulse * 0.08;
        out[P.aRx] += pulse * 0.25;
        out[P.chY] += pulse * 0.15;
      }
    }
    info.swing = 1;
    if (def.anim === 'vanish') info.vis = 0;
  } else {
    const u = clamp01((t - s - a) / r);
    info.phase = 2; info.u = u;
    if (def.anim === 'spin') {
      // Finish the turn rather than unwinding it.
      lerpPose(out, hit, base, ease(u));
      const spun = a * 0.55, whole = Math.ceil(spun / (Math.PI * 2)) * Math.PI * 2;
      out[P.yaw] = spun + (whole - spun) * easeOut(u);
    } else lerpPose(out, hit, base, ease(u));
    info.swing = 1 - clamp01(u / 0.4);
    if (def.anim === 'vanish') info.vis = ease(u / 0.6);
    info.rate = 20;
  }
  // In a crouch or in the air, an upper-body move keeps the legs it has.
  if (crouchSlot && def.anim !== 'sweep' && def.anim !== 'uppercut' && def.anim !== 'vanish') copyLegs(out, ps.crouch);
  if (airSlot && def.anim !== 'airkick' && def.anim !== 'dive' && def.anim !== 'spin') copyLegs(out, ps.fall);
  if (airSlot) out[P.py] = Math.max(out[P.py], 0);

  // Longer reach than the animation gives: step in further.
  const extra = (def.reach || 0) - BASE_REACH[def.anim];
  if (extra > 0 && info.phase >= 0) {
    const w = info.phase === 0 ? clamp01((info.u - 0.6) / 0.4) : info.phase === 1 ? 1 : 1 - ease(info.u);
    if (!airSlot) out[P.px] += Math.min(0.35, extra * 0.3) * w;
  }
  if (LIGHT_SLOTS.has(slot) && def.anim !== 'flurry') info.swing *= 0.5;
}

function winWiggle(out: Pose, id: FighterId, time: number, k: number) {
  const s = Math.sin(time * 3), f = Math.sin(time * 14);
  switch (id) {
    case 'ironroot': out[P.chX] += Math.sin(time * 2) * 0.02 * k; void f; break; // breathes like a bellows
    case 'zephyra': out[P.py] += Math.abs(Math.sin(time * 5)) * 0.06 * k; out[P.aLz] += s * 0.4 * k; break; // hops and waves
    case 'helia': out[P.hdY] += s * 0.1 * k; break;
    case 'foldwalker': out[P.spX] += Math.sin(time * 1.2) * 0.04 * k; break;
    case 'tessel': out[P.aRz] += s * 0.15 * k; break;
    case 'ramjack': out[P.hdY] += Math.sin(Math.floor(time * 3) * 2) * 0.12 * k; break;
  }
}
