/**
 * The cars you see: five detailed 3D bodies (built by scripts/build-racing-cars.mjs
 * and scripts/build-own-racing-cars.mjs) turned into eight looks, with physically based metallic paint under a clear
 * coat, tinted glass, working lights, and bodywork that dents and scratches
 * where it was actually hit.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import { buildDriver, buildSaloon } from './cabin';
import { Cockpit, type CockpitShape } from './cockpit';
import { NOISE, REFLECT_LAYER, extend, swap, useLiveReflections, type Look, type Shader } from './shading';
import { CAR_STYLES, FLAMES, GLOW_COLORS, RIM_COLORS, unpackBuild, type CarStyle } from '../config/cars';

type V3 = [number, number, number];
type BodyId = CarStyle['body'];
type Part = 'paint' | 'glass' | 'trim' | 'wheel';

export { CAR_STYLES, type CarStyle };

/** Where lights, exhausts and corners are on each body. */
interface Anchors { heads: V3[]; tails: V3[]; exhausts: V3[]; half: [number, number]; roof: number }
const ANCHORS: Record<BodyId, Anchors> = {
  coupe: { heads: [[0.72, 0.66, 1.92], [-0.72, 0.66, 1.92]], tails: [[0.68, 0.84, -2.2], [-0.68, 0.84, -2.2]], exhausts: [[0.12, 0.31, -2.32], [0, 0.31, -2.32], [-0.12, 0.31, -2.32]], half: [0.98, 2.3], roof: 1.24 },
  rally: { heads: [[0.62, 0.68, 2.12], [-0.62, 0.68, 2.12]], tails: [[0.66, 0.86, -2.16], [-0.66, 0.86, -2.16]], exhausts: [[0.5, 0.3, -2.3], [-0.5, 0.3, -2.3]], half: [0.9, 2.2], roof: 1.45 },
  muscle: { heads: [[0.58, 0.665, 2.36], [-0.58, 0.665, 2.36]], tails: [[0.5, 0.775, -2.42], [-0.5, 0.775, -2.42]], exhausts: [[0.46, 0.255, -2.47], [-0.46, 0.255, -2.47]], half: [0.97, 2.43], roof: 1.34 },
  pickup: { heads: [[0.65, 1.03, 2.3], [-0.65, 1.03, 2.3]], tails: [[0.81, 1.02, -2.43], [-0.81, 1.02, -2.43]], exhausts: [[0.5, 2.09, -0.97], [-0.5, 2.09, -0.97]], half: [1.02, 2.45], roof: 1.95 },
  formula: { heads: [[0.115, 0.38, 2.0], [-0.115, 0.38, 2.0]], tails: [[0, 0.33, -2.22]], exhausts: [[0, 0.532, -2.24]], half: [0.95, 2.45], roof: 1.05 },
};

/** Where cameras are mounted on each body, and what the cabin has to fit into. */
export interface Mounts { bonnet: V3; bumper: V3; rear: V3; cabin: CockpitShape }
const MOUNTS: Record<BodyId, Mounts> = {
  coupe: { bonnet: [0, 1.14, 0.98], bumper: [0, 0.6, 2.56], rear: [0, 0.98, -2.5], cabin: { eye: [0.35, 1.05, -0.03], base: [0.7, 0.85, 1.12], pillar: [0.83, 0.88, 0.86], top: [0.62, 1.17, 0.42], wing: [1.03, 0.92, 0.64], dash: 0.86, roof: 1.21, belt: [0.9, 0.84] } },
  rally: { bonnet: [0, 1.24, 0.94], bumper: [0, 0.66, 2.52], rear: [0, 1.12, -2.45], cabin: { eye: [0.35, 1.23, -0.05], base: [0.75, 1.02, 1.05], pillar: [0.84, 1.02, 0.88], top: [0.68, 1.4, 0.45], wing: [1.03, 1.09, 0.72], dash: 1.03, roof: 1.45, belt: [1.0, 0.84] } },
  muscle: { bonnet: [0, 1.4, 0.62], bumper: [0, 0.6, 2.64], rear: [0, 1.12, -2.55], cabin: { eye: [0.35, 1.125, -0.1], base: [0.72, 0.965, 0.84], pillar: [0.75, 0.975, 0.72], top: [0.58, 1.235, 0.28], wing: [1.0, 1.0, 0.56], dash: 0.965, roof: 1.3, belt: [0.965, 0.83], tub: [0.24, 0.9, -1.2] } },
  pickup: { bonnet: [0, 1.6, 1.25], bumper: [0, 1.0, 2.66], rear: [0, 1.5, -2.6], cabin: { eye: [0.38, 1.6, -0.02], base: [0.77, 1.32, 1.02], pillar: [0.8, 1.33, 0.9], top: [0.67, 1.755, 0.46], wing: [1.045, 1.42, 0.78], dash: 1.33, roof: 1.84, belt: [1.33, 0.86], tub: [0.62, 1.0, -0.66], twoSeats: true } },
  formula: { bonnet: [0, 1.16, -0.34], bumper: [0, 0.46, 2.0], rear: [0, 1.12, -2.45], cabin: { eye: [0, 0.8, -0.03], base: [0.3, 0.66, 0.6], pillar: [0.3, 0.66, 0.5], top: [0.2, 0.93, 0.4], wing: [0.52, 0.735, 0.44], dash: 0.78, roof: 1, belt: [0.62, 0.26], open: true } },
};

/** Second colour of two-tone cars. */
const ACCENTS: Record<string, string> = {
  '#ff4d4d': '#e9eaec', '#ff9f1c': '#101114', '#ffd23f': '#101114', '#3ddc84': '#0f1512',
  '#2ec4b6': '#e9eaec', '#3a86ff': '#e9eaec', '#8338ec': '#101114', '#ff5fa2': '#101114',
  '#f2f2f2': '#c0202a', '#6b705c': '#d8c9a4',
};
/**
 * Interface colours are candy bright; real paint is deeper. Same hue so
 * everyone can still tell who is who.
 */
const PAINTS: Record<string, string> = {
  '#ff4d4d': '#b3060c', '#ff9f1c': '#d9570a', '#ffd23f': '#e0a204', '#3ddc84': '#0b7a3e',
  '#2ec4b6': '#07847d', '#3a86ff': '#0c3790', '#8338ec': '#4a12a0', '#ff5fa2': '#c91f63',
  '#f2f2f2': '#dfe1e4', '#6b705c': '#4c523c',
};

export function paintFor(color: string): THREE.Color {
  const known = PAINTS[color.toLowerCase()];
  if (known) return new THREE.Color(known);
  const c = new THREE.Color(color);
  const h = c.getHSL({ h: 0, s: 0, l: 0 });
  return c.setHSL(h.h, Math.min(1, h.s * 1.05), h.l * 0.62);
}
export const accentFor = (color: string) => ACCENTS[color.toLowerCase()] ?? '#101114';

/** Bolt-on parts for one body: their mesh and where the rocket nozzles end. */
interface Addon { trim: THREE.BufferGeometry | null; nozzles: { at: V3; size: number }[] }

interface Body { geo: Record<Part, THREE.BufferGeometry[]>; wheels: V3[]; radius: number; /** Width of the front and rear wheels against the model. */ wide?: [number, number]; /** Where the rim is when the wheel spins too fast to see: how far out, and its radius. */ disc?: [number, number]; top: (x: number, z: number) => number }
export interface CarAssets {
  /** Filled as cars are needed (see loadCars). */
  bodies: Partial<Record<BodyId, Body>>;
  kits: Record<CarStyle['kit'], { paint: THREE.BufferGeometry | null; trim: THREE.BufferGeometry | null }>;
  addons: Map<string, Addon>;
}

/** Height of the bodywork above a spot on the floor plan (0 where there is none). */
function heightMap(parts: THREE.BufferGeometry[]): (x: number, z: number) => number {
  // A coarse grid of the highest point in each 8 cm cell.
  const C = 0.08, NX = 32, NZ = 64, grid = new Float32Array(NX * NZ);
  for (const g of parts) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const ix = Math.floor(p.getX(i) / C + NX / 2), iz = Math.floor(p.getZ(i) / C + NZ / 2);
      if (ix < 0 || iz < 0 || ix >= NX || iz >= NZ) continue;
      const y = p.getY(i);
      if (y > grid[iz * NX + ix]) grid[iz * NX + ix] = y;
    }
  }
  return (x, z) => {
    let h = 0;
    const cx = Math.floor(x / C + NX / 2), cz = Math.floor(z / C + NZ / 2);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix >= 0 && iz >= 0 && ix < NX && iz < NZ) h = Math.max(h, grid[iz * NX + ix]);
    }
    return h;
  };
}

