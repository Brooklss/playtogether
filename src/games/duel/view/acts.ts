/**
 * What a hero does between and around the blows: the small restless things of
 * standing ready, showing off, locking arms with the rival, bursting out of a
 * beating, handling things that lie about, and swaying on their feet when it
 * is over. (Reactions, entrances and victories are in moments.ts.)
 */
import type { FighterId } from '../config/fighters';
import { GRAB } from '../sim/props';
import type { FinaleKey } from './finaleplan';
import { Hand, chance } from './hands';
import type { AnimInfo } from './poses';
import { P, POSE_N, legIK, lerpPose, makePose, type Dims, type Pose, type PoseSpec } from './rig';
import { play, type Key } from './track';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
/** Up from 0 at `a` to 1 at `b`, down again from `c` to `e`. */
const pulse = (t: number, a: number, b: number, c: number, e: number) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (e - c)));

export interface Acts {
  clash: { hold: Pose; win: Pose; lose: Pose; shove: Pose };
  gather: Pose; burst: Pose;
  dazed: Pose; catching: Pose;
  taunt: Key[];
  stoop: Pose; carry: Pose; cock: Pose; hurl: Pose; lift: Pose; lob: Pose;
}

type Mk = (o: PoseSpec) => Pose;

export function buildActs(id: FighterId, S: PoseSpec, d: Dims): Acts {
  const mk: Mk = (o) => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, ...o }, d);
  const py = S.py ?? 0, lead = S.fl![0], rear = S.fr![0], leg = (d.L1 + d.L2) / 0.83, low = -0.38 * leg;
  const shaft = id === 'foldwalker' || id === 'thunderhead';
  const none: PoseSpec = { grL: 0 };
  // ---- something a metre wide, held up by its two sides
  const arms: PoseSpec = { ...none, aLx: 2.62, aLz: 0.3, aLy: 0.05, eL: 0.5, aLb: 0.5, aRx: 2.62, aRz: 0.3, aRy: 0.05, eR: 0.5, aRb: 0.5 };
  return {
    clash: locked(id, mk, py),
    gather: mk({ ...(shaft ? {} : none), py: py - 0.16, px: -0.02, spX: 0.5, chX: 0.2, hdX: 0.3, pelY: -0.1, chY: 0, aLx: 0.9, aLz: 0.12, aLy: -0.7, eL: 2.0, aRx: 0.85, aRz: 0.12, aRy: -0.7, eR: 2.0, ...(shaft ? { spP: 1.3, spW: 0.4, aRx: 0.7, eR: 1.6, grD: 0.4 } : {}), fl: [0.2, 0], fr: [-0.2, 0] }),
    burst: mk({ ...none, py: py + 0.02, px: 0.04, spX: -0.26, chX: -0.24, hdX: -0.3, pelY: -0.75, chY: -0.4, aLx: 0.3, aLz: 1.62, eL: 0.18, aLt: -0.6, aLb: 0.5, aRx: 0.2, aRz: 1.62, eR: 0.2, aRt: -0.6, aRb: 0.5, ...(shaft ? { spP: 0.5, spW: -1.5 } : {}), tLz: 0.16, tRz: 0.16, fl: [0.36, 0], fr: [-0.36, 0] }),
    // Beaten: everything hangs, the knees hold because they are locked in against each other.
    dazed: mk({ ...none, px: 0.02, py: -0.1, pelX: -0.06, pelY: -0.35, chY: 0.1, spX: 0.34, chX: 0.24, hdX: 0.5, aLx: 0.22, aLz: 0.1, aLy: -0.1, eL: 0.34, aRx: 0.12, aRz: 0.16, eR: 0.42, tLz: 0.02, tRz: 0.02, fl: [0.17, 0], fr: [-0.19, 0],
      ...(shaft ? { spX: 0.42, aRx: 1.3, aRz: 0.3, eR: 0.75, spP: 1.5, spW: 0, slide: 0, grL: 1, grD: 0.2, fl: [0.12, 0], fr: [-0.24, 0] } : {}) }),
    catching: mk({ ...none, px: -0.1, py: -0.16, pelY: -0.2, chY: 0.25, spX: 0.16, spZ: 0.16, chX: 0.12, hdX: 0.3, hdZ: 0.25, aLx: 0.75, aLz: 0.75, eL: 0.5, aRx: -0.1, aRz: 0.65, eR: 0.5, fl: [0.1, 0], fr: [-0.4, 0],
      ...(shaft ? { spX: 0.3, aRx: 1.35, aRz: 0.45, eR: 0.5, spP: 1.45, spW: 0, slide: 0, aLx: 0.6, aLz: 0.7, eL: 0.5 } : {}) }),
    taunt: taunts(id, mk, mk({}), py),
    // ---- things picked up: down with the knees, up with the legs, carried over the head
    stoop: mk({ ...arms, py: low * 1.2, px: 0.1, pelY: 0, chY: 0, spX: 0.72, chX: 0.14, hdX: -0.3, aLx: 1.05, aRx: 1.05, eL: 0.3, eR: 0.3, aLz: 0.32, aRz: 0.32, aLb: 0, aRb: 0, aLt: -0.3, aRt: -0.3, tLz: 0.22, tRz: 0.22, fl: [0.22, 0], fr: [-0.2, 0.04] }),
    carry: mk({ ...arms, py: py - 0.04, px: 0, pelY: -0.12, chY: 0, spX: -0.03, chX: -0.05, hdX: 0.05, tLz: 0.12, tRz: 0.12, fl: [0.2, 0], fr: [-0.2, 0] }),
    // straight: back over the rear shoulder, then heaved flat with the whole trunk
    cock: mk({ ...arms, py: py - 0.12, px: -0.14, pelY: -0.55, chY: -0.4, spX: -0.16, chX: -0.1, aLx: 2.35, eL: 0.95, aRx: 2.3, eR: 1.35, fl: [lead, 0.03], fr: [rear - 0.1, 0] }),
    hurl: mk({ ...none, py: py - 0.14, px: 0.26, pelY: 0.25, chY: 0.3, spX: 0.46, chX: 0.1, aLx: 1.7, aLz: 0.26, eL: 0.14, aLb: 0.5, aRx: 1.75, aRz: 0.24, eR: 0.08, aRb: 0.6, fl: [lead + 0.28, 0], fr: [rear + 0.04, 0.06] }),
    // lobbed: dipped under it, bent right back, and let go at the top
    lift: mk({ ...arms, py: py - 0.18, px: -0.08, pelY: -0.1, chY: 0, spX: -0.3, chX: -0.2, hdX: -0.15, aLx: 2.95, eL: 0.95, aRx: 2.95, eR: 0.95, fl: [lead, 0], fr: [rear - 0.04, 0] }),
    lob: mk({ ...none, py: 0.03, px: 0.12, pelY: 0, chY: 0.05, spX: 0.1, chX: 0.04, hdX: -0.25, aLx: 2.45, aLz: 0.3, eL: 0.12, aLb: 0.2, aRx: 2.45, aRz: 0.3, eR: 0.12, aRb: 0.2, fl: [lead + 0.12, 0.05], fr: [rear + 0.08, 0.1] }),
  };
}

