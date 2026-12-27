/**
 * Things that hang and swing: aprons, coat tails, sashes, plaits, broken chains,
 * loose straps and cable ends.
 *
 * Everything stays part of the costume's one mesh. A hanging piece gets a small
 * net of extra bones ("nodes": columns by rows, or a single column for a cord)
 * at the end of the body's skeleton. `fit` moves the vertices of the kit's
 * hanging pieces over to those bones and sews on the few pieces that are new;
 * it runs once per costume. `Dangle` belongs to one fighter: it simulates the
 * nodes in world space and writes the bones, so there is no further draw call,
 * and light, shadow, afterimages and dismemberment (the bones are children of
 * whatever they hang from) go on as before.
 *
 * Per node: gravity, air, a weak pull towards the tailored shape, fixed lengths
 * from the pin down, the legs and the trunk as capsules, the floor. Skirts also
 * may never go behind the surface that would follow the legs exactly.
 */
import * as THREE from 'three';
import { Kind, Slot, Tailor, clamp, mix, place, smooth, type BodyScan, type Mat, type V3 } from './garment';
import type { Marks } from './suit';
import { wind } from './cape';

// ---------------------------------------------------------------- what hangs on whom

/** Pieces of the kit that hang from the belt, told apart by the stiffness they were cut with (costume.ts `tasset`) and the angles they cover. */
interface Panel { lo: number; hi: number; stiff: number[]; cols: number; rows: number; /** Pull towards the tailored shape (1/s²). */ shape: number; both?: boolean; /** A loose strip: hangs from the hips and is only pushed aside by the legs. */ loose?: boolean }
/** A new piece sewn on: pinned at one point, modelled hanging straight down. */
interface Cord {
  bone: string; /** On the costume's surface, by angle and height; or a place at rest. */ at: { a: number; y: (m: Marks) => number; r: RegExp; out?: number } | ((c: Fit) => V3 | null);
  len: number; rows: number; sew: (t: Tailor, p: V3[], out: V3) => void;
  /** Pushed backwards by the air (m/s²). */ stream?: number; drag?: number; /** Drawn in rigid pieces (chain links). */ links?: boolean; side?: 1 | -1;
}

const steel: Mat = { slot: Slot.Metal, kind: Kind.Brushed, rough: 0.36, metal: 0.85 }, iron: Mat = { ...steel, rough: 0.55, metal: 0.8 }, copper: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.34, metal: 0.75 };
const leather: Mat = { slot: Slot.Leather, kind: Kind.Leather, rough: 0.55, metal: 0, stitch: true }, black: Mat = { slot: Slot.Dark, kind: Kind.Rubber, rough: 0.7, metal: 0 };
const trim: Mat = { slot: Slot.Trim, kind: Kind.Weave, rough: 0.78, metal: 0, stitch: true }, linen: Mat = { slot: Slot.Extra, kind: Kind.Knit, rough: 0.9, metal: 0 };
const lamp: Mat = { slot: Slot.Glow, kind: Kind.Panel, rough: 0.25, metal: 0, glow: 1.3 };

/** A flat strip along the points, wider or narrower on the way, with something on its end. */
const strip = (w0: number, w1: number, m: Mat, tip?: Mat) => (t: Tailor, p: V3[], out: V3) => {
  t.strap(p, (u) => mix(w0, w1, u), m, { free: () => out, th: 0.0035, off: 0.001, n: p.length * 3, across: 5 });
  if (tip) { const e = p[p.length - 1]; t.box(w1 + 0.006, 0.026, 0.009, tip, place(e[0], e[1] + 0.008, e[2], 0, Math.atan2(out[0], out[2])), { b: 0.002 }); }
};
const cable = (r: number, m: Mat, end: 'plug' | 'hook' | 'torn') => (t: Tailor, p: V3[]) => {
  t.tube(p, r, m, { n: p.length * 4, sides: 6 });
  const e = p[p.length - 1], at = place(e[0], e[1], e[2]);
  if (end === 'plug') { t.lathe([[r * 1.9, -0.03], [r * 2.2, -0.012], [r * 2.2, 0.018], [r * 1.3, 0.03]], 10, steel, at); t.lathe([[0, -0.036], [r * 1.5, -0.03]], 10, lamp, at); }
  if (end === 'torn') { t.lathe([[r * 1.7, -0.012], [r * 1.7, 0.022]], 9, copper, at); for (const [x, z] of [[0.5, 0.3], [-0.5, 0.4], [0, -0.6]]) t.tube([[e[0] + x * r, e[1] - 0.008, e[2] + z * r], [e[0] + x * r * 2.4, e[1] - 0.026, e[2] + z * r * 2.4], [e[0] + x * r * 3.6, e[1] - 0.038, e[2] + z * r * 2]], r * 0.3, copper, { n: 5, sides: 4 }); }
  if (end === 'hook') {
    t.lathe([[r * 1.6, -0.004], [r * 1.9, 0.004], [r * 1.9, 0.026], [r * 1.2, 0.034]], 9, steel, at);
    t.tube(Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 9) * Math.PI * 2; return [e[0] + Math.sin(a) * 0.016, e[1] - 0.03 + Math.cos(a) * 0.028, e[2]]; }), 0.0042, steel, { n: 18, sides: 5, closed: true });
  }
};
const LINK = 0.031;
const chain = (t: Tailor, p: V3[]) => {
  const [x, y, z] = p[0], n = Math.round((y - p[p.length - 1][1]) / LINK);
  for (let i = 0; i < n; i++) t.tube(Array.from({ length: 8 }, (_, k): V3 => { const a = (k / 8) * Math.PI * 2, s = Math.cos(a) * 0.0145; return [x + (i % 2 ? s : 0), y - (i + 0.5) * LINK + Math.sin(a) * 0.0215, z + (i % 2 ? 0 : s)]; }), 0.005, iron, { n: 16, sides: 5, closed: true });
};

