/**
 * The tailor's toolkit: everything needed to cut solid garments, armour and
 * weapons to fit a hero body.
 *
 *  - `BodyScan` measures the resting body: polar cross-sections of the torso,
 *    arms, legs and head (`Field`), shrink-wrapping (`snap`) and skin weights
 *    copied from the nearest body vertices.
 *  - `Tailor` builds geometry in rest space: shells with thickness, bevelled
 *    edges and lining, straps, bevelled boxes, turned and extruded parts.
 *    Every vertex carries its material (colour slot, surface kind, roughness,
 *    metalness, glow) so a whole costume is one mesh and one draw call.
 *
 * Rest space = the body's T-pose in metres: +Z is forward, +Y up, the hero's
 * left is +X. Pieces are written for the left side; `mirror` makes the right.
 */
import * as THREE from 'three';

export type V3 = [number, number, number];

/** Surface kinds the costume shader knows (see costumeMaterial.ts). */
export const enum Kind { Plain = 0, Weave = 1, Leather = 2, Brushed = 3, Rubber = 4, Stone = 5, Paint = 6, Panel = 7, Knit = 8 }
/** Colour slots of a costume's palette. */
export const enum Slot { Cloth = 0, Cloth2 = 1, Trim = 2, Glow = 3, Metal = 4, Leather = 5, Dark = 6, Extra = 7 }

export interface Mat { slot: Slot; kind: Kind; rough: number; metal: number; glow?: number; shade?: number; stitch?: boolean }

/** How a piece follows the body: glued to one bone, copied from the nearest skin (optionally only some bones), or a custom blend. */
export type Skin = string | { near: RegExp } | ((x: number, y: number, z: number) => [string, number][]);

/** A surface addressed by angle and height, with an outward offset. */
export interface Surf { pt(a: number, h: number, off: number, out: V3): void }

const TAU = Math.PI * 2;
/** Cosine of the angle from which on two flat faces keep an edge between them (36°; bevels are 45°). */
const CREASE = 0.81;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- the body

export interface ScanInput {
  verts: Float32Array;
  normals: Float32Array;
  index: ArrayLike<number>;
  skinIndex: ArrayLike<number>;
  skinWeight: ArrayLike<number>;
  boneNames: string[];
  /** Rest position of every bone. */
  bone: (name: string) => V3;
}

/** Polar cross-sections along one axis. Axis y: angle 0 = front, +90° = the hero's left. Axis x (arms): angle 0 = up, +90° = front. */
export class Field implements Surf {
  private r: Float32Array;
  private c: Float32Array;
  constructor(readonly axis: 'x' | 'y', readonly lo: number, readonly hi: number, readonly nh: number, readonly na: number) {
    this.r = new Float32Array(nh * na);
    this.c = new Float32Array(nh * 2);
  }
  set(ih: number, c0: number, c1: number, rs: ArrayLike<number>) { this.c[ih * 2] = c0; this.c[ih * 2 + 1] = c1; for (let i = 0; i < this.na; i++) this.r[ih * this.na + i] = rs[i]; }
  radius(a: number, h: number): number {
    const fh = clamp((h - this.lo) / (this.hi - this.lo), 0, 1) * (this.nh - 1);
    const h0 = Math.min(this.nh - 2, Math.floor(fh)), th = fh - h0;
    let fa = (a / TAU) * this.na; fa = ((fa % this.na) + this.na) % this.na;
    const a0 = Math.floor(fa) % this.na, a1 = (a0 + 1) % this.na, ta = fa - Math.floor(fa);
    const R = this.r, n = this.na;
    return mix(mix(R[h0 * n + a0], R[h0 * n + a1], ta), mix(R[(h0 + 1) * n + a0], R[(h0 + 1) * n + a1], ta), th);
  }
  centre(h: number): [number, number] {
    const fh = clamp((h - this.lo) / (this.hi - this.lo), 0, 1) * (this.nh - 1);
    const h0 = Math.min(this.nh - 2, Math.floor(fh)), th = fh - h0;
    return [mix(this.c[h0 * 2], this.c[h0 * 2 + 2], th), mix(this.c[h0 * 2 + 1], this.c[h0 * 2 + 3], th)];
  }
  pt(a: number, h: number, off: number, out: V3) {
    const r = this.radius(a, h) + off, c = this.centre(h);
    if (this.axis === 'y') { out[0] = c[0] + Math.sin(a) * r; out[1] = h; out[2] = c[1] + Math.cos(a) * r; }
    else { out[0] = h; out[1] = c[0] + Math.cos(a) * r; out[2] = c[1] + Math.sin(a) * r; }
  }
  /** Blur the radii a little (cloth and plates do not follow every muscle). */
  blur(times = 1): this {
    const n = this.na, H = this.nh, src = this.r;
    for (let k = 0; k < times; k++) {
      const s = src.slice();
      for (let h = 0; h < H; h++) for (let a = 0; a < n; a++) {
        const g = (hh: number, aa: number) => s[clamp(hh, 0, H - 1) * n + ((aa % n) + n) % n];
        src[h * n + a] = Math.max(s[h * n + a], (g(h, a) * 4 + g(h, a - 1) * 2 + g(h, a + 1) * 2 + g(h - 1, a) * 2 + g(h + 1, a) * 2) / 12);
      }
    }
    return this;
  }
}

