/**
 * Chase camera: springs behind the car, looks slightly ahead, widens the FOV
 * with speed (more on boost), shakes on impacts, can look backwards, and
 * orbits the car after the finish.
 */
import * as THREE from 'three';
import type { CarState } from '../sim/car';
import type { Track } from '../sim/track';
import { emptyHit } from '../sim/track';
import { CAR } from '../sim/car';

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private yaw = 0;
  private shake = 0;
  private initialized = false;
  private orbit = 0;
  private hit = emptyHit();
  /** 0..1 speed effect strength for post-processing. */
  speedFx = 0;

  constructor(private track: Track) {
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.3, 6000);
  }

  addShake(amount: number) {
    this.shake = Math.min(1.5, this.shake + amount);
  }

  reset() {
    this.initialized = false;
  }

  update(c: CarState, dt: number, lookBack: boolean, mode: 'chase' | 'orbit' | 'intro', introT = 0) {
    const speed = Math.hypot(c.vx, c.vz);
    const boost = c.boostTime > 0 ? 1 : 0;
    // Follow the direction of travel a bit when sliding, the heading otherwise.
    let targetYaw = c.yaw;
    if (speed > 8 && c.spinTime <= 0) {
      const velYaw = Math.atan2(c.vx, c.vz);
      let d = velYaw - c.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) < 1.2) targetYaw = c.yaw + d * 0.45;
    }
    if (!this.initialized) this.yaw = targetYaw;
    let dy = targetYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * (c.spinTime > 0 ? 1.5 : 6));

    const dist = 7.5 + Math.min(speed, 45) * 0.04 - boost * 0.6;
    const height = 3.0 + Math.min(speed, 45) * 0.012;
    let yaw = this.yaw + (lookBack ? Math.PI : 0);
    if (mode === 'orbit') {
      this.orbit += dt * 0.35;
      yaw = this.orbit;
    } else if (mode === 'intro') {
      yaw = this.yaw + (1 - introT) * 2.2;
    } else {
      this.orbit = this.yaw;
    }
    const d = mode === 'chase' ? dist : 11 + (mode === 'intro' ? (1 - introT) * 8 : 0);
    const h = mode === 'chase' ? height : 4.5 + (mode === 'intro' ? (1 - introT) * 4 : 0);
    const target = new THREE.Vector3(c.x - Math.sin(yaw) * d, c.y + h, c.z - Math.cos(yaw) * d);
    // Keep the camera above the ground.
    const g = this.track.terrainHeightOrRoad(target.x, target.z, this.hit);
    target.y = Math.max(target.y, g + 1.4);

    if (!this.initialized) {
      this.pos.copy(target);
      this.initialized = true;
    }
    const stiffness = lookBack || mode !== 'chase' ? 30 : 10;
    this.pos.lerp(target, 1 - Math.exp(-stiffness * dt));
    const ahead = lookBack ? 0 : 4 + Math.min(speed, 40) * 0.1;
    const lookTarget = new THREE.Vector3(c.x + Math.sin(this.yaw) * ahead, c.y + 1.4, c.z + Math.cos(this.yaw) * ahead);
    if (!this.look.lengthSq()) this.look.copy(lookTarget);
    this.look.lerp(lookTarget, 1 - Math.exp(-20 * dt));

    this.camera.position.copy(this.pos);
    if (this.shake > 0.001) {
      const s = this.shake * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-dt * 6);
    }
    this.camera.lookAt(this.look);

    // FOV + speed effect strength.
    const frac = Math.min(1.3, speed / CAR.maxSpeed);
    let fov = 68 + frac * 12 + boost * 8;
    // Narrow / portrait screens (phones): widen the vertical FOV so the
    // horizontal view matches a landscape screen of aspect 1.3.
    const aspect = this.camera.aspect;
    if (aspect < 1.3) {
      const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (1.3 / aspect);
      fov = Math.min(105, THREE.MathUtils.radToDeg(2 * Math.atan(t)));
    }
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
    const fx = Math.max(0, frac - 0.55) * 1.4 + boost * 0.6;
    this.speedFx += (Math.min(1, fx) - this.speedFx) * Math.min(1, dt * 5);
  }
}
