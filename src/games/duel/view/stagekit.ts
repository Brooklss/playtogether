/**
 * The workshop the stages are built with. The whole set of a stage becomes one
 * mesh whose light is worked out once, per vertex, when the stage is built
 * (dozens of coloured lamps for free), and drawn unlit. On top of that, every
 * stage material shares a few live values:
 *   - three effect lights (beams, explosions) that really light set and floor
 *   - `dim` (Crown Arts darken the world, not the heroes), `flash` (lightning)
 *     and `pulse` (failing lamps, the reactor's heartbeat)
 *   - `heat` 0…2 (calm, tense, climax), and the Crown Art's wave of colour that
 *     runs outward from the hero through everything
 * Things that move (a train, a walking machine, rotating rings) are parts of
 * one more mesh: each part follows its own matrix, all in a single draw call.
 * The floor shader also draws the wet or polished reflections, the heroes'
 * soft mirror images and their contact shadows, without extra passes.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Bin } from './bin';
import { rng } from './sprites';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function tex(bin: Bin, w: number, h: number, draw: Draw, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = bin.add(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- shared live values

export const FX_LIGHTS = 3;

export interface StageUniforms {
  [k: string]: THREE.IUniform;
  uTime: { value: number };
  uDim: { value: number };
  uFlash: { value: THREE.Color };
  uPulse: { value: number };
  uFxPos: { value: THREE.Vector4[] };
  uFxCol: { value: THREE.Color[] };
  uNoise: { value: THREE.Texture };
  uFog: { value: THREE.Color };
  /** Fog start distance behind the fight line, and density. */
  uFogK: { value: THREE.Vector2 };
  uHero: { value: THREE.Vector4[] };
  uHeroCol: { value: THREE.Color[] };
  uFeet: { value: THREE.Vector4[] };
  /** How far the fight has escalated: 0 calm, 1 tense, 2 climax (moves smoothly). */
  uHeat: { value: number };
  /** Crown Art: colour × strength, and how far the wave has run (metres). */
  uCrown: { value: THREE.Vector4 };
  uCrownO: { value: THREE.Vector2 };
  /** A searchlight's pool on the ground: x, z, radius, strength. */
  uBeam: { value: THREE.Vector4 };
  /** What the whole set is tinted with when the fight reaches its climax. */
  uHot: { value: THREE.Color };
  /** 0 = that tint only multiplies, 1 = colours are replaced by it (an alarm that turns everything red). */
  uHotK: { value: number };
}

/** GLSL: a colour of the set as the climax tints it. */
const HOT = /* glsl */ `uniform vec3 uHot; uniform float uHeat, uHotK;
vec3 hotter(vec3 c) { return mix(c, mix(c * uHot, uHot * dot(c, vec3(0.35, 0.45, 0.2)), uHotK), smoothstep(0.5, 2.0, uHeat)); }
`;

/** GLSL: how strongly the Crown Art's wave has reached a point of the world. */
export const CROWN = /* glsl */ `uniform vec4 uCrown; uniform vec2 uCrownO;
float crownWave(vec3 p) { float d = length(p - vec3(uCrownO.x, uCrownO.y, 0.0)), e = (d - uCrown.w) / (2.0 + d * 0.1); return smoothstep(0.0, -2.0, e) + 1.4 * exp(-e * e); }
`;

