/**
 * Footwork. Poses and clips say where the feet would like to be; this decides
 * what they do about it. A foot that stands, stands: it is pinned to the floor
 * by its ball and the leg is bent to it while the body moves over it. When the
 * place it should be in has moved too far away (the body lunged, or was
 * knocked back) it is picked up and put down there, one foot after the other,
 * faster the faster the body goes. So punches step in, blows make the rival
 * stumble, and nothing skates.
 *
 * Lengths are in the hero's own scale (metres before `costume.height`).
 */
import * as THREE from 'three';
import { P, hipsTurn, legFK, legReach, type Dims, type Pose } from './rig';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (u: number) => u * u * (3 - 2 * u);

/** The ball of the foot, from the ankle, and the back of the heel. */
const BALL = 0.135, HEEL = -0.05;

class Foot {
  /** Pinned (or put down) here: across, along the stage. NaN = not known yet. */
  x = NaN; z = NaN;
  /** On its way from `sx, sz` for `t` of `len` seconds (len 0 = standing). */
  sx = 0; sz = 0; t = 0; len = 0; high = 0;
  /** Left over from a pin that was let go, fading. */
  ox = 0; oz = 0;
  /** This frame's wish: ankle, foot, place of the ball, and its lowest point over the floor. */
  readonly ankle = new THREE.Vector3(); readonly turn = new THREE.Quaternion(); readonly ball = new THREE.Vector3(); low = 0;
  reset() { this.x = this.z = NaN; this.len = 0; this.ox = this.oz = 0; }
}

const _o = new THREE.Vector3(), _q = new THREE.Quaternion(), _h = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);

export class Footwork {
  private readonly feet = [new Foot(), new Foot()];
  private last = NaN;
  /** Speed along the stage, smoothed. */
  private speed = 0;
  private drop = 0;

  constructor(private readonly d: Dims) {}

  reset() { this.feet[0].reset(); this.feet[1].reset(); this.last = NaN; this.speed = 0; }