const HIP = /^(pelvis|spine_01)$/, TRUNK = /^spine_0[23]$/;
const belt = (m: Marks) => m.pelvisY + 0.05;
const PANELS: Record<string, Panel[]> = {
  ironroot: [{ lo: -0.6, hi: 0.6, stiff: [0.25], cols: 3, rows: 5, shape: 10 }],
  zephyra: [{ lo: 0.3, hi: 1.3, stiff: [0.25], cols: 3, rows: 5, shape: 6 }, { lo: 1.1, hi: 2.8, stiff: [0.16], cols: 3, rows: 3, shape: 110, both: true }],
  helia: [{ lo: 0.4, hi: 2.8, stiff: [0.14], cols: 4, rows: 3, shape: 90, both: true }],
  foldwalker: [{ lo: 0.15, hi: 3.14, stiff: [0.14, 0.13], cols: 6, rows: 6, shape: 18, both: true }],
  thunderhead: [{ lo: -0.45, hi: 0.45, stiff: [0.21], cols: 3, rows: 5, shape: 8 }, { lo: 0.3, hi: 3, stiff: [0.12], cols: 5, rows: 4, shape: 30, both: true }],
  strait: [{ lo: 0.85, hi: 1.5, stiff: [0.52], cols: 2, rows: 7, shape: 1.5, loose: true }, { lo: 0.55, hi: 1.15, stiff: [0.45], cols: 2, rows: 5, shape: 1.5, loose: true }],
  quip: [{ lo: 0.4, hi: 2.5, stiff: [0.16, 0.25], cols: 5, rows: 7, shape: 7 }],
  raze: [{ lo: -0.45, hi: 0.45, stiff: [0.2], cols: 3, rows: 4, shape: 14 }],
  kiln: [{ lo: -0.75, hi: 0.65, stiff: [0.2], cols: 3, rows: 5, shape: 10 }, { lo: 2.05, hi: 4.25, stiff: [0.25], cols: 4, rows: 5, shape: 6 }],
};
const CORDS: Record<string, Cord[]> = {
  ironroot: [{ bone: 'pelvis', at: { a: 0.86, y: belt, r: HIP }, len: 0.3, rows: 5, sew: strip(0.034, 0.026, leather, iron) }],
  zephyra: [{ bone: 'pelvis', at: { a: 0.62, y: belt, r: HIP, out: 0.012 }, len: 0.3, rows: 6, sew: strip(0.03, 0.04, { ...trim, shade: 0.8 }, steel) }],
  tessel: [{ bone: 'pelvis', at: { a: 1.75, y: belt, r: HIP }, len: 0.27, rows: 5, sew: strip(0.022, 0.018, leather, steel) }, { bone: 'pelvis', at: { a: 1.95, y: belt, r: HIP }, len: 0.2, rows: 4, sew: strip(0.02, 0.016, leather, steel) }],
  ramjack: [1, -1].map((s): Cord => ({ bone: 'spine_03', at: { a: s * 2.75, y: (m) => m.chestY - 0.05, r: TRUNK, out: 0.004 }, len: s > 0 ? 0.44 : 0.34, rows: s > 0 ? 7 : 6, sew: cable(0.0085, black, 'plug') })),
  highwire: [{ bone: 'pelvis', at: { a: 1.7, y: (m) => m.pelvisY + 0.03, r: HIP }, len: 0.42, rows: 7, sew: cable(0.006, { ...trim, kind: Kind.Knit }, 'hook') }, { bone: 'pelvis', at: { a: -1.75, y: (m) => m.pelvisY + 0.03, r: HIP }, len: 0.33, rows: 6, sew: cable(0.006, { ...trim, kind: Kind.Knit }, 'hook') }],
  strait: [{ bone: 'lowerarm_l', at: ({ m, wrist }) => [m.wristX - 0.03, wrist[1] - 0.03, wrist[2]], len: 0.2, rows: 5, sew: strip(0.024, 0.02, linen), drag: 3.4 }],
  quip: [{ bone: 'neck_01', at: ({ m, nape }) => [-0.05, m.neckY + 0.005, nape], len: 0.55, rows: 8, sew: strip(0.05, 0.085, { ...trim, shade: 0.86 }), stream: 6, drag: 3.6 }],
  raze: [[2.6, 0.42], [-2.75, 0.3], [2.95, 0.24]].map(([a, len]): Cord => ({ bone: 'spine_02', at: { a, y: (m) => m.chestY - 0.06, r: TRUNK, out: 0.002 }, len, rows: len > 0.4 ? 7 : 5, sew: cable(0.008, black, 'torn') })),
  kiln: [1, -1].map((s): Cord => ({ bone: s > 0 ? 'lowerarm_l' : 'lowerarm_r', at: ({ hasp }) => hasp[s > 0 ? 0 : 1], len: LINK * (s > 0 ? 9 : 6), rows: s > 0 ? 6 : 5, sew: chain, links: true, drag: 0.8 })),
};

// ---------------------------------------------------------------- fitting (once per costume)

