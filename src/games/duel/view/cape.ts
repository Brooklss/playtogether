/**
 * Capes and scarves: a small cloth grid simulated in world space (verlet with
 * distance constraints), pinned to points on the hero's upper back, kept
 * behind the body by two planes (chest and hips) and above the floor.
 * Double-sided: the outside in one colour, the lining in another.
 * Everything is allocated up front; update() only writes into buffers.
 */
import * as THREE from 'three';
import type { Bin } from './bin';

export interface CapeSpec {
  kind: 'full' | 'half' | 'scarf';
  /** Pin points (one per column) as children of a bone. */
  pins: THREE.Object3D[];
  rows: number;
  /** Rest length of one row step (m, world). */
  seg: number;
  /** How much wider the bottom is than the top (1 = straight). */
  flare: number;
  outer: THREE.Color;
  lining: THREE.Color;
  hem: THREE.Color;
}

/** What the cape must stay behind: a point on the body and its forward direction. */
export interface CapeBody {
  chest: THREE.Object3D; chestFwd: THREE.Vector3; chestBack: number;
  hips: THREE.Object3D; hipsFwd: THREE.Vector3; hipsBack: number;
  /** World scale of the figure. */
  scale: () => number;
}

const _v = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _h = new THREE.Vector3();
const _hn = new THREE.Vector3();
const _m3 = new THREE.Matrix3();

export class Cape {
  readonly mesh: THREE.Mesh;
  private cols: number;
  private rows: number;
  private p: Float32Array;
  private q: Float32Array;
  private rest: Float32Array;
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private fresh = true;
  private flip: { value: number };
  private pinW = new Float32Array(0);

  constructor(bin: Bin, private spec: CapeSpec, private body: CapeBody, material: (flip: { value: number }) => THREE.Material) {
    this.cols = spec.pins.length;
    this.rows = spec.rows;
    const n = this.cols * this.rows;
    this.p = new Float32Array(n * 3);
    this.q = new Float32Array(n * 3);
    this.rest = new Float32Array(this.cols);
    const geo = bin.add(new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(n * 2);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) { uv[(r * this.cols + c) * 2] = c / Math.max(1, this.cols - 1); uv[(r * this.cols + c) * 2 + 1] = r / (this.rows - 1); }
    const idx: number[] = [];
    for (let r = 0; r < this.rows - 1; r++) for (let c = 0; c < this.cols - 1; c++) {
      const a = r * this.cols + c, b = a + 1, d = a + this.cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    geo.setAttribute('position', this.pos);
    geo.setAttribute('normal', this.nor);
    geo.setAttribute('capeUv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.flip = { value: 1 };
    this.mesh = new THREE.Mesh(geo, material(this.flip));
    this.mesh.frustumCulled = false;
  }

  reset() { this.fresh = true; }

  /** `facing` = 1 when the hero faces screen right. */
  update(dt: number, time: number, facing: number) {
    const { cols, rows, p, q, spec, body } = this;
    const sc = body.scale();
    const seg = spec.seg * sc;
    // Pin positions this frame, and the horizontal rest spacing from them.
    if (this.pinW.length !== cols * 3) this.pinW = new Float32Array(cols * 3);
    const pw = this.pinW;
    for (let c = 0; c < cols; c++) {
      spec.pins[c].getWorldPosition(_v);
      pw[c * 3] = _v.x; pw[c * 3 + 1] = _v.y; pw[c * 3 + 2] = _v.z;
    }
    // Collision planes: chest and hips, pointing forward.
    body.chest.getWorldPosition(_c);
    _m3.setFromMatrix4(body.chest.matrixWorld);
    _n.copy(body.chestFwd).applyMatrix3(_m3).normalize();
    body.hips.getWorldPosition(_h);
    _m3.setFromMatrix4(body.hips.matrixWorld);
    _hn.copy(body.hipsFwd).applyMatrix3(_m3).normalize();

    if (this.fresh || !Number.isFinite(p[0]) || Math.abs(p[0] - pw[0]) + Math.abs(p[1] - pw[1]) > 2.5) {
      // Start hanging down the back (the scarf trailing out behind).
      const bx = -_hn.x, bz = -_hn.z, bl = Math.hypot(bx, bz) || 1;
      const back = spec.kind === 'scarf' ? 0.9 : 0.15, down = spec.kind === 'scarf' ? 0.3 : 0.98;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const o = (r * cols + c) * 3;
        p[o] = q[o] = pw[c * 3] + (bx / bl) * r * seg * back;
        p[o + 1] = q[o + 1] = pw[c * 3 + 1] - r * seg * down;
        p[o + 2] = q[o + 2] = pw[c * 3 + 2] + (bz / bl) * r * seg * back;
      }
      for (let c = 0; c < cols - 1; c++) this.rest[c] = Math.hypot(pw[(c + 1) * 3] - pw[c * 3], pw[(c + 1) * 3 + 1] - pw[c * 3 + 1], pw[(c + 1) * 3 + 2] - pw[c * 3 + 2]);
      this.fresh = false;
    }
    if (dt > 0) {
      const steps = dt > 1 / 45 ? 2 : 1;
      const h = Math.min(dt / steps, 1 / 60), h2 = h * h;
      for (let s = 0; s < steps; s++) {
        for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
          const o = (r * cols + c) * 3;
          const damp = spec.kind === 'scarf' ? 0.965 : 0.955;
          const vx = (p[o] - q[o]) * damp, vy = (p[o + 1] - q[o + 1]) * damp, vz = (p[o + 2] - q[o + 2]) * damp;
          q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
          // A breeze from in front: the cloth streams out behind the hero.
          let ax = 0, ay = -9.8, az = 0;
          if (spec.kind === 'scarf') {
            const k = r / rows, w = (7 + 3 * Math.sin(time * 2.3 + r * 0.4)) * k;
            ax = -_hn.x * w; az = -_hn.z * w + Math.sin(time * 3.1 + r * 0.5) * 2 * k;
            ay = -2.5 + Math.sin(time * 6.5 + r * 0.75) * 7 * k;
          } else {
            const w = 0.8 + 0.6 * Math.sin(time * 1.3 + r * 0.3);
            ax = -_hn.x * w; az = -_hn.z * w + Math.sin(time * 1.9 + r * 0.6 + c) * 0.4;
          }
          p[o] += vx + ax * h2;
          p[o + 1] += vy + ay * h2;
          p[o + 2] += vz + az * h2;
        }
        for (let c = 0; c < cols; c++) { p[c * 3] = pw[c * 3]; p[c * 3 + 1] = pw[c * 3 + 1]; p[c * 3 + 2] = pw[c * 3 + 2]; }
        for (let it = 0; it < 4; it++) {
          for (let r = 1; r < rows; r++) {
            const wk = 1 + (spec.flare - 1) * (r / (rows - 1));
            for (let c = 0; c < cols; c++) {
              const b = (r * cols + c) * 3, a = b - cols * 3;
              this.link(a, b, seg, r === 1 ? 0 : 0.5);
              if (c > 0) this.link(b - 3, b, this.rest[c - 1] * wk, 0.5);
            }
          }
          this.collide(sc);
        }
      }
    }
    this.flip.value = facing;
    this.write();
  }

