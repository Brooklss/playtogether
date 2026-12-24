/**
 * Trees, palms, cacti and roadside grass.
 *
 * Trees are built like real ones: a tapered trunk with bark, and hundreds of
 * leaf clusters cut out of painted textures. Light shines through the leaves,
 * the whole tree sways, branches bob and leaves flutter in the gusts, and a
 * tree shakes when a car runs into it.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Atmosphere } from './atmosphere';
import { NOISE, extend, swap, type Look, type Shader } from './shading';

type V3 = [number, number, number];
export type PlantKind = 'broadleaf' | 'cherry' | 'pine' | 'snowPine' | 'palm' | 'cactus' | 'deadTree';
export const PLANTS = new Set<string>(['broadleaf', 'cherry', 'pine', 'snowPine', 'palm', 'cactus', 'deadTree']);

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * Triangle collector. `flex` per vertex: x sway with the trunk (0 root … 1 top),
 * y bobbing with the branch, z flutter, w occlusion (0 deep inside … 1 outside).
 */
class Mesher {
  p: number[] = []; n: number[] = []; u: number[] = []; f: number[] = []; i: number[] = [];
  vert(p: V3, n: V3, u: number, v: number, f: [number, number, number, number]) {
    this.p.push(...p); this.n.push(...n); this.u.push(u, v); this.f.push(...f);
    return this.p.length / 3 - 1;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('flex', new THREE.Float32BufferAttribute(this.f, 4));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), T = new THREE.Vector3();

/** Round tapering limb along a list of points. */
function limb(m: Mesher, pts: THREE.Vector3[], r0: number, r1: number, sides: number, H: number, flex0 = 0, flex1 = 0, flare = 0) {
  const rows: number[] = [];
  let len = 0;
  pts.forEach((p, k) => {
    T.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
    A.set(1, 0, 0);
    if (Math.abs(T.x) > 0.9) A.set(0, 0, 1);
    B.crossVectors(T, A).normalize();
    A.crossVectors(B, T);
    if (k) len += p.distanceTo(pts[k - 1]);
    const t = k / (pts.length - 1);
    const r = r0 + (r1 - r0) * t + flare * Math.exp(-len * 2.2);
    const start = m.p.length / 3;
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const nx = A.x * ca + B.x * sa, ny = A.y * ca + B.y * sa, nz = A.z * ca + B.z * sa;
      m.vert([p.x + nx * r, p.y + ny * r, p.z + nz * r], [nx, ny, nz], (s / sides) * Math.max(1, Math.round(r0 * 6)), len * 0.5, [Math.max(0, p.y / H) ** 1.6, flex0 + (flex1 - flex0) * t, 0, 0.55 + 0.45 * Math.min(1, p.y / 1.2)]);
    }
    rows.push(start);
  });
  for (let k = 0; k < rows.length - 1; k++) for (let s = 0; s < sides; s++) {
    const a = rows[k] + s, b = rows[k + 1] + s;
    m.i.push(a, a + 1, b, b, a + 1, b + 1);
  }
}

/** Flat cut-out quad; normals point away from `heart` so the crown shades as one round body. */
function card(m: Mesher, c: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, w: number, h: number, heart: THREE.Vector3, H: number, bob: number, ao: number, flip: boolean, clump?: THREE.Vector3) {
  const ids: number[] = [];
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = new THREE.Vector3().copy(c).addScaledVector(right, (x * w) / 2).addScaledVector(up, (y * h) / 2);
    const n = p.clone().sub(heart).normalize();
    if (clump) n.multiplyScalar(0.55).add(p.clone().sub(clump).normalize()).normalize();
    ids.push(m.vert([p.x, p.y, p.z], [n.x, n.y, n.z], flip ? 0.5 - x / 2 : x / 2 + 0.5, y / 2 + 0.5, [Math.max(0, p.y / H) ** 1.6, bob, 1, ao]));
  }
  m.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
}

interface PlantGeo { wood: THREE.BufferGeometry | null; leaves: THREE.BufferGeometry | null }

const smoothY = (y: number) => { const t = Math.min(1, Math.max(0, (y + 0.75) / 1.3)); return t * t * (3 - 2 * t); };