/** Undo the file's compact number format so shaders see metres. */
function unpack(mesh: THREE.Mesh): THREE.BufferGeometry {
  const src = mesh.geometry;
  const out = new THREE.BufferGeometry();
  const m = mesh.matrixWorld;
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  for (const name of ['position', 'normal'] as const) {
    const a = src.attributes[name];
    const arr = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i);
      if (name === 'position') v.applyMatrix4(m);
      else v.applyMatrix3(nm).normalize();
      v.toArray(arr, i * 3);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  out.setAttribute('surf', src.attributes._surf);
  if (src.attributes.color) out.setAttribute('color', src.attributes.color);
  out.setIndex(src.index);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Which body a build needs. */
export const bodyOf = (packed: number): BodyId => (CAR_STYLES[unpackBuild(packed).car] ?? CAR_STYLES[0]).body;

/**
 * Load the bodies that `builds` need (all of them by default). Pass what was
 * loaded before as `into`: only missing ones are fetched.
 */
export async function loadCars(assets: AssetLoader, builds: number[] | null = null, onProgress?: (f: number) => void, into?: CarAssets | null): Promise<CarAssets> {
  const cars: CarAssets = into ?? { bodies: {}, kits: { none: { paint: null, trim: null }, gt: gtKit(), rally: rallyKit(), stock: stockKit() }, addons: new Map() };
  const ids = [...new Set(builds ? builds.map(bodyOf) : CAR_STYLES.map((c) => c.body))].filter((id) => !cars.bodies[id]);
  let done = 0;
  const load = async (id: BodyId): Promise<Body> => {
    const url = `racing/cars/${id}.glb`;
    // Phones on weak connections: give each file a few chances.
    let gltf;
    for (let attempt = 0; ; attempt++) {
      try {
        gltf = await assets.gltf(url);
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    onProgress?.(++done / ids.length);
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const geo: Record<Part, THREE.BufferGeometry[]> = { paint: [], glass: [], trim: [], wheel: [] };
    let info: { wheels: V3[]; radius: number; wide?: [number, number]; disc?: [number, number] } | null = null;
    scene.traverse((o) => {
      if (o.userData.wheels) info = o.userData as typeof info;
      const m = /^(paint|glass|trim|wheel)(\d)$/.exec(o.name);
      if (m && (o as THREE.Mesh).isMesh) geo[m[1] as Part][Number(m[2])] = unpack(o as THREE.Mesh);
    });
    return { geo, wheels: info!.wheels, radius: info!.radius, wide: info!.wide, disc: info!.disc, top: heightMap([geo.paint[0], geo.trim[0]].filter(Boolean)) };
  };
  await Promise.all(ids.map(async (id) => { cars.bodies[id] = await load(id); }));
  return cars;
}

// ------------------------------------------------------------------ race kits

class Kit {
  pos: number[] = []; nor: number[] = []; surf: number[] = []; col: number[] = [];
  add(g: THREE.BufferGeometry, at: V3, rot: V3, color: V3, rough: number, metal: number, kind = 0) {
    const q = g.index ? g.toNonIndexed() : g;
    q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    const p = q.attributes.position, n = q.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.surf.push(rough, metal, kind / 8, 0.9);
      this.col.push(...color.map(Math.sqrt));
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('surf', new THREE.Float32BufferAttribute(this.surf, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const cabins = new Map<string, THREE.BufferGeometry>();
/** Driver and interior, made once for each body and colour. */
function cabinFor(body: BodyId, color: string): THREE.BufferGeometry {
  const key = `${body}|${color}`;
  let g = cabins.get(key);
  if (!g) {
    const k = new Kit(), shape = MOUNTS[body].cabin, team = new THREE.Color(paintFor(color));
    if (body !== 'coupe' && !shape.open) buildSaloon(k, shape, team);
    buildDriver(k, shape, team);
    cabins.set(key, (g = k.build()));
  }
  return g;
}

/** A real wing profile, `w` wide, `c` deep. */
function aerofoil(w: number, c: number, camber = 0.09) {
  const s = new THREE.Shape();
  const up: [number, number][] = [], lo: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const thick = 0.6 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    const bow = -camber * 4 * t * (1 - t) + t * t * 0.14;
    up.push([(0.5 - t) * c, (bow + thick) * c]);
    lo.push([(0.5 - t) * c, (bow - thick) * c]);
  }
  s.setFromPoints([...up, ...lo.reverse()].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 });
  return g.translate(0, 0, -w / 2).rotateY(-Math.PI / 2);
}
const CARBON: V3 = [0.02, 0.02, 0.022];

function gtKit() {
  const k = new Kit();
  k.add(aerofoil(1.72, 0.34), [0, 1.24, -2.12], [0.1, 0, 0], CARBON, 0.28, 0.25);
  for (const s of [1, -1]) {
    k.add(new THREE.BoxGeometry(0.016, 0.2, 0.42), [s * 0.865, 1.2, -2.12], [0, 0, 0], CARBON, 0.3, 0.2);
    // Swan-neck supports hold the wing from above.
    const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.42, 0.93, -1.86), new THREE.Vector3(s * 0.42, 1.2, -1.82), new THREE.Vector3(s * 0.42, 1.33, -1.94), new THREE.Vector3(s * 0.42, 1.28, -2.1)]);
    k.add(new THREE.TubeGeometry(neck, 14, 0.02, 6).scale(1, 1, 1), [0, 0, 0], [0, 0, 0], CARBON, 0.35, 0.3);
    k.add(new THREE.BoxGeometry(0.3, 0.014, 0.12), [s * 0.82, 0.42, 2.02], [-0.18, s * 0.25, 0], CARBON, 0.3, 0.25);
  }
  k.add(new THREE.BoxGeometry(1.76, 0.022, 0.42), [0, 0.13, 2.08], [0, 0, 0], CARBON, 0.35, 0.2);
  for (let i = -3; i <= 3; i++) k.add(new THREE.BoxGeometry(0.014, 0.16, 0.46), [i * 0.17, 0.2, -2.14], [0.22, 0, 0], CARBON, 0.35, 0.2);
  return { paint: null, trim: k.build() };
}

function rallyKit() {
  const k = new Kit();
  // Lamp pod on the bonnet.
  for (const x of [-0.42, -0.15, 0.15, 0.42]) {
    k.add(new THREE.CylinderGeometry(0.105, 0.085, 0.13, 20), [x, 0.86, 2.0], [Math.PI / 2, 0, 0], [0.012, 0.012, 0.013], 0.35, 0.3);
    k.add(new THREE.CircleGeometry(0.094, 20), [x, 0.86, 2.068], [0, 0, 0], [0.95, 0.97, 1], 0.08, 0.6, 1);
  }
  k.add(new THREE.CylinderGeometry(0.016, 0.016, 1.06, 8), [0, 0.76, 1.97], [0, 0, Math.PI / 2], [0.03, 0.03, 0.03], 0.4, 0.8);
  // Roof scoop and mud flaps.
  k.add(new THREE.BoxGeometry(0.36, 0.075, 0.34), [0, 1.43, 0.12], [-0.06, 0, 0], [0.015, 0.015, 0.016], 0.4, 0.1);
  for (const s of [1, -1]) for (const z of [1.02, -1.82]) k.add(new THREE.BoxGeometry(0.26, 0.26, 0.012), [s * 0.8, 0.2, z], [0.08, 0, 0], [0.35, 0.02, 0.02], 0.6, 0);
  return { paint: null, trim: k.build() };
}

/** Oval-racing parts for the saloon: air dam, skirts, side pipes, roof rails. */
function stockKit() {
  const k = new Kit();
  const STEEL: V3 = [0.5, 0.5, 0.52], BLACK: V3 = [0.014, 0.014, 0.016];
  // Deep front air dam with a splitter lip under it.
  k.add(new THREE.BoxGeometry(1.66, 0.17, 0.05), [0, 0.215, 2.21], [0.16, 0, 0], BLACK, 0.45, 0.1);
  k.add(new THREE.BoxGeometry(1.74, 0.02, 0.26), [0, 0.125, 2.16], [0, 0, 0], BLACK, 0.4, 0.15);
  for (const s of [1, -1]) {
    k.add(new THREE.BoxGeometry(0.035, 0.11, 2.05), [s * 0.905, 0.2, -0.12], [0, 0, s * 0.12], BLACK, 0.45, 0.1);
    // Side-exit exhaust just ahead of the rear wheel.
    k.add(new THREE.CylinderGeometry(0.052, 0.052, 0.3, 14), [s * 0.84, 0.19, -0.72], [0, 0, Math.PI / 2 + s * 0.12], STEEL, 0.25, 1);
    k.add(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 14), [s * 0.99, 0.172, -0.72], [0, 0, Math.PI / 2 + s * 0.12], [0.004, 0.004, 0.004], 0.9, 0);
    // Roof rails keep the car on the ground when it goes sideways.
    k.add(new THREE.BoxGeometry(0.018, 0.024, 0.95), [s * 0.3, 1.452, -0.14], [0, 0, 0], BLACK, 0.4, 0.2);
    // Tow straps.
    k.add(new THREE.BoxGeometry(0.05, 0.016, 0.16), [s * 0.5, 0.33, 2.25], [0.5, 0, 0], [0.5, 0.03, 0.02], 0.7, 0);
  }
  // Short ducktail lip on the boot, under the wing.
  k.add(new THREE.BoxGeometry(1.5, 0.07, 0.03), [0, 1.02, -2.19], [-0.5, 0, 0], BLACK, 0.4, 0.15);
  return { paint: null, trim: k.build() };
}

// ------------------------------------------------------------------ bolt-on parts

const ALONG: V3 = [Math.PI / 2, 0, 0];
const SHELL: V3 = [0.74, 0.75, 0.77], SOOT: V3 = [0.035, 0.035, 0.04], NOSE: V3 = [0.5, 0.03, 0.03];

/** A rocket lying along the car: nose forward, bell at the back. Returns where the flame starts. */
function rocket(k: Kit, x: number, y: number, z: number, r: number, len: number, fins: boolean): V3 {
  k.add(new THREE.CylinderGeometry(r, r, len, 20), [x, y, z], ALONG, SHELL, 0.32, 0.55);
  k.add(new THREE.ConeGeometry(r, r * 2.6, 20), [x, y, z + len / 2 + r * 1.3], ALONG, NOSE, 0.3, 0.2);
  for (const o of [0.26, -0.3]) k.add(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.035, 20), [x, y, z + len * o], ALONG, SOOT, 0.4, 0.7);
  k.add(new THREE.CylinderGeometry(r * 0.6, r * 0.98, r * 1.7, 20), [x, y, z - len / 2 - r * 0.85], ALONG, SOOT, 0.38, 0.9);
  if (fins) for (const a of [0, 2.094, -2.094]) {
    // Small swept fins that grow out of the casing.
    k.add(new THREE.BoxGeometry(0.014, r * 0.95, r * 1.7), [x + Math.sin(a) * r * 1.3, y + Math.cos(a) * r * 1.3, z - len / 2 + r * 0.95], [-0.5 * Math.cos(a), 0, -a], NOSE, 0.35, 0.2);
  }
  return [x, y, z - len / 2 - r * 1.7];
}

