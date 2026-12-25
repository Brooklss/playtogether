/**
 * Power effects: everything that glows, breaks, smokes or flies. Built on three
 * sprite pools (glow, smoke, floor decals), a few instanced solid shapes (rock
 * chunks, boulders, spikes, daggers, rockets, drone tiles) and one ribbon
 * shader for beams and tethers. All sizes are fixed at the start; a frame only
 * writes into existing buffers.
 *
 * Per frame: begin(dt) → events, projectiles(), arena sprites → end().
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { DuelState, Projectile, ProjectileKind } from '../sim/types';
import type { AnchorName } from './anchors';
import { Bin } from './bin';
import { CELL, SpriteSheet, Sprites, rng, type Style } from './sprites';
import { FX_LIGHTS, type StageUniforms } from './stagekit';

export type AnchorFn = (who: number, name: AnchorName, out: THREE.Vector3) => THREE.Vector3;

const UP = Math.PI / 2, DOWN = -Math.PI / 2;

// ---------------------------------------------------------------- particle styles

const S = {
  streakHeavy: { cell: CELL.streak, size: 0.06, life: 0.32, speed: 17, spread: 1.15, grav: -8, drag: 3.6, streak: 0.042, hot: 5, vz: 2, jitter: 0.08 },
  streakLight: { cell: CELL.streak, size: 0.055, life: 0.22, speed: 10, spread: 1.0, grav: -6, drag: 3, streak: 0.045, hot: 4, vz: 1, jitter: 0.05 },
  streakBlock: { cell: CELL.streak, size: 0.045, life: 0.26, speed: 9, spread: 2.0, grav: -9, drag: 2.5, streak: 0.045, hot: 4, vz: 1, jitter: 0.1 },
  shower: { cell: CELL.streak, size: 0.045, life: 0.75, speed: 8, spread: 2.6, up: 2, grav: -15, drag: 0.7, streak: 0.035, hot: 5, vz: 2, jitter: 0.1, floor: true },
  star: { cell: CELL.star, size: 1, grow: 1.35, life: 0.14, exact: true, hot: 2, fade: 0.7 },
  flash: { cell: CELL.dot, size: 1, grow: 1.5, life: 0.13, exact: true, hot: 1.5, alpha: 0.8 },
  ring: { cell: CELL.ring, size: 0.45, grow: 4.5, life: 0.26, exact: true, hot: 1.6, fade: 1.4 },
  bigRing: { cell: CELL.ring, size: 0.8, grow: 6, life: 0.36, exact: true, hot: 1.2, alpha: 0.7, fade: 1.8 },
  floorRing: { cell: CELL.ring, size: 1, grow: 6, life: 0.45, exact: true, hot: 2.4, flat: true, fade: 1.2 },
  lines: { cell: CELL.lines, size: 1.5, grow: 2.0, life: 0.17, exact: true, hot: 1.5, alpha: 0.75 },
  shield: { cell: CELL.shield, size: 0.82, grow: 1.2, life: 0.24, exact: true, hot: 2, fade: 0.8 },
  flare: { cell: CELL.flare, size: 2.2, grow: 0.7, life: 0.2, exact: true, hot: 3 },
  mote: { cell: CELL.dot, size: 0.11, grow: 0.3, life: 0.6, speed: 3, drag: 2, hot: 3.5, vz: 1.5, jitter: 0.15 },
  rise: { cell: CELL.dot, size: 0.1, grow: 0.3, life: 0.9, speed: 1.2, up: 3.2, drag: 0.8, hot: 3.5, vz: 0.8, jitter: 0.5 },
  tail: { cell: CELL.dot, size: 0.22, grow: 0.15, life: 0.26, hot: 2.4, jitter: 0.03, drag: 0 },
  dust: { cell: CELL.smoke, size: 0.5, grow: 3.0, life: 0.75, speed: 2.4, spread: 2.6, up: 0.45, drag: 3.2, alpha: 0.42, spin: 1.2, jitter: 0.12, vz: 1.0, fade: 0.9 },
  dustBig: { cell: CELL.smoke, size: 0.95, grow: 3.0, life: 1.25, speed: 5, spread: 2.9, up: 0.7, drag: 3.4, alpha: 0.5, spin: 1, jitter: 0.25, vz: 2, fade: 0.8 },
  trailDust: { cell: CELL.smoke, size: 0.55, grow: 2.2, life: 0.8, speed: 0.4, up: 0.8, drag: 1.5, alpha: 0.36, spin: 1.5, jitter: 0.25 },
  fire: { cell: CELL.fire, size: 0.9, grow: 1.7, life: 0.38, speed: 3.2, up: 1.2, drag: 3, alpha: 0.9, spin: 3, jitter: 0.25, hot: 3, vz: 1 },
  black: { cell: CELL.smoke, size: 0.9, grow: 2.9, life: 1.35, speed: 1.6, up: 1.7, drag: 1.3, alpha: 0.55, spin: 1, jitter: 0.3, vz: 0.8 },
  rocketSmoke: { cell: CELL.smoke, size: 0.24, grow: 3.0, life: 0.75, speed: 0.3, drag: 1, alpha: 0.4, spin: 1, jitter: 0.04 },
  exhaust: { cell: CELL.dot, size: 0.16, grow: 0.3, life: 0.3, speed: 3.5, spread: 0.6, hot: 3, jitter: 0.07, drag: 1 },
  spit: { cell: CELL.streak, size: 0.04, life: 0.4, speed: 8, spread: 2.4, grav: -14, drag: 0.8, streak: 0.045, hot: 6, vz: 2, jitter: 0.05, floor: true },
  crack: { cell: CELL.crack, size: 1, life: 6, exact: true, flat: true, alpha: 0.9, fade: 0.35 },
  hotCrack: { cell: CELL.crack, size: 1, grow: 1, life: 1.1, exact: true, flat: true, hot: 3, fade: 1.6 },
  scorch: { cell: CELL.scorch, size: 1, life: 5, exact: true, flat: true, alpha: 0.75, fade: 0.4 },
  scorchHot: { cell: CELL.dot, size: 0.5, life: 0.9, exact: true, flat: true, hot: 2.5, fade: 1.4 },
} satisfies Record<string, Style>;

// ---------------------------------------------------------------- shapes

function merge(list: THREE.BufferGeometry[], colours?: number[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], mask: number[] = [];
  list.forEach((g0, k) => {
    const g = g0.index ? g0.toNonIndexed() : g0, P = g.getAttribute('position');
    g.computeVertexNormals();
    const N = g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); mask.push(colours?.[k] ?? 0); }
    g.dispose(); g0.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('mask', new THREE.Float32BufferAttribute(mask, 1));
  return out;
}

/** A lumpy rock: a sphere pushed in and out by a few random planes, so it has real facets. */
function rock(detail: number, seed: number, rough = 0.32, jag = 0.12, squash = new THREE.Vector3(1, 1, 1)): THREE.BufferGeometry {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(1, detail), P = g.getAttribute('position'), v = new THREE.Vector3();
  const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.62 + r() * rough }));
  const h = (a: number) => { const s = Math.sin(a) * 43758.5; return s - Math.floor(s); };
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const q = Math.round(v.x * 50) * 1.7 + Math.round(v.y * 50) * 3.1 + Math.round(v.z * 50) * 5.3 + seed; v.x += (h(q) - 0.5) * jag; v.y += (h(q + 9) - 0.5) * jag; v.z += (h(q + 17) - 0.5) * jag; v.multiply(squash); for (const c of cuts) { const k = v.dot(c.n); if (k > c.d) v.addScaledVector(c.n, c.d - k); } P.setXYZ(i, v.x, v.y, v.z); }
  return merge([g]);
}

function spikeGeo(): THREE.BufferGeometry {
  const r = rng(14), list: THREE.BufferGeometry[] = [];
  const shard = (x: number, z: number, R: number, h: number, lean: number, turn: number) => {
    const g = new THREE.CylinderGeometry(0.015, R, h, 6, 4), P = g.getAttribute('position');
    for (let i = 0; i < P.count; i++) { const y = P.getY(i) / h + 0.5, a = Math.round(Math.atan2(P.getZ(i), P.getX(i)) * 3), j = Math.sin(a * 12.9 + Math.round(y * 4) * 7.7) * 0.16 * (1 - y) + 1; P.setX(i, P.getX(i) * j); P.setZ(i, P.getZ(i) * j); }
    list.push(g.translate(0, h / 2, 0).rotateZ(lean).rotateY(turn).translate(x, 0, z));
  };
  shard(0, 0, 0.3, 1, 0.05, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + r(); shard(Math.cos(a) * 0.2, Math.sin(a) * 0.16, 0.13 + r() * 0.07, 0.3 + r() * 0.38, -0.25 - r() * 0.3, -a); }
  return merge(list);
}