  /**
   * Work on `p`, whose hips stand at `at` along the stage (positive = the way
   * the hero faces). `share`: how much of the turn at the waist is taken by the
   * hips, feet and knees turning with them (for poses written by hand; clips
   * turn the hips themselves). `planted`: the feet are for standing on.
   * `gait`: the pose walks by itself: pin feet, but never add steps. `sink` is
   * added to the height of the hips once the feet have their places.
   */
  solve(p: Pose, at: number, dt: number, share: number, planted: boolean, gait: boolean, sink = 0) {
    const d = this.d, F = this.feet;
    if (Number.isFinite(this.last) && dt > 0) {
      const v = (at - this.last) / dt;
      if (Math.abs(at - this.last) > 1) this.reset(); else this.speed += (clamp(v, -14, 14) - this.speed) * Math.min(1, dt * 30);
    }
    this.last = at;
    // ---- where the pose puts them
    const turn = share * p[P.pelY];
    for (let i = 0 as 0 | 1; ; i = 1) {
      const f = F[i];
      legFK(p, i, d, f.ankle, f.turn);
      if (share > 0) {
        // the rear foot turns out with the hips and comes round on its ball with them; the leading one much less
        const a = turn * (i ? 1.25 : 0.45);
        f.turn.premultiply(_q.setFromAxisAngle(UP, a));
        // and the knee goes where the foot points
        const y = a - turn; if (i) p[P.tRy] -= y; else p[P.tLy] += y;
      }
      _o.set(0, -d.ankle, BALL).applyQuaternion(f.turn);
      f.ball.copy(f.ankle).add(_o); f.low = f.ball.y;
      _o.set(0, -d.ankle, HEEL).applyQuaternion(f.turn); f.low = Math.min(f.low, f.ankle.y + _o.y);
      if (i === 1) break;
    }
    if (share > 0) { p[P.yaw] += turn; p[P.pelY] -= turn; p[P.spW] -= turn; } // (a shaft is aimed from the hips: it keeps its line)
    p[P.py] += sink;

    if (!planted) {
      // In the air or lying: legs go where the pose says, but never through the floor.
      for (let i = 0 as 0 | 1; ; i = 1) {
        const f = F[i];
        f.reset(); f.len = 0;
        if (f.low < 0) f.ankle.y -= f.low;
        if (share > 0 || f.low < 0 || (sink !== 0 && f.low < 0.05)) legReach(p, i, d, f.ankle, f.turn);
        if (i === 1) break;
      }
      this.drop = 0;
      return;
    }

    // ---- pins, steps
    const v = this.speed, fast = Math.abs(v);
    for (let i = 0; i < 2; i++) {
      const f = F[i], other = F[1 - i], wx = f.ball.x, wz = at + f.ball.z;
      if (!Number.isFinite(f.x)) { f.x = wx; f.z = wz; f.ox = f.oz = 0; f.len = 0; }
      const down = f.low < 0.035;
      if (gait || !down) {
        // the pose moves this foot itself
        f.len = 0;
        if (down) {
          if (f.ox === 0 && f.oz === 0 && Math.hypot(f.x - wx, f.z - wz) > 0.3) { f.x = wx; f.z = wz; }
          const ex = f.x - wx, ez = f.z - wz, e = Math.hypot(ex, ez);
          if (e > 0.12) { f.x = wx + (ex * 0.12) / e; f.z = wz + (ez * 0.12) / e; } // it may lag this much, no more
          f.ox = f.x - wx; f.oz = f.z - wz;
        } else { const k = Math.exp(-dt * 24); f.ox *= k; f.oz *= k; f.x = wx + f.ox; f.z = wz + f.oz; }
        f.ankle.x += f.x - wx; f.ankle.z += f.z - wz;
        if (f.low < 0) f.ankle.y -= f.low;
        continue;
      }
      if (f.len > 0) {
        f.t += dt;
        const u = Math.min(1, f.t / f.len), left = (1 - u) * f.len;
        // aim for where it will be wanted when it lands, and a little beyond while the body is still travelling
        const tz = wz + v * (left + 0.035), k = smooth(u);
        f.x = f.sx + (wx - f.sx) * k; f.z = f.sz + (tz - f.sz) * k;
        const up = f.high * Math.sin(Math.PI * Math.min(1, u * 1.05)) ;
        f.ox = f.x - wx; f.oz = f.z - wz; // (should the pose pick it up now, it goes on from here)
        f.ankle.x += f.x - wx; f.ankle.z += f.z - wz; f.ankle.y += Math.max(0, up);
        // heel first off the floor, toe last on to it
        const tip = 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.5)) * clamp(f.high * 9, 0, 1) * (v * (tz - f.sz) >= -0.01 || tz > f.sz ? 1 : -0.4);
        f.turn.multiply(_q.setFromAxisAngle(RIGHT, tip)); f.ankle.y += Math.max(0, tip) * 0.05;
        if (u >= 1) f.len = 0;
        continue;
      }
      const ex = f.x - wx, ez = f.z - wz, e = Math.hypot(ex, ez);
      const trip = 0.055 + Math.min(0.17, fast * 0.045);
      if (dt > 0 && e > trip && (other.len === 0 || other.t > other.len * 0.55 || e > trip * 2.6)) {
        // the foot the body is leaving behind goes first
        const oe = other.len === 0 && other.low < 0.035 && Number.isFinite(other.x) ? Math.hypot(other.x - other.ball.x, other.z - at - other.ball.z) : 0;
        if (e >= oe || e > trip * 1.8) { f.sx = f.x; f.sz = f.z; f.t = 0; f.len = clamp(0.125 - fast * 0.011, 0.06, 0.125); f.high = clamp(0.03 + e * 0.22, 0.035, 0.13); }
      }
      f.ox = ex; f.oz = ez;
      f.ankle.x += ex; f.ankle.z += ez;
      if (f.low < 0) f.ankle.y -= f.low;
    }

    // ---- legs that have become too short pull the hips down with them
    let need = 0;
    hipsTurn(p, _h);
    for (let i = 0; i < 2; i++) {
      const f = F[i];
      if (f.low > 0.05) continue;
      _o.set(i ? -d.hipW : d.hipW, 0, 0).applyQuaternion(_h); _o.y += d.hipY + p[P.py]; _o.z += p[P.px];
      const flat = Math.hypot(f.ankle.x - _o.x, f.ankle.z - _o.z), L = (d.L1 + d.L2) * 0.992, tall = flat < L ? Math.sqrt(L * L - flat * flat) : 0;
      need = Math.max(need, _o.y - f.ankle.y - tall);
    }
    need = clamp(need, 0, 0.16);
    this.drop += (need - this.drop) * (need > this.drop ? 1 : Math.min(1, dt * 18));
    p[P.py] -= this.drop;
    for (let i = 0 as 0 | 1; ; i = 1) {
      const f = F[i];
      const short = legReach(p, i, d, f.ankle, f.turn);
      // it cannot hold on any longer
      if (short > 0.07 && f.len === 0 && !gait && dt > 0) { f.sx = f.x; f.sz = f.z; f.t = 0; f.len = 0.07; f.high = 0.05; }
      if (i === 1) break;
    }
    // ---- toes stay flat while the heel comes up
    for (let i = 0; i < 2; i++) {
      _o.set(0, 0, 1).applyQuaternion(F[i].turn);
      const pitch = Math.asin(clamp(-_o.y, -1, 1));
      const k = i ? P.bR : P.bL; if (pitch > 0.05 && p[k] < pitch) p[k] = Math.min(0.95, pitch);
    }
  }
}
