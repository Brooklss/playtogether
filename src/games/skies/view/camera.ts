/**
 * Third-person follow camera. Swings behind the hero as they run, can be
 * turned by mouse / right stick / keys, slides in front of walls, and turns
 * into a side-on camera in 2D sections.
 */
import * as THREE from 'three';
import type { World } from '../sim/world';

export class FollowCam {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1500);
  /** Direction the camera looks (0 = towards -z). */
  yaw = 0;
  pitch = 0.32;
  dist = 8.5;
  private focus = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private manualT = 0;
  private sideK = 0;
  private first = true;
  private dir = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  /** Camera-relative input → world direction. */
  toWorld(ix: number, iy: number): [number, number] {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    return [rx * ix + fx * iy, rz * ix + fz * iy];
  }

  turn(dYaw: number, dPitch: number) {
    if (Math.abs(dYaw) + Math.abs(dPitch) < 1e-5) return;
    this.yaw += dYaw;
    this.pitch = Math.max(-0.25, Math.min(1.15, this.pitch + dPitch));
    this.manualT = 1.5;
  }

  private liftPitch = 0.32;

  /** How far back the camera can go at this pitch before hitting a wall. */
  private freeDistance(world: World, pitch: number) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const dx = Math.sin(this.yaw) * cp, dy = sp, dz = Math.cos(this.yaw) * cp;
    const at = (d: number) => insideSolid(world, this.focus.x + dx * d, this.focus.y + dy * d, this.focus.z + dz * d, 0.3);
    const N = 30;
    for (let i = 1; i <= N; i++) {
      const d = (i / N) * this.dist;
      if (!at(d)) continue;
      // A thin wall: sit inside it (walls are invisible from inside), so the
      // view isn't squashed against the hero's back.
      for (let k = 1; k <= 8; k++) {
        const e = d + k * 0.25;
        if (e >= this.dist) return this.dist;
        if (!at(e)) return Math.min(this.dist, d + k * 0.25 * 0.5 + 0.2);
      }
      return Math.max(2.2, d - 0.5);
    }
    return this.dist;
  }

  snap(yaw: number) {
    this.yaw = yaw;
    this.first = true;
  }

  update(dt: number, hx: number, hy: number, hz: number, heroYaw: number, speed: number, side: { z: number; dist: number } | null, world: World) {
    this.manualT = Math.max(0, this.manualT - dt);
    this.sideK += ((side ? 1 : 0) - this.sideK) * Math.min(1, dt * 3);
    // Swing in behind a running hero (not when running at the camera).
    if (!side && this.manualT <= 0 && speed > 1) {
      let d = heroYaw - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) < 2.4) this.yaw += d * Math.min(1, dt * 1.1 * Math.min(1, speed / 7));
    }
    const target = this.tmp.set(hx, hy + 1.3, hz);
    if (this.first) this.focus.copy(target);
    this.focus.x += (target.x - this.focus.x) * Math.min(1, dt * 10);
    this.focus.z += (target.z - this.focus.z) * Math.min(1, dt * 10);
    this.focus.y += (target.y - this.focus.y) * Math.min(1, dt * 5);
    // A wall behind the hero: first rise over it, then pull in if still blocked.
    let want = this.pitch;
    let dist = this.dist;
    for (let p = this.pitch; p <= 1.2; p += 0.1) {
      const free = this.freeDistance(world, p);
      want = p;
      dist = free;
      if (free >= this.dist - 0.01) break;
    }
    if (dist < this.dist - 0.01) {
      want = this.pitch;
      dist = this.freeDistance(world, want);
    }
    this.liftPitch += (want - this.liftPitch) * Math.min(1, dt * 5);
    const cp = Math.cos(this.liftPitch), sp = Math.sin(this.liftPitch);
    this.dir.set(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    dist = Math.min(dist, this.freeDistance(world, this.liftPitch));
    const orbit = new THREE.Vector3().copy(this.focus).addScaledVector(this.dir, dist);
    // Side view: from the -z side looking +z, a little above.
    if (side) {
      const sidePos = new THREE.Vector3(this.focus.x, this.focus.y + 2.5, side.z - side.dist);
      orbit.lerp(sidePos, this.sideK);
      if (this.sideK > 0.5) this.yaw = Math.PI;
    } else if (this.sideK > 0.01) {
      orbit.lerp(new THREE.Vector3(this.focus.x, this.focus.y + 2.5, this.focus.z - 17), this.sideK);
    }
    if (this.first) this.pos.copy(orbit);
    this.pos.lerp(orbit, Math.min(1, dt * 12));
    this.first = false;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.focus);
  }
}

function insideSolid(world: World, x: number, y: number, z: number, pad: number) {
  for (const b of world.bodies) {
    if (!b.solid || b.def.hazard) continue;
    if (y < b.bottom - pad || y > b.top + pad) continue;
    if (b.def.shape === 'cyl') {
      if (Math.hypot(x - b.x, z - b.z) < b.radius + pad) return true;
      continue;
    }
    if (b.half[0] < 1.2 && b.half[2] < 1.2) continue; // ignore small things
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const dx = x - b.x, dz = z - b.z;
    const lx = c * dx - s * dz, lz = s * dx + c * dz;
    if (Math.abs(lx) < b.half[0] + pad && Math.abs(lz) < b.half[2] + pad) return true;
  }
  return false;
}
