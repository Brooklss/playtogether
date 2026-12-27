/**
 * What each hero wears: boots, gloves, belts, collars, armour, masks and gear,
 * cut from the body's own measurements with the tools in garment.ts.
 *
 * `dress` returns one skinned geometry per hero (cached: it does not depend on
 * the outfit's colours) and a test for the skin it hides completely, which is
 * left out of the body mesh so nothing can poke through.
 */
import * as THREE from 'three';
import type { FighterInfo } from '../config/fighters';
import { BodyScan, Kind, Slot, Tailor, clamp, mix, place, smooth, type Field, type Mat, type Skin, type Surf, type V3 } from './garment';
import type { Marks } from './suit';

export interface Dressed {
  geometry: THREE.BufferGeometry;
  triangles: number;
  /** True for a body vertex that is entirely under something solid. */
  hidden: (x: number, y: number, z: number, bone: string) => boolean;
}

const TAU = Math.PI * 2, PI = Math.PI, DEG = PI / 180;

// ---------------------------------------------------------------- materials

const M = {
  cloth: { slot: Slot.Cloth, kind: Kind.Weave, rough: 0.82, metal: 0, stitch: true } as Mat,
  cloth2: { slot: Slot.Cloth2, kind: Kind.Weave, rough: 0.82, metal: 0, stitch: true } as Mat,
  clothTrim: { slot: Slot.Trim, kind: Kind.Weave, rough: 0.78, metal: 0, stitch: true } as Mat,
  hide: { slot: Slot.Cloth2, kind: Kind.Leather, rough: 0.58, metal: 0, stitch: true } as Mat,
  leather: { slot: Slot.Leather, kind: Kind.Leather, rough: 0.55, metal: 0, stitch: true } as Mat,
  rubber: { slot: Slot.Dark, kind: Kind.Rubber, rough: 0.8, metal: 0 } as Mat,
  dark: { slot: Slot.Dark, kind: Kind.Plain, rough: 0.5, metal: 0.4 } as Mat,
  steel: { slot: Slot.Metal, kind: Kind.Brushed, rough: 0.34, metal: 0.85 } as Mat,
  trim: { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.3, metal: 0.75 } as Mat,
  plate: { slot: Slot.Cloth, kind: Kind.Paint, rough: 0.46, metal: 0.45, stitch: true } as Mat,
  plate2: { slot: Slot.Cloth2, kind: Kind.Paint, rough: 0.42, metal: 0.6, shade: 1.6, stitch: true } as Mat,
  glow: { slot: Slot.Glow, kind: Kind.Panel, rough: 0.25, metal: 0, glow: 1.5 } as Mat,
  trimGlow: { slot: Slot.Trim, kind: Kind.Panel, rough: 0.3, metal: 0.1, glow: 0.9 } as Mat,
  stone: { slot: Slot.Extra, kind: Kind.Stone, rough: 0.94, metal: 0 } as Mat,
};

// ---------------------------------------------------------------- shapes

/** Shin and foot as one surface: h 0 = toe tip, 1 = ankle, 2 = the top of the boot. Angle 0 = front / top of the foot, 90° = outside. */
class BootSurf implements Surf {
  // [top y, top z, bottom y, bottom z, half width, centre x], from the toe back and up the heel (male foot).
  private static R = [
    [0.022, 0.157, 0.016, 0.156, 0.006, 0.128], [0.034, 0.15, 0.008, 0.15, 0.028, 0.129], [0.048, 0.134, 0.004, 0.134, 0.047, 0.131], [0.06, 0.11, 0.003, 0.1, 0.06, 0.133],
    [0.069, 0.084, 0.003, 0.06, 0.065, 0.133], [0.079, 0.055, 0.003, 0.012, 0.061, 0.13], [0.089, 0.032, 0.004, -0.045, 0.052, 0.126], [0.1, 0.012, 0.006, -0.1, 0.05, 0.122],
    [0.112, -0.002, 0.016, -0.148, 0.051, 0.12], [0.126, -0.012, 0.055, -0.158, 0.052, 0.119], [0.145, -0.019, 0.105, -0.157, 0.052, 0.118], [0.165, -0.021, 0.16, -0.153, 0.053, 0.118],
  ];
  readonly yA: number;
  private sy: number; private sz: number; private sx: number; private dx: number;
  constructor(private leg: Field, m: Marks, foot: { x: number; w: number; z0: number; z1: number }, private top: number, private ease: (v: number, a: number) => number) {
    this.sy = m.ankleY / 0.086; this.sz = (foot.z1 - foot.z0) / 0.27; this.sx = foot.w / 0.0555; this.dx = foot.x - 0.1315;
    this.yA = 0.1625 * this.sy;
  }
  pt(a: number, h: number, off: number, out: V3) {
    const R = BootSurf.R, f = clamp(h, 0, 1) * (R.length - 1), i = Math.min(R.length - 2, Math.floor(f)), t = f - i;
    const g = (k: number) => {
      const p0 = R[Math.max(0, i - 1)][k], p1 = R[i][k], p2 = R[i + 1][k], p3 = R[Math.min(R.length - 1, i + 2)][k];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    };
    const ty = g(0) * this.sy, tz = g(1) * this.sz, by = g(2) * this.sy, bz = g(3) * this.sz, w = g(4) * this.sx, cx = g(5) + this.dx;
    const Cy = (ty + by) / 2, Cz = (tz + bz) / 2, Fy = (ty - by) / 2, Fz = (tz - bz) / 2, fl = Math.hypot(Fy, Fz) || 1;
    const c = Math.cos(a), s = Math.sin(a), e = mix(0.72, 0.95, smooth(0.55, 0.95, h));
    const cc = Math.sign(c) * Math.pow(Math.abs(c), e), ss = Math.sign(s) * Math.pow(Math.abs(s), e);
    out[0] = cx + ss * w + s * off; out[1] = Cy + cc * Fy + (c * off * Fy) / fl; out[2] = Cz + cc * Fz + (c * off * Fz) / fl;
    if (h > 1) {
      const v = h - 1, y = this.yA + v * (this.top - this.yA), q: V3 = [0, 0, 0];
      this.leg.pt(a, y, off + this.ease(v, a), q);
      const k = smooth(0, 0.35, v), lift = y - this.yA;
      out[0] = mix(out[0], q[0], k); out[1] = mix(out[1] + lift, q[1], k); out[2] = mix(out[2] - lift * 0.05, q[2], k);
    }
  }
}

/** A ball stretched to `r` (superellipsoid with `sq` < 1 = boxier). Pole `y`: h = angle from the top, a = 0 front. Pole `z`: h = angle from the front, a = 0 up. */
class BallSurf implements Surf {
  constructor(private c: V3, private r: V3, private pole: 'y' | 'z', private sq = 1) {}
  pt(a: number, h: number, off: number, out: V3) {
    const p = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), this.sq);
    const sh = Math.sin(h), ch = Math.cos(h), sa = Math.sin(a), ca = Math.cos(a);
    const d: V3 = this.pole === 'y' ? [p(sh) * p(sa), p(ch), p(sh) * p(ca)] : [p(sh) * p(sa), p(sh) * p(ca), p(ch)];
    const n: V3 = [d[0] / this.r[0], d[1] / this.r[1], d[2] / this.r[2]], l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) out[k] = this.c[k] + d[k] * this.r[k] + (n[k] / l) * off;
  }
}

/** Cloth hanging from the hips: never narrower than the body above it, flaring outward. */
class HangSurf implements Surf {
  constructor(private f: Field, private top: number, private flare: number) {}
  pt(a: number, h: number, off: number, out: V3) {
    let r = 0;
    for (let k = 0; k <= 5; k++) r = Math.max(r, this.f.radius(a, mix(this.top, Math.max(h, this.f.lo), k / 5)));
    const c = this.f.centre(this.top), d = Math.max(0, this.top - h);
    r += off + d * this.flare;
    out[0] = c[0] + Math.sin(a) * r; out[1] = h; out[2] = c[1] + Math.cos(a) * r;
  }
}

/** A ring around the neck whose radii change with height. */
class NeckSurf implements Surf {
  constructor(private cz: (h: number) => number, private rx: (h: number) => number, private rz: (h: number) => number) {}
  pt(a: number, h: number, off: number, out: V3) {
    out[0] = Math.sin(a) * (this.rx(h) + off); out[1] = h; out[2] = this.cz(h) + Math.cos(a) * (this.rz(h) + off);
  }
}

// ---------------------------------------------------------------- one fitting

const LEG: Skin = { near: /^(calf|foot|ball)_l$/ };
const SHIN = 'calf_l';
const FORE: Skin = { near: /^(lowerarm|hand)_l$/ };
const TORSO: Skin = { near: /^(pelvis|spine_0\d|clavicle_l|clavicle_r)$/ };
const HIPS: Skin = { near: /^(pelvis|spine_01)$/ };
/** A coat that goes up to the neck bends with it. */
const COAT: Skin = { near: /^(pelvis|spine_0\d|clavicle_l|clavicle_r|neck_01)$/ };

class Fitting {
  readonly t: Tailor;
  readonly leg: Field; readonly arm: Field; readonly torso: Field; readonly hips: Field; readonly face: Field; readonly neck: Field;
  readonly foot: { x: number; w: number; z0: number; z1: number };
  readonly headC: V3; readonly headR: V3;
  /** 1 on the male body; the female one is a little smaller. */
  readonly k: number;
  readonly beltY: number;
  bootTop = 0; cuffX = 9; hideHead = false; hideHands = false;

  constructor(readonly scan: BodyScan, readonly m: Marks, head: THREE.Box3) {
    this.t = new Tailor(scan);
    this.leg = scan.field('y', /^(thigh|calf|foot)_l$/, m.ankleY + 0.03, m.thighY - 0.07, { nh: 44, blur: 2 });
    this.arm = scan.field('x', /^(upperarm|lowerarm|hand)_l$/, m.shoulderX + 0.02, m.wristX + 0.09, { nh: 40, na: 40, blur: 1 });
    this.torso = scan.field('y', /^(pelvis|spine_0\d|neck_01|clavicle_.)$/, m.pelvisY + 0.03, m.neckY - 0.01, { nh: 44, hull: true, blur: 2 });
    this.hips = scan.field('y', /^(pelvis|spine_01|thigh_.)$/, m.thighY - 0.2, m.pelvisY + 0.14, { nh: 30, hull: true, blur: 1 });
    this.face = scan.field('y', /^(Head|neck_01)$/, m.chinY, head.max.y - 0.02, { nh: 40, na: 72, hull: true, blur: 1 });
    this.neck = scan.field('y', /^(neck_01|Head)$/, m.neckY, m.neckY + 0.06, { nh: 8, hull: true });
    const b = { x0: 9, x1: -9, z0: 9, z1: -9 }, V = scan.src.verts;
    for (let i = 0; i < V.length; i += 3) if (V[i] > 0 && V[i + 1] < 0.045) { b.x0 = Math.min(b.x0, V[i]); b.x1 = Math.max(b.x1, V[i]); b.z0 = Math.min(b.z0, V[i + 2]); b.z1 = Math.max(b.z1, V[i + 2]); }
    this.foot = { x: (b.x0 + b.x1) / 2, w: (b.x1 - b.x0) / 2, z0: b.z0, z1: b.z1 };
    const c = head.getCenter(new THREE.Vector3()), s = head.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    this.headC = [0, c.y, c.z]; this.headR = [s.x, s.y, s.z];
    this.k = m.armY / 1.455;
    this.beltY = m.pelvisY + 0.065;
  }

  /** On both sides, or on one. */
  private each(side: 1 | -1 | undefined, make: () => void) { if (side) this.t.only(side, make); else this.t.both(make); }

  // ---- boots

  boots(o: { top: number; upper: Mat; accent: Mat; sole?: Mat; heavy?: boolean; flare?: number; cuff?: 'fold' | 'point' | 'plain' | 'none'; straps?: number[]; toe?: Mat; shin?: Mat; ease?: number }) {
    const { t, m } = this;
    const ease = o.ease ?? 0.009, flare = o.flare ?? 0.006;
    const s = new BootSurf(this.leg, m, this.foot, o.top, (v) => ease + flare * smooth(0.6, 1, v));
    this.bootTop = o.top;
    const ky = m.ankleY / 0.086, kz = (this.foot.z1 - this.foot.z0) / 0.27, kx = this.foot.w / 0.0555;
    t.both(() => {
      t.on(LEG);
      const cuff = o.cuff ?? 'plain';
      const topAt = (u: number) => (cuff === 'point' ? 2 + 0.14 * Math.pow(Math.max(0, Math.cos(u * TAU)), 3) - 0.03 : 2);
      t.shell(s, o.upper, { h0: 0, h1: topAt, na: 24, nh: 20, off: 0, th: 0.006, shade: (_u, v) => 0.82 + 0.18 * smooth(0, 0.3, v) });
      if (cuff === 'fold') t.shell(s, o.accent, { h0: 1.8, h1: 2.03, na: 26, nh: 5, off: (_u, v) => 0.007 + 0.009 * v, th: 0.008, lining: true });
      else if (cuff === 'plain') t.shell(s, o.accent, { h0: 1.93, h1: 2.02, na: 26, nh: 3, off: 0.005, th: 0.008, bevel: 0.003 });
      else if (cuff === 'point') t.shell(s, o.accent, { h0: (u) => topAt(u) - 0.09, h1: (u) => topAt(u) + 0.01, na: 30, nh: 3, off: 0.005, th: 0.008, bevel: 0.003 });
      // seams: a facing up the front, a stay down the heel
      t.shell(s, o.upper, { a0: -24 * DEG, a1: 24 * DEG, h0: 0.36, h1: 1.35, na: 6, nh: 10, off: 0.0035, th: 0.0035, shade: () => 0.85 });
      t.shell(s, o.toe ?? o.upper, { a0: -100 * DEG, a1: 100 * DEG, h0: 0.02, h1: (u) => 0.26 + 0.05 * Math.cos((u - 0.5) * PI), na: 14, nh: 5, off: 0.004, th: 0.004, bevel: 0.0015, shade: () => 0.92 });
      t.shell(s, o.toe ?? o.upper, { a0: 128 * DEG, a1: 232 * DEG, h0: 0.6, h1: 1.02, na: 8, nh: 6, off: 0.0045, th: 0.0045, shade: () => 0.9 });
      for (const h of o.straps ?? []) {
        t.shell(s, o.accent, { h0: h - 0.045, h1: h + 0.045, na: 26, nh: 3, off: 0.0075, th: 0.006, bevel: 0.002 });
        t.box(0.026, 0.024, 0.008, M.steel, t.frame(s, 62 * DEG, h, 0.01), { b: 0.002 });
      }
      if (o.shin) t.shell(s, o.shin, { a0: (v) => -(48 - 14 * v) * DEG, a1: (v) => (48 - 14 * v) * DEG, h0: 1.14, h1: (u) => 1.86 + 0.16 * Math.cos((u - 0.5) * PI), na: 9, nh: 8, off: (u) => 0.01 + 0.006 * Math.cos((u - 0.5) * PI), th: 0.012, bevel: 0.004 });
      // the sole: a welted slab with a separate heel block
      t.on('foot_l');
      const pts = [[0.162, 0], [0.156, 0.026], [0.138, 0.049], [0.108, 0.064], [0.08, 0.069], [0.05, 0.064], [0.012, 0.055], [-0.04, 0.052], [-0.09, 0.054], [-0.13, 0.05], [-0.155, 0.034], [-0.164, 0]];
      const cxAt = (z: number) => this.foot.x + (z > 0 ? 0.001 : mix(0, -0.012, smooth(0, -0.12, z)));
      const grow = o.heavy ? 0.008 : 0.002;
      const line = (z0: number, z1: number, g: number) => {
        const q = pts.filter((p) => p[0] <= z1 && p[0] >= z0).map((p): [number, number] => [p[0], p[1]]);
        if (q[0][1] > 0) q.unshift([q[0][0], 0]);
        if (q[q.length - 1][1] > 0) q.push([q[q.length - 1][0], 0]);
        const R = q.filter((p, i) => p[1] > 0 || i === 0 || i === q.length - 1);
        const out: [number, number][] = [];
        for (const p of R) out.push([cxAt(p[0]) + (p[1] ? p[1] * kx + g : 0), -(p[0] * kz + Math.sign(p[0]) * (p[1] ? 0 : g))]);
        for (const p of R.slice().reverse()) if (p[1]) out.push([cxAt(p[0]) - p[1] * kx - g, -(p[0] * kz)]);
        return out;
      };
      const flat = (y: number) => new THREE.Matrix4().makeRotationX(-PI / 2).setPosition(0, y, 0);
      const sole = o.sole ?? M.rubber, h = o.heavy ? 0.03 : 0.018;
      t.prism(line(-1, 1, grow), h * ky, sole, flat(o.heavy ? 0.006 : 0.004), { b: 0.003, back: true });
      t.prism(line(-1, -0.05, grow - 0.002), 0.012, sole, flat(-0.004), { b: 0.001, back: true });
      if (o.heavy) for (let i = 0; i < 5; i++) for (const e of [-1, 1]) t.box(0.03, 0.022, 0.017, sole, place(cxAt(0.1 - i * 0.05) + e * 0.052 * kx, 0.012, (0.115 - i * 0.056) * kz), { b: 0.003 });
    });
    return s;
  }

  // ---- hands

  /** Gauntlet cuff over the forearm (`len` from the wrist up), with a plate on the back of the hand. */
  gloves(o: { len: number; body: Mat; edge: Mat; flare?: number; plate?: Mat; bands?: number; thick?: number; /** Only this one (1 = left, -1 = right). */ side?: 1 | -1 }) {
    const { t, m, arm } = this, x1 = m.wristX - 0.004, x0 = x1 - o.len, f = o.flare ?? 0.014, th = o.thick ?? 0.005;
    this.each(o.side, () => {
      t.on(FORE);
      const off = (v: number) => 0.005 + th * 0.4 + f * Math.pow(1 - v, 2.2);
      t.shell(arm, o.body, { h0: x0, h1: x1, na: 22, nh: 9, off: (_u, v) => off(v), th, lining: true });
      t.shell(arm, o.edge, { h0: x0 - 0.002, h1: x0 + 0.013, na: 22, nh: 3, off: (_u, v) => off(v * 0.1) + 0.003, th: 0.006, bevel: 0.0025 });
      t.shell(arm, o.edge, { h0: x1 - 0.014, h1: x1 + 0.003, na: 22, nh: 3, off: 0.0085, th: 0.006, bevel: 0.0025 });
      for (let i = 0; i < (o.bands ?? 0); i++) { const c = x0 + 0.03 + i * 0.026; t.shell(arm, o.edge, { h0: c, h1: c + 0.012, na: 22, nh: 3, off: (_u) => off((c - x0) / o.len) + 0.003, th: 0.005, bevel: 0.002 }); }
      if (o.plate) {
        t.on('hand_l');
        t.shell(arm, o.plate, { a0: -62 * DEG, a1: 50 * DEG, h0: x1 + 0.012, h1: (u) => m.wristX + (0.082 + 0.01 * Math.cos((u - 0.5) * PI)) * this.k, na: 9, nh: 5, off: 0.007, th: 0.007, bevel: 0.003 });
      }
    });
  }

  // ---- middle

  belt(mat: Mat, o: { h?: number; off?: number; y?: number; tilt?: number } = {}) {
    const h = o.h ?? 0.046, off = o.off ?? 0.011, y = o.y ?? this.beltY, k = o.tilt ?? 0;
    this.t.on(HIPS).shell(this.hips, mat, { h0: (u) => y - h / 2 + k * Math.sin(u * TAU), h1: (u) => y + h / 2 + k * Math.sin(u * TAU), na: 40, nh: 4, off, th: 0.012, bevel: 0.003 });
  }
  onBelt(a: number, off = 0.012, dy = 0, spin = 0) { return this.t.frame(this.hips, a, this.beltY + dy, off, spin); }
  pouch(a: number, w = 0.05, h = 0.058, mat: Mat = M.leather) {
    const { t } = this;
    t.on('pelvis');
    const Mx = this.onBelt(a, 0.024, -0.014);
    t.box(w, h, 0.03, mat, Mx, { b: 0.006 });
    t.box(w + 0.004, h * 0.42, 0.034, mat, Mx.clone().multiply(place(0, h * 0.3, 0.001)), { b: 0.006 });
    t.box(0.012, 0.012, 0.006, M.steel, Mx.clone().multiply(place(0, h * 0.1, 0.0185)), { b: 0.002 });
  }

  /** A cloth or plate hanging from the belt over angles a0…a1. */
  tasset(a0: number, a1: number, len: number, mat: Mat, edge: Mat | null, o: { flare?: number; tip?: number; off?: number; th?: number; stiff?: number; skew?: number; /** How many pleats, and how deep (m). */ pleats?: [number, number]; na?: number } = {}) {
    const { t, m } = this, top = this.beltY - 0.012, s = new HangSurf(this.hips, top, o.flare ?? 0.12), stiff = o.stiff ?? 0.25;
    t.on((x, y) => {
      const d = smooth(top - 0.02, m.thighY - 0.12, y) * (1 - stiff), l = smooth(-0.045, 0.045, x);
      return [['pelvis', 1 - d], ['thigh_l', d * l], ['thigh_r', d * (1 - l)]];
    });
    const low = (u: number) => top - len + (o.tip ?? 0) * Math.pow(Math.abs(u - 0.5) * 2, 1.3) + (o.skew ?? 0) * (u - 0.5);
    const na = o.na ?? 12, base = o.off ?? 0.008, pl = o.pleats, fold = (u: number, v: number) => (pl ? pl[1] * (1 - v) * (1 - v * 0.4) * (0.5 + 0.5 * Math.sin(u * pl[0] * TAU)) : 0);
    t.shell(s, mat, { a0, a1, h0: low, h1: top, na, nh: 9, off: pl ? (u, v) => base + fold(u, v) : base, ...(pl ? { shade: (u: number, v: number) => 0.72 + 0.28 * Math.sin(u * pl[0] * TAU) * (1 - v) + 0.2 * v } : {}), th: o.th ?? 0.004, lining: true, bevel: 0.0015 });
    if (edge) t.shell(s, edge, { a0, a1, h0: (u) => low(u) - 0.002, h1: (u) => low(u) + 0.016, na, nh: 3, off: pl ? (u, v) => base + 0.0025 + fold(u, 0.05 * v) : base + 0.0025, th: 0.007, bevel: 0.002 });
  }

