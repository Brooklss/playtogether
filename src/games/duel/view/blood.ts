/**
 * Blood. Cosmetic only, and switchable (`blood: false` in the view's options).
 *
 * A clean hit opens a wound on the body where it landed: a stain that stays on
 * the skin for the round and runs down, a burst of drops flung along the path
 * of the blow with a red mist, and for a deep cut the pulse of an artery for a
 * second or two. Drops fall under gravity and burst on the ground into wet
 * splats that spread, dry dark and fade. Big wounds leave a pool that grows.
 *
 * Everything is one instanced mesh of flat quads, drawn in one call: the
 * shader gives each quad its shape (a teardrop, a splat with fingers and
 * satellites, a blot, a haze) from the kind and seed it carries.
 */
import * as THREE from 'three';
import type { Bin } from './bin';
import type { FighterModel } from './fighters';

const MAX_WOUNDS = 22, MAX_DROPS = 820, MAX_MIST = 20;
/** Height of a mark on the floor (a hair above it, so the two never fight for the pixel). */
const FLOOR = 0.007;
/** Seconds a mark on the floor is wet, and stays at all. */
const WET = 14, STAYS = 46;
const DROP = 0, SPLAT = 1, STAIN = 2, MIST = 3, RUN = 4;
const rand = Math.random;

const VERT = /* glsl */ `attribute vec4 aK; varying vec2 vQ; varying vec4 vK; varying vec3 vW;
void main() {
  vec3 c = instanceMatrix[3].xyz, X = instanceMatrix[0].xyz, Y = instanceMatrix[1].xyz, Z = instanceMatrix[2].xyz, p;
  vec3 eye = normalize(cameraPosition - c), right = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), up = cross(eye, right);
  if (aK.x < 0.5) p = c + Y * position.y + normalize(cross(Y, eye) + vec3(1e-5)) * length(X) * position.x; // a drop, drawn out the way it flies
  else if (aK.x < 1.5) p = c + X * position.x + Z * position.y;                                          // flat on the floor
  else if (aK.x < 3.5) p = c + right * position.x * length(X) + up * position.y * length(Y) + eye * 0.014; // on the body, or in the air: turned to the eye
  else p = c + right * position.x * length(X) - vec3(0.0, length(Y), 0.0) * (position.y + 0.5) + eye * 0.013; // running down
  vQ = position.xy * 2.0; vK = aK; vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */ `uniform float uLight; varying vec2 vQ; varying vec4 vK; varying vec3 vW;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