/** One net of nodes at rest. `rest`: rows by columns; the first row is pinned. */
interface Strand {
  cols: number; rows: number; rest: Float32Array;
  /** What the pinned row moves with, and whose child the bones are. */
  hold: [bone: string, w: number][]; parent: string;
  shape: number; drag: number; stream: number;
  /** Skirt: per node how much it follows the legs, and how much of that the left one. */
  leg: Float32Array | null;
  /** The pinned end turns with the piece (a cord), instead of staying as it was cut. */
  swivel: boolean;
  /** Lies on the trunk (a plait) and never sinks into it. */
  lies?: boolean;
}
export interface Rigged { geometry: THREE.BufferGeometry; strands: Strand[]; nodes: number; /** Height of the knee at rest: below it a skirt hangs free of the thighs. */ knee: number }
interface Fit { m: Marks; wrist: V3; nape: number; hasp: (V3 | null)[] }

const done = new Map<string, Rigged>();

/** Hang what hangs on this costume. `first`: how many bones the body has. */
export function fit(key: string, from: THREE.BufferGeometry, scan: BodyScan, m: Marks, low: boolean): Rigged {
  const id = `${key}${low ? '/low' : ''}`, old = done.get(id);
  if (old) return old;
  const names = scan.src.boneNames, first = names.length, ix = (n: string) => names.indexOf(n);
  const attr = (n: string) => from.getAttribute(n), P = attr('position'), S = attr('skinIndex'), W = attr('skinWeight'), A = attr('aMat'), n = P.count;
  const si = Array.from(S.array as ArrayLike<number>), sw = Array.from(W.array as ArrayLike<number>);
  let index = Array.from(from.index!.array);
  const strands: Strand[] = [];
  let nodes = first;
  const fewer = (k: number) => (low ? Math.max(3, Math.ceil(k * 0.6)) : k);
  const of = (i: number, bone: number) => { let w = 0; for (let k = 0; k < 4; k++) if (S.getComponent(i, k) === bone) w += W.getComponent(i, k); return w; };
  const pel = ix('pelvis'), tl = ix('thigh_l'), tr = ix('thigh_r');
  const cz = scan.src.bone('pelvis')[2];

  /** Give vertex `i` to the nodes round (u, v) of a strand that starts at bone `at`. */
  const give = (i: number, at: number, cols: number, rows: number, u: number, v: number) => {
    u = clamp(u, 0, cols - 1); v = clamp(v, 0, rows - 1);
    const c = Math.min(cols - 1, Math.floor(u)), r = Math.min(rows - 2, Math.floor(v)), fu = u - c, fv = v - r, c1 = Math.min(cols - 1, c + 1);
    const b = [r * cols + c, r * cols + c1, (r + 1) * cols + c, (r + 1) * cols + c1], w = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = w[k] > 0 ? at + b[k] : at; sw[i * 4 + k] = w[k]; }
  };
  const add = (s: Strand) => { strands.push(s); nodes += s.cols * s.rows; };

  // ---- skirts, aprons, sashes
  const top = m.pelvisY + 0.065 - 0.012 - 0.02, follow = (y: number) => smooth(top, m.thighY - 0.12, y), left = (x: number) => smooth(-0.045, 0.045, x);
  for (const p of PANELS[key] ?? []) for (const side of p.both ? [1, -1] : [1]) {
    const mid = (p.lo + p.hi) / 2, got: number[] = [], ang: number[] = [];
    let lo = 9, hi = -9, low_ = 9;
    for (let i = 0; i < n; i++) {
      const y = P.getY(i);
      if (y > top - 0.0005 || y < m.ankleY) continue;
      const x = P.getX(i), q = of(i, pel), d = follow(y), l = left(x);
      if (!p.stiff.some((k) => Math.abs(1 - d * (1 - k) - q) < 0.006 && Math.abs(d * (1 - k) * l - of(i, tl)) < 0.006 && Math.abs(d * (1 - k) * (1 - l) - of(i, tr)) < 0.006)) continue;
      if (d > 0.004 && q > 0.9995) continue;
      let a = Math.atan2(x * side, P.getZ(i) - cz) - mid; a = mid + Math.atan2(Math.sin(a), Math.cos(a));
      if (a < p.lo || a > p.hi) continue;
      got.push(i); ang.push(a);
      if (y < low_) low_ = y;
      if (a < lo) lo = a; if (a > hi) hi = a;
    }
    if (got.length < 20) continue;
    const cols = p.cols, rows = fewer(p.rows), rest = new Float32Array(cols * rows * 3), leg = new Float32Array(cols * rows * 2);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = mix(lo, hi, c / (cols - 1)), y = mix(top, low_, r / (rows - 1));
      let R = 0, w = 0;
      for (let k = 0; k < got.length; k++) { const i = got[k], da = (ang[k] - a) * 0.2, dy = P.getY(i) - y, q = 1 / (da * da + dy * dy + 1e-4) ** 2; R += Math.hypot(P.getX(i), P.getZ(i) - cz) * q; w += q; }
      const o = r * cols + c, x = (Math.sin(a) * R / w) * side;
      rest.set([x, y, cz + Math.cos(a) * R / w], o * 3);
      leg[o * 2] = follow(y) * 0.96; leg[o * 2 + 1] = left(x);
    }
    got.forEach((i, k) => give(i, nodes, cols, rows, ((ang[k] - lo) / (hi - lo)) * (cols - 1), ((top - P.getY(i)) / (top - low_)) * (rows - 1)));
    add({ cols, rows, rest, hold: [['pelvis', 1]], parent: 'pelvis', shape: p.shape, drag: 1.5, stream: 0, leg: p.loose ? null : leg, swivel: false });
  }

  // ---- parts of the kit that are pieces of their own: plaits, old chain links
  const pieces = (want: (i: number) => boolean): number[][] => {
    const up = new Int32Array(n).fill(-1);
    const root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (let i = 0; i < n; i++) if (want(i)) up[i] = i;
    for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t], index[t + 1], index[t + 2]]; if (up[a] < 0 || up[b] < 0 || up[c] < 0) continue; up[root(b)] = root(a); up[root(c)] = root(a); }
    const by = new Map<number, number[]>();
    for (let i = 0; i < n; i++) if (up[i] >= 0) { const r = root(i), l = by.get(r); if (l) l.push(i); else by.set(r, [i]); }
    return [...by.values()];
  };
  const middle = (l: number[]): V3 => { const c: V3 = [0, 0, 0]; for (const i of l) { c[0] += P.getX(i); c[1] += P.getY(i); c[2] += P.getZ(i); } return [c[0] / l.length, c[1] / l.length, c[2] / l.length]; };
  if (key === 'thunderhead') {
    const hair = pieces((i) => A.getX(i) === Slot.Dark && A.getY(i) === Kind.Knit).filter((l) => l.length > 100);
    const rings = pieces((i) => A.getX(i) === Slot.Metal && A.getY(i) === Kind.Brushed && P.getY(i) > m.chestY - 0.05 && Math.hypot(P.getX(i), P.getZ(i)) < 0.4).filter((l) => l.length < 60);
    for (const l of hair) {
      const front = middle(l.filter((i) => P.getY(i) < m.neckY + 0.02))[2] > cz + 0.03;
      const pin = front ? m.chinY - 0.012 : m.neckY + 0.045, end = Math.min(...l.map((i) => P.getY(i))), rows = fewer(5), rest = new Float32Array(rows * 3), H = pin - end;
      if (!(H > 0.08)) continue;
      for (let r = 0; r < rows; r++) { const y = pin - (H * r) / (rows - 1), near = l.filter((i) => Math.abs(P.getY(i) - y) < 0.016); rest.set(near.length ? [middle(near)[0], y, middle(near)[2]] : [rest[r * 3 - 3], y, rest[r * 3 - 1]], r * 3); }
      // what the skin of the plait is held by just there
      const acc = new Map<string, number>(); let sum = 0;
      for (const i of l) if (Math.abs(P.getY(i) - pin) < 0.012) for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (w > 0) { const b = names[S.getComponent(i, k)]; acc.set(b, (acc.get(b) ?? 0) + w); sum += w; } }
      if (!sum) continue;
      const v = (i: number) => ((pin - P.getY(i)) / H) * (rows - 1);
      const line = (y: number): [number, number] => { const f = clamp(((pin - y) / H) * (rows - 1), 0, rows - 1), r = Math.min(rows - 2, Math.floor(f)); return [mix(rest[r * 3], rest[r * 3 + 3], f - r), mix(rest[r * 3 + 2], rest[r * 3 + 5], f - r)]; };
      for (const i of l) if (P.getY(i) < pin) give(i, nodes, 1, rows, 0, v(i));
      for (const q of rings) { const c = middle(q), [x, z] = line(c[1]); if (c[1] < pin - 0.01 && Math.hypot(c[0] - x, c[2] - z) < 0.016) { const at = clamp(((pin - c[1]) / H) * (rows - 1), 0, rows - 1); for (const i of q) give(i, nodes, 1, rows, 0, at); } }
      add({ cols: 1, rows, rest, hold: [...acc].map(([b, w]) => [b, w / sum]), parent: 'Head', shape: 14, drag: 1.4, stream: 0, leg: null, swivel: false, lies: true });
    }
  }
  const f: Fit = { m, wrist: scan.src.bone('hand_l'), nape: 0, hasp: [null, null] };
  if (key === 'kiln') {
    // The two or four stiff links on each cuff give way to a chain.
    const links = pieces((i) => A.getX(i) === Slot.Metal && A.getY(i) === Kind.Brushed && Math.abs(Math.abs(P.getX(i)) - (m.wristX - 0.048)) < 0.05 && P.getZ(i) > f.wrist[2]).filter((l) => l.length >= 60 && l.length <= 110 && middle(l)[2] > f.wrist[2] + 0.04);
    const gone = new Set<number>();
    for (const l of links) { const c = middle(l), k = c[0] > 0 ? 0 : 1, h = f.hasp[k]; if (!h || c[2] < h[2]) f.hasp[k] = c; for (const i of l) gone.add(i); }
    if (gone.size) index = index.filter((_, t) => !gone.has(index[t - (t % 3)]));
  }

  // ---- what is sewn on
  let back = 9; for (let i = 0; i < n; i++) if (Math.abs(P.getX(i)) < 0.06 && Math.abs(P.getY(i) - m.neckY) < 0.02) back = Math.min(back, P.getZ(i));
  f.nape = back;
  const t = new Tailor(null), more: number[] = [], moreW: number[] = [];
  for (const c of CORDS[key] ?? []) {
    let p: V3 | null, out: V3;
    // (a scarf's tail is turned a little, or it is a mere line from the side)
    if (typeof c.at === 'function') { p = c.at(f); out = c.bone === 'neck_01' ? [-0.78, 0, -0.62] : [0, 0, 1]; } else {
      const { a, y, r, out: by = 0.008 } = c.at, h = y(m); let R = 0; const ax = scan.src.bone(c.bone)[2];
      for (let i = 0; i < n; i++) {
        if (Math.abs(P.getY(i) - h) > 0.02) continue;
        const d = Math.atan2(P.getX(i), P.getZ(i) - ax) - a;
        if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.12 && (r.test(names[S.getX(i)]) || r.test(names[S.getY(i)]))) R = Math.max(R, Math.hypot(P.getX(i), P.getZ(i) - ax));
      }
      if (!R) { // (nothing worn there: on the skin)
        const V = scan.src.verts;
        for (let i = 0; i < V.length; i += 3) { if (Math.abs(V[i + 1] - h) > 0.02) continue; const d = Math.atan2(V[i], V[i + 2] - ax) - a; if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.15 && Math.abs(V[i]) < 0.2) R = Math.max(R, Math.hypot(V[i], V[i + 2] - ax)); }
      }
      out = [Math.sin(a), 0, Math.cos(a)]; R += by;
      p = [out[0] * R, h, ax + out[2] * R];
    }
    if (!p) continue;
    const rows = fewer(c.rows), rest = new Float32Array(rows * 3), path: V3[] = [];
    for (let r = 0; r < rows; r++) { const y = p[1] - (c.len * r) / (rows - 1); rest.set([p[0], y, p[2]], r * 3); path.push([p[0], y, p[2]]); }
    const from0 = t.pos.length / 3;
    c.sew(t, path, out);
    for (let i = from0; i < t.pos.length / 3; i++) {
      let d = p[1] - t.pos[i * 3 + 1];
      if (c.links) d = (Math.floor((i - from0) / 85) + 0.5) * LINK; // (17 rings of 5 to a link)
      const v = clamp((d / c.len) * (rows - 1), 0, rows - 1), r = Math.min(rows - 2, Math.floor(v));
      more.push(nodes + r, nodes + r + 1, nodes, nodes); moreW.push(1 - v + r, v - r, 0, 0);
    }
    add({ cols: 1, rows, rest, hold: [[c.bone, 1]], parent: c.bone, shape: 0, drag: c.drag ?? 1.6, stream: c.stream ?? 0, leg: null, swivel: true });
  }

  const g = new THREE.BufferGeometry(), extra = t.build();
  for (const name of ['position', 'normal', 'aMat', 'aFx']) {
    const a = attr(name) as THREE.BufferAttribute, b = extra.getAttribute(name) as THREE.BufferAttribute, T = a.array.constructor as new (k: number) => Float32Array;
    const all = new T(a.array.length + b.array.length); all.set(a.array as Float32Array); all.set(b.array as Float32Array, a.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(all, a.itemSize, a.normalized));
  }
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si.concat(more), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw.concat(moreW), 4));
  g.setIndex(index.concat(t.tri.map((i) => i + n)));
  const made: Rigged = { geometry: g, strands, nodes: nodes - first, knee: m.kneeY + 0.04 };
  done.set(id, made);
  return made;
}