// ------------------------------------------------------------------ the clash

/** Locked together, winning it, losing it, and the last push that throws the loser off. */
function locked(id: FighterId, mk: Mk, py: number): Acts['clash'] {
  const down: PoseSpec = { px: 0.12, py: py - 0.16, spX: 0.44, chX: 0.08, hdX: -0.1, pelY: -0.35, chY: 0.1, fl: [0.4, 0], fr: [-0.5, 0.03] };
  const arms: PoseSpec = (() => {
    switch (id) {
      // shoulder and both stone forearms, like shutting a door on somebody
      case 'ironroot': return { chY: -0.35, spZ: 0.16, aLx: 1.05, aLz: 0.55, aLy: -0.35, eL: 1.55, aRx: 1.25, aRz: 0.25, aRy: -0.1, eR: 1.2 };
      // daggers crossed at the guard, points up
      case 'zephyra': return { aLx: 1.45, aLz: 0.12, aLy: -0.35, eL: 0.95, flL: 1, aRx: 1.4, aRz: 0.12, aRy: -0.35, eR: 0.9, flR: 1 };
      // lead forearm across, the other hand behind it
      case 'helia': return { aLx: 1.3, aLz: 0.5, aLy: -0.55, eL: 1.35, aRx: 1.3, aRz: 0.1, aRy: -0.2, eR: 1.05, aRb: 0.9, aRt: 0.4 };
      case 'tessel': return { py: py - 0.22, aLx: 1.35, aLz: 0.35, aLy: -0.5, eL: 1.45, aRx: 1.35, aRz: 0.35, aRy: -0.5, eR: 1.4 };
      // both palms against the rival's, elbows driven by the pistons
      case 'ramjack': return { chY: 0, aLx: 1.35, aLz: 0.4, eL: 0.95, aLb: 1.0, aLt: 0.7, aRx: 1.35, aRz: 0.4, eR: 0.95, aRb: 1.0, aRt: 0.7 };
      // a length of cable pulled taut between both fists, and the rival's weight in the middle of it
      case 'highwire': return { py: py - 0.18, chY: 0, aLx: 1.5, aLz: 0.62, aLy: 0.1, eL: 0.7, aRx: 1.35, aRz: 0.62, aRy: 0.1, eR: 0.85 };
      default: return { chY: 0.05, aRx: 1.05, aRz: 0.4, eR: 0.85, spP: 1.15, spW: 0.65, slide: -0.12, grL: 1, grD: 0.46 };
    }
  })();
  const reach: PoseSpec = id === 'foldwalker' || id === 'thunderhead' ? { aRx: 1.45, eR: 0.3 } : { aLx: 1.65, eL: Math.max(0.35, (arms.eL ?? 1) * 0.45), aRx: 1.65, eR: Math.max(0.3, (arms.eR ?? 1) * 0.4) };
  return {
    hold: mk({ ...down, ...arms }),
    win: mk({ ...down, ...arms, px: 0.26, py: (arms.py ?? py - 0.16) - 0.03, spX: 0.62, chX: 0.12, eL: (arms.eL ?? 1) * 0.72, eR: (arms.eR ?? 1) * 0.72, fl: [0.56, 0], fr: [-0.46, 0.06] }),
    lose: mk({ ...down, ...arms, px: -0.2, py: (arms.py ?? py - 0.16) - 0.08, spX: -0.12, chX: 0.02, hdX: -0.05, eL: (arms.eL ?? 1) * 1.25, eR: (arms.eR ?? 1) * 1.25, fl: [0.26, 0.02], fr: [-0.52, 0] }),
    shove: mk({ ...down, ...arms, ...reach, px: 0.3, py: py - 0.12, spX: 0.4, chY: 0.2, fl: [0.6, 0], fr: [-0.36, 0.07] }),
  };
}

