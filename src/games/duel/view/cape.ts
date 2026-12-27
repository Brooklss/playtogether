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
const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _hn = new THREE.Vector3();
const _m3 = new THREE.Matrix3();
const _m4 = new THREE.Matrix4();

/** Wind that blows across the stage (m/s², along x); the Night Line sets it, everywhere else it is still. */
export const wind = { x: 0 };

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
  /** Where the middle pin was last frame. */
  private readonly was = new THREE.Matrix4(); private mirror = false; private held = false;
  private lx = 0; private ly = 0; private lz = 0;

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

  /** `facing` = 1 when the hero faces screen right. The hero's world matrices must be up to date. */
  update(dt: number, time: number, facing: number) {
    const { cols, rows, p, q, spec, body } = this;
    const sc = body.scale();
    const seg = spec.seg * sc;
    // Pin positions this frame, and the horizontal rest spacing from them.
    if (this.pinW.length !== cols * 3) this.pinW = new Float32Array(cols * 3);
    const pw = this.pinW;
    for (let c = 0; c < cols; c++) {
      _v.setFromMatrixPosition(spec.pins[c].matrixWorld);
      pw[c * 3] = _v.x; pw[c * 3 + 1] = _v.y; pw[c * 3 + 2] = _v.z;
    }
    const mid = (cols >> 1) * 3;
    // Collision planes: chest and hips, pointing forward.
    _c.setFromMatrixPosition(body.chest.matrixWorld);
    _m3.setFromMatrix4(body.chest.matrixWorld);
    _n.copy(body.chestFwd).applyMatrix3(_m3).normalize();
    _h.setFromMatrixPosition(body.hips.matrixWorld);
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
      this.rest.fill(0); this.held = false;
      this.fresh = false;
      this.lx = pw[mid]; this.ly = pw[mid + 1]; this.lz = pw[mid + 2];
    }
    // The pins' own spacing (for a figure of size 1). It only ever grows: a hero who has just blinked in is still squeezed thin, and the cape must not be cut to that.
    if (sc > 0.3) for (let c = 0; c < cols - 1; c++) this.rest[c] = Math.max(this.rest[c], Math.hypot(pw[(c + 1) * 3] - pw[c * 3], pw[(c + 1) * 3 + 1] - pw[c * 3 + 1], pw[(c + 1) * 3 + 2] - pw[c * 3 + 2]) / sc);
    // The hero has turned round, which mirrors the figure: the cape goes over with it, or its left edge would be pinned to the right shoulder.
    const mirror = body.chest.matrixWorld.determinant() < 0;
    // (The same when they are suddenly somewhere else: it must not be dragged across the stage.)
    if (mirror !== this.mirror || Math.abs(pw[mid] - this.lx) + Math.abs(pw[mid + 1] - this.ly) > 0.9 * sc) {
      if (this.held) {
        _m4.copy(this.was).invert().premultiply(body.chest.matrixWorld);
        for (const a of [p, q]) for (let o = 0; o < a.length; o += 3) { _v.fromArray(a, o).applyMatrix4(_m4).toArray(a, o); }
        this.lx = pw[mid]; this.ly = pw[mid + 1]; this.lz = pw[mid + 2];
      }
      this.mirror = mirror;
    }
    this.was.copy(body.chest.matrixWorld); this.held = sc > 0.3;
    // The cloth rides along with most of the body's own motion and only feels the
    // rest as wind, so a dash fills the cape instead of pulling it out like a board.
    const ride = spec.kind === 'scarf' ? 0.55 : 0.72;
    const mx = (pw[mid] - this.lx) * ride, fall = pw[mid + 1] - this.ly, my = fall * (fall < 0 ? 0.93 : ride), // (a body that sinks into a lunge must not leave it standing up in the air)
       mz = (pw[mid + 2] - this.lz) * ride;
    this.lx = pw[mid]; this.ly = pw[mid + 1]; this.lz = pw[mid + 2];
    for (let o = 0; o < p.length; o += 3) { p[o] += mx; q[o] += mx; p[o + 1] += my; q[o + 1] += my; p[o + 2] += mz; q[o + 2] += mz; }
    if (dt > 0) {
      const steps = dt > 1 / 45 ? 2 : 1;
      const h = Math.min(dt / steps, 1 / 60), h2 = h * h;
      for (let s = 0; s < steps; s++) {
        for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
          const o = (r * cols + c) * 3;
          const damp = spec.kind === 'scarf' ? 0.955 : 0.94;
          const vx = (p[o] - q[o]) * damp, vy = (p[o + 1] - q[o + 1]) * damp, vz = (p[o + 2] - q[o + 2]) * damp;
          q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
          // A breeze from in front: the cloth streams out behind the hero.
          // The hem is weighted, so the cape hangs and swings rather than floats.
          let ax = 0, ay = -9.8 * (1 + 0.6 * (r / rows)), az = 0;
          if (spec.kind === 'scarf') {
            const k = r / rows, w = (7 + 3 * Math.sin(time * 2.3 + r * 0.4)) * k;
            ax = -_hn.x * w; az = -_hn.z * w + Math.sin(time * 3.1 + r * 0.5) * 2 * k;
            ay = -7.5 + Math.sin(time * 6.5 + r * 0.75) * 7 * k;
          } else {
            const w = 0.8 + 0.6 * Math.sin(time * 1.3 + r * 0.3);
            ax = -_hn.x * w; az = -_hn.z * w + Math.sin(time * 1.9 + r * 0.6 + c) * 0.4;
          }
          if (wind.x) ax += wind.x * (0.35 + 0.9 * (r / rows)) * (1 + 0.3 * Math.sin(time * 5.1 + r * 0.7));
          // Air drag: cloth cannot be thrown about faster than it can catch the air.
          const sp = Math.sqrt(vx * vx + vy * vy + vz * vz), lim = 7.5 * h * sc, kk = sp > lim ? (lim + (sp - lim) * 0.25) / sp : 1;
          // Fast cloth ripples: waves run down it, stronger towards the hem.
          const rip = Math.min(1, sp / (6 * h * sc)) * (r / rows) * 24;
          ay += rip * Math.sin(time * 17 - r * 0.95 + c * 0.35); az += rip * 0.7 * Math.sin(time * 13 - r * 0.7 + c * 0.9);
          p[o] += vx * kk + ax * h2;
          p[o + 1] += vy * kk + ay * h2;
          p[o + 2] += vz * kk + az * h2;
        }
        for (let c = 0; c < cols; c++) { p[c * 3] = pw[c * 3]; p[c * 3 + 1] = pw[c * 3 + 1]; p[c * 3 + 2] = pw[c * 3 + 2]; }
        for (let it = 0; it < 4; it++) {
          for (let r = 1; r < rows; r++) {
            const wk = 1 + (spec.flare - 1) * (r / (rows - 1));
            for (let c = 0; c < cols; c++) {
              const b = (r * cols + c) * 3, a = b - cols * 3;
              this.link(a, b, seg, r === 1 ? 0 : 0.5);
              if (c > 0) {
                const wd = this.rest[c - 1] * wk * sc;
                this.link(b - 3, b, wd, 0.5);
                // Shear and bend stiffness: the cloth folds in broad sweeps instead of crumpling.
                if (it === 0) this.keep(a - 3, b, Math.sqrt(seg * seg + wd * wd) * 0.86, r === 1 ? 0 : 0.5);
              }
              if (r > 1 && it === 0) this.keep(b - cols * 6, b, seg * 1.62, r === 2 ? 0 : 0.5);
            }
          }
          this.collide(sc);
        }
      }
    }
    this.flip.value = facing;
    this.write(time, sc);
    if (sc < 0.3) this.fresh = true;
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

  /** Keep a and b at least `len` apart. */
  private keep(a: number, b: number, len: number, wa: number) {
    const p = this.p, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    if (dx * dx + dy * dy + dz * dz < len * len) this.link(a, b, len, wa);
  }

  private collide(sc: number) {
    const { p, cols, rows, body } = this;
    const cb = body.chestBack * sc, hb = body.hipsBack * sc;
    _a.copy(_c).sub(_h).normalize(); // up the back, however they lie
    for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
      const o = (r * cols + c) * 3;
      // Above the hips the chest plane holds it, below them the hip plane; between the two they share it, so that it bends there and does not break.
      const t = Math.min(1, Math.max(0, ((p[o] - _h.x) * _a.x + (p[o + 1] - _h.y) * _a.y + (p[o + 2] - _h.z) * _a.z + 0.04 * sc) / (0.26 * sc))), w = t * t * (3 - 2 * t);
      const dc = Math.max(0, (p[o] - _c.x) * _n.x + (p[o + 1] - _c.y) * _n.y + (p[o + 2] - _c.z) * _n.z + cb) * w;
      const dh = Math.max(0, (p[o] - _h.x) * _hn.x + (p[o + 1] - _h.y) * _hn.y + (p[o + 2] - _h.z) * _hn.z + hb) * (1 - w);
      p[o] -= _n.x * dc + _hn.x * dh; p[o + 1] -= _n.y * dc + _hn.y * dh; p[o + 2] -= _n.z * dc + _hn.z * dh;
      if (p[o + 1] < 0.03) p[o + 1] = 0.03;
    }
  }

  private write(time: number, sc: number) {
    const { cols, rows } = this;
    const pa = this.pos.array as Float32Array, na = this.nor.array as Float32Array;
    pa.set(this.p);
    // A wide cape gathers into folds that deepen towards the hem and drift a little: every other column stands out, away from the body.
    if (this.spec.kind !== 'scarf') for (let r = 2; r < rows; r++) for (let c = 0; c < cols; c++) {
      const o = (r * cols + c) * 3, k = r / (rows - 1), a = 0.025 * sc * k * (0.5 - 0.5 * Math.cos(c * Math.PI + 0.7 * Math.sin(time * 0.9 + c * 1.7 + k * 2)));
      pa[o] -= _hn.x * a; pa[o + 1] -= _hn.y * a; pa[o + 2] -= _hn.z * a;
    }
    const p = pa;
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
        float hemL = smoothstep(0.945 - f, 0.945 + f, vCapeUv.y);
        float gx = fwidth(vCapeUv.x), side = min(vCapeUv.x, 1.0 - vCapeUv.x);
        hemL = max(hemL, 1.0 - smoothstep(0.035 - gx, 0.035 + gx, side));
        float groove = smoothstep(0.925 - f, 0.925, vCapeUv.y) * (1.0 - smoothstep(0.935, 0.935 + f, vCapeUv.y));
        col = mix(col, uHem, hemL * 0.92) * (1.0 - 0.45 * groove);
        // soft pleats falling from the shoulders
        col *= 0.9 + 0.12 * cos(vCapeUv.x * 44.0) * (1.0 - 0.6 * vCapeUv.y);
        diffuseColor.rgb *= col; }`);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => key() + '-cape';
  m.needsUpdate = true;
  return m;
}
