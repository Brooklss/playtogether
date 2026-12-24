/**
 * The world you race through: landscape, sea, sky, plants, buildings and the
 * track. The landscape is built in 256 m squares around the camera, finer up
 * close; a coarse version of the whole map fills in the distance.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import { CHUNK_SIZE, Track, emptyHit, type SceneryInstance } from '../sim/track';
import { clamp, hash01, smoothstep } from '../sim/math';
import type { Atmosphere } from './atmosphere';
import { Foliage, PLANTS, type PlantKind } from './foliage';
import { lavaMaterial, loadSurfaces, metalMaterial, propMaterial, roadMaterial, terrainMaterial, waterMaterial, waveTexture, type Sink, type Surfaces } from './ground';
import { basalt, boulder, floodlight, grandstand, mesa, rockMaterial, snowman, trafficCone, tyreWall } from './rocks';
import { Scatter, type Item, type Kind, type Part } from './scatter';
import { Knockables } from './knock';
import { PlanarReflection, REFLECT_LAYER, type Look } from './shading';
import { BUILDINGS, Structures, VARIANTS, type BuildingKind } from './structures';
import { Trackside } from './trackside';

interface Chunk { cx: number; cz: number; lod: number; terrain: THREE.Mesh | null; water: THREE.Mesh | null }

/** Grid cells per 256 m square for near/middle/far, by terrain detail setting. */
const LOD_RES = [[24, 12, 6], [44, 22, 10], [64, 32, 16]];
const LAMP = new THREE.Color(1, 0.72, 0.42);
/** Brightness of a street light (candela-like). */
const LAMP_POWER = 340;

const GRASS_TILE = 16;

export class World {
  readonly group = new THREE.Group();
  private chunks = new Map<string, Chunk>();
  private terrainMat: THREE.Material;
  private waterMat: THREE.Material | null = null;
  private waves: THREE.Texture | null = null;
  private lava: { volcano?: [number, number, number, number]; time: { value: number } } | undefined;
  private owned: { dispose(): void }[] = [];
  private radius: number;
  private sink: Sink = { cam: { value: new THREE.Vector3() }, radius: { value: 600 } };
  private queue: string[] = [];
  private hit = emptyHit();
  private lastCam = new THREE.Vector3();
  private scatter: Scatter;
  /** Cones and the like that cars send flying. */
  readonly knock: Knockables;
  private kinds = new Map<string, Kind[]>();
  private trackside: Trackside;
  private structures: Structures;
  private lampLights: THREE.PointLight[] = [];
  readonly planar: PlanarReflection | null;
  readonly night: boolean;
  private grass: { mesh: THREE.InstancedMesh; tiles: Map<string, { slot: number; x: number; z: number }>; free: number[]; per: number; cx: number; cz: number; todo: boolean } | null = null;
  private lampPick: { l: { x: number; y: number; z: number; rot: number }; d: number }[] = [];
  private lampTick = 0;

  static async create(core: RenderCore, assets: AssetLoader, track: Track, scene: THREE.Scene, look: Look, atmo: Atmosphere, onProgress: (f: number) => void) {
    const foliage = new Foliage(core, look, atmo);
    const kinds = new Set<string>(track.def.scenery.map((s) => s.kind));
    const sfp = loadSurfaces(assets, track.def, (f) => onProgress(f * 0.8));
    const green = !track.def.sky.night && track.def.sky.weather !== 'snow' && !['canyon', 'volcano'].includes(track.def.theme);
    const [sf] = await Promise.all([sfp, foliage.load(assets, kinds, green && core.preset.name !== 'low')]);
    onProgress(1);
    return new World(core, track, scene, look, atmo, sf, foliage);
  }