/** `lead`: -1 = being pushed over, 1 = pushing the rival over. `left`: 1 at the start, 0 when it is decided. */
export function clash(out: Pose, a: Acts, id: FighterId, t: number, lead: number, left: number, vx: number, time: number, d: Dims, info: AnimInfo) {
  const k = Math.min(1, Math.abs(lead)), c = a.clash, strain = 0.35 + 0.65 * (1 - left);
  lerpPose(out, c.hold, lead > 0 ? c.win : c.lose, ease(k) * 0.55 + k * 0.45);
  // Muscles shaking under load, more and more; and slow heaves that gain and lose a hand's breadth.
  const shake = strain * (1 + 0.5 * k) * 0.02, heave = Math.sin(time * 3.4) * 0.6 + Math.sin(time * 5.3 + 1) * 0.4;
  out[P.aLx] += shake * Math.sin(time * 71); out[P.aRx] += shake * Math.sin(time * 67 + 1); out[P.eL] += shake * 1.6 * Math.sin(time * 83); out[P.eR] += shake * 1.6 * Math.sin(time * 79 + 2);
  out[P.chX] += shake * 0.8 * Math.sin(time * 59) + heave * 0.03; out[P.hdZ] += shake * Math.sin(time * 53); out[P.px] += heave * 0.025; out[P.py] -= Math.abs(heave) * 0.012;
  out[P.spZ] += 0.04 * Math.sin(time * 2.1);
  // The feet lose their hold in turn, slide back and dig in again.
  const w = (time * (0.7 + 0.5 * strain)) % 1, side = Math.floor(time * (0.7 + 0.5 * strain)) % 2, slip = (lead < 0 ? 0.09 : 0.045) * strain * (w < 0.25 ? ease(w / 0.25) : 1 - ease((w - 0.55) / 0.3)), lift = w > 0.55 && w < 0.85 ? 0.04 * Math.sin(((w - 0.55) / 0.3) * Math.PI) : 0;
  const base = lead > 0 ? c.win : c.lose, fz = (o: number) => d.L1 * Math.sin(base[o]) + d.L2 * Math.sin(base[o] - base[o + 2]) + base[P.px], hz = (o: number) => d.L1 * Math.sin(c.hold[o]) + d.L2 * Math.sin(c.hold[o] - c.hold[o + 2]) + c.hold[P.px];
  legIK(out, 0, hz(P.tLx) + (fz(P.tLx) - hz(P.tLx)) * k - (side ? 0 : slip), side ? 0 : lift, d);
  legIK(out, 1, hz(P.tRx) + (fz(P.tRx) - hz(P.tRx)) * k - (side ? slip : 0), side ? lift : 0, d);
  info.handL = info.handR = id === 'ramjack' ? Hand.Spread : Hand.Fist; if (id === 'helia') info.handR = Hand.Guard;
  info.flexL = info.flexR = id === 'ramjack' ? 0.12 * Math.sin(time * 9) : 0;
  info.rate = t < 5 ? 70 : 24; info.look = 1; info.life = 0; info.glow = 0.5 * strain; info.planted = Math.abs(vx) < 2;
}

// ------------------------------------------------------------------ burst

/** Three ticks to gather, then everything thrown outwards, and straight back to guard by `len`. */
export function burst(out: Pose, a: Acts, stance: Pose, t: number, len: number, info: AnimInfo) {
  if (t < 2) out.set(a.gather);
  else if (t < 9) out.set(a.burst);
  else lerpPose(out, a.burst, stance, ease((t - 9) / Math.max(6, len - 11)));
  if (t >= 3 && t < 12) { out[P.chX] += 0.03 * Math.sin(t * 2.6); out[P.py] += 0.03 * pulse(t, 3, 5, 6, 12); }
  info.handL = info.handR = t < 2 ? Hand.Fist : t < 14 ? Hand.Spread : info.handL; info.handRate = 60;
  info.rate = t < 9 ? 90 : 30; info.look = t < 9 ? 0.2 : 0.8; info.glow = 1.8 * (1 - ease((t - 6) / 14));
}

// ------------------------------------------------------------------ dazed