/** Pointing along +x. mask 1 = the glowing edge. */
function daggerGeo(): THREE.BufferGeometry {
  const blade = new THREE.ConeGeometry(0.065, 0.42, 4).scale(1, 1, 0.3).rotateZ(DOWN).translate(0.24, 0, 0);
  const edge = new THREE.ConeGeometry(0.095, 0.5, 4).scale(1, 1, 0.12).rotateZ(DOWN).translate(0.24, 0, 0);
  return merge([blade, edge, new THREE.BoxGeometry(0.04, 0.2, 0.05), new THREE.CylinderGeometry(0.022, 0.026, 0.2, 6).rotateZ(UP).translate(-0.11, 0, 0), new THREE.SphereGeometry(0.035, 6, 5).translate(-0.22, 0, 0)], [0.25, 1, 0, 0, 0.6]);
}
function rocketGeo(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.075, 0.075, 0.36, 10).rotateZ(DOWN), new THREE.ConeGeometry(0.075, 0.17, 10).rotateZ(DOWN).translate(0.265, 0, 0), new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10).rotateZ(DOWN).translate(0.1, 0, 0), new THREE.CylinderGeometry(0.075, 0.05, 0.06, 10).rotateZ(UP).translate(-0.2, 0, 0)], m = [0, 0.7, 1, 0.2];
  for (let i = 0; i < 4; i++) { list.push(new THREE.BoxGeometry(0.14, 0.13, 0.014).translate(-0.13, 0.11, 0).rotateX(i * UP + 0.4)); m.push(0.25); }
  return merge(list, m);
}
/** A drone tile: a dark hexagonal plate with a glowing rim, four little rotors and a lens. Faces +z. */
function tileGeo(): THREE.BufferGeometry {
  const hex = (R: number, h: number, z: number) => new THREE.CylinderGeometry(R, R, h, 6).rotateX(UP).translate(0, 0, z);
  return merge([hex(1, 0.16, -0.03), hex(0.84, 0.2, 0), new THREE.TorusGeometry(0.44, 0.05, 3, 6).translate(0, 0, 0.12), new THREE.SphereGeometry(0.2, 6, 4).translate(0, 0, 0.1),
    ...[0, 1, 2].map((i) => new THREE.BoxGeometry(0.3, 0.07, 0.05).translate(0.62, 0, 0.12).rotateZ(i * 2.094 + 0.52))], [1, 0, 0.55, 1.3, 0.35, 0.35, 0.35]);
}
/** The tether's tip: three hooked prongs of light around a hexagon. Points along +x. */
function hookGeo(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.09, 0.06, 0.1, 6).rotateZ(DOWN)];
  for (let i = 0; i < 3; i++) { const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(0.17, 0.24, 0), new THREE.Vector3(0.27, 0.05, 0)); list.push(new THREE.TubeGeometry(c, 6, 0.022, 4).rotateX(i * 2.094)); }
  return merge(list, [0.6, 1, 1, 1]);
}

