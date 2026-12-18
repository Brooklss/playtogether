/**
 * The two heroes, built from simple shapes and animated in code.
 *  Rook: a sturdy clockwork kid in orange with big brass gauntlets.
 *  Wren: a light scout in teal with a pointed hood and a glider cape.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { HeroId } from '../sim/types';

export const HERO_COLORS: Record<HeroId, string> = { 0: '#ff8a3d', 1: '#2ee6c8' };

/** What the view needs to know to animate a hero (local or remote). */
export interface HeroLook {
  x: number; y: number; z: number; yaw: number;
  vx: number; vy: number; vz: number;
  grounded: boolean;
  gliding: boolean;
  pounding: boolean;
  dashing: boolean;
  dead: boolean;
  landT: number;
}

export class HeroView {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private head = new THREE.Group();
  private wings: THREE.Group | null = null;
  private cape: THREE.Mesh | null = null;
  readonly blob: THREE.Mesh;
  private phase = 0;
  private squash = 1;
  private wingOpen = 0;
  private deadT = 0;
  private mats: THREE.Material[] = [];

  constructor(core: RenderCore, readonly id: HeroId, scene: THREE.Scene) {
    const m = (color: string, o: { rough?: number; metal?: number; emissive?: string } = {}) => {
      const mat = core.material({ color, flat: false, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0, emissive: o.emissive ?? '#000000', emissiveIntensity: o.emissive ? 1.6 : 1 });
      this.mats.push(mat);
      return mat;
    };
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    if (id === 0) {
      // ---- Rook
      const main = m('#ff8a3d', { rough: 0.5 });
      const dark = m('#5b3a29');
      const brass = m('#d9a441', { rough: 0.35, metal: 0.6 });
      const eye = m('#fff3c4', { emissive: '#ffcf6b' });
      add(this.body, new THREE.CapsuleGeometry(0.5, 0.45, 6, 14), main, 0, 0.95, 0).scale.set(1.05, 1, 0.9);
      add(this.body, new THREE.SphereGeometry(0.32, 14, 10), brass, 0, 0.85, -0.33).scale.set(1, 1.1, 0.45); // belly plate
      this.head.position.set(0, 1.55, 0);
      this.body.add(this.head);
      add(this.head, new THREE.SphereGeometry(0.4, 16, 12), main).scale.set(1, 0.9, 0.95);
      add(this.head, new THREE.BoxGeometry(0.62, 0.18, 0.2), dark, 0, 0.02, -0.3); // visor
      add(this.head, new THREE.SphereGeometry(0.065, 8, 6), eye, -0.14, 0.03, -0.4);
      add(this.head, new THREE.SphereGeometry(0.065, 8, 6), eye, 0.14, 0.03, -0.4);
      add(this.head, new THREE.ConeGeometry(0.09, 0.3, 8), brass, 0, 0.45, 0.02); // antenna
      add(this.head, new THREE.SphereGeometry(0.08, 8, 6), eye, 0, 0.62, 0.02);
      for (const [g, s] of [[this.armL, -1], [this.armR, 1]] as const) {
        g.position.set(s * 0.62, 1.25, 0);
        this.body.add(g);
        add(g, new THREE.CapsuleGeometry(0.13, 0.3, 4, 8), dark, 0, -0.2, 0);
        add(g, new THREE.SphereGeometry(0.27, 12, 10), brass, 0, -0.55, 0).scale.set(1, 0.9, 1.1); // gauntlet
      }
      for (const [g, s] of [[this.legL, -1], [this.legR, 1]] as const) {
        g.position.set(s * 0.24, 0.5, 0);
        this.body.add(g);
        add(g, new THREE.CapsuleGeometry(0.14, 0.2, 4, 8), dark, 0, -0.2, 0);
        add(g, new THREE.BoxGeometry(0.3, 0.16, 0.4), brass, 0, -0.42, -0.06);
      }
    } else {
      // ---- Wren
      const main = m('#2ee6c8', { rough: 0.55 });
      const dark = m('#1f3a5f');
      const scarf = m('#ff5fa2');
      const skin = m('#ffe0bd');
      const eye = m('#1b1b2f');
      add(this.body, new THREE.ConeGeometry(0.42, 0.9, 14), main, 0, 0.8, 0);
      add(this.body, new THREE.TorusGeometry(0.22, 0.08, 8, 16), scarf, 0, 1.2, 0).rotation.x = Math.PI / 2;
      this.head.position.set(0, 1.38, 0);
      this.body.add(this.head);
      add(this.head, new THREE.SphereGeometry(0.27, 16, 12), skin);
      add(this.head, new THREE.SphereGeometry(0.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), main, 0, 0.03, 0.03); // hood
      add(this.head, new THREE.ConeGeometry(0.12, 0.45, 8), main, 0, 0.38, 0.12).rotation.x = 0.5; // hood tip
      add(this.head, new THREE.SphereGeometry(0.045, 8, 6), eye, -0.1, 0.02, -0.24);
      add(this.head, new THREE.SphereGeometry(0.045, 8, 6), eye, 0.1, 0.02, -0.24);
      for (const [g, s] of [[this.armL, -1], [this.armR, 1]] as const) {
        g.position.set(s * 0.28, 1.1, 0);
        this.body.add(g);
        add(g, new THREE.CapsuleGeometry(0.07, 0.35, 4, 8), main, 0, -0.22, 0);
        add(g, new THREE.SphereGeometry(0.08, 8, 6), skin, 0, -0.45, 0);
      }
      for (const [g, s] of [[this.legL, -1], [this.legR, 1]] as const) {
        g.position.set(s * 0.14, 0.42, 0);
        this.body.add(g);
        add(g, new THREE.CapsuleGeometry(0.075, 0.25, 4, 8), dark, 0, -0.2, 0);
        add(g, new THREE.BoxGeometry(0.15, 0.1, 0.26), dark, 0, -0.38, -0.04);
      }
      // Cape that opens into glider wings.
      const capeGeo = new THREE.PlaneGeometry(0.7, 0.8, 1, 1);
      this.cape = add(this.body, capeGeo, m('#ff5fa2', { rough: 0.8 }), 0, 0.85, 0.3);
      (this.cape.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      this.cape.rotation.x = 0.15;
      this.wings = new THREE.Group();
      this.wings.position.set(0, 1.15, 0.15);
      this.body.add(this.wings);
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0);
      wingShape.lineTo(1.6, 0.25);
      wingShape.lineTo(1.3, -0.15);
      wingShape.lineTo(0.9, -0.05);
      wingShape.lineTo(0.6, -0.3);
      wingShape.lineTo(0, -0.35);
      const wingGeo = new THREE.ShapeGeometry(wingShape);
      const wingMat = m('#ff5fa2', { rough: 0.8 });
      (wingMat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(wingGeo, wingMat);
        w.scale.x = s;
        w.rotation.x = -Math.PI / 2 + 0.2;
        this.wings.add(w);
      }
      this.wings.scale.setScalar(0.01);
    }
    // Soft round shadow (always on: it shows where you will land).
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(id === 0 ? 0.6 : 0.5, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    scene.add(this.root, this.blob);
  }

  /** Pose the hero. `groundY` is the surface under it (for the shadow). */
  update(dt: number, h: HeroLook, groundY: number | null) {
    this.root.position.set(h.x, h.y, h.z);
    this.root.rotation.y = h.yaw;
    const speed = Math.hypot(h.vx, h.vz);
    const run = Math.min(1, speed / 7);
    // Death: spin and shrink away; respawn pops back.
    this.deadT = h.dead ? this.deadT + dt : 0;
    const life = h.dead ? Math.max(0, 1 - this.deadT * 2.5) : 1;
    this.root.scale.setScalar(Math.max(0.001, life));
    if (h.dead) this.root.rotation.y += this.deadT * 12;

    if (h.grounded) this.phase += dt * (4 + speed * 1.6);
    const swing = h.grounded ? Math.sin(this.phase) * 0.9 * run : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.armR.rotation.x = swing * 0.8;
    this.armL.rotation.z = 0;
    this.armR.rotation.z = 0;
    if (!h.grounded) {
      const up = h.vy > 0;
      this.legL.rotation.x = up ? -0.5 : 0.3;
      this.legR.rotation.x = up ? 0.3 : -0.2;
      this.armL.rotation.z = up ? -0.9 : -0.5;
      this.armR.rotation.z = up ? 0.9 : 0.5;
    }
    if (h.pounding) {
      this.legL.rotation.x = this.legR.rotation.x = -1.2;
      this.armL.rotation.z = -2.6;
      this.armR.rotation.z = 2.6;
    }
    // Squash on landing, stretch when rising fast or dashing.
    let target = 1;
    if (h.landT > 0) target = 1 - h.landT * 0.9;
    else if (!h.grounded) target = 1 + Math.min(0.18, Math.abs(h.vy) * 0.012);
    if (h.dashing) target = 0.85;
    this.squash += (target - this.squash) * Math.min(1, dt * 18);
    this.body.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    this.body.rotation.x = h.dashing ? -0.5 : h.grounded ? -run * 0.15 : 0;
    this.body.position.y = h.grounded ? Math.abs(Math.sin(this.phase)) * 0.06 * run : 0;
    this.head.rotation.z = Math.sin(this.phase * 0.5) * 0.05 * run;

    if (this.wings && this.cape) {
      this.wingOpen += ((h.gliding ? 1 : 0) - this.wingOpen) * Math.min(1, dt * 10);
      this.wings.scale.setScalar(Math.max(0.01, this.wingOpen));
      this.wings.rotation.z = Math.sin(performance.now() / 160) * 0.05 * this.wingOpen;
      this.cape.visible = this.wingOpen < 0.5;
      this.cape.rotation.x = 0.15 + run * 0.6 + (h.grounded ? 0 : 0.4);
      if (h.gliding) {
        this.armL.rotation.z = -1.4;
        this.armR.rotation.z = 1.4;
      }
    }

    if (groundY !== null && !h.dead) {
      const hgt = Math.max(0, h.y - groundY);
      this.blob.visible = true;
      this.blob.position.set(h.x, groundY + 0.03, h.z);
      const s = Math.max(0.3, 1 - hgt * 0.06);
      this.blob.scale.setScalar(s);
      (this.blob.material as THREE.MeshBasicMaterial).opacity = 0.4 * s;
    } else {
      this.blob.visible = false;
    }
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.mats) m.dispose();
    this.blob.geometry.dispose();
    (this.blob.material as THREE.Material).dispose();
    this.root.removeFromParent();
    this.blob.removeFromParent();
  }
}