let surface: HTMLCanvasElement | null = null;
/** The picture every stage's surfaces share. Painting it takes a while: do it behind a loading screen; it is kept. */
export function paintSurface(): HTMLCanvasElement { return (surface ??= surfacePicture()); }
function surfaceTexture(bin: Bin): THREE.Texture {
  const t = bin.add(new THREE.CanvasTexture(paintSurface()));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** R = concrete, G = metal panels, B = brick, each centred on mid grey. 512 px = 4 m. */
function surfacePicture(): HTMLCanvasElement {
  const S = 512, r = rng(5);
  const layer = (draw: Draw) => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S); draw(g, S, S); return g.getImageData(0, 0, S, S).data; };
  // Blotches that wrap around the edges, so the picture tiles.
  const blot = (g: CanvasRenderingContext2D, n: number, R0: number, R1: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, R = R0 + r() * (R1 - R0), v = r() < 0.5 ? 0 : 255;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        if (x + dx + R < 0 || x + dx - R > S || y + dy + R < 0 || y + dy - R > S) continue;
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, R);
        gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr; g.fillRect(x + dx - R, y + dy - R, 2 * R, 2 * R);
      }
    }
  };
  const speck = (g: CanvasRenderingContext2D, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); } };
  const a = layer((g) => {
    blot(g, 60, 30, 130, 0.16); blot(g, 120, 6, 30, 0.12); speck(g, 9000, 0.3);
    g.strokeStyle = 'rgba(0,0,0,.55)';
    for (let i = 0; i < 9; i++) { let x = r() * S, y = r() * S, t = r() * 6.28; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { t += (r() - 0.5) * 0.9; x += Math.cos(t) * 11; y += Math.sin(t) * 11; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, h = 40 + r() * 120; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 7, h); }
  });
  const b = layer((g) => {
    blot(g, 40, 30, 110, 0.12); speck(g, 4000, 0.16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const q = S / 4, v = (r() - 0.5) * 0.24; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * q, y * q, q, q);
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x * q, y * q, q, 3); g.fillRect(x * q, y * q, 3, q);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x * q + 3, y * q + 3, q - 3, 2); g.fillRect(x * q + 3, y * q + 3, 2, q - 3);
      for (const [u, w] of [[12, 12], [q - 12, 12], [12, q - 12], [q - 12, q - 12]]) { g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(x * q + u, y * q + w, 4, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x * q + u - 1, y * q + w - 1, 2, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + r() * 0.2})`; g.lineWidth = 1; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 70, y + (r() - 0.5) * 70); g.stroke(); }
  });
  const c = layer((g) => {
    const rows = 24, bh = S / rows, bw = S / 8;
    for (let y = 0; y < rows; y++) for (let x = -1; x < 9; x++) { const v = (r() - 0.45) * 0.55; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, bw, bh); }
    g.fillStyle = 'rgba(0,0,0,.6)';
    for (let y = 0; y < rows; y++) { g.fillRect(0, y * bh, S, 2.5); for (let x = 0; x < 9; x++) g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, 2.5, bh); }
    blot(g, 40, 30, 120, 0.2); speck(g, 5000, 0.2);
  });
  const out = document.createElement('canvas'); out.width = out.height = S;
  const g = out.getContext('2d')!, img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) { img.data[i * 4] = a[i * 4]; img.data[i * 4 + 1] = b[i * 4]; img.data[i * 4 + 2] = c[i * 4]; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return out;
}

export function stageUniforms(bin: Bin): StageUniforms {
  return {
    uTime: { value: 0 }, uDim: { value: 1 }, uFlash: { value: new THREE.Color(0, 0, 0) }, uPulse: { value: 1 },
    uFxPos: { value: Array.from({ length: FX_LIGHTS }, () => new THREE.Vector4(0, -50, 0, 1)) },
    uFxCol: { value: Array.from({ length: FX_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
    uNoise: { value: surfaceTexture(bin) },
    uFog: { value: new THREE.Color() }, uFogK: { value: new THREE.Vector2(10, 0.02) },
    uHero: { value: [new THREE.Vector4(-2, 0, 1.9, 0), new THREE.Vector4(2, 0, 1.9, 0)] },
    uHeroCol: { value: [new THREE.Color(), new THREE.Color()] },
    uFeet: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uHeat: { value: 0 }, uCrown: { value: new THREE.Vector4(0, 0, 0, -20) }, uCrownO: { value: new THREE.Vector2(0, 1) }, uBeam: { value: new THREE.Vector4(0, 0, 3, 0) }, uHot: { value: new THREE.Color(1, 1, 1) }, uHotK: { value: 0 },
  };
}

export const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/**
 * Put the triangles of a solid mesh in order, nearest to the fight's camera
 * first. What stands behind is then never painted, only to be painted over.
 */
export function nearFirst(idx: number[], pos: ArrayLike<number>): number[] {
  const n = idx.length / 3, far = new Float32Array(n), order = Array.from({ length: n }, (_, i) => i), out = new Array<number>(idx.length);
  for (let t = 0; t < n; t++) {
    let d = 1e9;
    for (let k = 0; k < 3; k++) { const o = idx[t * 3 + k] * 3; d = Math.min(d, (pos[o] * 0.4) ** 2 + (pos[o + 1] - 1.5) ** 2 * 0.2 + (pos[o + 2] - 8) ** 2); }
    far[t] = d;
  }
  order.sort((a, b) => far[a] - far[b]);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) out[t * 3 + k] = idx[order[t] * 3 + k];
  return out;
}

// ---------------------------------------------------------------- the set

export interface Lamp { p: [number, number, number]; c: string; r: number; k?: number }
export interface Bake {
  sky: string; ground: string; amb: number;
  /** Direction the main light travels. */
  dir: THREE.Vector3; key: string; keyK: number;
  lamps: Lamp[];
  /** Leave out the darkness near the floor (for things that hang or fly). */
  free?: boolean;
}
export type Kind = 'concrete' | 'panel' | 'brick' | 'plain';
export interface Paint {
  c: string;
  kind?: Kind;
  /** Glows by itself, in colour `c`, this strong. */
  glow?: number;
  /** 0…1: how much it follows the stage's `pulse`. */
  pulse?: number;
}

const KINDS: Record<Kind, [number, number, number]> = { concrete: [255, 0, 0], panel: [0, 255, 0], brick: [0, 0, 255], plain: [0, 0, 0] };

const SET_VERT = /* glsl */ `
${CROWN}${HOT}
#ifdef PARTS
attribute float part; uniform mat4 uPart[PARTS];
#endif
attribute vec3 lit; attribute vec4 alb; attribute vec3 kind;
uniform float uPulse; uniform vec3 uFlash; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; uniform vec2 uFogK; uniform float uKick, uTime;
varying vec3 vC; varying vec2 vG; varying vec3 vK; varying float vF; varying vec3 vX;
void main() {
  #ifdef PARTS
  mat4 M = uPart[int(part + 0.5)]; vec3 p = (M * vec4(position, 1.0)).xyz, nw = normalize(mat3(M) * normal);
  #else
  vec3 p = position, nw = normal;
  #endif
  p.x += uKick * 0.06 * sin(uTime * 70.0 + p.y * 3.0) * min(1.0, p.y);
  vec3 a = abs(normal);
  vG = (a.y > 0.6 ? position.xz : a.x > 0.6 ? position.zy : position.xy) * 0.25;
  vec3 l = vec3(0.0);
  for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 d = uFxPos[i].xyz - p; float q = dot(d, d), r = uFxPos[i].w; l += uFxCol[i] * (0.35 + 0.65 * max(0.0, dot(nw, d * inversesqrt(q + 0.01)))) * r * r / (q + r * r * 0.35); }
  vC = hotter(lit) * mix(1.0, uPulse, alb.a) + alb.rgb * (l + uFlash * (0.5 + 0.5 * nw.y + 0.4 * abs(nw.x))) + lit * uKick * 1.5;
  vX = uCrown.rgb * crownWave(p) * (alb.rgb * (0.5 + 0.5 * abs(nw.x)) + 0.35 * lit * step(0.01, alb.a));
  vK = kind;
  vF = 1.0 - exp(-max(0.0, -p.z - uFogK.x) * uFogK.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SET_FRAG = /* glsl */ `
uniform sampler2D uNoise; uniform vec3 uFog, uFlash; uniform float uDim;
varying vec3 vC; varying vec2 vG; varying vec3 vK; varying float vF; varying vec3 vX;
void main() {
  float has = step(0.3, vK.r + vK.g + vK.b);
  #ifdef LOW // without the large blotches
  float t = dot(texture2D(uNoise, vG).rgb, vK) * 2.0;
  #else
  float t = dot(texture2D(uNoise, vG).rgb, vK) * dot(texture2D(uNoise, vG * 0.23 + 0.4).rg, vec2(0.5)) * 4.0;
  #endif
  vec3 c = vC * mix(1.0, t * t * 0.75 + 0.2, has);
  c = mix(c, uFog + uFlash * 0.25, vF) * uDim + vX;
  gl_FragColor = vec4(c, 1.0);${TAIL}}`;

export class SetKit {
  private pos: number[] = []; private nor: number[] = []; private alb: number[] = []; private kind: number[] = []; private glow: number[] = []; private part: number[] = []; private idx: number[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private nm = new THREE.Matrix3(); private col = new THREE.Color();
  private parent: THREE.Matrix4 | null = null;
  /** Which moving part new pieces belong to (only matters when built with `parts`). */
  now = 0;

  /** `low`: a cheaper surface, for the Low preset. */
  constructor(private bin: Bin, private u: StageUniforms, private low = false) {}

  /** Everything added inside `fn` is moved by this transform (props built around their own origin). */
  at(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void, scale = 1) {
    const old = this.parent;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(scale, scale, scale));
    this.parent = old ? old.clone().multiply(m) : m;
    fn();
    this.parent = old;
  }

  add(geo: THREE.BufferGeometry, p: Paint, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    if (this.parent) this.m.premultiply(this.parent);
    this.nm.getNormalMatrix(this.m);
    const P = geo.getAttribute('position'), N = geo.getAttribute('normal'), base = this.pos.length / 3;
    this.col.set(p.c);
    const k = KINDS[p.kind ?? (p.glow ? 'plain' : 'concrete')], a = (v: number) => Math.min(1, v);
    for (let i = 0; i < P.count; i++) {
      this.v.fromBufferAttribute(P, i).applyMatrix4(this.m); this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(N, i).applyMatrix3(this.nm).normalize(); this.nor.push(this.v.x, this.v.y, this.v.z);
      this.alb.push(a(this.col.r), a(this.col.g), a(this.col.b), a(p.pulse ?? 0)); this.kind.push(...k);
      this.glow.push(p.glow ?? 0); this.part.push(this.now);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    geo.dispose();
    return this;
  }

  /** A box standing on `y`, cut finely enough for lamps to show on it. */
  box(p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    const n = (v: number) => (p.glow ? 1 : Math.max(1, Math.min(14, Math.ceil(v / 1.1))));
    return this.add(new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d)), p, x, y + h / 2, z, rx, ry, rz);
  }
  cyl(p: Paint, x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 12, rx = 0, ry = 0, rz = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg, Math.max(1, Math.min(10, Math.ceil(h / 1.2)))), p, x, y + h / 2, z, rx, ry, rz);
  }
  /** A round bar between two points. */
  bar(p: Paint, a: [number, number, number], b: [number, number, number], r: number, seg = 6) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, L, seg, Math.max(1, Math.min(10, Math.ceil(L / 1.5))), true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    const mid = A.add(B).multiplyScalar(0.5);
    return this.add(g, p, mid.x, mid.y, mid.z);
  }
  /** A cable hanging between two points. */
  cable(p: Paint, a: [number, number, number], b: [number, number, number], sag: number, r = 0.03) {
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2), new THREE.Vector3(...b));
    return this.add(new THREE.TubeGeometry(c, 14, r, 5), p);
  }

  get triangles() { return this.idx.length / 3; }

  /** `parts`: one matrix per moving part, changed freely every frame. */
  build(light: Bake, kick?: THREE.IUniform<number>, parts?: THREE.Matrix4[]): THREE.Mesh {
    const n = this.pos.length / 3, P = this.pos, N = this.nor;
    const lit = new Float32Array(n * 3);
    const sky = new THREE.Color(light.sky).multiplyScalar(light.amb), gnd = new THREE.Color(light.ground).multiplyScalar(light.amb), key = new THREE.Color(light.key).multiplyScalar(light.keyK);
    const D = light.dir.clone().normalize().negate();
    const lamps = light.lamps.map((l) => ({ ...l, col: new THREE.Color(l.c).multiplyScalar(l.k ?? 1) }));
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
      const ar = this.alb[i * 4], ag = this.alb[i * 4 + 1], ab = this.alb[i * 4 + 2];
      const e = this.glow[i];
      if (e > 0) { lit[i * 3] = ar * e; lit[i * 3 + 1] = ag * e; lit[i * 3 + 2] = ab * e; continue; }
      const u = ny * 0.5 + 0.5, ao = light.free ? 1 : 0.45 + 0.55 * Math.min(1, Math.max(0, y) / 0.9), kd = Math.max(0, nx * D.x + ny * D.y + nz * D.z);
      let r = (gnd.r + (sky.r - gnd.r) * u) * ao + key.r * kd, g = (gnd.g + (sky.g - gnd.g) * u) * ao + key.g * kd, b = (gnd.b + (sky.b - gnd.b) * u) * ao + key.b * kd;
      for (const l of lamps) {
        const dx = l.p[0] - x, dy = l.p[1] - y, dz = l.p[2] - z, q = dx * dx + dy * dy + dz * dz, s = 1 / Math.sqrt(q + 0.01);
        const f = (0.18 + 0.82 * Math.max(0, (nx * dx + ny * dy + nz * dz) * s)) * (l.r * l.r) / (q + l.r * l.r * 0.3);
        if (f < 0.004) continue;
        r += l.col.r * f; g += l.col.g * f; b += l.col.b * f;
      }
      lit[i * 3] = ar * r; lit[i * 3 + 1] = ag * g; lit[i * 3 + 2] = ab * b;
    }
    // What the live lights act on; glowing parts ignore them.
    const alb = new Uint8Array(this.alb.map((v, i) => Math.round((i % 4 < 3 && this.glow[i >> 2] > 0 ? 0 : v) * 255)));
    const geo = this.bin.add(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N.map((v) => Math.round(v * 127))), 3, true));
    geo.setAttribute('lit', new THREE.BufferAttribute(lit, 3));
    geo.setAttribute('alb', new THREE.BufferAttribute(alb, 4, true));
    geo.setAttribute('kind', new THREE.BufferAttribute(new Uint8Array(this.kind), 3, true));
    if (parts) geo.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(this.part), 1));
    const idx = parts ? this.idx : nearFirst(this.idx, P);
    geo.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
    const mat = this.bin.add(new THREE.ShaderMaterial({ uniforms: { ...this.u, uKick: kick ?? { value: 0 }, ...(parts ? { uPart: { value: parts } } : {}) }, defines: { ...(parts ? { PARTS: parts.length } : {}), ...(this.low ? { LOW: 1 } : {}) }, vertexShader: SET_VERT, fragmentShader: SET_FRAG }));
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    return m;
  }
}

