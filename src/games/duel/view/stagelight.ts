/**
 * The light on a stage's set, worked out once per vertex: its lamps, its main
 * light, the light captured in its place, the shadows between them, and what
 * hangs in the air. It takes seconds for a whole stage, so it is done ahead of
 * time (scripts/build-duel-ahead.mjs) and read from a file. Every piece in the
 * file says what it was worked out from; where a stage has changed since, that
 * piece is worked out here again.
 */
import * as THREE from 'three';
import type { PlaceLight } from './realkit';

/** A lamp of the set. It shines round about, or with `to` and `cone` (degrees to each side) like a spot. `b`: it belongs to the second circuit, whose colour and strength change with the fight (`uLampB`). */
export interface Lamp { p: [number, number, number]; c: string; r: number; k?: number; to?: [number, number, number]; cone?: number; b?: boolean; /** Metres across: how soft its shadows are. */ size?: number; /** How much it shows in the haze (1 = like the others). */ haze?: number }
export interface Bake {
  /** The captured light that fills the shadows, and how strong it is. */
  place: PlaceLight; amb: number;
  /** Direction the main light travels. */
  dir: THREE.Vector3; key: string; keyK: number;
  lamps: Lamp[];
  /** How thick the air is: the lamps' light hangs in it. */
  haze?: number;
  /** Leave out shadows and the darkness near the floor (for things that hang or fly). */
  free?: boolean;
  /** The solid copy of the set; the first thing that is built with this light makes it. */
  occ?: Occ;
}

// ---------------------------------------------------------------- shadows of the set

