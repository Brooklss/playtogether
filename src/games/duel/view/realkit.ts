/**
 * What makes the stages look like real places:
 *   - photographed surfaces (public/duel/tex), packed into two picture arrays so
 *     that a whole set with concrete, brick, steel and rust is one draw call
 *   - light captured in real places (public/duel/env), graded for each stage:
 *     it lights the heroes, fills the shadows of the set and shows in everything
 *     that shines
 *
 * The pictures are fetched, unpacked and packed in workers (paintWorker.ts);
 * `loadFirst`, `loadLineUp` and `loadStages` fetch what each part of the game
 * needs, and may be called any number of times.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import { CLOTH, MEAN, SURF, clothPicture, frontPictures, pack, paint, sheet, surfacePicture, type Done, type Pair, type Task } from './paintings';

export { MEAN };

/** The photographed surfaces, in the order of the picture arrays, and the metres one picture covers. */
export const SURFACES = ['concrete_floor_worn_001', 'worn_asphalt', 'metal_plate', 'dirty_carpet', 'painted_concrete', 'rusty_metal_02', 'factory_wall', 'red_brick_03'] as const;
const METRES = [2.6, 2.2, 1.4, 1.1, 2.6, 1.7, 2.2, 1.05];
/** Those that stages have on the floor, where they are seen from close by. */
const FLOORS = ['concrete_floor_worn_001', 'worn_asphalt', 'metal_plate'] as const;
const S = 512, F = 1024, N = SURFACES.length;

const hdrs = new Map<string, THREE.DataTexture>();
export const PLACES = ['rooftop_night', 'hansaplatz', 'autoshop_01', 'studio_small_08'] as const;
export type Place = (typeof PLACES)[number];

/** Fetch the light of some places. */
const loadPlaces = (assets: Pick<AssetLoader, 'hdr'>, names: readonly Place[]) => Promise.all(names.map(async (n) => {
  if (!hdrs.has(n)) try { hdrs.set(n, await assets.hdr(`duel/env/${n}.hdr`)); } catch (e) { console.warn(`[duel] no light from "${n}"`, e); }
})).then(() => undefined);

/** What suits, and the hall the heroes line up in, are made of. */
export const loadFirst = (assets: Pick<AssetLoader, 'hdr'>): Promise<void> => Promise.all([loadPlaces(assets, ['studio_small_08']), get('cloth', { what: 'cloth' })]).then(() => undefined);
/** The floor and the wall of the line-up. */
export const loadLineUp = (): Promise<void> => Promise.all([photo('concrete_floor_worn_001', F), photo('painted_concrete', F)]).then(() => undefined);
/** Everything a stage can be made of. */
export function loadStages(assets: Pick<AssetLoader, 'hdr'>): Promise<void> {
  // Floors are bigger pictures; the wall above is never one.
  return Promise.all([loadPlaces(assets, PLACES), get('surface', { what: 'surface' }), get('fronts', { what: 'fronts' }), ...SURFACES.map((n) => photo(n, S)), ...FLOORS.map((n) => photo(n, F))]).then(() => undefined);
}
/** Light only (the customise page needs no stage), or everything. */
export const loadReal = (assets: Pick<AssetLoader, 'hdr'>, all = true): Promise<void> => (all ? Promise.all([loadFirst(assets), loadLineUp(), loadStages(assets)]).then(() => undefined) : loadFirst(assets));

// ---------------------------------------------------------------- the painters

/** Finished pictures by name, and those being made. */
const done = new Map<string, Done>(), making = new Map<string, Promise<void>>();
/** Up to this many workers paint at once; they go home when there is nothing left to do. */
const HANDS = 3;
const queue: { task: Task; ok: (d: Done) => void; no: (e: unknown) => void }[] = [];
let hands = 0;

