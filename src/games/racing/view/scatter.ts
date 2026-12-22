/**
 * Draws thousands of trees, rocks, buildings and lamps cheaply. Every few
 * frames each object is sorted into "close", "middle" or "far" and handed to
 * one instanced mesh per model, so a whole forest is a handful of draw calls.
 */
import * as THREE from 'three';
import { REFLECT_LAYER, REFLECT_ONLY_LAYER } from './shading';

export interface Part {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  cast?: boolean;
  receive?: boolean;
  depth?: THREE.Material;
  /** Also drawn by the reflection cameras. */
  reflect?: boolean;
  order?: number;
}

export interface Kind {
  id: string;
  /** Detail levels, nearest first; each is used up to `until` metres. */
  levels: { until: number; parts: Part[] }[];
  /** Cheap stand-in seen only in reflections, up to `until` metres away. */
  mirror?: { until: number; parts: Part[] };
  /** Radius of a sphere around the object (for skipping what's off screen). */
  radius: number;
  height: number;
}

export interface Item {
  kind: Kind;
  matrix: THREE.Matrix4;
  x: number; y: number; z: number;
  size: number;
}

class Bucket {
  mesh: THREE.InstancedMesh;
  count = 0;
  constructor(private parent: THREE.Object3D, private part: Part, private mirror: boolean) {
    this.mesh = this.make(32);
  }
  private make(n: number) {
    const p = this.part;
    const m = new THREE.InstancedMesh(p.geo, p.mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = !!p.cast && !this.mirror;
    m.receiveShadow = p.receive ?? !this.mirror;
    if (p.depth) m.customDepthMaterial = p.depth;
    if (p.order) m.renderOrder = p.order;
    if (this.mirror) m.layers.set(REFLECT_ONLY_LAYER);
    else if (p.reflect) m.layers.enable(REFLECT_LAYER);
    m.count = 0;
    this.parent.add(m);
    return m;
  }
  push(matrix: THREE.Matrix4) {
    if (this.count >= this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.make(old.instanceMatrix.count * 2);
      (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      old.removeFromParent();
      old.dispose();
    }
    matrix.toArray(this.mesh.instanceMatrix.array as Float32Array, this.count++ * 16);
  }
  flush() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Scatter {
  readonly group = new THREE.Group();
  private groups = new Map<string, Item[]>();
  private buckets = new Map<Kind, { levels: Bucket[][]; mirror: Bucket[] }>();
  private frustum = new THREE.Frustum();
  private wide = new THREE.PerspectiveCamera();
  private sphere = new THREE.Sphere();
  private frame = 0;
  private dirty = true;

  /** `reach` scales how far detailed models are used. */
  constructor(private reach: number) {}

  set(key: string, items: Item[]) {
    this.groups.set(key, items);
    this.dirty = true;
  }

  /** Something moved: sort again next frame. */
  touch() {
    this.dirty = true;
  }

  delete(key: string) {
    if (this.groups.delete(key)) this.dirty = true;
  }

  private bucketsFor(k: Kind) {
    let b = this.buckets.get(k);
    if (!b) {
      b = {
        levels: k.levels.map((l) => l.parts.map((p) => new Bucket(this.group, p, false))),
        mirror: (k.mirror?.parts ?? []).map((p) => new Bucket(this.group, p, true)),
      };
      this.buckets.set(k, b);
    }
    return b;
  }

  update(cam: THREE.PerspectiveCamera, force = false) {
    this.frame++;
    if (!force && !this.dirty && this.frame % 4) return;
    this.dirty = false;
    // A wider view than the real one, so quick turns don't reveal gaps.
    const w = this.wide;
    w.position.setFromMatrixPosition(cam.matrixWorld);
    w.quaternion.setFromRotationMatrix(cam.matrixWorld);
    w.fov = Math.min(130, cam.fov * 1.35);
    w.aspect = cam.aspect * 1.25;
    w.near = 0.1;
    w.far = 6000;
    w.updateMatrixWorld(true);
    w.updateProjectionMatrix();
    this.frustum.setFromProjectionMatrix(M.multiplyMatrices(w.projectionMatrix, w.matrixWorldInverse));
    const cx = w.position.x, cy = w.position.y, cz = w.position.z;
    for (const b of this.buckets.values()) {
      for (const l of b.levels) for (const q of l) q.count = 0;
      for (const q of b.mirror) q.count = 0;
    }
    for (const items of this.groups.values()) for (const it of items) {
      const k = it.kind;
      const dx = it.x - cx, dy = it.y - cy, dz = it.z - cz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const b = this.bucketsFor(k);
      if (k.mirror && d < k.mirror.until) for (const q of b.mirror) q.push(it.matrix);
      const r = k.radius * it.size;
      // Things behind you still throw shadows into view when they are close.
      if (d > 45 + r) {
        this.sphere.center.set(it.x, it.y + k.height * it.size * 0.5, it.z);
        this.sphere.radius = r;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
      }
      const dist = Math.max(0, d - r * 0.5) / this.reach;
      for (let l = 0; l < k.levels.length; l++) {
        const last = l === k.levels.length - 1;
        if (dist < k.levels[l].until || (last && k.levels[l].until === Infinity)) {
          for (const q of b.levels[l]) q.push(it.matrix);
          break;
        }
      }
    }
    for (const b of this.buckets.values()) {
      for (const l of b.levels) for (const q of l) q.flush();
      for (const q of b.mirror) q.flush();
    }
  }

  dispose() {
    for (const b of this.buckets.values()) for (const q of [...b.levels.flat(), ...b.mirror]) q.mesh.dispose();
    this.group.removeFromParent();
  }
}
const M = new THREE.Matrix4();