/** On their feet and nothing more. `lead`: the free foot; every few seconds the balance goes and is caught. */
export function dazed(out: Pose, a: Acts, id: FighterId, stance: Pose, t: number, d: Dims, info: AnimInfo) {
  const slow = t * 0.045, shaft = id === 'foldwalker' || id === 'thunderhead';
  const x = Math.sin(slow), y = Math.sin(slow * 1.63 + 0.8), fall = pulse((t + 34) % 104, 74, 84, 88, 104);
  if (t < 14) lerpPose(out, stance, a.dazed, ease(t / 14)); else out.set(a.dazed);
  for (let i = 0; i < POSE_N; i++) out[i] += (a.catching[i] - out[i]) * fall;
  const s = 1 - fall * 0.7;
  out[P.px] += 0.075 * x * s; out[P.py] -= 0.035 * Math.max(0, y) + 0.05 * fall; out[P.pelZ] += 0.07 * y * s; out[P.spZ] += 0.11 * y * s; out[P.spX] += 0.09 * x * s; out[P.chY] += 0.12 * x;
  out[P.hdX] += 0.14 * Math.sin(slow * 1.2 - 0.9); out[P.hdZ] += 0.24 * Math.sin(slow - 0.7); out[P.hdY] += 0.16 * y;
  // arms hang from the shoulders and swing late
  const la = Math.sin(slow - 0.9), lb = Math.sin(slow * 1.63 - 0.2);
  out[P.aLx] += 0.16 * la * s; out[P.aLz] += 0.09 * lb * s; out[P.eL] += 0.08 * la;
  if (!shaft) { out[P.aRx] += 0.15 * la * s; out[P.aRz] -= 0.08 * lb * s; out[P.eR] += 0.08 * la; } else { out[P.spP] += 0.05 * x; out[P.spW] += 0.06 * y; }
  // heavy breath
  const b = Math.sin(t * 0.115); out[P.chX] += 0.05 * b; out[P.aLz] += 0.025 * b; out[P.aRz] += 0.025 * b;
  const stepping = fall > 0.02 && fall < 0.98 ? 0.05 * Math.sin(fall * Math.PI) : 0;
  legIK(out, 0, 0.17 - 0.07 * fall, 0, d); legIK(out, 1, -0.19 - 0.21 * fall, stepping, d);
  info.handL = fall > 0.4 ? Hand.Spread : Hand.Relaxed; info.handR = Hand.Relaxed; info.handRate = 9; info.life = 0.6;
  info.look = 0.12; info.lookX = 0.35; info.rate = t < 10 ? 20 : 11;
  if (shaft) { info.plantW = ease((t - 6) / 10); info.plantZ = 0.36; }
}

// ------------------------------------------------------------------ taunts

