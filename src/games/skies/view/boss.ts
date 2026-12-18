/**
 * The Rustback: a giant rusty clockwork crab jamming the Great Clock.
 * Its glowing core sits on top of its shell; its long arm sweeps the arena.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { BOSS_ARM, BOSS_H, BOSS_R, type BossRT } from '../sim/world';

export class BossView {
  readonly root = new THREE.Group();
  private shell = new THREE.Group();
  private arm = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private core: THREE.Mesh;
  private coreMat: THREE.MeshStandardMaterial;
  private eyeMat: THREE.MeshStandardMaterial;
  private ring: THREE.Mesh;
  private ice: THREE.Mesh;
  private sparks: THREE.Mesh;
  private mats: THREE.Material[] = [];
  private t = 0;
  private hurtFlash = 0;
  private lastHp = 3;

  constructor(rc: RenderCore, scene: THREE.Scene, private b: BossRT) {
    const m = (color: string, o: { metal?: number; rough?: number; emissive?: string } = {}) => {
      const mat = rc.material({ color, flat: false, metalness: o.metal ?? 0.5, roughness: o.rough ?? 0.5, emissive: o.emissive ?? '#000000', emissiveIntensity: 1.5 }) as THREE.MeshStandardMaterial;
      this.mats.push(mat);
      return mat;
    };
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      p.add(mesh);
      return mesh;
    };
    const rust = m('#b0603a', { rough: 0.7, metal: 0.4 });
    const brass = m('#d9a441', { rough: 0.35, metal: 0.7 });
    const dark = m('#3a2f3a', { rough: 0.6, metal: 0.3 });
    this.eyeMat = m('#ff3b3b', { emissive: '#ff2020' });
    this.coreMat = m('#ff4d4d', { emissive: '#ff2a2a', rough: 0.2 });
    this.root.position.set(b.x, b.y, b.z);
    this.root.add(this.shell, this.arm);
    // Shell: a squat dome on a drum.
    add(this.shell, new THREE.CylinderGeometry(BOSS_R, BOSS_R * 1.05, BOSS_H * 0.55, 24), rust, 0, BOSS_H * 0.3, 0);
    add(this.shell, new THREE.SphereGeometry(BOSS_R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), rust, 0, BOSS_H * 0.55, 0).scale.y = 0.42;
    add(this.shell, new THREE.TorusGeometry(BOSS_R * 1.02, 0.18, 8, 32).rotateX(Math.PI / 2), brass, 0, BOSS_H * 0.57, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      add(this.shell, new THREE.SphereGeometry(0.16, 6, 4), brass, Math.sin(a) * BOSS_R * 1.03, BOSS_H * 0.3, Math.cos(a) * BOSS_R * 1.03);
    }
    this.core = add(this.shell, new THREE.SphereGeometry(0.9, 18, 12), this.coreMat, 0, BOSS_H + 0.1, 0);
    add(this.shell, new THREE.TorusGeometry(1.05, 0.15, 8, 24).rotateX(Math.PI / 2), brass, 0, BOSS_H - 0.05, 0);
    // Eyes on stalks at the front.
    for (const s of [-1, 1]) {
      add(this.shell, new THREE.CylinderGeometry(0.12, 0.15, 1.4, 8), dark, s * 1.1, BOSS_H * 0.7, BOSS_R * 0.75);
      add(this.shell, new THREE.SphereGeometry(0.35, 12, 8), this.eyeMat, s * 1.1, BOSS_H * 0.7 + 0.8, BOSS_R * 0.75);
      // Claws
      const claw = new THREE.Group();
      claw.position.set(s * 2.1, 1.0, BOSS_R + 0.6);
      add(claw, new THREE.BoxGeometry(0.8, 0.6, 1.6), rust, 0, 0, 0.3);
      add(claw, new THREE.ConeGeometry(0.35, 1.2, 6).rotateX(Math.PI / 2), brass, -0.2 * s, 0.15, 1.5);
      add(claw, new THREE.ConeGeometry(0.3, 1.0, 6).rotateX(Math.PI / 2), brass, 0.2 * s, -0.15, 1.4);
      this.shell.add(claw);
    }
    // Legs.
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1;
      const k = (i % 3) - 1;
      const leg = new THREE.Group();
      leg.position.set(side * BOSS_R * 0.85, 0.9, k * 1.6);
      add(leg, new THREE.CylinderGeometry(0.18, 0.14, 2.2, 8).rotateZ(Math.PI / 2 - 0.5 * side).translate(side * 0.95, 0.4, 0), dark);
      add(leg, new THREE.ConeGeometry(0.18, 1.6, 6).rotateX(Math.PI).translate(side * 1.9, -0.2, 0), brass);
      this.shell.add(leg);
      this.legs.push(leg);
    }
    // The sweeping arm: a riveted bar at knee height with a spiked wheel at the end.
    add(this.arm, new THREE.BoxGeometry(1.1, 1.0, BOSS_ARM - BOSS_R).translate(0, 0.7, (BOSS_ARM + BOSS_R) / 2), brass);
    add(this.arm, new THREE.BoxGeometry(1.25, 0.25, BOSS_ARM - BOSS_R).translate(0, 1.25, (BOSS_ARM + BOSS_R) / 2), dark);
    const wheel = add(this.arm, new THREE.CylinderGeometry(1.0, 1.0, 0.5, 10).rotateZ(Math.PI / 2), dark, 0, 0.9, BOSS_ARM);
    wheel.name = 'wheel';
    // Shockwave ring.
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.35, 6, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.8 }));
    this.ring.visible = false;
    this.ring.position.y = 0.4;
    this.root.add(this.ring);
    // Ice shell when frozen.
    this.ice = new THREE.Mesh(new THREE.SphereGeometry(BOSS_R * 1.25, 20, 12), new THREE.MeshBasicMaterial({ color: '#bff3ff', transparent: true, opacity: 0.25, depthWrite: false }));
    this.ice.position.y = BOSS_H * 0.5;
    this.ice.scale.y = 0.75;
    this.root.add(this.ice);
    // Electric sparks around the core when it is dangerous.
    this.sparks = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), new THREE.MeshBasicMaterial({ color: '#fff36b', wireframe: true, transparent: true, opacity: 0.8 }));
    this.sparks.position.y = BOSS_H + 0.1;
    this.root.add(this.sparks);
    scene.add(this.root);
  }

  update(dt: number) {
    const b = this.b;
    this.t += dt;
    const frozen = b.frozen > 0;
    if (b.hp < this.lastHp) this.hurtFlash = 1;
    this.lastHp = b.hp;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);
    this.arm.rotation.y = b.angle;
    const wheel = this.arm.getObjectByName('wheel');
    if (wheel && !frozen) wheel.rotation.x += dt * 8;
    // Face the nearest arm direction loosely and bob; rear up before a slam.
    let rear = 0;
    if (b.phase === 'slam') rear = b.phaseT < 0.9 ? Math.min(1, b.phaseT / 0.6) : Math.max(0, 1 - (b.phaseT - 0.9) * 6);
    if (b.phase === 'down') {
      this.shell.rotation.z = Math.min(0.35, b.phaseT * 0.3);
      this.shell.position.y = -Math.min(1.2, b.phaseT * 0.8);
    } else {
      this.shell.rotation.z = 0;
      this.shell.position.y = frozen ? 0 : Math.sin(this.t * 3) * 0.08 + rear * 1.2;
      this.shell.rotation.x = -rear * 0.25;
      if (!frozen) this.shell.rotation.y = b.angle * 0.25;
    }
    this.legs.forEach((l, i) => {
      l.rotation.x = frozen || b.phase === 'down' ? 0 : Math.sin(this.t * 7 + i * 1.7) * 0.25;
    });
    this.ice.visible = frozen;
    this.sparks.visible = !frozen && b.phase !== 'down';
    this.sparks.rotation.set(this.t * 3, this.t * 5, 0);
    this.sparks.scale.setScalar(0.9 + Math.random() * 0.25);
    const exposed = frozen;
    this.coreMat.color.set(exposed ? '#7ff6ff' : '#ff4d4d');
    this.coreMat.emissive.set(exposed ? '#38d9ff' : '#ff2a2a').multiplyScalar(b.phase === 'down' ? 0.1 : 0.8 + Math.sin(this.t * (exposed ? 10 : 4)) * 0.4 + this.hurtFlash * 3);
    this.core.scale.setScalar(exposed ? 1.15 + Math.sin(this.t * 10) * 0.05 : 1);
    this.eyeMat.emissive.set(frozen ? '#38d9ff' : '#ff2020').multiplyScalar(b.phase === 'down' ? 0.05 : 1);
    this.ring.visible = b.wave > 0;
    if (b.wave > 0) this.ring.scale.set(b.wave, 1, b.wave);
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material && !this.mats.includes(m.material as THREE.Material)) (m.material as THREE.Material).dispose();
    });
    for (const m of this.mats) m.dispose();
    this.root.removeFromParent();
  }
}
