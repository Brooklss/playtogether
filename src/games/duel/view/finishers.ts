/**
 * The match-ending blows. Each is a short scene made of the hero's own
 * strikes, timed to `hitTicks` in sim/moves.ts: a few beats that rock the
 * rival, a breath, and the one that puts them down.
 *
 * `gap` says how far from the rival the hero is drawn at each moment, so that
 * every blow meets them wherever the two stood when it began (negative = gone
 * past, on the far side).
 */
import type { FighterId } from '../config/fighters';
import { Hand } from './hands';
import { Limb, type AnimInfo, type AnimKeys } from './poses';
import { P, copyLegs, makePose, type Dims, type Pose, type PoseSpec } from './rig';
import { play, type Key } from './track';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const pulse = (t: number, a: number, b: number, c: number, e: number) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (e - c)));
const TAU = Math.PI * 2;

export interface Finale { keys: Key[]; hits: number[]; len: number }

export function buildFinale(id: FighterId, S: PoseSpec, d: Dims, K: Record<string, AnimKeys>, hits: number[], len: number): Finale {
  const mk = (o: PoseSpec): Pose => makePose({ ...S, aLt: 0, aRt: 0, aLb: 0, aRb: 0, ...o }, d);
  const air = (o: PoseSpec): Pose => mk({ py: 0, fl: undefined, fr: undefined, tLx: 0.7, kL: 1.3, fL: 0.4, tRx: 0.3, kR: 1.2, fR: 0.5, ...o });
  /** The same pose, turned: `yaw` is where the body faces. */
  const turned = (p: Pose, yaw: number, tumble = 0): Pose => { const q = p.slice(); q[P.yaw] += yaw; q[P.tumble] += tumble; return q; };
  const py = S.py ?? 0, lead = S.fl![0], rear = S.fr![0], leg = (d.L1 + d.L2) / 0.83, low = -0.38 * leg;
  const stance = mk({}), h = hits, last = h[h.length - 1];
  const F = Hand.Fist, wide = Hand.Spread;
  const start: Key = { t: 0, p: stance };
  let keys: Key[] = [];
  switch (id) {
    // Two open slabs of hands, one from each side, then both together over his head and down: the quarry shuts.
    case 'ironroot': {
      const slabR = mk({ px: -0.1, py: py - 0.04, pelY: -1.0, chY: -0.85, spX: 0.02, spZ: 0.1, aRx: 0.55, aRz: 1.35, aRy: 0.55, eR: 0.75, aRt: -0.5, aLx: 1.2, aLz: 0.35, eL: 1.0 });
      const cuffR = mk({ px: 0.24, py: py - 0.08, pelY: 0.5, chY: 0.8, spX: 0.24, aRx: 1.25, aRz: 0.95, aRy: -0.35, eR: 0.4, aRb: 0.35, aLx: 0.2, aLz: 0.55, eL: 1.5, fl: [lead + 0.2, 0], fr: [rear + 0.12, 0.06] });
      const slabL = mk({ px: 0.05, py: py - 0.06, pelY: 0.6, chY: 1.0, spX: 0.12, spZ: -0.1, aLx: 0.5, aLz: 1.35, aLy: 0.5, eL: 0.75, aLt: -0.5, aRx: 0.4, aRz: 0.5, eR: 1.6, fl: [lead + 0.1, 0], fr: [rear + 0.1, 0.03] });
      const cuffL = mk({ px: 0.24, py: py - 0.1, pelY: -0.8, chY: -0.6, spX: 0.24, aLx: 1.25, aLz: 1.0, aLy: -0.35, eL: 0.4, aLb: 0.35, aRx: 0.1, aRz: 0.6, eR: 1.6, fl: [lead + 0.2, 0.03], fr: [rear + 0.1, 0] });
      const open = mk({ py: 0.02, spX: -0.24, chX: -0.18, hdX: -0.2, pelY: 0, chY: 0, aLx: 0.7, aLz: 1.55, eL: 0.35, aLt: -0.6, aRx: 0.7, aRz: 1.55, eR: 0.35, aRt: -0.6, fl: [0.26, 0], fr: [-0.26, 0] });
      const high = mk({ py: 0.05, spX: -0.36, chX: -0.2, hdX: -0.15, pelY: 0, chY: 0, aLx: 2.9, aLz: 0.12, aLy: -0.15, eL: 0.55, aRx: 2.9, aRz: 0.12, aRy: -0.15, eR: 0.55, fl: [0.24, 0.06], fr: [-0.26, 0.04] });
      const shut = mk({ px: 0.2, py: py - 0.3, spX: 0.92, chX: 0.24, pelY: 0, chY: 0, aLx: 1.05, aLz: 0.1, aLy: -0.12, eL: 0.12, aRx: 1.05, aRz: 0.1, aRy: -0.12, eR: 0.12, fl: [lead + 0.2, 0], fr: [rear - 0.08, 0] });
      const rise = mk({ px: 0.06, py: -0.04, pelY: -0.35, spX: -0.02, chX: -0.06, aLx: 0.25, aLz: 0.4, eL: 0.6, aRx: 0.2, aRz: 0.45, eR: 0.6, fl: [0.24, 0], fr: [-0.24, 0] });
      keys = [start, { t: h[0] - 9, p: slabR, l: Hand.Guard, r: Hand.Blade, gap: 1.05 }, { t: h[0], p: cuffR, hit: true, r: Hand.Blade, gap: 0.95, limb: Limb.HandR }, { t: h[1] - 8, p: slabL, l: Hand.Blade, r: F, gap: 1.0 }, { t: h[1], p: cuffL, hit: true, l: Hand.Blade, r: F, gap: 0.92, limb: Limb.HandL },
        { t: h[1] + 15, p: open, l: wide, r: wide, gap: 1.05 }, { t: last - 7, p: high, l: F, r: F, gap: 1.05 }, { t: last, p: shut, hit: true, l: F, r: F, gap: 1.0, limb: Limb.HandR }, { t: last + 14, p: shut, l: F, r: F, gap: 1.0, look: 0.5 }, { t: len, p: rise, l: Hand.Relaxed, r: Hand.Relaxed, gap: 1.1 }];
      break;
    }
    // Cuts from every side as she circles in, one long pass right through him, and stillness; then the blades are flicked apart and all of it lands at once.
    case 'zephyra': {
      const R = K.slash, L = K.slashBack, both = K.slashHeavy;
      const past = mk({ px: 0, py: low, pelY: -0.3, chY: 0, spX: 0.62, chX: 0.1, hdX: -0.2, aLx: 0.1, aLz: 1.3, eL: 0.15, flL: 1, aRx: 0.1, aRz: 1.3, eR: 0.15, flR: 1, fl: [0.42, 0], fr: [-0.4, 0.05] });
      const still = mk({ py: -0.03, pelY: -0.2, chY: 0, spX: 0.02, hdX: 0.32, aLx: 0.95, aLz: 0.1, aLy: -0.45, eL: 1.25, flL: 1, aRx: 0.95, aRz: 0.1, aRy: -0.45, eR: 1.15, flR: 1, fl: [0.08, 0], fr: [-0.1, 0] });
      const snap = mk({ py: -0.06, pelY: -0.2, chY: 0, spX: -0.06, chX: -0.1, hdX: -0.05, aLx: 0.15, aLz: 0.95, eL: 0.15, flL: 1, aRx: 0.15, aRz: 0.95, eR: 0.15, flR: 1, fl: [0.14, 0], fr: [-0.16, 0] });
      keys = [start, { t: h[0] - 5, p: R.a, gap: 1.15 }, { t: h[0], p: R.h, hit: true, gap: 1.0, limb: Limb.HandR }, { t: h[1], p: L.h, hit: true, gap: 0.95, limb: Limb.HandL }, { t: h[2], p: turned(R.f, -0.25), hit: true, gap: 0.9, limb: Limb.HandR },
        { t: h[3], p: both.h, hit: true, gap: 0.95, limb: Limb.HandR }, { t: h[4], p: turned(K.roundhouse.h, 0), hit: true, gap: 1.0, limb: Limb.FootR, air: true }, { t: h[4] + 3, p: both.a, gap: 1.05, rate: 60 }, { t: h[5], p: past, hit: true, gap: -1.15, limb: Limb.HandR, look: 0 },
        { t: h[5] + 6, p: past, gap: -1.5, look: 0 }, { t: h[5] + 22, p: still, gap: -1.55, look: 0 }, { t: last - 4, p: still, gap: -1.55, look: 0 }, { t: last, p: snap, hit: true, gap: -1.55, look: 0, limb: Limb.HandR }, { t: len, p: snap, gap: -1.55, look: 0 }];
      break;
    }
    // Knee, spinning heel; then she goes up, draws all the light in, and comes down with it on one heel.
    case 'helia': {
      const k = K.knee, w = K.spinkick;
      const gather = air({ py: 0.02, spX: 0.3, chX: 0.2, hdX: 0.35, pelY: -0.2, chY: 0, aLx: 1.0, aLz: 0.16, aLy: -0.65, eL: 1.75, aRx: 1.0, aRz: 0.16, aRy: -0.65, eR: 1.75, tLx: 1.35, kL: 2.0, tRx: 1.0, kR: 2.0, fL: 0.7, fR: 0.7 });
      const blaze = air({ spX: -0.32, chX: -0.24, hdX: 0.1, pelY: 0, chY: 0, aLx: 0.4, aLz: 1.75, eL: 0.15, aRx: 0.4, aRz: 1.75, eR: 0.15, tLx: 0.15, kL: 0.4, fL: 0.9, tRx: 2.35, kR: 0.2, fR: 0.2, tRz: 0.05 });
      const heel = air({ px: 0.05, spX: 0.2, chX: 0.1, pelY: 0.3, chY: -0.25, aLx: 0.1, aLz: 1.0, eL: 0.6, aRx: -0.35, aRz: 0.9, eR: 0.4, tLx: 0.2, kL: 1.5, fL: 0.7, tRx: 1.25, kR: 0.06, fR: -0.3 });
      const down = mk({ px: 0.12, py: low * 1.05, pelY: -0.3, chY: 0.1, spX: 0.62, hdX: -0.1, aLx: 0.95, aLz: 0.35, eL: 0.35, aLb: 0.9, aRx: -0.5, aRz: 0.95, eR: 0.3, fl: [0.34, 0], fr: [-0.34, 0.05] });
      const stand = mk({ py: 0.0, pelY: -0.35, spX: -0.08, chX: -0.08, hdX: 0.05, aLx: 0.1, aLz: 0.35, eL: 0.35, aRx: 0.05, aRz: 0.4, eR: 0.4, fl: [0.12, 0], fr: [-0.14, 0] });
      const spun = w.h.slice(); spun[P.yaw] = -Math.PI;
      const away = K.spinkick.a.slice(); away[P.yaw] = -0.6;
      const round = mk({ py: py - 0.05, spX: 0.15 }); round[P.yaw] = -TAU;
      const g2 = turned(gather, -TAU), b2 = turned(blaze, -TAU), h2 = turned(heel, -TAU), d2 = turned(down, -TAU), s2 = turned(stand, -TAU);
      keys = [start, { t: h[0] - 8, p: k.a, l: Hand.Claw, r: Hand.Claw, gap: 0.95 }, { t: h[0], p: k.h, hit: true, l: Hand.Claw, r: Hand.Claw, gap: 0.72, air: true, limb: Limb.FootR }, { t: h[1] - 9, p: away, l: Hand.Ready, r: Hand.Ready, gap: 0.95 }, { t: h[1], p: spun, hit: true, gap: 1.05, air: true, look: 0.3, limb: Limb.FootR },
        { t: h[1] + 10, p: round, gap: 1.35 }, { t: h[1] + 24, p: g2, up: 1.0, air: true, l: F, r: F, gap: 1.5, look: 0.3 }, { t: last - 9, p: b2, up: 1.75, air: true, l: wide, r: wide, gap: 1.35, look: 0.9, rate: 34 }, { t: last, p: h2, hit: true, up: 0.55, air: true, l: Hand.Blade, r: Hand.Blade, gap: 0.8, limb: Limb.FootR },
        { t: last + 6, p: d2, up: 0, l: Hand.Brace, r: wide, gap: 0.95, rate: 45 }, { t: last + 16, p: d2, l: Hand.Brace, r: wide, gap: 0.95 }, { t: len, p: s2, l: Hand.Relaxed, r: Hand.Relaxed, gap: 1.05 }];
      break;
    }
    // A thrust; through a fold, and the haft from behind; a sweep from the front again; and then the longest thrust there is.
    case 'foldwalker': {
      const st = K.stabHeavy, bk = K.backfist, sw = K.sweep, lg = K.stabLong;
      const slip = mk({ py: py - 0.04, pelY: -1.35, spX: 0.05, aRx: 1.0, aRz: 0.12, eR: 1.4, spP: 1.52, spW: 0, slide: -0.2, grL: 1, grD: 0.35 });
      const calm = mk({ py: -0.03, pelY: -0.45, spX: 0, hdX: 0.12, aRx: 1.05, aRz: 0.45, eR: 0.85, spP: 1.52, spW: 0, slide: -0.1, grL: 0, aLx: 0.1, aLz: 0.3, eL: 0.5, fl: [0.14, 0], fr: [-0.16, 0] });
      keys = [start, { t: h[0] - 7, p: st.a, gap: 2.55 }, { t: h[0], p: st.h, hit: true, gap: 2.35, limb: Limb.HandR }, { t: h[0] + 6, p: slip, gap: 2.35, rate: 45 }, { t: h[0] + 9, p: turned(slip, Math.PI), gap: -1.3, look: 0, rate: 45 }, { t: h[1] - 4, p: turned(bk.a, Math.PI), gap: -1.3, look: 0, rate: 60 }, { t: h[1], p: turned(bk.h, Math.PI), hit: true, gap: -1.15, look: 0, limb: Limb.HandR },
        { t: h[1] + 5, p: turned(slip, Math.PI), gap: -1.2, look: 0, rate: 45 }, { t: h[1] + 8, p: slip, gap: 1.9, rate: 45 }, { t: h[2] - 5, p: sw.a, gap: 1.9, rate: 60 }, { t: h[2], p: sw.h, hit: true, gap: 1.8, limb: Limb.HandR }, { t: h[2] + 10, p: slip, gap: 1.9 },
        { t: h[2] + 14, p: slip, gap: 4.1, rate: 50 }, { t: last - 6, p: lg.a, gap: 4.1, rate: 30 }, { t: last, p: lg.h, hit: true, gap: 3.05, limb: Limb.HandR }, { t: last + 14, p: lg.f, gap: 3.0 }, { t: len, p: calm, l: Hand.Relaxed, gap: 2.8 }];
      break;
    }
    // Low kick, a kick thrown up out of a handstand, a roundhouse: three corners. Then over the top, and both heels set the last tile.
    case 'tessel': {
      const kick = K.kick, rd = K.roundhouse;
      const hand = air({ py: -0.02, spX: 0.1, aLx: 2.95, aLz: 0.28, eL: 0.12, aRx: 2.95, aRz: 0.28, eR: 0.12, aLb: 1.2, aRb: 1.2, tLx: 0.6, kL: 0.2, fL: 0.4, tRx: -0.5, kR: 0.5, fR: 0.7 });
      const tuck = air({ spX: 0.7, chX: 0.25, hdX: 0.4, tLx: 2.1, kL: 2.3, fL: 0.6, tRx: 2.0, kR: 2.3, fR: 0.6, aLx: 1.2, aLz: 0.35, eL: 1.3, aRx: 1.2, aRz: 0.35, eR: 1.3 });
      const heels = air({ spX: 0.25, chX: 0.1, aLx: 0.6, aLz: 1.2, eL: 0.3, aRx: 0.5, aRz: 1.2, eR: 0.3, tLx: 1.2, tLz: 0.06, kL: 0.08, fL: -0.3, tRx: 1.12, tRz: 0.06, kR: 0.1, fR: -0.3 });
      const crouch = mk({ px: 0.05, py: low * 1.1, spX: 0.66, hdX: -0.2, aLx: 0.95, aLz: 0.3, eL: 0.2, aLb: 1.0, aRx: -0.5, aRz: 0.8, eR: 0.3, fl: [0.26, 0], fr: [-0.24, 0.05] });
      const load = mk({ px: -0.05, py: low, spX: 0.6, aLx: -0.5, aLz: 0.35, eL: 0.4, aRx: -0.5, aRz: 0.35, eR: 0.4, fl: [0.16, 0], fr: [-0.16, 0.04] });
      const done = mk({ py: -0.02, pelY: -0.3, spX: -0.04, spZ: -0.06, aLx: 0.05, aLz: 0.4, eL: 0.6, aRx: 1.0, aRz: 0.3, eR: 1.3, fl: [0.14, 0], fr: [-0.12, 0] });
      const lowKick = kick.h.slice(); lowKick[P.tLx] = 0.98;
      const T = TAU;
      keys = [start, { t: h[0] - 7, p: kick.a, gap: 1.1 }, { t: h[0], p: lowKick, hit: true, gap: 1.0, air: true, limb: Limb.FootL }, { t: h[0] + 7, p: turned(load, 0, 0.5), gap: 1.2, rate: 45 }, { t: h[1] - 3, p: turned(hand, 0, -Math.PI + T), l: Hand.Brace, r: Hand.Brace, gap: 1.15, air: true, look: 0, rate: 60 },
        { t: h[1], p: turned(hand, 0, T - Math.PI + 0.55), hit: true, l: Hand.Brace, r: Hand.Brace, gap: 1.05, air: true, look: 0, limb: Limb.FootL }, { t: h[1] + 8, p: turned(load, 0, T), l: Hand.Guard, r: Hand.Guard, gap: 1.15, rate: 50 }, { t: h[2] - 5, p: turned(rd.a, 0, T), gap: 1.15, rate: 55 }, { t: h[2], p: turned(rd.h, 0, T), hit: true, gap: 1.05, air: true, limb: Limb.FootR },
        { t: h[2] + 11, p: turned(load, 0, T), gap: 1.7, l: F, r: F }, { t: h[2] + 16, p: turned(load, 0, T), gap: 1.7, l: F, r: F }, { t: last - 11, p: turned(tuck, 0, T * 1.62), up: 1.25, air: true, l: F, r: F, gap: 1.3, look: 0, rate: 50 }, { t: last, p: turned(heels, 0, T * 2 - 0.25), hit: true, up: 0.5, air: true, l: wide, r: wide, gap: 0.8, look: 0.4, limb: Limb.FootR },
        { t: last + 6, p: turned(crouch, 0, T * 2), l: Hand.Brace, r: wide, gap: 1.0, rate: 45 }, { t: last + 15, p: turned(crouch, 0, T * 2), l: Hand.Brace, r: wide, gap: 1.0 }, { t: len, p: turned(done, 0, T * 2), l: Hand.Relaxed, r: Hand.Point, gap: 1.05 }];
      break;
    }
    // Three pistons to the body, building; the cord is pulled until it catches; and everything the engine has goes into one fist from the floor up.
    case 'ramjack': {
      const c = K.cross, hk = K.hook, u = K.uppercut, body = (p: Pose, arm: number) => { const q = p.slice(); q[arm] -= 0.34; q[P.py] -= 0.09; q[P.spX] += 0.14; return q; };
      const cordA = mk({ py: py - 0.08, pelY: -0.3, spX: 0.36, aLx: 0.6, aLz: 0.3, aLy: -0.45, eL: 1.25, aRx: 0.6, aRz: 0.2, aRy: -0.5, eR: 1.05, fl: [0.3, 0], fr: [-0.3, 0] });
      const cordB = mk({ py: py - 0.05, pelY: -0.6, chY: -0.6, spX: 0.1, aLx: 0.7, aLz: 0.35, aLy: -0.3, eL: 1.3, aRx: -0.55, aRz: 0.8, aRy: 0.2, eR: 1.8, fl: [0.3, 0], fr: [-0.3, 0] });
      const coil = mk({ px: 0.02, py: low * 1.05, pelY: -1.0, chY: -0.75, spX: 0.55, spZ: 0.16, aRx: -0.55, aRz: 0.35, eR: 1.15, aLx: 1.2, aLz: 0.3, eL: 1.2, fl: [lead + 0.1, 0], fr: [rear - 0.02, 0.02] });
      const top = u.f.slice(); top[P.py] = 0.1;
      const end = mk({ py: -0.05, pelY: -0.2, chY: 0, spX: 0.1, chX: 0.04, hdX: 0.1, aLx: 0.15, aLz: 0.5, eL: 0.9, aRx: 0.1, aRz: 0.55, eR: 0.9, fl: [0.26, 0], fr: [-0.28, 0] });
      keys = [start, { t: h[0] - 6, p: hk.a, l: F, r: F, gap: 1.0 }, { t: h[0], p: body(hk.h, P.aLz), hit: true, l: F, r: F, gap: 0.9, limb: Limb.HandL }, { t: h[1] - 6, p: c.a, l: F, r: F, gap: 0.95, rate: 50 }, { t: h[1], p: body(c.h, P.aRx), hit: true, l: F, r: F, gap: 1.0, limb: Limb.HandR }, { t: h[2] - 6, p: hk.a, l: F, r: F, gap: 0.95, rate: 50 }, { t: h[2], p: hk.h, hit: true, l: F, r: F, gap: 0.88, limb: Limb.HandL },
        { t: h[2] + 11, p: cordA, l: Hand.Claw, r: F, gap: 1.15 }, { t: h[2] + 16, p: cordB, hit: true, l: Hand.Claw, r: F, gap: 1.15 }, { t: h[2] + 23, p: cordA, l: Hand.Claw, r: F, gap: 1.12 }, { t: h[2] + 28, p: cordB, hit: true, l: Hand.Claw, r: F, gap: 1.12 },
        { t: last - 8, p: coil, l: Hand.Ready, r: F, gap: 1.0 }, { t: last - 4, p: coil, l: Hand.Ready, r: F, gap: 0.9 }, { t: last, p: u.h, hit: true, l: Hand.Ready, r: F, gap: 0.72, limb: Limb.HandR }, { t: last + 6, p: top, up: 0.32, air: true, l: Hand.Ready, r: F, gap: 0.72, rate: 45 }, { t: last + 14, p: top, up: 0, l: Hand.Ready, r: F, gap: 0.8 }, { t: len, p: end, l: F, r: F, gap: 0.95 }];
      break;
    }
    // The wide arc, the head dragged up under him, the vane whirled until the sky answers, and the storm brought down on the end of it.
    case 'thunderhead': {
      const w = K.shaftArc, sc = K.scoop, pv = K.polevault;
      const whirl = mk({ py: -0.02, spX: -0.16, chX: -0.12, hdX: -0.3, pelY: -0.1, chY: 0, aRx: 2.8, aRz: 0.28, eR: 0.3, spP: 0.08, spW: 0, slide: -0.18, grL: 0, aLx: 1.5, aLz: 1.1, eL: 0.5, fl: [0.26, 0], fr: [-0.26, 0] });
      const squat = mk({ py: low * 0.9, spX: 0.4, hdX: -0.4, pelY: -0.3, chY: 0, aRx: 1.9, aRz: 0.3, eR: 0.9, spP: 1.5, spW: 0, slide: 0, grL: 1, grD: 0.3, fl: [0.26, 0], fr: [-0.26, 0.04] });
      const above = air({ spX: -0.36, chX: -0.2, hdX: 0.1, pelY: -0.1, chY: 0, aRx: 2.8, aRz: 0.3, eR: 0.8, spP: 2.3, spW: 0, slide: 0.1, grL: 1, grD: 0.32, tLx: 1.3, kL: 2.0, tRx: 0.5, kR: 1.9 });
      const rest = mk({ py: -0.04, pelY: -0.4, spX: -0.02, chX: -0.04, aRx: 1.25, aRz: 0.42, eR: 0.5, spP: 1.52, spW: 0, slide: 0, grL: 0, aLx: 0.05, aLz: 0.4, eL: 0.5, fl: [0.2, 0], fr: [-0.2, 0] });
      const sink = pv.h.slice(); copyLegs(sink, pv.f);
      const spun = whirl.slice(); spun[P.spW] = -TAU * 3;
      const back = squat.slice(), hi = above.slice(), hit = sink.slice(), aft = pv.f.slice(), rst = rest.slice();
      for (const p of [back, hi, hit, aft, rst]) p[P.spW] -= TAU * 3;
      keys = [start, { t: h[0] - 10, p: w.a, gap: 2.2 }, { t: h[0], p: w.h, hit: true, gap: 2.1, limb: Limb.HandR }, { t: h[1] - 9, p: sc.a, gap: 2.1 }, { t: h[1], p: sc.h, hit: true, gap: 2.0, limb: Limb.HandR }, { t: h[1] + 6, p: whirl, l: wide, gap: 2.2, rate: 40 },
        { t: last - 22, p: spun, l: wide, gap: 2.4, rate: 60 }, { t: last - 17, p: back, gap: 2.4, rate: 50 }, { t: last - 7, p: hi, up: 1.35, air: true, gap: 2.05, look: 0.6, rate: 40 }, { t: last, p: hit, hit: true, up: 0, gap: 1.85, limb: Limb.HandR }, { t: last + 14, p: aft, gap: 1.85 }, { t: len, p: rst, l: Hand.Relaxed, gap: 1.9 }];
      break;
    }
  }
  return { keys, hits, len };
}

