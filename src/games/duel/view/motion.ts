/**
 * How a fighter gets from pose to pose. poses.ts says where the body should
 * be; this makes it move like a body:
 *
 *  - every joint follows its target on a critically damped spring that keeps
 *    its velocity, so a move flows out of whatever came before it, and joints
 *    further from the hips answer later (overlap);
 *  - loose springs on top carry momentum: the trunk drags on starts and stops,
 *    knees give on landing, blows shudder through chest, head and weapon;
 *  - feet are kept on the floor, and a foot that has to travel is picked up;
 *  - the head turns against the shoulders to stay on the rival.
 *
 * No allocation per frame, and no randomness: the same fight looks the same.
 */
import type { FighterState } from '../sim/types';
import type { AnimInfo } from './poses';
import { LEG_FIRST, LEG_LAST, P, POSE_N, legIK, type Dims, type Pose } from './rig';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** How quickly each joint answers, against the hips. */
const FOLLOW = (() => {
  const f = new Float32Array(POSE_N).fill(1);
  const set = (v: number, ...k: number[]) => { for (const i of k) f[i] = v; };
  set(0.94, P.spX, P.spY, P.spZ); set(0.86, P.chX, P.chY, P.chZ); set(0.72, P.hdX, P.hdY, P.hdZ);
  set(0.78, P.aLx, P.aLz, P.aLy); set(0.82, P.aRx, P.aRz, P.aRy); set(0.68, P.eL, P.eR);
  set(0.56, P.wL, P.wR, P.aLt, P.aRt, P.aLb, P.aRb, P.flL, P.flR); set(0.7, P.spP, P.spW, P.slide, P.grD);
  return f;
})();

/** A loose spring that rests at 0. */
class Loose {
  x = 0; v = 0;
  constructor(private w: number, private z: number) {}
  kick(v: number, max = 12) { this.v = clamp(this.v + v, -max, max); }
  step(h: number) { this.v += (-this.w * this.w * this.x - 2 * this.z * this.w * this.v) * h; this.x += this.v * h; }
  rest() { this.x = this.v = 0; }
}

export class Motion {
  /** The finished pose of this frame. */
  readonly pose: Pose = new Float32Array(POSE_N);
  readonly react = { side: 1, heavy: 0, low: false };
  /** Turning round: 1 → 0 through the turn. */
  turn = 0;
  private readonly cur: Pose = new Float32Array(POSE_N);
  private readonly vel = new Float32Array(POSE_N);
  private readonly lean = new Loose(11, 0.42);
  private readonly squash = new Loose(17, 0.45);
  private readonly recoilX = new Loose(18, 0.3);
  private readonly recoilY = new Loose(16, 0.32);
  private readonly head = new Loose(21, 0.26);
  private readonly whip = new Loose(26, 0.17);
  private readonly loose = [this.lean, this.squash, this.recoilX, this.recoilY, this.head, this.whip];
  private look = 0.8; private lookX = 0;
  private fresh = true;
  private frozenFor = 0;
  private hits = 0;
  private lastState: FighterState['state'] = 'idle';
  private lastTicks = 0; private lastY = 0; private lastVy = 0; private lastV = 0; private lastX = 0;
  private hitAge = 1;
  private lastDrive = 0;
  private readonly footX = [0, 0];
  private readonly lift = [0, 0];

  constructor(private readonly d: Dims, private readonly height: number, stance: Pose, private readonly weight: number) { this.cur.set(stance); this.pose.set(stance); }

  snap() { this.fresh = true; }

