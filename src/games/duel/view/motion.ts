/**
 * How a fighter gets from pose to pose. poses.ts says where the body should
 * be; this makes it move like a body:
 *
 *  - every joint follows its target on a critically damped spring that keeps
 *    its velocity, so a move flows out of whatever came before it, and joints
 *    further from the hips answer later (overlap);
 *  - loose springs on top carry momentum: the trunk drags on starts and stops,
 *    knees give on landing, blows shudder through chest, head and weapon;
 *  - feet are pinned to the floor, and step when the body leaves them behind
 *    (clipsteps.ts);
 *  - the head turns against the shoulders to stay on the rival.
 *
 * No allocation per frame, and no randomness: the same fight looks the same.
 */
import type { FighterState } from '../sim/types';
import type { AnimInfo, Reaction } from './poses';
import { flip } from './clips';
import { Footwork } from './clipsteps';
import { P, PART, POSE_N, Part, likeness, type Dims, type Pose } from './rig';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** How quickly each joint answers, against the hips. */
const FOLLOW = (() => {
  const f = new Float32Array(POSE_N).fill(1);
  const set = (v: number, ...k: number[]) => { for (const i of k) f[i] = v; };
  set(0.94, P.spX, P.spY, P.spZ); set(0.86, P.chX, P.chY, P.chZ); set(0.72, P.hdX, P.hdY, P.hdZ);
  set(0.78, P.aLx, P.aLz, P.aLy); set(0.82, P.aRx, P.aRz, P.aRy); set(0.68, P.eL, P.eR);
  set(0.56, P.wL, P.wR, P.aLt, P.aRt, P.aLb, P.aRb, P.flL, P.flR, P.uL, P.uR); set(0.7, P.spP, P.spW, P.slide, P.grD);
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
  readonly react: Reaction = { side: 1, heavy: 0, reel: 'none', lying: false, tip: 0 };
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
  /** Left and right hand on the wrist: they go on when the forearm stops. */
  private readonly flopL = new Loose(23, 0.27);
  private readonly flopR = new Loose(22, 0.27);
  private readonly loose = [this.lean, this.squash, this.recoilX, this.recoilY, this.head, this.whip, this.flopL, this.flopR];
  /** How hard each arm was started or stopped this frame, for the fingers (+ = stopped on its way out). */
  readonly jolt = [0, 0];
  private look = 0.8; private lookX = 0;
  private fresh = true;
  private frozenFor = 0;
  /** A blow has just landed: how far to put the body on its impact (or reaction) pose at once, before it hangs there. */
  private strike = 0;
  private hits = 0;
  private lastState: FighterState['state'] = 'idle';
  private lastTicks = 0; private lastY = 0; private lastVy = 0; private lastV = 0; private lastX = 0;
  private hitAge = 1;
  private lastDrive = 0;
  private readonly swing = [0, 0];
  private readonly steps: Footwork;
  private side = 0;

  constructor(d: Dims, private readonly height: number, stance: Pose, private readonly weight: number) { this.cur.set(stance); this.pose.set(stance); this.steps = new Footwork(d); }

  snap() { this.fresh = true; }

  /**
   * The simulation turned the fighter round on the spot. The model is mirrored
   * for that, so mirror the body in it as well: on screen nothing jumps, and
   * the springs carry the turn on from there.
   */
  mirror() {
    for (const p of [this.cur, this.vel]) { flip(p); p[P.spW] = -p[P.spW]; }
    this.cur[P.yaw] += Math.PI; // (the mirror has already turned its sign round)
    this.steps.reset();
  }

  /** Notice what happened since the last frame: hits, landings, turns, sudden stops. Call before the target pose is made. */
  sense(fs: FighterState, frozen: boolean, dt: number) {
    const st = fs.state, fwd = (fs.vx || 0) * (fs.facing || 1), changed = st !== this.lastState;
    this.hitAge += dt;
    const hurt = st === 'hit' || st === 'launched' || st === 'thrown' || st === 'wallBounce';
    const again = hurt && fs.stateTicks < this.lastTicks;
    if (hurt && (changed || again) && this.hitAge > 0.03) {
      this.hits++; this.hitAge = 0;
      this.react.side = this.hits % 2 ? 1 : -1;
      this.react.reel = fs.reel && fs.reel !== 'none' ? fs.reel : this.hits % 3 === 0 && st === 'hit' ? 'body' : 'head';
      this.react.heavy = 0;
      this.react.tip = st === 'launched' && this.lastY > 0.25 && this.react.lying ? clamp(-this.cur[P.tumble], 0, 1.3) : 0;
    }
    if (hurt && this.hitAge < 0.12) this.react.heavy = Math.max(this.react.heavy, st === 'hit' ? clamp((Math.abs(fwd) - 3.2) / 3.5, 0, 1) : 1);
    if (hurt && this.hitAge === 0 && st !== 'thrown') this.strike = st === 'wallBounce' ? 0 : st === 'launched' && this.react.lying ? 0.2 : 0.82; // (off a wall the body is already flying: it bends, it does not jump)
    // Parried, or the guard broken: the arms are already flying as the moment hangs.
    if (changed && st === 'stagger') { this.strike = 0.6; this.recoilX.kick(-3); this.head.kick(-4); this.whip.kick(5); }
    if (changed && st === 'parry') this.strike = 0.85;
    // Beaten, and struck again: the body is thrown into the blow as the moment hangs.
    if (st === 'dazed' && frozen && this.frozenFor === 0 && fs.stateTicks > 2) { this.strike = 0.8; this.squash.kick(-0.5); this.whip.kick(5); }
    if (hurt && this.hitAge === 0) {
      const p = 1 + (st === 'hit' ? 0 : 0.6), s = this.react.side, low = this.react.reel === 'body' || this.react.reel === 'crumple';
      this.head.kick(low ? 5 * p : -8 * p, 20); this.recoilX.kick(low ? 3 * p : -3.6 * p);
      this.recoilY.kick(s * 5 * p); this.squash.kick(-0.7 * p); this.whip.kick(4);
    }
    // Contact: the blow comes back up the arm that threw it, or through the guard.
    if (frozen && this.frozenFor === 0) {
      if (st === 'attack' && fs.stateTicks > 0) { this.strike = 0.75; this.recoilX.kick(-1.7); this.recoilY.kick(-2.4); this.whip.kick(-5); this.squash.kick(-0.5); this.vel[P.eR] += 4; this.vel[P.eL] += 2; this.head.kick(-1.5); }
      else if (st === 'block' || st === 'crouchBlock') { this.strike = 0.6; this.recoilX.kick(-3.2); this.lean.kick(-1.6); this.squash.kick(-0.9); this.whip.kick(6); this.vel[P.px] -= 1.1; this.vel[P.aLx] -= 5; this.vel[P.aRx] -= 5; this.head.kick(-2.5); }
    }
    this.frozenFor = frozen ? this.frozenFor + dt + 1e-6 : 0;

    const jumped = Math.abs(fs.x - this.lastX) > 1.2;
    if (jumped) this.steps.reset();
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
    if (st === 'launched' || st === 'down' || st === 'wallBounce' || st === 'thrown') this.react.lying = true; else if (st !== 'ko') this.react.lying = false;
    this.lastState = st; this.lastTicks = fs.stateTicks; this.lastY = fs.y; this.lastVy = fs.vy; this.lastX = fs.x;
    if (this.turn > 0) this.turn = Math.max(0, this.turn - dt / 0.2);
  }

  /** A blow landed at this height of the body (0 = the soles, 1 = the crown), this hard (1 = a heavy one): the part that was hit gives first. */
  struck(at: number, k: number) {
    if (this.react.lying) { this.recoilY.kick(this.react.side * 3 * k); this.recoilX.kick((at > 0.6 ? -2.5 : 2.5) * k); return; }
    if (at > 0.78) { this.head.kick(-5 * k, 20); this.recoilX.kick(-1.4 * k); }
    else if (at > 0.42) { this.recoilX.kick(2.8 * k); this.head.kick(2.4 * k, 20); }
    else { this.squash.kick(-0.7 * k); this.lean.kick(1.5 * k); }
  }

  /** Move towards `goal` for `dt` seconds and write this frame's pose. `x` is where along the stage the hero is drawn. */
  step(goal: Pose, info: AnimInfo, fs: FighterState, dt: number, frozen: boolean, x = fs.x) {
    const { cur, vel, pose } = this;
    this.jolt[0] = this.jolt[1] = 0;
    if (this.fresh) {
      cur.set(goal); vel.fill(0); for (const l of this.loose) l.rest();
      this.look = info.look; this.lookX = info.lookX; this.fresh = false; this.turn = 0; this.steps.reset();
    }
    if (this.strike > 0) { for (let i = 0; i < POSE_N; i++) { cur[i] += (goal[i] - cur[i]) * this.strike; vel[i] *= 0.25; } this.strike = 0; }
    // Hitstop: the body sinks into the contact for a moment, then hangs there.
    const h = frozen ? dt * Math.max(0.03, 0.55 - this.frozenFor * 9) : dt;
    if (h > 0) {
      const attack = fs.state === 'attack';
      for (const c of [P.tumble, P.yaw, P.roll, P.spP, P.spW] as const) cur[c] -= TAU * Math.round((cur[c] - goal[c]) / TAU);
      likeness(cur, goal, vel);
      for (let i = 0; i < POSE_N; i++) {
        const w = info.legs && ((PART[i] & Part.Legs) || i === P.py) ? info.legs : info.rate * (attack ? 0.75 + 0.25 * FOLLOW[i] : FOLLOW[i]);
        const e = Math.exp(-w * h), x = cur[i] - goal[i], q = (vel[i] + w * x) * h;
        vel[i] = (vel[i] - w * q) * e; cur[i] = goal[i] + (x + q) * e;
      }
      // Fast arms and shoulders set the weapon and the loose hand ringing when they stop.
      const drive = vel[P.aRx] + vel[P.eR] * 0.6 + vel[P.chY] * 0.8;
      this.whip.kick(clamp(this.lastDrive - drive, -14, 14) * 0.045, 7);
      this.lastDrive = drive;
      for (let i = 0; i < 2; i++) {
        const o = i ? P.aRx : P.aLx, v = vel[o] + vel[o + 3] * 0.8 + vel[P.chY] * (i ? 0.7 : -0.7), j = clamp(this.swing[i] - v, -16, 16);
        this.swing[i] = v; this.jolt[i] = j;
        (i ? this.flopR : this.flopL).kick(-j * 0.16, 9);
      }
      const n = Math.max(1, Math.ceil(h * 120));
      for (const l of this.loose) for (let k = 0; k < n; k++) l.step(h / n);
      const q = 1 - Math.exp(-20 * h);
      this.look += (info.look - this.look) * q; this.lookX += (info.lookX - this.lookX) * q;
    }

    pose.set(cur);
    const lean = this.lean.x, rx = this.recoilX.x, ry = this.recoilY.x, whip = this.whip.x;
    const sink = this.squash.x * (info.planted || fs.y < 0.05 ? 1 : 0.4);
    pose[P.spX] += lean * 0.55 + rx * 0.6 - this.squash.x * 0.9; pose[P.chX] += lean * 0.3 + rx * 0.55;
    pose[P.chY] += ry * 0.6; pose[P.spY] += ry * 0.3;
    pose[P.aLx] += lean * 0.7 - rx * 0.4; pose[P.aRx] += lean * 0.6 - rx * 0.4;
    pose[P.aLz] -= this.squash.x * 1.6; pose[P.aRz] -= this.squash.x * 1.6;
    // The free arm swings against the shoulders.
    pose[P.aLy] += clamp(-vel[P.chY] * 0.018, -0.35, 0.35) * (1 - clamp(pose[P.grL], 0, 1));
    pose[P.wL] += whip * 0.25 - this.flopL.x * 0.8; pose[P.wR] += whip * 0.25 - this.flopR.x * 0.8; pose[P.aLb] -= this.flopL.x * 0.35; pose[P.aRb] -= this.flopR.x * 0.35; pose[P.eL] += whip * 0.22; pose[P.spP] += whip * 0.16; pose[P.spW] += whip * 0.05;

    // Head: turn against whatever the trunk is doing.
    const T = pose[P.yaw] + pose[P.pelY] + pose[P.spY] + pose[P.chY], X = pose[P.tumble] + pose[P.pelX] + pose[P.spX] + pose[P.chX];
    const k = this.look;
    pose[P.hdY] += (clamp(-T * 0.86, -1.25, 1.25) - pose[P.hdY]) * k;
    pose[P.hdX] += (clamp(-X * 0.86 + this.lookX, -1.05, 0.95) - pose[P.hdX]) * k;
    pose[P.hdX] += this.head.x * 0.8 + lean * 0.2; pose[P.hdZ] += ry * 0.35;

    const face = fs.facing === -1 ? -1 : 1;
    if (face !== this.side) { this.side = face; this.steps.reset(); }
    if (this.turn > 0) {
      // Step through: weight dips, one foot then the other.
      const u = 1 - this.turn, a = Math.sin(Math.min(1, u * 1.8) * Math.PI), b = Math.sin(clamp(u * 1.8 - 0.8, 0, 1) * Math.PI);
      pose[P.py] -= 0.03 * Math.sin(u * Math.PI);
      pose[P.tLx] += 0.35 * a; pose[P.kL] += 0.7 * a; pose[P.tRx] += 0.35 * b; pose[P.kR] += 0.7 * b;
    }
    const stands = info.planted && fs.y < 0.05 && info.up < 0.05 && this.turn <= 0;
    this.steps.solve(pose, (x * face) / this.height, frozen ? dt * Math.max(0, 0.8 - this.frozenFor * 8) : dt, 0.55 * (1 - info.own), stands, info.legs > 0, sink);
  }
}