// ---------------------------------------------------------------- the sky

export interface SkyLook {
  top: string; mid: string; low: string; cloud: string; cloudK: number; drift: number;
  /** The same four colours when the fight reaches its climax. */
  hot: [string, string, string, string];
  sun?: { x: number; y: number; c: string; r: number };
}

/** A big painted sheet behind everything: gradient, two layers of moving clouds lit from below, an optional low sun or moon. */
export function sky(bin: Bin, u: StageUniforms, s: SkyLook): THREE.Mesh {
  const geo = bin.add(new THREE.PlaneGeometry(640, 300)), c = (v: string) => ({ value: new THREE.Color(v) });
  const mat = bin.add(new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: { ...u, uTop: c(s.top), uMid: c(s.mid), uLow: c(s.low), uCloud: c(s.cloud), uTop2: c(s.hot[0]), uMid2: c(s.hot[1]), uLow2: c(s.hot[2]), uCloud2: c(s.hot[3]), uK: { value: new THREE.Vector2(s.cloudK, s.drift) }, uSun: { value: new THREE.Vector3(s.sun?.x ?? 0, s.sun?.y ?? 0, s.sun?.r ?? 0) }, uSunC: c(s.sun?.c ?? '#000') },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uTop, uMid, uLow, uCloud, uTop2, uMid2, uLow2, uCloud2, uFlash, uSun, uSunC; uniform vec2 uK; uniform vec4 uCrown; uniform float uTime, uDim, uHeat; varying vec2 vP;
      void main() {
        float h = clamp(vP.y / 95.0, 0.0, 1.0), ht = smoothstep(0.4, 2.0, uHeat);
        vec3 lo = mix(uLow, uLow2, ht), c = mix(lo, mix(uMid, uMid2, ht), smoothstep(0.0, 0.3, h)); c = mix(c, mix(uTop, uTop2, ht), smoothstep(0.22, 1.0, h));
        ${s.sun ? 'float d = length(vP - uSun.xy); vec3 sun = uSunC * (smoothstep(uSun.z, uSun.z * 0.93, d) * 2.0 + exp(-d / (uSun.z * 3.0)) * 0.9); c += sun;' : ''}
        // Clouds get smaller towards the horizon, like a real ceiling.
        float per = 1.0 / (0.25 + h), t = uTime * uK.y;
        vec2 q = vec2(vP.x * 0.0011 * per + t, per * 0.16);
        float n = texture2D(uNoise, q).r * 0.55 + texture2D(uNoise, q * vec2(2.1, 2.6) + vec2(t * 1.7, 0.3)).r * 0.3 + texture2D(uNoise, q * 5.3 + vec2(t * 2.6, 0.7)).r * 0.15;
        float cover = 0.5 - 0.06 * ht, cl = smoothstep(cover, cover + 0.12, n) * uK.x * smoothstep(0.0, 0.1, h), edge = smoothstep(cover + 0.13, cover, n) * cl;
        c = mix(c, mix(uCloud, uCloud2, ht) * (0.35 + 1.1 * (1.0 - h) * (1.3 - n)), cl);
        c += edge * lo * 0.8;
        c += uFlash * (0.25 + cl * (0.6 + 2.2 * edge) + 0.5 * h);
        gl_FragColor = vec4(c * uDim + uCrown.rgb * (0.05 + 0.3 * cl * h) * step(0.0, uCrown.w), 1.0);${TAIL}}`,
  }));
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0, -230);
  m.renderOrder = 0.5; // after the solid set: only what is left uncovered gets painted
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- the floor

export interface Mirror { p: [number, number, number]; c: string; r: number; k?: number }
export interface FloorLook {
  map: THREE.Texture;
  /** Metres one picture covers. */
  tile: [number, number];
  tint: string;
  /** 0 matt … 1 mirror; and how patchy (puddles). */
  gloss: number; puddles: number;
  /** How much the reflection wobbles. */
  rough: number;
  /** Colour of what lies above the horizon, for the general sheen. */
  sheen: string;
  /** Bright things in the background the floor mirrors. */
  mirrors: Mirror[];
  /** Light from below through the dark parts of the picture. */
  under?: string;
  zFar: number;
}

export function floor(core: RenderCore, bin: Bin, u: StageUniforms, f: FloorLook, light: Bake): THREE.Mesh {
  const low = core.preset.name === 'low', max = low ? 2 : core.preset.name === 'medium' ? 5 : 8;
  const refl = f.mirrors.slice(0, max), n = refl.length;
  // A grid, fine near the fight and coarse elsewhere, with the lamps' light baked in.
  const xs: number[] = [-60, -40, -28, -20]; for (let x = -16; x <= 16; x += 1) xs.push(x); xs.push(20, 28, 40, 60);
  const zs: number[] = []; for (let z = f.zFar; z < -9; z += Math.max(2, (-9 - z) / 5)) zs.push(z); for (let z = -9; z <= 7; z += 1) zs.push(z); zs.push(10, 16, 30, 60);
  const pos: number[] = [], pool: number[] = [], idx: number[] = [];
  const amb = new THREE.Color(light.sky).multiplyScalar(light.amb), key = new THREE.Color(light.key).multiplyScalar(light.keyK * Math.max(0, -light.dir.clone().normalize().y));
  const lamps = light.lamps.map((l) => ({ ...l, col: new THREE.Color(l.c).multiplyScalar(l.k ?? 1) }));
  for (const z of zs) for (const x of xs) {
    pos.push(x, 0, z);
    let r = amb.r + key.r, g = amb.g + key.g, b = amb.b + key.b;
    for (const l of lamps) { const q = (l.p[0] - x) ** 2 + l.p[1] ** 2 + (l.p[2] - z) ** 2, k = (0.2 + 0.8 * Math.abs(l.p[1]) / Math.sqrt(q + 0.01)) * l.r * l.r / (q + l.r * l.r * 0.3); r += l.col.r * k; g += l.col.g * k; b += l.col.b * k; }
    pool.push(r, g, b);
  }
  const W = xs.length;
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i; idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('pool', new THREE.Float32BufferAttribute(pool, 3));
  geo.setIndex(idx);
  const mat = bin.add(new THREE.ShaderMaterial({
    uniforms: {
      ...u, map: { value: f.map }, uTile: { value: new THREE.Vector2(1 / f.tile[0], 1 / f.tile[1]) }, uTint: { value: new THREE.Color(f.tint) }, uSheen: { value: new THREE.Color(f.sheen) },
      uG: { value: new THREE.Vector4(f.gloss, f.puddles, f.rough, 0) }, uUnder: { value: new THREE.Color(f.under ?? '#000') },
      uRefP: { value: refl.map((m) => new THREE.Vector4(...m.p, m.r)) }, uRefC: { value: refl.map((m) => new THREE.Color(m.c).multiplyScalar(m.k ?? 1)) },
    },
    vertexShader: 'attribute vec3 pool; varying vec3 vP, vL; void main() { vP = position; vL = pool; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map, uNoise; uniform vec2 uTile, uFogK; uniform vec3 uTint, uSheen, uUnder, uFog, uFlash; uniform vec4 uG, uBeam; uniform float uTime, uDim, uPulse;
      ${CROWN}${HOT}
      uniform vec4 uRefP[${Math.max(1, n)}]; uniform vec3 uRefC[${Math.max(1, n)}]; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; uniform vec4 uHero[2]; uniform vec3 uHeroCol[2]; uniform vec4 uFeet[2];
      varying vec3 vP, vL;
      // Light of a glowing thing seen in the floor: stretched upright, like on wet ground.
      float mirror(vec3 R, vec3 L, float r) { vec3 d = L - R * max(0.0, dot(L, R)); d.y *= 0.3; return exp(-dot(d, d) / (r * r)); }
      void main() {
        vec3 a = texture2D(map, vP.xz * uTile).rgb;
        vec3 nz = texture2D(uNoise, vP.xz * 0.055 + 0.13).rgb;
        float wet = clamp(uG.x + uG.y * smoothstep(0.42, 0.56, nz.r), 0.0, 1.0);
        vec3 V = normalize(vP - cameraPosition);
        vec3 fine = texture2D(uNoise, vP.xz * vec2(0.31, 0.9)).rgb - 0.5;
        vec3 N = normalize(vec3(fine.r * uG.z, 1.0, (fine.g + fine.r) * uG.z * 0.6));
        vec3 R = reflect(V, N);
        vec2 bq = (vP.xz - uBeam.xy) / uBeam.z; float beam = uBeam.w * smoothstep(1.0, 0.55, length(bq));
        vec3 light = hotter(vL) + uFlash * 1.2 + vec3(0.85, 0.95, 1.1) * beam;
        vec3 spec = uSheen * (0.35 + 0.65 * exp(-max(0.0, R.y) * 5.0));
        ${n ? `for (int i = 0; i < ${n}; i++) spec += uRefC[i] * mirror(R, uRefP[i].xyz - vP, uRefP[i].w);` : ''}
        spec = hotter(spec) + uFlash * 0.5;
        for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 L = uFxPos[i].xyz - vP; float r = uFxPos[i].w; light += uFxCol[i] * r * r / (dot(L, L) + r * r * 0.35); spec += uFxCol[i] * mirror(R, L, 0.45) * 0.8; }
        float shade = 1.0;
        for (int i = 0; i < 2; i++) {
          vec4 h = uHero[i];
          if (h.w < 0.5) continue;
          ${low ? '' : `// The hero's soft mirror image: where the reflected ray meets the fight line.
          if (R.z < -0.02 && vP.z > 0.0) {
            vec2 q = vP.xy - R.xy / R.z * vP.z - h.xy; float s = clamp(q.y, 0.25, h.z - 0.2);
            float body = smoothstep(0.42, 0.12, length(q - vec2(0.0, s)) * mix(1.25, 0.85, step(0.9, q.y) * step(q.y, 1.5)));
            spec = mix(spec, uHeroCol[i] * (0.3 + 0.5 * q.y / h.z) * (light * 0.35 + 0.15), body * 0.85);
          }`}
          float up = exp(-max(0.0, h.y) * 1.3);
          vec2 b = (vP.xz - vec2(h.x, 0.0)) * vec2(1.15, 2.2) / (1.0 + h.y * 0.4);
          shade *= 1.0 - 0.72 * up * exp(-dot(b, b) * 1.6);
          vec2 f0 = (vP.xz - uFeet[i].xy) * vec2(3.6, 6.5), f1 = (vP.xz - uFeet[i].zw) * vec2(3.6, 6.5);
          shade *= 1.0 - 0.8 * up * min(1.0, exp(-dot(f0, f0)) + exp(-dot(f1, f1)));
        }
        float fres = 0.12 + 0.88 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.0);
        vec3 c = a * uTint * light * shade * (1.0 - wet * 0.45) + spec * wet * fres * (0.15 + 0.85 * shade);
        c += hotter(uUnder) * uPulse * smoothstep(0.03, 0.0, a.g) * shade;
        float fg = 1.0 - exp(-max(0.0, -vP.z - uFogK.x) * uFogK.y);
        c = mix(c, uFog + uFlash * 0.25, fg);
        float wv = crownWave(vP);
        c = c * uDim + uCrown.rgb * wv * (0.02 + 0.22 * a.r + 0.5 * wet * fres) * shade;
        c *= 1.0 - 0.75 * smoothstep(1.5, 9.0, vP.z);
        gl_FragColor = vec4(c, 1.0);${TAIL}}`,
  }));
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 0.1; // the dearest shader of the set: only where nothing stands on it
  return m;
}