/** About fifty ticks each, in and out of the stance. */
function taunts(id: FighterId, mk: Mk, stance: Pose, py: number): Key[] {
  const up: PoseSpec = { fl: [0.17, 0], fr: [-0.17, 0], pelY: -0.35, chY: 0.05 };
  switch (id) {
    // Raps twice on his own stone forearm, as one tests a wall, listens, and nods: solid.
    case 'ironroot': {
      const wall: PoseSpec = { ...up, pelY: -0.75, chY: -0.35, py: -0.07, spX: 0.06, chX: 0.02, hdZ: 0.16, hdX: 0.12, aLx: 1.05, aLz: 0.45, aLy: -0.55, eL: 1.5, aRz: 0.42 };
      const off = mk({ ...wall, aRx: 1.05, aRy: -0.35, eR: 1.75 }), on = mk({ ...wall, aRx: 1.15, aRy: -0.62, eR: 1.38 });
      return [{ t: 0, p: stance }, { t: 11, p: off, l: Hand.Fist, r: Hand.Fist, look: 0.1 }, { t: 15, p: on, hit: true, look: 0.1 }, { t: 20, p: off, look: 0.1 }, { t: 24, p: on, hit: true, look: 0.1 },
        { t: 33, p: mk({ ...wall, hdZ: 0.3, hdX: 0.1, aRx: 0.75, aRy: -0.2, eR: 1.7 }), r: Hand.Relaxed, look: 0.3 }, { t: 39, p: mk({ ...wall, py: -0.09, hdX: 0.4, hdZ: 0, aLx: 0.7, eL: 1.2, aRx: 0.5, eR: 1.3 }), l: Hand.Relaxed, r: Hand.Relaxed, look: 0.7 }, { t: 50, p: stance, l: Hand.Ready, r: Hand.Ready }];
    }
    // Holds one blade up as a mirror and puts a stray hair back with the other hand.
    case 'zephyra': return [{ t: 0, p: stance }, { t: 12, p: mk({ ...up, py: -0.02, spX: -0.04, spZ: -0.1, roll: 0.03, hdX: 0.05, aLx: 1.35, aLz: 0.2, aLy: -0.15, eL: 1.3, aLt: -0.4, flL: 1, aRx: 0.4, aRz: 0.5, eR: 1.6 }), look: 0.35 },
      { t: 24, p: mk({ ...up, py: -0.015, spX: -0.06, spZ: -0.12, roll: 0.04, hdX: 0.1, hdZ: -0.18, aLx: 1.42, aLz: 0.2, aLy: -0.18, eL: 1.35, aLt: -0.5, flL: 1, aRx: 1.45, aRz: 0.85, aRy: 0.1, eR: 2.3 }), look: 0.2 },
      { t: 34, p: mk({ ...up, py: -0.02, spX: -0.04, spZ: -0.1, roll: 0.04, hdX: -0.05, hdZ: 0.14, aLx: 1.38, aLz: 0.2, aLy: -0.2, eL: 1.25, aLt: -0.3, flL: 1, aRx: 1.3, aRz: 1.1, aRy: 0.2, eR: 1.9 }), look: 0.35 }, { t: 40, p: mk({ py: py + 0.03, spX: 0.1, aLx: 1.2, eL: 0.8, flL: 2, aRx: 0.2, aRz: 0.8, eR: 1.4, flR: 1 }), rate: 40 }, { t: 50, p: mk({ flL: 2, flR: 2 }) }];
    // Shades her eyes, as if the rival were something small on the horizon, and drifts up on tiptoe for a better view.
    case 'helia': {
      const far: PoseSpec = { ...up, pelY: -0.55, py: 0, spX: 0.06, chX: -0.04, hdX: 0.02, aRx: 1.28, aRz: 0.72, aRy: -0.2, eR: 2.2, aRt: 1.3, aRb: -0.15, aLx: -0.28, aLz: 0.72, aLy: -0.35, eL: 1.5, aLb: 0.5 };
      return [{ t: 0, p: stance }, { t: 12, p: mk(far), l: Hand.Ready, r: Hand.Blade, look: 0.9 }, { t: 26, p: mk({ ...far, py: 0.0, px: 0.06, spX: 0.16, hdX: -0.05, tLx: 0.1, fl: undefined, fr: undefined, kL: 0.25, fL: 0.7, tRx: -0.12, kR: 0.35, fR: 0.8 }), up: 0.12, air: true, l: Hand.Ready, r: Hand.Blade, look: 0.9 },
        { t: 37, p: mk({ ...far, spX: -0.08, hdZ: 0.14, aRx: 1.3, aRz: 0.75, aRy: 0.1, eR: 1.2, aRt: 0.4, fl: undefined, fr: undefined, tLx: 0.12, kL: 0.25, fL: 0.6, tRx: -0.08, kR: 0.3, fR: 0.7 }), up: 0.08, air: true, l: Hand.Ready, r: Hand.Relaxed }, { t: 50, p: stance, l: Hand.Ready, r: Hand.Ready }];
    }
    // Leans on the upright spear and consults a watch that is not there; one foot taps.
    case 'foldwalker': {
      const lean: PoseSpec = { ...up, py: -0.03, px: -0.03, spX: 0.02, spZ: 0.14, roll: -0.04, aRx: 1.15, aRz: 0.4, eR: 0.85, spP: 1.52, spW: 0, slide: 0.05, grL: 0 };
      const watch: PoseSpec = { ...lean, hdX: 0.4, aLx: 1.0, aLz: 0.18, aLy: -0.4, eL: 1.55, aLt: -0.9 };
      return [{ t: 0, p: stance }, { t: 11, p: mk({ ...lean, aLx: 0.3, aLz: 0.35, eL: 0.8 }), l: Hand.Relaxed }, { t: 21, p: mk(watch), l: Hand.Carry, look: 0.1 }, { t: 26, p: mk({ ...watch, fl: undefined, tLx: 0.3, kL: 0.26, fL: -0.24 }), l: Hand.Carry, look: 0.1 }, { t: 30, p: mk(watch), l: Hand.Carry, look: 0.1 },
        { t: 34, p: mk({ ...watch, fl: undefined, tLx: 0.3, kL: 0.26, fL: -0.24 }), l: Hand.Carry, look: 0.4 }, { t: 39, p: mk({ ...lean, hdZ: 0.12, aLx: 0.7, aLz: 0.7, eL: 1.1, aLt: -0.7 }), l: Hand.Spread, look: 0.9 }, { t: 50, p: stance, l: Hand.Grip }];
    }
    // Measures the rival up between two outstretched fingers, one eye behind them, and shrinks the gap to nothing.
    case 'tessel': {
      const eye: PoseSpec = { ...up, py: -0.05, spX: 0.02, hdZ: 0.2, aRx: 1.55, aRz: 0.05, aRy: 0.15, eR: 0.35, aRt: 0.5, aLx: -0.2, aLz: 0.6, aLy: -0.3, eL: 1.45 };
      return [{ t: 0, p: stance }, { t: 12, p: mk(eye), l: Hand.Ready, r: Hand.Claw, look: 1 }, { t: 24, p: mk({ ...eye, px: 0.05, spX: 0.1, aRx: 1.62, eR: 0.25 }), l: Hand.Ready, r: Hand.Claw, look: 1 },
        { t: 30, p: mk({ ...eye, px: 0.05, spX: 0.1, aRx: 1.62, eR: 0.25 }), l: Hand.Ready, r: Hand.Ready, look: 1 }, { t: 38, p: mk({ ...eye, hdZ: -0.1, spZ: -0.08, aRx: 1.2, aRz: 0.55, aRy: 0.3, eR: 1.1, aRt: -0.6 }), l: Hand.Ready, r: Hand.Spread, look: 0.9 }, { t: 50, p: stance, l: Hand.Guard, r: Hand.Guard }];
    }
    // Yanks a starter cord at his hip, once, twice; it catches, and the whole suit shakes.
    case 'ramjack': {
      const at: PoseSpec = { py: -0.11, pelY: -0.3, spX: 0.3, hdX: 0.15, aLx: 0.6, aLz: 0.3, aLy: -0.45, eL: 1.25, fl: [0.28, 0], fr: [-0.28, 0] };
      const a = mk({ ...at, aRx: 0.6, aRz: 0.2, aRy: -0.5, eR: 1.05 }), b = mk({ ...at, pelY: -0.55, chY: -0.55, spX: 0.1, aRx: -0.55, aRz: 0.75, aRy: 0.2, eR: 1.8 });
      return [{ t: 0, p: stance }, { t: 9, p: a, l: Hand.Claw, r: Hand.Fist, look: 0.2 }, { t: 14, p: b, hit: true, r: Hand.Fist, look: 0.3 }, { t: 21, p: a, r: Hand.Fist, look: 0.2 }, { t: 26, p: b, hit: true, r: Hand.Fist, look: 0.4 },
        { t: 33, p: mk({ py: -0.03, pelY: -0.2, chY: 0, spX: -0.12, chX: -0.1, aLx: 0.3, aLz: 0.7, eL: 1.5, aRx: 0.3, aRz: 0.7, eR: 1.5, fl: [0.26, 0], fr: [-0.28, 0] }), l: Hand.Fist, r: Hand.Fist, look: 0.9 }, { t: 42, p: mk({ py: -0.05, pelY: -0.2, chY: 0, spX: -0.08, chX: -0.08, aLx: 0.35, aLz: 0.65, eL: 1.55, aRx: 0.35, aRz: 0.65, eR: 1.55, fl: [0.26, 0], fr: [-0.28, 0] }) }, { t: 50, p: stance, l: Hand.Ready, r: Hand.Ready }];
    }
    // A finger held up to feel the wind; then it comes down and shows the rival the very spot.
    case 'thunderhead': {
      const lean: PoseSpec = { ...up, py: -0.05, spX: -0.04, aRx: 1.2, aRz: 0.42, eR: 0.6, spP: 1.52, spW: 0, slide: 0, grL: 0 };
      return [{ t: 0, p: stance }, { t: 13, p: mk({ ...lean, hdX: -0.35, hdZ: 0.1, aLx: 2.1, aLz: 0.35, eL: 0.95 }), l: Hand.Point, look: 0.1 }, { t: 25, p: mk({ ...lean, hdX: -0.4, hdZ: -0.12, spZ: 0.05, aLx: 2.2, aLz: 0.4, eL: 0.8 }), l: Hand.Point, look: 0.1 },
        { t: 32, p: mk({ ...lean, px: 0.06, spX: 0.14, hdX: 0.2, aLx: 0.95, aLz: 0.12, aLy: 0.35, eL: 0.12, aLt: 0.9 }), l: Hand.Point, rate: 40 }, { t: 40, p: mk({ ...lean, px: 0.06, spX: 0.14, hdX: 0.15, aLx: 0.9, aLz: 0.12, aLy: 0.35, eL: 0.16, aLt: 0.9 }), l: Hand.Point }, { t: 50, p: stance, l: Hand.Grip }];
    }
    // Spins the hook on a yard of cable beside her, snatches it out of the air, and crooks a finger: come on up.
    case 'highwire': {
      const spin: PoseSpec = { ...up, py: -0.03, pelY: -0.5, spX: -0.04, spZ: -0.08, roll: 0.03, aLx: -0.2, aLz: 0.7, aLy: -0.4, eL: 1.5, aRx: 0.5, aRz: 1.05, aRy: 0.1, eR: 0.7 };
      const beck: PoseSpec = { ...up, py: -0.04, px: 0.04, pelY: -0.55, spX: 0.08, hdZ: 0.16, aRx: -0.1, aRz: 0.55, eR: 1.5, aLx: 1.35, aLz: 0.16, eL: 0.35, aLt: -1.2 };
      return [{ t: 0, p: stance }, { t: 9, p: mk(spin), l: Hand.Ready, r: Hand.Fist, look: 0.8 }, { t: 26, p: mk({ ...spin, spZ: -0.02, aRx: 0.6, eR: 0.6 }), l: Hand.Ready, r: Hand.Fist, look: 0.9 }, { t: 30, p: mk({ ...spin, py: -0.06, aRx: 1.0, aRz: 0.45, eR: 1.6 }), hit: true, l: Hand.Ready, r: Hand.Fist, look: 0.9 },
        { t: 36, p: mk(beck), l: Hand.Guard, r: Hand.Ready, look: 1 }, { t: 39, p: mk({ ...beck, eL: 0.8 }), l: Hand.Claw, look: 1 }, { t: 42, p: mk(beck), l: Hand.Guard, look: 1 }, { t: 45, p: mk({ ...beck, eL: 0.85 }), l: Hand.Claw, look: 1 }, { t: 50, p: stance, l: Hand.Spread, r: Hand.Ready }];
    }
  }
}

