/**
 * What makes the stages look like real places:
 *   - photographed surfaces (public/duel/tex), packed into two picture arrays so
 *     that a whole set with concrete, brick, steel and rust is one draw call
 *   - light captured in real places (public/duel/env), graded for each stage:
 *     it lights the heroes, fills the shadows of the set and shows in everything
 *     that shines
 *   - `Occ`, a coarse solid copy of a set that lamps are traced through once,
 *     when the stage is built: real shadows and dark corners for free
 *
 * The files are loaded with `loadReal` (through the platform's loader, so they
 * count in the loading bar); packing them is done bit by bit with `packReal`.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';

/** The photographed surfaces, in the order of the picture arrays, and the metres one picture covers. */
export const SURFACES = ['concrete_floor_worn_001', 'worn_asphalt', 'metal_plate', 'dirty_carpet', 'painted_concrete', 'rusty_metal_02', 'factory_wall', 'red_brick_03'] as const;
const METRES = [2.6, 2.2, 1.4, 1.1, 2.6, 1.7, 2.2, 1.05];
/** Mean colours are taken out (a surface's paint says how light it is); this is where they are put. */
export const MEAN = 0.3;
const S = 512, F = 1024, N = SURFACES.length;

type Pic = CanvasImageSource & { width: number; height: number };
const pics = new Map<string, Pic>();
const hdrs = new Map<string, THREE.DataTexture>();
export const PLACES = ['rooftop_night', 'hansaplatz', 'autoshop_01', 'studio_small_08'] as const;
export type Place = (typeof PLACES)[number];

let job: Promise<void> | null = null;
/** Light only (the customise page needs no stage), or everything. */
export function loadReal(assets: AssetLoader, all = true): Promise<void> {
  const light = Promise.all((all ? PLACES : (['studio_small_08'] as const)).map(async (n) => {
    if (!hdrs.has(n)) try { hdrs.set(n, await assets.hdr(`duel/env/${n}.hdr`)); } catch (e) { console.warn(`[duel] no light from "${n}"`, e); }
  }));
  if (!all) return light.then(() => undefined);
  job ??= Promise.all(SURFACES.flatMap((n) => ['diff', 'nor', 'arm'].map(async (m) => {
    try { pics.set(`${n}_${m}`, (await assets.texture(`duel/tex/${n}_${m}.webp`, { srgb: false })).image as Pic); } catch (e) { job = null; console.warn(`[duel] surface "${n}" is missing`, e); }
  }))).then(() => undefined);
  return Promise.all([light, job]).then(() => undefined);
}

// ---------------------------------------------------------------- surfaces

interface Pair { a: Uint8Array<ArrayBuffer>; b: Uint8Array<ArrayBuffer> }
let sheet: Pair | null = null, packed = 0;
const floors = new Map<string, Pair>();
let canvas: HTMLCanvasElement | null = null;

function pixels(name: string, size: number, grey: [number, number, number]): Uint8ClampedArray {
  canvas ??= document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!, p = pics.get(name);
  if (p) g.drawImage(p, 0, 0, size, size); else { g.fillStyle = `rgb(${grey.join(',')})`; g.fillRect(0, 0, size, size); }
  return g.getImageData(0, 0, size, size).data;
}
const LIN = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const gamma = new Uint8Array(4097).map((_, i) => { const v = i / 4096; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });

/** a: colour (mean taken out), ambient occlusion. b: bumps x and y, roughness, metalness. Rows are turned round: v goes up. */
function pack(name: string, size: number, out: Pair, at: number) {
  const n = size * size, d = pixels(`${name}_diff`, size, [128, 128, 128]).slice(), o = pixels(`${name}_nor`, size, [128, 128, 255]).slice(), m = pixels(`${name}_arm`, size, [255, 180, 0]);
  // Green paint becomes grey, so that it can be painted any colour; plaster and rust under it keep theirs.
  const paint = name === 'painted_concrete' || name === 'factory_wall', cool = name === 'metal_plate' || name === 'worn_asphalt' || name === 'dirty_carpet';
  let sum = 0;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let r = LIN[d[i * 4]], g = LIN[d[i * 4 + 1]], b = LIN[d[i * 4 + 2]];
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (paint) { const k = Math.min(1, Math.max(0, (g - Math.max(r, b)) / (l + 0.01) * 6)), q = l * 1.05; r += (q - r) * k; g += (q - g) * k; b += (q - b) * k; }
    if (cool) { r += (l - r) * 0.75; g += (l - g) * 0.75; b += (l - b) * 0.75; }
    c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; sum += l;
  }
  const k = MEAN / Math.max(1e-4, sum / n) * 4096;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, q = (at + (size - 1 - y) * size + x) * 4;
    out.a[q] = gamma[Math.min(4096, c[i * 3] * k) | 0]; out.a[q + 1] = gamma[Math.min(4096, c[i * 3 + 1] * k) | 0]; out.a[q + 2] = gamma[Math.min(4096, c[i * 3 + 2] * k) | 0]; out.a[q + 3] = m[i * 4];
    out.b[q] = o[i * 4]; out.b[q + 1] = o[i * 4 + 1]; out.b[q + 2] = m[i * 4 + 1]; out.b[q + 3] = m[i * 4 + 2];
  }
}
/** Pack the next picture. True when all are done. Safe to call at any time, any number of times. */
export function packReal(): boolean {
  if (packed >= N) return true;
  sheet ??= { a: new Uint8Array(S * S * 4 * N), b: new Uint8Array(S * S * 4 * N) };
  pack(SURFACES[packed], S, sheet, S * S * packed);
  return ++packed >= N;
}
function arrays(): Pair { while (!packReal()) { /* the rest at once */ } return sheet!; }

const kept = new Map<string, THREE.Texture>();
const set = (t: THREE.Texture, srgb: boolean, aniso: number) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
};
const keep = (k: string, make: () => THREE.Texture) => { let t = kept.get(k); if (!t) kept.set(k, (t = make())); return t; };
/** The two picture arrays all sets share. They are kept for the session. */
export const surfaceArrays = () => {
  const p = arrays();
  return { a: keep('a', () => set(new THREE.DataArrayTexture(p.a, S, S, N), true, 2)), b: keep('b', () => set(new THREE.DataArrayTexture(p.b, S, S, N), false, 1)) };
};
/** One surface at full size, for a floor. */
export function floorPair(name: (typeof SURFACES)[number]) {
  const get = () => { let p = floors.get(name); if (!p) { p = { a: new Uint8Array(F * F * 4), b: new Uint8Array(F * F * 4) }; pack(name, F, p, 0); floors.set(name, p); } return p; };
  return { a: keep(`${name}/a`, () => set(new THREE.DataTexture(get().a, F, F), true, 4)), b: keep(`${name}/b`, () => set(new THREE.DataTexture(get().b, F, F), false, 1)) };
}
export const packFloor = (name: (typeof SURFACES)[number]) => { floorPair(name); };

// ---------------------------------------------------------------- cloth and wear

const CLOTH = 256;
let cloth: THREE.DataTexture | null = null;
/**
 * The picture every suit and costume is worn and creased with (it tiles):
 * red = creases (height), green = fine grain, blue = stains and wear, alpha = scratches.
 */
export function clothTexture(): THREE.DataTexture {
  if (cloth) return cloth;
  const n = CLOTH, d = new Uint8Array(n * n * 4);
  const h = (x: number, y: number, s: number) => { let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); v = Math.imul(v ^ (v >>> 13), 1103515245); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
  const noise = (u: number, v: number, fx: number, fy: number, s: number) => { const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), w = (k: number, m: number) => ((k % m) + m) % m, X = w(i, fx), Y = w(j, fy), X1 = w(i + 1, fx), Y1 = w(j + 1, fy); return (h(X, Y, s) * (1 - p) + h(X1, Y, s) * p) * (1 - q) + (h(X, Y1, s) * (1 - p) + h(X1, Y1, s) * p) * q; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, w1 = noise(u, v, 3, 3, 1) - 0.5, w2 = noise(u, v, 4, 4, 2) - 0.5, U = u + w1 * 0.16, V = v + w2 * 0.16;
    const f = (a: number) => 1 - Math.abs(a * 2 - 1), c = Math.pow(f(noise(U, V, 3, 7, 3)), 1.6) * 0.55 + Math.pow(f(noise(U, V, 6, 13, 4)), 1.8) * 0.3 + noise(u, v, 9, 9, 5) * 0.15;
    const g = noise(u, v, 64, 64, 6) * 0.5 + noise(u, v, 128, 128, 7) * 0.5, st = noise(u, v, 4, 4, 8) * 0.45 + noise(U, V, 9, 9, 9) * 0.3 + noise(u, v, 26, 26, 10) * 0.25;
    const sc = Math.pow(f(noise(U * 1, V, 5, 48, 11)), 26) * noise(u, v, 11, 5, 12) + Math.pow(f(noise(u, V, 44, 5, 13)), 30) * noise(u, v, 5, 12, 14);
    const o = (y * n + x) * 4; d[o] = 255 * c; d[o + 1] = 255 * g; d[o + 2] = 255 * st; d[o + 3] = 255 * Math.min(1, sc * 1.3);
  }
  cloth = new THREE.DataTexture(d, n, n); set(cloth, false, 4);
  return cloth;
}