void main() {
  float kind = vK.x, seed = vK.y, wet = vK.w, r = length(vQ), a = 0.0, shine = 0.0;
  vec3 col = vec3(0.15, 0.004, 0.008);
  if (kind < 0.5) {                      // a drop: heavy head in front, thin tail behind
    float t = vQ.y * 0.5 + 0.5, w = sqrt(max(t, 0.0)) * (t < 0.78 ? 1.0 : cos((t - 0.78) / 0.22 * 1.5708));
    a = smoothstep(w, w * 0.55, abs(vQ.x)) * step(0.001, w);
    shine = smoothstep(0.35, 0.0, length(vec2(vQ.x + 0.3, (t - 0.72) * 2.4)));
  } else if (kind < 1.5) {               // a splat: an uneven edge with fingers, and small ones thrown clear of it
    vec2 d = vQ / max(r, 1e-4);
    float edge = 0.4 + 0.2 * n(d * 1.6 + seed * 7.0) + 0.12 * n(d * 4.5 + seed * 3.0) + 0.34 * pow(n(d * 7.0 + seed * 11.0), 5.0);
    a = smoothstep(edge, edge - 0.07, r);
    vec2 g = vQ * 4.5 + seed * 13.0, id = floor(g); float hh = h(id);
    a = max(a, step(0.7, hh) * smoothstep(0.36 * hh, 0.36 * hh - 0.12, length(fract(g) - 0.5)) * step(r, 0.96));
    // Wet, it lies thick and shines at a flat angle; dry, it is a dark stain.
    float thick = clamp((edge - r) * 3.5, 0.0, 1.0); vec3 V = normalize(cameraPosition - vW);
    shine = wet * (pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0) * 0.5 + 0.35 * smoothstep(0.82, 1.0, n(vQ * 7.0 + seed))) * thick;
    col = mix(vec3(0.028, 0.002, 0.003), vec3(0.085, 0.002, 0.005), wet) * (0.5 + 0.5 * thick);
  } else if (kind < 2.5) {               // a wound on the body: a blot, darkest in the middle
    float edge = 0.55 + 0.3 * n(vQ * 2.3 + seed * 5.0);
    a = smoothstep(edge, edge * 0.45, r) * (0.75 + 0.25 * n(vQ * 7.0 + seed));
    col = mix(vec3(0.13, 0.004, 0.007), vec3(0.035, 0.002, 0.003), smoothstep(0.5, 0.0, r)) * (0.55 + 0.45 * wet);
    shine = wet * 0.4 * smoothstep(0.3, 0.0, length(vQ + vec2(0.25, -0.3)));
  } else if (kind < 3.5) {               // mist
    a = smoothstep(1.0, 0.0, r) * (0.45 + 0.55 * n(vQ * 2.4 + seed * 9.0)) * 0.5;
    col = vec3(0.2, 0.008, 0.012);
  } else {                               // a run: wide at the wound, a bead at the end
    float t = vQ.y * 0.5 + 0.5, w = mix(0.95, 0.4, t) + 0.5 * smoothstep(0.82, 1.0, t) * step(t, 1.0);
    a = smoothstep(w, w * 0.5, abs(vQ.x + 0.25 * sin(t * 5.0 + seed * 20.0) * (1.0 - t)));
    col = vec3(0.09, 0.003, 0.005) * (0.55 + 0.45 * wet);
  }
  a *= vK.z;
  if (a < 0.004) discard;
  vec3 c = (col + vec3(0.9, 0.78, 0.76) * shine * 0.09) * uLight;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Blood {
  readonly mesh: THREE.InstancedMesh;
  /** How bright the place is: the view may set it (1 = a lit arena). */
  readonly light = { value: 1 };
  private readonly wounds = Array.from({ length: MAX_WOUNDS }, () => ({
    skin: null as THREE.SkinnedMesh | null, index: 0, age: 0, next: 0, size: 0, seed: 0, dir: 1, drips: 0, pulses: 0, pulse: 0,
  }));
  private readonly drops = Array.from({ length: MAX_DROPS }, () => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), radius: 0, floor: -1, angle: 0, seed: 0, sx: 1, sz: 1, grow: 0.12,
  }));
  private readonly mist = Array.from({ length: MAX_MIST }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, life: 0, size: 0, seed: 0 }));
  private readonly point = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly kinds: Float32Array;
  private readonly caps: { at: (out: THREE.Vector3) => unknown; size: number; seed: number }[] = [];
  private wi = 0; private di = 0; private mi = 0;
  private readonly cap: number;

  constructor(bin: Bin, private low: boolean) {
    this.cap = low ? 260 : MAX_DROPS;
    const total = MAX_DROPS + MAX_WOUNDS * 2 + MAX_MIST + 4;
    const geometry = bin.add(new THREE.PlaneGeometry(1, 1));
    this.kinds = new Float32Array(total * 4);
    const k = new THREE.InstancedBufferAttribute(this.kinds, 4); k.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aK', k);
    const material = bin.add(new THREE.ShaderMaterial({
      uniforms: { uLight: this.light }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const m = this.mesh = bin.add(new THREE.InstancedMesh(geometry, material, total));
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = 3.2; // over the floor and the set, under sparks and light
  }

  clear() {
    this.mesh.count = 0;
    for (const w of this.wounds) w.skin = null;
    for (const d of this.drops) d.radius = 0;
    for (const s of this.mist) s.life = 0;
    this.caps.length = 0;
  }

  /**
   * A blow landed on `victim` at x, y, travelling towards `dir` (-1 or 1). `cut`: with an edge or a point;
   * `hard`: a heavy one; `gush`: how much more than usual (the last blow of a match gives 3).
   */
  hit(victim: Pick<FighterModel, 'meshes'>, x: number, y: number, dir: number, cut: boolean, hard: boolean, gush = 1) {
    const { point, pos } = this;
    pos.set(x, y, 0.15);
    const wound = this.wounds[this.wi++ % MAX_WOUNDS];
    wound.skin = null;
    let best = 1.2;
    for (const m of victim.meshes) {
      if (!(m instanceof THREE.SkinnedMesh) || !m.visible || (m.name !== 'Costume' && m.name !== 'Body')) continue;
      const g = m.geometry, count = g.index?.count ?? g.attributes.position.count;
      // Sample visible triangles only. Hidden body faces were culled under armor.
      const stride = Math.max(1, Math.floor(count / (this.low ? 150 : 430)));
      for (let i = 0; i < count; i += stride) {
        const j = g.index ? g.index.getX(i) : i;
        m.getVertexPosition(j, point).applyMatrix4(m.matrixWorld);
        const score = (point.x - x) ** 2 + (point.y - y) ** 2 + (point.z - 0.36) ** 2;
        if (score < best) { best = score; wound.skin = m; wound.index = j; pos.copy(point); }
      }
    }
    const big = (cut ? 1 : 0.55) * (hard ? 1.45 : 1) * Math.min(1.6, 0.6 + 0.4 * gush);
    wound.age = 0; wound.next = cut ? 0.09 : 0.24; wound.seed = rand(); wound.dir = dir;
    wound.size = 0.085 * big;
    wound.drips = (cut ? 16 : 5) * (hard ? 1.5 : 1) * gush;
    // An artery: the deeper cuts keep throwing blood in beats.
    wound.pulses = cut ? Math.round((hard ? 4 : 2) * gush) : hard ? 1 : 0; wound.pulse = 0.16;
    pos.z += 0.03;
    const share = this.low ? 0.45 : 1, count = Math.round(((cut ? 44 : 18) + (hard ? 38 : 0)) * gush * share);
    for (let i = 0; i < count; i++) {
      // Most of it goes the way the blow went, in a fan; a fifth comes back off the weapon.
      const back = i % 5 === 4, speed = (0.8 + rand() * rand() * 5.2) * (hard ? 1.3 : 1) * (back ? 0.45 : 1);
      this.drop(pos, dir * speed * (back ? -1 : 1), (rand() - 0.22) * 3.1 + (hard ? 0.5 : 0), (rand() - 0.35) * 2.2, 0.0035 + rand() * rand() * rand() * 0.02 * (hard ? 1.3 : 1));
    }
    for (let i = 0; i < (hard ? 2 : 1) * (this.low ? 0 : 1) + (gush > 2 ? 2 : 0); i++) {
      const s = this.mist[this.mi++ % MAX_MIST];
      s.pos.copy(pos); s.vel.set(dir * (0.6 + rand() * 1.4), 0.2 + rand() * 0.5, 0.2); s.age = 0; s.life = 0.45 + rand() * 0.35; s.size = (0.28 + rand() * 0.3) * big; s.seed = rand();
    }
    // What a big wound loses lies under it.
    if (gush > 2) this.pool(pos.x + dir * 0.3, 0.2, 0.55);
  }

  /** A pool on the ground that spreads slowly: under somebody who lies there. */
  pool(x: number, z: number, size: number) {
    const d = this.drops[this.di++ % this.cap];
    d.pos.set(x, FLOOR, z); d.vel.set(0, 0, 0); d.radius = size; d.floor = 0; d.angle = rand() * 6.28; d.seed = rand(); d.sx = 1.25; d.sz = 0.85; d.grow = 3.2;
  }

  /** Blood thrown from `pos` towards (x, y, z) m/s, `n` drops fanned out by `spread`: the pulse from a stump. */
  spurt(pos: THREE.Vector3, x: number, y: number, z: number, n: number, spread = 0.8) {
    for (let i = 0; i < (this.low ? Math.ceil(n / 2) : n); i++) this.drop(pos, x + (rand() - 0.5) * spread, y * (0.6 + 0.6 * rand()), z + (rand() - 0.5) * spread, 0.004 + rand() * rand() * 0.016);
  }
  /** The raw end of something cut through: a dark wet face that stays where `at` puts it, `size` metres across. */
  rawEnd(at: (out: THREE.Vector3) => unknown, size: number) { this.caps.push({ at, size, seed: rand() }); }

  private drop(pos: THREE.Vector3, x: number, y: number, z: number, radius: number) {
    const d = this.drops[this.di++ % this.cap];
    d.pos.copy(pos); d.vel.set(x, y, z); d.radius = radius; d.floor = -1; d.seed = rand(); d.grow = 0.1;
  }

  private draw(kind: number, seed: number, alpha: number, wet: number) {
    const mesh = this.mesh, i = mesh.count++, k = this.kinds;
    mesh.setMatrixAt(i, this.m);
    k[i * 4] = kind; k[i * 4 + 1] = seed; k[i * 4 + 2] = alpha; k[i * 4 + 3] = wet;
  }
  /** A quad at `p` whose sides are the vectors (x, 0, 0)·`sx`, (0, 1, 0)·`sy`: enough for the kinds that turn to the eye. */
  private quad(p: THREE.Vector3, sx: number, sy: number) { this.m.set(sx, 0, 0, p.x, 0, sy, 0, p.y, 0, 0, 1, p.z, 0, 0, 0, 1); }

  update(dt: number) {
    const { mesh, pos, m } = this;
    mesh.count = 0;
    for (const w of this.wounds) {
      if (!w.skin) continue;
      w.age += dt;
      w.skin.getVertexPosition(w.index, pos).applyMatrix4(w.skin.matrixWorld);
      // It opens quickly and stays for the round, drying.
      const size = w.size * Math.min(1, 0.45 + w.age * 2.2), wet = Math.max(0, 1 - w.age / 9);
      this.quad(pos, size, size * 1.15); this.draw(STAIN, w.seed, 0.95, wet);
      const run = w.size * 2.1 * Math.min(1, w.age * 0.55);
      this.quad(pos, w.size * 0.34, run); this.draw(RUN, w.seed, 0.9, wet);
      if (dt <= 0) continue;
      if (w.pulses > 0 && w.age >= w.pulse) {
        w.pulses--; w.pulse = w.age + 0.2 + rand() * 0.12;
        const n = this.low ? 5 : 14, k = 0.55 + 0.2 * w.pulses;
        for (let i = 0; i < n; i++) this.drop(pos, w.dir * (1.4 + rand() * 2.6) * k, (0.6 + rand() * 1.9) * k, (rand() - 0.3) * 1.2, 0.004 + rand() * rand() * 0.014);
      }
      if (w.drips > 0 && w.age >= w.next && pos.y > 0.1) {
        w.drips--;
        pos.y -= run;
        this.drop(pos, (rand() - 0.5) * 0.24, -0.08, 0.1 + rand() * 0.08, 0.005 + rand() * 0.007);
        w.next = w.age + 0.1 + 0.1 * w.age + rand() * 0.22;
      }
    }
    for (const c of this.caps.slice(0, 4)) { c.at(pos); this.quad(pos, c.size, c.size); this.draw(STAIN, c.seed, 1, 1); }
    for (const d of this.drops) {
      if (!d.radius) continue;
      if (d.floor < 0) {
        d.pos.addScaledVector(d.vel, dt);
        d.pos.y -= 4.905 * dt * dt;
        d.vel.y -= 9.81 * dt;
        if (d.pos.y <= FLOOR) {
          // It bursts where it lands: bigger the faster it came, and drawn out the way it was going.
          const along = Math.hypot(d.vel.x, d.vel.z), down = Math.abs(d.vel.y);
          d.floor = 0; d.pos.y = FLOOR; d.angle = Math.atan2(-d.vel.z, d.vel.x);
          d.radius *= 3.4 + Math.min(4.5, down * 0.8) + rand() * 2.2; d.sx = 1 + Math.min(2.2, along * 0.45); d.sz = 0.8 + rand() * 0.4;
        } else {
          const v = d.vel.length(), len = d.radius * 2.4 + Math.min(0.2, v * 0.03), ix = 1 / Math.max(v, 1e-4);
          m.set(d.radius * 2, d.vel.x * ix * len, 0, d.pos.x, 0, d.vel.y * ix * len, 0, d.pos.y, 0, d.vel.z * ix * len, 1, d.pos.z, 0, 0, 0, 1);
          this.draw(DROP, d.seed, 1, 1);
          continue;
        }
      }
      d.floor += dt;
      if (d.floor > STAYS) { d.radius = 0; continue; }
      const r = d.radius * 2 * Math.min(1, 0.35 + 0.65 * d.floor / d.grow), c = Math.cos(d.angle), s = Math.sin(d.angle);
      m.set(c * r * d.sx, 0, s * r * d.sz, d.pos.x, 0, 1, 0, d.pos.y, -s * r * d.sx, 0, c * r * d.sz, d.pos.z, 0, 0, 0, 1);
      this.draw(SPLAT, d.seed, Math.min(1, (STAYS - d.floor) / 6), Math.max(0, 1 - d.floor / WET));
    }
    for (const s of this.mist) {
      if (s.life <= 0) continue;
      s.age += dt;
      if (s.age >= s.life) { s.life = 0; continue; }
      s.pos.addScaledVector(s.vel, dt); s.vel.multiplyScalar(Math.max(0, 1 - 3 * dt));
      const t = s.age / s.life, size = s.size * (0.5 + 1.6 * t);
      this.quad(s.pos, size, size); this.draw(MIST, s.seed, (1 - t) * (1 - t), 1);
    }
    if (mesh.count) {
      mesh.instanceMatrix.needsUpdate = true;
      (mesh.geometry.getAttribute('aK') as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }
}