  private constructor(private core: RenderCore, private track: Track, scene: THREE.Scene, private look: Look, private atmo: Atmosphere, private sf: Surfaces, readonly foliage: Foliage) {
    const def = track.def, preset = core.preset;
    this.night = !!def.sky.night;
    this.radius = Math.min(preset.viewDistance * 0.75, 1100);
    this.sink.radius.value = this.radius;
    const water = def.world.water ?? -1e4;
    this.lava = def.world.lava ? { volcano: def.world.volcano, time: look.time } : undefined;
    this.terrainMat = terrainMaterial(core, sf, atmo, water, undefined, this.lava);
    this.planar = sf.wet && preset.bloom ? new PlanarReflection(core, preset.name === 'ultra' ? 0.6 : 0.42) : null;
    const lamps = track.lamps.length && this.night && def.lamps
      ? { every: track.main.length / Math.round(track.main.length / def.lamps.every), offset: def.lamps.offset ?? 2.2, color: LAMP.clone().multiplyScalar(LAMP_POWER) } : null;
    const road = roadMaterial(core, look, sf, atmo, this.planar, def, lamps);
    this.trackside = new Trackside(core, track, look, atmo, sf, road);
    this.structures = new Structures(core, atmo, this.night, def.theme === 'coastal');
    this.scatter = new Scatter({ low: 0.45, medium: 0.7, high: 1, ultra: 1.5 }[preset.name]);
    this.knock = new Knockables(track, this.scatter);
    this.group.add(this.trackside.group, this.scatter.group);
    if (def.world.water !== undefined) {
      this.waves = waveTexture();
      this.waterMat = this.lava ? lavaMaterial(look, atmo) : waterMaterial(look, atmo, def, this.waves);
    }
    this.buildFar();
    if (this.night && preset.name !== 'low') {
      for (let i = 0; i < (preset.name === 'medium' ? 2 : 4); i++) {
        const l = new THREE.PointLight(LAMP, 0, 48, 2);
        this.lampLights.push(l);
        this.group.add(l);
      }
    }
    if (foliage.grassGeo) this.buildGrass();
    scene.add(this.group);
  }

  // ------------------------------------------------------------------ models