export function taunt(out: Pose, a: Acts, id: FighterId, t: number, info: AnimInfo) {
  info.life = 0.5;
  play(out, a.taunt, t, info);
  if (id === 'ramjack') { const on = pulse(t, 26, 31, 42, 50), k = on * 0.016; out[P.chX] += k * Math.sin(t * 2.9); out[P.spZ] += k * Math.sin(t * 2.3); out[P.py] += k * 0.5 * Math.sin(t * 3.3); info.glow = 1.7 * on + 0.5 * pulse(t, 12, 14, 15, 22); }
  if (id === 'helia') info.glow = 0.4 * pulse(t, 18, 26, 34, 44);
  if (id === 'thunderhead') info.glow = pulse(t, 28, 33, 38, 48);
  if (id === 'foldwalker' || id === 'thunderhead') { info.plantW = pulse(t, 6, 12, 40, 46); info.plantZ = 0.34; }
}

// ------------------------------------------------------------------ things picked up

/** Ticks after which something picked up is over the head. */
const RAISED = 20;

/** Bend for it, take it, and stand up with it. `t` ticks in; it is in the hands from GRAB.at. */
export function pickUp(out: Pose, a: Acts, stance: Pose, t: number, info: AnimInfo) {
  if (t < GRAB.at) lerpPose(out, stance, a.stoop, ease((t + 2) / GRAB.at)); else lerpPose(out, a.stoop, a.carry, ease((t - GRAB.at - 1) / (RAISED - GRAB.at)));
  info.handL = info.handR = t < GRAB.at - 3 ? Hand.Spread : Hand.Carry; info.handRate = 26; info.rate = t < GRAB.at ? 40 : 30; info.life = 0;
  info.look = 0.2 + 0.6 * ease((t - GRAB.at) / 8); info.lookX = 0.5 * (1 - ease((t - GRAB.at) / 8));
}

