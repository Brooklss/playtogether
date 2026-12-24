/**
 * Buildings and street furniture.
 *
 * Façades are computed per pixel: every window has a real room behind it
 * (walls, ceiling, back wall that move correctly as you drive past), curtains,
 * frames, reflections and, at night, lights that are on or off. That gives
 * endless different buildings without downloading a single photo.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Atmosphere } from './atmosphere';
import { NOISE, extend, swap } from './shading';

type V3 = [number, number, number];
/** Surface kinds understood by the façade shader. */
const FACADE = 0, ROOF = 1, TRIM = 2, TILES = 3, GLASSWALL = 4;

/** Collects quads with façade coordinates (metres across, metres up, face size, kind). */
class Builder {
  p: number[] = []; n: number[] = []; f: number[] = []; k: number[] = []; i: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, kind: number, w: number, h: number, v0 = 0) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), D = new THREE.Vector3(...d);
    const N = B.sub(A).cross(D.sub(A)).normalize();
    const s = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) { this.n.push(N.x, N.y, N.z); this.k.push(kind, w, h); }
    this.f.push(0, v0, 1, v0, 1, v0 + h, 0, v0 + h);
    this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  /** Box standing on y0, centred on x,z. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, side: number, top = ROOF, bottom = false) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side, w, h, y0);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side, w, h, y0);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side, d, h, y0);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side, d, h, y0);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top, w, d);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], TRIM, w, d);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('fac', new THREE.Float32BufferAttribute(this.f, 2));
    g.setAttribute('face', new THREE.Float32BufferAttribute(this.k, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const FLOOR = 3.2, SHOP = 4.2;

function block(floors: number, far: boolean) {
  const b = new Builder();
  const w = 17, d = 13, h = SHOP + floors * FLOOR;
  b.box(0, -3, 0, w, h + 3, d, FACADE);
  // The façade must count floors from street level, so shift its coordinates.
  if (far) return b.build();
  b.box(0, SHOP - 0.18, 0, w + 0.5, 0.32, d + 0.5, TRIM, TRIM, true);
  b.box(0, h - 0.1, 0, w + 0.7, 0.42, d + 0.7, TRIM, TRIM, true);
  for (const [x, z, sx, sz] of [[0, d / 2 - 0.12, w, 0.24], [0, -d / 2 + 0.12, w, 0.24], [w / 2 - 0.12, 0, 0.24, d], [-w / 2 + 0.12, 0, 0.24, d]]) b.box(x, h, z, sx, 0.95, sz, TRIM, TRIM);
  // Balconies along the street front.
  for (let k = 0; k < floors; k++) {
    const y = SHOP + k * FLOOR - 0.02;
    for (const x of floors % 2 ? [-4.7, 4.7] : [-5.6, 0, 5.6]) {
      const bw = floors % 2 ? 6 : 3.8;
      b.box(x, y, d / 2 + 0.62, bw, 0.16, 1.24, TRIM, TRIM, true);
      b.box(x, y + 0.98, d / 2 + 1.2, bw, 0.06, 0.06, TRIM, TRIM, true);
      for (let q = 0; q <= bw / 0.42; q++) b.box(x - bw / 2 + 0.03 + q * 0.42, y + 0.16, d / 2 + 1.2, 0.028, 0.82, 0.028, TRIM);
      for (const s of [-1, 1]) b.box(x + s * (bw / 2 - 0.03), y + 0.98, d / 2 + 0.62, 0.05, 0.05, 1.2, TRIM, TRIM, true);
    }
  }
  b.box(-4, h, -2, 2.6, 2.1, 3, TRIM);
  b.box(3.4, h, 1, 1.6, 1.2, 1.6, TRIM);
  b.box(5.5, h, -3, 1.1, 0.9, 2.2, TRIM);
  return b.build();
}

function tower(floors: number, glass: boolean, far: boolean) {
  const b = new Builder();
  const w = 18, d = 18, h = SHOP + floors * FLOOR, kind = glass ? GLASSWALL : FACADE;
  b.box(0, -3, 0, w, h + 3, d, kind);
  if (far) return b.build();
  b.box(0, SHOP - 0.1, 0, w + 0.9, 0.4, d + 0.9, TRIM, TRIM, true);
  for (const s of [-1, 1]) {
    b.box(s * (w / 2), 0, 0, 0.5, h + 1.4, 2.6, TRIM);
    b.box(0, 0, s * (d / 2), 2.6, h + 1.4, 0.5, TRIM);
  }
  b.box(0, h, 0, w * 0.62, 3.4, d * 0.62, TRIM);
  b.box(3, h + 3.4, 2, 0.16, 7, 0.16, TRIM);
  return b.build();
}

function skyscraper(floors: number, far: boolean) {
  const b = new Builder();
  const h1 = SHOP + Math.round(floors * 0.55) * FLOOR, h2 = Math.round(floors * 0.3) * FLOOR, h3 = Math.round(floors * 0.15) * FLOOR;
  b.box(0, -3, 0, 26, h1 + 3, 26, GLASSWALL);
  b.box(0, h1, 0, 20.8, h2, 20.8, GLASSWALL);
  b.box(0, h1 + h2, 0, 14.4, h3, 14.4, GLASSWALL);
  if (far) return b.build();
  b.box(0, h1 - 0.2, 0, 26.6, 0.9, 26.6, TRIM, ROOF);
  b.box(0, h1 + h2 - 0.2, 0, 21.4, 0.9, 21.4, TRIM, ROOF);
  b.box(0, h1 + h2 + h3, 0, 5, 4, 5, TRIM);
  b.box(0, h1 + h2 + h3 + 4, 0, 0.3, 14, 0.3, TRIM);
  return b.build();
}

function house(far: boolean, floors: number) {
  const b = new Builder();
  const w = 10.5, d = 8.4, h = 0.4 + floors * 2.9, o = 0.55, ridge = 2.1;
  b.box(0, -2.5, 0, w, h + 2.5, d, FACADE);
  // Hipped roof with overhang.
  const x = w / 2 + o, z = d / 2 + o, rx = w / 2 - d / 2 + 0.3, y = h - 0.12, L = Math.hypot(z, ridge);
  b.quad([-x, y, z], [x, y, z], [rx, y + ridge, 0], [-rx, y + ridge, 0], TILES, 2 * x, L);
  b.quad([x, y, -z], [-x, y, -z], [-rx, y + ridge, 0], [rx, y + ridge, 0], TILES, 2 * x, L);
  b.quad([x, y, z], [x, y, -z], [rx, y + ridge, 0], [rx, y + ridge, 0], TILES, 2 * z, L);
  b.quad([-x, y, -z], [-x, y, z], [-rx, y + ridge, 0], [-rx, y + ridge, 0], TILES, 2 * z, L);
  if (far) return b.build();
  b.quad([-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z], TRIM, 2 * x, 2 * z);
  b.box(2.4, h + 0.6, -1.4, 0.8, 2.1, 0.8, TRIM);
  // Porch.
  b.box(-1.8, 2.55, d / 2 + 1.05, 3.4, 0.16, 2.1, TRIM, TILES, true);
  for (const s of [-1, 1]) b.box(-1.8 + s * 1.5, 0, d / 2 + 1.95, 0.2, 2.6, 0.2, TRIM);
  b.box(-1.8, -0.4, d / 2 + 1.0, 3.6, 0.55, 2.2, TRIM);
  return b.build();
}

/** Wooden tower with a wide, upturned roof on every floor. */
function pagoda(far: boolean, floors: number) {
  const b = new Builder();
  b.box(0, -2.5, 0, 10.4, 3.1, 10.4, TRIM);
  let y = 0.6;
  for (let f = 0; f < floors; f++) {
    const w = 7.4 - f * 1.05, h = f ? 1.9 : 3, o = 1.75 - f * 0.12, top = f === floors - 1;
    b.box(0, y, 0, w, h, w, FACADE);
    y += h;
    // Four roof planes; the eaves are drawn up towards the corners.
    const e = w / 2 + o, i = top ? 0.12 : (w - 1.05) / 2 - 0.1, rise = top ? 2.3 : 1.15, lift = 0.38, L = Math.hypot(e - i, rise);
    for (let s = 0; s < 4; s++) {
      const R = (x: number, z: number, h1: number): V3 => (s === 0 ? [x, h1, z] : s === 1 ? [z, h1, -x] : s === 2 ? [-x, h1, -z] : [-z, h1, x]);
      const n = far ? 2 : 6;
      for (let k = 0; k < n; k++) {
        const u0 = (k / n) * 2 - 1, u1 = ((k + 1) / n) * 2 - 1, up = (u: number) => y - 0.25 + lift * Math.abs(u) ** 3;
        b.quad(R(u0 * e, e, up(u0)), R(u1 * e, e, up(u1)), R(u1 * i, i, y + rise), R(u0 * i, i, y + rise), TILES, (e * 2) / n, L);
        if (!far) b.quad(R(u1 * e, e, up(u1)), R(u0 * e, e, up(u0)), R(u0 * w * 0.5, w / 2, y - 0.1), R(u1 * w * 0.5, w / 2, y - 0.1), TRIM, 1, 1);
      }
    }
    y += rise - 0.35;
  }
  b.box(0, y, 0, 0.16, 3.2, 0.16, TRIM);
  if (!far) for (let k = 0; k < 5; k++) b.box(0, y + 0.8 + k * 0.4, 0, 0.62 - k * 0.09, 0.07, 0.62 - k * 0.09, TRIM);
  return b.build();
}

