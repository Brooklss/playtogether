/**
 * Lightning: forked arcs with a white core in a pale sheath, and the storm
 * cell they fall from. Every arc on screen is written into one fixed buffer
 * each frame and drawn in a single call; nothing is allocated after the start.
 */
import * as THREE from 'three';
import type { Bin } from './bin';
import type { StageUniforms } from './stagekit';

/** Points of the longest arc. */
const PTS = 34;
/** Numbers per vertex: place, side (-1…1), strength, colour. */
const F = 8;

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

export class Arcs {
  readonly mesh: THREE.Mesh;
  private readonly d: Float32Array;
  private readonly buf: THREE.InterleavedBuffer;
  private readonly geo: THREE.BufferGeometry;
  private n = 0;
  // The arc being drawn, and where its forks leave it.
  private readonly px = new Float32Array(PTS); private readonly py = new Float32Array(PTS); private readonly pz = new Float32Array(PTS);
  private readonly fork = new Float32Array(8 * 7);

  constructor(bin: Bin, private readonly cap: number) {
    this.d = new Float32Array(cap * 4 * F);
    this.buf = new THREE.InterleavedBuffer(this.d, F);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    const g = this.geo = bin.add(new THREE.BufferGeometry()), idx = new Uint16Array(cap * 6);
    for (let i = 0; i < cap; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(this.buf, 3, 0));
    g.setAttribute('aS', new THREE.InterleavedBufferAttribute(this.buf, 2, 3));
    g.setAttribute('aC', new THREE.InterleavedBufferAttribute(this.buf, 3, 5));
    this.mesh = new THREE.Mesh(g, bin.add(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec2 aS; attribute vec3 aC; varying vec2 vS; varying vec3 vC; void main() { vS = aS; vC = aC; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vS; varying vec3 vC;
        void main() {
          float r = abs(vS.x), core = smoothstep(0.17, 0.06, r), sheath = smoothstep(0.42, 0.12, r), halo = exp(-r * r * 5.5) - 0.0041;
          gl_FragColor = vec4((vec3(1.0, 0.99, 0.97) * core * 4.5 + vC * sheath * 1.7 + vC * vC * halo * 0.75) * vS.y, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.visible = false;
  }

  begin() { this.n = 0; }
  end() {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.geo.setDrawRange(0, this.n * 6);
    this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * 4 * F); this.buf.needsUpdate = true;
  }

  /**
   * One arc for this frame. `w` is the full width of its halo in metres, `jag`
   * how far it strays (as a share of its length), `forks` how many side
   * branches, `a` its strength. The same `seed` draws the same arc.
   */
  arc(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, jag: number, forks: number, seed: number, a: number, c: THREE.Color) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    if (L < 0.02 || a < 0.01) return;
    const n = Math.max(4, Math.min(PTS - 1, Math.round(L * 3.2 + 4))), ux = -dy / L, uy = dx / L, { px, py, pz } = this;
    // Two scales of wandering, pinned at both ends.
    for (let i = 0; i <= n; i++) {
      const u = i / n, pin = Math.min(1, Math.min(u, 1 - u) * 5), big = u * 4.3, k = Math.floor(big), f = big - k, e = f * f * (3 - 2 * f);
      const slow = hash(seed + k) * (1 - e) + hash(seed + k + 1) * e - 0.5, o = (slow * 1.1 + (hash(seed * 1.7 + i * 3.1) - 0.5) * 0.75) * jag * L * pin;
      px[i] = x0 + dx * u + ux * o; py[i] = y0 + dy * u + uy * o; pz[i] = z0 + (z1 - z0) * u + (hash(seed * 2.3 + i) - 0.5) * jag * L * 0.5 * pin;
    }
    this.ribbon(n, w, a, c, 1);
    const q = this.fork, m = Math.min(8, forks);
    for (let j = 0; j < m; j++) {
      const i = 1 + Math.floor(hash(seed + j * 9.7 + 50) * (n - 2)), side = hash(seed + j * 5.3 + 70) < 0.5 ? -1 : 1, t = side * (0.35 + 0.65 * hash(seed + j * 3.9 + 90)), len = L * (0.12 + 0.2 * hash(seed + j * 2.1 + 110)) * (1 - 0.5 * i / n);
      const co = Math.cos(t), si = Math.sin(t), vx = dx / L, vy = dy / L, o = j * 7;
      q[o] = px[i]; q[o + 1] = py[i]; q[o + 2] = pz[i]; q[o + 3] = px[i] + (vx * co - vy * si) * len; q[o + 4] = Math.max(0.02, py[i] + (vx * si + vy * co) * len); q[o + 5] = pz[i]; q[o + 6] = hash(seed + j);
    }
    for (let j = 0; j < m; j++) { const o = j * 7; this.branch(q[o], q[o + 1], q[o + 2], q[o + 3], q[o + 4], w * 0.55, jag * 1.2, seed + 200 + j * 17, a * (0.45 + 0.35 * q[o + 6]), c); }
  }

  private branch(x0: number, y0: number, z0: number, x1: number, y1: number, w: number, jag: number, seed: number, a: number, c: THREE.Color) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, n = Math.max(3, Math.min(10, Math.round(L * 5 + 2))), ux = -dy / L, uy = dx / L;
    for (let i = 0; i <= n; i++) { const u = i / n, o = (hash(seed + i * 2.7) - 0.5) * jag * L * 1.3 * Math.min(1, u * 4); this.px[i] = x0 + dx * u + ux * o; this.py[i] = y0 + dy * u + uy * o; this.pz[i] = z0; }
    this.ribbon(n, w, a, c, 0.15);
  }

  private ribbon(n: number, w: number, a: number, c: THREE.Color, end: number) {
    const { px, py, pz, d } = this;
    let nx = 0, ny = 0, wx = 0, wy = 0, wa = 0;
    for (let i = 0; i <= n; i++) {
      const p = Math.max(0, i - 1), q = Math.min(n, i + 1), tx = px[q] - px[p], ty = py[q] - py[p], l = Math.hypot(tx, ty) || 1, k = 1 + (end - 1) * (i / n), h = w * 0.5 * (0.45 + 0.55 * k);
      nx = (-ty / l) * h; ny = (tx / l) * h;
      if (i > 0) {
        if (this.n >= this.cap) return;
        let o = this.n++ * 4 * F;
        for (let v = 0; v < 4; v++) {
          const late = v > 1, j = late ? i : i - 1, s = v % 2 ? -1 : 1;
          d[o] = px[j] + (late ? nx : wx) * s; d[o + 1] = py[j] + (late ? ny : wy) * s; d[o + 2] = pz[j]; d[o + 3] = s; d[o + 4] = late ? a * k : wa; d[o + 5] = c.r; d[o + 6] = c.g; d[o + 7] = c.b;
          o += F;
        }
      }
      wx = nx; wy = ny; wa = a * k;
    }
  }
}

/** The storm cell of The Herd Arrives: rolling cloud across the top of the picture, lit from inside when it strikes. */
export class StormCell {
  readonly mesh: THREE.Mesh;
  private readonly m: Record<string, THREE.IUniform>;
  /** How far it has gathered, 0…1. */
  k = 0;
  private lit = 0; private litX = 0;
  constructor(bin: Bin, u: StageUniforms, low: boolean) {
    this.m = { uTime: u.uTime, uNoise: u.uNoise, uK: { value: 0 }, uC: { value: new THREE.Color() }, uLit: { value: new THREE.Vector2() } };
    this.mesh = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(34, 13)), bin.add(new THREE.ShaderMaterial({
      uniforms: this.m, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime, uK; uniform vec3 uC; uniform vec2 uLit; varying vec2 vP;
        void main() {
          // The concrete texture, read soft (its grain blurred away), makes good billows.
          vec2 p = vP * vec2(0.06, 0.095); float t = uTime;
          float a = texture2D(uNoise, p + vec2(t * 0.021, -t * 0.006), 3.0).r, b = texture2D(uNoise, p * 2.3 + vec2(-t * 0.034, t * 0.012) + a * 0.12, 3.0).r;
          ${low ? 'float n = a * 0.62 + b * 0.38;' : 'float d = texture2D(uNoise, p * 5.1 + vec2(t * 0.06, 0.4) + b * 0.1, 2.5).r; float n = a * 0.52 + b * 0.32 + d * 0.16;'}
          // Billows hang lower where the noise is thick; the whole cell sinks into place as it gathers.
          float m = smoothstep(0.42, 0.59, n), under = 2.95 + (1.0 - uK) * 2.6 - m * 1.35 - 0.35 * sin(vP.x * 0.55 + t * 0.12), body = smoothstep(under - 0.15, under + 0.4, vP.y);
          float relief = m * (0.55 + 0.45 * smoothstep(0.3, 0.65, b));
          vec3 c = mix(vec3(0.014, 0.018, 0.03), vec3(0.17, 0.20, 0.26), relief * (1.0 - 0.45 * smoothstep(3.0, 6.0, vP.y)));
          c += uC * 0.05 * smoothstep(0.55, 0.0, abs(vP.y - under - 0.2));
          float near = exp(-pow((vP.x - uLit.x) * 0.3, 2.0)), veins = smoothstep(0.35, 0.7, b);
          c += (uC * 0.7 + 0.25) * uLit.y * near * (0.25 + 1.1 * veins * relief);
          // Below it the daylight goes: a thin dark veil over everything behind the fighters.
          float veil = 0.42 * uK;
          gl_FragColor = vec4(mix(vec3(0.008, 0.012, 0.022) + uC * uLit.y * near * 0.06, c, body), mix(veil, 0.96, body * min(1.0, uK * 1.6)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.mesh.position.set(0, 4.8, -2.3); this.mesh.renderOrder = 5; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  flash(x: number, k: number) { this.lit = k; this.litX = x; }
  step(dt: number, on: boolean, c: THREE.Color, camX: number) {
    this.k += ((on ? 1 : 0) - this.k) * (1 - Math.exp(-dt * (on ? 3.2 : 2.2)));
    if (!on && this.k < 0.01) this.k = 0;
    this.lit *= Math.exp(-dt * 7);
    this.mesh.visible = this.k > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.x = camX;
    this.m.uK.value = this.k; (this.m.uC.value as THREE.Color).copy(c); (this.m.uLit.value as THREE.Vector2).set(this.litX, this.lit);
  }
  clear() { this.k = this.lit = 0; this.mesh.visible = false; }
}