  // ---- neck and chest

  collar(mat: Mat, edge: Mat | null, o: { h?: number; gap?: number; flare?: number; open?: number; skin?: Skin }) {
    const { t, m, neck } = this, y0 = m.neckY - 0.022, H = o.h ?? 0.05, gap = o.gap ?? 0.012, fl = o.flare ?? 0.012;
    const rx = neck.radius(PI / 2, m.neckY + 0.02), rz = (neck.radius(0, m.neckY + 0.02) + neck.radius(PI, m.neckY + 0.02)) / 2, cz = neck.centre(m.neckY + 0.02)[1];
    const s = new NeckSurf((h) => cz + 0.012 - (h - y0) * 0.25, (h) => rx + gap + fl * ((h - y0) / H) + 0.018 * smooth(y0 + 0.02, y0 - 0.02, h), (h) => rz + gap + fl * ((h - y0) / H) + 0.014 * smooth(y0 + 0.02, y0 - 0.02, h));
    t.on(o.skin ?? 'spine_03');
    const op = o.open ?? 0, top = (a: number) => y0 + H * (0.62 + 0.38 * smooth(0.2, 2.4, Math.min(a, TAU - a)));
    const at = (u: number) => op + (TAU - 2 * op) * u;
    t.shell(s, mat, { a0: op, a1: TAU - op, h0: (u) => y0 - 0.02 - 0.014 * Math.cos(at(u)), h1: (u) => top(at(u)), na: 30, nh: 6, off: 0, th: 0.006, lining: true });
    if (edge) t.shell(s, edge, { a0: op, a1: TAU - op, h0: (u) => top(at(u)) - 0.007, h1: (u) => top(at(u)) + 0.003, na: 30, nh: 3, off: 0.003, th: 0.012, bevel: 0.003 });
  }

  /** Conform a flat design (x across, y up, z out; metres) to the chest at height y0. */
  chest(y0: number, off: number) {
    const r = this.torso.radius(0, y0);
    return (p: V3): V3 => { const q: V3 = [0, 0, 0]; this.torso.pt(p[0] / r, y0 + p[1], off + p[2], q); return q; };
  }

  pauldron(mat: Mat, edge: Mat | null, o: { r?: number; len?: number; lames?: number; lift?: number; square?: number }) {
    const { t, m, arm } = this, r0 = arm.radius(0, m.shoulderX + 0.07);
    const c = arm.centre(m.shoulderX + 0.05);
    t.both(() => {
      t.on('upperarm_l');
      const n = o.lames ?? 2, len = o.len ?? 0.1;
      for (let i = n - 1; i >= 0; i--) {
        const s = new BallSurf([m.shoulderX + 0.018 + i * len * 0.42, c[0] - 0.012, c[1]], [len * (1 - i * 0.12), (r0 + 0.026 + (o.lift ?? 0)) * (o.r ?? 1) - i * 0.006, (r0 + 0.026) * (o.r ?? 1) - i * 0.004], 'y', o.square ?? 0.9);
        t.shell(s, mat, { h0: 0.02, h1: (u) => (86 + (i ? 4 : 0) - 14 * Math.abs(Math.cos(u * TAU))) * DEG, na: 26, nh: 8, off: 0, th: 0.007, lining: true, bevel: 0.003 });
        if (edge) t.shell(s, edge, { h0: (u) => (77 + (i ? 4 : 0) - 14 * Math.abs(Math.cos(u * TAU))) * DEG, h1: (u) => (88 + (i ? 4 : 0) - 14 * Math.abs(Math.cos(u * TAU))) * DEG, na: 26, nh: 3, off: 0.003, th: 0.009, bevel: 0.003 });
      }
    });
  }

  kneePads(mat: Mat, edge: Mat | null, size = 1, side?: 1 | -1) {
    const { t, m, leg } = this;
    this.each(side, () => {
      t.on({ near: /^(calf|thigh)_l$/ });
      const half = (v: number) => (58 - 26 * Math.pow(Math.abs(v - 0.5) * 2, 2)) * DEG * size;
      const f = { a0: (v: number) => 0.05 - half(v), a1: (v: number) => 0.05 + half(v), h0: m.kneeY - 0.062 * size, h1: m.kneeY + 0.072 * size };
      if (edge) t.shell(leg, edge, { ...f, na: 9, nh: 8, off: 0.008, th: 0.008, bevel: 0.003 });
      t.shell(leg, mat, { a0: (v) => 0.05 - half(v) * 0.8, a1: (v) => 0.05 + half(v) * 0.8, h0: f.h0 + 0.012, h1: f.h1 - 0.012, na: 9, nh: 8, off: (u, v) => 0.012 + 0.01 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.012, bevel: 0.004 });
    });
  }
}

const circle = (r: number, n: number, x = 0, y = 0, sy = 1, a0 = 0): [number, number][] => Array.from({ length: n }, (_, i) => [x + Math.cos(a0 + (i / n) * TAU) * r, y + Math.sin(a0 + (i / n) * TAU) * r * sy]);
/** Split long edges so an outline can bend with the body. */
const fine = (p: [number, number][], step = 0.018) => p.flatMap((a, i): [number, number][] => {
  const b = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  return Array.from({ length: n }, (_, k): [number, number] => [mix(a[0], b[0], k / n), mix(a[1], b[1], k / n)]);
});
const I = new THREE.Matrix4();


// Draft a small plate in millimetres on a curved surface. Increasing angle
// runs across the pattern, increasing height runs up the torso or down a limb.
type Pattern = [number, number][];
function panelAt(t: Tailor, field: Field, angle: number, height: number) {
  const r = Math.max(0.04, field.radius(angle, height));
  return (outline: Pattern, material: Mat, lift: number, depth = 6) => {
    const warp = ([x, y, z]: V3) => {
      const out: V3 = [0, 0, 0];
      field.pt(angle + x / r, height + y, lift / 1000 + z, out);
      return out;
    };
    t.prism(fine(outline.map(([x, y]) => [x / 1000, y / 1000]), 0.014), depth / 1000,
      material, I, { warp, b: Math.min(0.002, depth / 3000), back: true });
  };
}

// A fitted strap continues around the back of the limb. The buckle sits
// on the outside, clear of the other leg during a cross step.
function thighStrap(f: Fitting, height: number, width: number, tilt: number, strap: Mat, edge: Mat) {
  const { t, leg } = f;
  const h = (u: number) => height + tilt * Math.sin(u * TAU);
  t.on('thigh_l').shell(leg, strap, { h0: h, h1: u => h(u) + width, na: 28, nh: 4, off: 0.011, th: 0.008, bevel: 0.002 });
  const a = 0.97;
  const clasp = t.frame(leg, a, height + tilt * Math.sin(a) + width / 2, 0.013, tilt * 5);
  t.box(0.042, width + 0.008, 0.009, edge, clasp, { b: 0.002 });
  t.box(0.026, width * 0.65, 0.006, strap, clasp.clone().multiply(place(0, 0, 0.005)), { b: 0.001 });
}

// ---------------------------------------------------------------- the costumes

function ironroot(f: Fitting) {
  const { t, m, torso } = f;
  const top = m.kneeY - 0.079;
  f.boots({ top, upper: M.hide, accent: M.dark, heavy: true, cuff: 'plain', straps: [1.21, 1.72], toe: M.stone, shin: M.stone, ease: 0.012 });
  f.kneePads(M.stone, M.leather, 1.18);
  // A scorched hide belt held by three iron hoops and a split slab.
  f.belt(M.leather, { h: 0.123, off: 0.016, y: f.beltY + 0.017 });
  for (const dy of [-0.035, 0.012, 0.063]) f.belt(M.dark, { h: 0.017, off: 0.022, y: f.beltY + dy });
  t.on('pelvis').rock(f.onBelt(0, 0.028, 0.018), [0.071, 0.056, 0.026], M.stone, 3, { square: 0.9, rough: 0.12 });
  t.prism([[-0.038,0.025],[0,-0.019],[0.038,0.025],[0,-0.004]], 0.005, M.glow, f.onBelt(0,0.053,0.016), { b: 0.001 });
  t.both(() => {
    for (const a of [39, 78, 117, 156]) {
      const stud = f.onBelt(a * DEG, 0.026, 0.015);
      t.prism(circle(0.02, 6), 0.009, M.steel, stud, { b: 0.003 });
      t.prism(circle(0.011, 6), 0.005, M.dark, stud.clone().multiply(place(0,0,0.008)), { b: 0.002 });
    }
    thighStrap(f, m.kneeY + 0.11, 0.044, 0.026, M.leather, M.steel);
    const guard = panelAt(t, f.leg, 0.79, m.kneeY + 0.21);
    for (let i = 0; i < 3; i++) {
      const y = i * 56;
      guard([[-60,y-60],[8,y-92],[76,y-43],[72,y+20],[-53,y+25]], M.stone, 14+i*3, 12);
      guard([[-58,y-54],[8,y-81],[72,y-38],[12,y-69]], i === 1 ? M.trim : M.dark, 26+i*3, 3);
    }
    t.on('upperarm_l');
    for (const x of [m.elbowX - 0.09, m.elbowX - 0.048])
      t.shell(f.arm, M.leather, { h0:x, h1:x+0.028, na:22, nh:3, off:0.01, th:0.008 });
    t.on('pelvis');
  });
  f.tasset(-0.56, 0.56, 0.31, M.hide, M.leather, { off: 0.015, skew: -0.08, tip: 0.065, pleats: [3,0.01], na: 22 });
  f.tasset(-0.49, 0.46, 0.244, M.leather, M.dark, { off: 0.029, skew: 0.095, tip: 0.035 });
  // Bare torso crossed by a single band of volcanic rock.
  t.on(TORSO);
  t.strap([[-0.15, m.armY + 0.045, -0.06], [-0.135, m.armY + 0.075, 0.025],
    [-0.09, m.emblemY + 0.05, 0.16], [0.02, m.emblemY - 0.055, 0.2],
    [0.16, m.chestY - 0.095, 0.025], [0.13, m.chestY - 0.09, -0.16],
    [-0.05, m.emblemY + 0.01, -0.2], [-0.15, m.armY + 0.045, -0.06]],
    0.069, M.stone, { off: 0.009, th: 0.012, n: 36 });
  t.on('spine_03');
  for (let i = 0; i < 3; i++) {
    const y = m.emblemY + 0.038 - i * 0.03;
    t.prism([[-0.041, 0], [0, -0.02], [0.041, 0], [0.041, 0.014], [0, -0.006], [-0.041, 0.014]],
      0.009, M.glow, t.frame(torso, -0.32, y, 0.024), { b: 0.002 });
  }
  // One craggy shoulder with a glowing seam between the two layers of basalt.
  const c = f.arm.centre(m.shoulderX + 0.05), r = f.arm.radius(0, m.shoulderX + 0.07);
  t.only(-1, () => {
    t.on('upperarm_l');
    const mantle = new BallSurf([m.shoulderX + 0.035, c[0], c[1]], [0.128, r + 0.048, r + 0.051], 'y', 0.86);
    t.shell(mantle, M.stone, { h0: 0.01, h1: 1.91, na: 14, nh: 6, off: 0, th: 0.017, lining: true });
    // Broad wedges jut from one shoulder. The seams break up as the arm rolls.
    for (let i = 0; i < 7; i++) {
      const a = i * TAU / 7;
      t.rock(t.frame(mantle, a, 1.34, 0.009, i * 1.3), [0.069, 0.066, 0.029], M.stone, i + 34, { square: 0.72 });
      const base = t.frame(mantle, a, 0.71, 0.002, a).multiply(place(0, 0, 0, -PI / 2));
      const tip = i % 3 ? 0.078 : 0.128;
      t.lathe([[0.059,-0.024],[0.066,0.032],[0.047,0.056],[0,tip]], 5, M.stone, base,
        { warp: p => { p[1] += 0.12 * Math.max(0,p[0] - m.shoulderX); return p; } });
      t.rock(t.frame(mantle, a, 1.0, 0.015), [0.05, 0.011, 0.022], M.glow, 30+i);
    }
    t.on('Head');
    for (const branch of [[[42, -9], [52, -28], [47, -37], [57, -64]], [[52, -28], [64, -22], [70, -6]]]) {
      const path = branch.map(([a, h]): V3 => {
        const p: V3 = [0, 0, 0];
        f.face.pt(a * DEG, m.eyeY + h / 1000, 0.003, p);
        return p;
      });
      t.tube(path, 0.0023, M.glow, { n: 8, sides: 5 });
    }
  });
  // Counterweight for the armoured side, clipped to the shoulder strap.
  t.on('spine_03');
  const latch = t.frame(torso, -0.74, m.emblemY + 0.043, 0.026, 0.61);
  t.box(0.092,0.067,0.016,M.steel,latch,{ b:0.005 });
  t.box(0.073,0.043,0.016,M.leather,latch.clone().multiply(place(0,0,0.01)),{ b:0.004 });
  // the stone fists
  const wx = m.wristX, arm = f.arm;
  t.both((s) => {
    t.on('lowerarm_l');
    const x0 = m.elbowX + 0.06, seg = 4;
    for (let i = 0; i < seg; i++) {
      const x = mix(x0, wx - 0.02, i / (seg - 1)), ce = arm.centre(x), rr = arm.radius(0, x) + 0.022 + i * 0.009;
      for (let j = 0; j < 6; j++) {
        const a = (j / 6) * TAU + i * 0.55, off = rr * 0.86;
        t.rock(place(x, ce[0] + Math.cos(a) * off, ce[1] + Math.sin(a) * off, a, 0, 0), [0.049, 0.03 + 0.006 * ((i + j) % 2), 0.046], M.stone, i * 7 + j + s, { square: 0.7, rough: 0.28 });
      }
    }
    // A hot core shows between the basalt plates. Jagged veins cross the knuckles.
    for (let j = 0; j < 5; j++) {
      const path: V3[] = [];
      for (let i = 0; i < 8; i++) {
        const u = i / 7, x = mix(x0, wx, u), ce = arm.centre(x);
        const a = TAU * j / 5 + u * 0.55 + (i % 2) * 0.22;
        const r = (arm.radius(0, x) + 0.022 + u * 0.027) * 0.86 + 0.028;
        path.push([x, ce[0] + Math.cos(a) * r, ce[1] + Math.sin(a) * r]);
      }
      t.tube(path, 0.004, M.glow, { n: 14, sides: 5 });
    }
    t.lathe([[0.061, -0.105], [0.073, 0.1]], 10, M.glow, place((x0 + wx) / 2, arm.centre(wx - 0.1)[0], arm.centre(wx - 0.1)[1], 0, 0, -PI / 2));
    t.on('hand_l');
    // a slab for the palm, boulders for the knuckles, and a stone on every finger bone, so that the hand can open and close
    const at = (n: string) => f.scan.src.bone(n), mid = at('middle_01_l'), hy = m.armY - 0.014, hz = at('hand_l')[2];
    t.rock(place(mix(wx, mid[0], 0.46), hy, hz + 0.001), [0.058, 0.03, 0.05], M.stone, 40 + s, { square: 0.75, rough: 0.14 });
    t.rock(place(wx + 0.012, hy, hz), [0.03, 0.037, 0.042], M.stone, 44 + s, { square: 0.7, rough: 0.16 });
    ['index', 'middle', 'ring', 'pinky', 'thumb'].forEach((n, k) => {
      const th = k === 4;
      for (let q = 1; q <= 3; q++) {
        const a = at(`${n}_0${q}_l`), b = at(q < 3 ? `${n}_0${q + 1}_l` : `${n}_04_leaf_l`);
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz), w = (th ? 0.0185 : k === 3 ? 0.0145 : 0.0158) - q * 0.0008;
        const X = new THREE.Vector3(dx, dy, dz).normalize(), Z = new THREE.Vector3(0, 1, 0).cross(X).negate().normalize(), Y = Z.clone().cross(X);
        t.on(th && q === 1 ? 'thumb_01_l' : `${n}_0${q}_l`);
        t.rock(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a[0] + dx * 0.54, a[1] + dy * 0.54, a[2] + dz * 0.54), [L * 0.54, w * 1.08, w], M.stone, 60 + k * 5 + q + s, { square: 0.78, rough: 0.16 });
      }
      if (!th) { const a = at(`${n}_01_l`); t.on('hand_l').rock(place(a[0] - 0.004, a[1] + 0.004, a[2]), [0.021, 0.0225, 0.0168], M.stone, 50 + k + s, { square: 0.72, rough: 0.2 }); }
    });
  });
  f.cuffX = m.elbowX + 0.1; f.hideHands = true;
}

function zephyra(f: Fitting) {
  const { t, m } = f;
  f.boots({ top: m.kneeY - 0.075, upper: M.hide, accent: M.plate, cuff: 'point',
    toe: M.dark, shin: M.plate, ease: 0.005, flare: 0.005 });
  f.kneePads(M.plate2, M.steel, 0.76);
  f.gloves({ len: 0.16, body: M.plate2, edge: M.plate, flare: 0.005, plate: M.plate });
  // The scarf colour returns in the knot and a short asymmetric sash.
  f.belt(M.hide, { h: 0.088, off: 0.011, y: f.beltY + 0.018 });
  f.belt(M.clothTrim, { h: 0.036, off: 0.016, tilt: 0.034, y: f.beltY + 0.014 });
  f.belt(M.plate2, { h: 0.022, off: 0.02, tilt: -0.023, y: f.beltY + 0.026 });
  f.tasset(0.4,1.22,0.32,M.clothTrim,M.steel,{ off:0.015, tip:0.07, skew:0.12, pleats:[3,0.009], na:22 });
  t.on('pelvis').prism(circle(0.038, 4, 0, 0, 0.82), 0.012, M.steel, f.onBelt(0.58, 0.022, 0.028), { b: 0.003 });
  t.prism(circle(0.025, 4, 0, 0, 0.82), 0.008, M.plate2, f.onBelt(0.58, 0.033, 0.028), { b: 0.002 });
  t.both(() => {
    t.on(TORSO);
    const vest = panelAt(t, f.torso, 0, m.chestY);
    vest([[9,-199],[48,-252],[158,-176],[155,56],[105,10],[69,-56]], M.hide, 5);
    vest([[17,-189],[106,-37],[143,-13],[82,-102]], M.plate, 11, 4);
    vest([[24,-215],[90,-128],[148,-96],[78,-157]], M.plate, 11, 4);
    thighStrap(f, m.kneeY + 0.165, 0.027, 0.043, M.hide, M.steel);
    const feather = panelAt(t, f.leg, 0.34, m.kneeY + 0.16);
    feather([[-52,-35],[-26,-102],[63,27],[101,133],[58,119]], M.plate2, 9);
    feather([[-22,-70],[54,64],[84,102],[44,26]], M.plate, 15, 4);
    t.on('upperarm_l');
    for (const x of [m.elbowX - 0.058,m.elbowX - 0.036])
      t.shell(f.arm, M.hide, { h0:x, h1:x+0.014, na:20, nh:3, off:0.007, th:0.006 });
  });
  // Bronze shells, split down the outside to let the sword arm turn freely.
  const bronze: Mat = { ...M.steel, rough:0.32, metal:0.71 };
  f.pauldron(bronze, M.plate2, { lames: 2, len: 0.095, r: 0.98 });
  t.both(() => {
    t.on('lowerarm_l');
    const cuff = panelAt(t, f.arm, 0.32, m.wristX - 0.088);
    cuff([[-48,-58],[0,-104],[47,-62],[41,63],[0,79],[-46,61]], bronze, 14, 8);
    cuff([[-32,-45],[0,-81],[31,-52],[0,44]], M.plate2, 22, 4);
    cuff([[-21,-41],[0,-71],[19,-41],[0,14]], bronze, 26, 3);
    f.tasset(1.21,2.67,0.218,M.plate2,bronze,{ off:0.017,tip:0.06, skew:-0.096, stiff:0.16 });
  });
  // Feathers sweep from the sternum all the way out to the wing tips.
  t.both(() => {
    t.on('spine_03');
    for (let i = 0; i < 3; i++) {
      const x = 0.157 - i * 0.018;
      const wing = fine([[0, -0.044], [0.053, 0.004], [x, 0.057], [0.068, 0.042], [0, -0.003]]);
      t.prism(wing, 0.008, i === 1 ? M.plate : M.plate2, I,
        { warp: f.chest(m.emblemY + 0.02 - i * 0.037, 0.011 - i * 0.003), b: 0.002 });
    }
    const [y, z] = f.arm.centre(m.shoulderX + 0.04);
    const top = y + f.arm.radius(0, m.shoulderX + 0.04);
    t.on('upperarm_l');
    for (let i = 0; i < 2; i++) {
      const root = place(m.shoulderX + 0.049 + 0.029 * i, top + 0.007 - 0.012 * i, z, 0, 1.24, -0.13);
      t.prism([[-0.048, -0.011], [0.028, -0.022], [0.108 - 0.022 * i, 0.048], [0.014, 0.027]],
        0.012, i ? M.plate2 : M.plate, root, { b: 0.003, back: true });
    }
  });
  // the scarf, wound twice
  t.on({ near: /^(neck_01|spine_03|clavicle_.)$/ });
  { const n0 = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
    for (const [y, r, w, tilt] of [[m.neckY - 0.012, 0.034, 0.024, 0.03], [m.neckY + 0.018, 0.022, 0.021, -0.012]] as const) {
      const S = { pt: (a: number, h: number, off: number, o: V3) => { const c = Math.cos(h), q = n0 + r + (w + off) * c + 0.0035 * Math.sin(a * 5 + h * 3); o[0] = Math.sin(a) * q; o[1] = y - tilt * Math.cos(a) + (w * 1.05 + off) * Math.sin(h); o[2] = cz + 0.006 + Math.cos(a) * q; } };
      t.shell(S, M.clothTrim, { h0: -PI * 0.95, h1: PI * 0.95, na: 28, nh: 9, off: 0, th: 0.001, bevel: 0, shade: (_u, v) => 0.7 + 0.3 * Math.sin(v * PI) });
    } }
  // The soft cowl rises across the mouth, with pale stitched piping.
  t.on('Head');
  const veil = (u: number) => m.eyeY - 0.033 - Math.abs(2*u - 1) * 0.017;
  t.shell(f.face, M.hide, { a0:-1.53, a1:1.53, h0:m.chinY-0.005, h1:veil,
    na:26, nh:8, off:(u,v) => 0.009 + 0.011 * Math.sin(PI*u) + 0.0025 * Math.cos(v*15), th:0.009, lining:true });
  t.shell(f.face, M.plate, { a0:-1.53, a1:1.53, h0:u => veil(u)-0.005, h1:veil,
    na:26, nh:3, off:u => 0.012 + 0.011 * Math.sin(PI*u), th:0.005 });
  // twin sheaths crossed at the small of the back
  t.both(() => {
    t.on('pelvis');
    const B = f.onBelt(PI, 0.03, 0.012, 0.95);
    t.lathe([[0.004, -0.17], [0.014, -0.15], [0.02, -0.02], [0.022, 0.06]], 10, M.leather, B, { sz: 0.45 });
    t.lathe([[0.024, 0.052], [0.0245, 0.07]], 10, M.trim, B, { sz: 0.5 });
    t.lathe([[0.0165, -0.145], [0.012, -0.176]], 10, M.trim, B, { sz: 0.5 });
  });
  // mask: a thin shell swept back past the temples
  t.on('Head');
  t.both(() => {
    const temple = t.frame(f.face, 56 * DEG, m.eyeY, 0.004);
    t.prism([[-0.009, -0.01], [0.033, 0.001], [0.092, 0.055], [-0.005, 0.026]],
      0.008, M.plate, temple, { b: 0.002, back: true });
    t.prism([[0, 0], [0.033, 0.006], [0.075, 0.044], [0.014, 0.016]],
      0.003, M.plate2, temple.clone().multiply(place(0, 0, 0.007)), { b: 0.001 });
  });
  const r = f.face.radius(0, m.eyeY), ey = 0.032 * f.k;
  const mask = (p: V3): V3 => { const q: V3 = [0, 0, 0]; f.face.pt(p[0] / r, m.eyeY + p[1], p[2], q); return q; };
  t.prism(fine([[0, 0.012], [0.022, 0.02], [0.055, 0.026], [0.098, 0.044], [0.08, 0.002], [0.052, -0.021], [0.022, -0.017], [0, -0.004], [-0.022, -0.017], [-0.052, -0.021], [-0.08, 0.002], [-0.098, 0.044], [-0.055, 0.026], [-0.022, 0.02]], 0.012), 0.005, M.plate, I, { warp: (p) => mask([p[0], p[1], p[2] + 0.001]), b: 0.0015, holes: [circle(0.0165, 12, ey, 0.001, 0.62), circle(0.0165, 12, -ey, 0.001, 0.62)] });
}

