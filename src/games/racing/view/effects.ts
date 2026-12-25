/**
 * Everything that flies: tyre smoke, dust, sparks, debris, fire, snow.
 *
 * Smoke and dust are soft, sun-lit puffs with a real cloud texture. Sparks are
 * streaks stretched along their motion like a camera would see them. Debris
 * are little solid pieces that bounce and stay on the road for a while.
 * All of it is simulated on the CPU and drawn with three instanced draw calls.
 */
import * as THREE from 'three';
import type { MapDef } from '../sim/mapTypes';
import { NOISE } from './shading';

const COMMON_VERT = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iColor; attribute vec4 iShape; // size, rotation, kind, age 0..1
  varying vec2 vUv; varying vec4 vColor; varying vec4 vShape; varying vec3 vWorld; varying float vFog;`;

const PUFF_VERT = /* glsl */ `${COMMON_VERT}
  attribute float iFloor; varying float vHigh; varying vec3 vToSun; uniform vec3 uSun;
  void main() {
    vUv = uv; vColor = iColor; vShape = iShape;
    vec4 mv = viewMatrix * vec4(iPos, 1.0);
    float c = cos(iShape.y), s = sin(iShape.y);
    vec2 q = mat2(c, s, -s, c) * (position.xy) * iShape.x;
    mv.xy += q;
    vWorld = iPos;
    // Sunlight direction in the particle's own rotated frame.
    vec3 sv = (viewMatrix * vec4(uSun, 0.0)).xyz;
    vToSun = vec3(mat2(c, -s, s, c) * sv.xy, sv.z);
    vHigh = iPos.y + q.x * viewMatrix[1][0] + q.y * viewMatrix[1][1] - iFloor;
    vFog = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const PUFF_FRAG = /* glsl */ `
  varying vec2 vUv; varying vec4 vColor; varying vec4 vShape; varying vec3 vWorld; varying float vFog; varying vec3 vToSun; varying float vHigh;
  uniform sampler2D uMap; uniform vec3 uSunColor; uniform vec3 uAmbient;
  void main() {
    vec2 cell = vec2(mod(vShape.z, 2.0), floor(vShape.z * 0.5));
    vec4 t = texture2D(uMap, (vUv * 0.96 + 0.02 + cell) * 0.5);
    // Puffs dissolve from thin to nothing instead of just fading.
    float a = smoothstep(vShape.w * 0.75, vShape.w * 0.75 + 0.55, t.a) * vColor.a;
    // Clear the view right in front of the camera; melt into the ground.
    a *= smoothstep(1.5, 9.0, vFog) * smoothstep(0.0, 0.22 + vShape.x * 0.2, vHigh);
    if (a < 0.004) discard;
    vec3 n = normalize(vec3(t.rg * 2.0 - 1.0, 0.65));
    float light = saturate(dot(n, normalize(vToSun)) * 0.6 + 0.45);
    vec3 col = vColor.rgb * (uAmbient + uSunColor * light);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`.replace('void main', '#ifndef saturate\n#define saturate(a) clamp(a,0.0,1.0)\n#endif\n  void main');

const STREAK_VERT = /* glsl */ `${COMMON_VERT}
  void main() {
    vUv = uv; vColor = iColor; vShape = iShape; vWorld = iPos;
    vec4 a = viewMatrix * vec4(iPos, 1.0);
    vec3 v = (viewMatrix * vec4(iVel, 0.0)).xyz;
    vec2 dir = v.xy / max(length(v.xy), 1e-3);
    float len = iShape.x * (1.0 + iShape.y * length(v.xy));
    vec2 side = vec2(-dir.y, dir.x);
    a.xy += dir * position.x * len + side * position.y * iShape.x;
    vFog = -a.z;
    gl_Position = projectionMatrix * a;
  }`;
const STREAK_FRAG = /* glsl */ `
  varying vec2 vUv; varying vec4 vColor; varying vec4 vShape; varying float vFog; varying vec3 vWorld;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = max(0.0, 1.0 - dot(p, p));
    float a = d * d;
    gl_FragColor = vec4(vColor.rgb * a * vColor.a * (1.0 + 3.0 * a), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** 2×2 atlas of cloud puffs: xy = surface direction, a = density. */
function puffTexture(): THREE.DataTexture {
  const N = 128;
  const data = new Uint8Array(N * N * 4 * 4);
  const W = N * 2;
  const rand = (x: number, y: number, s: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const noise = (x: number, y: number, s: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
    return (rand(i, j, s) * (1 - u) + rand(i + 1, j, s) * u) * (1 - v) + (rand(i, j + 1, s) * (1 - u) + rand(i + 1, j + 1, s) * u) * v;
  };
  for (let c = 0; c < 4; c++) {
    const h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = (x / N) * 2 - 1, py = (y / N) * 2 - 1;
      let f = 0, amp = 0.5, fr = 3;
      for (let o = 0; o < 5; o++) { f += amp * noise((px + 2) * fr, (py + 2) * fr, c * 7 + o); amp *= 0.55; fr *= 2.1; }
      const r = Math.hypot(px, py);
      h[y * N + x] = Math.max(0, Math.min(1, (1 - r) * 1.5 + (f - 0.52) * 1.5)) * Math.max(0, Math.min(1, (1 - r) * 5));
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const g = (a: number, b: number) => h[Math.max(0, Math.min(N - 1, b)) * N + Math.max(0, Math.min(N - 1, a))];
      const dx = (g(x - 2, y) - g(x + 2, y)) * 3 + ((x / N) * 2 - 1) * 0.5;
      const dy = (g(x, y - 2) - g(x, y + 2)) * 3 + ((y / N) * 2 - 1) * 0.5;
      const k = ((Math.floor(c / 2) * N + y) * W + (c % 2) * N + x) * 4;
      data[k] = 255 * Math.max(0, Math.min(1, dx * 0.5 + 0.5));
      data[k + 1] = 255 * Math.max(0, Math.min(1, dy * 0.5 + 0.5));
      data[k + 3] = 255 * h[y * N + x];
    }
  }
  const t = new THREE.DataTexture(data, W, W);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

interface Emit {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number; size: number; color: THREE.Color; alpha?: number;
  /** Ground height below a puff. */
  floor?: number;
  grow?: number; drag?: number; gravity?: number; spin?: number;
  /** Streaks: how much speed stretches them. */
  stretch?: number;
}

class Particles {
  readonly mesh: THREE.Mesh;
  private next = 0;
  private live = 0;
  private geo = new THREE.InstancedBufferGeometry();
  private pos: Float32Array; private vel: Float32Array; private col: Float32Array; private shape: Float32Array;
  private floor: Float32Array;
  private sim: Float32Array; // life, maxLife, alpha, grow, drag, gravity, spin, -

  constructor(readonly n: number, private streak: boolean, mat: THREE.Material) {
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.attributes.position);
    this.geo.setAttribute('uv', base.attributes.uv);
    const attr = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a.array as Float32Array;
    };
    this.pos = attr('iPos', 3); this.vel = attr('iVel', 3); this.col = attr('iColor', 4); this.shape = attr('iShape', 4); this.floor = attr('iFloor', 1);
    this.sim = new Float32Array(n * 8);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = streak ? 9 : 8;
  }

  emit(o: Emit) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.live = Math.max(this.live, i + 1);
    this.pos.set([o.x, o.y, o.z], i * 3);
    this.vel.set([o.vx ?? 0, o.vy ?? 0, o.vz ?? 0], i * 3);
    this.col.set([o.color.r, o.color.g, o.color.b, 0], i * 4);
    this.shape.set([o.size, this.streak ? (o.stretch ?? 0) : Math.random() * 6.28, Math.floor(Math.random() * 4), 0], i * 4);
    this.floor[i] = o.floor ?? -1e4;
    this.sim.set([o.life, o.life, o.alpha ?? 1, o.grow ?? 0, o.drag ?? 0, o.gravity ?? 0, o.spin ?? 0, 0], i * 8);
  }

  update(dt: number, windX: number, windZ: number) {
    let top = 0;
    for (let i = 0; i < this.live; i++) {
      const s = i * 8, p = i * 3, c = i * 4;
      if (this.sim[s] <= 0) { this.shape[c] = 0; continue; }
      top = i + 1;
      const life = (this.sim[s] -= dt);
      const t = Math.max(0, life / this.sim[s + 1]);
      const drag = Math.exp(-this.sim[s + 4] * dt);
      const w = this.streak ? 0 : (1 - drag);
      this.vel[p] = this.vel[p] * drag + windX * w;
      this.vel[p + 1] = this.vel[p + 1] * drag - this.sim[s + 5] * dt;
      this.vel[p + 2] = this.vel[p + 2] * drag + windZ * w;
      this.pos[p] += this.vel[p] * dt; this.pos[p + 1] += this.vel[p + 1] * dt; this.pos[p + 2] += this.vel[p + 2] * dt;
      this.shape[c] += this.sim[s + 3] * dt * (this.streak ? 1 : 0.35 + t);
      if (!this.streak) this.shape[c + 1] += this.sim[s + 6] * dt;
      this.shape[c + 3] = 1 - t;
      const fadeIn = this.streak ? 1 : Math.min(1, (1 - t) * 9);
      this.col[c + 3] = this.sim[s + 2] * fadeIn * (this.streak ? Math.min(1, t * 2) : Math.min(1, t * 1.6));
    }
    this.live = top;
    this.geo.instanceCount = top;
    this.mesh.visible = top > 0;
    if (!top) return;
    for (const [name, size] of [['iPos', 3], ['iVel', 3], ['iColor', 4], ['iShape', 4], ['iFloor', 1]] as const) {
      const a = this.geo.attributes[name] as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, top * size);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Solid bits knocked off cars: tumble, bounce, slide, lie there. */
class Debris {
  readonly mesh: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3; life: number; floor: number }[] = [];
  private next = 0;

  constructor(private n: number, shadows: boolean) {
    const g = new THREE.TetrahedronGeometry(0.5, 0);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), n);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    for (let i = 0; i < n; i++) {
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), life: 0, floor: 0 });
      this.mesh.setMatrixAt(i, ZERO);
      this.mesh.setColorAt(i, WHITE);
    }
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, color: THREE.Color, floor: number) {
    const b = this.bits[this.next];
    b.p.set(x, y, z); b.v.set(vx, vy, vz);
    b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30);
    b.q.random();
    b.s.set(size * (0.6 + Math.random()), size * 0.18, size * (0.5 + Math.random() * 0.9));
    b.life = 5 + Math.random() * 4;
    b.floor = floor;
    this.mesh.setColorAt(this.next, color);
    this.mesh.instanceColor!.needsUpdate = true;
    this.next = (this.next + 1) % this.n;
  }

  update(dt: number) {
    let any = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      any = true;
      b.life -= dt;
      b.v.y -= 22 * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < b.floor + 0.02) {
        b.p.y = b.floor + 0.02;
        if (b.v.y < -1.5) b.v.y *= -0.35; else b.v.y = 0;
        const f = Math.exp(-6 * dt);
        b.v.x *= f; b.v.z *= f;
        b.w.multiplyScalar(Math.exp(-9 * dt));
      }
      const a = b.w.length();
      if (a > 0.01) b.q.premultiply(Q.setFromAxisAngle(V.copy(b.w).divideScalar(a), a * dt));
      const s = Math.min(1, b.life);
      this.mesh.setMatrixAt(i, b.life <= 0 ? ZERO : M.compose(b.p, b.q, V.copy(b.s).multiplyScalar(s)));
    });
    this.mesh.visible = any;
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color(1, 1, 1);
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const V = new THREE.Vector3();
const C = new THREE.Color();
const r = (a = 1) => (Math.random() - 0.5) * 2 * a;

const HOT = [new THREE.Color(1, 0.78, 0.42).multiplyScalar(6), new THREE.Color(1, 0.5, 0.16).multiplyScalar(5), new THREE.Color(1, 0.9, 0.7).multiplyScalar(7)];
const FLAME = [new THREE.Color(2.4, 1.25, 0.35), new THREE.Color(1.7, 0.5, 0.08)];
const GLASS = new THREE.Color('#c9d6dc');
const BLACK = new THREE.Color('#0c0c0d');
const SMOKE = new THREE.Color('#d6d7da');
const SOOT = new THREE.Color('#2a2a2c');
const MIST = new THREE.Color(1.05, 1.1, 1.16);
const PETAL = new THREE.Color(0.95, 0.62, 0.7);

/**
 * Rain: drops in a box that travels with the camera, all worked out on the
 * graphics card. Every drop is smeared along its path as the camera sees it, so
 * the rain falls straight when you stand and comes at you when you drive.
 */
class Rain {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;
  private last = new THREE.Vector3(1e9, 0, 0);
  private vel = new THREE.Vector3();

  constructor(n: number, color: THREE.Color) {
    const quad = new THREE.PlaneGeometry(1, 1), seed = new Float32Array(n * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    this.geo.setAttribute('uv', quad.attributes.uv);
    this.geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    this.geo.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uFall: { value: new THREE.Vector3() }, uSeen: { value: new THREE.Vector3(0, -20, 0) }, uCam: { value: new THREE.Vector3() }, uColor: { value: color } },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform vec3 uFall, uSeen, uCam; varying vec2 vQ; varying float vA;
        void main() {
          const vec3 BOX = vec3(34.0, 17.0, 34.0);
          vec3 p = mod(seed.xyz * BOX + uFall - uCam, BOX) - BOX * 0.5;
          vec3 smear = uSeen * (0.013 + seed.w * 0.007);
          vec4 a = viewMatrix * vec4(p + uCam + smear * position.y, 1.0);
          vec2 dir = (viewMatrix * vec4(smear, 0.0)).xy; dir = normalize(dir + vec2(1e-4, 0.0));
          float far = -a.z, wide = 0.006 + 0.0012 * max(far, 0.0);
          a.xy += vec2(-dir.y, dir.x) * position.x * wide;
          vA = smoothstep(0.8, 2.6, far) * (1.0 - smoothstep(11.0, 17.0, length(p))) * (0.35 + 0.65 * seed.w);
          vQ = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * a;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ; varying float vA; uniform vec3 uColor;
        void main() {
          float a = (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y) * vA * 0.42;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  update(dt: number, cam: THREE.Vector3) {
    const u = this.mat.uniforms, fall = u.uFall.value as THREE.Vector3;
    const step = this.last.distanceTo(cam);
    // Camera cuts are not speed.
    if (dt > 0 && step < 6) this.vel.lerp(this.last.sub(cam).multiplyScalar(-1 / dt), 1 - Math.exp(-dt * 8));
    this.last.copy(cam);
    fall.x = (fall.x + 2.6 * dt) % 340; fall.y = (fall.y - 21 * dt) % 170; fall.z = (fall.z + 1.1 * dt) % 340;
    (u.uSeen.value as THREE.Vector3).set(2.6, -21, 1.1).addScaledVector(this.vel, -0.55);
    (u.uCam.value as THREE.Vector3).copy(cam);
  }

  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

export interface EffectsOptions {
  sunDir: THREE.Vector3; sunColor: THREE.Color; ambient: THREE.Color; dust: THREE.Color;
  weather: MapDef['sky']['weather']; shadows: boolean;
}

export class Effects {
  private puffs: Particles;
  private streaks: Particles;
  private bits: Debris;
  private rings: { mesh: THREE.Mesh; t: number; dur: number; max: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.8, 1, 64, 1);
  private weatherAcc = 0;
  private rain: Rain | null = null;
  private group = new THREE.Group();
  readonly dustColor: THREE.Color;
  wind = new THREE.Vector2();

  constructor(private scene: THREE.Scene, private budget: number, private o: EffectsOptions) {
    this.dustColor = o.dust;
    this.puffs = new Particles(Math.floor(Math.max(120, budget * 0.5)), false, new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, transparent: true, depthWrite: false,
      uniforms: { uMap: { value: puffTexture() }, uSun: { value: o.sunDir.clone().negate().normalize() }, uSunColor: { value: o.sunColor }, uAmbient: { value: o.ambient } },
    }));
    this.streaks = new Particles(Math.floor(Math.max(120, budget * 0.5)), true, new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.bits = new Debris(Math.max(24, Math.floor(budget / 14)), o.shadows);
    this.group.add(this.puffs.mesh, this.streaks.mesh, this.bits.mesh);
    if (o.weather === 'rain') {
      this.rain = new Rain(Math.round(Math.max(1800, Math.min(5200, budget * 2.6))), new THREE.Color(0.62, 0.67, 0.73));
      this.group.add(this.rain.mesh);
    }
    scene.add(this.group);
  }

  /** Water thrown up by a tyre on a wet road: hangs in the air behind the car. */
  plume(x: number, y: number, z: number, vx: number, vz: number, amount: number) {
    this.puffs.emit({ x: x + r(0.15), y: y + 0.1, z: z + r(0.15), vx: vx * 0.42 + r(1.1), vy: 0.9 + Math.random() * (0.8 + amount * 1.6), vz: vz * 0.42 + r(1.1), floor: y, life: 0.6 + Math.random() * 0.9 * amount, size: 0.4, grow: 4.4, drag: 1.7, gravity: 0.9, spin: r(1.2), color: MIST, alpha: 0.2 + amount * 0.3 });
  }

  /** Smoke from a sliding tyre. `heat` 0..1. */
  tyreSmoke(x: number, y: number, z: number, vx: number, vz: number, heat: number, tint?: THREE.Color) {
    const c = tint ? C.copy(SMOKE).lerp(tint, 0.35) : C.copy(SMOKE);
    this.puffs.emit({ x: x + r(0.12), y: y + 0.12, z: z + r(0.12), vx: vx * 0.22 + r(0.9), vy: 0.5 + Math.random() * 0.7, vz: vz * 0.22 + r(0.9), floor: y, life: 0.8 + Math.random() * 1.2 * (0.4 + heat), size: 0.5, grow: 2.6 + heat * 1.8, drag: 1.5, gravity: -0.35, spin: r(0.9), color: c, alpha: 0.06 + heat * 0.17 });
  }

  /** Dirt, sand or snow thrown up by a wheel off the road. */
  dust(x: number, y: number, z: number, vx: number, vz: number, amount: number) {
    this.puffs.emit({ x: x + r(0.2), y: y + 0.15, z: z + r(0.2), vx: vx * 0.3 + r(1.6), vy: 0.8 + Math.random() * 1.8, vz: vz * 0.3 + r(1.6), floor: y, life: 0.9 + Math.random() * 1.2, size: 0.5, grow: 3.4, drag: 1.4, gravity: 0.15, spin: r(0.8), color: this.dustColor, alpha: 0.2 + amount * 0.35 });
    if (Math.random() < 0.35) this.bits.add(x, y + 0.1, z, vx * 0.4 + r(2), 2 + Math.random() * 3, vz * 0.4 + r(2), 0.05, C.copy(this.dustColor).multiplyScalar(0.55), y);
  }

  /** Grinding or striking metal: streaks fly along `dir`. */
  sparks(x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, spread = 5, floor = y - 0.5) {
    void floor;
    for (let i = 0; i < n; i++) {
      this.streaks.emit({ x, y, z, vx: dx + r(spread), vy: dy + Math.random() * spread * 0.9, vz: dz + r(spread), life: 0.18 + Math.random() * 0.5, size: 0.022 + Math.random() * 0.02, stretch: 0.9, color: HOT[i % 3], gravity: 17, drag: 0.8 });
    }
  }

  /** Broken trim, glass and paint chips. */
  debris(x: number, y: number, z: number, vx: number, vz: number, n: number, paint: THREE.Color, floor: number) {
    for (let i = 0; i < n; i++) {
      const c = i % 3 === 0 ? paint : i % 3 === 1 ? BLACK : GLASS;
      const s = i % 3 === 2 ? 0.05 : 0.07 + Math.random() * 0.13;
      this.bits.add(x + r(0.3), y + r(0.2), z + r(0.3), vx * (0.5 + Math.random() * 0.4) + r(4), 2 + Math.random() * 4.5, vz * (0.5 + Math.random() * 0.4) + r(4), s, c, floor);
    }
  }

  /** Leaves, needles or snow shaken out of a tree. */
  leaves(x: number, y: number, z: number, n: number, color: THREE.Color, floor: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, d = Math.random() * 2.6;
      this.puffs.emit({ x: x + Math.cos(a) * d, y: y + 2 + Math.random() * 4, z: z + Math.sin(a) * d, vx: r(1.6), vy: r(1), vz: r(1.6), life: 1.6 + Math.random() * 1.2, size: 0.09 + Math.random() * 0.1, grow: 0, drag: 2.2, gravity: 4.2, spin: r(5), color, alpha: 0.95, floor });
    }
  }

  /** Coloured glint used for pick-ups and mini-turbos. */
  burst(x: number, y: number, z: number, color: THREE.ColorRepresentation, n = 12, power = 7) {
    const c = new THREE.Color(color).multiplyScalar(4);
    for (let i = 0; i < n; i++) this.streaks.emit({ x, y, z, vx: r(power), vy: Math.random() * power, vz: r(power), life: 0.25 + Math.random() * 0.35, size: 0.035, stretch: 0.5, color: c, gravity: 9, drag: 2 });
  }

  /** Blue-orange fire out of an exhaust. */
  exhaust(x: number, y: number, z: number, vx: number, vy: number, vz: number, hot: boolean) {
    C.set(hot ? '#6f9dff' : '#ff9a4a').multiplyScalar(hot ? 2.4 : 3);
    this.streaks.emit({ x, y, z, vx: vx + r(0.8), vy: vy + r(0.5), vz: vz + r(0.8), life: 0.03 + Math.random() * 0.05, size: 0.1 + Math.random() * 0.05, stretch: 0.025, color: C, drag: 3 });
  }

  /** Water, slush or loose snow kicked up behind the wheels. */
  spray(x: number, y: number, z: number, vx: number, vz: number, alpha: number, color: THREE.Color) {
    this.puffs.emit({ x, y: y + 0.1, z, vx: vx * 0.45 + r(1), vy: 1.2 + Math.random() * 1.6, vz: vz * 0.45 + r(1), life: 0.5 + Math.random() * 0.4, size: 0.4, grow: 3, drag: 2, gravity: 3, spin: r(1), color, alpha });
  }

  ring(x: number, y: number, z: number, color: THREE.ColorRepresentation, max: number, dur: number) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.4, z);
    this.group.add(mesh);
    this.rings.push({ mesh, t: 0, dur, max });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.dust(x + Math.cos(a) * 2, y, z + Math.sin(a) * 2, Math.cos(a) * 60, Math.sin(a) * 60, 0.4);
    }
  }

  explosion(x: number, y: number, z: number, floor = y) {
    const n = Math.min(46, this.budget / 26);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random(), s = 5 + Math.random() * 15, q = Math.sqrt(1 - u * u);
      this.streaks.emit({ x, y, z, vx: Math.cos(a) * q * s * 1.6, vy: u * s * 1.2, vz: Math.sin(a) * q * s * 1.6, life: 0.35 + Math.random() * 0.7, size: 0.05, stretch: 0.6, color: HOT[i % 3], gravity: 14, drag: 1 });
      if (i % 2) this.streaks.emit({ x: x + r(0.6), y: y + Math.random(), z: z + r(0.6), vx: r(5), vy: 1 + Math.random() * 5, vz: r(5), life: 0.16 + Math.random() * 0.25, size: 1.1 + Math.random() * 1.6, grow: 5, color: HOT[1], alpha: 0.45, drag: 4 });
      if (i % 2) this.puffs.emit({ x: x + r(0.8), y: y + Math.random(), z: z + r(0.8), vx: Math.cos(a) * s * 0.35, vy: 2 + Math.random() * 4, vz: Math.sin(a) * s * 0.35, life: 1.4 + Math.random() * 1.6, size: 1.2, grow: 5, drag: 1.7, gravity: -0.9, spin: r(0.8), color: C.copy(SOOT).lerp(SMOKE, Math.random() * 0.4), alpha: 0.6 });
    }
    for (let i = 0; i < 10; i++) this.bits.add(x, y + 0.3, z, r(9), 4 + Math.random() * 7, r(9), 0.12, BLACK, floor);
  }

  smokeTrail(x: number, y: number, z: number) {
    this.puffs.emit({ x, y, z, vx: r(0.4), vy: 0.4, vz: r(0.4), life: 0.9, size: 0.35, grow: 2.2, drag: 1, spin: r(1), color: SMOKE, alpha: 0.4 });
    this.streaks.emit({ x, y, z, life: 0.08, size: 0.5, color: HOT[1] });
  }

  /** Flames licking out of the engine bay. */
  fire(x: number, y: number, z: number, vx: number, vz: number) {
    this.streaks.emit({ x: x + r(0.35), y: y + r(0.08), z: z + r(0.3), vx: vx * 0.82 + r(0.5), vy: 1.6 + Math.random() * 1.8, vz: vz * 0.82 + r(0.5), life: 0.16 + Math.random() * 0.22, size: 0.12 + Math.random() * 0.2, stretch: 0.05, grow: 0.2, color: FLAME[Math.random() < 0.35 ? 0 : 1], alpha: 0.5, drag: 1 });
    if (Math.random() < 0.5) this.puffs.emit({ x: x + r(0.3), y: y + 0.4, z: z + r(0.3), vx: vx * 0.55 + r(0.5), vy: 2.4, vz: vz * 0.55 + r(0.5), life: 1.2 + Math.random(), size: 0.6, grow: 3.4, drag: 1.4, gravity: -1.4, spin: r(1), color: SOOT, alpha: 0.42 });
  }

  /** Steam/smoke from a badly damaged bonnet. */
  engineSmoke(x: number, y: number, z: number, vx: number, vz: number, dark: number) {
    this.puffs.emit({ x: x + r(0.25), y, z: z + r(0.25), vx: vx * 0.6 + r(0.4), vy: 1.4, vz: vz * 0.6 + r(0.4), life: 0.9 + Math.random() * 0.7, size: 0.4, grow: 2.6, drag: 1.6, gravity: -1, spin: r(1), color: C.copy(SMOKE).lerp(SOOT, dark), alpha: 0.18 });
  }

  update(dt: number, cam: THREE.Vector3) {
    const w = this.o.weather;
    if (w && w !== 'none') {
      this.weatherAcc += dt * this.budget * { snow: 0.16, dust: 0.012, petals: 0.05, ash: 0.09, rain: 0 }[w];
      this.rain?.update(dt, cam);
      while (this.weatherAcc >= 1) {
        this.weatherAcc--;
        const x = cam.x + r(45), z = cam.z + r(45);
        if (w === 'snow') this.streaks.emit({ x, y: cam.y + r(4) + 9, z, vx: 2.2 + r(0.8), vy: -3.4 - Math.random(), vz: 0.8 + r(0.8), life: 3.4, size: 0.03 + Math.random() * 0.03, stretch: 0.12, color: C.set('#dfe7f2').multiplyScalar(0.55), alpha: 0.8 });
        else if (w === 'ash') this.streaks.emit({ x, y: cam.y + r(7) + 3, z, vx: 3 + r(1.5), vy: 0.5 + r(1.1), vz: 1.2 + r(1.5), life: 2 + Math.random() * 1.6, size: 0.018 + Math.random() * 0.024, stretch: 0.05, color: C.setRGB(5, 1.2 + Math.random(), 0.16), gravity: -0.2, drag: 0.1 });
        else if (w === 'petals') this.puffs.emit({ x: cam.x + r(34), y: cam.y + 5 + r(5), z: cam.z + r(34), vx: 2.6 + r(1.2), vy: -0.9 - Math.random() * 0.7, vz: 1.1 + r(1.2), life: 5, size: 0.055 + Math.random() * 0.04, grow: 0, color: PETAL, alpha: 0.95, spin: r(5) });
        else this.puffs.emit({ x, y: cam.y - 2 + Math.random() * 3, z, vx: 7, vy: 0.2, vz: 2.4, life: 3, size: 3, grow: 1.5, color: this.dustColor, alpha: 0.07, spin: r(0.3) });
      }
    }
    this.puffs.update(dt, this.wind.x * 2, this.wind.y * 2);
    this.streaks.update(dt, 0, 0);
    this.bits.update(dt);
    this.rings = this.rings.filter((q) => {
      q.t += dt;
      const k = q.t / q.dur;
      q.mesh.scale.setScalar(1 + (1 - (1 - k) ** 2) * q.max);
      (q.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      if (k < 1) return true;
      this.group.remove(q.mesh);
      (q.mesh.material as THREE.Material).dispose();
      return false;
    });
  }

  dispose() {
    this.scene.remove(this.group);
    ((this.puffs.mesh.material as THREE.ShaderMaterial).uniforms.uMap.value as THREE.Texture).dispose();
    this.puffs.dispose();
    this.streaks.dispose();
    this.rain?.dispose();
    this.bits.dispose();
    this.ringGeo.dispose();
    for (const q of this.rings) (q.mesh.material as THREE.Material).dispose();
  }
}

// ------------------------------------------------------------------ skid marks

const SKID_VERT = /* glsl */ `
  attribute float aAlpha; attribute float aSide; attribute float aBorn;
  varying float vA; varying float vS; varying vec2 vW; varying float vFade;
  uniform float uTime;
  void main() {
    vA = aAlpha; vS = aSide; vW = position.xz;
    vFade = 1.0 - smoothstep(25.0, 40.0, uTime - aBorn);
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }`;
const SKID_FRAG = /* glsl */ `
  varying float vA; varying float vS; varying vec2 vW; varying float vFade; uniform vec3 uColor;
  ${NOISE}
  void main() {
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vS));
    float tread = 0.72 + 0.28 * smoothstep(0.2, 0.5, abs(fract(vS * 2.5) - 0.5));
    float grain = 0.55 + 0.6 * vnoise(vW * 14.0);
    gl_FragColor = vec4(uColor, saturate(vA * edge * tread * grain) * vFade);
    #include <colorspace_fragment>
  }`.replace('void main', '#ifndef saturate\n#define saturate(a) clamp(a,0.0,1.0)\n#endif\n  void main');

/** Rubber laid down by sliding tyres (or ruts in snow and dirt). One draw call. */
export class SkidMarks {
  private mesh: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array; private alpha: Float32Array; private born: Float32Array;
  private next = 0;
  private last = new Map<number, { x: number; y: number; z: number; lx: number; lz: number; a: number; quad: number }>();

  constructor(private scene: THREE.Scene, private max: number, private time: { value: number }, color: THREE.Color) {
    this.pos = new Float32Array(max * 4 * 3);
    this.alpha = new Float32Array(max * 4);
    this.born = new Float32Array(max * 4).fill(-1e3);
    const side = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      side.set([-1, 1, -1, 1], i * 4);
      idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aBorn', new THREE.BufferAttribute(this.born, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      vertexShader: SKID_VERT, fragmentShader: SKID_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uTime: time, uColor: { value: color } },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  /** Call every frame per wheel; `strength` 0 lifts the pen. */
  mark(key: number, x: number, y: number, z: number, strength: number, width = 0.24) {
    const l = this.last.get(key);
    if (strength <= 0.02) {
      if (l) this.last.delete(key);
      return;
    }
    if (!l) {
      this.last.set(key, { x, y, z, lx: 0, lz: 0, a: 0, quad: -1 });
      return;
    }
    const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
    if (d < 0.22) return;
    if (d > 6) { this.last.set(key, { x, y, z, lx: 0, lz: 0, a: 0, quad: -1 }); return; }
    const lx = (-dz / d) * width * 0.5, lz = (dx / d) * width * 0.5;
    const px = l.quad < 0 ? lx : l.lx, pz = l.quad < 0 ? lz : l.lz;
    const q = this.next;
    this.next = (this.next + 1) % this.max;
    const up = 0.022;
    this.pos.set([l.x - px, l.y + up, l.z - pz, l.x + px, l.y + up, l.z + pz, x - lx, y + up, z - lz, x + lx, y + up, z + lz], q * 12);
    this.alpha.set([l.a, l.a, strength, strength], q * 4);
    this.born.fill(this.time.value, q * 4, q * 4 + 4);
    for (const [n, s] of [['position', 12], ['aAlpha', 4], ['aBorn', 4]] as const) {
      const a = this.geo.attributes[n] as THREE.BufferAttribute;
      a.addUpdateRange(q * s, s);
      a.needsUpdate = true;
    }
    Object.assign(l, { x, y, z, lx, lz, a: strength, quad: q });
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