function broadleaf(lod: number): PlantGeo {
  const r = rng(4), wood = new Mesher(), leaves = new Mesher();
  const H = 9.4;
  const trunk = [0, 1, 2, 3, 4].map((k) => new THREE.Vector3((r() - 0.5) * 0.22 * k, k * 0.95, (r() - 0.5) * 0.22 * k));
  limb(wood, trunk, 0.3, 0.2, lod ? 6 : 10, H, 0, 0.05, 0.22);
  const top = trunk[4];
  const blobs: { c: THREE.Vector3; r: number }[] = [{ c: new THREE.Vector3(0.3, 7.5, -0.2), r: 1.55 }, { c: new THREE.Vector3(-0.5, 5.9, 0.4), r: 1.6 }];
  // An uneven ring of boughs: some reach far out, some stay short, gaps between.
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * 6.283 + (r() - 0.5) * 0.7, high = k % 3 === 0, d = high ? 1.1 + r() * 0.9 : 2.1 + r() * 1.25, y = high ? 6.7 + r() * 1.1 : 4.2 + r() * 1.7;
    blobs.push({ c: new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d), r: (high ? 1.0 : 0.95) + r() * 0.6 });
  }
  for (const b of blobs) {
    if (lod === 2) continue;
    const mid = top.clone().lerp(b.c, 0.5).add(new THREE.Vector3(0, -0.25, 0));
    limb(wood, [top.clone().add(new THREE.Vector3(0, -0.5, 0)), mid, b.c], 0.13, 0.03, lod ? 4 : 6, H, 0.05, 0.5);
  }
  const heart = new THREE.Vector3(0, 5.7, 0);
  const cards = [26, 11, 5][lod], size = [1.35, 2.05, 3.0][lod];
  for (const b of blobs) for (let k = 0; k < cards; k++) {
    // Spread over the surface of each clump.
    const y = 1 - (2 * (k + 0.5)) / cards, q = Math.sqrt(1 - y * y), f = k * 2.4 + r();
    const dir = new THREE.Vector3(Math.cos(f) * q, y * 0.78, Math.sin(f) * q);
    const c = b.c.clone().addScaledVector(dir, b.r * (0.72 + r() * 0.3));
    const nrm = dir.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.1)).normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), nrm).normalize();
    if (right.lengthSq() < 0.1) right.set(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(nrm, right).applyAxisAngle(nrm, r() * 6.28);
    right.crossVectors(up, nrm);
    const out = Math.min(1, c.distanceTo(heart) / 3.6);
    const s = size * (0.75 + r() * 0.5);
    // Undersides and the insides of clumps are dark; that is what gives a crown depth.
    const shade = (0.25 + 0.75 * out * out) * (0.62 + 0.38 * smoothY(dir.y)) * (0.78 + 0.22 * (c.y / H));
    card(leaves, c, right, up, s, s, heart, H, 0.35 + out * 0.6, shade, r() < 0.5, b.c);
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

function conifer(lod: number, seed: number): PlantGeo {
  const r = rng(seed), wood = new Mesher(), leaves = new Mesher();
  const H = 11.5;
  limb(wood, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.04, 4, 0.02), new THREE.Vector3(0, H * 0.96, 0)], 0.24, 0.025, lod ? 5 : 8, H, 0, 0.1, 0.12);
  const whorls = [30, 17, 10][lod], per = [7, 6, 4][lod];
  const heart = new THREE.Vector3(0, 0, 0);
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const y = 0.8 + t ** 0.94 * (H - 1.2);
    const L = ((1 - t) ** 0.8 * 2.8 + 0.4) * (0.82 + 0.18 * Math.cos(w * 2.7));
    const droop = 0.62 - t * 0.85; // low branches hang, high ones reach up
    const n = t > 0.93 ? 3 : per;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + w * 1.7 + r() * 0.5, len = L * (0.82 + r() * 0.32), width = len * [0.95, 1.1, 1.35][lod];
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x);
      heart.set(0, y - 0.9, 0);
      const segs = lod === 0 ? 3 : lod === 1 ? 2 : 1;
      let prev: number[] | null = null;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const c = new THREE.Vector3(dir.x * len * u, y - droop * len * u * u * 0.9 + (r() - 0.5) * 0.05, dir.z * len * u);
        const ids: number[] = [];
        for (const x of lod === 0 ? [-1, 0, 1] : [-1, 1]) {
          // Slight roof shape: twigs hang down on both sides.
          const p = c.clone().addScaledVector(side, (x * width) / 2);
          p.y -= Math.abs(x) * width * 0.24;
          const nn = p.clone().sub(heart).normalize().add(new THREE.Vector3(0, 0.55, 0)).normalize();
          ids.push(leaves.vert([p.x, p.y, p.z], [nn.x, nn.y, nn.z], x / 2 + 0.5, u * 0.97 + 0.015, [(p.y / H) ** 1.6, u * (0.5 + 0.5 * (1 - t)), 0.35, 0.28 + 0.72 * u ** 0.8]));
        }
        if (prev) for (let q = 0; q < ids.length - 1; q++) leaves.i.push(prev[q], prev[q + 1], ids[q], ids[q], prev[q + 1], ids[q + 1]);
        prev = ids;
      }
    }
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

function palm(lod: number): PlantGeo {
  const r = rng(12), wood = new Mesher(), leaves = new Mesher();
  const H = 8.6;
  const pts: THREE.Vector3[] = [];
  const steps = lod ? 5 : 9;
  for (let k = 0; k <= steps; k++) { const t = k / steps; pts.push(new THREE.Vector3(Math.sin(t * 1.5) * 0.9 * t, t * (H - 0.9), t * t * 0.3)); }
  limb(wood, pts, 0.2, 0.125, lod ? 6 : 10, H, 0, 0, 0.16);
  const top = pts[steps];
  const n = [30, 17, 10][lod], segs = [8, 5, 3][lod];
  for (let k = 0; k < n; k++) {
    const ring = k / n, a = k * 2.399, rise = 1.15 - ring * 1.75, len = 3.1 + r() * 0.9, w = 1.5 * [1, 1.15, 1.4][lod];
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x);
    let prev: number[] | null = null;
    let x = 0, y = 0, ang = rise;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const c = new THREE.Vector3(top.x + dir.x * x, top.y + y + 0.05, top.z + dir.z * x);
      const ids: number[] = [];
      for (const q of [-1, 0, 1]) {
        const p = c.clone().addScaledVector(side, (q * w) / 2);
        p.y -= Math.abs(q) * (0.24 + 0.2 * u);
        const nn = new THREE.Vector3(dir.x * Math.sin(ang) * -0.5 + side.x * q * 0.45, 0.9, dir.z * Math.sin(ang) * -0.5 + side.z * q * 0.45).normalize();
        ids.push(leaves.vert([p.x, p.y, p.z], [nn.x, nn.y, nn.z], q / 2 + 0.5, u * 0.98 + 0.01, [(top.y / H) ** 1.6, u * u, 0.3 * u, 0.45 + 0.55 * Math.min(1, u * 1.6)]));
      }
      if (prev) for (let q = 0; q < 2; q++) leaves.i.push(prev[q], prev[q + 1], ids[q], ids[q], prev[q + 1], ids[q + 1]);
      prev = ids;
      x += (Math.cos(ang) * len) / segs; y += (Math.sin(ang) * len) / segs;
      ang -= (1.75 + ring * 0.3) / segs;
    }
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