/** Instanced solids lit by a simple built-in light, so they sit in the dark stages; `mask` parts glow in the owner's colour. */
class Solids {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private c = new THREE.Color();
  constructor(bin: Bin, u: StageUniforms, geo: THREE.BufferGeometry, readonly cap: number, body: string, glow: number, seams = false) {
    const mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uBody: { value: new THREE.Color(body) }, uGlow: { value: glow } },
      vertexShader: `attribute float mask; varying vec3 vN, vP, vC; varying float vM; varying vec3 vW;
        void main() { vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; vP = position; vM = mask; vC = instanceColor; vN = normalize(mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uBody; uniform float uGlow; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; varying vec3 vN, vP, vC, vW; varying float vM;
        void main() {
          vec3 N = normalize(vN); float t = texture2D(uNoise, (vP.xy + vP.z * vec2(0.6, 0.8)) * 0.4).r;
          vec3 l = vec3(0.34, 0.36, 0.44) + vec3(1.0, 0.95, 0.85) * max(0.0, dot(N, normalize(vec3(-0.3, 0.8, 0.55)))) * 0.9 + vec3(0.5, 0.6, 0.9) * pow(1.0 - abs(dot(N, normalize(cameraPosition - vW))), 3.0) * 0.6;
          for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 d = uFxPos[i].xyz - vW; l += uFxCol[i] * max(0.0, dot(N, normalize(d))) * 0.8 / (dot(d, d) + 0.8); }
          vec3 c = uBody * l * (0.35 + 1.3 * t);
          c = mix(c, vC * uGlow, min(1.0, vM)) + vC * uGlow * max(0.0, vM - 1.0);
          ${seams ? 'vec2 w = vP.xy * 0.33 + vP.z * 0.21; float s = abs(texture2D(uNoise, w * 0.5 + t * 0.01).r - 0.585); c += vC * smoothstep(0.02, 0.0, s) * uGlow * smoothstep(1.1, 0.0, vP.y);' : ''}
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.InstancedMesh(bin.add(geo), mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.set('#fff'));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  put(m: THREE.Matrix4, col: THREE.Color, k = 1) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n++, this.c.copy(col).multiplyScalar(k));
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
    this.n = 0;
  }
}

// ---------------------------------------------------------------- ribbons (beam, tether)

/** A straight band of light between two points, painted by a shader. style 0 = beam, 1 = tether. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(bin: Bin, u: StageUniforms, geo: THREE.BufferGeometry, col: THREE.Color) {
    this.mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uC: { value: col.clone() }, uL: { value: 1 }, uW: { value: 0.5 }, uA: { value: 1 }, uStyle: { value: 0 }, uShake: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'uniform float uL, uW; varying vec2 vQ; void main() { vQ = vec2(mix(-uW, uL + uW, position.x + 0.5), position.y * 2.0 * uW); gl_Position = projectionMatrix * modelViewMatrix * vec4(vQ, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC; uniform float uL, uW, uA, uStyle, uShake, uTime; varying vec2 vQ;
        void main() {
          vec2 q = vQ; vec3 c;
          float along = max(0.0, max(-q.x, q.x - uL));
          if (uStyle < 0.5) {
            float n = texture2D(uNoise, vec2(q.x * 0.22 - uTime * 5.0, q.y * 0.45)).r, m = texture2D(uNoise, vec2(q.x * 0.55 - uTime * 8.5, q.y * 0.9 + 0.37)).r;
            float open = 0.24 + 0.76 * smoothstep(0.0, 1.1, q.x), r = length(vec2(along, q.y / open)) / uW;
            float fl = 0.9 + 0.1 * sin(uTime * 83.0) * sin(uTime * 37.0);
            r += (n - 0.5) * 0.16 * smoothstep(0.05, 0.4, r);
            float core = smoothstep(0.17, 0.05, r + (m - 0.5) * 0.05), sheath = smoothstep(0.4, 0.2, r) * (0.35 + 1.0 * m), glow = exp(-r * r * 6.5) * (1.0 - smoothstep(0.7, 1.0, r));
            float wisps = smoothstep(0.62, 0.8, m + n * 0.35) * smoothstep(0.7, 0.3, r);
            c = (vec3(1.0, 0.93, 0.8) * core * 4.0 + uC * uC * sheath * 2.2 + uC * uC * glow * 0.5 + uC * uC * wisps * 2.2) * fl;
          } else {
            q.y -= sin(q.x * 5.0 - uTime * 60.0) * uShake * smoothstep(0.0, 0.5, q.x) * smoothstep(uL, uL - 0.5, q.x);
            float r = length(vec2(along, q.y)) / uW, k = fract(q.x * 2.6 + uTime * 7.0), hx = fract(q.x * 6.0 + uTime * 2.0) - 0.5;
            float w = 0.075 + 0.03 * smoothstep(0.3, 0.0, abs(k - 0.5));
            float line = smoothstep(w, w * 0.4, r), braid = smoothstep(0.05, 0.02, abs(abs(q.y / uW) - 0.17 * (0.6 + 0.4 * cos(hx * 6.283)))), pulse = exp(-pow((k - 0.5) * 7.0, 2.0)) * smoothstep(0.3, 0.05, r);
            c = vec3(1.0, 0.92, 0.98) * line * 3.6 + uC * (braid * 2.6 + pulse * 3.5 + exp(-r * r * 9.0) * 0.55 * (1.0 - smoothstep(0.8, 1.0, r)));
          }
          gl_FragColor = vec4(c * uA, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }
  set(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, alpha: number, style: number, shake = 0) {
    const u = this.mat.uniforms, L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 0.02 || alpha < 0.01) return;
    u.uL.value = L; u.uW.value = width; u.uA.value = alpha; u.uStyle.value = style; u.uShake.value = shake;
    this.mesh.position.set(x0, y0, (z0 + z1) / 2);
    this.mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    this.mesh.visible = true;
  }
}

// ---------------------------------------------------------------- swing trails

/** A ribbon between two moving points (hand and blade tip, knee and toe) over the last frames. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private n = 14;
  private pts = new Float32Array(this.n * 6);
  private on = new Float32Array(this.n);
  private pos = new THREE.BufferAttribute(new Float32Array(this.n * 6), 3);
  private col = new THREE.BufferAttribute(new Float32Array(this.n * 6), 3);
  private live = false;

  constructor(bin: Bin, private color: THREE.Color) {
    const n = this.n, geo = bin.add(new THREE.BufferGeometry());
    this.pos.setUsage(THREE.DynamicDrawUsage); this.col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos); geo.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, bin.add(new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }

  /** Push this frame's ends. `strength` 0 lets the trail fade out. */
  push(base: THREE.Vector3, tip: THREE.Vector3, strength: number) {
    const n = this.n, p = this.pts;
    if (!this.live && strength <= 0) return;
    p.copyWithin(6, 0, (n - 1) * 6); this.on.copyWithin(1, 0, n - 1);
    p[0] = base.x; p[1] = base.y; p[2] = base.z + 0.05; p[3] = tip.x; p[4] = tip.y; p[5] = tip.z + 0.05;
    this.on[0] = strength;
    // Start collapsed at the current position rather than from old samples.
    if (!this.live) for (let i = 1; i < n; i++) { p.copyWithin(i * 6, 0, 6); this.on[i] = 0; }
    let any = false;
    const pa = this.pos.array as Float32Array, ca = this.col.array as Float32Array, c = this.color;
    pa.set(p);
    for (let i = 0; i < n; i++) {
      const q = 1 - i / (n - 1), k = this.on[i] * q * q;
      if (this.on[i] > 0) any = true;
      const kb = k * 0.15, kt = k * 3, w = k * k * 0.8, o = i * 6;
      ca[o] = c.r * kb; ca[o + 1] = c.g * kb; ca[o + 2] = c.b * kb;
      ca[o + 3] = c.r * kt + w; ca[o + 4] = c.g * kt + w; ca[o + 5] = c.b * kt + w;
    }
    this.live = any; this.mesh.visible = any;
    this.pos.needsUpdate = true; this.col.needsUpdate = true;
  }
  clear() { this.on.fill(0); this.live = false; this.mesh.visible = false; }
}

// ---------------------------------------------------------------- the lot

/** What we remember about a projectile between frames. Slots are reused. */
interface Slot { id: number; kind: ProjectileKind; owner: number; x: number; y: number; vx: number; vy: number; size: number; age: number; seen: boolean; grav: number; done: boolean; seed: number }
interface Glow { x: number; y: number; z: number; r: number; k: number; life: number; max: number; c: THREE.Color }
interface Chunk { life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; s: number; rx: number; ry: number; w: number; c: THREE.Color }

const TILES = 46;

export class Fx {
  readonly glow: Sprites;
  readonly soft: Sprites;
  readonly decals: Sprites;
  readonly group = new THREE.Group();
  /** The strongest effect light this frame, for the one real lamp that lights the heroes. */
  readonly best = { x: 0, y: 0, z: 0, k: 0, c: new THREE.Color() };
  private bin = new Bin();
  private low: boolean;
  private many: number;
  private slots: Slot[] = [];
  private lights: Glow[] = [];
  private chunks: Chunk[] = [];
  private nextChunk = 0;
  private rocks: Solids; private boulders: Solids; private spikes: Solids; private knives: Solids; private rockets: Solids; private tiles: Solids; private hooks: Solids;
  private solids: Solids[];
  private ribbons: Ribbon[] = [];
  private beamT = [0, 0]; private beam = [new Float32Array(5), new Float32Array(5)];
  private seeds = new Float32Array(TILES * 4);
  // Crown Art backdrop and the white K.O. flash.
  private back: THREE.Mesh; private backU: Record<string, THREE.IUniform>; private backK = 0; private crownT = 0; private crownWho = 0;
  private white: THREE.Mesh; private whiteK = 0;
  private time = 0;
  // scratch
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Color();
  private readonly W = new THREE.Color(1, 1, 1); private readonly dark = new THREE.Color('#0a080a'); private readonly stone = new THREE.Color('#6f675e'); private readonly metal = new THREE.Color('#3a4048'); private readonly smoke = new THREE.Color('#2a2628'); private readonly guard = new THREE.Color('#8fdcff'); private readonly flame = new THREE.Color('#ff8a30');

  constructor(core: RenderCore, scene: THREE.Scene, camera: THREE.PerspectiveCamera, private u: StageUniforms, private glowC: [THREE.Color, THREE.Color], private dust: THREE.Color, private at: AnchorFn) {
    const b = this.bin, name = core.preset.name;
    this.low = name === 'low';
    this.many = this.low ? 0.5 : name === 'medium' ? 0.8 : 1.15;
    const sheet = new SpriteSheet(b, this.low), n = this.low ? 260 : name === 'medium' ? 560 : 1000;
    this.glow = new Sprites(b, sheet, n, 190, true, 8);
    this.soft = new Sprites(b, sheet, Math.round(n * 0.4), 4, false, 6);
    this.decals = new Sprites(b, sheet, 36, 20, false, 1, true);
    const g = this.group;
    g.add(this.glow.mesh, this.soft.mesh, this.decals.mesh);
    this.rocks = new Solids(b, u, rock(1, 3, 0.25, 0.5, new THREE.Vector3(1.25, 0.7, 0.9)), this.low ? 40 : 90, '#ffffff', 0);
    // Chunks take their own colour as the body colour: a glow of 1 on a mask of 0 does nothing, so tint in the shader.
    (this.rocks.mesh.material as THREE.ShaderMaterial).fragmentShader = (this.rocks.mesh.material as THREE.ShaderMaterial).fragmentShader.replace('uBody * l', 'vC * l');
    this.boulders = new Solids(b, u, rock(3, 7, 0.26), 5, '#5e534a', 2.4, true);
    this.spikes = new Solids(b, u, spikeGeo(), 14, '#4e453e', 1.5, true);
    this.knives = new Solids(b, u, daggerGeo(), 8, '#b8c4cc', 2.4);
    this.rockets = new Solids(b, u, rocketGeo(), 10, '#5a626c', 2);
    this.tiles = new Solids(b, u, tileGeo(), TILES * 2 + 20, '#2b2e38', 2.6);
    this.hooks = new Solids(b, u, hookGeo(), 2, '#ffffff', 3.4);
    this.solids = [this.rocks, this.boulders, this.spikes, this.knives, this.rockets, this.tiles, this.hooks];
    for (const s of this.solids) g.add(s.mesh);
    const plane = b.add(new THREE.PlaneGeometry(1, 1));
    for (const c of glowC) { const r = new Ribbon(b, u, plane, c); this.ribbons.push(r); g.add(r.mesh); }
    for (let i = 0; i < 40; i++) this.slots.push({ id: -1, kind: 'knife', owner: 0, x: 0, y: 0, vx: 0, vy: 0, size: 0, age: 0, seen: false, grav: 0, done: false, seed: 0 });
    for (let i = 0; i < 8; i++) this.lights.push({ x: 0, y: 0, z: 0, r: 1, k: 0, life: 0, max: 1, c: new THREE.Color() });
    for (let i = 0; i < this.rocks.cap; i++) this.chunks.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, rx: 0, ry: 0, w: 0, c: new THREE.Color() });
    const r = rng(40); for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = r();

    // Streaks of light racing behind the heroes during a Crown Art.
    this.backU = { ...u, uC: { value: new THREE.Color() }, uK: { value: 0 }, uO: { value: new THREE.Vector2() } };
    this.back = new THREE.Mesh(b.add(new THREE.PlaneGeometry(60, 34)), b.add(new THREE.ShaderMaterial({
      uniforms: this.backU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC; uniform float uK, uTime; uniform vec2 uO; varying vec2 vP;
        void main() {
          vec2 d = vP - uO; float r = length(d), a = atan(d.y, d.x) / 6.2832;
          float n = texture2D(uNoise, vec2(a * 3.0 + 0.5, r * 0.012 - uTime * 0.9)).r, m = texture2D(uNoise, vec2(a * 7.0, r * 0.02 - uTime * 1.6 + 0.3)).r;
          float ray = smoothstep(0.5, 0.74, n) + smoothstep(0.55, 0.72, m) * 0.7;
          vec3 c = uC * uC * (ray * ray * smoothstep(0.8, 5.0, r) * 0.6 + exp(-r * 0.9) * 0.55);
          gl_FragColor = vec4(c * uK, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.back.position.set(0, 6, -2.4); this.back.renderOrder = 3; this.back.frustumCulled = false; this.back.visible = false;
    g.add(this.back);
    this.white = new THREE.Mesh(plane, b.add(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    this.white.position.z = -0.3; this.white.scale.set(3, 3, 1); this.white.renderOrder = 999; this.white.frustumCulled = false; this.white.visible = false;
    camera.add(this.white);
    scene.add(g);
  }

  private count(n: number) { return Math.max(1, Math.round(n * this.many)); }

  // ---------------------------------------------------------- building blocks

  /** A light that shines on set, floor and heroes for a moment. */
  light(x: number, y: number, z: number, c: THREE.Color, k: number, r: number, life: number) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.life <= 0) { best = l; break; } else if (l.life < best.life) best = l;
    best.x = x; best.y = y; best.z = z; best.k = k; best.r = r; best.life = best.max = life; best.c.copy(c);
  }
  private rubble(x: number, y: number, z: number, n: number, c: THREE.Color, speed: number, size: number, dir = UP, spread = 2.2) {
    n = this.count(n);
    for (let i = 0; i < n; i++) {
      const k = this.chunks[this.nextChunk]; this.nextChunk = (this.nextChunk + 1) % this.chunks.length;
      const a = dir + (Math.random() - 0.5) * spread, v = speed * (0.35 + Math.random() * 0.8);
      k.x = x + (Math.random() - 0.5) * 0.5; k.y = Math.max(0.05, y + (Math.random() - 0.5) * 0.4); k.z = z + (Math.random() - 0.5) * 0.4;
      k.vx = Math.cos(a) * v; k.vy = Math.sin(a) * v; k.vz = (Math.random() - 0.62) * speed * 0.5;
      k.s = size * (0.25 + Math.random() * Math.random() * 1.2); k.life = 1.1 + Math.random() * 1.1; k.w = (Math.random() - 0.5) * 22; k.c.copy(c).multiplyScalar(0.7 + Math.random() * 0.6);
    }
  }
  crack(x: number, size: number, glow?: THREE.Color) {
    x = Math.max(-9.3, Math.min(9.3, x));
    this.decals.emit(S.crack, x, 0.012, 0.05, 1, this.dark, 0, size);
    if (glow) this.glow.emit(S.hotCrack, x, 0.02, 0.05, 1, glow, 0, size * 0.95);
  }
  dustPuff(x: number, n: number, k = 1, dir = UP) { this.soft.emit(dir === UP ? S.dust : S.trailDust, x, 0.12, 0.05, this.count(n), this.dust, dir, k); }
  whiteFlash() { this.whiteK = 0.55; }

  // ---------------------------------------------------------- blows

  /** `dir` is the way the attacker faces; `big` for specials and Crown Arts. */
  hit(x: number, y: number, dir: number, heavy: boolean, blocked: boolean, big: boolean, col: THREE.Color) {
    const g = this.glow, a = dir > 0 ? 0 : Math.PI;
    if (blocked) {
      g.emit(S.shield, x - dir * 0.1, y, 0.45, 1, this.guard, 0, heavy ? 1.35 : 1);
      g.emit(S.streakBlock, x, y, 0.4, this.count(heavy ? 16 : 9), this.guard, a + Math.PI, heavy ? 1.2 : 1);
      g.emit(S.flash, x, y, 0.4, 1, this.guard, 0, heavy ? 0.9 : 0.6);
      this.light(x, y, 0.9, this.guard, 1.1, 1.6, 0.18);
      if (heavy) this.dustPuff(x + dir * 0.5, 5, 0.8);
      return;
    }
    const k = big ? 1.6 : heavy ? 1.2 : 0.72, hot = this.c.copy(col).lerp(this.W, 0.35);
    g.emit(S.star, x, y, 0.5, 1, hot, 0, k * (heavy ? 0.85 : 1.1));
    g.emit(S.flash, x, y, 0.45, 1, col, 0, k * (heavy ? 0.75 : 1.1));
    g.emit(heavy ? S.streakHeavy : S.streakLight, x, y, 0.45, this.count(heavy ? (big ? 30 : 20) : 10), hot, a + 0.12 * dir, k);
    if (heavy) {
      g.emit(S.ring, x, y, 0.42, 1, col, 0, k);
      g.emit(S.lines, x, y, 0.4, 1, hot, 0, k);
      g.emit(S.shower, x, y, 0.4, this.count(big ? 18 : 9), col, a + 0.6 * dir, k * 0.8);
      g.emit(S.flare, x, y, 0.5, 1, hot, 0, k * 1.1);
      this.dustPuff(x, 5, 0.9);
      if (big) { g.emit(S.bigRing, x, y, 0.35, 1, col, 0, 1); g.emit(S.floorRing, x, 0.03, 0, 1, col, 0, 0.7); }
      this.light(x, y, 0.8, col, big ? 3 : 2, 2.4, big ? 0.3 : 0.22);
    } else this.light(x, y, 0.8, col, 1.3, 1.6, 0.14);
  }

  /** Slammed against the end of the stage. */
  wallSlam(x: number, y: number, side: number, col: THREE.Color) {
    const Y = Math.max(0.5, y + 0.9), g = this.glow, away = side > 0 ? Math.PI : 0;
    this.soft.emit(S.dustBig, x, Y, 0.2, this.count(12), this.dust, away, 1);
    this.rubble(x, Y, 0, 14, this.stone, 7, 0.13, away - side * -0.3, 2);
    g.emit(S.bigRing, x, Y, 0.3, 1, this.W, 0, 1); g.emit(S.star, x, Y, 0.4, 1, this.W, 0, 1.6); g.emit(S.lines, x, Y, 0.35, 1, col, 0, 1.6);
    g.emit(S.shower, x, Y, 0.3, this.count(20), col, away, 1.1);
    this.light(x - side * 0.6, Y, 1, this.W, 1.8, 2.4, 0.25);
    this.crack(x - side * 0.4, 1.8);
  }
  /** Driven into the floor. */
  floorSlam(x: number, col: THREE.Color, k = 1) {
    this.crack(x, 2.7 * k, col);
    this.soft.emit(S.dustBig, x, 0.15, 0.1, this.count(14 * k), this.dust, UP, 0.9 * k);
    this.rubble(x, 0.1, 0.1, 13 * k, this.stone, 6.5, 0.13, UP, 1.7);
    this.glow.emit(S.floorRing, x, 0.03, 0, 1, this.c.copy(this.dust).lerp(this.W, 0.3), 0, 1.1 * k);
    this.light(x, 0.5, 0.6, col, 1.8 * k, 2.4, 0.25);
  }

  // ---------------------------------------------------------- specials

  /** A hero starts a special: their own opening flourish. */
  special(who: number, id: string, x: number, y: number, facing: number) {
    const g = this.glow, c = this.glowC[who], n = (v: number) => this.count(v), h = this.at(who, 'handR', this.a);
    g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 0.65);
    this.light(x, y + 1.2, 0.9, c, 2, 2.2, 0.3);
    switch (id) {
      case 'ironroot':
        this.crack(x, 1.7, c); this.rubble(x, 0.1, 0.1, 9, this.stone, 4.5, 0.1, UP, 1.2); this.dustPuff(x, 8, 1.1); g.emit(S.rise, x, y + 0.2, 0.1, n(12), c); break;
      case 'zephyra':
        g.emit(S.streakLight, x, y + 1, 0.2, n(16), c, facing > 0 ? 0 : Math.PI, 1); g.emit(S.flare, h.x, h.y, 0.4, 1, c, 0, 0.9); this.dustPuff(x - facing * 0.3, 6, 1); break;
      case 'helia': {
        const e = this.at(who, 'eyes', this.b); g.emit(S.flare, e.x, e.y, e.z + 0.2, 1, c, 0, 1.1); g.emit(S.flash, e.x, e.y, e.z + 0.15, 1, c, 0, 0.8); g.emit(S.rise, x, y + 1, 0, n(14), c); break;
      }
      case 'foldwalker':
        g.emit(S.ring, x, y + 1, 0.2, 1, c, 0, 1.2); g.emit(S.flash, x, y + 1, 0.1, 1, c, 0, 1.6); g.emit(S.mote, x, y + 1, 0.1, n(22), c, 0, 1.2); break;
      case 'tessel':
        g.emit(S.flash, h.x, h.y, h.z + 0.2, 1, c, 0, 1); g.emit(S.streakLight, h.x, h.y, 0.3, n(8), c, facing > 0 ? 0 : Math.PI, 0.8); break;
      case 'ramjack': {
        const k = this.at(who, 'back', this.b); this.soft.emit(S.trailDust, k.x, k.y, k.z, n(9), this.W, UP, 1); g.emit(S.spit, h.x, h.y, h.z + 0.1, n(12), this.flame, UP); break;
      }
    }
  }

  crownArt(who: number, x: number, y: number) {
    const c = this.glowC[who], g = this.glow;
    this.crownT = 1.3; this.crownWho = who;
    g.emit(S.bigRing, x, y + 1.1, 0.3, 1, c, 0, 1.5); g.emit(S.lines, x, y + 1.1, 0.35, 1, this.W, 0, 2.3); g.emit(S.flare, x, y + 1.2, 0.4, 1, c, 0, 2.6);
    g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.4); g.emit(S.rise, x, y + 0.3, 0.1, this.count(45), c, UP, 1.5);
    this.crack(x, 3, c); this.rubble(x, 0.1, 0.2, 10, this.stone, 5, 0.09, UP, 1); this.dustPuff(x, 10, 1.4);
    this.light(x, y + 1.4, 1.2, c, 3.5, 3, 0.6);
  }
  /** Keep the stage dark while the art is still going on. */
  holdCrown() { this.crownT = Math.max(this.crownT, 0.3); }

  /** Projectile created. */
  launch(owner: number, kind: ProjectileKind, x: number, y: number, facing: number) {
    const c = this.glowC[owner], g = this.glow, a = facing > 0 ? 0 : Math.PI;
    switch (kind) {
      case 'blast': { const h = this.at(owner, 'handR', this.a); g.emit(S.star, h.x + facing * 0.2, h.y, h.z + 0.25, 1, c, 0, 1.4); g.emit(S.ring, h.x + facing * 0.25, h.y, h.z + 0.2, 1, c, 0, 0.75); g.emit(S.streakHeavy, h.x, h.y, h.z + 0.2, this.count(14), c, a, 0.8); this.soft.emit(S.trailDust, h.x, h.y, h.z, this.count(6), this.W, a, 0.8); this.light(h.x, h.y, 0.8, c, 4, 2.4, 0.2); break; }
      case 'rocket': { const h = this.at(owner, 'back', this.a); g.emit(S.flash, h.x, h.y, h.z, 1, this.flame, 0, 1); g.emit(S.exhaust, h.x, h.y, h.z, this.count(8), this.flame, DOWN); this.soft.emit(S.rocketSmoke, h.x, h.y, h.z, this.count(8), this.W, UP, 1.6); this.light(h.x, h.y, 0.4, this.flame, 2.5, 2, 0.2); break; }
      case 'knife': g.emit(S.flare, x, y, 0.3, 1, c, 0, 0.7); g.emit(S.streakLight, x, y, 0.2, this.count(7), c, a, 0.8); break;
      case 'beam': { const h = this.at(owner, 'eyes', this.a); g.emit(S.star, h.x, h.y, h.z + 0.2, 1, c, 0, 0.75); g.emit(S.ring, h.x, h.y, h.z + 0.1, 1, c, 0, 0.5); break; }
      case 'spike': this.rubble(x, 0.1, 0, 7, this.stone, 6, 0.12, UP, 1.1); this.dustPuff(x, 7, 1.2); this.crack(x, 1.6, c); this.light(x, 0.5, 0.6, c, 1.6, 1.8, 0.25); break;
      case 'tether': { const h = this.at(owner, 'handR', this.a); g.emit(S.flash, h.x, h.y, h.z + 0.2, 1, c, 0, 0.9); g.emit(S.streakLight, h.x, h.y, h.z + 0.2, this.count(8), c, a, 0.8); break; }
      case 'swarm': case 'hive': g.emit(S.mote, x, y, 0.2, this.count(kind === 'hive' ? 26 : 12), c, 0, 1); g.emit(S.ring, x, y, 0.2, 1, c, 0, kind === 'hive' ? 1.6 : 0.8); break;
      default: break;
    }
  }

  /** A projectile broke on the floor or the wall. Returns how hard the camera should shake. */
  impact(kind: ProjectileKind, x: number, y: number): number {
    // The nearest live one of that kind is the one that broke; no second burst when it goes.
    let s: Slot | null = null, best = 9;
    for (const v of this.slots) if (v.id >= 0 && v.kind === kind && !v.done) { const d = Math.abs(v.x - x) + Math.abs(v.y - y) * 0.3; if (d < best) { best = d; s = v; } }
    if (s) s.done = true;
    const c = this.glowC[s?.owner ?? 0];
    return this.burst(kind, x, y, c, s?.vx ?? 0);
  }

  private burst(kind: ProjectileKind, x: number, y: number, c: THREE.Color, vx: number): number {
    const g = this.glow, n = (v: number) => this.count(v);
    switch (kind) {
      case 'boulder':
        this.rubble(x, 0.35, 0.1, 30, this.stone, 8, 0.2, UP, 2.4); this.soft.emit(S.dustBig, x, 0.2, 0.1, n(20), this.dust, UP, 1.35);
        this.crack(x, 3.6, c); g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.5); g.emit(S.lines, x, 0.5, 0.3, 1, c, 0, 1.7); g.emit(S.flash, x, 0.4, 0.3, 1, c, 0, 2.4); g.emit(S.shower, x, 0.3, 0.3, n(16), c, UP, 1.2);
        this.light(x, 0.8, 0.8, c, 5, 3.2, 0.35); return 0.75;
      case 'rocket':
        g.emit(S.star, x, y + 0.2, 0.4, 1, this.W, 0, 1.9); g.emit(S.flash, x, y + 0.2, 0.3, 1, this.flame, 0, 3.4); g.emit(S.fire, x, y + 0.3, 0.2, n(14), this.flame, UP, 1.15); g.emit(S.fire, x, y + 0.3, 0.3, n(6), c, UP, 0.8);
        g.emit(S.ring, x, y + 0.2, 0.3, 1, c, 0, 1.5); g.emit(S.shower, x, y + 0.2, 0.3, n(20), this.flame, UP, 1.2); this.soft.emit(S.black, x, y + 0.4, -0.1, n(9), this.smoke, UP, 1); this.soft.emit(S.dustBig, x, 0.2, 0.1, n(7), this.dust, UP, 1);
        this.rubble(x, 0.2, 0.1, 10, this.metal, 8, 0.11, UP, 2.2); if (y < 0.8) { this.decals.emit(S.scorch, x, 0.014, 0, 1, this.dark, 0, 2.5); this.crack(x, 2); }
        this.light(x, y + 0.6, 0.8, this.flame, 6, 3.2, 0.35); return 0.5;
      case 'knife':
        g.emit(S.spit, x, y, 0.2, n(14), c, y < 0.3 ? UP : vx > 0 ? Math.PI : 0); g.emit(S.star, x, y, 0.3, 1, c, 0, 0.6); this.rubble(x, Math.max(0.1, y), 0.1, 3, this.metal, 4, 0.05, UP, 2); this.light(x, y, 0.5, c, 1, 1.2, 0.14); return 0.08;
      case 'spike':
        this.rubble(x, 0.6, 0, 12, this.stone, 3.6, 0.17, UP, 2.6); this.soft.emit(S.dust, x, 0.5, 0, n(9), this.dust, UP, 1.3); return 0.12;
      case 'blast':
        g.emit(S.star, x, y, 0.4, 1, c, 0, 1.4); g.emit(S.ring, x, y, 0.4, 1, c, 0, 1.5); g.emit(S.bigRing, x, y, 0.3, 1, c, 0, 0.7); g.emit(S.shower, x, y, 0.3, n(16), c, vx > 0 ? Math.PI : 0, 1); this.soft.emit(S.trailDust, x, y, 0, n(6), this.smoke, UP, 1.2); this.light(x, y, 0.8, c, 4, 2.6, 0.25); return 0.3;
      case 'swarm': case 'hive': g.emit(S.mote, x, y, 0.2, n(kind === 'hive' ? 40 : 14), c, 0, 1.4); this.rubble(x, y, 0, kind === 'hive' ? 10 : 4, this.metal, 4, 0.06, UP, 4); g.emit(S.flash, x, y, 0.3, 1, c, 0, 1.2); return 0.1;
      case 'tether': g.emit(S.mote, x, y, 0.2, n(9), c); return 0;
      default: return 0;
    }
  }

  // ---------------------------------------------------------- projectiles

  projectiles(list: readonly Projectile[], state: DuelState, dt: number) {
    for (const v of this.slots) v.seen = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let v: Slot | null = null, free: Slot | null = null;
      for (const s of this.slots) { if (s.id === p.id && s.kind === p.kind) { v = s; break; } if (s.id < 0 && !free) free = s; }
      if (!v) {
        if (!free) continue;
        v = free; v.id = p.id; v.kind = p.kind; v.owner = p.owner; v.age = 0; v.grav = 0; v.done = false; v.vy = p.vy; v.seed = (p.id * 7.31) % 6.28;
      } else if (dt > 0 && p.vy !== v.vy) v.grav = v.grav * 0.6 + Math.max(0, (v.vy - p.vy) / dt) * 0.4;
      v.seen = true; v.age += dt; v.x = p.x; v.y = p.y; v.vx = p.vx; v.vy = p.vy; v.size = p.size;
      this.draw(v, state, dt);
    }
    for (const v of this.slots) if (v.id >= 0 && !v.seen) {
      if (!v.done && v.kind !== 'beam') this.burst(v.kind, v.x, Math.max(0.05, v.y), this.glowC[v.owner], v.vx);
      v.id = -1;
    }
    // A beam that ended fades in a blink instead of vanishing.
    for (const o of [0, 1]) if (this.beamT[o] > 0) { this.beamT[o] -= dt; const b = this.beam[o]; if (!this.ribbons[o].mesh.visible) this.ribbons[o].set(b[0], b[1], 0.15, b[2], b[3], 0.15, b[4] * Math.max(0.2, this.beamT[o] / 0.12), Math.max(0, this.beamT[o] / 0.12), 0); }
    // A rival being hauled in stays on the line even after the tip is gone.
    for (const o of [0, 1]) { const r = state.fighters[1 - o]; if (r.state === 'pulled' && !this.ribbons[o].mesh.visible) this.line(o, true, r.x, r.y + 1.2, dt); }
  }

  private place(x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx) {
    return this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
  }

  private draw(v: Slot, state: DuelState, dt: number) {
    const c = this.glowC[v.owner], g = this.glow, t = v.age, dir = v.vx < 0 ? -1 : 1, x = v.x, y = v.y;
    switch (v.kind) {
      case 'boulder': {
        const R = 0.62, near = Math.max(0, 1 - y / 9);
        this.decals.put(CELL.blob, x, 0.016, 0, 0.7 + 1.9 * near, (0.7 + 1.9 * near) * 0.7, 0, this.dark, 0.3 + 0.55 * near, 1, true);
        g.put(CELL.marker, x, 0.02, 0, 2.6 - near * 0.9, 1.9 - near * 0.7, this.time * 1.5, c, 0.35 + 0.4 * near, 1.5, true);
        this.boulders.put(this.place(x, Math.max(R * 0.6, y), 0, t * 3 + v.seed, v.seed, t * 2.2, R), c);
        if (y < 14) { this.soft.emit(S.trailDust, x, y + R, -0.05, this.rate(34, dt), this.dust, UP, 1); g.put(CELL.streak, x, y + 1.6, -0.1, 3.4, 1.3, DOWN, c, 0.32); if (Math.random() < dt * 16) this.rubble(x, y + 0.4, 0, 1, this.stone, 1.5, 0.07); }
        break;
      }
      case 'spike': {
        const h = Math.max(0.05, v.size), w = Math.min(1.25, 0.55 + h * 0.42);
        this.spikes.put(this.place(x, -0.04, 0, 0, v.seed, 0, w, h, w), c, Math.max(0.15, 1.3 - t * 3));
        if (t < 0.18) { this.rubble(x, h * 0.7, 0.1, this.rate(60, dt), this.stone, 5, 0.1, UP, 1.6); g.put(CELL.dot, x, 0.15, 0.2, 2.2, 1.2, 0, c, 0.7 * (1 - t / 0.18), 2); }
        break;
      }
      case 'knife': {
        const a = Math.atan2(v.vy, v.vx || dir), sp = -dir * t * 32;
        this.knives.put(this.place(x, y, 0.05, 0, 0, a + sp, 1.35), c);
        g.put(CELL.streak, x - Math.cos(a) * 0.65, y - Math.sin(a) * 0.65, 0, 1.6, 0.34, a, c, 0.85, 2.4); g.put(CELL.ring, x, y, 0.06, 0.72, 0.72, sp, c, 0.3, 1.6); g.put(CELL.dot, x, y, 0, 0.7, 0.7, 0, c, 0.5);
        g.emit(S.tail, x, y, 0, this.rate(45, dt), c, 0, 0.6);
        this.steady(x, y, 0.5, c, 0.7, 1.2);
        break;
      }
      case 'beam': this.drawBeam(v, state, dt); break;
      case 'tether': this.line(v.owner, false, x, y, dt); break;
      case 'swarm': case 'hive': {
        const wall = v.kind === 'hive', n = this.low ? (wall ? 30 : 14) : wall ? TILES : 28, sd = this.seeds, open = Math.min(1, t * 4);
        for (let i = 0; i < n; i++) {
          const a = sd[i * 4] * 6.28, b = sd[i * 4 + 1], q = sd[i * 4 + 2], r = sd[i * 4 + 3];
          let px, py, pz, sz, tilt;
          if (wall) {
            const cols = this.low ? 5 : 6, ci = i % cols, ri = Math.floor(i / cols), rows = Math.ceil(n / cols);
            px = (ci - (cols - 1) / 2) * 0.33 + (ri % 2) * 0.165 + Math.sin(this.time * 6 + a) * 0.035; py = (ri - (rows - 1) / 2) * 0.33 + Math.sin(this.time * 5 + i) * 0.03; pz = Math.sin(this.time * 3 + ci + ri) * 0.12; sz = 0.165 * (0.92 + 0.12 * Math.sin(this.time * 9 + a)); tilt = Math.sin(this.time * 2.5 + ri * 0.7) * 0.35;
          } else {
            const w = this.time * (1.8 + b * 2.2) + a, R = 0.18 + r * 0.42; px = Math.cos(w) * R; py = Math.sin(w * 1.27 + q * 6) * R * 0.75; pz = Math.sin(w + q * 6) * 0.35; sz = 0.085 + b * 0.05; tilt = Math.sin(w * 1.4) * 0.7;
          }
          this.tiles.put(this.place(x + px * open, y + py * open, pz, tilt * 0.6, tilt, wall ? 0.5236 : a + this.time, sz), c, 0.65 + 0.5 * Math.sin(this.time * 11 + a * 3));
          if (!wall && i < 6) g.put(CELL.dot, x + px * open, y + py * open, pz + 0.05, 0.42, 0.42, 0, c, 0.45, 1.5);
        }
        g.put(CELL.dot, x, y, -0.1, wall ? 4 : 1.8, wall ? 4.6 : 1.8, 0, c, wall ? 0.34 : 0.28);
        if (wall) { g.emit(S.tail, x - dir * 0.8, y + (Math.random() - 0.5) * 2.4, 0, this.rate(40, dt), c, 0, 0.7); if (Math.random() < dt * 20) g.put(CELL.bolt, x, y, 0.3, 0.8, 2.6, Math.random() * 3, c, 1, 3); }
        this.steady(x, y, 0.7, c, wall ? 2.4 : 1, wall ? 2.4 : 1.4);
        break;
      }
      case 'blast': {
        const a = Math.atan2(v.vy, v.vx || dir), f = 1 + 0.15 * Math.sin(this.time * 70);
        g.put(CELL.streak, x - Math.cos(a) * 1.0, y - Math.sin(a) * 1.0, 0.1, 2.7, 0.75 * f, a, c, 1, 2.6); g.put(CELL.dot, x, y, 0.12, 1.5 * f, 1.5 * f, 0, c, 0.8, 2); g.put(CELL.dot, x, y, 0.16, 0.52, 0.52, 0, this.W, 1, 5); g.put(CELL.flare, x, y, 0.17, 1.7 * f, 0.9, a + UP, c, 0.8, 2);
        g.emit(S.tail, x - dir * 0.2, y, 0, this.rate(50, dt), c, 0, 1);
        this.steady(x, y, 0.7, c, 2.6, 2);
        break;
      }
      case 'rocket': {
        // For the first moments it slides out of the pack instead of popping up beside it.
        const k = Math.max(0, 1 - t * 9), b = this.at(v.owner, 'back', this.a), X = x + (b.x - x) * k, Y = y + (b.y - y) * k, a = Math.atan2(v.vy, v.vx || 0.01 * dir), cx = Math.cos(a), sy = Math.sin(a);
        this.rockets.put(this.place(X, Y, 0, t * 6, 0, a, 1.15), c);
        g.put(CELL.streak, X - cx * 0.62, Y - sy * 0.62, 0, 1.0 + 0.25 * Math.sin(this.time * 80), 0.36, a + Math.PI, this.flame, 1, 3.4); g.put(CELL.dot, X - cx * 0.3, Y - sy * 0.3, 0.02, 0.85, 0.85, 0, this.flame, 0.7, 1.8);
        this.soft.emit(S.rocketSmoke, X - cx * 0.4, Y - sy * 0.4, -0.05, this.rate(this.low ? 16 : 30, dt), this.c.copy(this.dust).lerp(this.W, 0.35), a + Math.PI, 1);
        // Where it will come down, once it has tipped over (or nearly).
        if (v.grav > 1 || v.vy < -0.5) {
          const G = Math.max(0.01, v.grav), T = v.grav > 1 ? (v.vy + Math.sqrt(Math.max(0, v.vy * v.vy + 2 * G * y))) / G : y / -v.vy, tx = Math.max(-9.4, Math.min(9.4, x + v.vx * T)), s = 1.25 + Math.min(1.6, T) * 0.7;
          if (T < 1.6) g.put(CELL.marker, tx, 0.025, 0.05, s, s * 0.8, this.time * 3, c, 0.9 * (1 - T / 1.7), 2, true);
        }
        this.steady(X, Y, 0.4, this.flame, 0.8, 1.4);
        break;
      }
    }
  }

  /** The showpiece: from her eyes to `size` metres out, or to the rival or the floor, whichever is nearer. */
  private drawBeam(v: Slot, state: DuelState, dt: number) {
    const o = v.owner, c = this.glowC[o], g = this.glow, n = Math.hypot(v.vx, v.vy) || 1, ux = v.vx || v.vy ? v.vx / n : state.fighters[o].facing, uy = v.vy / n, L = Math.max(0.3, v.size);
    const e = this.at(o, 'eyes', this.a);
    // The model can be a frame off or missing: never let the start drift away from where the simulation has it.
    const sx = Math.abs(e.x - v.x) < 0.9 ? e.x : v.x, sy = Math.abs(e.y - v.y) < 0.9 ? e.y : v.y;
    let ex = v.x + ux * L, ey = v.y + uy * L, struck = 0;
    if (ey < 0.03) { const k = (v.y - 0.03) / Math.max(0.01, v.y - ey); ex = v.x + (ex - v.x) * k; ey = 0.03; struck = 2; }
    const r = state.fighters[1 - o], k = Math.abs(ux) > 0.05 ? (r.x - ux * 0.25 - v.x) / (ex - v.x || 1) : -1;
    if (k > 0 && k < 1 && r.state !== 'down') { const yy = v.y + (ey - v.y) * k, tall = r.state === 'crouch' || r.state === 'crouchBlock' ? 1.15 : 1.95; if (yy > r.y - 0.1 && yy < r.y + tall) { ex = r.x - ux * 0.25; ey = yy; struck = 1; } }
    const wide = state.fighters[o].move === 'crownArt' ? 1.75 : 1, w = 0.52 * wide * Math.min(1, 0.35 + v.age * 9) * (1 + 0.05 * Math.sin(this.time * 90)), z = e.z + 0.12;
    this.ribbons[o].set(sx, sy, z, ex, ey, z, w, 1, 0);
    const b = this.beam[o]; b[0] = sx; b[1] = sy; b[2] = ex; b[3] = ey; b[4] = w; this.beamT[o] = 0.12;
    // Both eyes burn.
    g.put(CELL.dot, sx, sy, z + 0.1, 0.5 * wide, 0.5 * wide, 0, c, 0.45, 1.3); g.put(CELL.dot, sx, sy, z + 0.12, 0.2, 0.13, 0, this.W, 1, 4); g.put(CELL.flare, sx, sy, z + 0.12, 1.6 * wide, 0.5 * wide, Math.sin(this.time * 31) * 0.08, c, 0.45, 1.5);
    const fl = 0.85 + 0.15 * Math.sin(this.time * 71);
    if (struck || Math.abs(ex) > 9) {
      const back = Math.atan2(-uy, -ux);
      g.put(CELL.star, ex, ey, z + 0.2, 1.35 * wide * fl, 1.35 * wide * fl, this.time * 23, c, 0.8, 1.8); g.put(CELL.dot, ex, ey, z + 0.18, 1.9 * wide, 1.9 * wide, 0, c, 0.45, 1.3); g.put(CELL.dot, ex, ey, z + 0.22, 0.5 * wide, 0.5 * wide, 0, this.W, 1, 3.5); g.put(CELL.lines, ex, ey, z + 0.15, 2.0 * wide, 2.0 * wide, this.time * 17, c, 0.3, 1.5);
      g.emit(S.spit, ex, Math.max(0.05, ey), z + 0.1, this.rate(110 * this.many, dt), this.c.copy(c).lerp(this.W, 0.3), back, 1.15); g.emit(S.mote, ex, ey, z, this.rate(40 * this.many, dt), c, back, 0.8);
      this.soft.emit(S.trailDust, ex, Math.max(0.1, ey), 0, this.rate(16, dt), this.smoke, UP, 0.9);
      if (struck === 2) { this.decals.emit(S.scorch, ex, 0.013, 0.02, this.rate(26, dt), this.dark, 0, 0.75 * wide); g.emit(S.scorchHot, ex, 0.02, 0.02, this.rate(40, dt), c, 0, 1.1 * wide); if (Math.random() < dt * 14) this.rubble(ex, 0.05, 0.1, 2, this.stone, 4.5, 0.06, UP, 1.6); }
    } else g.put(CELL.dot, ex, ey, z, 1.3 * wide, 1.3 * wide, 0, c, 0.6);
    // Sparks shed along the way.
    const q = Math.random(); g.emit(S.mote, sx + (ex - sx) * q, sy + (ey - sy) * q, z, this.rate(36 * this.many, dt), c, UP, 0.55);
    this.steady(ex, Math.max(0.5, ey), 0.9, c, 2.6 * fl, 2.4); this.steady((sx + ex) / 2, (sy + ey) / 2, 0.9, c, 1.7 * fl, 2.8); this.steady(sx + ux * 0.6, sy, 0.8, c, 1.5 * fl, 1.5);
  }

  /** Tessel's line, from her wrist to the hook, or to the rival's chest while she hauls them in. */
  private line(o: number, pulling: boolean, x: number, y: number, dt: number) {
    const c = this.glowC[o], g = this.glow, h = this.at(o, 'handR', this.a);
    pulling ||= this.rivalPulled[o];
    if (pulling) { const r = this.at(1 - o, 'chest', this.b); x = r.x; y = r.y; }
    const a = Math.atan2(y - h.y, x - h.x), z = h.z + 0.08;
    this.ribbons[o].set(h.x, h.y, z, x, y, z, 0.3, 1, 1, pulling ? 0.035 : 0.012);
    this.hooks.put(this.place(x - Math.cos(a) * 0.12, y - Math.sin(a) * 0.12, z, this.time * (pulling ? 0 : 14), 0, a, pulling ? 1.5 : 1.25), c);
    g.put(CELL.hex, h.x, h.y, z + 0.05, 0.42, 0.42, this.time * 5, c, 0.9, 1.8); g.put(CELL.dot, h.x, h.y, z, 0.9, 0.9, 0, c, 0.6, 1.5);
    g.put(CELL.dot, x, y, z + 0.05, 1.0, 1.0, 0, c, 0.5, 1.3);
    if (pulling) { g.put(CELL.hex, x, y, z + 0.25, 0.72, 0.72, -this.time * 3, c, 0.5, 1.2); g.put(CELL.ring, x, y, z + 0.1, 1.3, 1.3, 0, c, 0.3); g.emit(S.streakLight, x, y, z, this.rate(40, dt), c, a, 0.7); this.dustPuffRate(x, a, dt); }
    this.steady(x, y, 0.6, c, 1.1, 1.6);
  }
  private rivalPulled = [false, false];
  private dustPuffRate(x: number, a: number, dt: number) { this.soft.emit(S.dust, x, 0.1, 0, this.rate(18, dt), this.dust, a, 0.7); }

  /** Exhaust and glow under a hero who hangs in the air. */
  hover(who: number, dt: number) {
    const c = this.glowC[who], g = this.glow;
    for (const n of ['footL', 'footR'] as const) { const f = this.at(who, n, this.a); g.put(CELL.streak, f.x, f.y - 0.38, f.z, 0.85, 0.34, UP, c, 0.6, 1.8); g.emit(S.exhaust, f.x, f.y - 0.05, f.z, this.rate(16 * this.many, dt), c, DOWN); }
    const f = this.at(who, 'footL', this.a);
    g.put(CELL.dot, f.x, Math.max(0.1, f.y - 0.1), 0, 2.4, 1.1, 0, c, 0.4); g.put(CELL.ring, f.x, 0.02, 0, 1.6, 1.2, 0, c, 0.35 * Math.exp(-f.y * 0.4), 1.4, true);
    this.steady(f.x, f.y - 0.3, 0.4, c, 1.1, 1.9);
  }
  /** Fast travel (dash, charge, dive): a rush of streaks behind the hero. */
  rush(who: number, vx: number, dt: number) {
    const p = this.at(who, 'chest', this.a);
    this.glow.emit(S.streakLight, p.x - Math.sign(vx) * 0.3, p.y - 0.2 + (Math.random() - 0.5) * 1.1, p.z - 0.2, this.rate(26 * this.many, dt), this.glowC[who], vx > 0 ? Math.PI : 0, 0.55);
    if (p.y < 2) this.soft.emit(S.dust, p.x - Math.sign(vx) * 0.3, 0.1, 0, this.rate(14 * this.many, dt), this.dust, vx > 0 ? Math.PI : 0, 0.75);
  }

  /** So many this frame, for something that happens `n` times a second. */
  private rate(n: number, dt: number) { const v = n * dt, k = Math.floor(v); return k + (Math.random() < v - k ? 1 : 0); }
  /** A light for this frame only. */
  private steady(x: number, y: number, z: number, c: THREE.Color, k: number, r: number) { this.light(x, y, z, c, k, r, 1e-3); }

  // ---------------------------------------------------------- frame

  begin(dt: number, state: DuelState) {
    this.time += dt;
    this.glow.begin(dt); this.soft.begin(dt); this.decals.begin(dt);
    for (const r of this.ribbons) r.mesh.visible = false;
    for (const o of [0, 1]) this.rivalPulled[o] = state.fighters[1 - o].state === 'pulled';
    for (const l of this.lights) if (l.life > 0) l.life -= dt;
    for (const k of this.chunks) {
      if (k.life <= 0) continue;
      k.life -= dt; k.vy -= 20 * dt; k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.rx += k.w * dt; k.ry += k.w * 0.7 * dt;
      const f = k.s * 0.5; if (k.y < f) { k.y = f; if (k.vy < -1.5) { k.vy *= -0.32; k.w *= 0.5; } else { k.vy = 0; k.w = 0; } k.vx *= 0.6; k.vz *= 0.6; }
      this.rocks.put(this.place(k.x, k.y, k.z, k.rx, k.ry, 0, k.s * Math.min(1, k.life * 3)), k.c);
    }
  }

  /** Crown Art darkness, then hand everything to the graphics chip. Returns the stage brightness (1 = normal). */
  end(dt: number, camX: number): void {
    this.crownT = Math.max(0, this.crownT - dt);
    const on = this.crownT > 0.6 ? 1 : this.crownT > 0 ? 0.62 : 0;
    this.backK += (on - this.backK) * Math.min(1, dt * (on > this.backK ? 14 : 5));
    this.u.uDim.value = 1 - 0.8 * this.backK;
    this.back.visible = this.backK > 0.02;
    if (this.back.visible) {
      const p = this.at(this.crownWho, 'chest', this.a), c = this.glowC[this.crownWho];
      this.back.position.x = camX; (this.backU.uC.value as THREE.Color).copy(c); this.backU.uK.value = this.backK; (this.backU.uO.value as THREE.Vector2).set(p.x, p.y);
      this.glow.put(CELL.dot, p.x, p.y, -0.6, 4.0, 4.6, 0, c, 0.3 * this.backK, 1.1); this.glow.emit(S.rise, p.x, 0.2, 0, this.rate(45 * this.many * on, dt), c, UP, 1.1);
      this.steady(p.x, p.y + 0.3, 1.5, c, 1.7 * this.backK, 2.2);
    }
    this.whiteK = Math.max(0, this.whiteK - dt * 6);
    this.white.visible = this.whiteK > 0.01;
    ((this.white.material) as THREE.MeshBasicMaterial).opacity = this.whiteK * this.whiteK;

    // The three strongest lights go to the stage; the strongest also lights the heroes.
    const P = this.u.uFxPos.value, C = this.u.uFxCol.value, b = this.best;
    b.k = 0;
    for (let i = 0; i < FX_LIGHTS; i++) {
      let top: Glow | null = null, tk = 0.02;
      for (const l of this.lights) if (l.life > 0 && l.k > 0) { const k = l.k * (l.max < 0.01 ? 1 : l.life / l.max); if (k > tk) { tk = k; top = l; } }
      if (!top) { C[i].setRGB(0, 0, 0); P[i].set(0, -50, 0, 1); continue; }
      P[i].set(top.x, top.y, top.z, top.r); C[i].copy(top.c).multiplyScalar(tk * 0.75);
      if (!i) { b.x = top.x; b.y = top.y; b.z = top.z; b.k = tk; b.c.copy(top.c); }
      top.k = -top.k; // taken; put back below
    }
    for (const l of this.lights) { l.k = Math.abs(l.k); if (l.max < 0.01) l.life = 0; }
    for (const s of this.solids) s.end();
    this.glow.end(); this.soft.end(); this.decals.end();
  }

  /** Forget everything in flight (new round, rematch). */
  clear() {
    for (const s of this.slots) s.id = -1;
    for (const l of this.lights) l.life = 0;
    for (const c of this.chunks) c.life = 0;
    this.glow.clear(); this.soft.clear(); this.decals.clear();
    this.beamT[0] = this.beamT[1] = 0; this.crownT = 0; this.whiteK = 0;
  }

  dispose() {
    this.white.removeFromParent();
    this.group.removeFromParent();
    for (const s of this.solids) s.mesh.dispose();
    this.bin.dispose();
  }
}
