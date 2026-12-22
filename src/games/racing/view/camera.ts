/**
 * Chase camera with some mass to it: it hangs back when you accelerate, closes
 * in under braking, leans with the car, trembles with speed and gets thrown in
 * the direction of every hit. Looks backwards on request and circles the car
 * before the start and after the finish.
 */
import * as THREE from 'three';
import type { CarState } from '../sim/car';
import type { Track } from '../sim/track';
import { emptyHit } from '../sim/track';
import { CAR } from '../sim/car';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Smooth pseudo-random wobble in -1..1. */
const wobble = (t: number, s: number) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.17 + s * 2.3) * 0.3 + Math.sin(t * 4.31 + s * 5.1) * 0.2;

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0;
  private y = 0;
  private dist = 5.5;
  private roll = 0;
  private lastSpeed = 0;
  private push = 0;
  private initialized = false;
  private orbit = 0;
  private hit = emptyHit();
  private t = 0;
  /** Knocked-about offset (world space) and rotation, on springs. */
  private kick = new THREE.Vector3();
  private kickV = new THREE.Vector3();
  private twist = 0;
  private twistV = 0;
  private rumble = 0;
  private punch = 0;
  /** 0..1: wheels drumming over a kerb. */
  kerb = 0;
  /** 0..1 speed effect strength for post-processing. */
  speedFx = 0;
  /** Multiplies all shaking (accessibility). */
  shakeScale = 1;

  constructor(private track: Track) {
    this.camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.25, 7000);
  }

  /** A shove in a world direction, e.g. away from a wall. */
  shove(dx: number, dy: number, dz: number, twist = 0) {
    this.kickV.x += dx; this.kickV.y += dy; this.kickV.z += dz;
    this.twistV += twist;
  }

  /** Undirected shaking: explosions, rough ground. 0..1 */
  addShake(amount: number) {
    this.rumble = Math.min(1.2, this.rumble + amount);
  }

  /** Quick jolt of the lens on a heavy hit. */
  jolt(power: number) {
    this.punch = Math.max(this.punch, power);
  }

  reset() {
    this.initialized = false;
  }

  update(c: CarState, dt: number, lookBack: boolean, mode: 'chase' | 'orbit' | 'intro', introT = 0, lean = 0) {
    this.t += dt;
    const speed = Math.hypot(c.vx, c.vz);
    const frac = speed / CAR.maxSpeed;
    const boost = c.boostTime > 0 ? 1 : 0;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);

    // Look partly where the car is really going, so slides show its flank.
    let targetYaw = c.yaw;
    if (speed > 7) {
      const d = wrap(Math.atan2(c.vx, c.vz) - c.yaw);
      if (Math.abs(d) < 1.4 || c.spinTime > 0) targetYaw = c.yaw + d * (c.spinTime > 0 ? 1 : 0.62);
    }
    if (!this.initialized) this.yaw = targetYaw;
    this.yaw = wrap(this.yaw + wrap(targetYaw - this.yaw) * k(c.spinTime > 0 ? 3 : 7.5));

    // Acceleration you can feel: the car pulls away from the camera.
    const acc = dt > 0 ? Math.max(-45, Math.min(35, (speed - this.lastSpeed) / dt)) : 0;
    this.lastSpeed = speed;
    this.push += (acc - this.push) * k(5);
    const wantDist = 5.15 + frac * 0.75 + this.push * 0.028 + boost * 0.5;
    this.dist += (wantDist - this.dist) * k(7);
    const height = 1.62 + frac * 0.08;

    let yaw = this.yaw + (lookBack ? Math.PI : 0);
    let d = this.dist, h = height;
    if (mode === 'orbit') {
      this.orbit += dt * 0.28;
      yaw = this.orbit;
      d = 6.4; h = 1.35 + Math.sin(this.orbit * 0.7) * 0.5;
    } else if (mode === 'intro') {
      // A low sweep around the car while the lights count down.
      const e = introT * introT * (3 - 2 * introT);
      yaw = this.yaw + (1 - e) * 2.6;
      d = 5.2 + (1 - e) * 1.6; h = 0.75 + e * 0.87;
      this.orbit = this.yaw;
    } else {
      this.orbit = this.yaw + Math.PI * 0.25;
    }

    if (!this.initialized) {
      this.y = c.y;
      this.dist = wantDist;
      this.kick.set(0, 0, 0); this.kickV.set(0, 0, 0);
      this.twist = this.twistV = this.rumble = 0;
      this.initialized = true;
    }
    // Height follows with a delay: dips and crests move the car in the frame.
    this.y += (c.y - this.y) * k(c.grounded ? 13 : 7);
    this.y = Math.max(c.y - 1.6, Math.min(c.y + 1.2, this.y));

    const px = c.x - Math.sin(yaw) * d, pz = c.z - Math.cos(yaw) * d;
    let py = this.y + h;
    py = Math.max(py, this.track.terrainHeightOrRoad(px, pz, this.hit) + 0.55);

    // Springs for hits.
    const n = Math.max(1, Math.ceil(dt / 0.01));
    for (let i = 0; i < n; i++) {
      const q = dt / n;
      this.kickV.addScaledVector(this.kick, -230 * q).multiplyScalar(Math.exp(-11 * q));
      this.kick.addScaledVector(this.kickV, q);
      this.twistV = (this.twistV - this.twist * 190 * q) * Math.exp(-10 * q);
      this.twist += this.twistV * q;
    }
    this.kick.clampLength(0, 0.7);
    this.rumble *= Math.exp(-dt * 4.5);
    // Constant fine tremble that grows with speed, more on rough ground.
    const buzz = mode === 'chase' ? (Math.max(0, frac - 0.45) * 0.011 + boost * 0.007 + (c.offroad && c.grounded ? Math.min(1, frac * 2) * 0.03 : 0) + this.kerb * 0.017) : 0;
    const amp = (buzz + this.rumble * 0.11) * this.shakeScale;
    const T = this.t * 38;

    this.camera.position.set(
      px + this.kick.x * this.shakeScale + wobble(T, 1) * amp,
      py + this.kick.y * this.shakeScale + wobble(T * 1.1, 7) * amp,
      pz + this.kick.z * this.shakeScale + wobble(T * 0.93, 13) * amp,
    );
    const ahead = lookBack || mode !== 'chase' ? 0 : 5 + frac * 5;
    L.set(c.x + Math.sin(this.yaw) * ahead, this.y + (mode === 'chase' ? 0.95 : 0.6), c.z + Math.cos(this.yaw) * ahead);
    this.camera.lookAt(L);
    this.roll += (lean * 0.32 - this.roll) * k(6);
    this.camera.rotateZ((mode === 'chase' ? this.roll : 0) + this.twist * this.shakeScale + wobble(T * 0.8, 21) * amp * 0.12);

    let fov = mode === 'chase' ? 61 + Math.min(1.25, frac) * 15 + boost * 7 : 46;
    // Narrow / portrait screens (phones): keep the same sideways view.
    const aspect = this.camera.aspect;
    if (aspect < 1.3) {
      const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (1.3 / aspect);
      fov = Math.min(100, THREE.MathUtils.radToDeg(2 * Math.atan(t)));
    }
    this.camera.fov += (fov - this.camera.fov) * k(mode === 'chase' ? 4 : 2.5);
    this.punch *= Math.exp(-dt * 9);
    const steady = this.camera.fov;
    this.camera.fov -= this.punch * 7 * this.shakeScale;
    this.camera.updateProjectionMatrix();
    this.camera.fov = steady;
    const fx = Math.max(0, frac - 0.6) * 1.1 + boost * 0.55;
    this.speedFx += (Math.min(1, fx) - this.speedFx) * k(5);
  }
}
const L = new THREE.Vector3();