// ---------------------------------------------------------------- drifting bits (rain, embers, motes)

export interface DriftLook {
  n: number; c: string; k: number; box: [number, number, number, number, number, number]; v: [number, number, number]; swirl: number; size: number;
  /** Above 0: drawn as streaks that long. */
  rain?: number;
  /** Tumbling flakes (paper, ash, confetti) in these three colours instead of points of light. */
  flakes?: [string, string, string];
}
export type Drift = THREE.Object3D & {
  uniforms: Record<string, THREE.IUniform>;
  /** Metres per second; change it at any time (wind). */
  v: THREE.Vector3;
  /** 0…1: how many of the bits are shown. */
  amount: number;
  step(dt: number, camX: number, px: number): void;
};

/** Bits that fly through a box for ever, moved on the graphics chip. */
export function drift(bin: Bin, u: StageUniforms, o: DriftLook): Drift {
  const r = rng(o.n), lines = !!o.rain, fl = !!o.flakes, n = o.n, k = lines ? 2 : 1;
  const pos = new Float32Array(n * k * 3), ex = new Float32Array(n * k * 3);
  for (let i = 0; i < n; i++) { const a = r(), b = r(), c = r(), d = r(), e = r(); for (let j = 0; j < k; j++) { pos.set([a, b, c], (i * k + j) * 3); ex.set([d, j, e], (i * k + j) * 3); } }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('ex', new THREE.BufferAttribute(ex, 3));
  const v = new THREE.Vector3(...o.v), off = new THREE.Vector3(), amt = { value: 1 }, f = o.flakes ?? ['#fff', '#fff', '#fff'];
  const uniforms = { ...u, uMin: { value: new THREE.Vector3(o.box[0], o.box[1], o.box[2]) }, uSize: { value: new THREE.Vector3(o.box[3] - o.box[0], o.box[4] - o.box[1], o.box[5] - o.box[2]) }, uV: { value: v }, uOff: { value: off }, uAmt: amt, uC: { value: new THREE.Color(o.c).multiplyScalar(o.k) }, uP: { value: new THREE.Vector3(o.swirl, o.size, o.rain ?? 0) }, uPx: { value: 600 }, uCam: { value: 0 },
    uF: { value: f.map((c) => new THREE.Color(c).multiplyScalar(o.k)) } };
  const mat = bin.add(new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: fl ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `attribute vec3 ex; uniform vec3 uMin, uSize, uV, uP, uOff, uF[3]; uniform float uTime, uPx, uCam, uAmt; varying float vA; varying vec4 vR; varying vec3 vCol;
      void main() {
        vec3 q = position + uOff * (0.6 + 0.8 * ex.x) / uSize; q.x -= uCam / uSize.x;
        vec3 p = uMin + fract(q) * uSize; p.x += uCam;
        p.xy += uP.x * vec2(sin(uTime * 1.3 + ex.x * 40.0), cos(uTime * 1.1 + ex.x * 23.0));
        float fy = fract(q.y);
        vA = ${lines ? '0.5 * ex.y' : fl ? 'smoothstep(0.0, 0.08, fy) * smoothstep(1.0, 0.85, fy)' : '(0.35 + 0.65 * sin(uTime * (2.0 + ex.x * 5.0) + ex.x * 90.0) * sin(uTime * 1.7 + ex.x * 9.0)) * smoothstep(0.0, 0.1, fy) * smoothstep(1.0, 0.7, fy)'};
        ${lines ? 'p -= normalize(uV) * ex.y * uP.z;' : ''}
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = ex.z > uAmt ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        ${fl ? 'float a = uTime * (1.5 + ex.x * 3.0) + ex.x * 60.0; vR = vec4(cos(a), sin(a), 0.25 + 0.75 * abs(sin(a * 1.7 + ex.z * 9.0)), 0.55 + 0.45 * sin(a * 1.7)); vCol = ex.x < 0.45 ? uF[0] : ex.x < 0.75 ? uF[1] : uF[2];' : ''}
        ${lines ? '' : `gl_PointSize = clamp(uP.y * (0.5 + ex.x) * uPx / -mv.z, 1.0, ${fl ? '60.0' : '24.0'});`} }`,
    fragmentShader: `uniform vec3 uC, uFlash; uniform float uDim; varying float vA; varying vec4 vR; varying vec3 vCol;
      void main() { float a = vA; ${fl
        ? 'vec2 p = gl_PointCoord - 0.5; p = vec2(p.x * vR.x - p.y * vR.y, p.x * vR.y + p.y * vR.x); if (abs(p.x) > 0.34 || abs(p.y) > 0.24 * vR.z) discard; gl_FragColor = vec4(vCol * (vR.w + uFlash) * (0.35 + 0.65 * uDim), min(1.0, a));'
        : `${lines ? '' : 'float d = length(gl_PointCoord - 0.5) * 2.0; a *= smoothstep(1.0, 0.2, d);'} gl_FragColor = vec4(uC * (1.0 + uFlash * 2.0), max(0.0, a) * uDim);`}${TAIL}}`,
  }));
  const m = lines ? new THREE.LineSegments(geo, mat) : new THREE.Points(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 4;
  const out = Object.assign(m, { uniforms, v, amount: 1, step(dt: number, camX: number, px: number) { off.addScaledVector(v, dt); amt.value = out.amount; m.visible = out.amount > 0.01; uniforms.uCam.value = camX; uniforms.uPx.value = px; } }) as Drift;
  return out;
}
