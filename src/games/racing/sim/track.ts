/**
 * Track: turns a MapDef into queryable geometry, deterministically, so the
 * host, every client and the unit tests all agree on the world.
 *
 *  - Road centre lines (main loop + shortcuts) sampled every ~2 m
 *  - Fast "where is the nearest road" queries via a spatial grid
 *  - Terrain height function (theme noise, flattened around the road)
 *  - Scenery placement per world chunk (seeded), with collision circles
 *  - Item box rows, boost pads, start grid
 */
import type { MapDef, SceneryKind, SceneryRule, TrackPoint } from './mapTypes';
import { Noise2D, clamp, hash, hash01, lerp, rng, smoothstep } from './math';

export const SAMPLE_SPACING = 2;
export const CHUNK_SIZE = 256;
const GRID_CELL = 32;
const SHOULDER = 3;
const BLEND = 45;
const FIELD_RES = 16;

export interface Path {
  index: number;
  closed: boolean;
  width: number;
  n: number;
  length: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Unit tangent in XZ. */
  tx: Float32Array;
  tz: Float32Array;
  barrier: Uint8Array;
  /** For shortcuts: where they join/leave the main loop (distance along main). */
  entryAlong: number;
  exitAlong: number;
}

export interface RoadHit {
  path: number;
  /** Sample index (segment start) and fraction to the next sample. */
  i: number;
  t: number;
  /** Distance along this path. */
  along: number;
  /** Signed distance from the centre line (+ = right of driving direction). */
  lateral: number;
  /** Road surface height at the projection. */
  y: number;
  halfWidth: number;
  /** Squared horizontal distance to the centre line. */
  dist2: number;
}

export interface SceneryInstance {
  kind: SceneryKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  /** Collision radius (0 = no collision). */
  r: number;
  /** Deterministic 0..1 value used for quality-based thinning. */
  keep: number;
}

export interface ItemBoxDef { id: number; x: number; y: number; z: number }
/** A ramp on the main road, in road coordinates (metres along it / right of its centre). */
export interface RampDef { start: number; length: number; lat: number; half: number; height: number; roll: boolean }
export interface PadDef { x: number; y: number; z: number; yaw: number; path: number; i: number }

/** Solid things. Cones, crates and snowmen are light: cars knock them over (view/knock.ts). */
const COLLIDE_RADIUS: Partial<Record<SceneryKind, number>> = {
  pine: 0.9, snowPine: 0.9, palm: 0.6, broadleaf: 1.1, cactus: 0.7, deadTree: 0.6,
  rock: 1.6, boulder: 3, iceRock: 2.2, lamp: 0.35, house: 6, building: 9, tower: 8,
  skyscraper: 12, neonSign: 0.5, mesa: 50,
  cherry: 0.8, pagoda: 5.5, basalt: 2.6, grandstand: 14, tyres: 1.9, floodlight: 0.7, post: 0.7,
};

/** Cars are put back on the road before they get further out than this. */
const SOLID_WITHIN = 90;

/** Buildings are blocks: half width and half depth of their walls (see view/structures.ts). */
export const FOOTPRINT: Partial<Record<SceneryKind, [number, number]>> = {
  building: [8.5, 6.5], house: [5.25, 4.2], tower: [9, 9], skyscraper: [13, 13], pagoda: [4.6, 4.6], grandstand: [14, 6], tyres: [2.3, 0.75],
};

/** How far beside the road the pillars of a gate stand. */
export const GATE_OUT = 2.1;

export class Track {
  readonly def: MapDef;
  readonly paths: Path[] = [];
  readonly main: Path;
  readonly noise: Noise2D;
  readonly noise2: Noise2D;
  readonly waterLevel: number;
  readonly itemBoxes: ItemBoxDef[] = [];
  readonly boostPads: PadDef[] = [];
  readonly ramps: RampDef[] = [];
  /** Street lights standing along the main road, in driving order. */
  readonly cones: SceneryInstance[] = [];
  readonly lamps: (SceneryInstance & { along: number; side: number })[] = [];
  private frontage: SceneryInstance[] = [];
  readonly sectors = 16;
  private grid = new Map<number, number[]>();
  private field!: Float32Array;
  private fieldN = 0;
  private fieldOrigin = 0;
  private sceneryCache = new Map<number, SceneryInstance[]>();

  constructor(def: MapDef) {
    this.def = def;
    this.noise = new Noise2D(def.seed);
    this.noise2 = new Noise2D(def.seed * 7 + 13);
    this.waterLevel = def.world.water ?? -1e9;

    this.main = this.buildPath(def.track.points, true, def.track.width, 0);
    this.applyJumps();
    this.applyBarriers();
    this.placeRamps();
    this.paths.push(this.main);
    (def.shortcuts ?? []).forEach((s, k) => this.paths.push(this.buildShortcut(s.points, s.width, k + 1)));
    for (const p of this.paths) this.indexPath(p);
    this.buildDistanceField();
    this.placeItems();
    this.placeLamps();
    this.placeFrontage();
    this.placeWalls();
    this.placeCones();
  }