/** GLSL: how many pictures of each surface go into a metre. */
export const SCALES = `const float SCALE[${N}] = float[${N}](${METRES.map((m) => (1 / m).toFixed(4)).join(', ')});\n`;

// ---------------------------------------------------------------- light

export interface Grade {
  /** Turn the place round (0…1), so that its lamps are where the stage's are. */
  turn?: number;
  /** 0 = grey … 1 = as captured. */
  sat?: number;
  /** Colour of what is above the horizon, and below it. */
  sky?: string; ground?: string;
  /** Lamps are never brighter than this many times the mean. */
  max?: number;
  /** Extra darkness of the open sky against the lamps: 1 = as captured, 2 = squared. */
  contrast?: number;
}
export interface PlaceLight {
  /** For reflections and as `scene.environment`; null on Low. */
  env: THREE.Texture | null;
  /** Light arriving on a surface that faces +x, -x, +y, -y, +z, -z (r, g, b each); the mean of all is 1. */
  cube: Float32Array;
}
const lights = new Map<string, PlaceLight>();

export function placeLight(core: RenderCore, name: Place, g: Grade): PlaceLight {
  const key = `duel-${name}-${JSON.stringify(g)}-${core.preset.envReflections}`, had = lights.get(key);
  if (had) return had;
  const src = hdrs.get(name), W = src?.image.width ?? 64, H = src?.image.height ?? 32, half = src?.image.data as Uint16Array | undefined;
  const px = new Float32Array(W * H * 3), sky = new THREE.Color(g.sky ?? '#ffffff'), gnd = new THREE.Color(g.ground ?? '#808080'), sat = g.sat ?? 1, con = g.contrast ?? 1, roll = Math.round((g.turn ?? 0) * W);
  let mean = 0, w = 0;
  for (let y = 0; y < H; y++) { const s = Math.sin((y + 0.5) / H * Math.PI); for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; mean += half ? (THREE.DataUtils.fromHalfFloat(half[o]) + THREE.DataUtils.fromHalfFloat(half[o + 1]) + THREE.DataUtils.fromHalfFloat(half[o + 2])) / 3 * s : s; w += s; } }
  mean = Math.max(1e-4, mean / w);
  const top = g.max ?? 40;
  let after = 0;
  for (let y = 0; y < H; y++) { const s = Math.sin((y + 0.5) / H * Math.PI), up = THREE.MathUtils.smoothstep(H / 2 - y, -H * 0.03, H * 0.03); for (let x = 0; x < W; x++) {
    const o = (y * W + ((x + roll) % W + W) % W) * 4, q = (y * W + x) * 3;
    let r = 1, G = 1, b = 1; if (half) { r = THREE.DataUtils.fromHalfFloat(half[o]) / mean; G = THREE.DataUtils.fromHalfFloat(half[o + 1]) / mean; b = THREE.DataUtils.fromHalfFloat(half[o + 2]) / mean; }
    let l = Math.max(1e-5, r * 0.2126 + G * 0.7152 + b * 0.0722);
    const want = Math.min(top, l < 1 ? l ** con : l), k = want / l; r *= k; G *= k; b *= k; l = want;
    px[q] = (l + (r - l) * sat) * (gnd.r + (sky.r - gnd.r) * up); px[q + 1] = (l + (G - l) * sat) * (gnd.g + (sky.g - gnd.g) * up); px[q + 2] = (l + (b - l) * sat) * (gnd.b + (sky.b - gnd.b) * up);
    after += (px[q] + px[q + 1] + px[q + 2]) / 3 * s;
  } }
  const norm = w / Math.max(1e-4, after), cube = new Float32Array(18), wt = new Float32Array(6), data = new Uint16Array(W * H * 4), one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < H; y++) { const th = (y + 0.5) / H * Math.PI, st = Math.sin(th), dy = Math.cos(th); for (let x = 0; x < W; x++) {
    const q = (y * W + x) * 3, ph = ((x + 0.5) / W - 0.5) * 6.28319, dx = Math.cos(ph) * st, dz = Math.sin(ph) * st, d = [dx, -dx, dy, -dy, dz, -dz];
    for (let c = 0; c < 3; c++) { px[q + c] = Math.max(0, px[q + c] * norm); data[(y * W + x) * 4 + c] = THREE.DataUtils.toHalfFloat(Math.min(60000, px[q + c])); }
    data[(y * W + x) * 4 + 3] = one;
    for (let f = 0; f < 6; f++) if (d[f] > 0) { const k = d[f] * st; wt[f] += k; for (let c = 0; c < 3; c++) cube[f * 3 + c] += px[q + c] * k; }
  } }
  for (let f = 0; f < 6; f++) for (let c = 0; c < 3; c++) cube[f * 3 + c] /= wt[f];
  let env: THREE.Texture | null = null;
  if (core.preset.envReflections) {
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter);
    t.flipY = true; t.needsUpdate = true;
    env = core.hdriEnvironment(t, key); t.dispose();
  }
  const out = { env, cube };
  lights.set(key, out);
  return out;
}
/** How many steps of blur the reflections have (three's prefiltered cube). */
export const envLod = (t: THREE.Texture | null) => { const w = (t?.image as { width?: number } | undefined)?.width ?? 64; return Math.max(1, Math.log2(w) - 3); };

