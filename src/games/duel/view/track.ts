/**
 * A short piece of choreography: poses at given ticks, played one into the
 * next. Used for everything longer than a single blow (taunts, finishers).
 */
import type { AnimInfo } from './poses';
import type { Hand } from './hands';
import { POSE_N, type Pose } from './rig';

export interface Key {
  t: number;
  p: Pose;
  /** A blow: gathers speed and arrives hard. Otherwise the way there is eased at both ends. */
  hit?: boolean;
  /** Both hands, if they change here. */
  l?: Hand; r?: Hand;
  /** Metres to stand from the rival, and to be off the floor. */
  gap?: number; up?: number;
  /** Which limb strikes (for the swing trail). */
  limb?: number;
  /** Feet are not on the floor. */
  air?: boolean;
  /** How much the head follows the rival (default 0.8), how fast the body answers. */
  look?: number; rate?: number;
}

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export function play(out: Pose, K: readonly Key[], t: number, info: AnimInfo) {
  let n = 1;
  while (n < K.length - 1 && t >= K[n].t) n++;
  const A = K[n - 1], B = K[n], x = Math.min(1, Math.max(0, (t - A.t) / Math.max(1, B.t - A.t)));
  const u = B.hit ? x * x * (1.5 - 0.5 * x) : ease(x);
  for (let i = 0; i < POSE_N; i++) out[i] = A.p[i] + (B.p[i] - A.p[i]) * u;
  const near = x > 0.35 ? B : A;
  if (near.l !== undefined) info.handL = near.l;
  if (near.r !== undefined) info.handR = near.r;
  info.handRate = B.hit ? 40 : 18;
  info.look = (A.look ?? 0.8) + ((B.look ?? 0.8) - (A.look ?? 0.8)) * x;
  info.rate = B.hit ? 75 : near.rate ?? 28;
  info.planted = !(A.air && x < 0.85) && !(B.air && x > 0.25);
  info.up = (A.up ?? 0) + ((B.up ?? 0) - (A.up ?? 0)) * (B.hit ? x * x : ease(x));
  if (A.gap !== undefined || B.gap !== undefined) {
    const a = A.gap ?? B.gap!, b = B.gap ?? A.gap!;
    info.close = 1; info.gap = a + (b - a) * u;
  }
  if (B.hit && x > 0.4) { info.swing = 1; info.limb = B.limb ?? info.limb; } else if (A.hit) { info.swing = Math.max(0, 1 - (t - A.t) / 7); info.limb = A.limb ?? info.limb; }
}