const X0 = -18, Y0 = 0, Z0 = -20, CELL = 0.2, NX = 180, NY = 55, NZ = 136;
/** A coarse solid copy of a set: which 20 cm cubes have something in them. Put together when light first has to pass through it. */
export class Occ {
  private cubes: Uint8Array | null = null;
  /** `sig` tells it from other sets. Vertices with `thin` above 0 throw no shadow. */
  constructor(readonly sig: number[], private pos: ArrayLike<number>, private idx: ArrayLike<number>, private thin: ArrayLike<number>) {}
  private get g(): Uint8Array {
    if (!this.cubes) { this.cubes = new Uint8Array(NX * NY * NZ); this.mark(this.pos, this.idx, (v) => this.thin[v] > 0); }
    return this.cubes;
  }
  /** Triangles for which `skip(vertex)` is true let light through. */
  private mark(P: ArrayLike<number>, idx: ArrayLike<number>, skip: (v: number) => boolean) {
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

// ---------------------------------------------------------------- light on a point

/** What the lamps, the main light and the place give a point: written into `out` as r, g, b, second circuit, direction x, y, z, openness. */
const LUM = (c: THREE.Color) => c.r * 0.3 + c.g * 0.5 + c.b * 0.2;
export function lightUp(b: Bake, x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float32Array, rays = 3) {
  const o = b.occ, free = !!b.free || !o, C = b.place.cube, open = free ? 1 : o.open(x, y, z, nx, ny, nz), ao = open * (0.35 + 0.65 * open), amb = b.amb * ao;
  const ax = nx * nx, ay = ny * ny, az = nz * nz, fx = nx > 0 ? 0 : 3, fy = ny > 0 ? 6 : 9, fz = nz > 0 ? 12 : 15;
  let r = (C[fx] * ax + C[fy] * ay + C[fz] * az) * amb, g = (C[fx + 1] * ax + C[fy + 1] * ay + C[fz + 1] * az) * amb, bl = (C[fx + 2] * ax + C[fy + 2] * ay + C[fz + 2] * az) * amb, second = 0;
  let dx = nx * 0.15 * amb, dy = ny * 0.15 * amb + 0.1 * amb, dz = nz * 0.15 * amb;
  const D = b.dir, dl = Math.hypot(D.x, D.y, D.z), kx = -D.x / dl, ky = -D.y / dl, kz = -D.z / dl, kd = nx * kx + ny * ky + nz * kz;
  if (kd > 0 && b.keyK > 0) {
    let q = 1; if (!free) { q = 0; for (let i = 0; i < rays; i++) { const u = (i / Math.max(1, rays - 1) - 0.5) * 1.4; if (o.clear(x + nx * 0.22, y + ny * 0.22, z + nz * 0.22, x + kx * 14 + u, y + ky * 14, z + kz * 14 - u * 0.7)) q += 1 / rays; } }
    const s = kd * b.keyK * q, c = colour(b.key); r += c.r * s; g += c.g * s; bl += c.b * s; const m = LUM(c) * s; dx += kx * m; dy += ky * m; dz += kz * m;
  }
  for (const l of b.lamps) {
    const px = l.p[0] - x, py = l.p[1] - y, pz = l.p[2] - z, q = px * px + py * py + pz * pz, s = 1 / Math.sqrt(q + 0.01), cos = (nx * px + ny * py + nz * pz) * s;
    let f = (cos > 0 ? cos * 0.94 + 0.06 : 0.06 * (1 + cos)) * (l.r * l.r) / (q + l.r * l.r * 0.12) * (l.k ?? 1);
    if (f < 0.006) continue;
    if (l.to) f *= cone(l, -px * s, -py * s, -pz * s);
    if (f < 0.006) continue;
    if (!free) { const e = l.size ?? 0.5; let v = 0; for (let i = 0; i < rays; i++) { const a = i * 2.4 + 0.7, t = e * Math.sqrt((i + 0.3) / rays); if (o.clear(x + nx * 0.22, y + ny * 0.22, z + nz * 0.22, l.p[0] + Math.cos(a) * t, l.p[1] + Math.sin(a * 1.7) * t * 0.5, l.p[2] + Math.sin(a) * t)) v++; } f *= 0.05 + 0.95 * v / rays; }
    const c = colour(l.c);
    if (l.b) second += f; else { r += c.r * f; g += c.g * f; bl += c.b * f; const m = LUM(c) * f; dx += px * s * m; dy += py * s * m; dz += pz * s * m; }
  }
  const total = r * 0.3 + g * 0.5 + bl * 0.2 + 1e-4;
  out[0] = r; out[1] = g; out[2] = bl; out[3] = second; out[4] = dx / total; out[5] = dy / total; out[6] = dz / total; out[7] = open;
}
const colours = new Map<string, THREE.Color>();
function colour(c: string) { let k = colours.get(c); if (!k) colours.set(c, (k = new THREE.Color(c))); return k; }
function cone(l: Lamp, dx: number, dy: number, dz: number) {
  const t = l.to!, ax = t[0] - l.p[0], ay = t[1] - l.p[1], az = t[2] - l.p[2], L = Math.hypot(ax, ay, az) || 1, c = (dx * ax + dy * ay + dz * az) / L, out = Math.cos((l.cone ?? 30) * Math.PI / 180), k = Math.max(0, Math.min(1, (c - out) / ((1 - out) * 0.6)));
  return k * k * (3 - 2 * k);
}
/** Light that hangs in the air between the viewer and a point. */
function airLight(b: Bake, x: number, y: number, z: number, out: Float32Array, at: number) {
  const cx = Math.max(-6, Math.min(6, x * 0.45)), cy = 1.3, cz = 9, dx = x - cx, dy = y - cy, dz = z - cz, L = Math.hypot(dx, dy, dz), n = 12, st = Math.min(40, L) / n, h = b.haze ?? 0;
  let r = 0, g = 0, bl = 0;
  if (h > 0) for (const l of b.lamps) {
    if (l.b || l.haze === 0) continue;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * st / L, X = l.p[0] - cx - dx * t, Y = l.p[1] - cy - dy * t, Z = l.p[2] - cz - dz * t, q = X * X + Y * Y + Z * Z; let f = 1 / (q + 0.6);
      if (l.to) { const s = 1 / Math.sqrt(q + 0.01); f *= cone(l, -X * s, -Y * s, -Z * s); }
      sum += f;
    }
    const c = colour(l.c), f = sum * st * h * l.r * l.r * (l.k ?? 1) * (l.haze ?? 1) * 0.02; r += c.r * f; g += c.g * f; bl += c.b * f;
  }
  out[at] = r; out[at + 1] = g; out[at + 2] = bl;
}

// ---------------------------------------------------------------- ahead of time

/** The light on one set: rgb and second circuit, main direction and openness, and haze, per vertex. */
export interface SetLight { lit: Float32Array; dom: Int8Array; air: Uint8Array }
/** One piece of finished light, and the numbers it was worked out from. */
export interface Piece { sig: number[]; set?: SetLight; floor?: Uint16Array<ArrayBuffer> }

let pieces: Piece[] = [], tape: Piece[] | null = null;
/** Finished light for the stage that is built next (nothing: work it out). */
export function useLight(list: Piece[] | null) { pieces = list ?? []; }
/** Build tool: the light of everything that is built from now on goes in here too. */
export function recordLight(to: Piece[] | null) { tape = to; }

/** What a piece of light depends on, in numbers. */
function signature(b: Bake, extra: number[]): number[] {
  const out = [b.amb, b.dir.x, b.dir.y, b.dir.z, new THREE.Color(b.key).getHex(), b.keyK, b.haze ?? 0, b.free ? 1 : 0, b.lamps.length, ...extra];
  for (let f = 0; f < 18; f++) out.push(b.place.cube[f]);
  for (const l of b.lamps) out.push(...l.p, new THREE.Color(l.c).getHex(), l.r, l.k ?? 1, ...(l.to ?? [0, 0, 0]), l.cone ?? 30, l.b ? 1 : 0, l.size ?? 0.5, l.haze ?? 1);
  return out;
}
/** Sums that change when points move, come or go. */
function shape(P: ArrayLike<number>): number[] {
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < P.length; i += 3) { const k = 1 + ((i * 7) % 11); a += P[i] * k; b += P[i + 1] * k; c += P[i + 2] * k; d += Math.abs(P[i] * P[i + 1]) + Math.abs(P[i + 2]); }
  return [P.length, a, b, c, d];
}
/** Browsers differ in the last digits of a sine: equal to about five places will do. */
const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1e-5 * (1 + Math.abs(v)));
const find = (sig: number[]) => pieces.find((p) => same(sig, p.sig));