/** Rockets and wings for a body, placed on its real bodywork. Built once per combination. */
function addonFor(assets: CarAssets, body: BodyId, rockets: number, wing: number): Addon {
  const key = `${body}:${rockets}:${wing}`;
  const known = assets.addons.get(key);
  if (known) return known;
  const k = new Kit(), nozzles: Addon['nozzles'] = [];
  const A = ANCHORS[body], top = assets.bodies[body]!.top;
  // Saloons carry rockets on the roof, open cars on the engine cover, the pickup in its bed.
  const mz = { coupe: -1.38, rally: -0.18, muscle: -0.3, pickup: -1.55, formula: -0.95 }[body];
  const deck = (x: number, half: number) => Math.max(top(x, mz + half), top(x, mz), top(x, mz - half));
  let used = false;
  if (rockets === 1) {
    for (const s of [1, -1]) {
      const x = s * 0.33, base = deck(x, 0.4), y = base + 0.2;
      nozzles.push({ at: rocket(k, x, y, mz, 0.115, 0.95, true), size: 1.9 });
      for (const o of [0.28, -0.28]) k.add(new THREE.BoxGeometry(0.05, 0.16, 0.07), [x, base + 0.05, mz + o], [0, 0, 0], SOOT, 0.45, 0.6);
    }
    k.add(new THREE.BoxGeometry(0.72, 0.03, 0.1), [0, deck(0.33, 0.4) + 0.14, mz], [0, 0, 0], SOOT, 0.45, 0.6);
    used = true;
  } else if (rockets === 2) {
    const base = deck(0, 0.45), y = base + 0.36, r = 0.25, len = 1.05;
    k.add(new THREE.CylinderGeometry(r, r * 0.92, len, 28), [0, y, mz], ALONG, [0.2, 0.21, 0.23], 0.3, 0.85);
    k.add(new THREE.TorusGeometry(r * 0.94, 0.04, 10, 28), [0, y, mz + len / 2], [0, 0, 0], [0.7, 0.71, 0.73], 0.16, 1);
    k.add(new THREE.CircleGeometry(r * 0.9, 28), [0, y, mz + len / 2 + 0.004], [0, 0, 0], [0.012, 0.012, 0.014], 0.5, 0.6);
    k.add(new THREE.ConeGeometry(0.1, 0.24, 18), [0, y, mz + len / 2 + 0.1], ALONG, [0.6, 0.61, 0.63], 0.2, 1);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      k.add(new THREE.BoxGeometry(0.02, r * 0.74, 0.012), [Math.sin(a) * r * 0.5, y + Math.cos(a) * r * 0.5, mz + len / 2 + 0.012], [0, 0, -a + 0.5], [0.3, 0.3, 0.32], 0.3, 0.9);
    }
    k.add(new THREE.CylinderGeometry(r * 0.66, r * 0.86, 0.3, 28), [0, y, mz - len / 2 - 0.15], ALONG, SOOT, 0.38, 0.9);
    k.add(new THREE.BoxGeometry(0.14, 0.2, 0.62), [0, base + 0.06, mz], [0, 0, 0], [0.2, 0.21, 0.23], 0.35, 0.8);
    nozzles.push({ at: [0, y, mz - len / 2 - 0.3], size: 3.3 });
    used = true;
  } else if (rockets === 3) {
    for (const s of [1, -1]) {
      const x = s * (A.half[0] + 0.1), y = 0.43, z = -0.5;
      nozzles.push({ at: rocket(k, x, y, z, 0.085, 1.2, false), size: 1.5 });
      for (const o of [0.35, -0.35]) k.add(new THREE.BoxGeometry(0.18, 0.035, 0.06), [x - s * 0.09, y, z + o], [0, 0, 0], SOOT, 0.45, 0.6);
    }
    used = true;
  }
  if (wing > 0) {
    const wz = -A.half[1] + 0.2, span = A.half[0] * 2 - 0.12;
    const base = Math.max(top(0.42, wz), top(0.42, wz + 0.16), 0.6), wy = Math.max(base + 0.4, A.roof + 0.2);
    k.add(aerofoil(span, 0.38), [0, wy, wz], [0.12, 0, 0], CARBON, 0.28, 0.25);
    if (wing === 2) k.add(aerofoil(span, 0.27), [0, wy - 0.2, wz + 0.05], [0.2, 0, 0], CARBON, 0.28, 0.25);
    for (const s of [1, -1]) {
      k.add(new THREE.BoxGeometry(0.016, wing === 2 ? 0.44 : 0.24, 0.46), [s * span / 2, wy - (wing === 2 ? 0.1 : 0.01), wz], [0, 0, 0], CARBON, 0.3, 0.2);
      k.add(new THREE.BoxGeometry(0.03, wy - base + 0.1, 0.13), [s * 0.42, (wy + base) / 2 - 0.04, wz + 0.04], [0.1, 0, 0], CARBON, 0.35, 0.3);
    }
    used = true;
  }
  const out: Addon = { trim: used ? k.build() : null, nozzles };
  assets.addons.set(key, out);
  return out;
}

let glowTex: THREE.Texture | null = null;
/** Light spilling out from under the sills: brightest along the edges of the floor. */
function underglow() {
  if (glowTex) return glowTex;
  const W = 64, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ux = Math.abs((x + 0.5) / W - 0.5) * 2, uy = Math.abs((y + 0.5) / H - 0.5) * 2;
    // Distance outside (+) or inside (-) the outline of the car, in half-widths.
    const d = Math.max(ux - 0.5, (uy - 0.68) * 2);
    const edge = Math.exp(-((d / 0.17) ** 2)), spill = d > 0 ? Math.exp(-d * 4.5) * 0.5 : 0.34;
    const v = Math.min(1, edge * 0.8 + spill) * (1 - Math.max(ux, uy) ** 6);
    img.data.set([255, 255, 255, 255 * v], (y * W + x) * 4);
  }
  g.putImageData(img, 0, 0);
  return (glowTex = new THREE.CanvasTexture(c));
}

// ------------------------------------------------------------------ materials

export const MAX_HITS = 8;