function helia(f: Fitting) {
  const { t, m, torso } = f;
  f.boots({ top: m.kneeY - 0.074, upper: M.plate, accent: M.trim, cuff: 'point', toe: M.trim, shin: M.trim, ease: 0.007, flare: 0.006 });
  f.gloves({ len: 0.19, body: M.plate, edge: M.trim, plate: M.trim, flare: 0.009 });
  f.kneePads(M.trim, M.plate, 0.9);
  const garnet: Mat = { ...M.plate, shade: 0.48, rough: 0.31 };
  f.pauldron(garnet, M.trim, { lames: 2, len: 0.085, r: 0.96 });
  t.both(() => {
    t.on('upperarm_l').shell(f.arm, M.trim, { h0: m.shoulderX + 0.13, h1: m.shoulderX + 0.15, na: 22, nh: 3, off: 0.007, th: 0.008, bevel: 0.003 });
    t.on('lowerarm_l');
    const bracer = panelAt(t, f.arm, 0.22, m.wristX - 0.105);
    bracer([[-32,-69],[0,-111],[32,-69],[24,42],[0,74],[-24,42]], M.trim, 18);
    bracer([[-16,-48],[0,-91],[16,-48],[0,48]], garnet, 24, 4);
    t.on(TORSO);
    const cuirass = panelAt(t, torso, 0, m.chestY);
    cuirass([[0,-196],[43,-239],[165,-164],[184,32],[100,2],[0,-58]], garnet, 6, 10);
    for (const y of [-52,-112,-172]) {
      cuirass([[0,y-54],[145,y+30],[125,y-33],[0,y-80]], M.plate, 16, 7);
      cuirass([[0,y-53],[145,y+31],[130,y+12],[0,y-64]], M.trim, 23, 3);
    }
    t.on('thigh_l');
    const greave = panelAt(t, f.leg, 0.21, m.kneeY + 0.16);
    greave([[-62,32],[-28,-101],[52,-18],[87,116],[34,158]], garnet, 6);
    greave([[-38,-5],[-27,-82],[54,51],[64,104],[-19,-27]], M.trim, 12, 4);
    f.tasset(0.68, 2.66, 0.25, garnet, M.trim, { off:0.016, skew:-0.16, tip:0.073, stiff:0.14 });
    f.tasset(0.54, 2.55, 0.165, M.plate, M.trim, { off:0.03, skew:-0.12, tip:0.055, stiff:0.14 });
  });
  // a broad belt that dips to a point
  f.belt(M.hide, { h: 0.05, off: 0.01 });
  t.on(HIPS);
  t.shell(f.hips, M.trim, { h0: (u) => f.beltY - 0.03 - 0.03 * Math.pow(Math.max(0, Math.cos(u * TAU)), 6), h1: (u) => f.beltY - 0.012 - 0.018 * Math.pow(Math.max(0, Math.cos(u * TAU)), 6), na: 48, nh: 3, off: 0.0145, th: 0.008, bevel: 0.003 });
  t.shell(f.hips, M.trim, { h0: f.beltY + 0.018, h1: f.beltY + 0.028, na: 44, nh: 3, off: 0.0135, th: 0.008, bevel: 0.003 });
  t.on('pelvis').lathe([[0.03, 0], [0.03, 0.007], [0.024, 0.012], [0, 0.012]], 24, M.trim, f.onBelt(0, 0.012, 0).multiply(place(0, 0, 0, PI / 2)));
  t.lathe([[0.016, 0.01], [0.012, 0.017], [0, 0.018]], 18, M.glow, f.onBelt(0, 0.012, 0).multiply(place(0, 0, 0, PI / 2)));
  // the sunrise collar: a yoke cut into long rays that lies over chest and shoulders
  t.on(TORSO);
  const ray = (u: number, n: number) => Math.abs(((u * n + 0.5) % 1) - 0.5) * 2;
  const yT = m.neckY - 0.035;
  t.shell(torso, M.hide, { h0: (u) => yT - 0.07 - 0.02 * Math.cos(u * TAU), h1: yT, na: 48, nh: 6, off: 0.009, th: 0.006 });
  t.shell(torso, M.trim, { h0: (u) => yT - 0.034 - (0.034 + 0.03 * Math.max(0, Math.cos(u * TAU))) * (1 - ray(u, 16)), h1: yT + 0.002, na: 96, nh: 5, off: 0.0125, th: 0.006, bevel: 0.002 });
  // Alternating rays sit behind a raised, concentric sun disc.
  t.on('spine_03');
  const chest = f.chest(m.emblemY, 0.021);
  for (let i = 0; i < 16; i++) {
    const a = TAU * i / 16, rayPoint = (r: number, w: number): [number, number] =>
      [Math.cos(a) * r - Math.sin(a) * w, Math.sin(a) * r + Math.cos(a) * w];
    t.prism(fine([rayPoint(0.05, -0.011), rayPoint(i % 2 ? 0.085 : 0.113, 0), rayPoint(0.05, 0.011)]),
      0.007, M.trim, I, { warp: chest, b: 0.002 });
  }
  t.prism(circle(0.06, 32), 0.013, M.trim, I, { warp: chest, b: 0.004 });
  t.prism(circle(0.047, 32), 0.007, M.trimGlow, I, { warp: f.chest(m.emblemY, 0.033), b: 0.002 });
  t.prism(circle(0.026, 8), 0.009, garnet, I, { warp:f.chest(m.emblemY,0.04), b:0.003 });
  t.prism(circle(0.016, 4, 0, 0, 1.3), 0.007, M.glow, I, { warp:f.chest(m.emblemY,0.049), b:0.002 });
  f.collar(garnet, M.trim, { h: 0.05, gap: 0.013, flare: 0.016, open: 34 * DEG });
  // Each spike sits on the curved diadem, with the tallest above the brow.
  t.on('Head');
  const brow = (u: number) => m.eyeY + 0.027 + 0.014 * Math.sin(u * PI);
  t.shell(f.face, M.trim, { a0: -105 * DEG, a1: 105 * DEG, h0: brow, h1: u => brow(u) + 0.016,
    na: 32, nh: 4, off: 0.009, th: 0.009, bevel: 0.002 });
  for (let i = -3; i <= 3; i++) {
    const mount = t.frame(f.face, i * 26 * DEG, brow(0.5 + i * 26 / 210), 0.017 + Math.abs(i) * 0.007, -i * 0.21);
    t.prism([[-0.018, 0.011], [0, -0.011], [0.018, 0.011], [0, i === 0 ? 0.101 : 0.092 - Math.abs(i) * 0.008]],
      0.009, M.trim, mount, { b: 0.003, back: true });
    if (!i) t.prism(circle(0.012, 4, 0, 0.011, 1.65), 0.006, M.glow,
      mount.clone().multiply(place(0, 0, 0.008)), { b: 0.002 });
  }
}

function foldwalker(f0: Fitting) {
  const f = f0, coat: Mat = { ...M.cloth, shade: 1.7 }, dim: Mat = { ...M.cloth2, shade: 2.0 };
  const { t, m, torso } = f;
  f.boots({ top: mix(m.ankleY, m.kneeY, 0.64), upper: M.hide, accent: M.leather, cuff: 'fold', straps: [1.2, 1.45], ease: 0.008 });
  f.kneePads(M.plate2, null, 0.85);
  f.gloves({ len: 0.16, body: M.hide, edge: M.leather, flare: 0.008, bands: 3, plate: M.plate2 });
  f.belt(M.leather, { h: 0.044, off: 0.011 });
  t.on('pelvis').box(0.05, 0.05, 0.012, M.steel, f.onBelt(0, 0.015, 0, PI / 4), { b: 0.003 });
  t.box(0.024, 0.024, 0.008, M.trimGlow, f.onBelt(0, 0.022, 0, PI / 4), { b: 0.002 });
  // The lining flashes through the split over the leading leg.
  f.belt(dim, { h:0.095, off:0.009, y:f.beltY+0.019 });
  f.belt(M.steel, { h:0.008, off:0.016, tilt:0.026, y:f.beltY+0.032 });
  t.both(() => {
    f.tasset(0.51, 3.08, 0.49, dim, M.steel, { flare:0.14, off:0.015, skew:-0.19, tip:0.11, pleats:[4,0.012], na:26, stiff:0.14 });
    f.tasset(0.33, 2.86, 0.34, coat, M.plate2, { flare:0.17, off:0.032, skew:0.18, tip:0.13, stiff:0.13 });
    f.tasset(0.27, 0.48, 0.39, M.steel, M.trimGlow, { flare:0.17, off:0.038, skew:-0.04, tip:0.065, stiff:0.14 });
    t.on('lowerarm_l');
    const bracer = panelAt(t, f.arm, 0.48, m.wristX - 0.095);
    bracer([[-44,23],[-37,-43],[0,-106],[44,-32],[36,38],[0,80]], M.steel, 19);
    bracer([[-35,21],[-30,-42],[0,-89],[34,-31],[28,37],[0,69]], M.plate2, 25);
    bracer([[-14,0],[0,-68],[12,-4],[0,48]], M.glow, 31, 3);
    thighStrap(f, m.kneeY+0.1, 0.022, 0.019, M.hide, M.steel);
  });
  // Portal segments rotate around an inset of midnight cloth.
  t.on(TORSO);
  t.shell(torso, coat, { h0: f.beltY + 0.012, h1: m.armY - 0.05, na: 44, nh: 13, off: 0.006, th: 0.005 });
  const chest = f.chest(m.emblemY, 0.014);
  t.on('spine_03');
  for (let i = 0; i < 8; i++) {
    const at = (u: number, r: number): [number, number] => {
      const a = TAU * (i + u) / 8;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    const arc = [at(0, 0.058), at(0.42, 0.058), at(0.85, 0.058), at(0.92, 0.076),
      at(0.54, 0.077), at(0.32, i % 2 ? 0.086 : 0.105), at(0.34, 0.076), at(0.08, 0.076)];
    t.prism(arc, 0.008, M.glow, I, { warp: chest, b: 0.002 });
  }
  t.prism(circle(0.052, 32), 0.005, M.steel, I, { warp: chest, b: 0.001, holes: [circle(0.048, 32)] });
  t.both(() => {
    t.on(TORSO);
    const fold = panelAt(t, torso, 0, m.chestY);
    fold([[8,-202],[112,-252],[167,-85],[164,75],[95,31]], M.plate2, 11, 8);
    fold([[12,-193],[107,17],[162,78],[108,-11]], M.steel, 20, 4);
    fold([[28,-207],[124,-55],[158,-39],[118,-80]], M.trimGlow, 20, 3);
    fold([[61,-224],[145,-101],[155,-117],[108,-204]], M.plate, 21, 5);
  });
  // angular shoulder plates, three thin leaves each
  f.pauldron(M.plate2, M.steel, { lames: 3, len: 0.092, r: 0.96, square: 0.72 });
  // Flanged pauldrons rise around the hood. Their roots overlap the cloak.
  t.both(() => {
    t.on('upperarm_l');
    const [cy,cz] = f.arm.centre(m.shoulderX+0.045);
    const outer = cy + f.arm.radius(0,m.shoulderX+0.045);
    for (let i=0; i<3; i++) {
      const blade = place(m.shoulderX-0.01+i*0.041,outer+0.009-i*0.01,cz,0,PI/2,-0.11);
      t.prism([[-0.088,-0.02],[-0.064,0.024],[0.046,0.111-i*0.018],[0.1,0.044],[0.089,-0.037]],
        0.03,M.steel,blade,{ b:0.007,back:true });
      t.prism([[-0.067,-0.016],[-0.048,0.018],[0.043,0.09-i*0.018],[0.082,0.032],[0.078,-0.023]],
        0.007,M.plate2,blade.clone().multiply(place(0,0,0.029)),{ b:0.002 });
    }
  });
  // mantle and close hood, creased down the middle like folded paper
  t.on({ near: /^(spine_03|neck_01|clavicle_.)$/ });
  const nr = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
  const mantle = new NeckSurf((h) => cz + 0.004 + 0.04 * smooth(m.neckY, m.armY, h), (h) => nr + 0.03 + 0.105 * Math.pow(smooth(m.neckY + 0.06, m.armY - 0.03, h), 1.2), (h) => nr + 0.032 + 0.07 * Math.pow(smooth(m.neckY + 0.06, m.armY - 0.03, h), 1.1));
  t.shell(mantle, dim, { h0: (u) => m.armY + 0.012 - 0.055 * Math.pow(Math.abs(Math.cos(u * TAU)), 2), h1: m.neckY + 0.05, na: 36, nh: 8, off: 0.004, th: 0.006, lining: true, warp: (p) => { p[1] += 0.006 * Math.sin(Math.atan2(p[0], p[2]) * 9); } });
  t.on('Head');
  const [hx, hy, hz] = f.headR;
  const hood = new BallSurf([0, f.headC[1] - 0.012, f.headC[2] - 0.012], [hx + 0.02, hy + 0.028, hz + 0.024], 'z', 0.94);
  const crease = (p: V3) => { const k = Math.max(0, 1 - Math.abs(p[0]) / (hx + 0.02)); const bz = smooth(-0.01, -0.12, p[2] - f.headC[2]), up = smooth(f.headC[1] - 0.12, f.headC[1] + 0.02, p[1]); if (p[1] > f.headC[1]) p[1] += 0.016 * k; p[2] -= (0.05 * k * up + 0.012) * bz; p[1] -= 0.035 * bz * up; const fold = 0.004 * Math.sin((p[1] - 0.6 * p[2]) * 62) * bz; p[0] += Math.sign(p[0]) * fold; p[2] -= fold; if (p[1] < f.headC[1] - 0.03) p[0] *= 1 - 0.1 * smooth(f.headC[1] - 0.03, f.headC[1] - 0.13, p[1]); };
  t.shell(hood, dim, { a0: -146 * DEG, a1: 146 * DEG, h0: (u) => (56 - 8 * Math.pow(Math.abs(u - 0.5) * 2, 2)) * DEG, h1: 178 * DEG, na: 30, nh: 14, off: 0, th: 0.007, lining: { ...M.dark, metal: 0, rough: 0.9 }, warp: crease });
  t.shell(hood, coat, { a0: -146 * DEG, a1: 146 * DEG, h0: (u) => (54.5 - 8 * Math.pow(Math.abs(u - 0.5) * 2, 2)) * DEG, h1: (u) => (64 - 8 * Math.pow(Math.abs(u - 0.5) * 2, 2)) * DEG, na: 30, nh: 3, off: 0.004, th: 0.013, bevel: 0.004, warp: crease });
  const rim = (u: number) => (56 - 8 * (2 * u - 1) ** 2) * DEG;
  t.shell(hood, M.steel, { a0: -146 * DEG, a1: 146 * DEG, h0: rim, h1: u => rim(u) + 0.032,
    na: 36, nh: 3, off: 0.009, th: 0.005, bevel: 0.001, warp: crease });
  t.shell(f.face, M.plate2, { a0: -88 * DEG, a1: 88 * DEG, h0: u => m.chinY + 0.024 * Math.abs(2 * u - 1),
    h1: u => m.eyeY - 0.022 + 0.018 * Math.abs(2 * u - 1), na: 10, nh: 5,
    off: u => 0.009 + 0.012 * (1 - Math.abs(2 * u - 1)), th: 0.009, bevel: 0.003 });
  t.both(() => {
    const jaw = panelAt(t, f.face, 0, m.eyeY);
    jaw([[1,-44],[73,-18],[39,-59],[8,-99]], M.plate, 21, 4);
    jaw([[3,-52],[58,-34],[18,-61],[6,-96]], M.steel, 25, 2);
    jaw([[4,15],[37,31],[77,32],[26,21]], M.steel, 5, 4);
  });
  // lenses: narrow slanted leaves of light in dark frames
  const r = f.face.radius(0, m.eyeY);
  t.both(() => {
    const at = (z: number) => (p: V3): V3 => { const q: V3 = [0, 0, 0]; f.face.pt((p[0] + 0.036) / r, m.eyeY + p[1], p[2] + z, q); return q; };
    t.prism([[-0.024, -0.006], [-0.004, -0.013], [0.022, -0.004], [0.034, 0.014], [0.006, 0.012], [-0.022, 0.003]], 0.006, M.dark, I, { warp: at(0), b: 0.002 });
    t.prism([[-0.018, -0.004], [-0.003, -0.009], [0.018, -0.002], [0.027, 0.01], [0.006, 0.008], [-0.016, 0.001]], 0.004, M.glow, I, { warp: at(0.005), b: 0.0015 });
  });
}

function tessel(f: Fitting) {
  const { t, m, torso } = f;
  f.boots({ top: mix(m.ankleY, m.kneeY, 0.76), upper: M.plate2, accent: M.trimGlow, cuff: 'point', toe: M.plate, ease: 0.007 });
  f.kneePads(M.plate, M.plate2, 0.9);
  f.gloves({ len: 0.16, body: M.plate2, edge: M.trim, flare: 0.008, plate: M.plate, thick: 0.007 });
  f.belt(M.plate2, { h: 0.04, off: 0.011 });
  t.on('pelvis').prism(circle(0.034, 6, 0, 0, 1, PI / 6), 0.014, M.steel, f.onBelt(0, 0.008), { b: 0.004 });
  t.prism(circle(0.019, 6, 0, 0, 1, PI / 6), 0.005, M.trimGlow, f.onBelt(0, 0.021), { b: 0.0015 });
  // Spare hard-light cells locked into a double belt and a thigh rack.
  f.belt(M.dark, { h:0.063, off:0.012, y:f.beltY+0.058 });
  t.both(() => {
    for (const a of [0.46,0.81,1.17,1.52,2.2,2.55]) {
      const cell = f.onBelt(a,0.018,0.051);
      t.on('pelvis').box(0.038,0.068,0.024,M.plate2,cell,{ b:0.006 });
      t.box(0.023,0.011,0.006,M.trimGlow,cell.clone().multiply(place(0,0.014,0.012)),{ b:0.002 });
    }
    thighStrap(f,m.kneeY+0.105,0.034,0.004,M.dark,M.steel);
    thighStrap(f,m.kneeY+0.244,0.026,-0.02,M.dark,M.steel);
    const plate = panelAt(t, f.leg, 0.69, m.kneeY + 0.18);
    plate([[-62,-44],[-21,-109],[62,-68],[88,70],[24,121],[-60,95]], M.plate2, 13, 11);
    for (let i=0;i<3;i++) {
      const y = i*54-60;
      plate(circle(31,6, i*10,y,1,0),M.plate,24,8);
      plate(circle(19,6, i*10,y,1,0),i===1 ? M.glow : M.dark,32,4);
    }
    t.on('upperarm_l').shell(f.arm, M.plate2, { h0:m.shoulderX+0.06, h1:m.elbowX-0.039,
      na:22, nh:7, off:0.009, th:0.007, bevel:0.003 });
    t.on('lowerarm_l');
    const sleeve = panelAt(t,f.arm,0.74,m.wristX-0.097);
    for(let i=0;i<3;i++) sleeve(circle(32,6,0,i*53-54,1), i===1 ? M.plate : M.plate2,19,7);
  });
  // Interlocking plates follow the ribcage and flex with the spine.
  t.on(TORSO);
  for (let row = 0; row < 5; row++) {
    const y = m.emblemY + 0.055 - row * 0.063;
    if (y < f.beltY + 0.056) break;
    const count = row % 2 ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 0.073;
      const tile = (r: number) => circle(r, 6, x, 0, 1, PI / 6);
      t.prism(tile(0.041), 0.012, row < 2 ? M.plate : M.plate2, I, { warp: f.chest(y, 0.006), b: 0.004 });
      if (row === 0 || row === 1 && Math.abs(x) < 0.05)
        t.prism(tile(0.034), 0.003, M.trimGlow, I, { warp: f.chest(y, 0.018), b: 0.001, holes: [tile(0.031)] });
    }
  }
  f.collar(M.plate, M.steel, { h: 0.066, gap: 0.013, flare: 0.011, open: 18 * DEG });
  // hexagonal tiles riding on the shoulders
  const c = f.arm.centre(m.shoulderX + 0.05), r = f.arm.radius(0, m.shoulderX + 0.07);
  f.pauldron(M.plate, M.steel, { lames: 2, len: 0.095, r: 0.96, square: 0.76 });
  t.both(() => {
    t.on('upperarm_l');
    const hex = (x: number, z: number, s: number, tilt: number, tz: number) => { const F = place(m.shoulderX + x, c[0] + r + 0.022 - 6 * z * z, c[1] + z, -PI / 2 + tz, 0, 0).premultiply(new THREE.Matrix4()); F.multiply(new THREE.Matrix4().makeRotationY(tilt)); t.prism(circle(s, 6), 0.01, M.plate2, F, { b: 0.003, back: true }); t.prism(circle(s * 0.62, 6), 0.003, M.trimGlow, F.clone().multiply(place(0, 0, 0.0095)), { b: 0.001, holes: [circle(s * 0.46, 6)] }); };
    hex(0.01, 0, 0.037, -0.25, 0); hex(0.068, 0.034, 0.032, 0.25, 0.4); hex(0.068, -0.034, 0.032, 0.25, -0.4);
  });
  // A deep, fabric-lined hood over a sealed graphite skullcap.
  const [hx, hy, hz] = f.headR;
  const hood = new BallSurf([0, f.headC[1], f.headC[2] - 0.016], [hx + 0.035, hy + 0.041, hz + 0.044], 'z', 0.93);
  t.on('Head');
  const rim = (u: number) => 0.86 + 0.22 * Math.cos(2 * PI * u);
  t.shell(hood, M.cloth2, { h0: rim, h1: PI - 0.01, off: 0, na: 32, nh: 20, th: 0.012, lining: true });
  t.shell(hood, M.cloth, { h0: rim, h1: u => rim(u) + 0.095, na: 34, nh: 3, th: 0.007, off: 0.006 });
  const shell = new BallSurf(f.headC, [hx + 0.008, hy + 0.012, hz + 0.014], 'y', 0.94);
  t.shell(shell, M.dark, { h0: 0.005, h1: PI - 0.005, off: 0, na: 30, nh: 18, th: 0.003 });
  f.hideHead = true;
  const centre = Math.acos(clamp((m.eyeY - f.headC[1]) / (hy + 0.012), -1, 1));
  const edge = (u: number) => centre + 0.04 - 0.24 * Math.abs(2 * u - 1);
  t.shell(shell, M.glow, { a0: -1.31, a1: 1.31, h0: u => edge(u) - 0.065, h1: u => edge(u) + 0.063,
    off: 0.012, th: 0.004, na: 26, nh: 4 });
  // visor: a glowing wrap-around band in a dark frame, hinged at the temples
  t.on('Head');
  const vis = new NeckSurf(() => f.headC[2] + 0.002, () => f.headR[0] + 0.008, () => m.eyeZ - f.headC[2] + 0.03);
  const brow = (u: number) => m.eyeY - 0.009 + 0.024 * Math.abs(2*u-1);
  t.shell(vis, M.plate2, { a0:-1.53, a1:1.53, h0:u => brow(u)-0.026, h1:u => brow(u)+0.035,
    na:16, nh:5, off:0.005, th:0.012, bevel:0.003, lining:true });
  t.shell(vis, M.glow, { a0:-1.45, a1:1.45, h0:u => brow(u)-0.012, h1:u => brow(u)+0.018,
    na:18, nh:4, off:0.009, th:0.006, bevel:0.002 });
  t.shell(vis, M.steel, { a0:-1.5, a1:1.5, h0:u => brow(u)+0.025, h1:u => brow(u)+0.032,
    na:16, nh:3, off:0.009, th:0.005, bevel:0.001 });
  t.both(() => {
    const hinge = place(f.headR[0], m.eyeY+0.002, f.headC[2], 0, PI/2);
    t.prism(circle(0.034,6),0.018,M.plate,hinge,{ b:0.004 });
    t.prism(circle(0.02,6),0.004,M.trimGlow,hinge.clone().multiply(place(0,0,0.018)),{ b:0.001,holes:[circle(0.013,6)] });
  });
  // Graphite filter mask split into six angular facets under the visor.
  t.shell(f.face, M.plate2, { a0:-1.58, a1:1.58, h0:u=>m.chinY+0.036*Math.abs(2*u-1),
    h1:u=>m.eyeY-0.025+0.011*Math.cos(2*PI*u), na:14, nh:6,
    off:u=>0.009+0.014*(1-Math.abs(2*u-1)), th:0.009, bevel:0.002, lining:true });
  t.both(() => {
    const respirator = panelAt(t,f.face,0,m.eyeY);
    respirator([[3,-46],[70,-28],[47,-79],[5,-108]],M.dark,21,6);
    for(let i=0;i<3;i++) {
      const y = -52-i*11;
      respirator([[12,y],[49-i*5,y+11],[40-i*5,y+3],[12,y-4]],i===0?M.trimGlow:M.plate,27,2);
    }
  });
  // right hip: the cable spool; its line runs up the back and along the arm to the wrist launcher
  t.only(-1, () => {
    t.on('pelvis');
    const S = f.onBelt(96 * DEG, 0.012, -0.03).multiply(place(0, 0, 0, PI / 2));
    t.lathe([[0.03, 0], [0.056, 0.002], [0.058, 0.007], [0.054, 0.011], [0.034, 0.012]], 20, M.steel, S);
    t.lathe([[0.034, 0.012], [0.041, 0.016], [0.041, 0.034], [0.034, 0.038]], 20, M.trimGlow, S, { soft: true });
    t.lathe([[0.034, 0.038], [0.054, 0.039], [0.058, 0.043], [0.055, 0.048], [0.03, 0.05], [0.026, 0.056], [0, 0.056]], 20, M.steel, S);
    t.on({ near: /^(pelvis|spine_0\d|clavicle_l|upperarm_l|lowerarm_l)$/ });
    const q: V3[] = [];
    const add = (s: Surf, a: number, h: number) => { const p: V3 = [0, 0, 0]; s.pt(a, h, 0.013, p); q.push(p); };
    add(f.hips, 112 * DEG, f.beltY - 0.01); add(torso, 128 * DEG, m.chestY - 0.13); add(torso, 138 * DEG, m.chestY - 0.02); add(torso, 132 * DEG, m.armY - 0.06);
    for (const x of [0.06, 0.12, 0.18]) add(f.arm, -84 * DEG, m.shoulderX + x);
    add(f.arm, -60 * DEG, m.elbowX + 0.04); add(f.arm, -20 * DEG, m.elbowX + 0.1);
    t.tube(q, 0.0055, M.trimGlow, { n: 44, sides: 6 });
    // launcher on top of the forearm
    t.on('lowerarm_l');
    const xL = m.wristX - 0.07, L = t.frame({ pt: (a, h, off, out) => f.arm.pt(a, h, off, out) }, 0, xL, 0.022);
    const cy = L.elements[13], cz = L.elements[14];
    const R = (x: number, y: number, z: number) => place(xL + x, cy + y, cz + z, 0, 0, -PI / 2);
    t.box(0.058, 0.13, 0.05, M.plate2, place(xL, cy + 0.006, cz, 0, 0, -PI / 2).multiply(place(0, 0, 0, 0, PI / 2, 0)).multiply(place(0, 0, 0)), { b: 0.008 });
    for (const z of [-0.02, 0.02]) t.lathe([[0.007, -0.075], [0.007, 0.085]], 8, M.steel, R(0, 0.03, z));
    t.lathe([[0.02, 0.05], [0.022, 0.07], [0.018, 0.094], [0.011, 0.096]], 12, M.steel, R(0, 0.012, 0));
    t.lathe([[0.011, 0.088], [0, 0.092]], 10, M.glow, R(0, 0.012, 0));
    t.box(0.02, 0.012, 0.02, M.trimGlow, place(xL - 0.01, cy + 0.034, cz), { b: 0.003 });
  });
}