export type BuildingKind = 'building' | 'tower' | 'skyscraper' | 'house' | 'pagoda';
export const BUILDINGS = new Set<string>(['building', 'tower', 'skyscraper', 'house', 'pagoda']);
/** Different sizes of each kind; picked per building. */
export const VARIANTS: Record<BuildingKind, number> = { building: 4, tower: 3, skyscraper: 3, house: 2, pagoda: 2 };

function make(kind: BuildingKind, v: number, far: boolean): THREE.BufferGeometry {
  switch (kind) {
    case 'building': return block(2 + v, far);
    case 'tower': return tower([8, 11, 15][v], v === 1, far);
    case 'skyscraper': return skyscraper([26, 34, 46][v], far);
    case 'house': return house(far, v + 1);
    case 'pagoda': return pagoda(far, v ? 5 : 3);
  }
}

export class Structures {
  private geos = new Map<string, THREE.BufferGeometry>();
  readonly material: THREE.Material;
  private extra: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];

  constructor(core: RenderCore, atmo: Atmosphere, private night: boolean, mediterranean: boolean) {
    this.material = facadeMaterial(core, atmo, night, mediterranean);
  }

  geometry(kind: BuildingKind, variant: number, far: boolean) {
    const key = `${kind}${variant}${far}`;
    let g = this.geos.get(key);
    if (!g) this.geos.set(key, (g = make(kind, variant, far)));
    return g;
  }

  /** Tall street light with a flat LED head reaching over the road (local +z). */
  lamp(): { pole: THREE.BufferGeometry; head: THREE.BufferGeometry; headMat: THREE.Material; bulb: THREE.Vector3 } {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 4, 0), new THREE.Vector3(0, 7.2, 0.05), new THREE.Vector3(0, 8.35, 0.75), new THREE.Vector3(0, 8.6, 2.3)]);
    const tube = new THREE.TubeGeometry(curve, 22, 1, 8);
    // Taper: thick at the foot, slim at the arm.
    const p = tube.attributes.position, c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = Math.floor(i / 9) / 22;
      curve.getPointAt(t, c);
      const r = 0.115 - t * 0.065 + (t < 0.05 ? 0.05 : 0);
      p.setXYZ(i, c.x + (p.getX(i) - c.x) * r, c.y + (p.getY(i) - c.y) * r, c.z + (p.getZ(i) - c.z) * r);
    }
    const geos = [tube.toNonIndexed(), new THREE.BoxGeometry(0.3, 0.1, 0.95).translate(0, 8.62, 2.65).toNonIndexed(), new THREE.CylinderGeometry(0.2, 0.24, 0.35, 8).translate(0, 0.17, 0).toNonIndexed()];
    const pole = merge(geos);
    const head = new THREE.PlaneGeometry(0.24, 0.8).rotateX(Math.PI / 2).translate(0, 8.565, 2.65);
    const headMat = new THREE.MeshBasicMaterial({ color: this.night ? new THREE.Color(1, 0.78, 0.5).multiplyScalar(16) : new THREE.Color(0.75, 0.76, 0.76), side: THREE.DoubleSide });
    this.extra.push(headMat);
    this.geos.set('lamp-pole', pole).set('lamp-head', head);
    return { pole, head, headMat, bulb: new THREE.Vector3(0, 8.5, 2.65) };
  }

  /** Illuminated advertising board; faces local +z. */
  billboard(): { frame: THREE.BufferGeometry; screens: THREE.BufferGeometry[]; mat: THREE.Material } {
    const parts = [
      new THREE.BoxGeometry(6.6, 3.9, 0.3).translate(0, 6.4, -0.17), new THREE.CylinderGeometry(0.16, 0.2, 4.6, 10).translate(-1.7, 2.2, -0.2), new THREE.CylinderGeometry(0.16, 0.2, 4.6, 10).translate(1.7, 2.2, -0.2),
    ].map((g) => g.toNonIndexed());
    const frame = merge(parts);
    const tex = adTexture();
    this.textures.push(tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    mat.color.setScalar(this.night ? 2.6 : 0.9);
    this.extra.push(mat);
    const screens = [0, 1, 2, 3, 4, 5].map((i) => {
      const g = new THREE.PlaneGeometry(6.25, 3.55).translate(0, 6.4, 0.0);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + (i % 2)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(k)) / 3);
      this.geos.set(`screen${i}`, g);
      return g;
    });
    this.geos.set('billboard', frame);
    return { frame, screens, mat };
  }

  dispose() {
    for (const g of this.geos.values()) g.dispose();
    this.material.dispose();
    for (const m of this.extra) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const g of list) {
    const q = g.index ? g.toNonIndexed() : g;
    pos.push(...(q.attributes.position.array as Float32Array));
    nor.push(...(q.attributes.normal.array as Float32Array));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}

