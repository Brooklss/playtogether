/**
 * Moving about in the guard. The front foot reaches, the rear one closes up
 * behind it; going back it is the other way round. The feet never cross, the
 * hips stay turned, and the rival is never shown an open chest. How much of it
 * is bounce, how much is weight and how much is sway is each hero's own.
 *
 * The phase runs with the ground covered (backwards when the hero goes back),
 * so a foot that is on the floor stays where it is.
 */
import type { FighterId } from '../config/fighters';
import type { AnimInfo } from './poses';
import { P, legIK, type Dims, type Pose } from './rig';

interface Manner {
  /** Metres covered by one cycle standing still, and more per m/s. */
  long: number; faster: number;
  /** How high the feet come, and how far the body rises off them (m). */
  lift: number; bounce: number;
  /** Lower than in the stance (m); swing of the trunk from side to side, and of the shoulders round it (radians). */
  low: number; sway: number; roll: number;
  /** The guard moves with the steps (radians). */
  hands: number;
}
const MANNER: Record<FighterId, Manner> = {
  // a wall coming closer: long, flat, every step set down with the shoulder over it
  ironroot: { long: 0.53, faster: 0.10, lift: 0.055, bounce: 0.012, low: 0.02, sway: 0.09, roll: 0.13, hands: 0.1 },
  // on her toes, both feet off the floor half the time
  zephyra: { long: 0.52, faster: 0.12, lift: 0.075, bounce: 0.05, low: 0.03, sway: 0.03, roll: 0.09, hands: 0.16 },
  // a kickboxer's rhythm, upright, light on the front foot
  helia: { long: 0.43, faster: 0.12, lift: 0.06, bounce: 0.032, low: 0, sway: 0.02, roll: 0.06, hands: 0.07 },
  // level as water: the point of the spear does not move
  foldwalker: { long: 0.57, faster: 0.11, lift: 0.035, bounce: 0.004, low: 0.05, sway: 0, roll: 0.03, hands: 0 },
  // low, rocking from one foot to the other, never quite where she was
  tessel: { long: 0.48, faster: 0.12, lift: 0.07, bounce: 0.024, low: 0.07, sway: 0.17, roll: 0.16, hands: 0.24 },
  // short and stamping, shoulders rolling behind the fists
  ramjack: { long: 0.45, faster: 0.10, lift: 0.045, bounce: 0.018, low: 0.03, sway: 0.06, roll: 0.17, hands: 0.12 },
  thunderhead: { long: 0.57, faster: 0.11, lift: 0.045, bounce: 0.01, low: 0.03, sway: 0.03, roll: 0.05, hands: 0 },
  // one foot in front of the other, toes first, the arms keeping the balance
  highwire: { long: 0.55, faster: 0.12, lift: 0.085, bounce: 0.03, low: 0.0, sway: 0.08, roll: 0.05, hands: 0.3 },
};

const TAU = Math.PI * 2;
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** Metres (hero's scale) that one cycle covers at speed `v`. */
export const shuffleCycle = (id: FighterId, v: number) => MANNER[id].long + MANNER[id].faster * Math.abs(v);

/** The share of a cycle in which each foot is in the air: the front one first. */
const SWING = [[0.02, 0.42], [0.44, 0.86]] as const;

export function shuffle(out: Pose, id: FighterId, phase: number, v: number, lead: number, rear: number, shaft: boolean, d: Dims, info: AnimInfo, t: number) {
  const m = MANNER[id], far = shuffleCycle(id, v), c = phase / TAU - Math.floor(phase / TAU), back = v < 0;
  const s = Math.sin(phase), k = Math.cos(phase);
  // the push: down between the steps, up while the feet pass
  const up = Math.abs(Math.sin(phase + 0.35));
  out[P.py] += m.bounce * (up * 1.6 - 0.8) - m.low;
  out[P.px] += (back ? -0.035 : 0.05) + 0.02 * k;
  out[P.spX] += (back ? -0.05 : 0.07) + 0.03 * k; out[P.chX] -= 0.015 * k;
  out[P.spZ] += m.sway * s; out[P.pelZ] -= m.sway * 0.35 * s;
  out[P.pelY] += m.roll * 0.45 * k; out[P.chY] -= m.roll * k;
  if (!shaft) { out[P.aLx] += m.hands * 0.5 * s; out[P.eL] -= m.hands * 0.7 * s; out[P.aRx] -= m.hands * 0.5 * s; out[P.eR] += m.hands * 0.6 * s; out[P.aLz] += m.hands * 0.25 * k; out[P.aRz] -= m.hands * 0.25 * k; }
  else { out[P.spP] -= 0.02 * k; }
  for (let i = 0; i < 2; i++) {
    const [a, b] = SWING[i], u = c <= a ? 0 : c >= b ? 1 : (c - a) / (b - a), mid = (a + b) / 2;
    // on the floor it rides back with it; in the air it goes ahead by the whole cycle
    const z = far * (ease(u) - (c - mid) - 0.5) * ease((t + 1) / 9), // (out of the stance, not into the middle of a stride)
      h = Math.sin(Math.PI * u) * m.lift, on = u > 0 && u < 1;
    legIK(out, i as 0 | 1, (i ? rear : lead) + z, h, d);
    // off the floor heel first, on to it toes up (going back: toes last off, toes first on)
    const o = i ? P.fR : P.fL;
    if (on) out[o] += back ? 0.3 * Math.sin(Math.PI * u) : 0.42 * Math.sin(Math.PI * Math.min(1, u * 1.6)) * (1 - u) - 0.16 * Math.sin(Math.PI * Math.max(0, u * 2 - 1));
    if (i === 1) out[o] += 0.1 + 0.16 * Math.max(0, z); // the rear heel is never quite down
  }
  info.legs = 120; info.rate = 34;
}