/** The light on a set. `glow` = the vertices that shine by themselves, `thin` = those that throw no shadow; `hazy` = work out the haze as well. */
export function setLight(b: Bake, P: ArrayLike<number>, N: ArrayLike<number>, idx: ArrayLike<number>, alb: ArrayLike<number>, glow: ArrayLike<number>, thin: ArrayLike<number>, hazy: boolean): SetLight {
  const n = P.length / 3;
  let bright = 0, sheer = 0; for (let i = 0; i < n; i++) { bright += glow[i] * (1 + alb[i * 4] + 2 * alb[i * 4 + 1] + 3 * alb[i * 4 + 2]) * (1 + (i % 7)); sheer += thin[i] * (1 + (i % 7)); }
  const mine = [...shape(P), idx.length, bright, sheer, hazy ? 1 : 0];
  if (!b.occ && !b.free) b.occ = new Occ([...shape(P), idx.length, sheer], P, idx, thin);
  const sig = signature(b, [...mine, ...(b.free ? [] : b.occ?.sig ?? [])]), had = find(sig);
  if (had?.set) { tape?.push(had); return had.set; }
  const lit = new Float32Array(n * 4), dom = new Int8Array(n * 4), air = new Uint8Array(n * 3), out = new Float32Array(8), ar = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    const e = glow[i], x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (e > 0) { for (let c = 0; c < 3; c++) lit[i * 4 + c] = alb[i * 4 + c] * e; continue; }
    lightUp(b, x, y, z, N[i * 3], N[i * 3 + 1], N[i * 3 + 2], out, z < -13 ? 1 : 3);
    lit.set([out[0], out[1], out[2], out[3]], i * 4);
    dom[i * 4] = Math.max(-127, Math.min(127, out[4] * 127)); dom[i * 4 + 1] = Math.max(-127, Math.min(127, out[5] * 127)); dom[i * 4 + 2] = Math.max(-127, Math.min(127, out[6] * 127)); dom[i * 4 + 3] = out[7] * 127;
    if (hazy) { airLight(b, x, y, z, ar, 0); for (let c = 0; c < 3; c++) air[i * 3 + c] = Math.min(255, ar[c] * 255); }
  }
  const set = { lit, dom, air };
  tape?.push({ sig, set });
  return set;
}

/** Points across and along the picture of the light on the floor: 25 cm apart near the fight. */
export const FW = 144, FD = 96;
/** What that picture covers: x from, to, z from, to. */
export const floorRect = (zFar: number): [number, number, number, number] => [-18, 18, Math.max(zFar, -16), 8];
export function floorLight(b: Bake, zFar: number): Uint16Array<ArrayBuffer> {
  const sig = signature(b, [zFar, ...(b.free ? [] : b.occ?.sig ?? [])]), had = find(sig);
  if (had?.floor) { tape?.push(had); return had.floor; }
  const [x0, x1, z0, z1] = floorRect(zFar), data = new Uint16Array(FW * FD * 4), raw = new Float32Array(FW * FD * 4), out = new Float32Array(8);
  for (let j = 0; j < FD; j++) for (let i = 0; i < FW; i++) { lightUp(b, x0 + (i + 0.5) / FW * (x1 - x0), 0, z0 + (j + 0.5) / FD * (z1 - z0), 0, 1, 0, out, 3); raw.set([out[0], out[1], out[2], out[3]], (j * FW + i) * 4); }
  for (let j = 0; j < FD; j++) for (let i = 0; i < FW; i++) for (let c = 0; c < 4; c++) {
    let s = 0, w = 0; for (let q = -1; q <= 1; q++) for (let a = -1; a <= 1; a++) { const I = i + a, J = j + q; if (I < 0 || J < 0 || I >= FW || J >= FD) continue; const k = (2 - Math.abs(a)) * (2 - Math.abs(q)); s += raw[(J * FW + I) * 4 + c] * k; w += k; }
    data[(j * FW + i) * 4 + c] = THREE.DataUtils.toHalfFloat(s / w);
  }
  tape?.push({ sig, floor: data });
  return data;
}