function hire() {
  if (hands >= HANDS || !queue.length) return;
  hands++;
  let w: Worker | null = null, job = queue.shift();
  try { w = new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' }); } catch { /* the page does it, then */ }
  const next = () => { job = queue.shift(); if (job) start(); else { w?.terminate(); hands--; } };
  const here = (j: NonNullable<typeof job>) => { paint(j.task).then(j.ok, j.no).finally(next); };
  const start = () => { if (w) w.postMessage(job!.task); else here(job!); };
  if (w) {
    w.onmessage = ({ data }: MessageEvent<{ done?: Done; error?: string }>) => { if (data.done) job!.ok(data.done); else job!.no(new Error(data.error)); next(); };
    // The worker itself did not load, or fell over: do it here.
    w.onerror = () => { w!.terminate(); w = null; here(job!); };
  }
  start();
}

function get(key: string, task: Task): Promise<void> {
  let p = making.get(key);
  if (!p) {
    if (typeof Worker === 'undefined') return Promise.resolve();
    p = new Promise<Done>((ok, no) => { queue.push({ task, ok, no }); hire(); }).then((d) => { done.set(key, d); }).catch((e) => { making.delete(key); console.warn(`[duel] picture "${key}" is missing`, e); });
    making.set(key, p);
  }
  return p;
}
const photo = (name: string, size: number) => get(`${name}/${size}`, { what: 'photo', name, size, urls: ['diff', 'nor', 'arm'].map((m) => new URL(`${import.meta.env.BASE_URL ?? './'}duel/tex/${name}_${m}.webp`, document.baseURI).href) });

/** A packed surface, or plain grey where it is missing. */
function packed(name: string, size: number): Pair {
  const d = done.get(`${name}/${size}`);
  if (d) return { a: d[0], b: d[1] };
  const g = (v: number[]) => new Uint8ClampedArray(v), one = pack('', 1, g([128, 128, 128, 255]), g([128, 128, 255, 255]), g([255, 180, 0, 255]));
  const fill = (p: Uint8Array) => { const o = new Uint8Array(size * size * 4); for (let i = 0; i < o.length; i++) o[i] = p[i & 3]; return o; };
  return { a: fill(one.a), b: fill(one.b) };
}
/** All surfaces in one pile. */
function pile(k: 'a' | 'b'): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(S * S * 4 * N);
  SURFACES.forEach((n, i) => out.set(packed(n, S)[k], S * S * 4 * i));
  return out;
}

let surface: HTMLCanvasElement | null = null;
/** The painted picture every stage's surfaces share: concrete, metal panels, brick. */
export function surfaceCanvas(): HTMLCanvasElement {
  if (surface) return surface;
  surface = document.createElement('canvas'); surface.width = surface.height = SURF;
  const g = surface.getContext('2d')!, img = g.createImageData(SURF, SURF);
  img.data.set(done.get('surface')?.[0] ?? surfacePicture(sheet));
  g.putImageData(img, 0, 0);
  return surface;
}
/** The fronts of all buildings. */
export function frontPixels(): Uint8Array<ArrayBuffer> { let d = done.get('fronts'); if (!d) done.set('fronts', (d = [frontPictures(sheet)])); return d[0]; }

const kept = new Map<string, THREE.Texture>();
const set = (t: THREE.Texture, srgb: boolean, aniso: number) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
};
const keep = (k: string, make: () => THREE.Texture) => { let t = kept.get(k); if (!t) kept.set(k, (t = make())); return t; };
/** The two picture arrays all sets share. They are kept for the session. */
export const surfaceArrays = () => ({ a: keep('a', () => set(new THREE.DataArrayTexture(pile('a'), S, S, N), true, 2)), b: keep('b', () => set(new THREE.DataArrayTexture(pile('b'), S, S, N), false, 1)) });
/** One surface at full size, for a floor. */
export function floorPair(name: (typeof SURFACES)[number]) {
  if (!done.has(`${name}/${F}`) && typeof Worker !== 'undefined') console.warn(`[duel] the floor "${name}" is not loaded: add it to FLOORS`);
  return { a: keep(`${name}/a`, () => set(new THREE.DataTexture(packed(name, F).a, F, F), true, 4)), b: keep(`${name}/b`, () => set(new THREE.DataTexture(packed(name, F).b, F, F), false, 1)) };
}

// ---------------------------------------------------------------- cloth and wear

let cloth: THREE.DataTexture | null = null;
/**
 * The picture every suit and costume is worn and creased with (it tiles):
 * red = creases (height), green = fine grain, blue = stains and wear, alpha = scratches.
 */
export function clothTexture(): THREE.DataTexture {
  if (cloth) return cloth;
  cloth = new THREE.DataTexture(done.get('cloth')?.[0] ?? clothPicture(), CLOTH, CLOTH); set(cloth, false, 4);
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