export class BodyScan {
  private readonly dom: Uint8Array;
  private grid: Map<number, number[]> | null = null;
  private readonly fields = new Map<string, Field>();
  private static readonly CELL = 0.04;
  constructor(readonly src: ScanInput) {
    const { verts, skinIndex, skinWeight } = src, n = verts.length / 3;
    this.dom = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let b = 0, w = -1;
      for (let k = 0; k < 4; k++) if (skinWeight[i * 4 + k] > w) { w = skinWeight[i * 4 + k]; b = skinIndex[i * 4 + k]; }
      this.dom[i] = b;
    }
  }
  /** The vertices by the 4 cm cube they are in: made when something is first cut to fit. */
  private get cells() {
    if (this.grid) return this.grid;
    const { verts } = this.src, grid = (this.grid = new Map<number, number[]>());
    for (let i = 0; i < verts.length / 3; i++) {
      const key = this.key(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]), c = grid.get(key);
      if (c) c.push(i); else grid.set(key, [i]);
    }
    return grid;
  }
  private key(x: number, y: number, z: number) {
    const s = BodyScan.CELL;
    return (Math.floor(x / s) + 64) + (Math.floor(y / s) + 8) * 128 + (Math.floor(z / s) + 64) * 16384;
  }
  dominant(i: number): string { return this.src.boneNames[this.dom[i]]; }

  /** Cross-sections of the part of the body whose main bones match `bones`. `hull` bridges hollows, as stretched cloth and plates do. */
  field(axis: 'x' | 'y', bones: RegExp, lo: number, hi: number, o: { nh?: number; na?: number; hull?: boolean; blur?: number } = {}): Field {
    const nh = o.nh ?? 40, na = o.na ?? 48;
    const key = `${axis}|${bones.source}|${lo.toFixed(3)}|${hi.toFixed(3)}|${nh}|${na}|${o.hull ? 1 : 0}|${o.blur ?? 0}`;
    const old = this.fields.get(key);
    if (old) return old;
    const { verts: V, index } = this.src;
    const ok = this.src.boneNames.map((b) => bones.test(b));
    const A = axis === 'x' ? 0 : 1, B = axis === 'x' ? 1 : 0, C = 2;
    const tris: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t], b = index[t + 1], c = index[t + 2];
      if (ok[this.dom[a]] && ok[this.dom[b]] && ok[this.dom[c]]) tris.push(a, b, c);
    }
    const f = new Field(axis, lo, hi, nh, na);
    let lastC: [number, number] = [0, 0], lastR: Float32Array | null = null;
    const pending: number[] = [];
    for (let ih = 0; ih < nh; ih++) {
      const h = lo + ((hi - lo) * ih) / (nh - 1);
      const seg: number[] = [];
      for (let t = 0; t < tris.length; t += 3) {
        const pts: number[] = [];
        for (let e = 0; e < 3; e++) {
          const i = tris[t + e] * 3, j = tris[t + ((e + 1) % 3)] * 3;
          const p = V[i + A] - h, q = V[j + A] - h;
          if ((p < 0) === (q < 0)) continue;
          const u = p / (p - q);
          pts.push(V[i + B] + (V[j + B] - V[i + B]) * u, V[i + C] + (V[j + C] - V[i + C]) * u);
        }
        if (pts.length === 4) seg.push(pts[0], pts[1], pts[2], pts[3]);
      }
      if (seg.length < 12) { if (lastR) f.set(ih, lastC[0], lastC[1], lastR); else pending.push(ih); continue; }
      let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
      for (let i = 0; i < seg.length; i += 2) { x0 = Math.min(x0, seg[i]); x1 = Math.max(x1, seg[i]); z0 = Math.min(z0, seg[i + 1]); z1 = Math.max(z1, seg[i + 1]); }
      const c0 = (x0 + x1) / 2, c1 = (z0 + z1) / 2;
      let poly = seg;
      if (o.hull) poly = hullSegments(seg);
      const rs = new Float32Array(na);
      for (let ia = 0; ia < na; ia++) {
        const a = (ia / na) * TAU;
        const dx = axis === 'y' ? Math.sin(a) : Math.cos(a), dz = axis === 'y' ? Math.cos(a) : Math.sin(a);
        let best = 0;
        for (let i = 0; i < poly.length; i += 4) {
          const ax = poly[i] - c0, az = poly[i + 1] - c1, ex = poly[i + 2] - poly[i], ez = poly[i + 3] - poly[i + 1];
          const det = dx * ez - dz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const r = (ax * ez - az * ex) / det, u = (ax * dz - az * dx) / det;
          if (r > best && u >= -0.02 && u <= 1.02) best = r;
        }
        rs[ia] = best;
      }
      fillGaps(rs);
      lastC = [c0, c1]; lastR = rs;
      f.set(ih, c0, c1, rs);
      if (pending.length) { for (const p of pending) f.set(p, c0, c1, rs); pending.length = 0; }
    }
    if (o.blur) f.blur(o.blur);
    this.fields.set(key, f);
    return f;
  }

  private near(x: number, y: number, z: number, k: number, ok: ((b: string) => boolean) | null, out: number[], dist: number[]) {
    const s = BodyScan.CELL, V = this.src.verts, cells = this.cells;
    out.length = 0; dist.length = 0;
    for (let ring = 1; ring <= 6; ring++) {
      out.length = 0; dist.length = 0;
      for (let iz = -ring; iz <= ring; iz++) for (let iy = -ring; iy <= ring; iy++) for (let ix = -ring; ix <= ring; ix++) {
        const c = cells.get(this.key(x + ix * s, y + iy * s, z + iz * s));
        if (!c) continue;
        for (const i of c) {
          if (ok && !ok(this.dominant(i))) continue;
          const dx = V[i * 3] - x, dy = V[i * 3 + 1] - y, dz = V[i * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz;
          if (out.length < k || d < dist[dist.length - 1]) {
            let p = dist.length;
            while (p > 0 && dist[p - 1] > d) p--;
            dist.splice(p, 0, d); out.splice(p, 0, i);
            if (out.length > k) { out.pop(); dist.pop(); }
          }
        }
      }
      if (out.length >= k && Math.sqrt(dist[dist.length - 1]) < ring * s) break;
    }
  }

  /** The nearest point of the (smoothed) skin and its normal. */
  snap(x: number, y: number, z: number, p: V3, n: V3, bones?: RegExp) {
    const id: number[] = [], ds: number[] = [];
    this.near(x, y, z, 10, bones ? (b) => bones.test(b) : null, id, ds);
    const V = this.src.verts, N = this.src.normals;
    let cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0, W = 0;
    for (let i = 0; i < id.length; i++) {
      const w = 1 / (ds[i] + 1e-4), v = id[i] * 3;
      cx += V[v] * w; cy += V[v + 1] * w; cz += V[v + 2] * w; nx += N[v] * w; ny += N[v + 1] * w; nz += N[v + 2] * w; W += w;
    }
    if (!W) { p[0] = x; p[1] = y; p[2] = z; n[0] = 0; n[1] = 1; n[2] = 0; return; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const d = (x - cx / W) * nx + (y - cy / W) * ny + (z - cz / W) * nz;
    p[0] = x - nx * d; p[1] = y - ny * d; p[2] = z - nz * d; n[0] = nx; n[1] = ny; n[2] = nz;
  }

  private wId: number[] = [];
  private wDs: number[] = [];
  /** Skin weights copied from the nearest skin: up to four [bone index, weight] pairs, summing to 1. */
  weights(x: number, y: number, z: number, bones: RegExp, si: number[], sw: number[]) {
    this.near(x, y, z, 6, (b) => bones.test(b), this.wId, this.wDs);
    const acc = new Map<number, number>();
    const { skinIndex, skinWeight, boneNames } = this.src;
    for (let i = 0; i < this.wId.length; i++) {
      const w = 1 / (this.wDs[i] + 4e-4), v = this.wId[i] * 4;
      for (let k = 0; k < 4; k++) { const b = skinIndex[v + k], q = skinWeight[v + k]; if (q > 0 && bones.test(boneNames[b])) acc.set(b, (acc.get(b) ?? 0) + q * w); }
    }
    const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0; for (const t of top) sum += t[1];
    for (let k = 0; k < 4; k++) { si.push(top[k]?.[0] ?? 0); sw.push(top[k] ? top[k][1] / sum : 0); }
    if (!top.length) sw[sw.length - 4] = 1;
  }
}

function fillGaps(r: Float32Array) {
  const n = r.length;
  if (!r.some((v) => v > 0)) { r.fill(0.05); return; }
  for (let i = 0; i < n; i++) {
    if (r[i] > 0) continue;
    let a = 1, b = 1;
    while (r[(i - a + n * 2) % n] <= 0) a++;
    while (r[(i + b) % n] <= 0) b++;
    r[i] = -mix(Math.abs(r[(i - a + n * 2) % n]), Math.abs(r[(i + b) % n]), a / (a + b));
  }
  for (let i = 0; i < n; i++) r[i] = Math.abs(r[i]);
}

function hullSegments(seg: number[]): number[] {
  const pts: [number, number][] = [];
  for (let i = 0; i < seg.length; i += 2) pts.push([seg[i], seg[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) { while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  const h = [...half(pts), ...half(pts.slice().reverse())];
  const out: number[] = [];
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; out.push(a[0], a[1], b[0], b[1]); }
  return out;
}

// ---------------------------------------------------------------- the tailor

export interface ShellOpts {
  /** Angle range (radians); a full turn closes the shell. May depend on the height parameter v (0…1). */
  a0?: number | ((v: number) => number); a1?: number | ((v: number) => number);
  /** Height range; may depend on the angle parameter u (0…1). */
  h0: number | ((u: number) => number); h1: number | ((u: number) => number);
  na?: number; nh?: number;
  /** Outer surface above the skin, by (u, v); and wall thickness. */
  off: number | ((u: number, v: number) => number);
  th?: number;
  /** Rounded edge size. */
  bevel?: number;
  /** Also build the inside (cuffs and hoods you can look into). */
  lining?: Mat | boolean;
  shade?: (u: number, v: number) => number;
  /** Move a finished outer point (folds, flares). */
  warp?: (p: V3, u: number, v: number) => void;
}

const num = (f: number | ((t: number) => number), t: number) => (typeof f === 'function' ? f(t) : f);

export class Tailor {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly mat: number[] = [];
  readonly fx: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];
  readonly tri: number[] = [];
  private skin: Skin = 'pelvis';
  private side: 1 | -1 = 1;
  private boneIx = new Map<string, number>();
  /** Flat polygons whose neighbours may round them off when the piece is finished: first vertex, how many, and how big they are. */
  private flats: [number, number, number][] = [];

  constructor(readonly scan: BodyScan | null) {
    scan?.src.boneNames.forEach((b, i) => this.boneIx.set(b, i));
  }

  get triangles() { return this.tri.length / 3; }

  /** What the following pieces are attached to. Bone names ending in `_l` become `_r` on the mirrored side. */
  on(skin: Skin): this { this.skin = skin; return this; }

  /** Build something for the left side, then again mirrored for the right. */
  both(f: (side: 1 | -1) => void) { this.side = 1; f(1); this.side = -1; f(-1); this.side = 1; }
  only(side: 1 | -1, f: () => void) { const s = this.side; this.side = side; f(); this.side = s; }

  /** Append one vertex given in left-side space. */
  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, m: Mat, shade: number, along: number, edge: number) {
    const s = this.side;
    this.pos.push(x * s, y, z);
    this.nor.push(nx * s, ny, nz);
    this.mat.push(m.slot, m.kind, m.rough, m.metal);
    this.fx.push(m.glow ?? 0, shade * (m.shade ?? 1), along, m.stitch || m.kind === Kind.Brushed || m.kind === Kind.Paint ? edge : 1); // (metal and paint wear along their edges)
    const scan = this.scan;
    if (!scan) return;
    const sk = this.skin;
    const mir = (b: string) => (s < 0 ? b.replace(/_l$/, '_r') : b);
    if (typeof sk === 'string') { this.si.push(this.boneIx.get(mir(sk)) ?? 0, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
    else if (typeof sk === 'function') {
      const l = sk(x, y, z).filter((e) => e[1] > 0.001).slice(0, 4);
      let sum = 0; for (const e of l) sum += e[1];
      for (let k = 0; k < 4; k++) { this.si.push(l[k] ? this.boneIx.get(mir(l[k][0])) ?? 0 : 0); this.sw.push(l[k] ? l[k][1] / sum : 0); }
    } else {
      const re = s < 0 ? new RegExp(sk.near.source.replace(/_l\b/g, '_r').replace(/_l\$/g, '_r$')) : sk.near;
      scan.weights(x * s, y, z, re, this.si, this.sw);
    }
  }

  private face(a: number, b: number, c: number) { if (this.side < 0) this.tri.push(a, c, b); else this.tri.push(a, b, c); }

  /**
   * A smooth sheet from a grid of points (row by row, `nu` per row), oriented
   * towards `hint` (a point the outside faces away from, or a direction).
   */
  sheet(P: Float32Array, nu: number, nv: number, m: Mat, o: { closed?: boolean; out: (i: number) => V3; shade?: (i: number) => number; along?: Float32Array; edge?: Float32Array; flip?: boolean }): Float32Array {
    const n = nu * nv, N = new Float32Array(n * 3);
    const cu = o.closed ? nu : nu - 1;
    const quads: number[] = [];
    for (let v = 0; v < nv - 1; v++) for (let u = 0; u < cu; u++) { const u1 = (u + 1) % nu; quads.push(v * nu + u, v * nu + u1, (v + 1) * nu + u, (v + 1) * nu + u1); }
    const acc = (a: number, b: number, c: number) => {
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
      const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const i of [a, b, c]) { N[i * 3] += nx; N[i * 3 + 1] += ny; N[i * 3 + 2] += nz; }
    };
    for (let q = 0; q < quads.length; q += 4) { acc(quads[q], quads[q + 1], quads[q + 2]); acc(quads[q + 1], quads[q + 3], quads[q + 2]); }
    let dot = 0;
    for (let i = 0; i < n; i++) { const h = o.out(i); dot += N[i * 3] * h[0] + N[i * 3 + 1] * h[1] + N[i * 3 + 2] * h[2]; }
    const flip = (dot < 0) !== !!o.flip, s = flip ? -1 : 1;
    const base = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const l = (Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1) * s;
      N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l;
      this.vert(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], m, o.shade ? o.shade(i) : 1, o.along ? o.along[i] : 0, o.edge ? o.edge[i] : 1);
    }
    for (let q = 0; q < quads.length; q += 4) {
      const [a, b, c, d] = [quads[q] + base, quads[q + 1] + base, quads[q + 2] + base, quads[q + 3] + base];
      if (flip) { this.face(a, c, b); this.face(b, c, d); } else { this.face(a, b, c); this.face(b, d, c); }
    }
    return N;
  }

  /** A solid shell over a surface: rounded edges, walls, optional lining. */
  shell(s: Surf, m: Mat, o: ShellOpts) {
    const nv0 = o.nh ?? 6, th = o.th ?? 0.006, bevel = Math.min(o.bevel ?? 0.0025, th * 0.8);
    const A0 = o.a0 ?? 0, A1 = o.a1 ?? TAU;
    const closed = Math.abs(num(A1, 0.5) - num(A0, 0.5)) > TAU - 1e-3;
    const nu0 = o.na ?? (closed ? 28 : 12);
    const us: number[] = [], vs: number[] = [];
    if (closed) for (let i = 0; i < nu0; i++) us.push(i / nu0);
    else { const e = Math.min(0.12, 0.35 / nu0); us.push(0, e); for (let i = 1; i < nu0 - 1; i++) us.push(e + ((1 - 2 * e) * i) / (nu0 - 1)); us.push(1 - e, 1); }
    { const e = Math.min(0.12, 0.35 / nv0); vs.push(0, e); for (let i = 1; i < nv0 - 1; i++) vs.push(e + ((1 - 2 * e) * i) / (nv0 - 1)); vs.push(1 - e, 1); }
    const nu = us.length, nv = vs.length;
    const outer = new Float32Array(nu * nv * 3), inner = new Float32Array(nu * nv * 3), along = new Float32Array(nu * nv), edge = new Float32Array(nu * nv);
    const p: V3 = [0, 0, 0], q: V3 = [0, 0, 0];
    const dir: V3[] = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const u = us[i], v = vs[j], k = j * nu + i;
      const a0 = num(A0, v), a1 = num(A1, v), h0 = num(o.h0, u), h1 = num(o.h1, u);
      const a = a0 + (a1 - a0) * u, h = h0 + (h1 - h0) * v;
      const off = typeof o.off === 'function' ? o.off(u, v) : o.off;
      const rim = (!closed && (i === 0 || i === nu - 1)) || j === 0 || j === nv - 1;
      s.pt(a, h, off - (rim ? bevel : 0), p);
      s.pt(a, h, off - th, q);
      if (o.warp) { o.warp(p, u, v); o.warp(q, u, v); }
      outer.set(p, k * 3); inner.set(q, k * 3);
      dir.push([p[0] - q[0], p[1] - q[1], p[2] - q[2]]);
    }
    // running length and distance to the nearest edge, in metres
    const D = (a: number, b: number) => Math.hypot(outer[a * 3] - outer[b * 3], outer[a * 3 + 1] - outer[b * 3 + 1], outer[a * 3 + 2] - outer[b * 3 + 2]);
    for (let j = 0; j < nv; j++) { let L = 0; for (let i = 0; i < nu; i++) { const k = j * nu + i; if (i) L += D(k, k - 1); along[k] = L; edge[k] = 9; } if (!closed) for (let i = 0; i < nu; i++) edge[j * nu + i] = Math.min(along[j * nu + i], L - along[j * nu + i]); }
    for (let i = 0; i < nu; i++) { let L = 0; const l: number[] = [0]; for (let j = 1; j < nv; j++) { L += D(j * nu + i, (j - 1) * nu + i); l.push(L); } for (let j = 0; j < nv; j++) { const k = j * nu + i, e = Math.min(l[j], L - l[j]); if (e < edge[k]) edge[k] = e; else if (!closed) along[k] = l[j]; } }
    const sh = o.shade;
    const shadeAt = (i: number) => (sh ? sh(us[i % nu], vs[Math.floor(i / nu)]) : 1);
    this.sheet(outer, nu, nv, m, { closed, out: (i) => dir[i], shade: shadeAt, along, edge });
    // walls round the open edges
    const wall = (ids: number[], loop: boolean, outward: (i: number) => V3) => {
      const W = new Float32Array(ids.length * 6);
      ids.forEach((id, i) => { for (let c = 0; c < 3; c++) { W[i * 3 + c] = outer[id * 3 + c]; W[(ids.length + i) * 3 + c] = inner[id * 3 + c]; } });
      this.sheet(W, ids.length, 2, m, { closed: loop, out: (i) => outward(ids[i % ids.length]), shade: (i) => shadeAt(ids[i % ids.length]) * (i < ids.length ? 1.05 : 0.6) });
    };
    const diff = (a: number, b: number): V3 => [outer[a * 3] - outer[b * 3], outer[a * 3 + 1] - outer[b * 3 + 1], outer[a * 3 + 2] - outer[b * 3 + 2]];
    const row = (j: number) => us.map((_, i) => j * nu + i), col = (i: number) => vs.map((_, j) => j * nu + i);
    wall(row(0), closed, (k) => diff(k, k + nu));
    wall(row(nv - 1), closed, (k) => diff(k, k - nu));
    if (!closed) { wall(col(0), false, (k) => diff(k, k + 1)); wall(col(nu - 1), false, (k) => diff(k, k - 1)); }
    if (o.lining) {
      const lm = typeof o.lining === 'object' ? o.lining : { ...m, stitch: false, shade: (m.shade ?? 1) * 0.5 };
      this.sheet(inner, nu, nv, lm, { closed, out: (i) => [-dir[i][0], -dir[i][1], -dir[i][2]] });
    }
  }

  /** A strap along a path that is shrink-wrapped onto the body, laid on the garment over a field (`wrap`), or left as given (`free`). */
  strap(path: V3[], width: number | ((t: number) => number), m: Mat, o: { off?: number; th?: number; n?: number; bones?: RegExp; free?: (p: V3) => V3; closed?: boolean; across?: number; wrap?: Field } = {}) {
    const n = o.n ?? Math.max(8, path.length * 4), curve = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q)), !!o.closed, 'centripetal');
    const off = o.off ?? 0.004, th = o.th ?? 0.004, nc = o.across ?? 5;
    const C: V3[] = [], N: V3[] = [];
    const v = new THREE.Vector3();
    const cnt = o.closed ? n : n + 1;
    for (let i = 0; i < cnt; i++) {
      curve.getPointAt(i / n, v);
      const p: V3 = [v.x, v.y, v.z], nn: V3 = [0, 0, 1];
      if (o.free) { const f = o.free(p); nn[0] = f[0]; nn[1] = f[1]; nn[2] = f[2]; } else if (o.wrap) lay(o.wrap, p, nn); else this.scan?.snap(v.x, v.y, v.z, p, nn, o.bones);
      C.push(p); N.push(nn);
    }
    for (let k = 0; k < 2; k++) for (let i = 0; i < cnt; i++) {
      const a = N[o.closed ? (i + cnt - 1) % cnt : Math.max(0, i - 1)], b = N[o.closed ? (i + 1) % cnt : Math.min(cnt - 1, i + 1)], c = N[i];
      const x = c[0] * 2 + a[0] + b[0], y = c[1] * 2 + a[1] + b[1], z = c[2] * 2 + a[2] + b[2], l = Math.hypot(x, y, z) || 1;
      N[i] = [x / l, y / l, z / l];
    }
    const along = new Float32Array(cnt * nc), edge = new Float32Array(cnt * nc);
    const outer = new Float32Array(cnt * nc * 3), inner = new Float32Array(cnt * nc * 3);
    let L = 0;
    const p: V3 = [0, 0, 0], nn: V3 = [0, 0, 0];
    for (let i = 0; i < cnt; i++) {
      const a = C[o.closed ? (i + cnt - 1) % cnt : Math.max(0, i - 1)], b = C[o.closed ? (i + 1) % cnt : Math.min(cnt - 1, i + 1)];
      const tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2], n0 = N[i];
      let sx = ty * n0[2] - tz * n0[1], sy = tz * n0[0] - tx * n0[2], sz = tx * n0[1] - ty * n0[0];
      const l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l;
      if (i) L += Math.hypot(C[i][0] - C[i - 1][0], C[i][1] - C[i - 1][1], C[i][2] - C[i - 1][2]);
      const w = typeof width === 'function' ? width(i / n) : width;
      for (let j = 0; j < nc; j++) {
        const e = Math.min(0.12, 0.003 / w);
        const f = (j === 0 ? 0 : j === nc - 1 ? 1 : e + ((1 - 2 * e) * (j - 1)) / (nc - 3)) - 0.5, k = i * nc + j;
        const rim = j === 0 || j === nc - 1 || (!o.closed && (i === 0 || i === cnt - 1));
        let qx = C[i][0] + sx * w * f, qy = C[i][1] + sy * w * f, qz = C[i][2] + sz * w * f;
        let mx = n0[0], my = n0[1], mz = n0[2];
        if (!o.free && this.scan) { p[0] = qx; p[1] = qy; p[2] = qz; if (o.wrap) lay(o.wrap, p, nn); else this.scan.snap(qx, qy, qz, p, nn, o.bones); qx = p[0]; qy = p[1]; qz = p[2]; mx = (mx + nn[0]) / 2; my = (my + nn[1]) / 2; mz = (mz + nn[2]) / 2; }
        const oo = off - (rim ? 0.0015 : 0), ii = off - th;
        outer.set([qx + mx * oo, qy + my * oo, qz + mz * oo], k * 3);
        inner.set([qx + mx * ii, qy + my * ii, qz + mz * ii], k * 3);
        along[k] = L; edge[k] = Math.min(f + 0.5, 0.5 - f) * w;
      }
    }
    const out = (i: number): V3 => N[Math.floor(i / nc)];
    this.sheetT(outer, nc, cnt, m, { loopV: o.closed, out, along, edge });
    for (const j of [0, nc - 1]) {
      const W = new Float32Array(cnt * 6);
      for (let i = 0; i < cnt; i++) for (let c = 0; c < 3; c++) { W[(i * 2) * 3 + c] = outer[(i * nc + j) * 3 + c]; W[(i * 2 + 1) * 3 + c] = inner[(i * nc + j) * 3 + c]; }
      const g = j === 0 ? 1 : -1;
      this.sheetT(W, 2, cnt, m, { loopV: o.closed, out: (i) => { const r = Math.floor(i / 2) * nc + j; return [outer[r * 3] - outer[(r + g) * 3], outer[r * 3 + 1] - outer[(r + g) * 3 + 1], outer[r * 3 + 2] - outer[(r + g) * 3 + 2]]; }, shade: (i) => (i % 2 ? 0.6 : 1) });
    }
    if (!o.closed) for (const i of [0, cnt - 1]) {
      const W = new Float32Array(nc * 6);
      for (let j = 0; j < nc; j++) for (let c = 0; c < 3; c++) { W[j * 3 + c] = outer[(i * nc + j) * 3 + c]; W[(nc + j) * 3 + c] = inner[(i * nc + j) * 3 + c]; }
      const g = (i === 0 ? 1 : -1) * nc;
      this.sheet(W, nc, 2, m, { out: (k) => { const r = i * nc + (k % nc); return [outer[r * 3] - outer[(r + g) * 3], outer[r * 3 + 1] - outer[(r + g) * 3 + 1], outer[r * 3 + 2] - outer[(r + g) * 3 + 2]]; } });
    }
  }

  /** `sheet`, but the rows may close into a ring. */
  private sheetT(P: Float32Array, nu: number, nv: number, m: Mat, o: { loopV?: boolean; out: (i: number) => V3; shade?: (i: number) => number; along?: Float32Array; edge?: Float32Array }) {
    if (!o.loopV) { this.sheet(P, nu, nv, m, o); return; }
    // Transpose so the loop runs along u.
    const T = new Float32Array(P.length), al = new Float32Array(nu * nv), ed = new Float32Array(nu * nv);
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = v * nu + u, b = u * nv + v; for (let c = 0; c < 3; c++) T[b * 3 + c] = P[a * 3 + c]; al[b] = o.along?.[a] ?? 0; ed[b] = o.edge?.[a] ?? 1; }
    const back = (b: number) => (b % nv) * nu + Math.floor(b / nv);
    this.sheet(T, nv, nu, m, { closed: true, out: (b) => o.out(back(b)), shade: o.shade ? (b) => o.shade!(back(b)) : undefined, along: al, edge: ed });
  }

  /** Polygons, transformed by `M`. Each is a convex fan, counter-clockwise from outside. Where they meet at a small angle `build` makes them one curved surface, unless `hard`. `edge(i)`: polygon i is a bevel (worn bright on metal). */
  polys(list: V3[][], m: Mat, M?: THREE.Matrix4, warp?: (p: V3) => V3, shade = 1, o: { hard?: boolean; edge?: (i: number) => boolean } = {}) {
    const v = new THREE.Vector3();
    for (let k = 0; k < list.length; k++) {
      const poly = list[k], worn = o.edge?.(k) ? 0 : 1;
      const q = poly.map((p) => { if (M) { v.set(...p).applyMatrix4(M); p = [v.x, v.y, v.z]; } return warp ? warp(p) : p; });
      let nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
      const l = Math.hypot(nx, ny, nz) || 1, base = this.pos.length / 3;
      for (const p of q) this.vert(p[0], p[1], p[2], nx / l, ny / l, nz / l, m, shade, 0, worn);
      if (!o.hard) this.flats.push([base, q.length, l]);
      for (let i = 1; i < q.length - 1; i++) this.face(base, base + i, base + i + 1);
    }
  }

  /** A box with chamfered edges, centred on `M`'s origin. `top` scales the +y face (tapered blocks). */
  box(w: number, h: number, d: number, m: Mat, M: THREE.Matrix4, o: { b?: number; top?: number; warp?: (p: V3) => V3 } = {}) {
    const b = Math.min(o.b ?? Math.min(w, h, d) * 0.18, Math.min(w, h, d) * 0.45), t = o.top ?? 1;
    const S = [w / 2, h / 2, d / 2];
    const P = (sx: number, sy: number, sz: number, ax: number): V3 => {
      const s = [sx, sy, sz], r: V3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) r[k] = s[k] * (S[k] - (k === ax ? 0 : b));
      if (sy > 0) { r[0] *= t; r[2] *= t; }
      return r;
    };
    const F: V3[][] = [];
    for (const s of [1, -1]) {
      F.push([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, c]) => P(s, a * s, c, 0)));
      F.push([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, c]) => P(a * s, s, c, 1)));
      F.push([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, c]) => P(a * s, c, s, 2)));
    }
    for (const a of [1, -1]) for (const c of [1, -1]) {
      F.push([P(a, c, 1, 0), P(a, c, -1, 0), P(a, c, -1, 1), P(a, c, 1, 1)]);
      F.push([P(1, a, c, 1), P(-1, a, c, 1), P(-1, a, c, 2), P(1, a, c, 2)]);
      F.push([P(a, 1, c, 2), P(a, -1, c, 2), P(a, -1, c, 0), P(a, 1, c, 0)]);
      for (const e of [1, -1]) F.push([P(a, c, e, 0), P(a, c, e, 1), P(a, c, e, 2)]);
    }
    this.polys(F.map(outwards), m, M, o.warp, 1, { edge: (i) => i > 5 });
  }

  /** A turned part around the local y axis: `profile` is [radius, y] from bottom to top. Each step is a crisp facet ring unless `soft`. */
  lathe(profile: [number, number][], n: number, m: Mat, M: THREE.Matrix4, o: { soft?: boolean; warp?: (p: V3) => V3; sx?: number; sz?: number } = {}) {
    const v = new THREE.Vector3();
    const at = (r: number, y: number, i: number): V3 => {
      const a = (i / n) * TAU;
      v.set(Math.sin(a) * r * (o.sx ?? 1), y, Math.cos(a) * r * (o.sz ?? 1)).applyMatrix4(M);
      return o.warp ? o.warp([v.x, v.y, v.z]) : [v.x, v.y, v.z];
    };
    const rot = new THREE.Matrix3().setFromMatrix4(M);
    const run = (pr: [number, number][]) => {
      const P = new Float32Array(n * pr.length * 3);
      const dirs: V3[] = [];
      pr.forEach(([r, y], j) => {
        const a = pr[Math.max(0, j - 1)], b = pr[Math.min(pr.length - 1, j + 1)];
        const nr = b[1] - a[1], ny = a[0] - b[0];
        for (let i = 0; i < n; i++) { P.set(at(r, y, i), (j * n + i) * 3); const t = (i / n) * TAU; v.set(Math.sin(t) * nr, ny, Math.cos(t) * nr).applyMatrix3(rot); dirs.push([v.x, v.y, v.z]); }
      });
      this.sheet(P, n, pr.length, m, { closed: true, out: (i) => dirs[i] });
    };
    if (o.soft) run(profile); else for (let j = 0; j < profile.length - 1; j++) run([profile[j], profile[j + 1]]);
  }

  /** A flat outline (counter-clockwise, x/y) raised to a solid with a chamfered top edge. The front faces local +z. */
  prism(outline: [number, number][], depth: number, m: Mat, M: THREE.Matrix4, o: { b?: number; warp?: (p: V3) => V3; holes?: [number, number][][]; back?: boolean } = {}) {
    const b = o.b ?? Math.min(0.0025, depth * 0.5);
    const ccw = (pts: [number, number][], want: boolean) => { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; } return s > 0 === want ? pts : pts.slice().reverse(); };
    const loops = [ccw(outline, true), ...(o.holes ?? []).map((h) => ccw(h, false))];
    const inset = (pts: [number, number][]) => pts.map((p, i): [number, number] => {
      const a = pts[(i + pts.length - 1) % pts.length], c = pts[(i + 1) % pts.length];
      const n1x = p[1] - a[1], n1y = a[0] - p[0], n2x = c[1] - p[1], n2y = p[0] - c[0];
      const l1 = Math.hypot(n1x, n1y) || 1, l2 = Math.hypot(n2x, n2y) || 1;
      let x = n1x / l1 + n2x / l2, y = n1y / l1 + n2y / l2;
      const l = x * x + y * y || 1; const k = Math.min(2 / l, 1.6);
      x *= k; y *= k;
      return [p[0] - x * b, p[1] - y * b];
    });
    const top = loops.map(inset);
    const F: V3[][] = [], worn = new Set<number>();
    loops.forEach((lp, k) => {
      const tp = top[k];
      for (let i = 0; i < lp.length; i++) {
        const j = (i + 1) % lp.length;
        F.push([[lp[i][0], lp[i][1], 0], [lp[j][0], lp[j][1], 0], [lp[j][0], lp[j][1], depth - b], [lp[i][0], lp[i][1], depth - b]]);
        worn.add(F.length); F.push([[lp[i][0], lp[i][1], depth - b], [lp[j][0], lp[j][1], depth - b], [tp[j][0], tp[j][1], depth], [tp[i][0], tp[i][1], depth]]);
      }
    });
    const vec = (l: [number, number][]) => l.map((p) => new THREE.Vector2(p[0], p[1]));
    const all = top.flat();
    for (const t of THREE.ShapeUtils.triangulateShape(vec(top[0]), top.slice(1).map(vec))) {
      let [a, c, d] = t.map((i) => all[i]);
      if ((c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) < 0) [c, d] = [d, c];
      F.push([[a[0], a[1], depth], [c[0], c[1], depth], [d[0], d[1], depth]]);
      if (o.back) F.push([[a[0], a[1], 0], [d[0], d[1], 0], [c[0], c[1], 0]]);
    }
    this.polys(F, m, M, o.warp, 1, { edge: (i) => worn.has(i) });
  }

  /** A round tube through points. */
  tube(path: V3[], r: number, m: Mat, o: { n?: number; sides?: number; closed?: boolean } = {}) {
    const curve = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q)), !!o.closed, 'centripetal');
    const n = o.n ?? path.length * 4, k = o.sides ?? 7, fr = curve.computeFrenetFrames(n, !!o.closed);
    const rows = n + 1, P = new Float32Array(rows * k * 3), dirs: V3[] = [], al = new Float32Array(rows * k);
    const v = new THREE.Vector3(), L = curve.getLength();
    for (let i = 0; i < rows; i++) {
      curve.getPointAt(Math.min(1, i / n), v);
      for (let j = 0; j < k; j++) {
        const a = (j / k) * TAU, N = fr.normals[i], B = fr.binormals[i];
        const d: V3 = [N.x * Math.cos(a) + B.x * Math.sin(a), N.y * Math.cos(a) + B.y * Math.sin(a), N.z * Math.cos(a) + B.z * Math.sin(a)];
        P.set([v.x + d[0] * r, v.y + d[1] * r, v.z + d[2] * r], (i * k + j) * 3);
        dirs.push(d); al[i * k + j] = (i / n) * L;
      }
    }
    this.sheet(P, k, rows, m, { closed: true, out: (i) => dirs[i], along: al });
  }

  /** A lump of rock: a box-ish ball pushed about by noise and shaded flat. */
  rock(M: THREE.Matrix4, size: V3, m: Mat, seed: number, o: { detail?: number; rough?: number; square?: number } = {}) {
    const g = new THREE.IcosahedronGeometry(1, o.detail ?? 1), P = g.getAttribute('position');
    const h = (a: number, b: number, c: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + seed * 53.3) * 43758.5453; return s - Math.floor(s); };
    const sq = o.square ?? 0.45, F: V3[][] = [];
    const push = (i: number): V3 => {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const k = 1 / Math.pow(Math.pow(Math.abs(x), 6) + Math.pow(Math.abs(y), 6) + Math.pow(Math.abs(z), 6), 1 / 6);
      const s = mix(1, k, sq) * (1 + (h(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50)) - 0.5) * (o.rough ?? 0.22));
      return [x * s * size[0], y * s * size[1], z * s * size[2]];
    };
    for (let i = 0; i < P.count; i += 3) F.push([push(i), push(i + 1), push(i + 2)]);
    g.dispose();
    for (const f of F) this.polys([f], m, M, undefined, 0.86 + 0.28 * h(f[0][0] * 90, f[0][1] * 90, f[0][2] * 90), { hard: true });
  }

  /** Matrix that sits on a surface: x across, y up the surface, z outward. */
  frame(s: Surf, a: number, h: number, off: number, spin = 0): THREE.Matrix4 {
    const p: V3 = [0, 0, 0], q: V3 = [0, 0, 0], r: V3 = [0, 0, 0], e = 0.006;
    s.pt(a, h, off, p); s.pt(a + 0.05, h, off, q); s.pt(a, h + e, off, r);
    const x = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
    let y = new THREE.Vector3(r[0] - p[0], r[1] - p[1], r[2] - p[2]).normalize();
    const z = new THREE.Vector3().crossVectors(x, y).normalize();
    y = new THREE.Vector3().crossVectors(z, x);
    const M = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p[0], p[1], p[2]);
    return spin ? M.multiply(new THREE.Matrix4().makeRotationZ(spin)) : M;
  }

  /**
   * Round off what was put together from flat polygons: where neighbours meet at
   * less than `CREASE` they share a normal (a cuirass bent round a chest, a
   * helmet in sections); anything sharper (a bevel, the edge of a blade) stays an edge.
   */
  private round() {
    const at = new Map<string, number[]>(), P = this.pos, N = this.nor, flat = N.slice(), of = new Map<number, number>();
    const key = (i: number) => `${Math.round(P[i * 3] * 4000)},${Math.round(P[i * 3 + 1] * 4000)},${Math.round(P[i * 3 + 2] * 4000)}`;
    for (const [first, n, size] of this.flats) for (let i = first; i < first + n; i++) { const k = key(i), l = at.get(k); of.set(i, size); if (l) l.push(i); else at.set(k, [i]); }
    for (const l of at.values()) {
      if (l.length < 2) continue;
      for (const i of l) {
        let x = 0, y = 0, z = 0;
        for (const j of l) {
          if (flat[i * 3] * flat[j * 3] + flat[i * 3 + 1] * flat[j * 3 + 1] + flat[i * 3 + 2] * flat[j * 3 + 2] < CREASE) continue;
          const w = of.get(j)!; x += flat[j * 3] * w; y += flat[j * 3 + 1] * w; z += flat[j * 3 + 2] * w;
        }
        const s = Math.hypot(x, y, z) || 1; N[i * 3] = x / s; N[i * 3 + 1] = y / s; N[i * 3 + 2] = z / s;
      }
    }
    this.flats = [];
  }

  /** Finish: the geometry, indexed. */
  build(): THREE.BufferGeometry {
    this.round();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const N = new Int16Array(this.nor.length);
    for (let i = 0; i < N.length; i++) N[i] = Math.round(clamp(this.nor[i], -1, 1) * 32767);
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 4));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 4));
    if (this.scan) {
      g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    }
    g.setIndex(this.tri);
    return g;
  }
}

/** Move a point onto a field's surface, straight out from its axis. */
function lay(f: Field, p: V3, n: V3) {
  const c = f.centre(p[1]), a = Math.atan2(p[0] - c[0], p[2] - c[1]);
  f.pt(a, p[1], 0, p);
  n[0] = Math.sin(a); n[1] = 0; n[2] = Math.cos(a);
}

/** Turn a convex polygon so it faces away from the origin. */
function outwards(p: V3[]): V3[] {
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); cx += a[0]; cy += a[1]; cz += a[2]; }
  return nx * cx + ny * cy + nz * cz < 0 ? p.slice().reverse() : p;
}

/** Shorthand for a placement matrix. */
export function place(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
}