  /** Notice what happened since the last frame: hits, landings, turns, sudden stops. Call before the target pose is made. */
  sense(fs: FighterState, frozen: boolean, dt: number) {
    const st = fs.state, fwd = (fs.vx || 0) * (fs.facing || 1), changed = st !== this.lastState;
    this.hitAge += dt;
    const hurt = st === 'hit' || st === 'launched' || st === 'thrown' || st === 'wallBounce';
    const again = hurt && fs.stateTicks < this.lastTicks;
    if (hurt && (changed || again) && this.hitAge > 0.03) {
      this.hits++; this.hitAge = 0;
      this.react.side = this.hits % 2 ? 1 : -1;
      this.react.low = this.hits % 3 === 0 && st === 'hit';
      this.react.heavy = 0;
    }
    if (hurt && this.hitAge < 0.12) this.react.heavy = Math.max(this.react.heavy, st === 'hit' ? clamp((Math.abs(fwd) - 3.2) / 3.5, 0, 1) : 1);
    if (hurt && this.hitAge === 0) {
      const p = 1 + (st === 'hit' ? 0 : 0.6), s = this.react.side;
      this.head.kick(this.react.low ? 5 * p : -8 * p, 20); this.recoilX.kick(this.react.low ? 3 * p : -3.6 * p);
      this.recoilY.kick(s * 5 * p); this.squash.kick(-0.7 * p); this.whip.kick(4);
    }
    // Contact: the blow comes back up the arm that threw it, or through the guard.
    if (frozen && this.frozenFor === 0) {
      if (st === 'attack') { this.recoilX.kick(-1.7); this.recoilY.kick(-2.4); this.whip.kick(-5); this.squash.kick(-0.5); this.vel[P.eR] += 4; this.vel[P.eL] += 2; this.head.kick(-1.5); }
      else if (st === 'block' || st === 'crouchBlock') { this.recoilX.kick(-3.2); this.lean.kick(-1.6); this.squash.kick(-0.9); this.whip.kick(6); this.vel[P.px] -= 1.1; this.vel[P.aLx] -= 5; this.vel[P.aRx] -= 5; this.head.kick(-2.5); }
    }
    this.frozenFor = frozen ? this.frozenFor + dt + 1e-6 : 0;

    const jumped = Math.abs(fs.x - this.lastX) > 1.2;
    if (jumped) { this.footX[0] = this.footX[1] = NaN; }
    if (!frozen && !jumped) this.lean.kick(-clamp(fwd - this.lastV, -7, 7) * 0.55 / this.weight, 5);
    this.lastV = fwd;
    if (this.lastY > 0.12 && fs.y <= 0.02 && st !== 'down') { const v = clamp(-this.lastVy, 3, 13); this.squash.kick(-0.3 * v * this.weight, 5); this.lean.kick(0.12 * v, 5); this.whip.kick(3); }
    if (changed) {
      if (st === 'jump' && fs.vy > 0) { this.squash.kick(1.5); this.whip.kick(-3); }
      if (st === 'crouch') this.squash.kick(-0.9);
      if (this.lastState === 'crouch') this.squash.kick(0.8);
      if (st === 'hover') { this.squash.kick(0.9); this.lean.kick(0.6); }
      if (this.lastState === 'pulled') this.lean.kick(2.2);
      if (st === 'down') { this.recoilX.kick(2.5); this.head.kick(4); }
    }
    this.lastState = st; this.lastTicks = fs.stateTicks; this.lastY = fs.y; this.lastVy = fs.vy; this.lastX = fs.x;
    if (this.turn > 0) this.turn = Math.max(0, this.turn - dt / 0.2);
  }