function ramjack(f: Fitting) {
  const { t, m, torso, arm, leg } = f;
  const enamel: Mat = { ...M.plate, rough: 0.27, metal: 0.61 };
  const E = M.steel, gun: Mat = { ...M.plate2, shade: 1.5, rough: 0.34, metal: 0.64 };
  const boot = f.boots({ top: m.kneeY - 0.06, upper: gun, accent: M.steel, heavy: true, cuff: 'plain', toe: enamel, shin: enamel, ease: 0.02, flare: 0.012, straps: [] });
  t.both(() => {
    t.on(SHIN);
    // calf housing with a cooling grille
    t.shell(boot, enamel, { a0: 112 * DEG, a1: 248 * DEG, h0: 1.3, h1: 1.94, na: 12, nh: 7, off: (u) => 0.006 + 0.012 * Math.sin(u * PI), th: 0.012, bevel: 0.004 });
    for (let i = 0; i < 3; i++) t.box(0.05, 0.008, 0.008, M.dark, t.frame(boot, PI, 1.5 + i * 0.13, 0.019), { b: 0.002 });
    t.lathe([[0.03, 0], [0.03, 0.012], [0.02, 0.016], [0, 0.016]], 14, M.steel, t.frame(boot, 90 * DEG, 1.02, 0.004).multiply(place(0, 0, 0, PI / 2)));
    t.box(0.012, 0.09, 0.006, M.trimGlow, t.frame(boot, 0, 1.6, 0.016), { b: 0.002 });
    // thighs: front and outer plates, held by a dark band
    t.on({ near: /^thigh_l$/ });
    const y0 = m.kneeY + 0.1, y1 = m.thighY - 0.085;
    t.shell(leg, gun, { h0: y0 + 0.03, h1: y0 + 0.06, na: 26, nh: 3, off: 0.009, th: 0.008 });
    t.shell(leg, gun, { h0: y1 - 0.075, h1: y1 - 0.045, na: 26, nh: 3, off: 0.009, th: 0.008 });
    t.shell(leg, enamel, { a0: (v) => (-58 + 6 * v) * DEG, a1: (v) => (112 + 6 * v) * DEG, h0: y0, h1: (u) => y1 - 0.03 + 0.05 * u, na: 18, nh: 11, off: (u, v) => 0.017 + 0.008 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.014, bevel: 0.005 });
    t.shell(leg, E, { a0: -40 * DEG, a1: 96 * DEG, h0: y0 + 0.022, h1: y0 + 0.032, na: 14, nh: 3, off: 0.026, th: 0.006, bevel: 0.002 });
    t.shell(leg, gun, { a0: 138 * DEG, a1: 286 * DEG, h0: y0 + 0.02, h1: y1 - 0.03, na: 14, nh: 8, off: 0.013, th: 0.01, bevel: 0.004 });
  });
  f.kneePads(enamel, M.steel, 1.12);

  // belt, buckle and hip plates
  f.belt(gun, { h: 0.07, off: 0.016 });
  f.belt(E, { h: 0.01, off: 0.0195, y: f.beltY + 0.026 });
  t.on('pelvis').box(0.092, 0.074, 0.024, M.steel, f.onBelt(0, 0.018), { b: 0.007 });
  t.box(0.05, 0.03, 0.01, M.glow, f.onBelt(0, 0.028), { b: 0.003 });

  // Swept hip plates keep the articulation at the waist visible.
  t.both(() => {
    t.on('pelvis').shell(f.hips, enamel, { a0: 32 * DEG, a1: 133 * DEG,
      h0: (u) => f.beltY - 0.045 - 0.065 * Math.sin(u * PI), h1: f.beltY + 0.022,
      na: 18, nh: 6, off: 0.024, th: 0.012, bevel: 0.005 });
  });
  // torso: three overlapping belly lames, a two-part breastplate, a back shell
  t.on({ near: /^(spine_0\d)$/ });
  const b0 = f.beltY + 0.036, b1 = m.chestY + 0.02;
  t.shell(torso, gun, { h0: b0, h1: m.armY - 0.03, na: 36, nh: 14, off: 0.012, th: 0.008 });
  for (let i = 0; i < 3; i++) {
    const y = mix(b0, b1, i / 3);
    const arc = (u: number) => Math.abs(u * 2 - 1);
    const span = 0.62 + 0.15 * i;
    t.shell(torso, enamel, { a0: -span, a1: span, h0: u => y + arc(u) * 0.042,
      h1: u => y + arc(u) * 0.042 + (b1 - b0) / 3 - 0.005, na: 18, nh: 5,
      off: (u, v) => 0.017 + 0.009 * (1 - v) + 0.007 * (1 - arc(u)), th: 0.012, bevel: 0.004 });
  }
  t.on('spine_03');
  t.both(() => {
    t.shell(torso, enamel, { a0: 104 * DEG, a1: 168 * DEG, h0: m.chestY, h1: m.armY, na: 10, nh: 8, off: 0.026, th: 0.016, bevel: 0.006 });
    // The intake runs between the plates from the sternum to the shoulder.
    const panel = (path: [number, number][], mat: Mat, depth: number) =>
      t.prism(fine(path.map(([x,y]) => [x / 1000, y / 1000])), 0.012, mat, I,
        { warp: f.chest(m.emblemY, depth), b: 0.003, back: true });
    panel([[0,-114],[142,-53],[186,38],[95,83],[0,63]], gun, 0.022);
    panel([[4,-103],[115,-56],[170,24],[86,-6],[4,-70]], enamel, 0.037);
    panel([[4,-36],[82,23],[173,39],[105,83],[43,66],[4,26]], enamel, 0.038);
    panel([[9,-58],[92,4],[162,33],[83,16],[9,-38]], M.glow, 0.039);
    panel([[4,32],[48,73],[100,88],[75,92],[0,62]], E, 0.042);
    panel([[50,-90],[130,-49],[160,-11],[147,-51],[74,-105]], gun, 0.025);
    panel([[63,-87],[131,-55],[111,-73],[71,-96]], E, 0.028);
  });
  // A closed pressure seal extends into the helmet, even when the head turns.
  t.on({ near: /^(neck_01|spine_03)$/ });
  const seal = new NeckSurf(() => f.headC[2] - 0.008, () => 0.068, () => 0.074);
  t.shell(seal, gun, { h0: m.neckY - 0.045, h1: m.eyeY - 0.06, na: 24, nh: 8, off: 0, th: 0.01 });
  for (let i = 0; i < 5; i++) {
    const y = m.neckY - 0.016 + i * 0.02;
    t.shell(seal, i === 0 ? enamel : gun, { h0: y, h1: y + 0.016, na: 24, nh: 3,
      off: (_u, v) => 0.009 - v * 0.005, th: 0.01, bevel: 0.002 });
  }
  // A single sloping yoke joins the breastplate to the moving shoulders.
  t.on(TORSO);
  const yoke = new NeckSurf(() => -0.01,
    h => mix(0.211, 0.075, smooth(m.armY, m.neckY + 0.042, h)),
    h => mix(0.135, 0.084, smooth(m.armY, m.neckY + 0.042, h)));
  t.shell(yoke, enamel, { h0: u => m.armY - 0.025 + 0.022 * Math.sin(u * TAU) ** 2,
    h1: m.neckY + 0.038, na: 40, nh: 12, off: 0.005, th: 0.012, bevel: 0.004, lining: true });
  t.shell(yoke, gun, { h0: m.neckY + 0.017, h1: m.neckY + 0.024,
    na: 40, nh: 3, off: 0.008, th: 0.006, bevel: 0.001 });
  f.pauldron(enamel, gun, { lames: 1, lift: 0.006, len: 0.11, square: 0.84 });
  f.gloves({ len: 0.18, body: gun, edge: enamel, flare: 0.008, plate: enamel, thick: 0.009 });
  t.both(() => {
    t.on('upperarm_l').shell(arm, enamel, { h0: m.shoulderX + 0.09,
      h1: (u) => m.elbowX - 0.04 - 0.024 * Math.cos(u * TAU), na: 28, nh: 8, off: 0.012, th: 0.011, bevel: 0.004 });
    t.on('lowerarm_l');
    for (let i = 0; i < 3; i++) {
      const x = m.wristX - 0.17 + i * 0.052;
      t.shell(arm, enamel, { a0: -112 * DEG, a1: 112 * DEG, h0: x, h1: (u) => x + 0.062 + 0.018 * Math.sin(u * PI),
        na: 20, nh: 6, off: (_u, v) => 0.028 - 0.007 * v, th: 0.012, bevel: 0.004 });
      t.shell(arm, M.glow, { a0: -22 * DEG, a1: 22 * DEG, h0: x + 0.012, h1: x + 0.022, na: 6, nh: 3, off: 0.0278, th: 0.005 });
    }
  });

  // Recessed cannon under each palm follows the hand through its firing pose.
  t.both(() => {
    const hand = f.scan.src.bone('hand_l'), knuckle = f.scan.src.bone('middle_01_l');
    const port = place(mix(hand[0], knuckle[0], 0.55), mix(hand[1], knuckle[1], 0.55) - 0.021,
      mix(hand[2], knuckle[2], 0.55), PI / 2);
    t.on('hand_l').prism(circle(0.03, 8), 0.011, gun, port, { b: 0.003, back: true });
    t.prism(circle(0.021, 8), 0.005, M.glow, port.clone().multiply(place(0, 0, 0.01)), { b: 0.001 });
  });
  // Each row runs from the face to the back seam in millimetres. The visor
  // wraps past the temples as one piece, above a pair of recessed air intakes.
  t.on('Head');
  const mask = place(0, m.eyeY - 0.014, f.headC[2]).multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001));
  const sections: V3[][] = [
    [[0,-124,84],[23,-121,80],[42,-114,63],[55,-101,30],[59,-88,-24],[41,-84,-67],[0,-82,-83]],
    [[0,-111,105],[24,-109,101],[49,-96,74],[66,-78,33],[71,-73,-31],[51,-68,-75],[0,-68,-95]],
    [[0,-80,114],[20,-78,110],[45,-64,96],[76,-54,44],[81,-53,-32],[60,-48,-88],[0,-47,-108]],
    [[0,-58,122],[22,-55,115],[55,-39,99],[83,-33,40],[87,-28,-40],[63,-25,-93],[0,-23,-115]],
    [[0,-32,125],[33,-26,117],[67,-16,87],[88,-17,33],[91,-16,-47],[65,-14,-96],[0,-11,-116]],
    [[0,-23,121],[34,-18,114],[68,-10,84],[89,-9,32],[91,-7,-48],[66,-6,-96],[0,-5,-116]],
    [[0,-10,123],[35,-3,116],[69,2,84],[89,-4,32],[91,5,-48],[66,6,-96],[0,6,-116]],
    [[0,0,128],[37,7,120],[72,11,86],[90,10,31],[92,14,-49],[66,15,-97],[0,15,-117]],
    [[0,46,113],[33,47,105],[70,46,76],[90,42,23],[89,42,-45],[62,43,-94],[0,42,-115]],
    [[0,81,85],[30,80,78],[59,77,55],[78,73,14],[76,73,-43],[54,71,-84],[0,71,-104]],
    [[0,104,44],[19,104,42],[40,102,30],[53,101,0],[49,100,-42],[34,95,-69],[0,94,-78]],
    [[0,114,18],[10,114,17],[19,113,11],[26,113,-6],[25,112,-24],[17,111,-42],[0,111,-48]],
  ];
  const lens: Mat = { ...M.glow, glow: 1.9 };
  const chin: Mat = { ...E, shade: 0.65 };
  function finish(row: number, col: number) {
    if (row === 5 && col < 3) return lens;
    if (row === 4 || row === 6 || row === 0 || col === 3 && row < 8) return gun;
    if (row < 4 && col === 1) return row === 2 ? M.dark : chin;
    if (row < 3 && col === 0) return gun;
    if (row > 7 && col === 1) return { ...enamel, shade: 0.73 };
    return enamel;
  }
  t.both(() => {
    for (let i = 0; i < sections.length - 1; i++) {
      const a = sections[i], b = sections[i + 1];
      for (let j = 0; j < a.length - 1; j++)
        t.polys([[a[j], a[j+1], b[j+1]], [a[j], b[j+1], b[j]]], finish(i, j), mask);
    }
    t.polys([sections[sections.length - 1]], enamel, mask);
    t.polys([sections[0].slice().reverse()], gun, mask);
    // Flush turbine covers and a short trailing vent replace the tall fins.
    const ear = place(0.084, m.eyeY - 0.037, f.headC[2], 0, PI / 2);
    t.prism([[-0.036,0.011],[-0.004,-0.043],[0.075,-0.017],[0.092,0.035],[0.006,0.042]],
      0.012, gun, ear, { b: 0.003, back: true });
    t.prism([[-0.029,0.009],[0,-0.031],[0.065,-0.009],[0.083,0.024],[0.006,0.034]],
      0.006, enamel, ear.clone().multiply(place(0, 0, 0.011)), { b: 0.002 });
    t.prism(circle(0.022, 16), 0.004, chin, ear.clone().multiply(place(0.006, 0, 0.017)),
      { b: 0.001, holes: [circle(0.016, 16)] });
    t.prism([[0.029,-0.002],[0.062,0.011],[0.03,0.005]], 0.003, lens,
      ear.clone().multiply(place(0, 0, 0.017)), { b: 0.001 });
  });
  f.hideHead = true;

  // Twin thrust housings sit flat against the shoulder blades. Keep the
  // bottom of the nozzles within the outline of the rib cage.
  t.on('spine_03');
  const back: V3 = [0, 0, 0];
  torso.pt(PI, m.chestY + 0.09, 0.021, back);
  t.both(() => {
    const thruster = place(0.079, m.chestY + 0.062, back[2], -0.08, 0, -0.13);
    t.lathe([[0.042,-0.115],[0.059,-0.085],[0.066,0.066],[0.048,0.119],[0,0.122]],
      12, gun, thruster, { sz: 0.69 });
    t.lathe([[0.05,-0.092],[0.065,-0.058],[0.071,0.052],[0.06,0.104],[0.041,0.124],[0,0.125]],
      12, enamel, thruster, { sz: 0.7 });
    t.lathe([[0.026,-0.114],[0.039,-0.13],[0.046,-0.127],[0.049,-0.104]], 16, E, thruster);
    t.lathe([[0,-0.115],[0.027,-0.116]], 16, M.glow, thruster);
    const fin = thruster.clone().multiply(place(0.015, 0.006, -0.031, -0.085, PI));
    t.prism([[-0.048,0.134],[-0.036,-0.016],[0,-0.081],[0.026,0.084]],
      0.012, enamel, fin, { b: 0.003, back: true });
    t.prism([[-0.037,0.102],[-0.02,0.012],[-0.014,0.074]],
      0.005, M.glow, fin.clone().multiply(place(0, 0, 0.012)), { b: 0.001 });
  });
  f.cuffX = 9;
}