/** Columnar cactus with real ribs. */
function cactus(lod: number): PlantGeo {
  const m = new Mesher();
  const ribs = lod ? 7 : 13, H = 5;
  const column = (pts: THREE.Vector3[], R: number) => {
    const per = lod ? ribs * 2 : ribs * 4;
    const rows: number[] = [];
    pts.forEach((p, k) => {
      const t = k / (pts.length - 1);
      const rad = R * (t > 0.9 ? Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.1) ** 2)) * 0.96 + 0.04 : 0.86 + 0.14 * Math.sin(Math.min(1, t * 2.5) * 1.57));
      T.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
      A.set(1, 0, 0).addScaledVector(T, -T.x).normalize();
      B.crossVectors(T, A);
      rows.push(m.p.length / 3);
      for (let s = 0; s <= per; s++) {
        const a = (s / per) * 6.283185, w = Math.cos(a * ribs), rr = rad * (1 + 0.13 * w);
        const slope = Math.sin(a * ribs) * 0.13 * ribs * 0.75;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = A.x * (ca + sa * slope * -1) + B.x * (sa + ca * slope), ny = A.y * (ca - sa * slope) + B.y * (sa + ca * slope) + (t > 0.93 ? 0.8 : 0), nz = A.z * (ca - sa * slope) + B.z * (sa + ca * slope);
        const l = Math.hypot(nx, ny, nz);
        m.vert([p.x + (A.x * ca + B.x * sa) * rr, p.y + (A.y * ca + B.y * sa) * rr, p.z + (A.z * ca + B.z * sa) * rr], [nx / l, ny / l, nz / l], s / per, p.y * 0.5, [(Math.max(0, p.y) / H) ** 2 * 0.12, 0, 0, 0.42 + 0.58 * (w * 0.5 + 0.5)]);
      }
    });
    for (let k = 0; k < rows.length - 1; k++) for (let s = 0; s < per; s++) {
      const a = rows[k] + s, b = rows[k + 1] + s;
      m.i.push(a, a + 1, b, b, a + 1, b + 1);
    }
  };
  const line = (n: number, f: (t: number) => V3) => Array.from({ length: n }, (_, k) => new THREE.Vector3(...f(k / (n - 1))));
  column([...line(lod ? 5 : 9, (t) => [0, t * 4.5, 0]), ...[4.62, 4.74, 4.84, 4.91, 4.96, 4.99, 5].map((y) => new THREE.Vector3(0, y, 0))], 0.36);
  const arm = (s: number, y: number, h: number) => column([[0, y, 0], [s * 0.45, y + 0.02, 0], [s * 0.74, y + 0.16, 0], [s * 0.86, y + 0.48, 0], [s * 0.88, y + h * 0.7, 0], [s * 0.88, y + h * 0.9, 0], [s * 0.88, y + h * 0.97, 0], [s * 0.88, y + h, 0]].map((v) => new THREE.Vector3(v[0], v[1], v[2])), 0.23);
  arm(1, 1.9, 1.9);
  arm(-1, 2.5, 1.35);
  return { wood: m.build(), leaves: null };
}