const KINDS: BodyId[] = ['coupe', 'rally', 'muscle', 'pickup', 'formula'];
const LIFT: Record<BodyId, number> = { coupe: 0, rally: 0, muscle: -0.06, pickup: 0.33, formula: -0.38 };

/** Per-car shader values. */
interface CarUniforms {
  uHits: { value: THREE.Vector4[] };
  uDirt: { value: number };
  uLights: { value: THREE.Vector4 }; // head, tail, brake, indicator
  uRim: { value: THREE.Color };
  uDust: { value: THREE.Color };
  /** How crumpled the front, rear, left and right are, 0..1. */
  uCrush: { value: THREE.Vector4 };
  /** 1 = that part has come off (see PART_OF). */
  uGone: { value: number[] };
  /** Which body this is (see KINDS), and how much higher its flanks are than on the first two. */
  uKind: { value: number };
  uLift: { value: number };
  uPartLo: { value: THREE.Vector3[] };
  uPartHi: { value: THREE.Vector3[] };
  /** Draw only this part (one that is flying off); -1 = the whole car. */
  uPart: { value: number };
}

/** Parts that can come off: front bumper, bonnet, rear bumper, mirrors (left, right), rear deck or spoiler. */
export const PARTS = 6;
/** Middle of each part, where it tumbles around. */
const PART_AT: Record<BodyId, V3[]> = {
  coupe: [[0, 0.4, 2.15], [0, 0.74, 1.75], [0, 0.45, -2.1], [1.04, 0.92, 0.65], [-1.04, 0.92, 0.65], [0, 0.98, -1.5]],
  rally: [[0, 0.45, 2.2], [0, 0.96, 1.6], [0, 0.48, -2.1], [1.04, 1.08, 0.72], [-1.04, 1.08, 0.72], [0, 1.15, -1.95]],
  muscle: [[0, 0.4, 2.3], [0, 0.9, 1.6], [0, 0.45, -2.3], [1, 1, 0.56], [-1, 1, 0.56], [0, 1.0, -2.1]],
  pickup: [[0, 0.8, 2.25], [0, 1.3, 1.6], [0, 0.75, -2.3], [1.04, 1.42, 0.78], [-1.04, 1.42, 0.78], [0, 1.1, -2.38]],
  formula: [[0, 0.22, 2.25], [0, 0.85, -0.7], [0, 0.4, -2.0], [0.52, 0.735, 0.44], [-0.52, 0.735, 0.44], [0, 0.8, -2.15]],
};
/** The space each part takes up, as [smallest, largest] corner; x counts from the middle to either side. */
const FAR = 9;
const PART_BOX: Record<BodyId, [V3, V3][]> = {
  coupe: [[[0, -1, 1.92], [FAR, 0.55, FAR]], [[0, 0.66, 1.24], [0.6, FAR, 2.2]], [[0, -1, -FAR], [FAR, 0.6, -1.95]], [[0.94, 0.79, 0.3], [FAR, FAR, 1.15]], [[0.94, 0.79, 0.3], [FAR, FAR, 1.15]], [[0, 0.8, -2.0], [0.5, FAR, -1.1]]],
  rally: [[[0, -1, 1.98], [FAR, 0.66, FAR]], [[0, 0.8, 1.14], [0.6, FAR, 2.08]], [[0, -1, -FAR], [FAR, 0.68, -1.95]], [[0.965, 0.9, 0.3], [FAR, FAR, 1.15]], [[0.965, 0.9, 0.3], [FAR, FAR, 1.15]], [[0, 1.0, -FAR], [FAR, FAR, -1.72]]],
  muscle: [[[0, -1, 2.16], [FAR, 0.55, FAR]], [[0, 0.82, 1.0], [0.6, FAR, 2.24]], [[0, -1, -FAR], [FAR, 0.64, -2.1]], [[0.9, 0.93, 0.4], [FAR, FAR, 0.75]], [[0.9, 0.93, 0.4], [FAR, FAR, 0.75]], [[0, 0.93, -FAR], [0.66, FAR, -1.62]]],
  pickup: [[[0, -1, 2.05], [FAR, 0.92, FAR]], [[0, 1.18, 1.04], [0.64, FAR, 2.16]], [[0, -1, -FAR], [FAR, 0.9, -2.1]], [[0.93, 1.28, 0.65], [FAR, FAR, 0.92]], [[0.93, 1.28, 0.65], [FAR, FAR, 0.92]], [[0, 0.9, -FAR], [0.72, FAR, -2.3]]],
  formula: [[[0, -1, 1.95], [FAR, 0.6, FAR]], [[0, 0.72, -1.3], [0.25, FAR, -0.25]], [[0, -1, -FAR], [FAR, 0.5, -1.7]], [[0.43, 0.69, 0.34], [FAR, FAR, 0.52]], [[0.43, 0.69, 0.34], [FAR, FAR, 0.52]], [[0, 0.5, -FAR], [FAR, FAR, -1.8]]],
};
const PART_OF = /* glsl */ `
  uniform vec3 uPartLo[${PARTS}], uPartHi[${PARTS}];
  bool within(vec3 p, int i) { return all(greaterThan(p, uPartLo[i])) && all(lessThan(p, uPartHi[i])); }
  float partOf(vec3 p) {
    vec3 q = vec3(abs(p.x), p.yz);
    if (within(q, 3)) return p.x > 0.0 ? 3.0 : 4.0;
    if (within(q, 0)) return 0.0;
    if (within(q, 1)) return 1.0;
    if (within(q, 2)) return 2.0;
    if (within(q, 5)) return 5.0;
    return -1.0;
  }`;
/** Gaps between panels of the bodies that don't have them in their shape: distance to the nearest one. */
const SEAMS = /* glsl */ `
  float frame(vec2 p, vec2 c, vec2 h, float r) { vec2 d = abs(p - c) - h + r; return abs(length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r); }
  float seams(vec3 p, float k) {
    float ax = abs(p.x), d = 1.0;
    if (k < 1.5) return d;
    if (k < 2.5) {
      if (ax > 0.7 && p.y < 0.97) d = min(frame(p.zy, vec2(-0.02, 0.635), vec2(0.66, 0.375), 0.07), abs(p.z + 1.62 + (p.y - 0.8) * 0.4) + step(p.y, 0.62));
      if (p.y > 0.82 && ax < 0.75) d = min(d, p.z > 0.5 ? frame(p.xz, vec2(0.0, 1.62), vec2(0.6, 0.62), 0.05) : p.z < -1.5 ? frame(p.xz, vec2(0.0, -1.94), vec2(0.66, 0.32), 0.06) : 1.0);
      if (p.y < 0.6 && ax > 0.6) d = min(d, min(abs(p.z - 2.16), abs(p.z + 2.1)));
    } else if (k < 3.5) {
      if (ax > 0.7 && p.y < 1.33) d = min(frame(p.zy, vec2(0.46, 1.02), vec2(0.42, 0.44), 0.06), frame(p.zy, vec2(-0.31, 1.02), vec2(0.35, 0.44), 0.06));
      if (p.y > 1.15 && p.z > 0.9 && ax < 0.76) d = min(d, frame(p.xz, vec2(0.0, 1.6), vec2(0.64, 0.56), 0.05));
      if (p.y < 1.36) d = min(d, abs(p.z + 0.78));
      if (p.z < -2.3) d = min(d, frame(p.xy, vec2(0.0, 1.1), vec2(0.72, 0.18), 0.03));
    } else {
      d = p.y < 0.66 ? abs(p.z - 1.95) : 1.0;
      if (p.y > 0.6 && ax < 0.3 && p.z < -0.3) d = min(d, abs(p.z + 1.3));
      if (ax > 0.3 && ax < 0.8 && p.z < 0.4 && p.z > -1.7) d = min(d, min(abs(p.z + 0.35 + ax * 0.3), abs(p.z + 1.1)));
    }
    return d;
  }`;

/** Vertices near a hit are pushed inwards and crumpled. */
const DENT_VERT = /* glsl */ `
  uniform vec4 uHits[${MAX_HITS}];
  uniform vec4 uCrush;
  attribute vec4 surf;
  varying vec4 vSurf;
  varying vec3 vBody;
  varying float vDent;
  ${NOISE}`;