/** Thrown: `lob` = high, in an arc; else flat and fast. */
export function hurl(out: Pose, a: Acts, stance: Pose, tick: number, lob: boolean, info: AnimInfo) {
  const t = tick + 1.7; // the springs answer that much late
  const at = GRAB.at, len = GRAB.throwing;
  const back = lob ? a.lift : a.cock, away = lob ? a.lob : a.hurl, wind = Math.max(1, at - 3);
  if (t < wind) lerpPose(out, a.carry, back, ease(t / wind));
  else if (t < at + 5) { const u = clamp01((t - wind) / (at - wind)); lerpPose(out, back, away, u * u); }
  else lerpPose(out, away, stance, ease((t - at - 5) / Math.max(5, len - at - 7)));
  info.handL = info.handR = t < at ? Hand.Carry : t < at + 10 ? Hand.Spread : info.handL; info.handRate = 40;
  info.rate = t < wind ? 34 : t < at + 5 ? 75 : 26; info.life = 0;
}

/** Walking about with it: the arms and back stay with the load while the legs do as they were told. */
export function laden(out: Pose, a: Acts, w: number, walk: number, moving: number, time: number, info: AnimInfo) {
  const c = a.carry, sway = Math.cos(walk) * moving;
  for (let i = P.spX; i <= P.wR; i++) if (i < P.hdX || i > P.hdZ) out[i] += (c[i] - out[i]) * w;
  for (let i = P.aLt; i <= P.slide; i++) out[i] += (c[i] - out[i]) * w;
  out[P.py] += (-0.045 - 0.022 * Math.abs(sway)) * w; out[P.pelY] += (c[P.pelY] * 0.6 - out[P.pelY] * 0.4) * w;
  out[P.spZ] += 0.07 * sway * w; out[P.spX] += (0.02 * Math.sin(time * 2.3) - 0.03 * moving) * w; out[P.aLx] += 0.03 * Math.sin(time * 2.3) * w; out[P.aRx] += 0.03 * Math.sin(time * 2.3) * w;
  info.handL = info.handR = Hand.Carry; info.life = 0.1; info.rate = 28;
}

// ------------------------------------------------------------------ standing ready

/** Seconds between two chances for a small gesture; how long one lasts. */
const EVERY: Record<FighterId, number> = { ironroot: 4.3, zephyra: 2.9, helia: 3.7, foldwalker: 4.1, tessel: 3.1, ramjack: 3.9, thunderhead: 4.6, highwire: 3.3 };

/**
 * Now and then: shaking out a hand, tugging at a cuff, rolling the neck,
 * working the fingers, taking a new hold on the weapon. When, and which, comes
 * from the clock, so no two heroes do it together. `on` fades it in.
 */