// ---------------------------------------------------------------- shadows of the set

const X0 = -18, Y0 = 0, Z0 = -20, CELL = 0.2, NX = 180, NY = 55, NZ = 136;
/** A coarse solid copy of a set: which 20 cm cubes have something in them. */
export class Occ {
  private g = new Uint8Array(NX * NY * NZ);
  /** Triangles for which `skip(vertex)` is true let light through. */
  mark(P: ArrayLike<number>, idx: ArrayLike<number>, skip: (v: number) => boolean) {
    const g = this.g;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      if (skip(idx[t])) continue;
      if (Math.min(P[a + 2], P[b + 2], P[c + 2]) > 4 || Math.max(P[a + 2], P[b + 2], P[c + 2]) < Z0) continue;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const n = Math.min(60, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) / 0.16)) || 1;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, x = ((P[a] + ux * u + vx * v - X0) / CELL) | 0, y = ((P[a + 1] + uy * u + vy * v - Y0) / CELL) | 0, z = ((P[a + 2] + uz * u + vz * v - Z0) / CELL) | 0;
        if (x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ) g[(y * NZ + z) * NX + x] = 1;
      }
    }
  }
  /** Can light pass from a to b? The first and last bit of the way are free. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number, near = 0.3, far = 0.45): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.sqrt(dx * dx + dy * dy + dz * dz), g = this.g;
    if (L < near + far) return true;
    const st = CELL * 0.95 / L, end = 1 - far / L;
    for (let t = near / L; t < end; t += st) {
      const x = (ax + dx * t - X0) / CELL, y = (ay + dy * t - Y0) / CELL, z = (az + dz * t - Z0) / CELL;
      if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) continue;
      if (g[((y | 0) * NZ + (z | 0)) * NX + (x | 0)]) return false;
    }
    return true;
  }
  /** How open the half space above a surface is, 0…1. */
  open(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    let o = 0;
    const sx = x + nx * 0.24, sy = y + ny * 0.24, sz = z + nz * 0.24;
    for (const d of DIRS) {
      let vx = d[0], vy = d[1], vz = d[2]; const k = vx * nx + vy * ny + vz * nz;
      if (k < 0) { vx -= 2 * k * nx; vy -= 2 * k * ny; vz -= 2 * k * nz; }
      let q = 1; const g = this.g;
      for (let s = 0; s < 8; s++) {
        const r = 0.08 + s * 0.2, Y = sy + vy * r; if (Y < 0) { q = s / 8; break; }
        const X = (sx + vx * r - X0) / CELL, Yc = (Y - Y0) / CELL, Z = (sz + vz * r - Z0) / CELL;
        if (X < 0 || Z < 0 || X >= NX || Yc >= NY || Z >= NZ) break;
        if (g[((Yc | 0) * NZ + (Z | 0)) * NX + (X | 0)]) { q = s / 8; break; }
      }
      o += q;
    }
    return o / DIRS.length;
  }
}
const DIRS = Array.from({ length: 10 }, (_, i) => { const y = 1 - (i + 0.5) / 5, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r] as const; });