const DENT_BODY = /* glsl */ `
  #include <begin_vertex>
  vSurf = surf; vBody = position; vDent = 0.0;
  for (int i = 0; i < ${MAX_HITS}; i++) {
    float w = uHits[i].w;
    if (w <= 0.0) continue;
    vec3 d = position - uHits[i].xyz;
    float f = exp(-dot(d, d) * 5.5) * w;
    vec3 inward = -normalize(vec3(uHits[i].x, 0.0, uHits[i].z) + 1e-4);
    float crumple = vnoise3(position * 7.0 + float(i) * 3.7) - 0.5;
    transformed += inward * f * (0.17 + crumple * 0.16);
    transformed.y += crumple * f * 0.08;
    vDent = max(vDent, f);
  }
  // Whole ends and flanks folding up after many hits.
  if (uCrush.x + uCrush.y + uCrush.z + uCrush.w > 0.0) {
    vec4 k = uCrush * vec4(smoothstep(1.45, 2.4, position.z), smoothstep(1.5, 2.4, -position.z), smoothstep(0.55, 0.98, position.x), smoothstep(0.55, 0.98, -position.x));
    float fold = vnoise3(position * 4.3 + 11.0), crease = abs(vnoise3(position * 9.0) - 0.5) * 2.0;
    transformed.z += (k.y - k.x) * (0.2 + fold * 0.32);
    transformed.y += (k.x + k.y) * (fold - 0.42) * 0.3;
    transformed.x += (k.w - k.z) * (0.03 + fold * 0.17 + crease * 0.05);
    vDent = max(vDent, max(max(k.x, k.y), max(k.z, k.w)) * (0.35 + 0.6 * fold));
  }`;

function patchCommon(s: Shader, u: CarUniforms, look: Look, rigid = false) {
  Object.assign(s.uniforms, u);
  s.uniforms.uTime = look.time;
  s.vertexShader = swap(s.vertexShader, '#include <common>', `#include <common>\n${DENT_VERT}`);
  s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', rigid ? '#include <begin_vertex>\n vSurf = surf; vBody = position; vDent = 0.0;' : DENT_BODY);
  s.fragmentShader = swap(s.fragmentShader, '#include <common>', /* glsl */ `
    #include <common>
    varying vec4 vSurf; varying vec3 vBody; varying float vDent;
    uniform vec4 uLights; uniform vec3 uRim; uniform vec3 uDust; uniform float uDirt;
    ${NOISE}`);
  useLiveReflections(s, look);
  // Baked occlusion: dark gaps between panels, under sills, inside arches.
  s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', /* glsl */ `
    { float ao = vSurf.w;
      reflectedLight.indirectDiffuse *= ao;
      float so = saturate(pow(ao, 1.4) * 1.15);
      reflectedLight.indirectSpecular *= so;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= so;
      #endif
    }`);
}

function paintMaterial(core: RenderCore, look: Look, u: CarUniforms, style: CarStyle, color: string, env: THREE.Texture | null) {
  const m = new THREE.MeshPhysicalMaterial({
    color: paintFor(color), metalness: 0.35 + style.flake * 0.25, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.025, envMap: env,
  });
  const accent = { value: new THREE.Color(accentFor(color)) };
  return extend(core, m, 'car-paint', (s) => {
    patchCommon(s, u, look);
    s.uniforms.uAccent = accent;
    s.uniforms.uLivery = { value: style.livery };
    s.uniforms.uFlake = { value: style.flake };
    s.fragmentShader = swap(s.fragmentShader, 'uniform vec3 diffuse;', /* glsl */ `uniform vec3 diffuse; uniform vec3 uAccent; uniform float uLivery; uniform float uFlake; uniform float uGone[${PARTS}]; uniform float uKind, uPart, uLift; float gWear, gDust, gSeam; ${PART_OF} ${SEAMS}
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
      /** Distance to the strokes of a painted "27", in metres around its middle. */
      float raceNumber(vec2 p) {
        vec2 q = p + vec2(0.105, 0.0);
        float d = min(min(seg(q, vec2(-0.07, 0.085), vec2(-0.035, 0.135)), seg(q, vec2(-0.035, 0.135), vec2(0.04, 0.135))), min(seg(q, vec2(0.04, 0.135), vec2(0.072, 0.09)), seg(q, vec2(0.072, 0.09), vec2(0.06, 0.03))));
        d = min(d, min(seg(q, vec2(0.06, 0.03), vec2(-0.075, -0.135)), seg(q, vec2(-0.075, -0.135), vec2(0.078, -0.135))));
        q = p - vec2(0.105, 0.0);
        return min(d, min(seg(q, vec2(-0.075, 0.135), vec2(0.075, 0.135)), seg(q, vec2(0.075, 0.135), vec2(-0.02, -0.135))));
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      {
        float part = partOf(vBody);
        if (uPart > -0.5 ? abs(part - uPart) > 0.5 : (part > -0.5 && uGone[int(part + 0.5)] > 0.5)) discard;
        vec3 lb = vec3(vBody.x, vBody.y - uLift, vBody.z);
        float accent = 0.0;
        if (uLivery > 1.5) {
          float line = 0.56 + lb.z * 0.055 + 0.05 * smoothstep(-1.8, 1.8, lb.z);
          float w = fwidth(lb.y - line) + 1e-4;
          accent = 1.0 - smoothstep(-w, w, lb.y - line);
          float pin = abs(lb.y - line - 0.045);
          accent = max(accent, 1.0 - smoothstep(0.008 - w, 0.008 + w, pin));
        } else if (uLivery > 0.5) {
          float ax = abs(lb.x), w = fwidth(lb.x) + 1e-4;
          accent = smoothstep(0.055 - w, 0.055 + w, ax) * (1.0 - smoothstep(0.27 - w, 0.27 + w, ax));
          accent = max(accent, smoothstep(0.30 - w, 0.30 + w, ax) * (1.0 - smoothstep(0.318 - w, 0.318 + w, ax)));
          accent *= step(0.45, vBody.y);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, accent);
        if (uLivery > 2.5) {
          // Stock car: a sweep that widens towards the tail, an off-centre
          // stripe over the top, and number roundels on doors and roof.
          float side = step(0.6, abs(lb.x)) * step(lb.y, 1.0), top = step(0.86, lb.y) * step(abs(lb.x), 0.78);
          float back = smoothstep(2.0, -2.1, lb.z);
          float mid = 0.4 + 0.24 * back, wide = mix(0.02, 0.17, back * back);
          float dy = abs(lb.y - mid), w = fwidth(lb.y) + 1e-4;
          float sweep = (1.0 - smoothstep(wide - w, wide + w, dy)) + (1.0 - smoothstep(0.011 - w, 0.011 + w, abs(dy - wide - 0.045)));
          float wx = fwidth(lb.x) + 1e-4;
          float stripe = smoothstep(0.2 - wx, 0.2 + wx, lb.x) * (1.0 - smoothstep(0.44 - wx, 0.44 + wx, lb.x)) + smoothstep(0.49 - wx, 0.49 + wx, lb.x) * (1.0 - smoothstep(0.52 - wx, 0.52 + wx, lb.x));
          diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, saturate(sweep * side + stripe * top * (1.0 - side)));
          // Doors read from outside the car, the roof from the driver's side.
          vec2 door = vec2(-sign(lb.x) * (lb.z + 0.2), lb.y - 0.74), roof = vec2(-(lb.z + 0.25), -lb.x);
          float onRoof = step(1.28, lb.y);
          vec2 np = mix(door, roof * 0.82, onRoof);
          float r = length(np), wr = fwidth(r) + 1e-4, show = max(side, onRoof);
          float disc = (1.0 - smoothstep(0.285 - wr, 0.285 + wr, r)) * show;
          float ring = disc * smoothstep(0.255 - wr, 0.255 + wr, r);
          float nd = raceNumber(np), ink = (1.0 - smoothstep(0.027 - wr, 0.027 + wr, nd)) * disc;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.9, 0.88), disc);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.012, 0.014), max(ring, ink));
        }
        // Gaps between the panels: a dark line that stays thin close up and fades out far away.
        float sd = seams(vBody, uKind), sw = fwidth(sd) + 1e-5;
        gSeam = (1.0 - smoothstep(0.0024, 0.0024 + max(sw, 0.0012), sd)) * min(1.0, 0.006 / (sw + 0.0024));
        diffuseColor.rgb *= 1.0 - 0.94 * gSeam;
        // Bare metal and primer where something scraped along the body.
        float across = vBody.y + vBody.x * 0.83;
        float fine = vnoise(vec2(vBody.z * 2.6, across * 170.0)), broad = vnoise(vec2(vBody.z * 1.7 + 4.0, across * 46.0));
        float lines = smoothstep(0.7, 0.8, fine * 0.75 + vDent * 0.34) + smoothstep(0.74, 0.8, broad * 0.8 + vDent * 0.26);
        float chipped = smoothstep(0.8, 0.86, vDent * 0.8 + vnoise3(vBody * 17.0) * 0.4);
        gWear = saturate(lines + chipped) * smoothstep(0.1, 0.3, vDent);
        // Dark primer, with bright metal only in the deepest grooves.
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.35 * smoothstep(0.2, 0.9, vDent)), mix(vec3(0.035), vec3(0.36), smoothstep(0.78, 0.9, fine)), gWear);
        // Road dust collects low down and behind the wheels.
        float low = smoothstep(0.75, 0.1, vBody.y) + 0.35 * smoothstep(-1.6, -2.3, vBody.z);
        gDust = saturate(uDirt * (low * 1.3 + 0.12) * (0.55 + 0.9 * vnoise3(vBody * 5.0)));
        diffuseColor.rgb = mix(diffuseColor.rgb, uDust, gDust * 0.85);
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(roughness, 0.55, gWear), 0.9, gDust);');
    s.fragmentShader = swap(s.fragmentShader, '#include <metalnessmap_fragment>', 'float metalnessFactor = mix(mix(metalness, 0.85, gWear), 0.0, gDust);');
    // Metal flakes sparkle up close; dents break up the reflections.
    s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', /* glsl */ `
      {
        float dist = length(vViewPosition);
        float fk = uFlake * smoothstep(4.5, 1.2, dist) * 0.1;
        vec3 cell = floor(vBody * 420.0);
        vec3 fl = vec3(h31(cell), h31(cell + 7.1), h31(cell + 13.7)) - 0.5;
        normal = normalize(normal + fl * fk);
        if (vDent > 0.01) {
          // Crumpled sheet metal: big folds with smaller creases on top.
          float h = (vnoise3(vBody * 6.0) + abs(vnoise3(vBody * 17.0 + 3.0) - 0.5) * 0.4) * vDent * 0.055;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
        }
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <clearcoat_normal_fragment_maps>', /* glsl */ `
      #ifdef USE_CLEARCOAT
        // The lacquer is smooth except for a hint of orange peel, and dents.
        vec3 peel = vec3(vnoise3(vBody * 55.0), vnoise3(vBody * 55.0 + 9.0), vnoise3(vBody * 55.0 + 21.0)) - 0.5;
        clearcoatNormal = normalize(mix(clearcoatNormal, normal, smoothstep(0.02, 0.25, vDent)) + peel * 0.006);
      #endif`);
    s.fragmentShader = swap(s.fragmentShader, '#include <lights_physical_fragment>', /* glsl */ `
      #include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat *= (1.0 - gWear) * (1.0 - gDust * 0.9) * (1.0 - gSeam);
        material.specularColor *= 1.0 - gSeam;
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + gDust * 0.4 + vDent * 0.06, 0.0, 1.0);
      #endif`);
  });
}