  // ------------------------------------------------------------------ building

  private buildPath(points: TrackPoint[], closed: boolean, width: number, index: number): Path {
    const dense = sampleCatmullRom(points, closed, 24);
    // Cumulative 3D length of the dense polyline.
    const cum = [0];
    for (let i = 1; i < dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    let total = cum[cum.length - 1];
    if (closed) {
      const a = dense[dense.length - 1];
      const b = dense[0];
      total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const n = Math.max(4, Math.round(total / SAMPLE_SPACING) + (closed ? 0 : 1));
    const step = closed ? total / n : total / (n - 1);
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const z = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const d = i * step;
      while (j < dense.length - 1 && cum[j + 1] < d) j++;
      const a = dense[j];
      const b = j + 1 < dense.length ? dense[j + 1] : dense[0];
      const segLen = (j + 1 < cum.length ? cum[j + 1] : total) - cum[j];
      const t = segLen > 0 ? clamp((d - cum[j]) / segLen, 0, 1) : 0;
      x[i] = lerp(a[0], b[0], t);
      z[i] = lerp(a[1], b[1], t);
      y[i] = lerp(a[2], b[2], t);
    }
    // Smooth the elevation profile so control points don't create bumps.
    for (let pass = 0; pass < 3; pass++) smoothArray(y, 6, closed);
    const path: Path = {
      index, closed, width, n, length: total, x, y, z,
      tx: new Float32Array(n), tz: new Float32Array(n), barrier: new Uint8Array(n), entryAlong: 0, exitAlong: 0,
    };
    this.computeTangents(path);
    return path;
  }

  private computeTangents(p: Path) {
    for (let i = 0; i < p.n; i++) {
      const a = p.closed ? (i - 1 + p.n) % p.n : Math.max(0, i - 1);
      const b = p.closed ? (i + 1) % p.n : Math.min(p.n - 1, i + 1);
      const dx = p.x[b] - p.x[a];
      const dz = p.z[b] - p.z[a];
      const l = Math.hypot(dx, dz) || 1;
      p.tx[i] = dx / l;
      p.tz[i] = dz / l;
    }
  }

  private buildShortcut(points: TrackPoint[], width: number, index: number): Path {
    // Shortcut y values are offsets from a straight line between the main
    // road heights where the shortcut leaves and rejoins.
    const p = this.buildPath(points, false, width, index);
    const start = this.projectOnPathGlobal(this.main, p.x[0], p.z[0]);
    const end = this.projectOnPathGlobal(this.main, p.x[p.n - 1], p.z[p.n - 1]);
    p.entryAlong = start.along;
    p.exitAlong = end.along;
    for (let i = 0; i < p.n; i++) {
      const s = i / (p.n - 1);
      const offset = p.y[i] * Math.sin(Math.PI * s); // offsets fade to 0 at both ends
      p.y[i] = lerp(start.y, end.y, s) + offset;
    }
    return p;
  }

  private applyJumps() {
    const p = this.main;
    for (const j of this.def.jumps ?? []) {
      const lip = j.at * p.length;
      for (let i = 0; i < p.n; i++) {
        let d = i * (p.length / p.n) - (lip - j.length);
        if (d < 0) d += p.length;
        if (d >= 0 && d <= j.length) {
          const u = d / j.length;
          p.y[i] += j.height * u * u; // concave ramp: gentle start, steep lip
        } else if (d > j.length && d < j.length + j.height * 16) {
          // The far side is a long downhill, never a cliff.
          const u = (d - j.length) / (j.height * 16);
          p.y[i] += j.height * (1 - u * u * (3 - 2 * u));
        }
      }
    }
  }

  private placeRamps() {
    for (const r of this.def.ramps ?? []) {
      this.ramps.push({ start: r.at * this.main.length - r.length, length: r.length, lat: r.side, half: r.width / 2, height: r.height, roll: !!r.roll });
    }
  }

  /**
   * Height of a ramp's deck above the road, `along` metres into the lap.
   * Barrel-roll ramps are twisted: towards the lip the side nearest the middle
   * of the road sinks and the other one rises, which flips the car over.
   */
  rampHeight(r: RampDef, along: number, lateral: number): number {
    const u = clamp((along - r.start) / r.length, 0, 1);
    const h = r.height * (0.25 * u + 0.75 * u * u); // gets steeper towards the lip
    if (!r.roll) return h;
    const across = clamp((lateral - r.lat) / r.half, -1, 1) * (r.lat < 0 ? -1 : 1); // 1 = the high side
    return h * (1 + across * 0.62 * u);
  }

  /** The ramp under this point of the road, if any. */
  rampAt(hit: RoadHit): RampDef | null {
    if (hit.path !== 0) return null;
    for (const r of this.ramps) if (hit.along >= r.start && hit.along <= r.start + r.length && Math.abs(hit.lateral - r.lat) <= r.half) return r;
    return null;
  }

  private applyBarriers() {
    const p = this.main;
    for (const [a, b] of this.def.barriers ?? []) {
      for (let i = 0; i < p.n; i++) {
        const f = i / p.n;
        if (a <= b ? f >= a && f <= b : f >= a || f <= b) p.barrier[i] = 1;
      }
    }
  }

  private indexPath(p: Path) {
    for (let i = 0; i < p.n; i++) {
      const key = cellKey(Math.floor(p.x[i] / GRID_CELL), Math.floor(p.z[i] / GRID_CELL));
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(p.index * 1_000_000 + i);
    }
  }

  /**
   * Approximate distance-to-road field (chamfer transform on a 16 m grid).
   * Used to shape big terrain features (canyon walls, far mountains).
   */
  private buildDistanceField() {
    const size = this.def.world.size * 1.6;
    const n = Math.ceil((size * 2) / FIELD_RES) + 1;
    this.fieldN = n;
    this.fieldOrigin = -size;
    const f = new Float32Array(n * n).fill(1e6);
    for (const p of this.paths) {
      for (let i = 0; i < p.n; i++) {
        const gx = Math.round((p.x[i] - this.fieldOrigin) / FIELD_RES);
        const gz = Math.round((p.z[i] - this.fieldOrigin) / FIELD_RES);
        if (gx >= 0 && gz >= 0 && gx < n && gz < n) f[gz * n + gx] = 0;
      }
    }
    const a = FIELD_RES;
    const b = FIELD_RES * Math.SQRT2;
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        let v = f[z * n + x];
        if (x > 0) v = Math.min(v, f[z * n + x - 1] + a);
        if (z > 0) {
          v = Math.min(v, f[(z - 1) * n + x] + a);
          if (x > 0) v = Math.min(v, f[(z - 1) * n + x - 1] + b);
          if (x < n - 1) v = Math.min(v, f[(z - 1) * n + x + 1] + b);
        }
        f[z * n + x] = v;
      }
    }
    for (let z = n - 1; z >= 0; z--) {
      for (let x = n - 1; x >= 0; x--) {
        let v = f[z * n + x];
        if (x < n - 1) v = Math.min(v, f[z * n + x + 1] + a);
        if (z < n - 1) {
          v = Math.min(v, f[(z + 1) * n + x] + a);
          if (x < n - 1) v = Math.min(v, f[(z + 1) * n + x + 1] + b);
          if (x > 0) v = Math.min(v, f[(z + 1) * n + x - 1] + b);
        }
        f[z * n + x] = v;
      }
    }
    this.field = f;
  }

  /** Approximate distance from (x, z) to the nearest road centre line. */
  roadDistance(x: number, z: number): number {
    const n = this.fieldN;
    const fx = clamp((x - this.fieldOrigin) / FIELD_RES, 0, n - 1.001);
    const fz = clamp((z - this.fieldOrigin) / FIELD_RES, 0, n - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const f = this.field;
    const a = lerp(f[iz * n + ix], f[iz * n + ix + 1], tx);
    const b = lerp(f[(iz + 1) * n + ix], f[(iz + 1) * n + ix + 1], tx);
    let d = lerp(a, b, tz);
    // Outside the field: keep growing with distance from its edge.
    const out = Math.max(Math.abs(x), Math.abs(z)) + this.fieldOrigin;
    if (out > 0) d += out;
    return d;
  }

  private placeItems() {
    const p = this.main;
    let id = 0;
    for (const f of this.def.itemRows ?? []) {
      const i = Math.floor(f * p.n) % p.n;
      const rx = -p.tz[i];
      const rz = p.tx[i];
      const count = 4;
      for (let k = 0; k < count; k++) {
        const lat = ((k + 0.5) / count - 0.5) * p.width * 0.75;
        this.itemBoxes.push({ id: id++, x: p.x[i] + rx * lat, y: p.y[i] + 1.2, z: p.z[i] + rz * lat });
      }
    }
    for (const f of this.def.boostPads ?? []) {
      const i = Math.floor(f * p.n) % p.n;
      this.boostPads.push({ x: p.x[i], y: p.y[i], z: p.z[i], yaw: Math.atan2(p.tx[i], p.tz[i]), path: 0, i });
    }
  }

  /** Regular street lighting; skipped where a shortcut joins the road. */
  private placeLamps() {
    const o = this.def.lamps;
    if (!o) return;
    const count = Math.round(this.main.length / o.every);
    const step = this.main.length / count;
    const hit = emptyHit();
    for (let k = 0; k < count; k++) {
      const along = (k + 0.5) * step;
      const p = this.pointAt(along);
      const side = k % 2 ? 1 : -1;
      const lat = side * (this.main.width / 2 + (o.offset ?? 2.2));
      const x = p.x - p.tz * lat, z = p.z + p.tx * lat;
      if (!this.nearestRoad(x, z, 24, hit) || Math.abs(hit.lateral) < hit.halfWidth + 1.2) continue;
      const y = this.terrainHeight(x, z);
      if (y < this.waterLevel + 0.4) continue;
      this.lamps.push({ kind: 'lamp', x, y, z, rot: Math.atan2(p.tz * side, -p.tx * side), scale: 1, r: COLLIDE_RADIUS.lamp!, keep: 0, along, side });
    }
  }

  /** Rows of cones on the outside of corners, where cars run wide. */
  private placeCones() {
    if (!this.def.cones) return;
    const p = this.main, hit = emptyHit(), every = Math.max(1, Math.round(5 / SAMPLE_SPACING));
    let run = 0;
    for (let i = 0; i < p.n; i++) {
      const bend = this.curvature(i, 6);
      run = Math.abs(bend) > 0.006 ? run + 1 : 0;
      // The first few metres of a corner stay clear.
      if (run < 14 / SAMPLE_SPACING || i % every || p.barrier[i]) continue;
      const side = bend > 0 ? 1 : -1;
      const lat = side * (p.width / 2 + 1.9 + 0.35 * hash01(i, 3));
      const x = p.x[i] - p.tz[i] * lat, z = p.z[i] + p.tx[i] * lat;
      if (!this.nearestRoad(x, z, 24, hit) || Math.abs(hit.lateral) < hit.halfWidth + 1.2) continue;
      const y = this.terrainHeight(x, z);
      if (y < this.waterLevel + 0.4) continue;
      this.cones.push({ kind: 'cone', x, y, z, rot: hash01(i, 9) * 6.28, scale: 1, r: 0, keep: 0 });
    }
  }

  /** Tyre walls behind the outside of sharp corners, and the feet of gates. */
  private placeWalls() {
    const p = this.main, hit = emptyHit(), every = Math.round(4.7 / SAMPLE_SPACING);
    if (this.def.tyres) for (let i = 0; i < p.n; i += every) {
      const bend = this.curvature(i, 8);
      if (Math.abs(bend) < 0.0095 || p.barrier[i]) continue;
      const side = bend > 0 ? 1 : -1, lat = side * (p.width / 2 + 9.5);
      const x = p.x[i] - p.tz[i] * lat, z = p.z[i] + p.tx[i] * lat;
      if (!this.nearestRoad(x, z, 40, hit) || Math.abs(hit.lateral) < hit.halfWidth + 8) continue;
      this.cones.push({ kind: 'tyres', x, y: this.terrainHeight(x, z), z, rot: Math.atan2(p.tz[i] * side, -p.tx[i] * side), scale: 1, r: COLLIDE_RADIUS.tyres!, keep: 0 });
    }
    (this.def.avenues ?? []).forEach((o, oi) => {
      const r = rng(hash(this.def.seed, 78, oi, 6));
      for (const side of [-1, 1]) for (let along = o.every * r(); along < this.main.length; along += o.every * (0.8 + r() * 0.4)) {
        const keep = r(), out = o.offset + r() * 2.2, scale = 0.75 + r() * 0.35, rot = r() * 6.28, f = along / this.main.length;
        if (keep < (o.gaps ?? 0.1) || (o.ranges && !o.ranges.some(([a, b]) => (a <= b ? f >= a && f <= b : f >= a || f <= b)))) continue;
        const q = this.pointAt(along), lat = side * (p.width / 2 + out), x = q.x - q.tz * lat, z = q.z + q.tx * lat;
        if (!this.nearestRoad(x, z, 40, hit) || Math.abs(hit.lateral) - hit.halfWidth < o.offset - 0.6) continue;
        if ([...this.lamps, ...this.frontage].some((b) => (b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + 1.8) ** 2)) continue;
        this.cones.push({ kind: o.kind, x, y: this.terrainHeight(x, z), z, rot, scale, r: (COLLIDE_RADIUS[o.kind] ?? 0) * scale, keep });
      }
    });
    for (const f of this.def.gates ?? []) for (const side of [-1, 1]) {
      const i = Math.round(f * p.n) % p.n, lat = side * (p.width / 2 + GATE_OUT);
      this.cones.push({ kind: 'post', x: p.x[i] - p.tz[i] * lat, y: p.y[i], z: p.z[i] + p.tx[i] * lat, rot: 0, scale: 1, r: COLLIDE_RADIUS.post!, keep: 0 });
    }
  }

  /** Houses and shops lined up along the street. */
  private placeFrontage() {
    const hit = emptyHit();
    (this.def.frontage ?? []).forEach((o, oi) => {
      const r = rng(hash(this.def.seed, 77, oi, 5));
      for (const side of [-1, 1]) {
        for (let along = o.every * r(); along < this.main.length; along += o.every * (0.92 + r() * 0.2)) {
          const keep = r(), pick = r(), sc = lerp(0.95, 1.15, r()), jut = r();
          const f = along / this.main.length;
          if (o.ranges && !o.ranges.some(([a, b]) => (a <= b ? f >= a && f <= b : f >= a || f <= b))) continue;
          if (keep < (o.gaps ?? 0.12)) continue;
          const p = this.pointAt(along);
          const lat = side * (this.main.width / 2 + o.setback + 7 * sc + jut * 1.5);
          const x = p.x - p.tz * lat, z = p.z + p.tx * lat;
          // Stay clear of every road, including other parts of the loop.
          if (!this.nearestRoad(x, z, 70, hit) || Math.abs(hit.lateral) - hit.halfWidth < o.setback + 5.5) continue;
          const y = this.terrainHeight(x, z);
          if (y < this.waterLevel + 1) continue;
          const kind = o.kinds[Math.floor(pick * o.kinds.length)];
          this.frontage.push({ kind, x, y, z, rot: Math.atan2(p.tz * side, -p.tx * side), scale: sc, r: (COLLIDE_RADIUS[kind] ?? 8) * sc, keep: 0 });
        }
      }
    });
  }

  // ------------------------------------------------------------------ queries

  /** Project onto the segment pair around sample i of path p. */
  private projectNear(p: Path, i: number, x: number, z: number, out: RoadHit): number {
    let best = Infinity;
    for (let k = -1; k <= 0; k++) {
      let a = i + k;
      if (p.closed) a = (a + p.n) % p.n;
      else if (a < 0 || a >= p.n - 1) continue;
      const b = p.closed ? (a + 1) % p.n : a + 1;
      const ax = p.x[a];
      const az = p.z[a];
      const dx = p.x[b] - ax;
      const dz = p.z[b] - az;
      const len2 = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      const px = ax + dx * t;
      const pz = az + dz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < best) {
        best = d2;
        out.path = p.index;
        out.i = a;
        out.t = t;
        const step = p.closed ? p.length / p.n : p.length / (p.n - 1);
        out.along = (a + t) * step;
        const tx = lerp(p.tx[a], p.tx[b], t);
        const tz = lerp(p.tz[a], p.tz[b], t);
        // right vector = (-tz, tx)
        out.lateral = (x - px) * -tz + (z - pz) * tx;
        out.y = lerp(p.y[a], p.y[b], t);
        out.halfWidth = p.width / 2;
        out.dist2 = d2;
      }
    }
    return best;
  }

  /** Nearest point on a path searching locally around a hint sample. */
  projectLocal(p: Path, hint: number, x: number, z: number, out: RoadHit, range = 14): number {
    let bestI = -1;
    let bestD = Infinity;
    for (let k = -range; k <= range; k++) {
      let i = hint + k;
      if (p.closed) i = ((i % p.n) + p.n) % p.n;
      else if (i < 0 || i >= p.n) continue;
      const dx = p.x[i] - x;
      const dz = p.z[i] - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestI < 0) return Infinity;
    const d1 = this.projectNear(p, bestI, x, z, out);
    const tmp = { ...out };
    const nb = p.closed ? (bestI + 1) % p.n : Math.min(p.n - 1, bestI + 1);
    const d2 = this.projectNear(p, nb, x, z, tmp);
    if (d2 < d1) {
      Object.assign(out, tmp);
      return d2;
    }
    return d1;
  }

  /** Brute-force projection (used once at load for shortcuts). */
  private projectOnPathGlobal(p: Path, x: number, z: number): RoadHit {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < p.n; i++) {
      const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2;
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    const out = emptyHit();
    this.projectLocal(p, bestI, x, z, out, 2);
    return out;
  }

  /**
   * Nearest road (any path) within `radius` metres of the centre line.
   * Prefers the path whose surface we're actually on.
   */
  nearestRoad(x: number, z: number, radius: number, out: RoadHit): boolean {
    const cr = Math.ceil(radius / GRID_CELL);
    const cx = Math.floor(x / GRID_CELL);
    const cz = Math.floor(z / GRID_CELL);
    const bestPerPath = new Map<number, { i: number; d: number }>();
    for (let gz = cz - cr; gz <= cz + cr; gz++) {
      for (let gx = cx - cr; gx <= cx + cr; gx++) {
        const list = this.grid.get(cellKey(gx, gz));
        if (!list) continue;
        for (const code of list) {
          const pi = Math.floor(code / 1_000_000);
          const i = code - pi * 1_000_000;
          const p = this.paths[pi];
          const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2;
          const cur = bestPerPath.get(pi);
          if (!cur || d < cur.d) bestPerPath.set(pi, { i, d });
        }
      }
    }
    let found = false;
    let bestScore = Infinity;
    const tmp = emptyHit();
    for (const [pi, { i }] of bestPerPath) {
      const p = this.paths[pi];
      const d2 = this.projectLocal(p, i, x, z, tmp, 3);
      if (d2 > radius * radius) continue;
      // Score: distance relative to road half width (on-surface wins).
      const score = Math.sqrt(d2) / (p.width / 2);
      if (score < bestScore) {
        bestScore = score;
        Object.assign(out, tmp);
        found = true;
      }
    }
    return found;
  }

  /** Map a hit on any path to distance along the main loop (for progress). */
  mainAlong(hit: RoadHit): number {
    if (hit.path === 0) return hit.along;
    const p = this.paths[hit.path];
    let span = p.exitAlong - p.entryAlong;
    if (span < -this.main.length / 2) span += this.main.length;
    const a = p.entryAlong + span * (hit.along / p.length);
    return ((a % this.main.length) + this.main.length) % this.main.length;
  }

  // ------------------------------------------------------------------ terrain

  /** Theme terrain without road influence. */
  terrainRaw(x: number, z: number): number {
    const t = this.def.world.terrain;
    const s = t.scale;
    let h = t.base + t.amplitude * this.noise.fbm(x * s, z * s, 5);
    if (t.tilt) h += x * t.tilt[0] + z * t.tilt[1];
    if (this.def.world.volcano) h += this.volcano(x, z, this.def.world.volcano);
    const walls = t.walls ?? 0;
    if (walls > 0) {
      const d = this.roadDistance(x, z);
      if (t.kind === 'canyon') {
        const w = smoothstep(18, 95, d) * (0.7 + 0.3 * this.noise2.ridged(x * s * 2, z * s * 2, 3));
        let ch = walls * w;
        // Terraces give the layered sandstone look.
        const step = 11;
        const fl = Math.floor(ch / step) * step;
        ch = fl + smoothstep(0.65, 1, (ch - fl) / step) * step;
        h += ch;
      } else if (t.kind === 'mountains') {
        h += walls * smoothstep(60, 520, d) * this.massif(x * s * 0.6 + 3.1, z * s * 0.6 - 1.7, 5);
      } else {
        // Hills: distant mountain ring for a nice horizon.
        h += walls * smoothstep(500, 1500, d) * this.massif(x * s * 0.5, z * s * 0.5, 4);
      }
    }
    return h;
  }

  /** A cone that gets steeper towards the top, with gullies down its sides and a crater. */
  private volcano(x: number, z: number, [vx, vz, R, H]: [number, number, number, number]): number {
    const dx = x - vx, dz = z - vz, r = Math.hypot(dx, dz) / R;
    if (r >= 1) return 0;
    const rim = 0.1, k = 1 - Math.max(r, rim);
    const gully = this.noise2.ridged(Math.atan2(dz, dx) * 3.2 + 9, r * 1.6, 3);
    let h = H * (0.45 * k * k + 0.55 * k ** 3.2) * (1 - 0.16 * gully * smoothstep(rim, 0.3, r) * smoothstep(1, 0.6, r));
    if (r < rim) h -= H * 0.13 * (1 - (r / rim) ** 2);
    return h * smoothstep(40, 220, this.roadDistance(x, z));
  }

  /** Mountains: bent ridges with broad shoulders instead of lone spikes. */
  private massif(x: number, z: number, octaves: number): number {
    const bx = this.noise.noise(x * 0.9 + 7.3, z * 0.9) * 0.55, bz = this.noise.noise(x * 0.9, z * 0.9 + 4.1) * 0.55;
    const r = this.noise2.ridged(x + bx, z + bz, octaves);
    const broad = this.noise2.noise(x * 0.7 - 2.2, z * 0.7 + 5.5) * 0.5 + 0.5;
    return (r * 0.72 + broad * 0.28) * (1.3 - 0.3 * r * r);
  }

  /** Final ground height: theme terrain blended into the road and its shoulders. */
  terrainHeight(x: number, z: number, hit: RoadHit = emptyHit()): number {
    const raw = this.terrainRaw(x, z);
    const maxHalf = 16;
    // Cheap pre-check with the distance field (most of the world is far from roads).
    if (this.roadDistance(x, z) > maxHalf + SHOULDER + BLEND + FIELD_RES * 2) return raw;
    if (!this.nearestRoad(x, z, maxHalf + SHOULDER + BLEND, hit)) return raw;
    const edge = Math.abs(hit.lateral) - hit.halfWidth;
    const roadBase = hit.y - 0.25;
    if (edge <= SHOULDER) return roadBase;
    const t = smoothstep(0, 1, (edge - SHOULDER) / BLEND);
    return lerp(roadBase, raw, t);
  }

  /** Surface height where a car would sit: road if on it, else terrain. */
  terrainHeightOrRoad(x: number, z: number, hit: RoadHit = emptyHit()): number {
    if (this.nearestRoad(x, z, 20, hit) && Math.abs(hit.lateral) <= hit.halfWidth + 0.5) {
      const r = this.rampAt(hit);
      return hit.y + (r ? this.rampHeight(r, hit.along, hit.lateral) : 0);
    }
    return this.terrainHeight(x, z, hit);
  }

  // ------------------------------------------------------------------ scenery

  chunkKey(cx: number, cz: number) {
    return cellKey(cx, cz);
  }

  /** Deterministic scenery for one 256 m chunk (cached). */
  scenery(cx: number, cz: number): SceneryInstance[] {
    const key = cellKey(cx, cz);
    const cached = this.sceneryCache.get(key);
    if (cached) return cached;
    const out: SceneryInstance[] = [];
    const limit = this.def.world.size * 1.5;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    if (Math.abs(x0) > limit + CHUNK_SIZE || Math.abs(z0) > limit + CHUNK_SIZE) {
      this.sceneryCache.set(key, out);
      return out;
    }
    const hit = emptyHit();
    for (const l of [...this.lamps, ...this.frontage, ...this.cones]) if (Math.floor(l.x / CHUNK_SIZE) === cx && Math.floor(l.z / CHUNK_SIZE) === cz) out.push(l);
    this.def.scenery.forEach((rule, ri) => this.placeRule(rule, ri, cx, cz, x0, z0, hit, out));
    this.sceneryCache.set(key, out);
    return out;
  }

  private placeRule(rule: SceneryRule, ri: number, cx: number, cz: number, x0: number, z0: number, hit: RoadHit, out: SceneryInstance[]) {
    const r = rng(hash(this.def.seed, cx, cz, ri));
    const expected = (rule.density * CHUNK_SIZE * CHUNK_SIZE) / 10000;
    const count = Math.floor(expected) + (r() < expected % 1 ? 1 : 0);
    const [s0, s1] = rule.scale ?? [0.8, 1.25];
    for (let k = 0; k < count; k++) {
      const x = x0 + r() * CHUNK_SIZE;
      const z = z0 + r() * CHUNK_SIZE;
      const rot = r() * Math.PI * 2;
      const scale = lerp(s0, s1, r());
      const keep = r();
      // Cheap reject with the distance field before the exact query.
      const approx = this.roadDistance(x, z);
      if (rule.maxRoadDist !== undefined && approx > rule.maxRoadDist + 40) continue;
      if (approx < rule.minRoadDist - 30) continue;
      let roadDist = approx;
      let near = false;
      if (approx < 120) {
        near = this.nearestRoad(x, z, 140, hit);
        if (near) roadDist = Math.abs(hit.lateral) - hit.halfWidth;
      }
      if (roadDist < rule.minRoadDist) continue;
      if (rule.maxRoadDist !== undefined && roadDist > rule.maxRoadDist) continue;
      const y = this.terrainHeight(x, z, hit);
      if (y < this.waterLevel + 0.6) continue;
      if (rule.minHeight !== undefined && y < rule.minHeight) continue;
      if (rule.maxHeight !== undefined && y > rule.maxHeight) continue;
      // Nothing stands on a cliff.
      const steep = Math.hypot(this.terrainHeight(x + 2.5, z) - y, this.terrainHeight(x, z + 2.5) - y) / 2.5;
      if (steep > 0.85) continue;
      let finalRot = rot;
      if (rule.faceRoad && near) {
        // Face the road: rotate so local +z points at the centre line.
        const p = this.paths[hit.path];
        const tx = p.tx[hit.i];
        const tz = p.tz[hit.i];
        const side = hit.lateral > 0 ? -1 : 1;
        finalRot = Math.atan2(-tz * side, tx * side);
      }
      if (this.frontage.length && approx < 90 && this.frontage.some((b) => (b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + 5) ** 2)) continue;
      // Everything solid is solid, as far out as a car can get.
      const collide = rule.collide !== false && roadDist < SOLID_WITHIN ? (COLLIDE_RADIUS[rule.kind] ?? 0) * scale : 0;
      out.push({ kind: rule.kind, x, y, z, rot: finalRot, scale, r: collide, keep });
    }
  }

  /** Colliding scenery near a point (for car physics). */
  collidersNear(x: number, z: number): SceneryInstance[] {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const res: SceneryInstance[] = [];
    // Also look into the neighbouring chunk when we're near its border.
    const fx = x / CHUNK_SIZE - cx;
    const fz = z / CHUNK_SIZE - cz;
    const nx = fx < 0.1 ? -1 : fx > 0.9 ? 1 : 0;
    const nz = fz < 0.1 ? -1 : fz > 0.9 ? 1 : 0;
    const chunks = new Set([cellKey(cx, cz), cellKey(cx + nx, cz), cellKey(cx, cz + nz), cellKey(cx + nx, cz + nz)]);
    for (const key of chunks) {
      const kx = Math.floor(key / 65536) - 32768;
      const kz = (key % 65536) - 32768;
      for (const s of this.scenery(kx, kz)) if (s.r > 0) res.push(s);
    }
    return res;
  }

  // ------------------------------------------------------------------ grid

  /** Start position for grid slot `k` (behind the start line). */
  startPose(k: number): { x: number; y: number; z: number; yaw: number; i: number } {
    const p = this.main;
    const step = p.length / p.n;
    const row = Math.floor(k / 2);
    const back = 10 + row * 8 + (k % 2) * 3;
    const i = (p.n - Math.round(back / step)) % p.n;
    const lat = (k % 2 === 0 ? -1 : 1) * p.width * 0.22;
    const rx = -p.tz[i];
    const rz = p.tx[i];
    return { x: p.x[i] + rx * lat, y: p.y[i], z: p.z[i] + rz * lat, yaw: Math.atan2(p.tx[i], p.tz[i]), i };
  }

  /** Point on the main loop at a distance along it (wraps). */
  pointAt(along: number): { x: number; y: number; z: number; tx: number; tz: number; i: number } {
    const p = this.main;
    const L = p.length;
    const a = ((along % L) + L) % L;
    const f = (a / L) * p.n;
    const i = Math.floor(f) % p.n;
    const j = (i + 1) % p.n;
    const t = f - Math.floor(f);
    return {
      x: lerp(p.x[i], p.x[j], t), y: lerp(p.y[i], p.y[j], t), z: lerp(p.z[i], p.z[j], t),
      tx: lerp(p.tx[i], p.tx[j], t), tz: lerp(p.tz[i], p.tz[j], t), i,
    };
  }

  /** Signed curvature (rad per metre) of the main loop around sample i. */
  curvature(i: number, span = 10): number {
    const p = this.main;
    const a = (i - span + p.n) % p.n;
    const b = (i + span) % p.n;
    const angA = Math.atan2(p.tx[a], p.tz[a]);
    const angB = Math.atan2(p.tx[b], p.tz[b]);
    let d = angB - angA;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d / (2 * span * SAMPLE_SPACING);
  }

  /** Random but deterministic value per instance for render-side thinning. */
  static keepValue(x: number, z: number) {
    return hash01(Math.round(x * 10), Math.round(z * 10));
  }
}