function facadeMaterial(core: RenderCore, atmo: Atmosphere, night: boolean, mediterranean: boolean): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const a = atmo.air;
  const amb = a.night ? new THREE.Color(0.015, 0.014, 0.02) : a.horizon.clone().lerp(a.zenith, 0.4).multiplyScalar(0.55);
  return extend(core, m, 'facade', (s) => {
    Object.assign(s.uniforms, { uNight: { value: night ? 1 : 0 }, uMed: { value: mediterranean ? 1 : 0 }, uRoom: { value: amb } });
    s.vertexShader = swap(s.vertexShader, '#include <common>', /* glsl */ `
      #include <common>
      attribute vec2 fac; attribute vec3 face; varying vec2 vFac; varying vec3 vFace; varying vec3 vWN; varying vec3 vWP; varying float vSeed;`);
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vFace = face; vFac = fac; vSeed = 0.5; vWN = normal; vWP = position;
      #ifdef USE_INSTANCING
        // Windows keep their real size when a building is made wider.
        float sx = length(instanceMatrix[0].xyz), sz = length(instanceMatrix[2].xyz);
        float along = abs(normal.x) > 0.5 ? sz : sx;
        vFace.y *= along; vFac.x *= vFace.y;
        vWN = normalize(mat3(instanceMatrix) * (normal / vec3(sx * sx, 1.0, sz * sz)));
        vWP = (instanceMatrix * vec4(position, 1.0)).xyz;
        vSeed = fract(sin(dot(floor(instanceMatrix[3].xz), vec2(12.9898, 78.233))) * 43758.5453);
      #endif`);
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', /* glsl */ `
      #include <common>
      varying vec2 vFac; varying vec3 vFace; varying vec3 vWN; varying vec3 vWP; varying float vSeed;
      uniform float uNight, uMed; uniform vec3 uRoom; ${NOISE}
      vec3 gEm, gN; float gR, gM, gAo;
      float hs(float k) { return fract(vSeed * 91.7 + k * 0.6180339 + sin(k * 17.3 + vSeed * 7.0) * 0.5); }
      float box1(vec2 p, vec2 lo, vec2 hi, vec2 w) { vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p)); return a.x * a.y; }
      /** Look through the glass into a room of size b (metres). */
      vec3 room(vec2 q, vec3 b, vec3 rd, float id) {
        vec3 ro = vec3(q, 0.0);
        vec3 inv = 1.0 / (rd + vec3(1e-5));
        float tx = ((rd.x > 0.0 ? b.x : 0.0) - ro.x) * inv.x, ty = ((rd.y > 0.0 ? b.y : 0.0) - ro.y) * inv.y, tz = b.z * inv.z;
        float t = min(tz, min(tx, ty));
        vec3 h = ro + rd * t;
        float r1 = h21(vec2(id, 3.1)), r2 = h21(vec2(id, 8.7));
        vec3 wall = mix(vec3(0.62, 0.56, 0.48), mix(vec3(0.5, 0.56, 0.6), vec3(0.66, 0.6, 0.52), r2), r1);
        vec3 c = wall;
        if (t == ty) c = rd.y > 0.0 ? vec3(0.75) : vec3(0.22, 0.15, 0.1);
        // Furniture and pictures as simple shapes on the back wall.
        if (t == tz) {
          float u = h.x / b.x;
          c *= 1.0 - 0.55 * box1(vec2(u, h.y), vec2(0.12 + r1 * 0.3, 0.0), vec2(0.5 + r1 * 0.35, 0.9 + r2), vec2(0.01));
          c = mix(c, vec3(0.2 + r2 * 0.5, 0.25, 0.4 * r1 + 0.1), box1(vec2(u, h.y), vec2(0.6 - r2 * 0.3, 1.5), vec2(0.8 - r2 * 0.3, 2.1), vec2(0.01)));
        }
        float ao = 0.55 + 0.45 * smoothstep(0.0, 0.8, min(min(h.x, b.x - h.x), min(h.y, b.y - h.y) + 0.2));
        float on = step(1.0 - mix(0.05, 0.46, uNight), h21(vec2(id, 5.5)));
        vec3 lamp = mix(vec3(1.0, 0.66, 0.34), mix(vec3(1.0, 0.82, 0.6), vec3(0.75, 0.88, 1.0), step(0.72, r2)), step(0.4, r1));
        float dl = distance(h, vec3(b.x * 0.5, b.y - 0.35, b.z * 0.5));
        vec3 light = uRoom * (0.75 * exp(-h.z * 0.4)) + lamp * on * (uNight > 0.5 ? 1.6 : 0.5) / (0.55 + dl * dl * 0.35);
        return c * ao * light;
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      {
        vec3 N = normalize(vWN); gN = N; gEm = vec3(0.0); gM = 0.0; gAo = 1.0; gR = 0.85;
        float kind = floor(vFace.x + 0.5), W = vFace.y, u = vFac.x, v = vFac.y;
        float dist = length(vViewPosition);
        float stain = vnoise(vec2(u * 0.9 + vSeed * 40.0, v * 0.16)) * 0.55 + vnoise(vWP.xz * 0.7 + v * 1.3) * 0.45;
        vec3 wallA = uMed > 0.5
          ? mix(mix(vec3(0.72, 0.62, 0.47), vec3(0.74, 0.7, 0.62), step(0.35, vSeed)), mix(vec3(0.68, 0.43, 0.3), vec3(0.75, 0.68, 0.45), step(0.86, vSeed)), step(0.68, vSeed))
          : mix(mix(vec3(0.42, 0.41, 0.4), vec3(0.5, 0.46, 0.4), step(0.3, vSeed)), mix(vec3(0.3, 0.16, 0.11), vec3(0.25, 0.26, 0.29), step(0.8, vSeed)), step(0.6, vSeed));
        vec3 col;
        if (kind < 0.5 || kind > 3.5) {
          bool curtain = kind > 3.5;
          // Street level is v = 0; the wall goes on into the ground.
          float shopH = ${SHOP.toFixed(1)}, fh = ${FLOOR.toFixed(1)};
          bool isHouse = vFace.z < 9.2;
          if (isHouse) { shopH = 0.4; fh = 2.9; }
          bool shop = v < shopH && !isHouse;
          float bayW = curtain ? 1.6 : isHouse ? 2.7 : 2.6 + hs(1.0) * 1.1;
          if (shop) bayW = 4.2;
          float bays = max(1.0, floor(W / bayW + 0.5)), bw = W / bays;
          float cell = clamp(floor(u / bw), 0.0, bays - 1.0), x = u - cell * bw;
          float fl = shop ? -1.0 : floor((v - shopH) / fh), y = shop ? v : (v - shopH) - fl * fh;
          float H = shop ? shopH : fh;
          float id = cell + fl * 57.0 + vSeed * 911.0 + dot(floor(N.xz * 1.5 + 0.5), vec2(311.0, 517.0));
          vec2 lo, hi;
          if (curtain) { lo = vec2(0.045, shop ? 0.2 : 0.62); hi = vec2(bw - 0.045, H - 0.06); }
          else if (shop) { lo = vec2(0.35, 0.45); hi = vec2(bw - 0.35, 3.1); }
          else if (isHouse) { lo = vec2(bw * 0.5 - 0.55, 0.95); hi = vec2(bw * 0.5 + 0.55, 2.35); }
          else { float ww = 0.52 + hs(2.0) * 0.32; lo = vec2(bw * 0.5 - ww, hs(3.0) > 0.55 ? 0.12 : 0.92); hi = vec2(bw * 0.5 + ww, 2.52); }
          vec2 aa = max(fwidth(vec2(u, v)) * 0.75, vec2(0.004));
          vec2 q = vec2(x, y);
          float win = box1(q, lo, hi, aa) * step(-0.01, v);
          // Plaster, brick or concrete.
          col = wallA * (0.74 + stain * 0.42);
          if (uMed < 0.5 && vSeed > 0.6 && vSeed < 0.8) {
            vec2 br = vec2(u / 0.24, v / 0.08); br.x += 0.5 * mod(floor(br.y), 2.0);
            vec2 e = abs(fract(br) - 0.5);
            float mortar = max(smoothstep(0.44, 0.48, e.x), smoothstep(0.38, 0.45, e.y)) * (1.0 - smoothstep(12.0, 40.0, dist));
            col = mix(col * (0.75 + 0.5 * h21(floor(br))), vec3(0.4, 0.38, 0.35), mortar * 0.8);
          } else col *= 0.93 + 0.14 * vnoise(vec2(u, v) * 9.0) * (1.0 - smoothstep(20.0, 60.0, dist));
          if (curtain) { col = vec3(0.16, 0.17, 0.19); gR = 0.35; gM = 0.6; }
          // Rain streaks under sills, grime near the ground.
          float under = smoothstep(lo.y, lo.y - 1.1, y) * box1(vec2(x, 0.5), vec2(lo.x - 0.05, 0.0), vec2(hi.x + 0.05, 1.0), vec2(0.12, 0.01)) * step(y, lo.y);
          col *= 1.0 - under * 0.3 * vnoise(vec2(u * 7.0, v * 0.4)) - 0.35 * smoothstep(1.6, 0.0, v);
          // Surround and sill catch the light.
          if (!curtain && !shop) {
            float sur = box1(q, lo - vec2(0.11, 0.1), hi + vec2(0.11, 0.13), aa) * (1.0 - win);
            col = mix(col, vec3(0.7, 0.67, 0.6), sur * 0.75);
            // Louvred shutters.
            if ((uMed > 0.5 || isHouse) && hs(5.0) > 0.35) {
              float sw = (hi.x - lo.x) * 0.5;
              float sh = box1(q, vec2(lo.x - sw - 0.1, lo.y), vec2(lo.x - 0.1, hi.y), aa) + box1(q, vec2(hi.x + 0.1, lo.y), vec2(hi.x + sw + 0.1, hi.y), aa);
              vec3 sc = mix(vec3(0.07, 0.2, 0.17), mix(vec3(0.1, 0.2, 0.32), vec3(0.24, 0.12, 0.07), step(0.66, hs(6.0))), step(0.33, hs(6.0)));
              col = mix(col, sc * (0.7 + 0.5 * step(0.5, fract(y / 0.075))), sh);
            }
          }
          if (win > 0.001) {
            // Recess: the wall is thick, so the frame shades the glass.
            vec3 T = normalize(vec3(N.z, 0.0, -N.x));
            vec3 V = normalize(cameraPosition - vWP);
            vec3 rd = vec3(-dot(V, T), -V.y, max(dot(V, N), 0.05));
            float dp = curtain ? 0.03 : 0.16;
            vec2 g = q + rd.xy / rd.z * dp;
            float open = box1(g, lo, hi, aa);
            float fr = curtain ? 0.03 : 0.055, mx = (lo.x + hi.x) * 0.5;
            float glass = box1(g, lo + fr, hi - fr, aa);
            if (!curtain) glass *= smoothstep(0.018, 0.03, abs(g.x - (shop ? mix(lo.x, hi.x, 0.33) : mx))) ;
            if (!curtain && !shop) glass *= smoothstep(0.015, 0.025, abs(g.y - (hi.y - 0.45)));
            vec3 inner = room(clamp(g, vec2(0.0), vec2(bw, H)), vec3(bw, H, shop ? 7.0 : 4.6), rd, id);
            float cu = h21(vec2(id, 1.7));
            vec3 cloth = mix(vec3(0.6, 0.56, 0.5), vec3(0.42, 0.3, 0.24), step(0.8, cu)) * (0.75 + 0.25 * sin(g.x * 46.0));
            float lit = step(1.0 - mix(0.05, 0.46, uNight), h21(vec2(id, 5.5)));
            vec3 clothL = cloth * (uRoom * 1.3 + vec3(1.0, 0.7, 0.42) * lit * uNight * 0.5);
            if (!shop) {
              float side = smoothstep(0.0, 0.03, abs(g.x - mx) - (hi.x - lo.x) * (0.5 - cu * 0.28));
              float blind = step(0.62, h21(vec2(id, 4.4))) * smoothstep(0.0, 0.02, g.y - mix(hi.y, lo.y, h21(vec2(id, 6.6)) * 0.8));
              inner = mix(inner, clothL, max(side * step(0.25, cu), blind));
            } else inner += vec3(1.0, 0.8, 0.55) * uNight * 0.35 * step(0.3, h21(vec2(id, 2.2)));
            vec3 frame = curtain ? vec3(0.1, 0.105, 0.115) : hs(7.0) > 0.4 ? vec3(0.62, 0.61, 0.58) : vec3(0.07, 0.07, 0.075);
            float shade = smoothstep(0.0, 0.35, hi.y - g.y) * 0.5 + 0.5;
            vec3 jamb = col * 0.55;
            float F = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
            vec3 wc = mix(jamb, mix(frame * shade, vec3(0.0), glass), open);
            col = mix(col, wc, win);
            float gl = glass * open * win;
            // Tinted panes on office towers.
            vec3 tint = curtain ? mix(vec3(0.28, 0.36, 0.4), vec3(0.42, 0.4, 0.34), step(0.6, vSeed)) : vec3(0.85, 0.9, 0.88);
            gEm = inner * tint * gl * (1.0 - F);
            gR = mix(gR, 0.03, gl); gM = mix(gM, curtain ? 0.5 : 0.0, gl);
            col = mix(col, curtain ? vec3(0.3, 0.34, 0.37) : vec3(0.02), gl);
            // Panes are never perfectly flat or aligned.
            vec3 wob = vec3(h21(vec2(id, 11.0)), h21(vec2(id, 12.0)), h21(vec2(id, 13.0))) - 0.5;
            wob += (vec3(vnoise(q * 1.7 + id), vnoise(q * 1.7 + id + 5.0), 0.5) - 0.5) * 0.7;
            gN = normalize(N + wob * 0.03 * gl);
            gAo = mix(gAo, shade, win * (1.0 - gl));
          }
          if (shop && !curtain) {
            // Name board and awning above the shop window.
            float band = box1(q, vec2(0.25, 3.2), vec2(bw - 0.25, 3.85), aa);
            vec3 sc = mix(vec3(0.5, 0.07, 0.05), mix(vec3(0.05, 0.16, 0.22), vec3(0.09, 0.2, 0.1), step(0.6, h21(vec2(id, 9.0)))), step(0.35, h21(vec2(id, 9.0))));
            float txt = step(0.52, vnoise(vec2(g21(id) + x * 5.0, 1.0))) * box1(q, vec2(bw * 0.22, 3.4), vec2(bw * 0.78, 3.66), aa) * step(0.25, fract(x * 3.2));
            col = mix(col, mix(sc, vec3(0.8, 0.76, 0.66), txt), band);
            gEm += band * mix(sc * 0.5, vec3(1.3, 1.1, 0.8), txt) * uNight * 1.6;
          }
        } else if (kind < 1.5) {
          col = vec3(0.24, 0.23, 0.22) * (0.6 + stain * 0.7) * (0.85 + 0.3 * vnoise(vWP.xz * 5.0)); gR = 0.95;
        } else if (kind < 2.5) {
          col = mix(wallA, vec3(0.5, 0.48, 0.45), 0.55) * (0.66 + stain * 0.5);
        } else {
          // Clay roof tiles.
          vec2 t = vec2(u / 0.26, v / 0.36);
          float row = floor(t.y), hx = fract(t.x) - 0.5, id = h21(vec2(floor(t.x), row) + vSeed * 50.0);
          float near = 1.0 - smoothstep(25.0, 90.0, dist);
          float curve = cos(hx * 3.14159);
          vec3 clay = uMed > 0.5 ? mix(vec3(0.42, 0.16, 0.08), vec3(0.58, 0.29, 0.16), id) : mix(vec3(0.13, 0.13, 0.14), vec3(0.2, 0.18, 0.18), id);
          col = clay * (0.65 + 0.5 * stain) * mix(0.8, 0.45 + 0.6 * curve, near) * mix(1.0, smoothstep(0.0, 0.14, fract(t.y)) * 0.6 + 0.4, near);
          vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
          gN = normalize(N + T * hx * 1.3 * near); gR = 0.8;
        }
        diffuseColor.rgb = col;
      }`);
    s.fragmentShader = swap(s.fragmentShader, '/** Look through the glass', 'float g21(float k) { return fract(k * 0.731) * 100.0; }\n      /** Look through the glass');
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = gR;');
    s.fragmentShader = swap(s.fragmentShader, '#include <metalnessmap_fragment>', 'float metalnessFactor = gM;');
    s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
    s.fragmentShader = swap(s.fragmentShader, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
    s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', /* glsl */ `
      { float g = mix(0.55, 1.0, smoothstep(-0.2, 3.0, vFace.x < 0.5 ? vFac.y : 3.0)) * gAo; reflectedLight.indirectDiffuse *= g; }`);
    atmo.haze(s);
  });
}

/** Six made-up brands for the city's advertising screens (2 × 3 atlas). */
function adTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 864;
  const g = c.getContext('2d')!;
  const W = 512, H = 288;
  const font = (px: number, w = 800) => `${w} ${px}px "Inter", "Segoe UI", system-ui, sans-serif`;
  const slot = (i: number, bg: [string, string], draw: () => void) => {
    g.save();
    g.translate((i % 2) * W, Math.floor(i / 2) * H);
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, bg[0]); gr.addColorStop(1, bg[1]);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    draw();
    g.restore();
  };
  const glow = (x: number, y: number, r: number, col: string) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, col); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); };
  const text = (t: string, x: number, y: number, px: number, col = '#fff', w = 800) => { g.fillStyle = col; g.font = font(px, w); g.fillText(t, x, y); };
  slot(0, ['#02131f', '#0a4a6b'], () => { glow(390, 130, 190, 'rgba(70,210,255,0.85)'); g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(390, 140, 62, 0, 7); g.fill(); g.fillStyle = '#06283b'; g.beginPath(); g.arc(412, 124, 58, 0, 7); g.fill(); text('LUMA', 34, 140, 82); text('see the night clearly', 38, 182, 27, '#9fe4ff', 500); });
  slot(1, ['#3a0412', '#d61f3f'], () => { for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(255,${120 + i * 14},90,${0.09 + i * 0.03})`; g.beginPath(); g.moveTo(180 + i * 40, 288); g.lineTo(330 + i * 40, 0); g.lineTo(350 + i * 40, 0); g.lineTo(200 + i * 40, 288); g.fill(); } text('RIDGE', 32, 128, 86); text('TYRES THAT HOLD ON', 36, 172, 28, '#ffd9c9', 600); });
  slot(2, ['#120327', '#5b1fb0'], () => { glow(256, 300, 330, 'rgba(255,80,200,0.75)'); for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * Math.random()})`; g.fillRect(20 + i * 18.6, 262 - Math.abs(Math.sin(i * 0.7) * 90) - 12, 9, Math.abs(Math.sin(i * 0.7) * 90) + 12); } text('HALO.FM', 34, 108, 78); });
  slot(3, ['#fff3df', '#ffb25c'], () => { glow(420, 90, 170, 'rgba(255,255,255,0.95)'); g.fillStyle = '#c14a10'; g.beginPath(); g.ellipse(410, 176, 58, 70, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillRect(352, 160, 116, 30); text('sunday', 34, 134, 92, '#7a2a06'); text('cold brewed orange', 38, 178, 30, '#a3480f', 600); });
  slot(4, ['#00110c', '#046b4b'], () => { g.strokeStyle = 'rgba(120,255,200,0.55)'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(230, 270 - i * 14); g.bezierCurveTo(330, 60 + i * 20, 420, 280 - i * 30, 530, 40 + i * 18); g.stroke(); } text('Tidal', 34, 130, 88, '#d8ffee'); text('energy from the sea', 38, 174, 28, '#8fe8c5', 500); });
  slot(5, ['#0c0d10', '#2f343d'], () => { glow(256, 260, 300, 'rgba(255,190,110,0.5)'); g.strokeStyle = '#ffd9a0'; g.lineWidth = 5; g.beginPath(); g.moveTo(40, 214); g.bezierCurveTo(130, 206, 160, 152, 250, 148); g.bezierCurveTo(330, 146, 372, 186, 474, 208); g.stroke(); text('VENTO', 32, 104, 74, '#fff', 300); text('built to be driven', 350, 104, 20, '#cdbb9f', 500); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