/** One scale of lamellar armour: a ridged plate with a pointed foot that stands off the row below. Local x across, y up, z out. */
function scale(t: Tailor, F: THREE.Matrix4, w: number, h: number, mat: Mat, shade: number, lift = 0.0075) {
  const x = w / 2, y0 = h / 2, y1 = -h * 0.32, y2 = -h / 2, a = 0.001, b = lift, r = 0.0035, k = b - 0.005;
  t.polys([
    [[-x, y0, a], [-x, y1, b], [0, y2, b + r], [0, y0, a + r]], [[0, y0, a + r], [0, y2, b + r], [x, y1, b], [x, y0, a]],
    [[-x, y1, b], [-x, y1, k], [0, y2, k], [0, y2, b + r]], [[0, y2, b + r], [0, y2, k], [x, y1, k], [x, y1, b]],
    [[-x, y0, a], [-x, y0, a - 0.003], [-x, y1, k], [-x, y1, b]], [[x, y1, b], [x, y1, k], [x, y0, a - 0.003], [x, y0, a]],
  ], mat, F, undefined, shade);
}

/** A plait: a tube that swells and swings from side to side, so that it reads as three strands going over each other. Returns points along it for rings. */
function plait(t: Tailor, path: V3[], r: number, mat: Mat, pitch = 0.026): (u: number) => THREE.Matrix4 {
  const curve = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q)), false, 'centripetal'), L = curve.getLength(), turns = Math.round(L / pitch);
  const n = turns * 3, k = 5, fr = curve.computeFrenetFrames(n, false), P = new Float32Array((n + 1) * k * 3), dirs: V3[] = [], v = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const u = i / n, w = u * turns * PI, end = Math.min(1, (1 - u) * 9 + 0.35), T = fr.tangents[i];
    curve.getPointAt(u, v);
    // across the plait, away from the head's middle line and the tangent
    out.set(v.x * 0.6, 0.02, -1).normalize(); side.crossVectors(T, out).normalize(); out.crossVectors(side, T).normalize();
    const swell = r * end * (0.86 + 0.24 * Math.abs(Math.sin(w * 2))), sway = r * 0.42 * end * Math.sin(w * 2 + 0.6);
    for (let j = 0; j < k; j++) {
      const a = (j / k) * TAU, c = Math.cos(a), s = Math.sin(a), d: V3 = [side.x * c * 1.25 + out.x * s * 0.85, side.y * c * 1.25 + out.y * s * 0.85, side.z * c * 1.25 + out.z * s * 0.85];
      P.set([v.x + d[0] * swell + side.x * sway, v.y + d[1] * swell + side.y * sway, v.z + d[2] * swell + side.z * sway], (i * k + j) * 3);
      dirs.push(d);
    }
  }
  t.sheet(P, k, n + 1, mat, { closed: true, out: (i) => dirs[i], shade: (i) => { const u = Math.floor(i / k) / n; return 0.75 + 0.45 * Math.abs(Math.sin(u * turns * TAU)); } });
  return (u) => new THREE.Matrix4().compose(curve.getPointAt(u), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangentAt(u).normalize()), new THREE.Vector3(1, 1, 1));
}

function thunderhead(f: Fitting) {
  const { t, m, torso, arm } = f;
  const bronze: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.42, metal: 0.72 }, copper: Mat = { ...M.steel, rough: 0.3 };
  const hair: Mat = { slot: Slot.Dark, kind: Kind.Knit, rough: 0.6, metal: 0 };
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  const top = mix(m.ankleY, m.kneeY, 0.82);
  const boot = f.boots({ top, upper: M.plate, accent: bronze, cuff: 'point', toe: M.plate2, ease: 0.009, flare: 0.008 });
  t.both(() => {
    t.on(LEG);
    // two halves of a greave: a keeled front, held by copper straps
    t.shell(boot, bronze, { a0: (v) => -(62 - 12 * v) * DEG, a1: (v) => (62 - 12 * v) * DEG, h0: (u) => 1.1 - 0.06 * Math.cos((u - 0.5) * PI), h1: (u) => 1.8 + 0.1 * Math.cos((u - 0.5) * PI), na: 13, nh: 9, off: (u) => 0.011 + 0.013 * Math.pow(Math.cos((u - 0.5) * PI), 3), th: 0.012, bevel: 0.004 });
    for (const y of [1.28, 1.62]) t.shell(boot, copper, { a0: 52 * DEG, a1: 308 * DEG, h0: y - 0.028, h1: y + 0.028, na: 18, nh: 3, off: 0.0075, th: 0.006, bevel: 0.002 });
    t.box(0.008, 0.075, 0.006, M.trimGlow, t.frame(boot, 0, 1.46, 0.025), { b: 0.002 });
  });
  f.kneePads(M.plate, bronze, 0.87);
  f.belt(M.plate2, { h: 0.062, off: 0.014 });
  f.belt(bronze, { h: 0.008, off: 0.019, y: f.beltY + 0.025 });
  t.on('pelvis').prism(circle(0.044, 4), 0.012, bronze, f.onBelt(0, 0.016), { b: 0.004 });
  t.prism(circle(0.026, 4), 0.007, M.glow, f.onBelt(0, 0.028), { b: 0.002 });

  // Scale guards continue down the outer leg. The inside stays clear for vaults.
  t.both(() => {
    f.tasset(0.66,2.85,0.286,M.cloth2,bronze,{ off:0.014, tip:0.08, skew:-0.15, pleats:[4,0.01], na:26, stiff:0.12 });
    f.tasset(0.41,2.56,0.18,M.plate,bronze,{ off:0.031, tip:0.052, skew:-0.085, stiff:0.12 });
    thighStrap(f,m.kneeY+0.122,0.028,0.038,M.plate2,bronze);
    const thigh = panelAt(t, f.leg, 0.22, m.kneeY + 0.155);
    thigh([[-57,32],[-48,-39],[0,-91],[60,-12],[77,82],[0,67]],M.plate2,12,9);
    for(const y of [-30,4,38]) thigh([[-48,y+21],[0,y-28],[59,y+32],[0,y-9]],bronze,21,5);
    t.on('lowerarm_l');
    const guard = panelAt(t,arm,0.51,m.wristX-0.114);
    guard([[-75,14],[-58,-71],[11,-129],[72,-54],[68,39],[24,82],[-25,71]],bronze,12,9);
    guard([[-56,12],[-44,-57],[8,-114],[57,-43],[46,36],[14,70]],M.plate2,21,7);
    guard([[4,-96],[-29,-14],[4,-24],[-10,52],[29,-47],[5,-38]],M.glow,28,3);
  });
  f.tasset(-0.36,0.36,0.295,M.cloth2,bronze,{off:0.019,tip:0.104,stiff:0.21});
  // Storm mantle. Three overlapping, pointed cobalt plates under a fork of light.
  t.on(TORSO);
  for (let i = 0; i < 3; i++) {
    const y = f.beltY + 0.11 + i * 0.089;
    t.shell(torso, M.plate, { h0: (u) => y - 0.042 * Math.cos(u * TAU * 2), h1: y + 0.113,
      na: 48, nh: 9, off: 0.01 + i * 0.005, th: 0.009, bevel: 0.004 });
    t.shell(torso, bronze, { h0: (u) => y - 0.042 * Math.cos(u * TAU * 2),
      h1: (u) => y - 0.042 * Math.cos(u * TAU * 2) + 0.012,
      na: 48, nh: 3, off: 0.019 + i * 0.005, th: 0.004 });
  }
  f.collar(M.plate, bronze, { h: 0.063, open: 24 * DEG });
  t.on('spine_03').both(() => {
    t.prism(fine([[0.004, -0.135], [0.088, -0.019], [0.051, -0.025],
      [0.151, 0.079], [0.02, -0.001], [0.045, -0.002]]),
      0.007, M.glow, I, { warp: f.chest(m.emblemY, 0.033), b: 0.002 });
  });
  // ---- shoulders: two tiers of scales on a leather cap
  const ac = arm.centre(m.shoulderX + 0.05), ar = arm.radius(0, m.shoulderX + 0.07);
  t.both((side) => {
    t.on('upperarm_l');
    const cap = new BallSurf([m.shoulderX + 0.004, ac[0] - 0.012, ac[1]], [0.088, ar + 0.03, ar + 0.028], 'y', 0.92);
    t.shell(cap, M.leather, { h0: 0.02, h1: 78 * DEG, na: 26, nh: 6, off: 0, th: 0.008, bevel: 0.003, lining: true });
    for (let r = 3; r >= 0; r--) {
      const n = [9, 13, 16, 18][r], hh = (20 + r * 19) * DEG;
      for (let i = 0; i < n; i++) {
        const a = ((i + (r % 2) * 0.5) / n) * TAU, F = t.frame(cap, a, hh, 0.004), p: V3 = [0, 0, 0], q: V3 = [0, 0, 0];
        if (F.elements[12] < m.shoulderX - 0.045) continue; // nothing on the side of the neck
        cap.pt(a - PI / n, hh, 0, p); cap.pt(a + PI / n, hh, 0, q);
        // frames on the ball run downwards: turn the plate so its foot hangs outwards
        scale(t, F.multiply(place(0, 0, 0, 0, 0, PI)).multiply(place(0, 0, 0, 0, PI, 0)), Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 1.08, 0.043, bronze, 0.5 + 0.4 * h(i + side * 3, r + 20));
      }
    }
    t.lathe([[0.026, 0], [0.026, 0.006], [0.016, 0.012], [0, 0.014]], 12, copper, place(m.shoulderX + 0.004, ac[0] + ar + 0.02, ac[1]));
    // arm rings, and leather round the wrists
    t.on({ near: /^(upperarm|lowerarm)_l$/ });
    for (const [x, w] of [[m.elbowX - 0.062, 0.017], [m.elbowX - 0.038, 0.009], [m.elbowX + 0.07, 0.01]] as const) t.shell(arm, copper, { h0: x, h1: x + w, na: 22, nh: 3, off: 0.0085, th: 0.009, bevel: 0.003 });
    t.on(FORE);
    t.shell(arm, M.leather, { h0: m.wristX - 0.052, h1: m.wristX + 0.002, na: 22, nh: 4, off: 0.006, th: 0.006, bevel: 0.002 });
    for (const x of [m.wristX - 0.047, m.wristX - 0.012]) t.shell(arm, bronze, { h0: x, h1: x + 0.009, na: 22, nh: 3, off: 0.0095, th: 0.006, bevel: 0.002 });
  });

  // Forks of storm light run down the face and through the wrist bands.
  t.on('Head').both(() => {
    const bolt: V3[] = [];
    for (const [a, y] of [[23, -4], [35, -17], [27, -28], [38, -33], [30, -55]]) {
      const p: V3 = [0, 0, 0];
      f.face.pt(a * DEG, m.eyeY + y / 1000, 0.003, p);
      bolt.push(p);
    }
    t.tube(bolt, 0.0028, M.glow, { n: 10, sides: 5 });
    t.on(FORE);
    t.shell(arm, M.glow, { h0: m.wristX - 0.034, h1: m.wristX - 0.02, na: 20, nh: 3, off: 0.011, th: 0.004 });
    t.on('Head');
  });

  // ---- hair: plaits laid back over the skull and hanging between the shoulders, two in front; copper rings on all of them
  const [hx, hy, hz] = f.headR, hc = f.headC, chin = m.chinY;
  t.on((_x, y) => { const a = smooth(chin - 0.02, m.neckY + 0.02, y), b = smooth(m.neckY + 0.02, m.armY + 0.03, y); return [['Head', 1 - a], ['neck_01', a * (1 - b)], ['spine_03', b]]; });
  const scalp = (phi: number, psi: number, off: number): V3 => [Math.sin(phi) * (hx + off), hc[1] + Math.cos(phi) * Math.sin(psi) * (hy + off), hc[2] + Math.cos(phi) * Math.cos(psi) * (hz + off)];
  const behind = (x: number, y: number, off: number): V3 => { const q: V3 = [0, 0, 0]; torso.pt(PI - Math.atan2(x, 0.13), y, off, q); return q; };
  const ring = (at: (u: number) => THREE.Matrix4, u: number, r: number, len = 0.012) => t.lathe([[r, -len], [r + 0.003, -len * 0.6], [r + 0.003, len * 0.6], [r, len]], 9, copper, at(u));
  for (let i = -3; i <= 3; i++) {
    const phi = i * 17 * DEG, x = i * 0.021, low = m.chestY + 0.075 + 0.02 * Math.abs(i) + 0.018 * h(i, 3);
    const line: V3[] = [];
    for (const psi of [52 - Math.abs(i) * 3, 75, 100, 125, 150, 172]) line.push(scalp(phi, psi * DEG, 0.006));
    line.push([x * 1.15, m.neckY + 0.075, hc[2] - hz - 0.012], [x * 1.4, m.neckY + 0.025, hc[2] - hz - 0.04]);
    line.push(behind(x * 1.6, m.armY - 0.005, 0.062), behind(x * 1.9, mix(m.armY, low, 0.55), 0.056), behind(x * 2, low, 0.05));
    const at = plait(t, line, 0.0125, hair);
    ring(at, 0.57, 0.0155); if (i % 2) ring(at, 0.76, 0.015); else { ring(at, 0.82, 0.015, 0.008); ring(at, 0.86, 0.0145, 0.008); } ring(at, 0.965, 0.0125, 0.016);
  }
  t.both(() => {
    const p: V3 = [0, 0, 0], q: V3 = [0, 0, 0];
    torso.pt(36 * DEG, m.armY - 0.03, 0.062, p); torso.pt(34 * DEG, m.emblemY + 0.0, 0.058, q);
    const at = plait(t, [scalp(64 * DEG, 74 * DEG, 0.006), scalp(80 * DEG, 40 * DEG, 0.012), [hx + 0.008, m.eyeY - 0.035, hc[2] + 0.012], [hx - 0.004, chin - 0.01, hc[2] + 0.02], [hx + 0.006, m.neckY + 0.03, hc[2] + 0.05], p, q], 0.0115, hair);
    ring(at, 0.19, 0.0145, 0.01); ring(at, 0.36, 0.0145); ring(at, 0.62, 0.0145, 0.009); ring(at, 0.67, 0.0145, 0.009); ring(at, 0.955, 0.012, 0.016);
  });
}

function highwire(f: Fitting) {
  const { t, m, arm } = f;
  // A seamless racing suit with cable reels built into the hips and wrists.
  f.boots({ top: mix(m.ankleY, m.kneeY, 0.57), upper: M.hide, accent: M.trim,
    cuff: 'point', toe: M.plate2, ease: 0.004, flare: 0.001 });
  f.gloves({ len: 0.145, body: M.plate2, edge: M.trimGlow, plate: M.plate, flare: 0.005 });
  t.both(() => {
    t.on('pelvis');
    const drum = f.onBelt(94 * DEG, 0.009, -0.023).multiply(place(0, 0, 0, PI / 2));
    t.lathe([[0.04, -0.01], [0.052, 0.005], [0.046, 0.029], [0, 0.036]], 24, M.plate2, drum);
    t.lathe([[0.044, 0.033], [0.037, 0.035], [0.032, 0.035]], 24, M.trimGlow, drum);
    t.on('lowerarm_l');
    const bracer = t.frame(arm, 0, m.wristX - 0.072, 0.018);
    t.box(0.095, 0.032, 0.017, M.dark, bracer, { b: 0.005 });
    t.box(0.075, 0.008, 0.006, M.glow, bracer.clone().multiply(place(0, 0, 0.01)), { b: 0.002 });
  });
  // Load-bearing webbing routes the two cables across the ribs and into the belt.
  f.belt(M.plate2,{ h:0.064, off:0.013, y:f.beltY-0.005 });
  f.belt(M.trim,{ h:0.008, off:0.016, y:f.beltY+0.016 });
  t.on('pelvis').prism(circle(0.037,8,0,0,0.76),0.009,M.dark,f.onBelt(0,0.016),{ b:0.003 });
  t.prism(circle(0.021,8,0,0,0.76),0.005,M.trimGlow,f.onBelt(0,0.025),{ holes:[circle(0.013,8,0,0,0.76)], b:0.001 });
  f.kneePads(M.plate2,M.plate,0.81);
  t.both(() => {
    t.on('pelvis').box(0.082,0.079,0.032,M.plate2,f.onBelt(1.64,0,-0.02),{b:0.009});
    t.on(TORSO);
    const shell = panelAt(t,f.torso,0,m.chestY);
    shell([[0,25],[38,-75],[130,-278],[171,-227],[108,-62],[161,92],[65,71]],M.plate2,5);
    shell([[8,8],[57,-32],[109,-37],[158,79],[115,49]],M.plate,11,5);
    shell([[14,-18],[48,-114],[119,-238],[60,-109]],M.trim,12,4);
    shell([[36,-39],[103,-68],[128,-134],[92,-114]],M.plate,11,5);
    thighStrap(f,m.kneeY+0.2,0.022,0.045,M.plate2,M.trim);
    const leg = panelAt(t,f.leg,0.05,m.kneeY+0.134);
    leg([[-35,26],[-31,-72],[31,-41],[72,24],[78,169],[30,73]],M.plate2,6);
    leg([[-17,-52],[51,51],[71,137],[55,22]],M.trim,12,3);
    t.on('upperarm_l').shell(arm,M.plate2,{ h0:m.shoulderX+0.038,h1:m.elbowX-0.062,na:22,nh:6,off:0.004,th:0.005 });
  });
  // Two looped cables meet at the sternum and sweep towards the shoulders.
  t.on('spine_03');
  const chest = f.chest(m.emblemY, 0.018);
  t.both(() => {
    const loop = Array.from({ length: 20 }, (_, i) => {
      const a = TAU * i / 19;
      return chest([0.046 * (1 - Math.cos(a)), 0.024 * Math.sin(a) * (1 - 0.35 * Math.cos(a)) + 0.012 * (1 - Math.cos(a)) + 0.04, 0]);
    });
    t.tube(loop, 0.007, M.trimGlow, { n: 28, sides: 7 });
  });
  // Offset racing stripes taper as they run down the outside of the limbs.
  t.both(() => {
    for (const a of [0.24, 0.52]) {
      const width = a < 0.3 ? 0.17 : 0.075;
      t.on('upperarm_l').shell(arm, M.trimGlow, {
        a0: v => a + v * 0.6, a1: v => a + v * 0.6 + width * (1 - v * 0.86),
        h0: m.shoulderX + 0.012, h1: m.elbowX - 0.04, na: 3, nh: 12, off: 0.008, th: 0.005 });
      t.on('thigh_l').shell(f.leg, M.trim, {
        a0: v => 0.67 + a + v * 0.48, a1: v => 0.67 + a + v * 0.48 + width * (0.18 + v),
        h0: m.kneeY + 0.038, h1: m.thighY - 0.08, na: 3, nh: 12, off: 0.008, th: 0.005 });
    }
  });
  // A swept amber lens and circular comms built into the mask.
  const hc = f.headC, [hx, hy, hz] = f.headR;
  const helmet = new BallSurf([0, hc[1], hc[2]], [hx + 0.009, hy + 0.008, hz + 0.012], 'y', 0.95);
  t.on('Head').shell(helmet, M.plate, { h0: 0.01, h1: PI - 0.015, na: 40, nh: 24, off: 0, th: 0.004,
    warp: p => { const jaw = smooth(m.eyeY - 0.02, m.chinY, p[1]); p[0] *= 1 - 0.18 * jaw; p[2] += 0.039 * jaw; } });
  t.both(() => {
    const ear = place(hx + 0.003, m.eyeY - 0.012, hc[2] - 0.004, 0, PI / 2);
    t.prism(circle(0.044, 24), 0.016, M.plate2, ear, { b: 0.004, back: true });
    t.prism(circle(0.034, 24), 0.005, M.trimGlow, ear.clone().multiply(place(0, 0, 0.015)),
      { holes: [circle(0.027, 24)], b: 0.001 });
    t.prism(circle(0.023, 24), 0.006, M.plate, ear.clone().multiply(place(0, 0, 0.015)), { b: 0.002 });
  });
  const eye = Math.acos(clamp((m.eyeY - hc[1]) / (hy + 0.008), -1, 1));
  const sweep = (u: number) => eye + 0.085 - 0.52 * Math.pow(Math.abs(u * 2 - 1), 0.8);
  t.shell(helmet,M.plate2,{a0:-1.54,a1:1.54,h0:u=>sweep(u)-0.22,h1:u=>sweep(u)+0.29,
    na:36, nh:6, off:0.004,th:0.005,bevel:0.002});
  t.shell(helmet, M.trimGlow, { a0: -83 * DEG, a1: 83 * DEG,
    h0: (u) => sweep(u) - 0.075, h1: (u) => sweep(u) + 0.025 + 0.135 * Math.sin(PI * u),
    na: 36, nh: 5, off: 0.009, th: 0.005, bevel: 0.002 });
  t.shell(helmet, M.plate, { a0: -83 * DEG, a1: 83 * DEG,
    h0: (u) => sweep(u) - 0.19, h1: (u) => sweep(u) - 0.12,
    na: 36, nh: 3, off: 0.005, th: 0.006 });
  f.hideHead = true;
}