function glassMaterial(core: RenderCore, look: Look, u: CarUniforms, env: THREE.Texture | null) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x030405, roughness: 0.02, metalness: 0, envMap: env, transparent: true, opacity: 0.4, premultipliedAlpha: true, depthWrite: false, specularIntensity: 1, ior: 1.6,
  });
  return extend(core, m, 'car-glass', (s) => {
    patchCommon(s, u, look);
    // Reflections stay at full strength however clear the glass is.
    s.fragmentShader = swap(s.fragmentShader, '#include <premultiplied_alpha_fragment>', /* glsl */ `
      { float crack = vDent > 0.12 ? step(0.93, vnoise3(vBody * vec3(30.0, 30.0, 30.0))) * vDent : 0.0;
        gl_FragColor.rgb += crack * 0.5; gl_FragColor.a = saturate(gl_FragColor.a + crack); }`);
  });
}

function trimMaterial(core: RenderCore, look: Look, u: CarUniforms, env: THREE.Texture | null, wheel: boolean) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMap: env, roughness: 1, metalness: 1 });
  return extend(core, m, wheel ? 'car-wheel' : 'car-trim', (s) => {
    patchCommon(s, u, look, wheel);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      diffuseColor.rgb = vColor.rgb * vColor.rgb;
      float kind = floor(vSurf.z * 8.0 + 0.5);
      if (kind == 4.0) diffuseColor.rgb = uRim;
      ${wheel ? 'float grime = saturate(uDirt * 0.8 * (0.5 + vnoise3(vBody * 9.0)));' : 'float grime = saturate(uDirt * smoothstep(0.8, 0.1, vBody.y) * (0.5 + vnoise3(vBody * 5.0)));'}
      if (kind == 0.0 || kind > 3.5) diffuseColor.rgb = mix(diffuseColor.rgb, uDust * 0.8, grime * 0.8);`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vSurf.x, 0.92, grime * 0.8);');
    s.fragmentShader = swap(s.fragmentShader, '#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y * (1.0 - grime * 0.8);');
    s.fragmentShader = swap(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `
      {
        // Lamps: bright filament core with a dimmer lens around it.
        float facing = saturate(dot(normalize(vNormal), normalize(vViewPosition)));
        float core = pow(facing, 3.0);
        float smashed = 1.0 - smoothstep(0.35, 0.6, vDent);
        if (kind == 1.0) totalEmissiveRadiance += vec3(1.0, 0.95, 0.86) * uLights.x * (0.25 + core) * smashed;
        else if (kind == 2.0) totalEmissiveRadiance += vec3(1.0, 0.035, 0.02) * (uLights.y + uLights.z * (0.5 + core)) * smashed;
        else if (kind == 3.0) totalEmissiveRadiance += vec3(1.0, 0.32, 0.02) * uLights.w * smashed;
      }`);
  });
}

// ------------------------------------------------------------------ shared small textures

let shadowTex: THREE.Texture | null = null;
/** Soft contact shadow in the shape of a car's floor. */
function contactShadow() {
  if (shadowTex) return shadowTex;
  const W = 64, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = Math.max(0, Math.abs((x + 0.5) / W - 0.5) * 2 - 0.42) / 0.58;
    const dy = Math.max(0, Math.abs((y + 0.5) / H - 0.5) * 2 - 0.66) / 0.34;
    const d = Math.min(1, Math.hypot(dx, dy));
    img.data[(y * W + x) * 4 + 3] = 255 * (1 - d) ** 2.2;
  }
  g.putImageData(img, 0, 0);
  return (shadowTex = new THREE.CanvasTexture(c));
}

let flareTex: THREE.Texture | null = null;
export function flareTexture() {
  if (flareTex) return flareTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.08, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.2)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.04)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return (flareTex = new THREE.CanvasTexture(c));
}

let blurTex: THREE.Texture | null = null;
/** What a spinning rim looks like to a camera: smeared spokes and a bright lip. */
function wheelBlur() {
  if (blurTex) return blurTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let r = 63; r > 0; r--) {
    const t = r / 64;
    const v = t > 0.93 ? 150 : t > 0.86 ? 40 : 58 + 26 * Math.sin(t * 40) * (1 - t) + (t < 0.2 ? 40 : 0);
    g.strokeStyle = `rgba(${v},${v},${v + 3},${t > 0.93 ? 0.8 : 0.9})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(64, 64, r, 0, 7);
    g.stroke();
  }
  // Broad soft highlights that stand still while the wheel turns.
  for (let a = 0; a < 4; a++) {
    const gr = g.createConicGradient(a * 1.57 + 0.4, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.16)');
    gr.addColorStop(0.08, 'rgba(255,255,255,0)');
    gr.addColorStop(0.92, 'rgba(255,255,255,0)');
    gr.addColorStop(1, 'rgba(255,255,255,0.16)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(64, 64, 58, 0, 7);
    g.fill();
  }
  blurTex = new THREE.CanvasTexture(c);
  blurTex.colorSpace = THREE.SRGBColorSpace;
  return blurTex;
}

let beamTex: THREE.Texture | null = null;
/** Pool of light that headlights throw on the road. */
function beamTexture() {
  if (beamTex) return beamTex;
  const W = 128, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = 1 - y / H; // 0 at the bumper
    const u = Math.abs(x / W - 0.5) * 2;
    const spread = 0.3 + 0.68 * t;
    const side = Math.max(0, 1 - (u / spread) ** 2);
    const along = Math.min(1, t * 9) * (1 - t) ** 1.7;
    const v = 255 * side ** 1.5 * along;
    img.data.set([255, 255, 255, v], (y * W + x) * 4);
  }
  g.putImageData(img, 0, 0);
  return (beamTex = new THREE.CanvasTexture(c));
}

// ------------------------------------------------------------------ assembled car

const flameGeo = new THREE.SphereGeometry(1, 16, 12).scale(0.07, 0.07, 0.34).translate(0, 0, -0.26);
const quad = new THREE.PlaneGeometry(1, 1);
const disc = new THREE.CircleGeometry(1, 28).rotateY(Math.PI / 2);