export function restless(out: Pose, id: FighterId, time: number, on: number, info: AnimInfo, who: FinaleKey = id) {
  const L = EVERY[id] + (who === id ? 0 : 0.7), n = Math.floor(time / L), start = chance(n + L) * 0.45 * L, len = 1.05 + 0.45 * chance(n * 3 + 1), u = (time - n * L - start) / len;
  info.life = 1;
  if (u <= 0 || u >= 1 || on <= 0) return;
  const k = on * pulse(u, 0, 0.28, 0.72, 1), wave = u * len * 6.283, roll = chance(n * 5 + 2 + L), pick = who === 'raze' || who === 'kiln' ? 0.52 + 0.48 * roll : roll; // (those two have no gloves to see to, and one has blades along his arms)
  const shaft = id === 'foldwalker' || id === 'thunderhead', knives = id === 'zephyra';
  if (shaft) {
    if (pick < 0.45) {
      // the lead hand opens, runs along the shaft and closes again
      const q = pulse(u, 0.05, 0.4, 0.6, 0.95) * on;
      out[P.grD] += (chance(n * 9) > 0.5 ? 0.09 : -0.1) * q; out[P.spP] += 0.05 * q;
      if (u > 0.08 && u < 0.86) info.handL = Hand.Slide; info.flexL = -0.22 * pulse(u, 0.05, 0.2, 0.35, 0.5) * on;
    } else if (pick < 0.75) {
      // lets go of it to work the stiffness out of the fingers
      out[P.grL] *= 1 - k; out[P.aLx] += 0.1 * k; out[P.aLz] += 0.28 * k; out[P.eL] += 0.35 * k; out[P.wL] += 0.35 * k * Math.sin(wave * 2.6);
      if (k > 0.3) { info.handL = u < 0.5 ? Hand.Spread : Hand.Ready; info.handRate = 11; }
    } else { out[P.hdZ] += 0.24 * k * Math.sin(wave * 0.8); out[P.spZ] += 0.05 * k; out[P.aRz] += 0.08 * k; }
    return;
  }
  if (knives) {
    if (pick < 0.5) { const f = ease((u - 0.2) / 0.5); if (chance(n * 9) > 0.5) { out[P.flR] += f * 2; out[P.wR] += 0.3 * k; out[P.eR] += 0.15 * k; } else { out[P.flL] += f * 2; out[P.wL] += 0.3 * k; out[P.eL] += 0.15 * k; } } // a blade turned once round the fingers
    else { out[P.aRz] += 0.12 * k; out[P.spZ] += 0.07 * k * Math.sin(wave); info.flexR = -0.12 * k; info.flexL = -0.12 * k; }
    return;
  }
  if (pick < 0.27) {
    // shakes one hand loose
    out[P.aRx] -= 0.45 * k; out[P.eR] -= 0.55 * k; out[P.aRz] += 0.12 * k; out[P.wR] += 0.5 * k * Math.sin(wave * 3.4); out[P.aRb] += 0.3 * k * Math.cos(wave * 3.4);
    if (k > 0.25) info.handR = Hand.Relaxed; info.handRate = 14;
  } else if (pick < 0.52 && id !== 'ironroot') {
    // tugs the cuff of the lead glove (or the wrap round that wrist) straight
    out[P.aLx] += (1.0 - out[P.aLx]) * k; out[P.aLy] += (-0.45 - out[P.aLy]) * k; out[P.eL] += (1.45 - out[P.eL]) * k; out[P.aLz] += (0.25 - out[P.aLz]) * k;
    out[P.aRx] += (0.78 + 0.07 * Math.sin(wave * 1.5) - out[P.aRx]) * k; out[P.aRy] += (-0.72 - out[P.aRy]) * k; out[P.eR] += (1.45 - out[P.eR]) * k; out[P.aRz] += (0.28 - out[P.aRz]) * k; out[P.aRt] += 0.7 * k;
    if (k > 0.3) { info.handL = Hand.Relaxed; info.handR = Hand.Claw; info.handRate = 16; }
    info.lookX = 0.12 * k;
  } else if (pick < 0.52) {
    // grinds one stone fist into the other palm
    out[P.aLx] += (0.98 - out[P.aLx]) * k; out[P.aLy] += (-0.58 - out[P.aLy]) * k; out[P.eL] += (1.35 - out[P.eL]) * k; out[P.aRx] += (0.98 - out[P.aRx]) * k; out[P.aRy] += (-0.58 - out[P.aRy]) * k; out[P.eR] += (1.35 - out[P.eR]) * k;
    out[P.wR] += 0.3 * k * Math.sin(wave * 1.6); if (k > 0.3) { info.handL = Hand.Carry; info.handR = Hand.Fist; }
  } else if (pick < 0.78) {
    // opens both hands wide and closes them again, finger by finger
    info.handL = info.handR = u < 0.42 ? Hand.Spread : u < 0.7 ? Hand.Fist : info.handL; info.handRate = 13;
    out[P.wL] += 0.15 * k; out[P.wR] += 0.15 * k; out[P.eL] -= 0.12 * k; out[P.eR] -= 0.12 * k;
  } else {
    // rolls the neck and settles the shoulders
    out[P.hdZ] += 0.28 * k * Math.sin(wave * 0.75); out[P.hdX] += 0.08 * k; out[P.aLz] += 0.12 * k * Math.sin(wave * 0.75 + 1); out[P.aRz] += 0.12 * k * Math.sin(wave * 0.75 - 1); out[P.chX] -= 0.04 * k;
  }
}