  /** Drawing recipe for a kind of object; several entries = random variants. */
  private recipe(name: string): Kind[] {
    const known = this.kinds.get(name);
    if (known) return known;
    const shadows = this.core.preset.shadows !== 'none';
    const f = this.foliage, st = this.structures;
    let out: Kind[] = [];
    if (PLANTS.has(name)) {
      const k = name as PlantKind;
      const parts = (lod: number, cast: boolean): Part[] => {
        const g = f.geometry(k, lod);
        const p: Part[] = [];
        if (g.wood) p.push({ geo: g.wood, mat: f.wood(k), cast: cast && shadows, receive: true });
        if (g.leaves) p.push({ geo: g.leaves, mat: f.leaves(k), cast: cast && shadows, receive: lod < 1, depth: shadows ? f.leafDepth(k) : undefined });
        return p;
      };
      const far = f.impostor(k);
      this.owned.push(far.geo);
      out = [{
        id: name, radius: far.height * 0.75, height: far.height,
        levels: [{ until: 48, parts: parts(0, true) }, { until: 150, parts: parts(1, true) }, { until: Infinity, parts: [{ geo: far.geo, mat: far.mat, receive: false }] }],
        mirror: { until: 170, parts: parts(2, false) },
      }];
    } else if (BUILDINGS.has(name)) {
      const k = name as BuildingKind;
      const mat = st.material;
      for (let v = 0; v < VARIANTS[k]; v++) {
        const near = st.geometry(k, v, false), far = st.geometry(k, v, true);
        const s = near.boundingSphere!;
        out.push({
          id: `${name}${v}`, radius: s.radius, height: s.center.y * 2,
          levels: [{ until: 190, parts: [{ geo: near, mat, cast: shadows }] }, { until: Infinity, parts: [{ geo: far, mat, cast: shadows }] }],
          mirror: { until: this.night ? 520 : 260, parts: [{ geo: far, mat }] },
        });
      }
    } else if (name === 'rock' || name === 'boulder' || name === 'iceRock') {
      const top = name === 'iceRock' ? new THREE.Color(0.82, 0.87, 0.95) : this.sf.strata || this.lava ? null : new THREE.Color(0.07, 0.1, 0.025);
      const mat = rockMaterial(this.core, this.sf, this.atmo, top, name === 'iceRock' ? 1 : 0.75, 3.2);
      this.owned.push(mat);
      const R = name === 'boulder' ? 2.6 : name === 'iceRock' ? 2 : 1.35;
      for (let v = 0; v < 4; v++) {
        const g = [14, 6, 2].map((d) => boulder(11 + v * 7 + R * 3, d).scale(R, R, R));
        this.owned.push(...g);
        out.push({ id: `${name}${v}`, radius: R * 1.5, height: R * 1.5, levels: [{ until: 40, parts: [{ geo: g[0], mat, cast: shadows }] }, { until: 130, parts: [{ geo: g[1], mat, cast: shadows }] }, { until: 700, parts: [{ geo: g[2], mat }] }] });
      }
    } else if (name === 'basalt') {
      const mat = rockMaterial(this.core, this.sf, this.atmo, null, 0, 2.4);
      this.owned.push(mat);
      for (let v = 0; v < 3; v++) {
        const near = basalt(5 + v * 13, 1), far = basalt(5 + v * 13, 0);
        this.owned.push(near, far);
        out.push({ id: `${name}${v}`, radius: 4.5, height: 5.5, levels: [{ until: 90, parts: [{ geo: near, mat, cast: shadows }] }, { until: 900, parts: [{ geo: far, mat, cast: shadows }] }] });
      }
    } else if (name === 'grandstand' || name === 'tyres') {
      const mat = propMaterial(this.core, this.atmo);
      this.owned.push(mat);
      const stand = name === 'grandstand';
      for (let v = 0; v < (stand ? 3 : 1); v++) {
        const near = stand ? grandstand(v + 3, false) : tyreWall(false), far = stand ? grandstand(v + 3, true) : tyreWall(true);
        this.owned.push(near, far);
        out.push({
          id: `${name}${v}`, radius: stand ? 17 : 2.6, height: stand ? 12 : 1.3,
          levels: [{ until: stand ? 85 : 60, parts: [{ geo: near, mat, cast: shadows }] }, { until: stand ? Infinity : 420, parts: [{ geo: far, mat, cast: shadows }] }],
          mirror: { until: stand ? 320 : 120, parts: [{ geo: far, mat }] },
        });
      }
    } else if (name === 'floodlight') {
      const [mast, lamps] = floodlight(), mat = propMaterial(this.core, this.atmo);
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.97, 0.9).multiplyScalar(this.sf.wet ? 9 : 1) });
      this.owned.push(mast, lamps, mat, glow);
      const parts = [{ geo: mast, mat, cast: shadows }, { geo: lamps, mat: glow, receive: false }];
      out = [{ id: name, radius: 12, height: 23, levels: [{ until: Infinity, parts }], mirror: { until: 420, parts: [{ geo: mast, mat }, { geo: lamps, mat: glow }] } }];
    } else if (name === 'mesa') {
      const mat = rockMaterial(this.core, this.sf, this.atmo, new THREE.Color(0.42, 0.2, 0.1), 0.5, 13);
      const a = mesa(0), b = mesa(1);
      this.owned.push(mat, a, b);
      out = [{ id: name, radius: 70, height: 46, levels: [{ until: 420, parts: [{ geo: a, mat, cast: shadows }] }, { until: Infinity, parts: [{ geo: b, mat }] }], mirror: { until: 700, parts: [{ geo: b, mat }] } }];
    } else if (name === 'lamp') {
      const l = st.lamp();
      const mat = metalMaterial(this.core, this.atmo, 'steel');
      this.owned.push(mat);
      out = [{ id: name, radius: 5.5, height: 9, levels: [{ until: 320, parts: [{ geo: l.pole, mat, cast: shadows }, { geo: l.head, mat: l.headMat, receive: false }] }, { until: this.night ? Infinity : 500, parts: [{ geo: l.head, mat: l.headMat, receive: false }] }], mirror: this.night ? { until: 520, parts: [{ geo: l.head, mat: l.headMat }, { geo: l.pole, mat }] } : undefined }];
    } else if (name === 'neonSign') {
      const b = st.billboard();
      const mat = metalMaterial(this.core, this.atmo, 'dark');
      this.owned.push(mat);
      out = b.screens.map((s, i) => ({ id: `${name}${i}`, radius: 6, height: 8.4, levels: [{ until: Infinity, parts: [{ geo: b.frame, mat, cast: shadows }, { geo: s, mat: b.mat, receive: false }] }], mirror: { until: 420, parts: [{ geo: s, mat: b.mat }] } }));
    } else if (name === 'cone' || name === 'snowman' || name === 'crate') {
      const geo = name === 'snowman' ? snowman() : trafficCone();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: name === 'cone' ? 0.45 : 0.85, side: THREE.DoubleSide });
      this.core.patchMaterial(mat);
      this.owned.push(geo, mat);
      out = [{ id: name, radius: 2, height: 2, levels: [{ until: 260, parts: [{ geo, mat, cast: shadows }] }] }];
    }
    this.kinds.set(name, out);
    return out;
  }

  private itemsFor(ch: Chunk, key: string): Item[] {
    const density = this.core.preset.sceneryDensity;
    const items: Item[] = [];
    const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), s3 = new THREE.Vector3();
    for (const s of this.track.scenery(ch.cx, ch.cz)) {
      if (s.r <= 0 && s.keep > density) continue;
      const kinds = this.recipe(s.kind);
      if (!kinds.length) continue;
      const pick = hash01(Math.round(s.x * 3), Math.round(s.z * 7));
      const kind = kinds[Math.floor(pick * kinds.length) % kinds.length];
      const block = BUILDINGS.has(s.kind);
      s3.set(s.scale, block ? 1 : s.scale, s.scale);
      if (PLANTS.has(s.kind)) s3.y *= 0.9 + pick * 0.25;
      const stone = s.kind === 'rock' || s.kind === 'boulder' || s.kind === 'iceRock';
      const y = block ? s.y - 0.05 : Math.min(s.y, this.meshHeight(s.x, s.z)) - (stone ? 0.35 * s.scale : 0.1);
      let rot = s.rot;
      if (s.kind === 'neonSign') rot = this.boardAngle(s);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, y, s.z), q.setFromAxisAngle(up, rot), s3);
      // Trees rarely stand perfectly straight.
      if (PLANTS.has(s.kind) && s.kind !== 'cactus') m.multiply(TILT.makeRotationFromEuler(EU.set((pick - 0.5) * 0.12, 0, (s.keep - 0.5) * 0.12)));
      const item: Item = { kind, matrix: m, x: s.x, y, z: s.z, size: s.scale };
      items.push(item);
      this.knock.add(key, s.kind, item);
    }
    return items;
  }

  /** Height of the *drawn* ground, which is flatter than the exact one on slopes. */
  private meshHeight(x: number, z: number) {
    const cell = CHUNK_SIZE / LOD_RES[Math.min(2, this.core.preset.terrainDetail)][0];
    const i = Math.floor(x / cell), j = Math.floor(z / cell), u = x / cell - i, v = z / cell - j;
    const h = (p: number, q: number) => this.track.terrainHeight((i + p) * cell, (j + q) * cell, this.hit);
    // Same diagonals as the triangles in `landscape`.
    const a = h(0, 0), b = h(1, 0), c = h(0, 1), d = h(1, 1);
    if (Math.abs(a - d) > Math.abs(b - c)) return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    return v > u ? a + (c - a) * v + (d - c) * u : a + (b - a) * u + (d - b) * v;
  }

  /** Boards stand at an angle so approaching drivers can read them. */
  private boardAngle(s: SceneryInstance) {
    if (!this.track.nearestRoad(s.x, s.z, 60, this.hit)) return s.rot;
    const p = this.track.paths[this.hit.path], i = this.hit.i, side = this.hit.lateral > 0 ? -1 : 1;
    const tx = p.tx[i], tz = p.tz[i];
    return Math.atan2(-tz * side * 0.55 - tx, tx * side * 0.55 - tz);
  }

  // ------------------------------------------------------------------ landscape

  /** What covers the ground: x = second cover, y = soil or beach, z = bare rock. */
  private layers(x: number, y: number, z: number, out: number[]) {
    const def = this.track.def, water = def.world.water;
    const n = this.track.noise.noise(x * 0.011 + 40, z * 0.011) * 0.5 + 0.5;
    const n2 = this.track.noise.noise(x * 0.034, z * 0.034 + 90) * 0.5 + 0.5;
    out[0] = clamp(smoothstep(0.42, 0.74, n * 0.7 + n2 * 0.3), 0, 1);
    out[1] = water !== undefined ? 1 - smoothstep(water + 1.6, water + 3.4, y + n2 * 1.4) : 0;
    out[2] = 0;
    if (def.colors.peakHeight !== undefined) out[2] = 0;
    if (def.world.terrain.kind === 'mountains') out[2] = smoothstep(60, 220, y) * 0.16;
    if (def.world.terrain.kind === 'canyon') out[2] = smoothstep(10, 30, y) * 0.14;
    if (this.lava) { out[2] = smoothstep(0.35, 0.7, n2) * 0.3; out[1] = 1 - smoothstep(water! + 0.8, water! + 2.2, y + n2 * 0.8); }
    if (this.night) out[0] = n > 0.4 ? 1 : 0;
  }

  private landscape(x0: number, z0: number, size: number, res: number, skirt: boolean, stretch = 0) {
    const n = res + 1, step = size / res, W = n + 2;
    // The outermost rows of the coarse map reach out to the horizon.
    const X = (i: number, o: number) => o + i * step + (stretch && i <= 1 ? (i - 2) * stretch : stretch && i >= res - 1 ? (i - res + 2) * stretch : 0);
    const H = new Float32Array(W * W);
    for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) H[(j + 1) * W + i + 1] = this.track.terrainHeight(X(i, x0), X(j, z0), this.hit);
    const total = n * n + (skirt ? 4 * n : 0);
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), lay = new Float32Array(total * 3);
    const l = [0, 0, 0];
    let low = Infinity;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = (j * n + i) * 3, h = H[(j + 1) * W + i + 1], x = X(i, x0), z = X(j, z0);
      const dx = (H[(j + 1) * W + i + 2] - H[(j + 1) * W + i]) / (X(i + 1, x0) - X(i - 1, x0));
      const dz = (H[(j + 2) * W + i + 1] - H[j * W + i + 1]) / (X(j + 1, z0) - X(j - 1, z0));
      const len = Math.hypot(dx, 1, dz);
      pos[v] = x; pos[v + 1] = h; pos[v + 2] = z;
      nor[v] = -dx / len; nor[v + 1] = 1 / len; nor[v + 2] = -dz / len;
      this.layers(x, h, z, l);
      lay[v] = l[0]; lay[v + 1] = l[1]; lay[v + 2] = l[2];
      if (h < low) low = h;
    }
    const idx: number[] = [];
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      // Split each square along its flatter diagonal, so ridges stay smooth lines.
      if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) > Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) idx.push(a, c, b, b, c, d);
      else idx.push(a, c, d, a, d, b);
    }
    if (skirt) {
      let v = n * n;
      const edge = (get: (k: number) => number, flip: boolean) => {
        const s = v;
        for (let k = 0; k < n; k++, v++) {
          const a = get(k) * 3;
          for (let q = 0; q < 3; q++) { pos[v * 3 + q] = pos[a + q]; nor[v * 3 + q] = nor[a + q]; lay[v * 3 + q] = lay[a + q]; }
          pos[v * 3 + 1] -= step * 0.6;
        }
        for (let k = 0; k < n - 1; k++) {
          const a = get(k), b = get(k + 1), c = s + k, d = c + 1;
          if (flip) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      };
      edge((k) => k, true);
      edge((k) => res * n + k, false);
      edge((k) => k * n, false);
      edge((k) => k * n + res, true);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('lay', new THREE.BufferAttribute(lay, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();

    // Sea surface over the same grid, so it knows how deep the water is.
    let wet: THREE.BufferGeometry | null = null;
    const level = this.track.def.world.water;
    if (level !== undefined && low < level + 0.4) {
      wet = new THREE.BufferGeometry();
      const wp = new Float32Array(n * n * 3), wd = new Float32Array(n * n);
      for (let k = 0; k < n * n; k++) { wp[k * 3] = pos[k * 3]; wp[k * 3 + 1] = level; wp[k * 3 + 2] = pos[k * 3 + 2]; wd[k] = level - pos[k * 3 + 1]; }
      const wi: number[] = [];
      for (let k = 0; k < res * res * 6; k += 3) if (Math.max(wd[idx[k]], wd[idx[k + 1]], wd[idx[k + 2]]) > -0.1) wi.push(idx[k], idx[k + 1], idx[k + 2]);
      wet.setAttribute('position', new THREE.BufferAttribute(wp, 3));
      wet.setAttribute('depth', new THREE.BufferAttribute(wd, 1));
      wet.setIndex(wi);
      wet.computeBoundingSphere();
    }
    return { land: g, sea: wet };
  }

  private buildFar() {
    const size = this.track.def.world.size * 1.6;
    const { land, sea } = this.landscape(-size, -size, size * 2, 170, false, 2400);
    const mat = terrainMaterial(this.core, this.sf, this.atmo, this.track.def.world.water ?? -1e4, this.sink, this.lava);
    this.owned.push(mat, land);
    const far = new THREE.Mesh(land, mat);
    far.frustumCulled = false;
    this.group.add(far);
    if (sea && this.waves) {
      const wm = this.lava ? lavaMaterial(this.look, this.atmo, this.sink) : waterMaterial(this.look, this.atmo, this.track.def, this.waves, this.sink);
      this.owned.push(wm, sea);
      const w = new THREE.Mesh(sea, wm);
      w.frustumCulled = false;
      w.renderOrder = 2;
      this.group.add(w);
    }
  }

  private buildNext() {
    const key = this.queue.shift();
    const ch = key ? this.chunks.get(key) : undefined;
    if (!key || !ch) return;
    const res = LOD_RES[Math.min(2, this.core.preset.terrainDetail)][ch.lod];
    const fresh = !ch.terrain;
    this.drop(ch);
    const { land, sea } = this.landscape(ch.cx * CHUNK_SIZE, ch.cz * CHUNK_SIZE, CHUNK_SIZE, res, true);
    ch.terrain = new THREE.Mesh(land, this.terrainMat);
    ch.terrain.receiveShadow = this.core.preset.shadows !== 'none';
    ch.terrain.castShadow = false;
    ch.terrain.layers.enable(REFLECT_LAYER);
    this.group.add(ch.terrain);
    if (sea && this.waterMat) {
      ch.water = new THREE.Mesh(sea, this.waterMat);
      ch.water.renderOrder = 2;
      ch.water.layers.enable(REFLECT_LAYER);
      this.group.add(ch.water);
    }
    if (fresh) this.scatter.set(key, this.itemsFor(ch, key));
  }

  private drop(ch: Chunk) {
    for (const m of [ch.terrain, ch.water]) if (m) { m.removeFromParent(); m.geometry.dispose(); }
    ch.terrain = ch.water = null;
  }

  // ------------------------------------------------------------------ grass

  private buildGrass() {
    const per = { low: 0, medium: 130, high: 300, ultra: 480 }[this.core.preset.name];
    const slots = 72;
    const mesh = new THREE.InstancedMesh(this.foliage.grassGeo!, this.foliage.grassMat!, slots * per);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (mesh.instanceMatrix.array as Float32Array).fill(0);
    mesh.frustumCulled = false;
    mesh.receiveShadow = this.core.preset.shadows !== 'none';
    this.group.add(mesh);
    this.grass = { mesh, tiles: new Map(), free: Array.from({ length: slots }, (_, i) => i), per, cx: NaN, cz: NaN, todo: true };
  }

  /**
   * Keep the tiles around the camera planted; a few new ones per frame.
   * Nothing to do (and nothing allocated) until the camera enters another tile.
   */
  private updateGrass(cam: THREE.Vector3, max: number) {
    const g = this.grass;
    if (!g || max <= 0) return;
    const cx = Math.floor(cam.x / GRASS_TILE), cz = Math.floor(cam.z / GRASS_TILE), R = 4;
    if (cx === g.cx && cz === g.cz && !g.todo) return;
    if (cx !== g.cx || cz !== g.cz) {
      g.cx = cx; g.cz = cz;
      for (const [k, t] of g.tiles) {
        if (Math.hypot(t.x - cx, t.z - cz) > R + 1) { g.tiles.delete(k); g.free.push(t.slot); this.plant(false, 0, 0, t.slot); }
      }
    }
    let made = 0;
    g.todo = false;
    for (let r = 0; r <= R; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || Math.hypot(dx, dz) > R) continue;
      const k = `${cx + dx},${cz + dz}`;
      if (g.tiles.has(k) || !g.free.length) continue;
      if (made >= max) { g.todo = true; return; }
      const slot = g.free.pop()!;
      g.tiles.set(k, { slot, x: cx + dx, z: cz + dz });
      this.plant(true, cx + dx, cz + dz, slot);
      made++;
    }
  }

  private plant(grow: boolean, tx: number, tz: number, slot: number) {
    const g = this.grass!, a = g.mesh.instanceMatrix.array as Float32Array, off = slot * g.per * 16;
    a.fill(0, off, off + g.per * 16);
    const x0 = tx * GRASS_TILE, z0 = tz * GRASS_TILE;
    const reach = this.track.roadDistance(x0 + 8, z0 + 8);
    if (grow && reach < 130) {
      const l = [0, 0, 0];
      // Tiles well away from the tarmac skip the exact road test for every blade.
      const roadside = reach < 48;
      let n = 0;
      for (let i = 0; i < g.per; i++) {
        const h1 = hash01(tx * 731 + i, tz * 517 + 3), h2 = hash01(tx * 397 + i * 5, tz * 911 + 7), h3 = hash01(tx + i * 17, tz * 3 + i);
        const x = x0 + h1 * GRASS_TILE, z = z0 + h2 * GRASS_TILE;
        const y = this.track.terrainHeight(x, z, this.hit);
        if (roadside && this.track.nearestRoad(x, z, 24, this.hit) && Math.abs(this.hit.lateral) < this.hit.halfWidth + 1.15 + h3 * 0.5) continue;
        this.layers(x, y, z, l);
        if (l[1] > 0.35 || h3 < l[1]) continue;
        const s = 0.55 + h3 * 0.95, rot = h1 * 40;
        M4.compose(V.set(x, y - 0.04, z), Q.setFromAxisAngle(UP, rot), S3.set(s, s * (0.75 + h2 * 0.6), s)).toArray(a, off + n++ * 16);
      }
    }
    g.mesh.instanceMatrix.addUpdateRange(off, g.per * 16);
    g.mesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ every frame

  private lodFor(d: number) { return d < 165 ? 0 : d < 500 ? 1 : 2; }

  /** Build everything around the start before the race begins. */
  async prebuild(cam: THREE.PerspectiveCamera, onProgress: (f: number) => void) {
    this.update(cam, false);
    const total = this.queue.length;
    let done = 0;
    while (this.queue.length) {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 30) { this.buildNext(); done++; }
      onProgress(total ? done / total : 1);
      await new Promise((r) => setTimeout(r, 0));
    }
    this.updateGrass(this.lastCam, 200);
    this.scatter.update(cam, true);
  }

  update(camera: THREE.PerspectiveCamera, budget = true) {
    camera.updateMatrixWorld();
    const cam = this.lastCam.setFromMatrixPosition(camera.matrixWorld);
    this.atmo.follow(cam);
    this.sink.cam.value.copy(cam);
    const R = this.radius, C = CHUNK_SIZE;
    const ccx = Math.floor(cam.x / C), ccz = Math.floor(cam.z / C), cr = Math.ceil(R / C) + 1;
    const limit = this.track.def.world.size * 1.6;
    const wanted = new Set<string>();
    let changed = false;
    for (let dz = -cr; dz <= cr; dz++) for (let dx = -cr; dx <= cr; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      if (Math.abs(cx * C) > limit || Math.abs(cz * C) > limit) continue;
      const d = Math.hypot(clamp(cam.x, cx * C, (cx + 1) * C) - cam.x, clamp(cam.z, cz * C, (cz + 1) * C) - cam.z);
      if (d > R) continue;
      const key = `${cx},${cz}`, lod = this.lodFor(d);
      wanted.add(key);
      const ch = this.chunks.get(key);
      if (!ch) this.chunks.set(key, { cx, cz, lod, terrain: null, water: null });
      // Refine early, but only simplify once clearly out of range.
      else if (ch.terrain && (lod < ch.lod || (lod > ch.lod && this.lodFor(d - 60) > ch.lod))) ch.lod = lod;
      else continue;
      if (!this.queue.includes(key)) { this.queue.push(key); changed = true; }
    }
    for (const [key, ch] of this.chunks) if (!wanted.has(key)) {
      this.drop(ch);
      this.scatter.delete(key);
      this.knock.drop(key);
      this.chunks.delete(key);
    }
    if (changed) {
      const d = (k: string) => { const [x, z] = k.split(',').map(Number); return Math.hypot((x + 0.5) * C - cam.x, (z + 0.5) * C - cam.z); };
      this.queue.sort((a, b) => d(a) - d(b));
    }
    if (!budget) return;
    // One near square of ground costs about 4 ms to shape, far ones a fraction
    // of that: stop as soon as the frame's share is used, and never shape
    // ground and plant two grass tiles in the same frame.
    const t0 = performance.now(), ms = this.core.preset.name === 'low' ? 2 : 2.5;
    let built = 0;
    while (this.queue.length && performance.now() - t0 < ms) { this.buildNext(); built++; }
    this.updateGrass(cam, built && performance.now() - t0 > ms ? 1 : 2);
    this.scatter.update(camera);
  }

  /** Move the real light sources to the street lights nearest to a point. */
  updateLamps(x: number, z: number) {
    const L = this.lampLights;
    if (!L.length) return;
    // Which lamps are nearest changes slowly; how far they are is cheap to refresh.
    if (this.lampTick++ % 6 === 0 || this.lampPick.length === 0) {
      this.lampPick = this.track.lamps.map((l) => ({ l, d: Math.hypot(l.x - x, l.z - z) })).sort((a, b) => a.d - b.d).slice(0, L.length + 1);
    } else {
      for (const q of this.lampPick) q.d = Math.hypot(q.l.x - x, q.l.z - z);
      this.lampPick.sort((a, b) => a.d - b.d);
    }
    const near = this.lampPick;
    // Each fades to nothing before another lamp takes its place.
    const edge = Math.min(75, near[L.length]?.d ?? 75);
    L.forEach((p, i) => {
      const q = near[i];
      if (!q) { p.intensity = 0; return; }
      const s = Math.sin(q.l.rot), c = Math.cos(q.l.rot);
      p.position.set(q.l.x + s * 2.65, q.l.y + 8.4, q.l.z + c * 2.65);
      p.intensity = LAMP_POWER * (1 - smoothstep(edge * 0.72, edge, q.d));
    });
  }

  updateBoxes(active: (i: number) => boolean) {
    this.trackside.updateBoxes(active);
  }

  get chunkCount() { return this.chunks.size; }
  get pending() { return this.queue.length; }

  dispose() {
    for (const ch of this.chunks.values()) this.drop(ch);
    this.trackside.dispose();
    this.scatter.dispose();
    this.structures.dispose();
    this.foliage.dispose();
    this.grass?.mesh.dispose();
    this.terrainMat.dispose();
    this.waterMat?.dispose();
    this.waves?.dispose();
    this.planar?.dispose();
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const V = new THREE.Vector3();
const S3 = new THREE.Vector3();
const Q = new THREE.Quaternion();
const M4 = new THREE.Matrix4();
const TILT = new THREE.Matrix4();
const EU = new THREE.Euler();