// ---------------------------------------------------------------- jackets, rivets and crystal

/**
 * The whole trunk as one surface, from the hips over the shoulders to the foot of the neck, for a coat cut
 * in one piece. Up to `yc` h is a height and the section is the body's; above it h climbs a dome of rays
 * from the middle of the chest, so that the cloth lies on top of the shoulders. `m.neckY` is about the last h there is.
 */
class CoatSurf implements Surf {
  readonly yc: number;
  private readonly cz: number; private readonly span: number;
  private readonly r: number[][] = [];
  private static readonly NA = 48; private static readonly NE = 14; private static readonly TOP = 64 * DEG;
  constructor(scan: BodyScan, private torso: Field, m: Marks) {
    const { NA, NE, TOP } = CoatSurf, { verts: V, index } = scan.src;
    this.yc = m.armY - 0.072; this.span = m.neckY - this.yc; this.cz = torso.centre(this.yc)[1];
    const tris: number[] = [], on = (i: number) => /^(spine_0[23]|clavicle_.|neck_01)$/.test(scan.dominant(i));
    for (let k = 0; k < index.length; k += 3) if (on(index[k]) && on(index[k + 1]) && on(index[k + 2])) tris.push(index[k], index[k + 1], index[k + 2]);
    for (let j = 0; j < NE; j++) {
      const e = (j / (NE - 1)) * TOP, row: number[] = [];
      for (let i = 0; i < NA; i++) {
        const a = (i / NA) * TAU, d: V3 = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
        let best = 0;
        for (let k = 0; k < tris.length; k += 3) {
          const A = tris[k] * 3, B = tris[k + 1] * 3, C = tris[k + 2] * 3;
          const e1: V3 = [V[B] - V[A], V[B + 1] - V[A + 1], V[B + 2] - V[A + 2]], e2: V3 = [V[C] - V[A], V[C + 1] - V[A + 1], V[C + 2] - V[A + 2]];
          const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0], det = e1[0] * px + e1[1] * py + e1[2] * pz;
          if (Math.abs(det) < 1e-10) continue;
          const sx = -V[A], sy = this.yc - V[A + 1], sz = this.cz - V[A + 2], u = (sx * px + sy * py + sz * pz) / det;
          if (u < -0.01 || u > 1.01) continue;
          const qx = sy * e1[2] - sz * e1[1], qy = sz * e1[0] - sx * e1[2], qz = sx * e1[1] - sy * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
          if (v < -0.01 || u + v > 1.02) continue;
          best = Math.max(best, (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det);
        }
        row.push(best);
      }
      // through the armholes the rays meet nothing: bridge them
      for (let i = 0; i < NA; i++) if (!row[i]) { let p = 1, q = 1; while (p < NA && !(row[(i - p + NA) % NA] > 0)) p++; while (q < NA && !(row[(i + q) % NA] > 0)) q++; row[i] = -mix(Math.abs(row[(i - p + NA) % NA]), Math.abs(row[(i + q) % NA]), p / (p + q)); }
      const low = 1 - smooth(0, 0.3, j / (NE - 1));
      this.r.push(row.map((x, i) => mix(Math.abs(x), torso.radius((i / NA) * TAU, this.yc), low)));
    }
    for (let n = 0; n < 2; n++) {
      const s = this.r.map((row) => row.slice()), g = (j: number, i: number) => s[clamp(j, 0, NE - 1)][(i + NA) % NA];
      for (let j = 1; j < NE; j++) for (let i = 0; i < NA; i++) this.r[j][i] = Math.max(s[j][i], (g(j, i) * 4 + (g(j, i - 1) + g(j, i + 1) + g(j - 1, i) + g(j + 1, i)) * 2) / 12);
    }
  }
  pt(a: number, h: number, off: number, out: V3) {
    if (h <= this.yc) { this.torso.pt(a, h, off, out); return; }
    const { NA, NE, TOP } = CoatSurf, v = Math.min(1, (h - this.yc) / this.span), e = v * TOP;
    const fj = v * (NE - 1), j = Math.min(NE - 2, Math.floor(fj)), fi = ((((a / TAU) * NA) % NA) + NA) % NA, i = Math.floor(fi) % NA, i1 = (i + 1) % NA, ti = fi - Math.floor(fi);
    const r = mix(mix(this.r[j][i], this.r[j][i1], ti), mix(this.r[j + 1][i], this.r[j + 1][i1], ti), fj - j) + off;
    out[0] = Math.cos(e) * Math.sin(a) * r; out[1] = this.yc + Math.sin(e) * r; out[2] = this.cz + Math.cos(e) * Math.cos(a) * r;
  }
}

/** Points of a path given as [angle, height] on a surface. */
const onto = (s: Surf, path: readonly (readonly [number, number])[], off: number): V3[] => path.map(([a, h]) => { const p: V3 = [0, 0, 0]; s.pt(a, h, off, p); return p; });

/** Round-headed rivets on a surface, at [angle, height]. */
function rivets(t: Tailor, s: Surf, at: readonly (readonly [number, number])[], off: number, mat: Mat, r = 0.0055) {
  for (const [a, h] of at) t.lathe([[r, -0.002], [r * 0.9, r * 0.45], [r * 0.45, r * 0.8], [0, r * 0.85]], 7, mat, t.frame(s, a, h, off).multiply(place(0, 0, 0, PI / 2)), { soft: true });
}

/** A grown crystal along local +y: a faceted spike that swells and then runs out to an off-centre point. Every facet takes the light by itself. */
function crystal(t: Tailor, F: THREE.Matrix4, r: number, len: number, mat: Mat, o: { sides?: number; flat?: number; lean?: number; seed?: number } = {}) {
  const n = o.sides ?? 6, seed = o.seed ?? 1, h = (i: number) => { const s = Math.sin(i * 91.7 + seed * 37.3) * 43758.5453; return s - Math.floor(s); };
  const rings: [number, number][] = [[0.78, -0.04], [1, 0.2], [0.84, 0.62], [0.5, 0.86]], lean = o.lean ?? 0;
  const at = (k: number, i: number): V3 => {
    const [w, y] = rings[k], a = ((i % n) / n) * TAU + 0.26, q = r * w * (0.88 + 0.24 * h(i % n));
    return [Math.cos(a) * q + lean * y * y, (y + (k > 1 ? 0.1 * (h((i % n) + 9) - 0.5) : 0)) * len, Math.sin(a) * q * (o.flat ?? 1)];
  };
  const tip: V3 = [lean + r * 0.25 * (h(40) - 0.5), len, 0];
  for (let i = 0; i < n; i++) {
    const shade = 0.55 + 0.75 * h(i + 20);
    for (let k = 0; k < rings.length - 1; k++) t.polys([[at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1)]], mat, F, undefined, shade * (0.8 + 0.12 * k));
    t.polys([[at(3, i), tip, at(3, i + 1)]], mat, F, undefined, shade * 1.2);
  }
}

/**
 * Strait: a boxer in a fight jacket. The right side of it wraps over the left and ties at the left hip;
 * below a broad belt it goes on as a short flared skirt. Loose trousers gathered into soft boots, a sash
 * with two uneven tails, and linen wound from the elbow to the knuckles.
 */
function strait(f: Fitting) {
  const { t, m, arm, leg } = f, coat = new CoatSurf(f.scan, f.torso, m);
  const linen: Mat = { slot: Slot.Extra, kind: Kind.Knit, rough: 0.9, metal: 0 }, sash: Mat = { slot: Slot.Leather, kind: Kind.Weave, rough: 0.8, metal: 0, stitch: true };
  const jade: Mat = M.cloth, facing: Mat = { ...M.cloth, shade: 0.62 }, gold: Mat = { ...M.trim, rough: 0.34 }, belt: Mat = { slot: Slot.Dark, kind: Kind.Leather, rough: 0.6, metal: 0, stitch: true };
  const soft: Mat = { slot: Slot.Dark, kind: Kind.Leather, rough: 0.72, metal: 0, stitch: true, shade: 1.35 };

  // ---- legs
  const top = mix(m.ankleY, m.kneeY, 0.36);
  const boot = f.boots({ top, upper: soft, accent: linen, cuff: 'none', ease: 0.006, flare: 0.002, sole: belt });
  t.both((side) => {
    t.on(LEG);
    // a crossed ankle binding instead of a buckle
    for (const [h, k] of [[1.3, 0.1], [1.42, -0.12], [1.55, 0.09]] as const) t.shell(boot, linen, { h0: (u) => h + k * Math.cos(u * TAU + side), h1: (u) => h + 0.1 + k * Math.cos(u * TAU + side), na: 26, nh: 3, off: 0.0065, th: 0.005, bevel: 0.0015 });
    t.on({ near: /^(calf|thigh)_l$/ });
    const y0 = top - 0.035, y1 = m.thighY - 0.12;
    // loose cloth: hangs in a fold over the boot and is slack behind the knee
    t.shell(leg, M.cloth2, { h0: y0, h1: y1, na: 30, nh: 22, th: 0.004, bevel: 0.001, lining: true,
      off: (u, v) => { const a = u * TAU, blouse = Math.sin(PI * clamp(v / 0.34, 0, 1)); return 0.008 + 0.026 * Math.pow(blouse, 0.8) * (0.8 + 0.2 * Math.cos(a * 5 + v * 9)) + 0.011 * smooth(0.15, 0.6, v) * (0.75 + 0.25 * Math.sin(a * 4 + v * 14)) * (1 - 0.5 * smooth(0.85, 1, v)); },
      shade: (u, v) => 0.86 + 0.16 * Math.cos(u * TAU * 5 + v * 9) });
    t.shell(leg, gold, { a0: 82 * DEG, a1: 86 * DEG, h0: y0 + 0.2, h1: y1, na: 3, nh: 14, off: 0.024, th: 0.012, bevel: 0.001 });
  });

  // ---- the jacket
  const y0 = f.beltY + 0.012, y1 = m.neckY - 0.009;
  t.on(COAT);
  t.shell(coat, M.cloth2, { h0: m.chestY - 0.04, h1: y1, a0: -0.8, a1: 0.8, na: 14, nh: 8, off: 0.005, th: 0.003 });
  // the edge of the upper side runs from the right of the neck down to the left hip, the lower one the other way
  const over = (v: number) => mix(1.42, -0.42, Math.pow(smooth(-0.12, 1.02, v), 0.9)), under = (v: number) => mix(-0.6, 0.5, smooth(0, 1, v));
  const wrinkle = (u: number, v: number) => 0.0028 * Math.sin(u * 17 + v * 21) * smooth(0.55, 0.1, v), snug = (v: number) => 0.007 * smooth(0.86, 1, v);
  t.shell(coat, jade, { a0: under, a1: PI + 0.06, h0: y0, h1: y1, na: 26, nh: 20, off: (u, v) => 0.0105 + wrinkle(u, v) - snug(v), th: 0.004, bevel: 0.001 });
  t.shell(coat, jade, { a0: -PI, a1: over, h0: y0, h1: y1, na: 34, nh: 20, off: (u, v) => 0.0165 + wrinkle(u + 1, v) - 0.004 * smooth(0.25, 0, u) - snug(v), th: 0.004, bevel: 0.001, shade: (u, v) => 0.94 + 0.08 * Math.sin(u * 17 + v * 21) });
  t.shell(coat, facing, { a0: (v) => over(v) - 0.21, a1: (v) => over(v) + 0.004, h0: y0, h1: y1, na: 5, nh: 20, off: 0.0205, th: 0.005, bevel: 0.0015 });
  t.shell(coat, facing, { a0: (v) => under(v) - 0.01, a1: (v) => under(v) + 0.17, h0: mix(y0, y1, 0.5), h1: y1, na: 5, nh: 11, off: 0.014, th: 0.004, bevel: 0.0015 });
  const pipe = (edge: (v: number) => number, from: number, off: number, d: number) => t.tube(Array.from({ length: 16 }, (_, i) => { const v = mix(from, 1, i / 15), p: V3 = [0, 0, 0]; coat.pt(edge(v) + d, mix(y0, y1, v), off, p); return p; }), 0.0027, gold, { n: 34, sides: 5 });
  pipe(over, 0, 0.018, 0.012); pipe(over, 0, 0.0205, -0.215);
  // two quilted seams across the back and a yoke
  t.shell(coat, facing, { a0: 118 * DEG, a1: 242 * DEG, h0: (u) => m.armY - 0.03 - 0.045 * Math.sin(u * PI), h1: y1, na: 18, nh: 7, off: (_u, v) => 0.0205 - 0.009 * smooth(0.5, 1, v), th: 0.004, bevel: 0.0015 });
  f.collar(facing, gold, { h: 0.108, gap: 0.027, flare: 0.022, open: 26 * DEG, skin: { near: /^(spine_03|neck_01)$/ } });
  // cap sleeves: cut wide and stiff at the hem
  t.both((side) => {
    t.on({ near: /^(clavicle|upperarm)_l$/ });
    const x0 = m.shoulderX - 0.105, x1 = m.shoulderX + 0.125;
    const off = (u: number, v: number) => 0.019 - 0.012 * smooth(0.16, 0, v) + 0.011 * Math.max(0, -Math.sin(u * TAU)) * (1 - v) + 0.026 * Math.pow(v, 1.8) * (0.75 + 0.25 * Math.cos(u * TAU)) + 0.003 * Math.sin(u * TAU * 4 + v * 5 + side) * v;
    t.shell(arm, jade, { h0: x0, h1: (u) => x1 + 0.018 * Math.cos(u * TAU), na: 32, nh: 10, off, th: 0.005, lining: facing });
    t.shell(arm, facing, { h0: (u) => x1 - 0.022 + 0.018 * Math.cos(u * TAU), h1: (u) => x1 + 0.002 + 0.018 * Math.cos(u * TAU), na: 32, nh: 3, off: (u) => off(u, 0.94) + 0.0035, th: 0.006, bevel: 0.002 });
    t.shell(arm, gold, { h0: (u) => x1 - 0.026 + 0.018 * Math.cos(u * TAU), h1: (u) => x1 - 0.021 + 0.018 * Math.cos(u * TAU), na: 32, nh: 3, off: (u) => off(u, 0.88) + 0.005, th: 0.005, bevel: 0.001 });
  });

  // ---- skirt, belt and sash. The skirt is open where the jacket is: over the left thigh.
  f.tasset(1.2 - TAU, 1.0, 0.235, jade, facing, { flare: 0.24, off: 0.033, pleats: [9, 0.014], na: 64, stiff: 0.22, tip: -0.03 });
  // a yoke under the belt that bends with the thighs, so that they do not come through the skirt
  t.on({ near: /^(pelvis|spine_01|thigh_.)$/ }).shell(f.hips, jade, { h0: f.beltY - 0.17, h1: f.beltY - 0.004, na: 44, nh: 9, off: 0.031, th: 0.004 });
  f.belt(soft, { h: 0.11, off: 0.026, y: f.beltY + 0.016 });
  for (const dy of [-0.034, 0.066]) f.belt(gold, { h: 0.005, off: 0.0295, y: f.beltY + dy });
  t.on('pelvis').box(0.074, 0.078, 0.014, gold, f.onBelt(-0.16, 0.03, 0.022), { b: 0.005 });
  t.box(0.046, 0.05, 0.007, belt, f.onBelt(-0.16, 0.039, 0.022), { b: 0.002 });
  t.box(0.012, 0.062, 0.006, gold, f.onBelt(-0.16, 0.042, 0.022, 0.7), { b: 0.002 });
  f.belt(sash, { h: 0.034, off: 0.045, y: f.beltY - 0.018, tilt: -0.012 }); f.belt(sash, { h: 0.024, off: 0.04, y: f.beltY + 0.004, tilt: -0.02 });
  t.on(HIPS);
  const K = f.onBelt(1.0, 0.06, -0.026);
  t.rock(K, [0.033, 0.028, 0.024], sash, 4, { detail: 2, rough: 0.05, square: 0.25 });
  t.tube([[-0.034, 0.016, -0.012], [-0.012, 0.02, 0.022], [0.012, -0.002, 0.028], [0.034, -0.018, -0.008]].map((p): V3 => { const v = new THREE.Vector3(...p).applyMatrix4(K); return [v.x, v.y, v.z]; }), 0.011, sash, { n: 12, sides: 7 });
  f.tasset(0.98, 1.36, 0.5, sash, gold, { flare: 0.24, off: 0.058, skew: -0.05, tip: 0.02, pleats: [2, 0.009], na: 12, stiff: 0.52 });
  f.tasset(0.7, 1.02, 0.31, { ...sash, shade: 0.82 }, gold, { flare: 0.36, off: 0.064, skew: 0.05, tip: 0.02, pleats: [2, 0.008], na: 10, stiff: 0.45 });

  // ---- hand wraps: a long strip wound up the forearm, criss-crossed over the hand, padded over the knuckles
  t.both(() => {
    t.on(FORE);
    const n = 13, x0 = m.wristX - 0.178, step = 0.0148;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * step, k = i % 3 === 0 ? 0.0025 : i % 3 === 1 ? 0 : 0.0012;
      t.shell(arm, linen, { h0: (u) => x + 0.006 * Math.sin(u * TAU + i * 0.6), h1: (u) => x + 0.0205 + 0.006 * Math.sin(u * TAU + i * 0.6 + 0.3), na: 22, nh: 3, off: (u) => 0.0075 + k + 0.002 * Math.sin(u * TAU + i * 2.1) + 0.003 * (1 - i / n), th: 0.0045, bevel: 0.0018, shade: () => 0.88 + 0.12 * ((i * 7) % 5) / 4 });
    }
    t.on('hand_l');
    const w = m.wristX;
    for (const [c, s] of [[0.024, 0.02], [0.044, -0.024], [0.062, 0.012]] as const) t.shell(arm, linen, { h0: (u) => w + c - 0.013 + s * Math.cos(u * TAU), h1: (u) => w + c + 0.013 + s * Math.cos(u * TAU), na: 24, nh: 3, off: 0.0065, th: 0.0045, bevel: 0.0018 });
    // the pad: a thick quilted band
    t.shell(arm, linen, { a0: -1.75, a1: 1.75, h0: w + 0.07, h1: w + 0.112, na: 20, nh: 6, off: (u, v) => 0.008 + 0.011 * Math.sin(u * PI) * Math.sin(v * PI) - 0.002 * Math.pow(Math.cos(u * PI * 8), 8), th: 0.014, bevel: 0.004 });
    t.shell(arm, sash, { h0: w + 0.005, h1: w + 0.016, na: 24, nh: 3, off: 0.011, th: 0.006, bevel: 0.002 });
  });
}

/**
 * Quip: nothing on her matches. One armoured shoulder, one long hip cloth, one bandolier, both hilts on the
 * same side, and on a mask without a face a single mark: an orange apostrophe over one eye.
 */