  /** Keep a and b `len` apart; `wa` is how much of the fix a takes. */
  private link(a: number, b: number, len: number, wa: number) {
    const p = this.p;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5;
    const k = (d - len) / d;
    const wb = 1 - wa;
    p[a] += dx * k * wa; p[a + 1] += dy * k * wa; p[a + 2] += dz * k * wa;
    p[b] -= dx * k * wb; p[b + 1] -= dy * k * wb; p[b + 2] -= dz * k * wb;
  }

  private collide(sc: number) {
    const { p, cols, rows, body } = this;
    const cb = body.chestBack * sc, hb = body.hipsBack * sc;
    for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
      const o = (r * cols + c) * 3;
      // Above the hips the chest plane holds it, below them the hip plane.
      const above = (p[o] - _h.x) * 0 + (p[o + 1] - _h.y) * 1 > 0.1 * sc;
      const cx = above ? _c : _h, n = above ? _n : _hn, m = above ? cb : hb;
      const d = (p[o] - cx.x) * n.x + (p[o + 1] - cx.y) * n.y + (p[o + 2] - cx.z) * n.z;
      if (d > -m) { const k = d + m; p[o] -= n.x * k; p[o + 1] -= n.y * k; p[o + 2] -= n.z * k; }
      if (p[o + 1] < 0.03) p[o + 1] = 0.03;
    }
  }

  private write() {
    const { p, cols, rows } = this;
    const pa = this.pos.array as Float32Array, na = this.nor.array as Float32Array;
    pa.set(p);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const o = (r * cols + c) * 3;
      const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1), c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
      const a = (r0 * cols + c) * 3, b = (r1 * cols + c) * 3, e = (r * cols + c0) * 3, f = (r * cols + c1) * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[f] - p[e], vy = p[f + 1] - p[e + 1], vz = p[f + 2] - p[e + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l; ny /= l; nz /= l;
      na[o] = nx; na[o + 1] = ny; na[o + 2] = nz;
    }
    this.pos.needsUpdate = true;
    this.nor.needsUpdate = true;
  }
}

/** The cape's material: outside / lining by face, a hem stripe at the bottom. */
export function capeMaterial(base: THREE.Material, spec: CapeSpec, flip: { value: number }): THREE.Material {
  const m = base;
  m.side = THREE.DoubleSide;
  const prev = m.onBeforeCompile.bind(m);
  const outer = { value: spec.outer }, lining = { value: spec.lining }, hem = { value: spec.hem };
  m.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.uniforms.uOuter = outer; s.uniforms.uLining = lining; s.uniforms.uHem = hem; s.uniforms.uFlip = flip;
    s.vertexShader = 'attribute vec2 capeUv;\nvarying vec2 vCapeUv;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCapeUv = capeUv;');
    s.fragmentShader = 'uniform vec3 uOuter; uniform vec3 uLining; uniform vec3 uHem; uniform float uFlip;\nvarying vec2 vCapeUv;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { bool out_ = gl_FrontFacing == (uFlip > 0.0);
        vec3 col = out_ ? uOuter : uLining;
        float f = fwidth(vCapeUv.y);
        float hemL = smoothstep(0.9 - f, 0.9 + f, vCapeUv.y) * (1.0 - smoothstep(0.95 - f, 0.95 + f, vCapeUv.y));
        col = mix(col, uHem, hemL * 0.9);
        diffuseColor.rgb *= col; }`);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => key() + '-cape';
  m.needsUpdate = true;
  return m;
}