export class CarModel {
  /** Placed on the road; follows position and heading. */
  readonly root = new THREE.Group();
  /** Everything on springs. */
  readonly body = new THREE.Group();
  readonly half: [number, number];
  readonly anchors: Anchors;
  readonly wheelHome: V3[];
  readonly wheelRadius: number;
  /** Width of the front and rear wheels against the model. */
  readonly wheelWide: [number, number];
  readonly rimDisc: [number, number] | undefined;
  readonly u: CarUniforms;
  readonly flame = new THREE.Group();
  readonly shield: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  readonly mounts: Mounts;
  private innards: THREE.Group;
  private makeLoose: (part: number) => THREE.Mesh;
  private loose: THREE.Mesh[] = [];
  /** Middle of each part that can come off, in body space. */
  readonly partAt: V3[];
  private cabin: Cockpit | null = null;
  /** Parts of the outside that would be in the way when sitting inside. */
  private notInside: THREE.Object3D[] = [];
  private levels: THREE.Group[] = [];
  private wheels: THREE.InstancedMesh[] = [];
  private blur: THREE.InstancedMesh;
  private owned: THREE.Material[] = [];
  private flares: { s: THREE.Sprite; head: boolean }[] = [];
  private beam: THREE.Mesh | null = null;
  private nextHit = 0;
  private level = -1;
  private paint: THREE.MeshPhysicalMaterial;
  /** Which car this is (index into CAR_STYLES). */
  readonly car: number;