function quip(f: Fitting) {
  const { t, m, arm, leg } = f, coat = new CoatSurf(f.scan, f.torso, m);
  const graphite: Mat = { ...M.cloth, kind: Kind.Leather, rough: 0.6 }, scarlet: Mat = M.cloth2, shell: Mat = { ...M.plate, rough: 0.36, metal: 0.55, shade: 1.25, stitch: false };
  const black: Mat = { slot: Slot.Dark, kind: Kind.Leather, rough: 0.6, metal: 0, stitch: true }, red: Mat = { ...M.cloth2, kind: Kind.Paint, rough: 0.4, metal: 0.35 };
  const R = -1 as const, L = 1 as const;

  // ---- legs: one high boot plate, on the armoured side only
  const boot = f.boots({ top: mix(m.ankleY, m.kneeY, 0.7), upper: black, accent: graphite, cuff: 'fold', toe: shell, ease: 0.005, flare: 0.004, straps: [1.3] });
  f.kneePads(shell, black, 0.86, R);
  t.only(R, () => {
    t.on(SHIN).shell(boot, shell, { a0: (v) => -(52 - 10 * v) * DEG, a1: (v) => (52 - 10 * v) * DEG, h0: 1.2, h1: (u) => 1.86 + 0.1 * Math.sin(u * PI), na: 11, nh: 8, off: (u) => 0.012 + 0.008 * Math.sin(u * PI), th: 0.012, bevel: 0.004 });
    thighStrap(f, m.kneeY + 0.2, 0.034, 0.02, black, M.steel);
    // a flat case on the outside of the right thigh
    t.on('thigh_l').box(0.062, 0.1, 0.032, graphite, t.frame(leg, 1.62, m.kneeY + 0.2, 0.026), { b: 0.008 });
    t.box(0.066, 0.03, 0.036, black, t.frame(leg, 1.62, m.kneeY + 0.236, 0.026), { b: 0.006 });
  });
  t.only(L, () => { thighStrap(f, m.kneeY + 0.13, 0.02, -0.02, black, M.steel); thighStrap(f, m.kneeY + 0.17, 0.02, -0.02, black, M.steel); });

  // ---- the cropped jacket: closes off centre, one deep scarlet facing, a ribbed hem
  const y0 = m.chestY - 0.115, y1 = m.neckY - 0.004;
  const edge = (v: number) => mix(0.34, -0.5, Math.pow(v, 1.5));
  t.on(COAT);
  t.shell(coat, graphite, { a0: (v) => edge(v) - 0.02, a1: PI + 0.05, h0: (u) => y0 + 0.012 * Math.cos(u * PI), h1: y1, na: 26, nh: 16, off: 0.009, th: 0.005, bevel: 0.002 });
  t.shell(coat, graphite, { a0: -PI, a1: edge, h0: (u) => y0 + 0.012 * Math.cos((1 - u) * PI), h1: y1, na: 26, nh: 16, off: 0.0135, th: 0.006, bevel: 0.002 });
  t.shell(coat, scarlet, { a0: (v) => edge(mix(0.3, 1, v)) - 0.36 * smooth(0, 0.75, v), a1: (v) => edge(mix(0.3, 1, v)) + 0.012, h0: mix(y0, y1, 0.3), h1: y1, na: 7, nh: 12, off: 0.0185, th: 0.006, bevel: 0.002 });
  t.shell(coat, black, { h0: y0 - 0.026, h1: y0 + 0.008, na: 52, nh: 4, off: (u) => 0.0115 + 0.0015 * Math.cos(u * TAU * 26), th: 0.007, bevel: 0.002 });
  t.shell(coat, scarlet, { a0: 128 * DEG, a1: 232 * DEG, h0: (u) => mix(y0 + 0.03, m.armY - 0.05, Math.abs(u - 0.5) * 2), h1: m.armY - 0.03, na: 14, nh: 6, off: 0.0165, th: 0.005, bevel: 0.002 });
  // a scarlet panel over the bare-armed side's ribs, below the jacket
  const ribs = panelAt(t, f.torso, 0, m.chestY);
  ribs([[-150,-150],[-60,-172],[-18,-228],[-95,-246],[-160,-215]], red, 6, 5);
  ribs([[30,-150],[120,-138],[150,-190],[70,-236]], shell, 6, 5);

  // ---- arms: a padded sleeve on the left, plate on the right
  t.only(L, () => {
    t.on({ near: /^(clavicle|upperarm)_l$/ });
    for (let i = 0; i < 4; i++) t.shell(arm, i % 2 ? scarlet : graphite, { h0: m.shoulderX - 0.012 + i * 0.03, h1: m.shoulderX + 0.021 + i * 0.03, na: 24, nh: 4, off: (_u, v) => 0.009 + 0.006 * Math.sin(v * PI), th: 0.007, bevel: 0.002 });
  });
  f.gloves({ len: 0.13, body: black, edge: scarlet, plate: graphite, flare: 0.005, bands: 1, side: L });
  f.gloves({ len: 0.2, body: shell, edge: black, plate: shell, flare: 0.016, thick: 0.009, side: R });
  t.only(R, () => {
    t.on('upperarm_l');
    const c = arm.centre(m.shoulderX + 0.05), r = arm.radius(0, m.shoulderX + 0.07);
    // four broad overlapping lames, the top one turned up beside the neck
    for (let i = 3; i >= 0; i--) {
      const s = new BallSurf([m.shoulderX - 0.004 + i * 0.044, c[0] - 0.006, c[1]], [0.098 - i * 0.006, r + 0.05 - i * 0.007, r + 0.047 - i * 0.006], 'y', 0.78);
      t.shell(s, i === 1 ? red : shell, { h0: 0.02, h1: (u) => (88 - 16 * Math.abs(Math.cos(u * TAU))) * DEG, na: 26, nh: 8, off: 0, th: 0.007, lining: true, bevel: 0.003 });
      t.shell(s, black, { h0: (u) => (80 - 16 * Math.abs(Math.cos(u * TAU))) * DEG, h1: (u) => (90 - 16 * Math.abs(Math.cos(u * TAU))) * DEG, na: 26, nh: 3, off: 0.0025, th: 0.008, bevel: 0.002 });
    }
    t.on('clavicle_l').shell(new BallSurf([m.shoulderX - 0.03, c[0] + r - 0.012, c[1] - 0.004], [0.05, 0.075, 0.095], 'y', 0.75), shell, { a0: PI + 0.35, a1: TAU - 0.35, h0: 0.5, h1: 1.75, na: 12, nh: 6, off: 0, th: 0.009, lining: true, bevel: 0.003 });
  });

  // ---- the bandolier: over the right shoulder, under the left arm. Seven small throwing knives in front.
  t.on(COAT);
  const loop: [number, number][] = [[-0.78, m.armY + 0.012], [-0.5, m.emblemY + 0.012], [-0.08, m.chestY + 0.005], [0.42, m.chestY - 0.092], [1.0, f.beltY + 0.112], [1.7, f.beltY + 0.098], [2.5, m.chestY - 0.09], [3.2, m.chestY + 0.02], [3.85, m.armY - 0.015], [4.45, m.armY + 0.045], [5.05, m.armY + 0.05]];
  const line = onto(coat, loop, 0.0235), mid = new THREE.Vector3(0, m.chestY, 0);
  t.strap(line, 0.042, { ...M.leather, shade: 1.25 }, { closed: true, n: 64, th: 0.007, off: 0.001, free: (p) => { const v = new THREE.Vector3(p[0] - mid.x, Math.max(0, p[1] - m.armY) * 2.4, p[2] - mid.z).normalize(); return [v.x, v.y, v.z]; } });
  const path = new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(...p)), true, 'centripetal');
  for (let i = 0; i < 7; i++) {
    const u = 0.028 + i * 0.041, p = path.getPointAt(u), g = path.getTangentAt(u), z = new THREE.Vector3(p.x, 0, p.z - mid.z).normalize(), x = g.addScaledVector(z, -g.dot(z)).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    // blades point down and outwards, handles up
    const F = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p.x + z.x * 0.003, p.y, p.z + z.z * 0.003).multiply(place(0, 0, 0, 0, 0, 0.3));
    t.box(0.018, 0.034, 0.008, scarlet, F.clone().multiply(place(0, 0, 0.002)), { b: 0.002 });
    t.prism([[-0.007, -0.012], [0, -0.052], [0.007, -0.012]], 0.004, M.steel, F, { b: 0.001, back: true });
    t.box(0.009, 0.036, 0.008, M.dark, F.clone().multiply(place(0, 0.03, 0.002)), { b: 0.002 });
    t.lathe([[0.007, -0.003], [0.007, 0.003]], 8, M.steel, F.clone().multiply(place(0, 0.05, 0.002, PI / 2)));
  }

  // ---- hips: a slung belt, one long cloth on the left
  f.belt(black, { h: 0.05, off: 0.012, y: f.beltY + 0.01 });
  f.belt(graphite, { h: 0.034, off: 0.017, y: f.beltY - 0.012, tilt: -0.022 });
  t.on('pelvis').box(0.05, 0.042, 0.012, M.steel, f.onBelt(-0.3, 0.02, 0.008), { b: 0.004 });
  t.box(0.028, 0.02, 0.008, black, f.onBelt(-0.3, 0.026, 0.008), { b: 0.002 });
  f.tasset(0.62, 2.35, 0.53, scarlet, M.clothTrim, { flare: 0.22, off: 0.02, skew: -0.2, tip: 0.06, pleats: [4, 0.012], na: 28, stiff: 0.16 });
  f.tasset(0.5, 1.95, 0.2, graphite, black, { flare: 0.24, off: 0.036, skew: -0.1, tip: 0.03, na: 16, stiff: 0.25 });
  for (const a of [-0.78, -1.2]) f.pouch(a, 0.046, 0.054, black);

  // ---- two blades, one above the other across the small of the back, both hilts to her right
  t.on({ near: /^(pelvis|spine_01)$/ });
  for (const [i, dy, tip] of [[0, 0.012, 0.24], [1, 0.068, 0.2]] as const) {
    const back: V3 = [0, 0, 0]; f.hips.pt(PI, f.beltY + dy, 0.034 + i * 0.004, back);
    const B = place(0, back[1], back[2], 0, 0, PI / 2 + 0.1 + i * 0.05); // local +y runs to her right
    t.lathe([[0.004, -tip - 0.02], [0.017, -tip], [0.021, -0.05], [0.0225, 0.13]], 12, black, B, { sz: 0.5 });
    t.lathe([[0.0235, 0.112], [0.0235, 0.132]], 12, M.steel, B, { sz: 0.6 });
    t.lathe([[0.0195, -tip + 0.02], [0.0205, -tip + 0.036]], 12, scarlet, B, { sz: 0.55 });
    for (const y of [-0.08, 0.06]) t.box(0.05, 0.02, 0.026, graphite, B.clone().multiply(place(0, y, 0)), { b: 0.004 });
    t.box(0.062, 0.012, 0.022, M.steel, B.clone().multiply(place(0, 0.143, 0)), { b: 0.004 });
    t.lathe([[0.0115, 0.148], [0.0135, 0.2], [0.0115, 0.262]], 9, M.clothTrim, B, { soft: true });
    for (let k = 0; k < 4; k++) t.lathe([[0.0145, 0.162 + k * 0.024], [0.0145, 0.169 + k * 0.024]], 9, black, B);
    t.lathe([[0.012, 0.258], [0.017, 0.268], [0.013, 0.282], [0, 0.285]], 9, M.steel, B);
  }

  // ---- scarf at the throat
  t.on({ near: /^(neck_01|spine_03|clavicle_.)$/ });
  const n0 = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
  for (const [y, r, w, tilt] of [[m.neckY - 0.006, 0.036, 0.025, 0.036], [m.neckY + 0.026, 0.022, 0.021, -0.014]] as const) {
    const S = { pt: (a: number, h: number, off: number, o: V3) => { const q = n0 + r + (w + off) * Math.cos(h) + 0.004 * Math.sin(a * 5 + h * 3); o[0] = Math.sin(a) * q; o[1] = y - tilt * Math.cos(a) + (w * 1.05 + off) * Math.sin(h); o[2] = cz + 0.006 + Math.cos(a) * q; } };
    t.shell(S, M.clothTrim, { h0: -PI * 0.95, h1: PI * 0.95, na: 30, nh: 9, off: 0, th: 0.001, bevel: 0, shade: (_u, v) => 0.7 + 0.3 * Math.sin(v * PI) });
  }

  // ---- the mask
  const [hx, hy, hz] = f.headR, k = hy + 0.012;
  const mask = new BallSurf([0, f.headC[1], f.headC[2]], [hx + 0.009, k, hz + 0.014], 'y', 0.96);
  const chin = (p: V3) => { const j = smooth(m.eyeY - 0.02, m.chinY - 0.01, p[1]); p[0] *= 1 - 0.12 * j; if (p[2] > f.headC[2]) p[2] -= 0.006 * j; };
  const at = (y: number) => Math.acos(clamp((y - f.headC[1]) / k, -1, 1));
  t.on('Head');
  t.shell(mask, shell, { h0: 0.004, h1: PI - 0.01, off: 0, na: 44, nh: 26, th: 0.004, bevel: 0, warp: chin });
  // jaw: a separate darker plate, cut in one low curve from ear to ear
  const jaw = (u: number) => at(m.eyeY - 0.03 + 0.03 * Math.pow(Math.abs(2 * u - 1), 2));
  t.shell(mask, M.dark, { a0: -1.72, a1: 1.72, h0: jaw, h1: PI - 0.25, off: (u) => 0.005 + 0.004 * Math.sin(u * PI), na: 30, nh: 10, th: 0.007, bevel: 0.002, warp: chin });
  // visor: a hair of light that goes all the way from temple to temple without a break
  const band = (a: number, b: number, w: number, off: number, mat: Mat) => t.shell(mask, mat, { a0: -w, a1: w, h0: at(m.eyeY + b), h1: at(m.eyeY + a), off, na: 34, nh: 3, th: 0.005, bevel: 0.0015, warp: chin });
  band(-0.014, 0.016, 1.78, 0.003, M.dark); band(-0.0045, 0.0055, 1.72, 0.0065, { ...M.glow, glow: 1.9 });
  // her mark, over the left eye
  const F = (p: V3): V3 => { const q: V3 = [0, 0, 0]; mask.pt(0.42 + p[0] / 0.1, at(m.eyeY + 0.052 + p[1]), 0.001 + p[2], q); chin(q); return q; };
  t.prism([[-0.0095, 0.012], [-0.009, -0.001], [-0.001, -0.004], [-0.008, -0.019], [0.003, -0.012], [0.0095, 0.0], [0.009, 0.012], [0, 0.0165]], 0.003, M.clothTrim, I, { warp: F, b: 0.0008 });
  f.hideHead = true;
}

/**
 * Raze: charcoal plate cut from something bigger and welded shut round a man, held with copper. The rift has
 * got in: talons of crystal grow out of the forearms, and a cluster of it has burst one shoulder guard open.
 */