export function finale(out: Pose, f: Finale, id: FighterId, t: number, info: AnimInfo) {
  const h = f.hits, last = h[h.length - 1];
  info.life = 0;
  play(out, f.keys, t, info);
  if (t > last && t < last + 5) info.rate = 60;
  switch (id) {
    case 'ironroot': info.glow = 0.3 + 1.5 * pulse(t, last - 20, last - 4, last + 4, last + 30); break;
    case 'zephyra': info.glow = 0.4 + 1.2 * pulse(t, last - 6, last, last + 6, last + 24); break;
    case 'helia': info.glow = 0.2 + 2.6 * pulse(t, h[1] + 12, last - 10, last + 3, last + 26); if (t > h[1] + 14 && t < last - 9) { out[P.chX] += 0.015 * Math.sin(t * 2.7); } break;
    case 'foldwalker': {
      // three folds: behind them, back again, and far out for the last one
      const gone = Math.max(pulse(t, h[0] + 3, h[0] + 7, h[0] + 8, h[0] + 12), pulse(t, h[1] + 2, h[1] + 6, h[1] + 7, h[1] + 11), pulse(t, h[2] + 8, h[2] + 12, h[2] + 13, h[2] + 18));
      info.thin = 1 - 0.96 * gone; info.glow = gone * 1.4 + 1.2 * pulse(t, last - 16, last - 2, last + 4, last + 20); break;
    }
    case 'tessel': info.glow = 0.3 + 1.2 * pulse(t, h[2] + 12, last - 4, last + 2, last + 22); break;
    case 'ramjack': {
      const on = pulse(t, h[2] + 26, h[2] + 31, last + 4, last + 26); info.glow = 0.3 + 2.2 * on;
      if (t < last - 1) { out[P.chX] += on * 0.02 * Math.sin(t * 2.9); out[P.spZ] += on * 0.018 * Math.sin(t * 2.3); } break;
    }
    case 'thunderhead': info.glow = 0.3 + 2.2 * pulse(t, h[1] + 8, last - 12, last + 4, last + 28); info.lookX = -0.4 * pulse(t, h[1] + 4, h[1] + 12, last - 20, last - 10); break;
  }
}
