/**
 * Visual representation of one car: model, wheel spin/steer, chassis tilt
 * from the ground slope, drift sparks, boost flame, shield bubble, name tag.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { accentFor, buildCar, buildCarGeometry, type CarModel } from './carModels';
import type { CarState } from '../sim/car';
import type { Track } from '../sim/track';
import { emptyHit } from '../sim/track';
import type { Effects } from './effects';

const DRIFT_COLORS = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c86bff'];

export class CarView {
  readonly model: CarModel;
  private geo: ReturnType<typeof buildCarGeometry>;
  private wheelSpin = 0;
  private pitch = 0;
  private roll = 0;
  private tag: THREE.Sprite | null = null;
  private hit = emptyHit();
  private emitAcc = 0;

  constructor(core: RenderCore, scene: THREE.Scene, color: string, name: string | null, private track: Track, style: number) {
    const sky = track.def.sky;
    const env = core.skyEnvironment(sky.top, sky.horizon, sky.fog, sky.night ? ['#ff3d9a', '#22d3ee', '#8b5cf6'] : undefined);
    const paint = core.material({ vertexColors: true, flat: false, roughness: 0.3, metalness: sky.night ? 0.3 : 0.08, clearcoat: sky.night ? 1 : 0.6 });
    const trim = core.material({ vertexColors: true, flat: false, roughness: 0.55, metalness: 0.2 });
    for (const m of [paint, trim]) {
      if (env && m instanceof THREE.MeshStandardMaterial) {
        m.envMap = env;
        m.envMapIntensity = m === paint ? (sky.night ? 1.6 : 0.65) : 0.6;
      }
    }
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    glow.color.setScalar(2.4);
    this.geo = buildCarGeometry(style, color, accentFor(color));
    this.model = buildCar(this.geo, { paint, trim, glow }, color, core.preset.shadows !== 'none', sky.night ? 1.5 : 0.55);
    this.model.blob.visible = core.preset.shadows === 'none';
    scene.add(this.model.root);
    if (name) {
      this.tag = makeTag(name, color);
      this.tag.position.y = 3.1;
      this.model.root.add(this.tag);
    }
  }

  /** Place the model from a car state (already interpolated/predicted). */
  update(c: CarState, dt: number, steer: number, fx: Effects | null, showTag: boolean) {
    const m = this.model;
    const hidden = c.respawnTime > 0;
    m.root.visible = !hidden || Math.floor(c.respawnTime * 12) % 2 === 0;
    m.root.position.set(c.x, c.y, c.z);
    m.root.rotation.y = c.yaw;

    // Tilt the chassis to the ground: sample heights in front/behind and left/right.
    const s = Math.sin(c.yaw);
    const co = Math.cos(c.yaw);
    let targetPitch = 0;
    let targetRoll = 0;
    if (c.grounded) {
      const hF = this.track.terrainHeightOrRoad(c.x + s * 1.6, c.z + co * 1.6, this.hit);
      const hB = this.track.terrainHeightOrRoad(c.x - s * 1.6, c.z - co * 1.6, this.hit);
      const hR = this.track.terrainHeightOrRoad(c.x - co * 1.0, c.z + s * 1.0, this.hit);
      const hL = this.track.terrainHeightOrRoad(c.x + co * 1.0, c.z - s * 1.0, this.hit);
      targetPitch = -Math.atan2(hF - hB, 3.2);
      targetRoll = Math.atan2(hR - hL, 2.0);
    } else {
      targetPitch = -Math.atan2(c.vy, Math.max(10, Math.hypot(c.vx, c.vz))) * 0.6;
    }
    // Lean out of drifts and turns.
    targetRoll += c.driftDir * 0.08 + c.yawRate * 0.025;
    const k = Math.min(1, dt * 12);
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;
    m.chassis.rotation.set(this.pitch, c.spinTime > 0 ? 0 : -c.driftDir * 0.22, this.roll, 'YXZ');

    const fwd = c.vx * s + c.vz * co;
    this.wheelSpin += (fwd / 0.42) * dt;
    for (const w of m.wheels) w.rotation.x = this.wheelSpin;
    for (const p of m.frontPivots) p.rotation.y = -steer * 0.45;

    m.shield.visible = c.shieldTime > 0;
    if (m.shield.visible) m.shield.rotation.y += dt;
    m.flame.visible = c.boostTime > 0;
    if (m.flame.visible) {
      const f = 0.8 + Math.random() * 0.45;
      m.flame.scale.set(f, f, f * (1 + Math.min(1.5, c.boostTime) * 0.5));
    }
    m.blob.position.y = 0.05 + (c.grounded ? 0 : -Math.min(6, c.airTime * 4));
    if (this.tag) this.tag.visible = showTag;

    if (!fx || hidden) return;
    // Particles: drift sparks, boost flames, off-road dust.
    this.emitAcc += dt * 60;
    const n = Math.floor(this.emitAcc);
    this.emitAcc -= n;
    const speed = Math.hypot(c.vx, c.vz);
    for (let i = 0; i < n; i++) {
      const rx = -co;
      const rz = s;
      if (c.driftDir !== 0 && c.grounded) {
        const col = DRIFT_COLORS[c.driftLevel];
        for (const side of [-1, 1]) {
          fx.glow.emit({
            x: c.x - s * 1.4 + rx * side * 0.95, y: c.y + 0.25, z: c.z - co * 1.4 + rz * side * 0.95,
            vx: (Math.random() - 0.5) * 4 - c.vx * 0.1, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 4 - c.vz * 0.1,
            life: 0.25 + Math.random() * 0.2, size: c.driftLevel ? 0.9 : 0.5, color: col, gravity: 18,
          });
        }
      }
      if (c.boostTime > 0) {
        fx.glow.emit({
          x: c.x - s * 3.2, y: c.y + 0.4, z: c.z - co * 3.2,
          vx: -s * 10 + (Math.random() - 0.5) * 2, vy: Math.random() * 1.5, vz: -co * 10 + (Math.random() - 0.5) * 2,
          life: 0.25, size: 1.6, color: Math.random() < 0.5 ? '#ffb040' : '#ff5a2a', drag: 3,
        });
      }
      if (c.offroad && c.grounded && speed > 8 && Math.random() < 0.6) {
        fx.smoke.emit({
          x: c.x - s * 1.5 + rx * (Math.random() - 0.5) * 2, y: c.y + 0.3, z: c.z - co * 1.5 + rz * (Math.random() - 0.5) * 2,
          vx: -c.vx * 0.15 + (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, vz: -c.vz * 0.15 + (Math.random() - 0.5) * 2,
          life: 0.9, size: 1.6, color: this.track.def.colors.ground[0], alpha: 0.45, drag: 1.5, grow: 3,
        });
      }
    }
  }

  dispose() {
    this.model.root.removeFromParent();
    for (const g of [this.geo.paint, this.geo.trim, this.geo.glow, this.geo.wheel]) g.dispose();
    this.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.material && !Array.isArray(mesh.material)) mesh.material.dispose();
    });
    if (this.tag) {
      (this.tag.material as THREE.SpriteMaterial).map?.dispose();
      this.tag.material.dispose();
    }
  }
}

function makeTag(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 34px sans-serif';
  const w = Math.min(240, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(10,8,25,0.6)';
  g.beginPath();
  g.roundRect((256 - w) / 2, 8, w, 48, 14);
  g.fill();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, sizeAttenuation: false }));
  // Constant on-screen size (fraction of screen height), so tags stay readable
  // far away and don't fill the screen up close.
  s.scale.set(0.2, 0.05, 1);
  return s;
}