// ---------------------------------------------------------------- one fighter's

/** Parts of the body nothing may pass through: from bone to bone, radius (m, at rest), how much of the hero's bulk it takes on. */
const SOLID: [string, string, number, number][] = [
  ['thigh_l', 'calf_l', 0.112, 0.8], ['thigh_r', 'calf_r', 0.112, 0.8], ['calf_l', 'foot_l', 0.075, 0.5], ['calf_r', 'foot_r', 0.075, 0.5],
  ['pelvis', 'spine_02', 0.14, 0.4], ['spine_02', 'neck_01', 0.15, 0.7],
];
const MOST = 7.5, FLOOR = 0.018;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t0 = new THREE.Vector3(), _t1 = new THREE.Vector3(), _s0 = new THREE.Vector3(), _s1 = new THREE.Vector3(), _n0 = new THREE.Vector3(), _n1 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _turn = new THREE.Quaternion(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _b0 = new THREE.Matrix4(), _b1 = new THREE.Matrix4();

interface Live {
  s: Strand; bones: THREE.Bone[]; p: Float32Array; v: Float32Array; was: Float32Array;
  /** Where each node would be if it were sewn to the body, and (skirts) the way out from there. */
  home: Float32Array; out: Float32Array; out0: Float32Array;
  /** Rest lengths down and across, before the figure's scale. */
  down: Float32Array; across: Float32Array;
  hold: { bone: number; w: number }[]; W: THREE.Matrix4; W0: THREE.Matrix4;
  /** Per node and solid: how near it may come (m at rest). */
  near: Float32Array; fresh: boolean; mirror: boolean;
}

export class Dangle {
  private readonly live: Live[] = [];
  private readonly used: { bone: THREE.Bone; inv: THREE.Matrix4; W: THREE.Matrix4 }[] = [];
  private readonly thigh: [number, number];
  private readonly pelvis: number;
  private readonly knee: number;
  private readonly solid: { a: THREE.Bone; b: THREE.Bone; k: number; A: THREE.Vector3; B: THREE.Vector3 }[];

  /** Lengthens the body's skeleton by the nodes: call before anything is drawn with it, and before the costume is bound. */
  constructor(rig: Rigged, skeleton: THREE.Skeleton, bind: THREE.Matrix4, rest: Map<string, THREE.Matrix4>, bulk: number) {
    const body = skeleton.bones.slice(), at = (n: string) => body.find((b) => b.name === n)!;
    const use = (n: string) => {
      const bone = at(n), old = this.used.findIndex((u) => u.bone === bone);
      if (old >= 0) return old;
      this.used.push({ bone, inv: new THREE.Matrix4().multiplyMatrices(skeleton.boneInverses[body.indexOf(bone)], bind), W: new THREE.Matrix4() });
      return this.used.length - 1;
    };
    this.knee = rig.knee; this.pelvis = use('pelvis'); this.thigh = [use('thigh_l'), use('thigh_r')];
    const where = (n: string) => new THREE.Vector3().setFromMatrixPosition(rest.get(n)!), ends = SOLID.map(([a, b]) => [where(a), where(b)]);
    this.solid = SOLID.map(([a, b, , k]) => ({ a: at(a), b: at(b), k: 1 + (bulk - 1) * k, A: new THREE.Vector3(), B: new THREE.Vector3() }));
    const more: THREE.Bone[] = [], unbind = bind.clone().invert();
    for (const s of rig.strands) {
      const n = s.cols * s.rows, R = s.rest, near = new Float32Array(n * SOLID.length), out0 = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        _a.fromArray(R, i * 3);
        ends.forEach(([A, B], k) => { near[i * SOLID.length + k] = s.lies && k > 3 ? 0 : Math.min(SOLID[k][2] + (s.leg ? 0 : 0.07), _a.distanceTo(nearest(A, B, _a, _b)) - 0.002); });
        if (s.leg || s.lies) { _b.set(s.lies ? R[i * 3] * 0.4 : R[i * 3], 0, R[i * 3 + 2] - where('pelvis').z).normalize(); _b.toArray(out0, i * 3); }
      }
      const bones = Array.from({ length: n }, (_, i) => { const b = new THREE.Bone(); b.name = `hang_${more.length + i}`; b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; at(s.parent).add(b); return b; });
      more.push(...bones);
      const f = () => new Float32Array(n * 3);
      this.live.push({ s, bones, p: f(), v: f(), was: f(), home: f(), out: f(), out0, down: new Float32Array(n), across: new Float32Array(n), hold: s.hold.map(([b, w]) => ({ bone: use(b), w })), W: new THREE.Matrix4(), W0: new THREE.Matrix4(), near, fresh: true, mirror: false });
    }
    skeleton.bones = [...body, ...more];
    skeleton.boneInverses = [...skeleton.boneInverses, ...more.map(() => unbind.clone())];
    skeleton.boneMatrices = new Float32Array(skeleton.bones.length * 16);
  }

  reset() { for (const l of this.live) l.fresh = true; }

  /** The body's world matrices must be up to date. `whole`: false while the figure is squeezed or faded for an effect; then everything stays as it was cut. */
  update(dt: number, time: number, whole = true) {
    for (const u of this.used) u.W.multiplyMatrices(u.bone.matrixWorld, u.inv);
    for (const o of this.solid) { o.A.setFromMatrixPosition(o.a.matrixWorld); o.B.setFromMatrixPosition(o.b.matrixWorld); }
    const e = this.used[this.pelvis].W.elements, scale = Math.hypot(e[4], e[5], e[6]);
    dt = Math.min(dt, 1 / 30);
    for (const l of this.live) {
      this.carry(l, scale);
      if (!whole || !(scale > 0.01)) { l.p.set(l.home); l.fresh = true; } else {
        if (l.fresh || !Number.isFinite(l.p[0] + l.p[l.p.length - 1])) this.settle(l, scale, time);
        const steps = dt > 1 / 45 ? 2 : 1;
        if (dt > 1e-5) for (let k = 0; k < steps; k++) this.step(l, dt / steps, scale, time); else this.hold(l, scale, 2);
      }
      this.write(l);
    }
  }

  /** Where the body has taken it since the last frame. */
  private carry(l: Live, scale: number) {
    const { s, W, W0, p, home, out } = l, R = s.rest, n = s.cols * s.rows, w = W.elements;
    W0.copy(W);
    if (l.hold.length === 1) W.copy(this.used[l.hold[0].bone].W);
    else for (let k = 0; k < 16; k++) { let v = 0; for (const h of l.hold) v += this.used[h.bone].W.elements[k] * h.w; w[k] = v; }
    const L = this.used[this.thigh[0]].W.elements, Q = this.used[this.thigh[1]].W.elements, N = l.out0, plane = !!s.leg || !!s.lies;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const x = R[o], y = R[o + 1], z = R[o + 2], d = s.leg ? s.leg[i * 2] : 0, wl = d > 0 ? d * s.leg![i * 2 + 1] : 0, wr = d - wl, wp = 1 - d;
      for (let k = 0; k < 3; k++) {
        let h = w[k] * x + w[k + 4] * y + w[k + 8] * z + w[k + 12];
        if (d > 0) h = h * wp + (L[k] * x + L[k + 4] * y + L[k + 8] * z + L[k + 12]) * wl + (Q[k] * x + Q[k + 4] * y + Q[k + 8] * z + Q[k + 12]) * wr;
        home[o + k] = h;
      }
      if (!plane) continue;
      const a = N[o], c = N[o + 2]; // (they are level at rest)
      let ox = w[0] * a + w[8] * c, oy = w[1] * a + w[9] * c, oz = w[2] * a + w[10] * c;
      if (d > 0) { ox = ox * wp + (L[0] * a + L[8] * c) * wl + (Q[0] * a + Q[8] * c) * wr; oy = oy * wp + (L[1] * a + L[9] * c) * wl + (Q[1] * a + Q[9] * c) * wr; oz = oz * wp + (L[2] * a + L[10] * c) * wl + (Q[2] * a + Q[10] * c) * wr; }
      const q = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
      out[o] = ox * q; out[o + 1] = oy * q; out[o + 2] = oz * q;
    }
    if (l.fresh) return;
    const mirror = W.determinant() < 0, jump = Math.hypot(home[0] - l.was[0], home[1] - l.was[1], home[2] - l.was[2]);
    if (mirror !== l.mirror || jump > 0.9 * scale) {
      // Turned round (the figure is mirrored) or put somewhere else: the piece goes along as it hangs.
      l.mirror = mirror;
      _m.copy(W0).invert().premultiply(W);
      for (let o = 0; o < p.length; o += 3) { _a.fromArray(p, o).applyMatrix4(_m).toArray(p, o); l.v[o] *= 0.3; l.v[o + 1] *= 0.3; l.v[o + 2] *= 0.3; }
      return;
    }
    // It rides along with some of the body's own motion: a dash streams it out behind, but not like a board.
    const ride = 0.42, dx = (home[0] - l.was[0]) * ride, dy = home[1] - l.was[1], y = dy * (dy < 0 ? 0.7 : ride), dz = (home[2] - l.was[2]) * ride;
    for (let o = s.cols * 3; o < p.length; o += 3) { p[o] += dx; p[o + 1] += y; p[o + 2] += dz; }
  }

  /** From nothing: hanging, and at rest. */
  private settle(l: Live, scale: number, time: number) {
    const { s, p, home, W } = l, { cols, rows } = s;
    _b0.copy(W).setPosition(0, 0, 0);
    const at = (i: number, v: THREE.Vector3) => v.fromArray(s.rest, i * 3).applyMatrix4(_b0);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      l.down[i] = r ? at(i, _a).distanceTo(at(i - cols, _b)) / scale : 0;
      l.across[i] = c ? at(i, _a).distanceTo(at(i - 1, _b)) / scale : 0;
    }
    p.set(home);
    if (s.swivel) for (let r = 1; r < rows; r++) { p[r * 3] = p[0]; p[r * 3 + 1] = p[r * 3 - 2] - l.down[r] * scale; p[r * 3 + 2] = p[2]; }
    l.v.fill(0); l.fresh = false; l.mirror = W.determinant() < 0; l.was.set(home.subarray(0, 3));
    for (let k = 0; k < 40; k++) this.step(l, 1 / 60, scale, time);
    l.v.fill(0);
  }

  private step(l: Live, h: number, scale: number, time: number) {
    const { s, p, v, home, was } = l, { cols, rows } = s, damp = Math.exp(-s.drag * h), n = cols * rows, e = this.used[this.pelvis].W.elements;
    // `was` keeps the pin's last place in its first three numbers; the rest is where the nodes were before this step.
    const bl = Math.hypot(e[8], e[10]) || 1, bx = (-e[8] / bl) * s.stream, bz = (-e[10] / bl) * s.stream;
    for (let i = cols; i < n; i++) {
      const o = i * 3, k = Math.floor(i / cols) / (rows - 1), gust = Math.sin(time * 1.7 + i * 0.6) * 0.5 + Math.sin(time * 4.3 + i * 0.9) * 0.3;
      let vx = v[o] * damp, vy = v[o + 1] * damp, vz = v[o + 2] * damp;
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
      // In the air of a fast move cloth flutters.
      const rip = Math.min(1, sp / 5) * k * (s.shape > 60 ? 0 : 22);
      const st = s.stream ? 0.6 + 0.4 * Math.sin(time * 2.1 + k * 3) : 0;
      vx += h * (bx * st * k + s.shape * (home[o] - p[o]) + wind.x * k * 0.9 * (1 + 0.4 * gust) + gust * 0.35);
      vy += h * (-9.8 + s.shape * (home[o + 1] - p[o + 1]) + rip * Math.sin(time * 19 - k * 5) + (s.stream ? Math.sin(time * 6.1 - k * 5) * 5 * k : 0));
      vz += h * (bz * st * k + s.shape * (home[o + 2] - p[o + 2]) + gust * 0.5 + rip * 0.8 * Math.sin(time * 14 - k * 4 + i));
      const q = Math.sqrt(vx * vx + vy * vy + vz * vz), m = q > MOST ? MOST / q : 1;
      was[o] = p[o]; was[o + 1] = p[o + 1]; was[o + 2] = p[o + 2];
      p[o] += vx * m * h; p[o + 1] += vy * m * h; p[o + 2] += vz * m * h;
    }
    this.hold(l, scale, 4);
    for (let o = cols * 3; o < p.length; o++) v[o] = (p[o] - was[o]) / h;
  }

  /** Lengths, body and floor. */
  private hold(l: Live, scale: number, times: number) {
    const { s, p, home, out, down, across, near } = l, { cols, rows } = s, n = cols * rows, K = this.solid.length;
    for (let o = 0; o < cols * 3; o++) p[o] = home[o];
    l.was[0] = home[0]; l.was[1] = home[1]; l.was[2] = home[2];
    for (let it = 0; it < times; it++) {
      const last = it === times - 1;
      for (let i = cols; i < n; i++) {
        const o = i * 3;
        if (cols > 1 && i % cols) {
          // cloth gathers more easily than it stretches
          const a = o - 3, dx = p[o] - p[a], dy = p[o + 1] - p[a + 1], dz = p[o + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5, len = across[i] * scale;
          const k = d > len * 1.06 ? (d - len * 1.06) / d : d < len * 0.8 ? (d - len * 0.8) / d : 0;
          if (k) { const q = k * 0.5; p[a] += dx * q; p[a + 1] += dy * q; p[a + 2] += dz * q; p[o] -= dx * q; p[o + 1] -= dy * q; p[o + 2] -= dz * q; }
        }
        if (i >= cols * 2) { // no sharp folds
          const a = o - cols * 6, dx = p[o] - p[a], dy = p[o + 1] - p[a + 1], dz = p[o + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5, len = (down[i] + down[i - cols]) * scale * 0.82;
          if (d < len) { const q = ((d - len) / d) * 0.6; p[o] -= dx * q; p[o + 1] -= dy * q; p[o + 2] -= dz * q; }
        }
      }
      if (it % 2) for (let i = cols; i < n; i++) {
        const o = i * 3;
        for (let k = 0; k < K; k++) {
          const c = this.solid[k], R = near[i * K + k] * scale * c.k;
          if (R <= 0) continue;
          const ax = c.A.x, ay = c.A.y, az = c.A.z, ux = c.B.x - ax, uy = c.B.y - ay, uz = c.B.z - az;
          const f = clamp(((p[o] - ax) * ux + (p[o + 1] - ay) * uy + (p[o + 2] - az) * uz) / (ux * ux + uy * uy + uz * uz || 1), 0, 1);
          const dx = p[o] - ax - ux * f, dy = p[o + 1] - ay - uy * f, dz = p[o + 2] - az - uz * f, q = dx * dx + dy * dy + dz * dz;
          if (q < R * R) { const g = Math.sqrt(q) || 1e-5, m = (R - g) / g; p[o] += dx * m; p[o + 1] += dy * m; p[o + 2] += dz * m; }
        }
        if (s.lies || (s.leg && s.leg[i * 2] > 0 && s.rest[o + 1] > this.knee)) {
          const d = (p[o] - home[o]) * out[o] + (p[o + 1] - home[o + 1]) * out[o + 1] + (p[o + 2] - home[o + 2]) * out[o + 2] + (s.lies ? (s.rest[2] < 0 ? -0.045 * (i / n) : 0.004) : 0.015) * scale; // (plaits down the back lie on the cape)
          // (the capsules hold it off the leg itself: this only keeps it from ending up behind the leg)
          if (d < 0) { p[o] -= out[o] * d; p[o + 1] -= out[o + 1] * d; p[o + 2] -= out[o + 2] * d; }
        }
        if (s.leg) { // a skirt swings well out but never folds up over the belt; plates only knock about
          const dx = p[o] - home[o], dy = p[o + 1] - home[o + 1], dz = p[o + 2] - home[o + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz), most = (s.shape > 60 ? 0.38 : 1.05) * (s.rest[1] - s.rest[o + 1]) * scale;
          if (d > most) { const q = most / d; p[o] = home[o] + dx * q; p[o + 1] = home[o + 1] + dy * q; p[o + 2] = home[o + 2] + dz * q; }
        }
        if (p[o + 1] < FLOOR) p[o + 1] = FLOOR;
      }
      // from the pin down; in the last round nothing may be longer than it was cut
      for (let i = cols; i < n; i++) {
        const o = i * 3, a = o - cols * 3, dx = p[o] - p[a], dy = p[o + 1] - p[a + 1], dz = p[o + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5, len = down[i] * scale;
        const k = (d - len) / d, up = last || i < cols * 2 ? 0 : 0.35;
        if (last && d < len) continue;
        p[a] += dx * k * up; p[a + 1] += dy * k * up; p[a + 2] += dz * k * up;
        const q = 1 - up; p[o] -= dx * k * q; p[o + 1] -= dy * k * q; p[o + 2] -= dz * k * q;
      }
    }
  }
  /** The nodes' places and turns, as bones. */
  private write(l: Live) {
    const { s, p, W, bones } = l, { cols, rows } = s, R = s.rest;
    _b0.copy(W).setPosition(0, 0, 0);
    const dir = (A: Float32Array, a: number, b: number, v: THREE.Vector3) => v.set(A[b * 3] - A[a * 3], A[b * 3 + 1] - A[a * 3 + 1], A[b * 3 + 2] - A[a * 3 + 2]);
    _turn.identity();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, u = Math.max(0, r - 1) * cols + c, d = Math.min(rows - 1, r + 1) * cols + c;
      if (r === 0 && !s.swivel) _r.copy(_b0);
      else {
        dir(R, u, d, _t0).applyMatrix4(_b0).normalize(); dir(p, u, d, _t1).normalize();
        if (cols > 1) {
          const a = r * cols + Math.max(0, c - 1), b = r * cols + Math.min(cols - 1, c + 1);
          dir(R, a, b, _s0).applyMatrix4(_b0); dir(p, a, b, _s1);
          _n0.crossVectors(_t0, _s0).normalize(); _n1.crossVectors(_t1, _s1).normalize();
          _s0.crossVectors(_n0, _t0); _s1.crossVectors(_n1, _t1);
          _r.makeBasis(_s0, _t0, _n0).transpose().premultiply(_b1.makeBasis(_s1, _t1, _n1)).multiply(_b0);
        } else {
          _t0.applyQuaternion(_turn);
          _turn.premultiply(_q.setFromUnitVectors(_t0, _t1)).normalize();
          _r.makeRotationFromQuaternion(_turn).multiply(_b0);
        }
      }
      const o = i * 3, M = bones[i].matrixWorld.copy(_r);
      _a.fromArray(R, o).applyMatrix4(_r);
      M.setPosition(p[o] - _a.x, p[o + 1] - _a.y, p[o + 2] - _a.z);
    }
  }
}

function nearest(A: THREE.Vector3, B: THREE.Vector3, p: THREE.Vector3, out: THREE.Vector3) {
  out.copy(B).sub(A);
  const f = clamp(((p.x - A.x) * out.x + (p.y - A.y) * out.y + (p.z - A.z) * out.z) / (out.lengthSq() || 1), 0, 1);
  return out.multiplyScalar(f).add(A);
}