  /** Move towards `goal` for `dt` seconds and write this frame's pose. */
  step(goal: Pose, info: AnimInfo, fs: FighterState, dt: number, frozen: boolean) {
    const { cur, vel, pose } = this;
    if (this.fresh) {
      cur.set(goal); vel.fill(0); for (const l of this.loose) l.rest();
      this.look = info.look; this.lookX = info.lookX; this.fresh = false; this.turn = 0; this.footX[0] = this.footX[1] = NaN;
    }
    // Hitstop: the body sinks into the contact for a moment, then hangs there.
    const h = frozen ? dt * Math.max(0.03, 0.55 - this.frozenFor * 9) : dt;
    if (h > 0) {
      const attack = fs.state === 'attack';
      for (const c of [P.tumble, P.yaw] as const) cur[c] -= TAU * Math.round((cur[c] - goal[c]) / TAU);
      for (let i = 0; i < POSE_N; i++) {
        const w = info.legs && ((i >= LEG_FIRST && i <= LEG_LAST) || i === P.py) ? info.legs : info.rate * (attack ? 0.75 + 0.25 * FOLLOW[i] : FOLLOW[i]);
        const e = Math.exp(-w * h), x = cur[i] - goal[i], q = (vel[i] + w * x) * h;
        vel[i] = (vel[i] - w * q) * e; cur[i] = goal[i] + (x + q) * e;
      }
      // Fast arms and shoulders set the weapon and the loose hand ringing when they stop.
      const drive = vel[P.aRx] + vel[P.eR] * 0.6 + vel[P.chY] * 0.8;
      this.whip.kick(clamp(this.lastDrive - drive, -14, 14) * 0.045, 7);
      this.lastDrive = drive;
      const n = Math.max(1, Math.ceil(h * 120));
      for (const l of this.loose) for (let k = 0; k < n; k++) l.step(h / n);
      const q = 1 - Math.exp(-20 * h);
      this.look += (info.look - this.look) * q; this.lookX += (info.lookX - this.lookX) * q;
    }

    pose.set(cur);
    const lean = this.lean.x, rx = this.recoilX.x, ry = this.recoilY.x, whip = this.whip.x;
    pose[P.py] += this.squash.x * (info.planted || fs.y < 0.05 ? 1 : 0.4);
    pose[P.spX] += lean * 0.55 + rx * 0.6 - this.squash.x * 0.9; pose[P.chX] += lean * 0.3 + rx * 0.55;
    pose[P.chY] += ry * 0.6; pose[P.spY] += ry * 0.3;
    pose[P.aLx] += lean * 0.7 - rx * 0.4; pose[P.aRx] += lean * 0.6 - rx * 0.4;
    pose[P.aLz] -= this.squash.x * 1.6; pose[P.aRz] -= this.squash.x * 1.6;
    // The free arm swings against the shoulders.
    pose[P.aLy] += clamp(-vel[P.chY] * 0.018, -0.35, 0.35) * (1 - clamp(pose[P.grL], 0, 1));
    pose[P.wL] += whip * 0.5; pose[P.wR] += whip * 0.5; pose[P.eL] += whip * 0.22; pose[P.spP] += whip * 0.16; pose[P.spW] += whip * 0.05;

    // Head: turn against whatever the trunk is doing.
    const T = pose[P.yaw] + pose[P.pelY] + pose[P.spY] + pose[P.chY], X = pose[P.tumble] + pose[P.pelX] + pose[P.spX] + pose[P.chX];
    const k = this.look;
    pose[P.hdY] += (clamp(-T * 0.86, -1.25, 1.25) - pose[P.hdY]) * k;
    pose[P.hdX] += (clamp(-X * 0.86 + this.lookX, -1.05, 0.95) - pose[P.hdX]) * k;
    pose[P.hdX] += this.head.x * 0.8 + lean * 0.2; pose[P.hdZ] += ry * 0.35;

    this.feet(fs, info, dt, frozen);
    if (this.turn > 0) {
      // Step through: weight dips, one foot then the other.
      const u = 1 - this.turn, a = Math.sin(Math.min(1, u * 1.8) * Math.PI), b = Math.sin(clamp(u * 1.8 - 0.8, 0, 1) * Math.PI);
      pose[P.py] -= 0.03 * Math.sin(u * Math.PI);
      pose[P.tLx] += 0.35 * a; pose[P.kL] += 0.7 * a; pose[P.tRx] += 0.35 * b; pose[P.kR] += 0.7 * b;
    }
  }

  /** Keep soles on the floor; pick up a foot that is sliding along it. */
  private feet(fs: FighterState, info: AnimInfo, dt: number, frozen: boolean) {
    const { cur, pose, d } = this;
    if (fs.y > 0.05 || Math.abs(pose[P.tumble]) > 0.4) { this.footX[0] = this.footX[1] = NaN; this.lift[0] = this.lift[1] = 0; return; }
    for (let i = 0 as 0 | 1; ; i = 1) {
      const o = i ? P.tRx : P.tLx;
      // where the smoothed pose, without the loose springs, puts this ankle
      const t = cur[o], k = cur[o + 2], z = cur[P.px] + d.L1 * Math.sin(t) + d.L2 * Math.sin(t - k);
      const y = d.hipY + cur[P.py] - d.L1 * Math.cos(t) - d.L2 * Math.cos(t - k) - d.ankle;
      const wx = (fs.x * (fs.facing || 1)) / this.height + z;
      const v = dt > 0 && Number.isFinite(this.footX[i]) ? Math.abs(wx - this.footX[i]) / dt : 0;
      this.footX[i] = wx;
      if (!frozen) this.lift[i] += ((info.planted && this.turn <= 0 ? clamp((v - 0.45) * 0.028, 0, 0.085) : 0) - this.lift[i]) * Math.min(1, dt * 24);
      const up = Math.max(0, y) + (y < 0.05 ? this.lift[i] : 0);
      if (info.planted || y < 0) {
        const bend = pose[o + 3] - (pose[o] - pose[o + 2]);
        legIK(pose, i, z, up, d);
        // heel comes up first, toes stay down
        pose[o + 3] += info.planted ? clamp(up * 5, 0, 0.55) : clamp(bend, -0.3, 0.6);
      }
      if (i === 1) break;
    }
  }
}