function raze(f: Fitting) {
  const { t, m, arm, leg, torso } = f, coat = new CoatSurf(f.scan, torso, m);
  const iron: Mat = { slot: Slot.Cloth, kind: Kind.Paint, rough: 0.46, metal: 0.62, shade: 1.1 }, under: Mat = { ...M.cloth2, kind: Kind.Rubber, rough: 0.8 }, slab: Mat = { ...iron, shade: 0.72 };
  const copper: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.36, metal: 0.85 }, ice: Mat = { slot: Slot.Glow, kind: Kind.Plain, rough: 0.12, metal: 0.05, glow: 0.3 };
  const R = -1 as const;

  // ---- legs
  const boot = f.boots({ top: mix(m.ankleY, m.kneeY, 0.8), upper: under, accent: copper, heavy: true, cuff: 'plain', toe: iron, ease: 0.014, flare: 0.01 });
  t.both(() => {
    t.on(SHIN);
    t.shell(boot, iron, { a0: (v) => -(66 - 8 * v) * DEG, a1: (v) => (66 - 8 * v) * DEG, h0: 1.12, h1: (u) => 1.86 + 0.12 * (1 - Math.abs(u - 0.5) * 2), na: 9, nh: 6, off: (u) => 0.014 + 0.02 * (1 - Math.abs(u - 0.5) * 2), th: 0.016, bevel: 0.005 });
    for (const y of [1.24, 1.68]) { t.shell(boot, copper, { h0: y - 0.03, h1: y + 0.03, na: 26, nh: 3, off: (u) => 0.019 + 0.021 * clamp(1 - Math.min(u, 1 - u) * 5.6, 0, 1), th: 0.011, bevel: 0.003 }); rivets(t, boot, [[-0.95, y], [-0.5, y], [0.5, y], [0.95, y]], 0.024, M.steel, 0.006); }
    t.on('thigh_l');
    const y0 = m.kneeY + 0.098, y1 = m.thighY - 0.09;
    t.shell(leg, under, { h0: y0 - 0.01, h1: y1, na: 24, nh: 6, off: 0.006, th: 0.005 });
    t.shell(leg, iron, { a0: -46 * DEG, a1: 118 * DEG, h0: (u) => y0 + 0.012 + 0.03 * Math.abs(u - 0.4), h1: (u) => y1 - 0.045 + 0.06 * u, na: 14, nh: 8, off: (u, v) => 0.017 + 0.008 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.014, bevel: 0.005 });
    t.shell(leg, copper, { h0: y0 + 0.052, h1: y0 + 0.077, na: 28, nh: 3, off: (u) => 0.013 + 0.014 * smooth(0.42, 0.3, Math.abs(u - 0.1 - (u > 0.6 ? 1 : 0))), th: 0.009, bevel: 0.003 });
    rivets(t, leg, [[-0.45, y0 + 0.064], [0.4, y0 + 0.064], [1.2, y0 + 0.064], [1.75, y0 + 0.064]], 0.0275, M.steel, 0.006);
  });
  f.kneePads(iron, copper, 1.2);

  // ---- trunk: a boiler of a breastplate over three broad bands
  t.on({ near: /^(pelvis|spine_0\d)$/ });
  const b0 = f.beltY + 0.03, b1 = m.chestY - 0.035;
  t.shell(torso, under, { h0: b0 - 0.02, h1: b1 + 0.03, na: 36, nh: 8, off: 0.008, th: 0.006 });
  for (let i = 0; i < 3; i++) {
    const y = mix(b0, b1, i / 3), y2 = mix(b0, b1, (i + 1) / 3) + 0.012;
    t.shell(torso, i === 1 ? slab : iron, { h0: y, h1: y2, na: 40, nh: 4, off: (_u, v) => 0.0165 + i * 0.002 + 0.008 * (1 - v), th: 0.011, bevel: 0.004 });
    t.shell(torso, copper, { h0: y - 0.001, h1: y + 0.012, na: 40, nh: 3, off: 0.0275 + i * 0.002, th: 0.008, bevel: 0.0025 });
    rivets(t, torso, [0.25, 0.75, 1.25, -0.25, -0.75, -1.25, 2.2, 2.75, -2.2, -2.75].map((a) => [a + 0.12 * i, y + 0.026] as const), 0.023 + i * 0.002, M.steel, 0.005);
  }
  t.on(COAT);
  const c0 = m.chestY - 0.05, c1 = m.neckY - 0.012;
  t.shell(coat, slab, { h0: c0, h1: c1, na: 44, nh: 12, off: 0.014, th: 0.009, bevel: 0.003 });
  // breast: two plates of different size, butted together off centre and welded
  const seam = (v: number) => 0.2 - 0.34 * v;
  t.shell(coat, iron, { a0: -1.2, a1: (v) => seam(v) - 0.012, h0: (u) => c0 + 0.012 + 0.03 * (1 - u), h1: (u) => c1 - 0.03 - 0.035 * (1 - u), na: 12, nh: 9, off: (u, v) => 0.024 + 0.014 * Math.sin(Math.min(1, u * 1.25) * PI) * Math.sin(v * PI), th: 0.014, bevel: 0.005 });
  t.shell(coat, iron, { a0: (v) => seam(v) + 0.012, a1: 1.2, h0: (u) => c0 + 0.012 + 0.03 * u, h1: (u) => c1 - 0.03 - 0.035 * u, na: 10, nh: 9, off: (u, v) => 0.024 + 0.014 * Math.sin(Math.min(1, (1 - u) * 1.25) * PI) * Math.sin(v * PI), th: 0.014, bevel: 0.005, shade: () => 0.88 });
  const bead = (s: Surf, pts: readonly (readonly [number, number])[], off: number, r = 0.0048) => { const q = new THREE.CatmullRomCurve3(onto(s, pts, off).map((p) => new THREE.Vector3(...p)), false, 'centripetal'), n = Math.max(4, Math.round(q.getLength() / 0.0085)); for (let i = 0; i <= n; i++) { const p = q.getPointAt(i / n); t.lathe([[r, -0.002], [r * 0.8, r * 0.7], [0, r]], 6, copper, new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(p.x, 0, p.z + 0.02).normalize()), new THREE.Vector3(1, 1, 1)), { soft: true }); } };
  bead(coat, Array.from({ length: 6 }, (_, i) => [seam(0.08 + i * 0.16), mix(c0, c1, 0.08 + i * 0.16)] as const), 0.031);
  bead(coat, [[-1.05, m.chestY + 0.03], [-0.72, m.chestY + 0.055], [-0.46, m.chestY + 0.02]], 0.0385, 0.004); // an old split, closed
  t.shell(coat, copper, { a0: -1.26, a1: 1.26, h0: c0 - 0.004, h1: c0 + 0.02, na: 26, nh: 3, off: 0.0325, th: 0.014, bevel: 0.004 });
  rivets(t, coat, [-1.1, -0.8, -0.5, -0.2, 0.1, 0.4, 0.7, 1.0].map((a) => [a, c0 + 0.008] as const), 0.033, M.steel, 0.006);
  for (const s of [-1, 1]) t.shell(coat, iron, { a0: s > 0 ? 1.95 : -PI + 0.03, a1: s > 0 ? PI - 0.03 : -1.95, h0: c0 + 0.01, h1: c1 - 0.035, na: 10, nh: 8, off: (u, v) => 0.024 + 0.012 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.013, bevel: 0.005 });
  t.shell(coat, copper, { a0: PI - 0.05, a1: PI + 0.05, h0: c0, h1: c1 - 0.02, na: 5, nh: 7, off: 0.034, th: 0.016, bevel: 0.004 });
  f.collar(iron, copper, { h: 0.03, gap: 0.034, flare: 0.026 });

  // ---- hips
  f.belt(under, { h: 0.08, off: 0.016 }); f.belt(copper, { h: 0.02, off: 0.022, y: f.beltY + 0.026 }); f.belt(copper, { h: 0.012, off: 0.022, y: f.beltY - 0.03 });
  t.on('pelvis').box(0.11, 0.082, 0.024, iron, f.onBelt(0, 0.022), { b: 0.008 });
  t.box(0.07, 0.012, 0.01, copper, f.onBelt(0, 0.035, 0.016), { b: 0.003 }); t.box(0.07, 0.012, 0.01, copper, f.onBelt(0, 0.035, -0.016), { b: 0.003 });
  t.both(() => {
    f.tasset(0.62, 1.5, 0.165, iron, copper, { off: 0.036, th: 0.01, tip: 0.02, na: 10, stiff: 0.2, flare: 0.2 });
    f.tasset(1.56, 2.5, 0.185, slab, copper, { off: 0.033, th: 0.01, tip: 0.02, na: 10, stiff: 0.2, flare: 0.2 });
  });
  f.tasset(-0.36, 0.36, 0.25, under, copper, { off: 0.016, tip: 0.03, stiff: 0.2 });

  // ---- arms and talons
  t.both((side) => {
    t.on('upperarm_l');
    t.shell(arm, under, { h0: m.shoulderX + 0.02, h1: m.elbowX - 0.035, na: 22, nh: 6, off: 0.006, th: 0.005 });
    t.shell(arm, copper, { h0: m.elbowX - 0.075, h1: m.elbowX - 0.052, na: 24, nh: 3, off: 0.013, th: 0.011, bevel: 0.004 });
    t.on('lowerarm_l');
    const x0 = m.wristX - 0.192, x1 = m.wristX - 0.006;
    t.shell(arm, iron, { h0: x0, h1: x1, na: 12, nh: 6, off: (_u, v) => 0.028 - 0.011 * v, th: 0.014, bevel: 0.005, lining: true });
    for (const [x, w] of [[x0 - 0.004, 0.024], [x0 + 0.1, 0.016], [x1 - 0.018, 0.022]] as const) t.shell(arm, copper, { h0: x, h1: x + w, na: 24, nh: 3, off: 0.0335 - 0.011 * ((x - x0) / (x1 - x0)), th: 0.012, bevel: 0.004 });
    rivets(t, arm, [0.9, 1.7, 2.5, -0.9, -1.7, -2.5].map((a) => [a, x0 + 0.008] as const), 0.034, M.steel, 0.006);
    t.on('hand_l');
    t.shell(arm, iron, { a0: -72 * DEG, a1: 72 * DEG, h0: m.wristX + 0.012, h1: m.wristX + 0.088, na: 9, nh: 5, off: (u) => 0.01 + 0.006 * Math.sin(u * PI), th: 0.01, bevel: 0.004 });
    t.shell(arm, copper, { a0: -84 * DEG, a1: 84 * DEG, h0: m.wristX + 0.084, h1: m.wristX + 0.108, na: 12, nh: 4, off: 0.016, th: 0.013, bevel: 0.004 });
    // the housings sit on the back of the forearm; the long talon is on the thumb side
    t.on('lowerarm_l');
    const xh = m.wristX - 0.066, [cy, cz] = arm.centre(xh), y = cy + arm.radius(0, xh) + 0.037;
    for (const [dz, len, r, seed] of [[0.027, 0.43, 0.0205, 3], [-0.025, 0.31, 0.0185, 8]] as const) {
      const H = place(xh, y - 0.004, cz + dz, 0, -dz * 1.3, -0.035);
      t.box(0.125, 0.05, 0.043, slab, H, { b: 0.01 });
      t.box(0.022, 0.058, 0.05, copper, H.clone().multiply(place(0.054, 0, 0)), { b: 0.006 });
      crystal(t, H.clone().multiply(place(0.045, 0, 0, 0, 0, -PI / 2)), r, len, ice, { sides: 6, flat: 0.62, lean: 0.03, seed: seed + side });
      // splinters round its root
      for (let i = 0; i < 3; i++) crystal(t, H.clone().multiply(place(0.05, 0.012 - i * 0.008, (i - 1) * 0.014, (i - 1) * 0.35, 0, -PI / 2 + 0.3 - i * 0.12)), 0.0065, 0.055 + 0.018 * i, ice, { sides: 5, seed: seed + i * 5 });
    }
  });

  // ---- shoulders: a whole guard on the left, a burst one on the right
  const c = arm.centre(m.shoulderX + 0.05), r = arm.radius(0, m.shoulderX + 0.07);
  const guard = (i: number) => new BallSurf([m.shoulderX + 0.006 + i * 0.05, c[0] - 0.008, c[1]], [0.112 - i * 0.008, r + 0.05 - i * 0.009, r + 0.046 - i * 0.008], 'y', 0.66);
  t.both((side) => {
    t.on('upperarm_l');
    for (let i = 2; i >= 0; i--) {
      const s = guard(i), low = (u: number) => 86 - 12 * Math.abs(Math.cos(u * TAU));
      // the top plate of the right one is torn open round the cluster
      const from = side < 0 && i === 0 ? (u: number) => (30 + 9 * Math.sin(u * TAU * 5) + 5 * Math.sin(u * TAU * 8 + 1)) * DEG : 0.02;
      t.shell(s, i === 1 ? slab : iron, { h0: from, h1: (u) => low(u) * DEG, na: side < 0 && i === 0 ? 40 : 24, nh: 7, off: 0, th: 0.012, lining: true, bevel: 0.004 });
      t.shell(s, copper, { h0: (u) => (low(u) - 9) * DEG, h1: (u) => (low(u) + 2) * DEG, na: 24, nh: 3, off: 0.004, th: 0.012, bevel: 0.004 });
      if (i === 0) rivets(t, s, [0.5, 1.2, 1.9, 2.6].map((a) => [a, (low(a / TAU) - 15) * DEG] as const), 0.004, M.steel, 0.007);
    }
  });
  t.only(R, () => {
    t.on('upperarm_l');
    const root = new THREE.Vector3(m.shoulderX - 0.004, c[0] + r - 0.004, c[1]);
    for (const [out, fwd, len, w, seed] of [[0.12, -0.08, 0.235, 0.042, 1], [0.7, 0.14, 0.16, 0.035, 2], [-0.4, 0.12, 0.13, 0.028, 3], [0.4, 0.72, 0.125, 0.029, 4], [0.36, -0.74, 0.17, 0.034, 5], [1.15, -0.25, 0.1, 0.026, 6], [-0.2, -0.6, 0.095, 0.022, 7]] as const) {
      // leaning towards the neck at rest, which is up and outwards once the arm hangs
      const d = new THREE.Vector3(Math.sin(out - 0.62), Math.cos(out - 0.62), Math.sin(fwd)).normalize();
      crystal(t, new THREE.Matrix4().compose(root.clone().addScaledVector(d, 0.012).add(new THREE.Vector3(out * 0.05, -Math.abs(out) * 0.018, fwd * 0.045)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d), new THREE.Vector3(1, 1, 1)), w, len, ice, { sides: 6, lean: 0.012, seed });
    }
  });

  // ---- the helm: flat plates in millimetres from the eyes, from the front to the back seam
  t.on({ near: /^(neck_01|spine_03)$/ });
  t.shell(new NeckSurf(() => f.headC[2] - 0.012, () => 0.064, () => 0.066), under, { h0: m.neckY - 0.03, h1: m.eyeY - 0.075, na: 22, nh: 5, off: 0, th: 0.008 });
  t.on('Head');
  const H = place(0, m.eyeY, f.headC[2]).multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001));
  const P = (z: number, y: number, k: number): V3[] => [[0, y, 128 * z], [44, y, 122 * z], [84, y, 72 * z], [102, y, 8], [100, y, -62], [62, y, -116], [0, y, -126]].map(([a, b, d]): V3 => [a * k, b, d * (d < 0 ? k : 1)]);
  const rows: V3[][] = [P(0.8, -132, 0.74), P(0.93, -112, 0.86), P(1, -36, 1), P(1.02, -14, 1), P(1.02, 13, 1), P(1.03, 30, 1), P(0.95, 78, 0.95), P(0.68, 112, 0.7), P(0.3, 122, 0.34)];
  t.both(() => {
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < 6; j++) {
      const a = rows[i], b = rows[i + 1], slit = i === 3 && j < 3;
      const q: V3[] = [a[j], a[j + 1], b[j + 1], b[j]];
      if (!slit) { t.polys([q], iron, H, undefined, [1, 0.86, 1.1, 0.8, 0.95, 0.8][j] * (i > 5 ? 0.9 : 1)); continue; }
      // the slit: one straight line of light, set back between dark lips
      const back = q.map(([x, y, z]): V3 => [x * 0.93, y, z * 0.93]), lip = (y: number, k: number) => back.map(([x, , z], n): V3 => [x, n < 2 ? y - k : y + k, z]);
      t.polys([lip(0, 13.5)], M.dark, H); t.polys([lip(0, 5).map(([x, y, z]): V3 => [x * 1.012, y, z * 1.012])], { ...M.glow, glow: 1.9 }, H);
      t.polys([[q[0], q[1], back[1], back[0]].reverse(), [q[3], q[2], back[2], back[3]]], slab, H, undefined, 0.5);
    }
    t.polys([rows[rows.length - 1]], iron, H, undefined, 0.85); t.polys([rows[0].slice().reverse()], under, H);
  });
  // a copper strap round the brow, riveted, and a welded seam that runs over the crown off centre
  const plate = (y: number, k: number): V3[] => { const h = P(1.03, y, 1).map(([a, b, d]): V3 => [a * k, b, d * k]); return [...h, ...h.slice(1, -1).reverse().map(([a, b, d]): V3 => [-a, b, d])]; };
  const ring = (ya: number, yb: number, k: number, mat: Mat) => { const lo = plate(ya, k), hi = plate(yb, k), li = plate(ya, k * 0.95), ui = plate(yb, k * 0.95), n = lo.length; for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.polys([[lo[i], lo[j], hi[j], hi[i]], [hi[i], hi[j], ui[j], ui[i]], [li[i], li[j], lo[j], lo[i]]], mat, H); } };
  ring(19, 35, 1.035, copper); ring(-31, -19, 1.03, copper);
  const stud = (x: number, y: number, z: number) => t.lathe([[5.2, -2], [4.6, 2.4], [2.2, 4], [0, 4.4]], 7, M.steel, H.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, 0, z).normalize()), new THREE.Vector3(1, 1, 1))), { soft: true });
  for (const s of [-1, 1]) for (const [x, z] of [[20, 135], [66, 105], [98, 44], [105, -28], [84, -94], [24, -128]] as const) { stud(x * s, 27, z); if (z > 40) stud(x * s, -25, z - 1); }
  const crown = new THREE.CatmullRomCurve3([[38, 130.5], [78, 121], [111, 87], [121.5, 40]].map(([y, z], i) => new THREE.Vector3(26 - 4 * i, y, z)), false, 'centripetal');
  for (let i = 0; i <= 16; i++) { const p = crown.getPointAt(i / 16), n = new THREE.Vector3(0, Math.max(0, p.y - 60) * 1.5, p.z).normalize(); t.lathe([[4.4, -2.5], [3.6, 2.4], [0, 3.8]], 6, copper, H.clone().multiply(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), new THREE.Vector3(1, 1, 1))), { soft: true }); }
  // the grille: a dark box let into the lower face, with six upright bars
  const G = H.clone().multiply(place(0, -74, 122, 0.06));
  t.prism([[-41, -29], [41, -29], [41, 29], [-41, 29]], 7, copper, G, { b: 2, holes: [[[-34, -22], [34, -22], [34, 22], [-34, 22]]], back: true });
  t.polys([[[-35, -23, 1.6], [35, -23, 1.6], [35, 23, 1.6], [-35, 23, 1.6]]], M.dark, G);
  for (let i = 0; i < 6; i++) t.box(5.4, 46, 5, slab, G.clone().multiply(place(-28 + i * 11.2, 0, 4.4)), { b: 1.4 });
  t.both(() => { for (let i = 0; i < 3; i++) t.box(4, 7, 34, M.dark, H.clone().multiply(place(96 - i * 0.6, -52 - i * 15, 6, 0, -0.18, 0.1)), { b: 1.2 }); });
  f.hideHead = true;
}

/**
 * Kiln: a giant of fired clay. Nothing covers the torso, so the body itself is the costume:
 * a web of cracks that glow from inside, a few of them mended with gold, an iron yoke left
 * from whatever held him, broken shackles, a scorched apron and rope.
 */
function kiln(f: Fitting) {
  const { t, m, torso, arm } = f;
  const iron: Mat = { slot: Slot.Metal, kind: Kind.Brushed, rough: 0.55, metal: 0.8 }, gold: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.24, metal: 0.95 };
  const rope: Mat = { slot: Slot.Extra, kind: Kind.Knit, rough: 0.9, metal: 0 }, ember: Mat = { ...M.glow, glow: 2.2 };
  let seed = 7;
  const r = () => { const v = Math.sin(seed++ * 127.1 + 31.7) * 43758.5453; return v - Math.floor(v); };

  f.boots({ top: mix(m.ankleY, m.kneeY, 0.34), upper: M.leather, accent: iron, heavy: true, cuff: 'fold', straps: [1.25, 1.6], toe: iron, ease: 0.012 });
  // Rope wound three times round the waist over a broad scorched belt, and the apron it holds.
  f.belt(M.leather, { h: 0.105, off: 0.016, y: f.beltY + 0.012 });
  for (const [dy, k] of [[-0.022, 0.006], [0.01, -0.005], [0.042, 0.004]] as const) f.belt(rope, { h: 0.02, off: 0.027, y: f.beltY + dy, tilt: k });
  t.on('pelvis').prism(circle(0.036, 8), 0.012, iron, f.onBelt(0.42, 0.032, 0.008), { b: 0.004, holes: [circle(0.02, 8)] });
  f.tasset(-0.62, 0.5, 0.36, M.leather, iron, { off: 0.016, skew: 0.07, tip: 0.05, pleats: [2, 0.008], na: 22, stiff: 0.2 });
  f.tasset(2.2, 4.08, 0.3, M.cloth2, null, { off: 0.012, tip: 0.09, skew: -0.06, pleats: [4, 0.01], na: 20 });
  // Trousers torn off at the knee: ragged strips over each shin.
  t.both((side) => {
    t.on({ near: /^(calf|thigh)_l$/ });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + 0.2 * side, len = 0.05 + 0.09 * r();
      t.shell(f.leg, M.cloth, { a0: a - 0.36, a1: a + 0.36, h0: (u) => m.kneeY - 0.03 - len * (1 - Math.pow(Math.abs(u - 0.5) * 2, 1.6)), h1: m.kneeY + 0.03, na: 5, nh: 4, off: 0.006, th: 0.004, lining: true });
    }
    // Shackles: a broad iron cuff with a hasp, and what is left of the chain.
    t.on(FORE);
    t.shell(arm, iron, { h0: m.wristX - 0.085, h1: m.wristX - 0.012, na: 24, nh: 4, off: 0.011, th: 0.013, bevel: 0.004 });
    for (const x of [m.wristX - 0.083, m.wristX - 0.024]) t.shell(arm, M.dark, { h0: x, h1: x + 0.01, na: 24, nh: 3, off: 0.017, th: 0.006, bevel: 0.002 });
    const hasp = t.frame(arm, PI * 0.5, m.wristX - 0.048, 0.024);
    t.box(0.03, 0.044, 0.02, iron, hasp, { b: 0.005 });
    for (let i = 0; i < (side > 0 ? 4 : 2); i++) {
      const L = hasp.clone().multiply(place(0, 0, 0.022 + i * 0.03, i % 2 ? PI / 2 : 0, 0, 0.3 * i));
      const e = L.elements, at = (c: number, s: number): V3 => [e[12] + e[0] * c + e[8] * s, e[13] + e[1] * c + e[9] * s, e[14] + e[2] * c + e[10] * s];
      t.tube(Array.from({ length: 8 }, (_, k) => at(Math.cos((k / 8) * TAU) * 0.014, Math.sin((k / 8) * TAU) * 0.021)), 0.0048, iron, { n: 16, sides: 5, closed: true });
    }
  });
  // The yoke: a heavy iron ring that lies on the shoulders, cracked open at the front, two staples at the back.
  f.collar(iron, M.dark, { h: 0.034, gap: 0.05, flare: 0.03, open: 26 * DEG });
  t.on('spine_03').both(() => t.box(0.03, 0.05, 0.03, iron, place(0.07, m.neckY + 0.012, -0.135, 0.3), { b: 0.006 }));

  // ---- the cracks. Each wanders over the body from where it started and may fork; a few have been mended with gold.
  const crack = (pt: (a: number, h: number, off: number, out: V3) => void, a: number, h: number, da: number, dh: number, steps: number, lo: number, hi: number, wide: number, mat: Mat, depth = 0) => {
    const path: V3[] = [];
    for (let i = 0; i <= steps; i++) {
      const p: V3 = [0, 0, 0]; pt(a, clamp(h, lo, hi), 0.0025, p); path.push(p);
      if (depth < 2 && i > 1 && i < steps - 1 && r() < 0.3) crack(pt, a, h, da * (r() < 0.5 ? -1.6 : 1.9) + (r() - 0.5) * 0.1, dh * (0.4 + r()), 2 + Math.floor(r() * 3), lo, hi, wide * 0.7, mat, depth + 1);
      a += da * (0.5 + r()) + (r() - 0.5) * 0.09; h += dh * (0.5 + r()) + (r() - 0.5) * 0.02;
    }
    t.tube(path, wide, mat, { n: steps * 3, sides: 5 });
  };
  const lo = f.beltY + 0.075, hi = m.neckY - 0.03;
  t.on(TORSO);
  // (angle 0 is the breastbone; they start high and run down and round)
  for (const [a, h, da, dh, n] of [[0.1, m.emblemY + 0.06, 0.05, -0.05, 7], [-0.55, m.emblemY + 0.02, -0.07, -0.045, 6], [0.7, m.chestY - 0.02, 0.09, -0.05, 6], [-0.2, m.chestY - 0.1, 0.06, -0.04, 5],
    [1.35, m.emblemY, 0.12, -0.035, 6], [-1.5, m.chestY, -0.1, -0.05, 5], [2.6, m.emblemY + 0.05, 0.1, -0.06, 7], [-2.7, m.emblemY - 0.02, -0.09, -0.055, 6], [3.1, m.chestY - 0.06, 0.05, -0.05, 5]] as const)
    crack((x, y, o, out) => torso.pt(x, y, o, out), a, h, da, dh, n, lo, hi, 0.0034, ember);
  for (const [a, h, da, dh, n] of [[-0.05, m.emblemY + 0.085, -0.11, -0.03, 6], [0.95, m.emblemY + 0.03, -0.04, -0.07, 5], [-2.2, m.emblemY + 0.06, 0.13, -0.03, 6]] as const)
    crack((x, y, o, out) => torso.pt(x, y, o, out), a, h, da, dh, n, lo, hi, 0.0058, gold, 2);
  // down both arms, not the same on each
  for (const side of [1, -1] as const) t.only(side, () => {
    t.on({ near: /^(upperarm|lowerarm)_l$/ });
    const x0 = m.shoulderX + 0.05, x1 = m.wristX - 0.1;
    for (let i = 0; i < 4; i++) crack((a, x, o, out) => arm.pt(a, x, o, out), r() * TAU, x0 + r() * 0.12, (r() - 0.5) * 0.5, 0.055, 5, x0, x1, 0.003, ember);
    crack((a, x, o, out) => arm.pt(a, x, o, out), 0.6 + r(), x0 + 0.03, 0.3, 0.06, 5, x0, x1, 0.005, gold, 2);
  });
  // and over the skull: one from the crown down across an eye, one behind the ear
  t.on('Head');
  const face = (pts: [number, number][], wide: number, mat: Mat) => t.tube(pts.map(([a, y]): V3 => { const p: V3 = [0, 0, 0]; f.face.pt(a * DEG, m.eyeY + y / 1000, 0.003, p); return p; }), wide, mat, { n: pts.length * 3, sides: 5 });
  face([[-8, 88], [-15, 62], [-11, 40], [-21, 22], [-17, 4], [-26, -18], [-22, -40], [-31, -58]], 0.0027, ember);
  face([[-21, 22], [-34, 30], [-46, 26]], 0.0021, ember); face([[-26, -18], [-12, -28], [-6, -44]], 0.0021, ember);
  face([[38, 84], [52, 56], [47, 30], [61, 8], [58, -20]], 0.0046, gold);
  face([[110, 70], [124, 44], [117, 18], [131, -6]], 0.0027, ember);
}

const MAKE: Record<string, (f: Fitting) => void> = {
  kiln,
  strait, quip, raze,
  highwire, thunderhead, ironroot, zephyra, helia, foldwalker, tessel, ramjack };
const cache = new Map<string, Dressed>();

/** What a costume covers: skin above `bootTop` … beyond `cuffX`, and whether head and hands are all inside. */
export interface Cover { bootTop: number; cuffX: number; hideHead: boolean; hideHands: boolean }
/** A costume cut ahead of time (see ahead.ts), or one just cut. */
export interface Cut { geometry: THREE.BufferGeometry; cover: Cover }

/** Cut a costume to fit: 0.2 to 1 s of work. */
export function cut(id: string, scan: BodyScan, marks: Marks, head: THREE.Box3): Cut {
  const f = new Fitting(scan, marks, head);
  MAKE[id]?.(f);
  return { geometry: f.t.build(), cover: { bootTop: f.bootTop, cuffX: f.cuffX, hideHead: f.hideHead, hideHands: f.hideHands } };
}

/** `ready` = the same thing out of a file; without it the costume is cut here and now. */
export function dress(info: FighterInfo, scan: BodyScan, marks: Marks, head: THREE.Box3, ready?: Cut | null): Dressed {
  const key = info.variant ?? info.id;
  const old = cache.get(key);
  if (old) return old;
  const { geometry, cover } = ready ?? cut(key, scan, marks, head);
  const { bootTop, cuffX, hideHead, hideHands } = cover, wrist = marks.wristX;
  const made: Dressed = {
    geometry,
    triangles: geometry.index!.count / 3,
    hidden: (x, y, _z, bone) => {
      if (/^(foot|ball)/.test(bone)) return true;
      if (/^calf/.test(bone)) return y < bootTop - 0.035;
      if (/^(lowerarm|hand)/.test(bone) || (hideHands && /^(index|middle|ring|pinky|thumb)/.test(bone))) return Math.abs(x) > cuffX && (hideHands || Math.abs(x) < wrist);
      return hideHead && bone === 'Head' && y > marks.chinY - 0.01;
    },
  };
  cache.set(key, made);
  return made;
}