function deadTree(lod: number): PlantGeo {
  const r = rng(21), wood = new Mesher(), leaves = new Mesher();
  const H = 5.5;
  const base = [0, 1, 2, 3].map((k) => new THREE.Vector3((r() - 0.4) * 0.35 * k, k * 0.75, (r() - 0.5) * 0.35 * k));
  limb(wood, base, 0.24, 0.13, lod ? 5 : 8, H, 0, 0, 0.16);
  const heart = new THREE.Vector3(0, 2, 0);
  for (let k = 0; k < (lod ? 5 : 8); k++) {
    const a = k * 2.4, el = 0.5 + r() * 0.7, L = 1.3 + r() * 1.1;
    const s = base[2 + (k % 2)].clone(), d = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const e = s.clone().addScaledVector(d, L);
    const mid = s.clone().lerp(e, 0.5).add(new THREE.Vector3(r() - 0.5, -0.15, r() - 0.5).multiplyScalar(0.35));
    limb(wood, [s, mid, e], 0.085, 0.022, lod ? 4 : 5, H, 0, 0.35);
    const up = e.clone().sub(mid).normalize(), side = new THREE.Vector3(-d.z, 0, d.x).normalize();
    for (const q of [0, 1.57]) {
      const right = side.clone().applyAxisAngle(up, q);
      card(leaves, e.clone().addScaledVector(up, 0.55), right, up, 1.8, 1.9, heart, H, 0.5, 0.9, q > 0);
    }
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

/** Cherry tree: short forked trunk and a wide, airy crown in tiers. */
function cherry(lod: number): PlantGeo {
  const r = rng(37), wood = new Mesher(), leaves = new Mesher(), H = 6.6;
  limb(wood, [0, 1, 2, 3].map((k) => new THREE.Vector3(Math.sin(k * 1.3) * 0.16, k * 0.62, (r() - 0.5) * 0.12 * k)), 0.27, 0.19, lod ? 6 : 10, H, 0, 0.04, 0.2);
  const fork = new THREE.Vector3(Math.sin(3.9) * 0.16, 1.8, 0), heart = new THREE.Vector3(0, 3.1, 0);
  const blobs: { c: THREE.Vector3; r: number }[] = [{ c: new THREE.Vector3(0.2, 5.5, 0), r: 1.15 }];
  for (let k = 0; k < 13; k++) {
    const a = k * 2.399 + r() * 0.5, tier = k % 3, d = [3.1, 2.3, 1.25][tier] * (0.82 + r() * 0.36), y = [3.2, 4.2, 5.0][tier] + (r() - 0.5) * 0.7;
    blobs.push({ c: new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d), r: [0.95, 1.05, 0.95][tier] + r() * 0.3 });
  }
  if (lod < 2) for (const b of blobs) limb(wood, [fork, fork.clone().lerp(b.c, 0.45).add(new THREE.Vector3((r() - 0.5) * 0.4, 0.25, (r() - 0.5) * 0.4)), b.c.clone().add(new THREE.Vector3(0, -0.15, 0))], 0.11, 0.025, lod ? 4 : 6, H, 0.05, 0.5);
  const cards = [24, 10, 4][lod], size = [1.05, 1.7, 2.6][lod];
  for (const b of blobs) for (let k = 0; k < cards; k++) {
    const y = 1 - (2 * (k + 0.5)) / cards, q = Math.sqrt(1 - y * y), f = k * 2.4 + r();
    const dir = new THREE.Vector3(Math.cos(f) * q, y * 0.55, Math.sin(f) * q), c = b.c.clone().addScaledVector(dir, b.r * (0.7 + r() * 0.4));
    const nrm = dir.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.2, r() - 0.5)).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(nrm).normalize();
    if (right.lengthSq() < 0.1) right.set(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(nrm, right).applyAxisAngle(nrm, r() * 6.28);
    right.crossVectors(up, nrm);
    const out = Math.min(1, c.distanceTo(heart) / 3.2), s = size * (0.75 + r() * 0.5);
    card(leaves, c, right, up, s, s, heart, H, 0.35 + out * 0.6, (0.45 + 0.55 * out) * (0.72 + 0.28 * smoothY(dir.y)), r() < 0.5, b.c);
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

const BUILD: Record<PlantKind, (lod: number) => PlantGeo> = {
  cherry, broadleaf, palm, cactus, deadTree, pine: (l) => conifer(l, 6), snowPine: (l) => conifer(l, 6),
};

// ------------------------------------------------------------------ shading

/** Shared wind + "a car just hit me" motion. Works on instanced meshes. */
function sway(s: Shader, look: Look, shake: { value: THREE.Vector4[] }, stiff: number, casters: boolean) {
  s.uniforms.uTime = look.time;
  s.uniforms.uWind = look.wind;
  s.uniforms.uShake = shake;
  s.vertexShader = swap(s.vertexShader, '#include <common>', /* glsl */ `
    #include <common>
    attribute vec4 flex; uniform float uTime; uniform vec2 uWind; uniform vec4 uShake[4];
    varying vec4 vFlex; varying vec3 vRoot;`);
  s.vertexShader = swap(s.vertexShader, casters ? '#include <begin_vertex>' : '#include <begin_vertex>', /* glsl */ `
    #include <begin_vertex>
    vFlex = flex;
    #ifdef USE_INSTANCING
      vec3 root = instanceMatrix[3].xyz; float sc = length(instanceMatrix[0].xyz);
      vRoot = root;
      vec3 wind = vec3(uWind.x, 0.0, uWind.y);
      float ph = dot(root.xz, vec2(0.071, 0.053)), t = uTime;
      float strong = length(uWind);
      // Gust front travels across the landscape; trunks follow slowly.
      float gust = 0.6 + 0.4 * sin(t * 0.9 - ph * 1.7) + 0.25 * sin(t * 2.1 - ph * 3.1);
      vec3 off = wind * flex.x * gust * ${stiff.toFixed(2)};
      off += vec3(sin(t * 1.7 + ph * 9.0), 0.0, cos(t * 1.4 + ph * 7.0)) * flex.x * 0.05 * strong * ${stiff.toFixed(2)};
      float bp = dot(position, vec3(1.9, 2.7, 2.3)) + ph * 20.0;
      off.y += sin(t * 2.6 + bp) * flex.y * 0.085 * strong;
      off.xz += wind.xz * flex.y * 0.09 * (1.0 + sin(t * 3.1 + bp));
      off += vec3(sin(t * 8.3 + bp * 4.0), cos(t * 9.7 + bp * 5.0), sin(t * 7.1 + bp * 3.0)) * flex.z * 0.022 * strong * gust;
      for (int i = 0; i < 4; i++) {
        vec4 k = uShake[i]; float age = t - k.z;
        if (age < 0.0 || age > 3.0 || distance(k.xy, root.xz) > 4.0) continue;
        float e = exp(-age * 2.3) * k.w;
        off.xz += vec2(sin(age * 17.0), cos(age * 14.0)) * e * (flex.x * 0.5 + flex.y * 0.25);
        off.y += sin(age * 23.0 + bp) * e * flex.y * 0.2;
      }
      // World offset → instance space.
      mat3 plantM = mat3(instanceMatrix);
      transformed += (off * plantM) / (sc * sc);
    #endif`);
}

interface LeafStyle { tint: THREE.Color; through: number; snow: number; alpha: number; /** Blossom instead of leaves: only the texture's light and dark is used. */ bloom?: boolean }
const BLOOM = 'c = mix(vec3(0.62, 0.22, 0.32), vec3(0.98, 0.7, 0.77), smoothstep(0.03, 0.3, dot(c, vec3(0.3, 0.6, 0.1))));';
const LEAF: Record<PlantKind, LeafStyle> = {
  broadleaf: { tint: new THREE.Color(0.92, 0.88, 0.78), through: 0.5, snow: 0, alpha: 0.42 },
  cherry: { tint: new THREE.Color(1, 1, 1), through: 0.55, snow: 0, alpha: 0.42, bloom: true },
  pine: { tint: new THREE.Color(1.5, 1.4, 1.1), through: 0.45, snow: 0, alpha: 0.35 },
  snowPine: { tint: new THREE.Color(1.05, 1.1, 1), through: 0.3, snow: 1, alpha: 0.35 },
  palm: { tint: new THREE.Color(0.82, 0.86, 0.72), through: 0.5, snow: 0, alpha: 0.4 },
  deadTree: { tint: new THREE.Color(1.1, 1, 0.9), through: 0, snow: 0, alpha: 0.4 },
  cactus: { tint: new THREE.Color(1, 1, 1), through: 0, snow: 0, alpha: 0.4 },
};

export class Foliage {
  private geo = new Map<string, PlantGeo>();
  private leafMat = new Map<PlantKind, THREE.Material>();
  private woodMat = new Map<PlantKind, THREE.Material>();
  private depthMat = new Map<PlantKind, THREE.Material>();
  private tex = new Map<string, THREE.Texture>();
  private shake = { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -100, 0)) };
  private nextShake = 0;
  grassMat: THREE.Material | null = null;
  grassGeo: THREE.BufferGeometry | null = null;

  constructor(private core: RenderCore, private look: Look, private atmo: Atmosphere) {}

  async load(assets: AssetLoader, kinds: Set<string>, grass: boolean) {
    const need = new Set<string>();
    if (kinds.has('broadleaf') || kinds.has('cherry')) need.add('leaf_c');
    if (kinds.has('pine') || kinds.has('snowPine')) need.add('pine_c');
    if (kinds.has('palm')) need.add('frond_c');
    if (kinds.has('deadTree')) need.add('twig_c');
    if ([...PLANTS].some((k) => kinds.has(k))) { need.add('bark_c'); need.add('bark_n'); }
    if (grass) need.add('tuft_c');
    await Promise.all([...need].map(async (n) => {
      const t = await assets.texture(`racing/tex/${n}.webp`, { srgb: !n.endsWith('_n'), repeat: n.startsWith('bark') });
      this.tex.set(n, t);
    }));
    if (grass) this.makeGrass();
  }

  geometry(kind: PlantKind, lod: number): PlantGeo {
    const l = Math.min(2, lod), key = `${kind === 'snowPine' ? 'pine' : kind}${l}`;
    let g = this.geo.get(key);
    if (!g) this.geo.set(key, (g = BUILD[kind](l)));
    return g;
  }

  /** A car ran into a tree. */
  hit(x: number, z: number, strength: number) {
    this.shake.value[this.nextShake].set(x, z, this.look.time.value, Math.min(1.4, strength));
    this.nextShake = (this.nextShake + 1) % 4;
  }

  leaves(kind: PlantKind): THREE.Material {
    let m = this.leafMat.get(kind);
    if (m) return m;
    const map = this.tex.get({ broadleaf: 'leaf_c', cherry: 'leaf_c', pine: 'pine_c', snowPine: 'pine_c', palm: 'frond_c', deadTree: 'twig_c', cactus: 'leaf_c' }[kind])!;
    const style = LEAF[kind];
    m = this.cutout(map, style, kind === 'palm' || kind === 'broadleaf' ? 0.55 : 0.8, style.bloom ? 'bloom' : 'leaf');
    this.leafMat.set(kind, m);
    return m;
  }

  /** Two-sided cut-out material with light shining through. */
  private cutout(map: THREE.Texture, st: LeafStyle, rough: number, key: string): THREE.Material {
    const msaa = this.core.preset.msaa > 0;
    const m = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: rough, metalness: 0, alphaTest: msaa ? 0.02 : st.alpha, alphaToCoverage: msaa, envMapIntensity: 0.8 });
    const u = { uTint: { value: st.tint }, uThrough: { value: st.through }, uSnow: { value: st.snow }, uCut: { value: st.alpha }, uSunC: { value: this.atmo.air.sunColor.clone().multiplyScalar(this.atmo.air.sunIntensity) } };
    const size = map.image as { width: number; height: number };
    return extend(this.core, m, `${key}-${msaa}`, (s) => {
      Object.assign(s.uniforms, u);
      s.uniforms.uTexel = { value: new THREE.Vector2(size.width / 2, size.height) };
      sway(s, this.look, this.shake, 0.55, false);
      s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>\n varying vec4 vFlex; varying vec3 vRoot; uniform vec3 uTint, uSunC; uniform float uThrough, uSnow, uCut; uniform vec2 uTexel; ${NOISE}`);
      // Texture = colour on the left half, shape on the right half.
      s.fragmentShader = swap(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
        vec2 half1 = vec2(clamp(vMapUv.x, 0.004, 0.996) * 0.5, vMapUv.y);
        vec4 leafC = texture2D(map, half1);
        float shape = texture2D(map, half1 + vec2(0.5, 0.0)).g;
        // Shapes shrink in small mip levels; compensate so far trees stay dense.
        vec2 dx = dFdx(vMapUv * uTexel), dy = dFdy(vMapUv * uTexel);
        float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        shape *= 1.0 + mip * 0.3;
        float vary = h21(floor(vRoot.xz * 3.0));
        ${st.bloom ? `{ vec3 c = leafC.rgb; ${BLOOM} leafC.rgb = mix(c, vec3(0.95, 0.86, 0.87), step(0.78, vary) * 0.7); }` : ''}
        diffuseColor.rgb *= leafC.rgb * uTint * mix(vec3(0.86, 0.95, 0.9), vec3(1.16, 1.02, 0.86), vary);
        diffuseColor.a = ${msaa ? 'clamp((shape - uCut) / max(fwidth(shape), 0.0001) + 0.5, 0.0, 1.0)' : 'shape'};`);
      s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_begin>', /* glsl */ `
        // The crown is lit as one body, so both sides of a leaf use the same normal.
        vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;
        float faceDirection = 1.0;
        if (uSnow > 0.0) {
          vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          float lay = smoothstep(0.62, 1.05, dot(normal, up) * 0.6 + vFlex.w * 0.45 + (leafC.g - 0.12) * 1.8 + (vnoise(vMapUv * 19.0 + vRoot.xz) - 0.5) * 1.1);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.87, 0.95), lay * uSnow * 0.92);
        }`);
      s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', /* glsl */ `
        {
          float inside = vFlex.w;
          reflectedLight.indirectDiffuse *= inside; reflectedLight.indirectSpecular *= inside * 0.6;
          reflectedLight.directDiffuse *= mix(0.55, 1.0, inside); reflectedLight.directSpecular *= inside * 0.6;
          // Sunlight glowing through thin leaves when you look towards the sun.
          vec3 V = normalize(vViewPosition), Ls = (viewMatrix * vec4(aSun, 0.0)).xyz;
          float back = pow(saturate(dot(-V, Ls)), 3.0) * 0.55 + saturate(-dot(normal, Ls)) * 0.24;
          reflectedLight.directDiffuse += diffuseColor.rgb * ${st.bloom ? 'vec3(1.15, 0.9, 0.95)' : 'vec3(1.1, 1.15, 0.5)'} * uSunC * back * uThrough * inside * inside * 0.55;
        }`);
      this.atmo.haze(s);
    });
  }

  wood(kind: PlantKind): THREE.Material {
    let m = this.woodMat.get(kind);
    if (m) return m;
    const green = kind === 'cactus';
    const tint = { broadleaf: '#a5a39b', cherry: '#7d6a63', pine: '#9c8672', snowPine: '#8d8078', palm: '#b9b3a6', deadTree: '#cbbba8', cactus: '#33482a' }[kind];
    const mat = new THREE.MeshStandardMaterial({ color: tint, map: green ? null : this.tex.get('bark_c'), normalMap: green ? null : this.tex.get('bark_n'), roughness: green ? 0.6 : 0.9, envMapIntensity: 0.8 });
    m = extend(this.core, mat, `wood-${green}`, (s) => {
      sway(s, this.look, this.shake, 0.55, false);
      s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>\n varying vec4 vFlex; varying vec3 vRoot; ${NOISE}`);
      s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0', 'unpackN(texture2D( normalMap, vNormalMapUv ).xy)'));
      s.fragmentShader = swap(s.fragmentShader, 'void main() {', 'vec3 unpackN(vec2 p) { vec2 q = p * 2.0 - 1.0; return vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))); }\nvoid main() {');
      if (green) {
        // Pale spines along the ribs.
        s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', `diffuseColor.rgb = mix(diffuseColor.rgb * 0.6, diffuseColor.rgb * 1.15, vFlex.w);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.55, 0.38), smoothstep(0.92, 1.0, vFlex.w) * 0.4);`);
      }
      s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vFlex.w; reflectedLight.indirectSpecular *= vFlex.w;');
      this.atmo.haze(s);
    });
    this.woodMat.set(kind, m);
    return m;
  }

  /** Shadow shapes: leaves must be cut out and sway in the shadow as well. */
  leafDepth(kind: PlantKind): THREE.Material {
    let m = this.depthMat.get(kind);
    if (m) return m;
    const src = this.leaves(kind) as THREE.MeshStandardMaterial;
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: src.map, alphaTest: 0.4, side: THREE.DoubleSide });
    d.onBeforeCompile = (s) => {
      sway(s, this.look, this.shake, 0.55, true);
      s.fragmentShader = swap(s.fragmentShader, '#include <map_fragment>', 'diffuseColor.a = texture2D(map, vec2(vMapUv.x * 0.5 + 0.5, vMapUv.y)).g * 1.25;');
    };
    d.customProgramCacheKey = () => 'leaf-depth';
    this.depthMat.set(kind, d);
    return d;
  }

  // ---------------------------------------------------------------- far trees

  private pictures: THREE.WebGLRenderTarget[] = [];

  /**
   * A flat picture of the whole tree for use far away: the near model is
   * photographed once from the side, then drawn on a card facing the camera.
   */
  impostor(kind: PlantKind): { geo: THREE.BufferGeometry; mat: THREE.Material; height: number } {
    const g = this.geometry(kind, 0);
    const box = new THREE.Box3();
    for (const q of [g.wood, g.leaves]) if (q) { q.computeBoundingBox(); box.union(q.boundingBox!); }
    const H = box.max.y, half = Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z);
    const rt = new THREE.WebGLRenderTarget(256, 256 * Math.min(2, Math.max(1, Math.round(H / half / 2))), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.pictures.push(rt);
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-half, half, H, 0, 0.1, 60);
    cam.position.set(0, 0, 30);
    const shot = (map: THREE.Texture | null, leaf: boolean, tint: THREE.Color, snow: number, bloom = false) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { map: { value: map }, uTint: { value: tint }, uSnow: { value: snow } },
      vertexShader: 'attribute vec4 flex; varying vec2 vUv; varying vec4 vFlex; varying vec3 vN; void main(){ vUv = uv; vFlex = flex; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec3 uTint; uniform float uSnow; varying vec2 vUv; varying vec4 vFlex; varying vec3 vN; ${NOISE}
        void main() {
          ${leaf ? `vec2 h = vec2(clamp(vUv.x, 0.004, 0.996) * 0.5, vUv.y); if (texture2D(map, h + vec2(0.5, 0.0)).g < 0.36) discard; vec3 c = texture2D(map, h).rgb * uTint; ${bloom ? BLOOM : ''}
          c = mix(c, vec3(0.82, 0.87, 0.95), uSnow * 0.92 * smoothstep(0.62, 1.05, vN.y * 0.6 + vFlex.w * 0.45 + (vnoise(vUv * 19.0) - 0.5) * 1.1));`
          : 'vec3 c = uTint * (map1 ? texture2D(map, vUv).rgb : vec3(1.0));'.replace('map1', map ? 'true' : 'false')}
          gl_FragColor = vec4(c * mix(0.35, 1.0, vFlex.w), 1.0);
        }`,
    });
    const mats: THREE.Material[] = [];
    if (g.wood) { const w = this.wood(kind) as THREE.MeshStandardMaterial; const m = shot(w.map, false, w.color, 0); mats.push(m); scene.add(new THREE.Mesh(g.wood, m)); }
    if (g.leaves) {
      const l = this.leaves(kind) as THREE.MeshStandardMaterial;
      const m = shot(l.map, true, LEAF[kind].tint, LEAF[kind].snow, LEAF[kind].bloom);
      mats.push(m);
      scene.add(new THREE.Mesh(g.leaves, m));
    }
    const r = this.core.renderer, old = r.getRenderTarget(), color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, cam);
    r.setRenderTarget(old);
    r.setClearColor(color, alpha);
    for (const m of mats) m.dispose();

    const geo = new THREE.PlaneGeometry(half * 2, H).translate(0, H / 2, 0);
    const msaa = this.core.preset.msaa > 0;
    const mat = extend(this.core, new THREE.MeshStandardMaterial({ map: rt.texture, roughness: 0.9, alphaTest: msaa ? 0.02 : 0.4, alphaToCoverage: msaa }), `far-tree-${msaa}`, (s) => {
      s.uniforms.uCam = this.look.camPos;
      s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n uniform vec3 uCam; varying vec3 vSide; varying float vVary;');
      s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
        vec3 transformed = position;
        #ifdef USE_INSTANCING
          vec3 root = instanceMatrix[3].xyz; float sc = length(instanceMatrix[0].xyz);
          vec2 to = normalize(uCam.xz - root.xz);
          vec3 wp = vec3(to.y, 0.0, -to.x) * position.x + vec3(0.0, position.y, 0.0);
          // Mirror half of them so neighbours differ.
          vVary = fract(dot(root.xz, vec2(0.137, 0.271)));
          transformed = (wp * mat3(instanceMatrix)) / (sc * sc);
          vSide = vec3(to.x, 0.0, to.y);
        #endif`);
      s.fragmentShader = swap(s.fragmentShader, '#include <common>', '#include <common>\n varying vec3 vSide; varying float vVary;');
      s.fragmentShader = swap(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
        vec2 fuv = vec2(vVary > 0.5 ? vMapUv.x : 1.0 - vMapUv.x, vMapUv.y);
        vec4 ph = texture2D(map, fuv);
        diffuseColor.rgb = ph.rgb / max(ph.a, 0.02) * mix(vec3(0.86, 0.95, 0.9), vec3(1.16, 1.02, 0.86), fract(vVary * 7.3));
        diffuseColor.a = ${msaa ? 'clamp((ph.a - 0.34) / max(fwidth(ph.a), 0.0001) + 0.5, 0.0, 1.0)' : 'ph.a'};`);
      s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_begin>', /* glsl */ `
        vec3 sideW = vec3(vSide.z, 0.0, -vSide.x);
        vec3 nw = normalize(sideW * (vMapUv.x * 2.0 - 1.0) * 0.9 + vSide * 0.55 + vec3(0.0, (vMapUv.y - 0.35) * 0.9, 0.0));
        vec3 normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;`);
      this.atmo.haze(s);
    });
    this.owned.push(mat);
    return { geo, mat, height: H };
  }
  private owned: THREE.Material[] = [];

  // ---------------------------------------------------------------- grass

  private makeGrass() {
    const m = new Mesher();
    // Two crossed cards; normals point up so tufts blend into the lawn.
    for (let k = 0; k < 2; k++) {
      const a = (k / 2) * Math.PI + 0.3, c = Math.cos(a) * 0.55, s = Math.sin(a) * 0.55;
      const ids = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => m.vert([x * c, y * 0.4, x * s], [0, 1, 0], x / 2 + 0.5, y * 0.98, [0, y, 0, 0.45 + 0.55 * y]));
      m.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }
    this.grassGeo = m.build();
    const map = this.tex.get('tuft_c')!;
    const msaa = this.core.preset.msaa > 0;
    const mat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85, alphaTest: msaa ? 0.02 : 0.4, alphaToCoverage: msaa, vertexColors: false, envMapIntensity: 0.8 });
    const sun = this.atmo.air.sunColor.clone().multiplyScalar(this.atmo.air.sunIntensity);
    this.grassMat = extend(this.core, mat, `tuft-${msaa}`, (s) => {
      Object.assign(s.uniforms, { uTime: this.look.time, uWind: this.look.wind, uCar: this.look.carPos, uCam: this.look.camPos, uSunC: { value: sun } });
      s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n attribute vec4 flex; uniform float uTime; uniform vec2 uWind; uniform vec4 uCar; uniform vec3 uCam; varying vec4 vFlex; varying float vVary;');
      s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vFlex = flex;
        vec3 root = instanceMatrix[3].xyz; float sc = length(instanceMatrix[1].xyz);
        float far = distance(root, uCam);
        // Shrink into the ground with distance instead of popping.
        transformed.y *= 1.0 - smoothstep(40.0, 62.0, far);
        float ph = dot(root.xz, vec2(0.35, 0.21));
        vVary = fract(ph * 7.31);
        vec2 b = uWind * (0.14 + 0.13 * sin(uTime * 2.3 - ph) + 0.06 * sin(uTime * 5.7 - ph * 2.7));
        // Air dragged along by passing cars flattens it.
        vec2 away = root.xz - uCar.xz; float dc = length(away);
        b += normalize(away + 1e-4) * uCar.w * exp(-dc * dc * 0.045) * (0.75 + 0.25 * sin(uTime * 24.0 + ph * 9.0));
        vec3 off = vec3(b.x, -dot(b, b) * 0.7, b.y) * flex.y;
        transformed += (off * mat3(instanceMatrix)) / (sc * sc);`);
      s.fragmentShader = swap(s.fragmentShader, '#include <common>', '#include <common>\n varying vec4 vFlex; varying float vVary; uniform vec3 uSunC;');
      s.fragmentShader = swap(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
        vec2 half1 = vec2(clamp(vMapUv.x, 0.004, 0.996) * 0.5, vMapUv.y);
        vec4 leafC = texture2D(map, half1); float shape = texture2D(map, half1 + vec2(0.5, 0.0)).g;
        diffuseColor.rgb *= leafC.rgb * mix(vec3(1.05, 1.12, 0.85), vec3(1.6, 1.36, 0.95), vVary);
        diffuseColor.a = ${msaa ? 'clamp((shape - 0.38) / max(fwidth(shape), 0.0001) + 0.5, 0.0, 1.0)' : 'shape'};`);
      s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
      s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', /* glsl */ `
        reflectedLight.indirectDiffuse *= vFlex.w; reflectedLight.directDiffuse *= vFlex.w; reflectedLight.indirectSpecular *= 0.3; reflectedLight.directSpecular *= 0.3;
        { vec3 V = normalize(vViewPosition), Ls = (viewMatrix * vec4(aSun, 0.0)).xyz;
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.2, 0.5) * uSunC * pow(saturate(dot(-V, Ls)), 3.0) * vFlex.w * 0.22; }`);
      this.atmo.haze(s);
    });
  }

  dispose() {
    for (const g of this.geo.values()) { g.wood?.dispose(); g.leaves?.dispose(); }
    for (const m of [...this.leafMat.values(), ...this.woodMat.values(), ...this.depthMat.values()]) m.dispose();
    for (const m of this.owned) m.dispose();
    for (const p of this.pictures) p.dispose();
    this.grassGeo?.dispose();
    this.grassMat?.dispose();
  }
}