  /** `packed`: the car and its parts as one number (see config/cars.ts). */
  constructor(private core: RenderCore, private look: Look, assets: CarAssets, packed: number, color: string, private o: { env: THREE.Texture | null; /** Lights on. */ night: boolean; /** Strength of the neon under the car. */ neon?: number; dust: THREE.ColorRepresentation; envStrength: number }) {
    const build = unpackBuild(packed);
    const base = CAR_STYLES[build.car] ?? CAR_STYLES[0];
    this.car = CAR_STYLES.indexOf(base);
    const style: CarStyle = { ...base, livery: build.livery ? ((build.livery - 1) as CarStyle['livery']) : base.livery, rim: RIM_COLORS[build.rims] || base.rim };
    const addon = addonFor(assets, style.body, build.rockets, build.wing);
    const src = assets.bodies[style.body]!;
    this.anchors = ANCHORS[style.body];
    this.mounts = MOUNTS[style.body];
    this.half = this.anchors.half;
    this.wheelHome = src.wheels;
    this.wheelRadius = src.radius;
    this.wheelWide = src.wide ?? [1, 1];
    this.rimDisc = src.disc;
    this.u = {
      uHits: { value: Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uDirt: { value: 0 },
      uLights: { value: new THREE.Vector4(o.night ? 5 : 0.9, o.night ? 1.6 : 0.25, 0, 0) },
      uRim: { value: new THREE.Color(style.rim) },
      uDust: { value: new THREE.Color(o.dust) },
      uCrush: { value: new THREE.Vector4(0, 0, 0, 0) },
      uGone: { value: new Array(PARTS).fill(0) },
      uKind: { value: KINDS.indexOf(style.body) },
      uLift: { value: LIFT[style.body] },
      uPartLo: { value: PART_BOX[style.body].map(([lo]) => new THREE.Vector3(...lo)) },
      uPartHi: { value: PART_BOX[style.body].map(([, hi]) => new THREE.Vector3(...hi)) },
      uPart: { value: -1 },
    };
    const shadows = core.preset.shadows !== 'none';
    const paint = (this.paint = paintMaterial(core, look, this.u, style, color, o.env));
    const glass = glassMaterial(core, look, this.u, o.env);
    const trim = trimMaterial(core, look, this.u, o.env, false);
    const wheelMat = trimMaterial(core, look, this.u, o.env, true);
    for (const m of [paint, glass, trim, wheelMat]) m.envMapIntensity = o.envStrength;
    this.owned.push(paint, glass, trim, wheelMat);
    const kit = assets.kits[style.kit];
    const cabin = cabinFor(style.body, color);
    this.makeLoose = (part) => {
      const m = paintMaterial(core, look, { ...this.u, uPart: { value: part } }, style, color, o.env);
      m.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(src.geo.paint[1], m);
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      this.owned.push(m);
      return mesh;
    };
    this.partAt = PART_AT[style.body];
    // One now, so its shaders are ready before the first crash.
    this.root.add((this.loose[0] = this.makeLoose(0)));

    for (let lod = 0; lod < 3; lod++) {
      const g = new THREE.Group();
      const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, cast = true) => {
        if (!geo) return;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = shadows && cast;
        mesh.receiveShadow = shadows;
        if (mat === glass) mesh.renderOrder = 2;
        if (lod === 2) mesh.layers.enable(REFLECT_LAYER);
        // From an open cockpit the rest of the car is in plain sight.
        if (lod === 0 && (this.mounts.cabin.open ? geo === cabin : mat !== paint)) this.notInside.push(mesh);
        g.add(mesh);
      };
      add(src.geo.paint[lod], paint);
      add(src.geo.trim[lod], trim);
      add(src.geo.glass[lod], glass, false);
      add(kit.trim, trim);
      if (lod < 2) add(addon.trim, trim);
      if (lod < 2) add(cabin, trim, false);
      this.levels.push(g);
      this.body.add(g);
      const w = new THREE.InstancedMesh(src.geo.wheel[lod], wheelMat, 4);
      w.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      w.castShadow = shadows;
      w.receiveShadow = shadows;
      w.frustumCulled = false;
      this.wheels.push(w);
      this.root.add(w);
    }
    this.root.add(this.body);

    // What is behind the bodywork, seen once panels are missing.
    this.innards = new THREE.Group();
    this.innards.visible = false;
    const iron = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.55, metalness: 0.7, envMap: o.env });
    core.patchMaterial(iron);
    this.owned.push(iron);
    const top = { coupe: 0.6, rally: 0.74, muscle: 0.74, pickup: 1.05, formula: 0.44 }[style.body], up = style.body === 'pickup' ? 0.36 : 0;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), iron);
      b.position.set(x, y + up, z);
      b.receiveShadow = shadows;
      this.innards.add(b);
    };
    if (style.body === 'formula') {
      box(0.16, 0.12, 0.3, 0, 0.3, 1.86); box(0.2, 0.34, 0.8, 0, 0.66, -0.78); box(0.24, 0.2, 0.5, 0, 0.36, -1.72);
    } else {
      const t = top - up;
      box(1.24, 0.09, 0.07, 0, 0.44, 2.0); box(1.24, 0.09, 0.07, 0, 0.46, -1.98); // bumper beams
      box(1.1, 0.05, 1.0, 0, 0.3, 1.6); box(1.3, 0.05, 1.0, 0, 0.3, -1.6);
      box(0.62, t - 0.32, 0.5, 0, (t + 0.32) / 2, 1.5); box(0.4, 0.07, 0.42, 0.04, t + 0.02, 1.5); // engine
      box(0.9, 0.3, 0.05, 0, 0.5, 1.88); box(0.2, 0.16, 0.26, 0.42, t - 0.06, 1.5);
      if (style.body !== 'pickup') box(0.9, 0.36, 0.7, 0, 0.55, -1.5);
    }
    this.body.add(this.innards);

    const blurMat = new THREE.MeshStandardMaterial({ map: wheelBlur(), color: new THREE.Color(style.rim).lerp(new THREE.Color('#ffffff'), 0.5), transparent: true, depthWrite: false, roughness: 0.4, metalness: 0.7, envMap: o.env, side: THREE.DoubleSide });
    core.patchMaterial(blurMat);
    this.owned.push(blurMat);
    this.blur = new THREE.InstancedMesh(disc, blurMat, 4);
    this.blur.frustumCulled = false;
    this.blur.visible = false;
    this.root.add(this.blur);

    // Contact shadow: grounds the car even where the sun doesn't reach.
    const sm = new THREE.MeshBasicMaterial({ map: contactShadow(), color: 0x000000, transparent: true, opacity: shadows ? 0.72 : 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.shadow = new THREE.Mesh(quad, sm);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(this.half[0] * 2.75, this.half[1] * 2.35, 1);
    this.shadow.renderOrder = 1;
    this.owned.push(sm);
    this.root.add(this.shadow);

    if (build.glow > 0) {
      const gm = new THREE.MeshBasicMaterial({ map: underglow(), color: new THREE.Color(GLOW_COLORS[build.glow]).multiplyScalar(o.neon ?? 1.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      this.owned.push(gm);
      const glow = new THREE.Mesh(quad, gm);
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.035;
      glow.scale.set(this.half[0] * 3.9, this.half[1] * 2.75, 1);
      glow.renderOrder = 2;
      if (o.night) glow.layers.enable(REFLECT_LAYER);
      this.root.add(glow);
    }

    // Flames.
    const fire = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: look.time, uCore: { value: new THREE.Vector3(...FLAMES[build.flame].core) }, uMid: { value: new THREE.Vector3(...FLAMES[build.flame].mid) }, uTip: { value: new THREE.Vector3(...FLAMES[build.flame].tip) } },
      vertexShader: 'varying vec3 vN, vV; varying float vT; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; vT = clamp(-position.z / 0.6, 0.0, 1.0); gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying vec3 vN, vV; varying float vT; uniform float uTime; uniform vec3 uCore, uMid, uTip; ${NOISE}
        void main() {
          // Thick in the middle, gone at the edges, torn towards the tip.
          float body = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
          float torn = smoothstep(vT * 1.1 - 0.35, 1.0, vnoise(vec2(vT * 5.0 + uTime * 42.0, uTime * 9.0)) + (1.0 - vT) * 0.6);
          vec3 c = mix(uCore * 5.0, uMid * 2.6, smoothstep(0.0, 0.35, vT));
          c = mix(c, uTip * 1.6, smoothstep(0.45, 1.0, vT));
          gl_FragColor = vec4(c * body * torn * (1.0 - vT * 0.8), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.owned.push(fire);
    // Rockets burn much bigger than the exhaust pipes.
    for (const e of [...this.anchors.exhausts.map((at) => ({ at, size: 1 })), ...addon.nozzles]) {
      const f = new THREE.Group();
      f.position.set(...e.at);
      const jet = new THREE.Mesh(flameGeo, fire);
      jet.scale.setScalar(e.size);
      f.add(jet);
      this.flame.add(f);
    }
    this.flame.visible = false;
    this.body.add(this.flame);

    // Lens flares on lamps.
    const flare = (at: V3, col: THREE.Color, size: number, head: boolean) => {
      const m = new THREE.SpriteMaterial({ map: flareTexture(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.owned.push(m);
      const s = new THREE.Sprite(m);
      s.position.set(at[0], at[1], at[2] + (head ? 0.12 : -0.12));
      s.scale.setScalar(size);
      s.renderOrder = 6;
      if (o.night) s.layers.enable(REFLECT_LAYER);
      this.body.add(s);
      this.flares.push({ s, head });
    };
    for (const h of this.anchors.heads) flare(h, new THREE.Color(1, 0.94, 0.82), o.night ? 1.5 : 0.7, true);
    for (const t of this.anchors.tails) flare(t, new THREE.Color(1, 0.06, 0.03), 1, false);

    if (o.night) {
      const bm = new THREE.MeshBasicMaterial({ map: beamTexture(), color: new THREE.Color(1, 0.9, 0.74).multiplyScalar(0.085), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      this.owned.push(bm);
      this.beam = new THREE.Mesh(quad, bm);
      this.beam.rotation.x = -Math.PI / 2;
      this.beam.rotation.z = Math.PI;
      this.beam.scale.set(9, 24, 1);
      this.beam.position.set(0, 0.07, this.half[1] + 12);
      this.beam.renderOrder = 3;
      this.root.add(this.beam);
    }

    const shieldMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
      uniforms: { uTime: look.time },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float uTime;
        void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
          float band = 0.5 + 0.5 * sin(vP.y * 9.0 - uTime * 5.0);
          gl_FragColor = vec4(vec3(0.18, 0.55, 1.0) * (f * 2.2 + 0.05 + f * band * 0.5), 1.0); }`,
    });
    this.owned.push(shieldMat);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), shieldMat);
    this.shield.scale.set(1.75, Math.max(1.25, this.anchors.roof * 0.78), 2.95);
    this.shield.position.y = this.anchors.roof * 0.45;
    this.shield.renderOrder = 7;
    this.shield.visible = false;
    this.root.add(this.shield);
    this.setLevel(0);
  }

  /** The cabin around the driver, built when first needed. */
  get cockpit(): Cockpit {
    if (!this.cabin) {
      this.cabin = new Cockpit(this.core, this.look, this.mounts.cabin, this.paint.color, this.o.env, this.o.night);
      this.cabin.root.visible = false;
      this.body.add(this.cabin.root);
    }
    return this.cabin;
  }

  /** Show the cabin instead of glass and trim (you look out from inside). */
  setInside(on: boolean) {
    if (!on && !this.cabin) return;
    const root = this.cockpit.root;
    if (root.visible === on) return;
    root.visible = on;
    for (const o of this.notInside) o.visible = !on;
  }

  /** 0 = full detail … 2 = far away. */
  setLevel(l: number) {
    if (l === this.level) return;
    this.level = l;
    this.levels.forEach((g, i) => (g.visible = i === l));
    this.wheels.forEach((w, i) => (w.visible = i === l));
  }

  /** The reflection camera sees the simplest version of the other cars. */
  forReflection(on: boolean) {
    this.levels.forEach((g, i) => (g.visible = i === (on ? 2 : this.level)));
  }

  setWheel(i: number, m: THREE.Matrix4) {
    this.wheels[this.level].setMatrixAt(i, m);
    this.wheels[this.level].instanceMatrix.needsUpdate = true;
  }

  /** Stand still on all four wheels (showroom, no simulation driving it). */
  park() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), size = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    this.wheelHome.forEach((w, i) => this.setWheel(i, m.compose(new THREE.Vector3(...w), q.setFromAxisAngle(up, i % 2 === 1 ? Math.PI : 0), size.set(this.wheelWide[i < 2 ? 0 : 1], 1, 1))));
  }

  /** `amount` 0..1: how smeared the rims look. `mats` = steering/position without spin. */
  setBlur(amount: number, mats: THREE.Matrix4[]) {
    this.blur.visible = amount > 0.02 && this.level < 2;
    if (!this.blur.visible) return;
    (this.blur.material as THREE.MeshStandardMaterial).opacity = amount * 0.85;
    mats.forEach((m, i) => this.blur.setMatrixAt(i, m));
    this.blur.instanceMatrix.needsUpdate = true;
  }

  /** Lamps: brake 0..1, night running lights are always on. */
  setLights(brake: number, camDot: number) {
    const night = this.o.night;
    this.u.uLights.value.set(night ? 5 : 0.9, night ? 1.6 : 0.08, brake * 7, 0);
    for (const f of this.flares) {
      // Flares only face forwards (heads) or backwards (tails).
      const facing = Math.max(0, f.head ? camDot : -camDot);
      const k = f.head ? (night ? 1.1 : 0.22) : (night ? 0.4 : 0) + brake * 0.95;
      f.s.material.opacity = Math.min(1, k * facing ** 1.5);
      f.s.visible = f.s.material.opacity > 0.01;
    }
  }

  /** Dent the bodywork at a point in body space (x left, y up, z forward). */
  dent(x: number, y: number, z: number, strength: number) {
    const hits = this.u.uHits.value;
    // Hitting the same spot again makes that dent worse.
    for (const h of hits) if (h.w > 0 && Math.hypot(h.x - x, h.y - y, h.z - z) < 0.45) {
      h.w = Math.min(1, h.w + strength * 0.5);
      return;
    }
    hits[this.nextHit].set(x, y, z, Math.min(1, strength));
    this.nextHit = (this.nextHit + 1) % MAX_HITS;
  }

  /** Crumple the ends and sides, 0..1 each. */
  setCrush(front: number, rear: number, left: number, right: number) {
    this.u.uCrush.value.set(front, rear, left, right);
  }

  /** Take a part off the car (or put it back). */
  setGone(part: number, gone: boolean) {
    this.u.uGone.value[part] = gone ? 1 : 0;
    this.innards.visible = this.u.uGone.value.some((g, i) => g > 0 && i !== 3 && i !== 4);
  }

  /** The same part as a separate object that can fly through the air. */
  loosePart(part: number): THREE.Mesh {
    return (this.loose[part] ??= this.makeLoose(part));
  }

  repair() {
    for (const h of this.u.uHits.value) h.w = 0;
    this.u.uDirt.value = 0;
  }

  setBeams(on: boolean) {
    if (this.beam) this.beam.visible = on;
  }

  get paintColor() {
    return this.paint.color;
  }

  dispose() {
    this.root.removeFromParent();
    for (const l of this.loose) l?.removeFromParent();
    this.innards.children.forEach((b) => (b as THREE.Mesh).geometry.dispose());
    this.cabin?.dispose();
    for (const m of this.owned) m.dispose();
    for (const w of [...this.wheels, this.blur]) w.dispose();
    this.shield.geometry.dispose();
  }
}