export function emptyHit(): RoadHit {
  return { path: 0, i: 0, t: 0, along: 0, lateral: 0, y: 0, halfWidth: 1, dist2: Infinity };
}

function cellKey(cx: number, cz: number) {
  return (cx + 32768) * 65536 + (cz + 32768);
}

function smoothArray(a: Float32Array, radius: number, closed: boolean) {
  const n = a.length;
  const src = a.slice();
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -radius; k <= radius; k++) {
      let j = i + k;
      if (closed) j = ((j % n) + n) % n;
      else if (j < 0 || j >= n) continue;
      sum += src[j];
      cnt++;
    }
    a[i] = sum / cnt;
  }
}

/** Centripetal Catmull-Rom through [x, z, y] points → dense [x, z, y] list. */
export function sampleCatmullRom(points: TrackPoint[], closed: boolean, sub: number): TrackPoint[] {
  const n = points.length;
  const get = (i: number): TrackPoint => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const out: TrackPoint[] = [];
  const segs = closed ? n : n - 1;
  for (let s = 0; s < segs; s++) {
    const p0 = get(s - 1), p1 = get(s), p2 = get(s + 1), p3 = get(s + 2);
    const tj = (ti: number, a: TrackPoint, b: TrackPoint) => ti + Math.max(1e-4, Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0.5));
    const t0 = 0;
    const t1 = tj(t0, p0, p1);
    const t2 = tj(t1, p1, p2);
    const t3 = tj(t2, p2, p3);
    for (let k = 0; k < sub; k++) {
      const t = t1 + ((t2 - t1) * k) / sub;
      const pt: TrackPoint = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const a1 = ((t1 - t) / (t1 - t0)) * p0[c] + ((t - t0) / (t1 - t0)) * p1[c];
        const a2 = ((t2 - t) / (t2 - t1)) * p1[c] + ((t - t1) / (t2 - t1)) * p2[c];
        const a3 = ((t3 - t) / (t3 - t2)) * p2[c] + ((t - t2) / (t3 - t2)) * p3[c];
        const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
        const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
        pt[c] = ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
      }
      out.push(pt);
    }
  }
  if (!closed) out.push([...points[n - 1]] as TrackPoint);
  return out;
}
