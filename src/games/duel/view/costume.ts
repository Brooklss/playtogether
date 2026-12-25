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
  gloves(o: { len: number; body: Mat; edge: Mat; flare?: number; plate?: Mat; bands?: number; thick?: number }) {
    const { t, m, arm } = this, x1 = m.wristX - 0.004, x0 = x1 - o.len, f = o.flare ?? 0.014, th = o.thick ?? 0.005;
    t.both(() => {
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

  collar(mat: Mat, edge: Mat | null, o: { h?: number; gap?: number; flare?: number; open?: number }) {
    const { t, m, neck } = this, y0 = m.neckY - 0.022, H = o.h ?? 0.05, gap = o.gap ?? 0.012, fl = o.flare ?? 0.012;
    const rx = neck.radius(PI / 2, m.neckY + 0.02), rz = (neck.radius(0, m.neckY + 0.02) + neck.radius(PI, m.neckY + 0.02)) / 2, cz = neck.centre(m.neckY + 0.02)[1];
    const s = new NeckSurf((h) => cz + 0.012 - (h - y0) * 0.25, (h) => rx + gap + fl * ((h - y0) / H) + 0.018 * smooth(y0 + 0.02, y0 - 0.02, h), (h) => rz + gap + fl * ((h - y0) / H) + 0.014 * smooth(y0 + 0.02, y0 - 0.02, h));
    t.on('spine_03');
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

  kneePads(mat: Mat, edge: Mat | null, size = 1) {
    const { t, m, leg } = this;
    t.both(() => {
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
const ring = (n: number, f: (a: number) => V3): V3[] => Array.from({ length: n }, (_, i) => f((i / n) * TAU));

// ---------------------------------------------------------------- the costumes

function ironroot(f: Fitting) {
  const { t, m, torso } = f;
  const top = mix(m.ankleY, m.kneeY, 0.62);
  f.boots({ top, upper: M.hide, accent: M.leather, heavy: true, cuff: 'fold', straps: [1.3, 1.62], toe: M.stone, ease: 0.012, flare: 0.012 });
  f.kneePads(M.stone, M.leather, 1.05);
  // a quarryman's girdle: broad leather, two straps, a stone slab for a buckle
  f.belt(M.leather, { h: 0.105, off: 0.012, y: f.beltY + 0.024 });
  f.belt(M.trim, { h: 0.014, off: 0.0165, y: f.beltY + 0.058 });
  f.belt(M.trim, { h: 0.014, off: 0.0165, y: f.beltY - 0.012 });
  t.on('pelvis').rock(f.onBelt(0, 0.018, 0.022), [0.062, 0.05, 0.02], M.stone, 3, { square: 0.9, rough: 0.12 });
  // split kilt
  f.tasset(-34 * DEG, 34 * DEG, 0.25, M.cloth2, M.leather, { tip: 0.05, flare: 0.1 });
  f.tasset(146 * DEG, 214 * DEG, 0.27, M.cloth2, M.leather, { tip: 0.05, flare: 0.1 });
  t.both(() => { for (const c of [62, 112]) f.tasset((c - 21) * DEG, (c + 21) * DEG, 0.18, M.leather, null, { tip: 0.03, flare: 0.16, off: 0.013, stiff: 0.35 }); });
  // chest: crossed harness over the vest with a slab carved with three peaks
  t.on(TORSO);
  t.both(() => {
    t.strap([[0.02, m.emblemY, 0.2], [0.09, m.emblemY + 0.07, 0.17], [0.125, m.armY + 0.07, 0.03], [0.1, m.emblemY + 0.06, -0.2], [-0.02, m.emblemY - 0.07, -0.2]], 0.05, M.leather, { off: 0.009, th: 0.007, n: 22 });
    t.strap([[0.02, m.emblemY - 0.03, 0.2], [0.1, m.emblemY - 0.09, 0.14], [0.17, m.emblemY - 0.13, 0.0], [0.1, m.emblemY - 0.1, -0.16], [-0.02, m.emblemY - 0.075, -0.2]], 0.044, M.leather, { off: 0.008, th: 0.007, n: 20 });
    t.on('spine_03').box(0.028, 0.034, 0.008, M.trim, t.frame(torso, 0.62, m.emblemY + 0.045, 0.012, -0.6), { b: 0.003 });
    t.on(TORSO);
  });
  t.on('spine_03');
  const slab = f.chest(m.emblemY - 0.01, 0.006);
  t.prism(fine([[-0.085, 0.055], [-0.05, 0.088], [0.05, 0.088], [0.085, 0.055], [0.078, -0.035], [0, -0.092], [-0.078, -0.035]]), 0.022, M.stone, I, { warp: slab, b: 0.006 });
  for (let i = 0; i < 3; i++) { const w = 0.06 - i * 0.013, y = -0.052 + i * 0.036; t.prism(fine([[-w, y], [0, y + w * 0.72], [w, y], [w, y + 0.014], [0, y + w * 0.72 + 0.016], [-w, y + 0.014]]), 0.006, M.trimGlow, I, { warp: (p) => slab([p[0], p[1], p[2] + 0.021]), b: 0.002 }); }
  t.on(TORSO).strap(ring(16, (a) => [Math.sin(a) * 0.105, m.neckY - 0.012 - 0.042 * Math.cos(a), -0.03 + Math.cos(a) * 0.1]), 0.026, M.leather, { off: 0.008, th: 0.008, n: 34, closed: true });
  // stone slabs strapped on the shoulders
  const c = f.arm.centre(m.shoulderX + 0.05), r = f.arm.radius(0, m.shoulderX + 0.07);
  f.pauldron(M.leather, null, { lames: 1, len: 0.1, r: 0.97 });
  t.both((s) => {
    t.on('upperarm_l');
    t.rock(place(m.shoulderX + 0.012, c[0] + r + 0.012, c[1], 0, 0.2, 0.22), [0.06, 0.03, 0.07], M.stone, 11 + s, { square: 0.75 });
    t.rock(place(m.shoulderX + 0.088, c[0] + r + 0.004, c[1] + 0.005, 0, -0.2, -0.2), [0.042, 0.022, 0.058], M.stone, 21 + s, { square: 0.75 });
  });
  // the stone fists
  const wx = m.wristX, arm = f.arm;
  t.both((s) => {
    t.on('lowerarm_l');
    const x0 = m.elbowX + 0.06, seg = 4;
    for (let i = 0; i < seg; i++) {
      const x = mix(x0, wx - 0.02, i / (seg - 1)), ce = arm.centre(x), rr = arm.radius(0, x) + 0.012 + i * 0.005;
      for (let j = 0; j < 6; j++) {
        const a = (j / 6) * TAU + i * 0.55, off = rr * 0.86;
        t.rock(place(x, ce[0] + Math.cos(a) * off, ce[1] + Math.sin(a) * off, a, 0, 0), [0.042, 0.021 + 0.005 * ((i + j) % 2), 0.036], M.stone, i * 7 + j + s, { square: 0.7, rough: 0.28 });
      }
    }
    t.lathe([[0.05, -0.105], [0.062, 0.1]], 10, M.stone, place((x0 + wx) / 2, arm.centre(wx - 0.1)[0], arm.centre(wx - 0.1)[1], 0, 0, -PI / 2));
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
  const { t, m, torso } = f;
  const top = m.kneeY - 0.045;
  f.boots({ top, upper: M.hide, accent: M.clothTrim, cuff: 'point', straps: [1.18, 1.5], ease: 0.007, flare: 0.007 });
  f.gloves({ len: 0.125, body: M.hide, edge: M.clothTrim, flare: 0.01, bands: 2, plate: M.hide });
  // a wrapped sash: two turns of cloth and a knot on the hip with loose ends
  f.belt(M.clothTrim, { h: 0.05, off: 0.009, tilt: 0.012 });
  f.belt(M.clothTrim, { h: 0.03, off: 0.0135, tilt: -0.016, y: f.beltY + 0.004 });
  t.on('pelvis').box(0.042, 0.04, 0.026, M.clothTrim, f.onBelt(62 * DEG, 0.022, 0.01, 0.4), { b: 0.01 });
  f.tasset(50 * DEG, 66 * DEG, 0.24, M.clothTrim, null, { flare: 0.2, off: 0.024, skew: 0.03 });
  f.tasset(64 * DEG, 78 * DEG, 0.19, M.clothTrim, null, { flare: 0.26, off: 0.022, skew: -0.03 });
  // swallow-tailed hip cloth, open at the front
  f.tasset(100 * DEG, 176 * DEG, 0.25, M.cloth2, M.cloth, { flare: 0.13, skew: -0.12, off: 0.007 });
  f.tasset(184 * DEG, 260 * DEG, 0.25, M.cloth2, M.cloth, { flare: 0.13, skew: 0.12, off: 0.007 });
  // a wrapped tunic: one front laid across the other, teal facings, deep armholes
  t.on(TORSO);
  const y0 = f.beltY + 0.018;
  const hem = (_u: number) => y0;
  t.shell(torso, M.cloth, { h0: hem, h1: () => m.armY - 0.045, na: 44, nh: 12, off: 0.007, th: 0.005 });
  t.both(() => t.shell(torso, M.cloth2, { a0: 62 * DEG, a1: 112 * DEG, h0: y0 + 0.02, h1: m.armY - 0.075, na: 8, nh: 10, off: 0.0105, th: 0.006 }));
  t.shell(torso, M.hide, { h0: () => m.armY - 0.062, h1: () => m.armY - 0.044, na: 44, nh: 3, off: 0.0105, th: 0.008, bevel: 0.002 });
  t.strap([[0.075, m.armY - 0.05, 0.12], [0.03, m.emblemY - 0.05, 0.16], [-0.03, m.chestY - 0.03, 0.16], [-0.1, y0 + 0.02, 0.1]], 0.046, M.hide, { off: 0.0135, th: 0.009, n: 20, wrap: torso });
  t.on('spine_03');
  const chest = f.chest(m.emblemY + 0.012, 0.019);
  for (let k = 0; k < 3; k++) {
    const up: [number, number][] = [], lo: [number, number][] = [];
    for (let i = 0; i <= 8; i++) { const u = i / 8, x = -0.055 + k * 0.012 + u * (0.1 - k * 0.012), y = -0.028 + k * 0.026 + 0.012 * Math.sin(u * 4.2 + k), w = 0.0065 * (1.15 - u); up.push([x, y + w]); lo.unshift([x, y - w]); }
    t.prism([...lo.reverse(), ...up.reverse()], 0.005, M.trim, I, { warp: chest, b: 0.0015 });
  }
  // the scarf, wound twice
  t.on({ near: /^(neck_01|spine_03|clavicle_.)$/ });
  { const n0 = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
    for (const [y, r, w, tilt] of [[m.neckY - 0.012, 0.034, 0.024, 0.03], [m.neckY + 0.018, 0.022, 0.021, -0.012]] as const) {
      const S = { pt: (a: number, h: number, off: number, o: V3) => { const c = Math.cos(h), q = n0 + r + (w + off) * c + 0.0035 * Math.sin(a * 5 + h * 3); o[0] = Math.sin(a) * q; o[1] = y - tilt * Math.cos(a) + (w * 1.05 + off) * Math.sin(h); o[2] = cz + 0.006 + Math.cos(a) * q; } };
      t.shell(S, M.clothTrim, { h0: -PI * 0.95, h1: PI * 0.95, na: 28, nh: 9, off: 0, th: 0.001, bevel: 0, shade: (_u, v) => 0.7 + 0.3 * Math.sin(v * PI) });
    } }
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
  const r = f.face.radius(0, m.eyeY), ey = 0.032 * f.k;
  const mask = (p: V3): V3 => { const q: V3 = [0, 0, 0]; f.face.pt(p[0] / r, m.eyeY + p[1], p[2], q); return q; };
  t.prism(fine([[0, 0.012], [0.022, 0.02], [0.055, 0.026], [0.098, 0.044], [0.08, 0.002], [0.052, -0.021], [0.022, -0.017], [0, -0.004], [-0.022, -0.017], [-0.052, -0.021], [-0.08, 0.002], [-0.098, 0.044], [-0.055, 0.026], [-0.022, 0.02]], 0.012), 0.005, M.hide, I, { warp: (p) => mask([p[0], p[1], p[2] + 0.001]), b: 0.0015, holes: [circle(0.0165, 12, ey, 0.001, 0.62), circle(0.0165, 12, -ey, 0.001, 0.62)] });
}

function helia(f: Fitting) {
  const { t, m, torso } = f;
  f.boots({ top: mix(m.ankleY, m.kneeY, 0.66), upper: M.hide, accent: M.trim, cuff: 'point', ease: 0.007, flare: 0.012 });
  f.gloves({ len: 0.15, body: M.hide, edge: M.trim, flare: 0.022 });
  t.both(() => { t.on({ near: /^upperarm_l$/ }).shell(f.arm, M.trim, { h0: m.shoulderX + 0.13, h1: m.shoulderX + 0.15, na: 22, nh: 3, off: 0.007, th: 0.008, bevel: 0.003 }); });
  // a broad belt that dips to a point, and four split panels edged with orange
  f.belt(M.hide, { h: 0.05, off: 0.01 });
  t.on(HIPS);
  t.shell(f.hips, M.trim, { h0: (u) => f.beltY - 0.03 - 0.03 * Math.pow(Math.max(0, Math.cos(u * TAU)), 6), h1: (u) => f.beltY - 0.012 - 0.018 * Math.pow(Math.max(0, Math.cos(u * TAU)), 6), na: 48, nh: 3, off: 0.0145, th: 0.008, bevel: 0.003 });
  t.shell(f.hips, M.trim, { h0: f.beltY + 0.018, h1: f.beltY + 0.028, na: 44, nh: 3, off: 0.0135, th: 0.008, bevel: 0.003 });
  t.on('pelvis').lathe([[0.03, 0], [0.03, 0.007], [0.024, 0.012], [0, 0.012]], 24, M.trim, f.onBelt(0, 0.012, 0).multiply(place(0, 0, 0, PI / 2)));
  t.lathe([[0.016, 0.01], [0.012, 0.017], [0, 0.018]], 18, M.glow, f.onBelt(0, 0.012, 0).multiply(place(0, 0, 0, PI / 2)));
  t.both(() => {
    f.tasset(24 * DEG, 74 * DEG, 0.29, M.cloth, M.clothTrim, { tip: 0.09, flare: 0.1, off: 0.007 });
    f.tasset(106 * DEG, 158 * DEG, 0.31, M.cloth, M.clothTrim, { tip: 0.09, flare: 0.1, off: 0.007 });
  });
  // the sunrise collar: a yoke cut into long rays that lies over chest and shoulders
  t.on(TORSO);
  const ray = (u: number, n: number) => Math.abs(((u * n + 0.5) % 1) - 0.5) * 2;
  const yT = m.neckY - 0.035;
  t.shell(torso, M.hide, { h0: (u) => yT - 0.07 - 0.02 * Math.cos(u * TAU), h1: yT, na: 48, nh: 6, off: 0.009, th: 0.006 });
  t.shell(torso, M.trim, { h0: (u) => yT - 0.034 - (0.034 + 0.03 * Math.max(0, Math.cos(u * TAU))) * (1 - ray(u, 16)), h1: yT + 0.002, na: 96, nh: 5, off: 0.0125, th: 0.006, bevel: 0.002 });
  // half sun rising over a bar, below the collar
  t.on('spine_03');
  const chest = f.chest(m.emblemY - 0.045, 0.006), sun = Array.from({ length: 15 }, (_, i): [number, number] => [Math.cos((i / 14) * PI) * 0.034, Math.sin((i / 14) * PI) * 0.034 - 0.008]);
  t.prism(sun, 0.01, M.trimGlow, I, { warp: chest, b: 0.003 });
  t.prism(fine([[-0.07, -0.024], [0.07, -0.024], [0.06, -0.014], [-0.06, -0.014]]), 0.008, M.trim, I, { warp: chest, b: 0.002 });
  for (let i = 0; i < 5; i++) { const a = (0.12 + i * 0.19) * PI, c = Math.cos(a), s = Math.sin(a), w = 0.0045; t.prism([[c * 0.042 + s * w, s * 0.042 - c * w - 0.008], [c * 0.062, s * 0.062 - 0.008], [c * 0.042 - s * w, s * 0.042 + c * w - 0.008]], 0.008, M.trim, I, { warp: chest, b: 0.0015 }); }
  f.collar(M.hide, M.trim, { h: 0.05, gap: 0.013, flare: 0.016, open: 34 * DEG });
  // a slim circlet, open at the brow
  t.on('Head').shell(f.face, M.trim, { a0: 16 * DEG, a1: 100 * DEG, h0: (u) => m.eyeY + 0.05 - 0.012 * u, h1: (u) => m.eyeY + 0.057 - 0.012 * u, na: 12, nh: 3, off: 0.005, th: 0.006, bevel: 0.002 });
  t.shell(f.face, M.trim, { a0: -100 * DEG, a1: -16 * DEG, h0: (u) => m.eyeY + 0.038 + 0.012 * u, h1: (u) => m.eyeY + 0.045 + 0.012 * u, na: 12, nh: 3, off: 0.005, th: 0.006, bevel: 0.002 });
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
  t.both(() => { f.pouch(46 * DEG); f.pouch(78 * DEG, 0.044, 0.05); });
  f.pouch(118 * DEG, 0.06, 0.062);
  // long coat skirts, split front and back
  t.both(() => f.tasset(30 * DEG, 172 * DEG, 0.34, dim, coat, { flare: 0.1, off: 0.005, skew: -0.09, stiff: 0.15 }));
  // coat body: a folded front that closes on the slant
  t.on(TORSO);
  t.shell(torso, coat, { h0: f.beltY + 0.012, h1: m.armY - 0.05, na: 44, nh: 13, off: 0.006, th: 0.005 });
  t.strap([[0.1, m.armY + 0.03, 0.09], [0.06, m.emblemY, 0.16], [0.0, m.chestY - 0.04, 0.17], [-0.05, f.beltY + 0.03, 0.14]], 0.055, dim, { off: 0.011, th: 0.008, n: 22, wrap: torso });
  // bandolier the other way, with three slim cases
  const bando: V3[] = [[-0.12, m.armY + 0.05, 0.0], [-0.1, m.emblemY + 0.05, 0.13], [0.0, m.emblemY - 0.07, 0.17], [0.11, m.chestY - 0.06, 0.12], [0.15, m.chestY - 0.1, 0.0], [0.09, m.chestY - 0.02, -0.15], [0.0, m.emblemY, -0.17], [-0.09, m.armY + 0.02, -0.12]];
  t.strap(bando, 0.034, M.leather, { off: 0.013, th: 0.007, n: 44, closed: true, wrap: torso });
  t.on('spine_03');
  for (const [a, y] of [[-0.42, m.emblemY + 0.0], [-0.12, m.emblemY - 0.045], [0.2, m.emblemY - 0.088]] as const) { const F = t.frame(torso, a, y, 0.024, 0.72); t.box(0.026, 0.05, 0.018, M.hide, F, { b: 0.004 }); t.box(0.02, 0.008, 0.004, M.trimGlow, F.clone().multiply(place(0, 0.01, 0.01)), { b: 0.001 }); }
  // two folded squares on the heart side
  const chest = f.chest(m.emblemY + 0.03, 0.012);
  const sq = (cx: number, cy: number, r: number, a: number) => { const o = circle(r, 4, cx, cy, 1, a), i = circle(r * 0.66, 4, cx, cy, 1, a); t.prism(o, 0.006, M.trimGlow, I, { warp: chest, b: 0.0015, holes: [i] }); };
  sq(0.062, 0, 0.026, 0); sq(0.082, -0.012, 0.022, 0.5);
  // angular shoulder plates, three thin leaves each
  f.pauldron(M.plate2, M.steel, { lames: 3, len: 0.092, r: 0.96, square: 0.72 });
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
  // lenses: narrow slanted leaves of light in dark frames
  const r = f.face.radius(0, m.eyeY);
  t.both(() => {
    const at = (z: number) => (p: V3): V3 => { const q: V3 = [0, 0, 0]; f.face.pt((p[0] + 0.036) / r, m.eyeY + p[1], p[2] + z, q); return q; };
    t.prism([[-0.024, -0.006], [-0.004, -0.013], [0.022, -0.004], [0.034, 0.014], [0.006, 0.012], [-0.022, 0.003]], 0.006, M.dark, I, { warp: at(0), b: 0.002 });
    t.prism([[-0.018, -0.004], [-0.003, -0.009], [0.018, -0.002], [0.027, 0.01], [0.006, 0.008], [-0.016, 0.001]], 0.004, M.glow, I, { warp: at(0.005), b: 0.0015 });
  });
}

function tessel(f: Fitting) {
  const { t, m, torso } = f, pad: Mat = { ...M.cloth, shade: 1.7 };
  f.boots({ top: mix(m.ankleY, m.kneeY, 0.6), upper: M.leather, accent: M.trim, cuff: 'fold', straps: [1.25], toe: M.plate2, heavy: true, ease: 0.009 });
  f.kneePads(M.plate2, M.rubber, 1);
  f.gloves({ len: 0.12, body: M.plate2, edge: M.trim, flare: 0.008, plate: M.plate2, thick: 0.007 });
  f.belt(M.leather, { h: 0.05, off: 0.011 });
  t.on('pelvis').prism(circle(0.034, 6, 0, 0, 1, PI / 6), 0.014, M.steel, f.onBelt(0, 0.008), { b: 0.004 });
  t.prism(circle(0.019, 6, 0, 0, 1, PI / 6), 0.005, M.trimGlow, f.onBelt(0, 0.021), { b: 0.0015 });
  f.pouch(44 * DEG, 0.054, 0.062); f.pouch(74 * DEG, 0.046, 0.054); f.pouch(150 * DEG, 0.064, 0.06); f.pouch(-46 * DEG, 0.046, 0.05);
  // tool vest: quilted front and back panels, bound edges
  t.on(TORSO);
  t.shell(torso, M.leather, { h0: f.beltY + 0.05, h1: m.armY - 0.048, na: 44, nh: 11, off: 0.008, th: 0.006 });
  t.both(() => {
    for (const [y0, y1, a0, a1] of [[f.beltY + 0.075, m.chestY + 0.0, 9, 46], [f.beltY + 0.075, m.chestY + 0.0, 56, 88], [m.chestY + 0.012, m.armY - 0.06, 9, 60]] as const)
      t.shell(torso, pad, { a0: a0 * DEG, a1: a1 * DEG, h0: y0, h1: y1, na: 8, nh: 6, off: (u, v) => 0.012 + 0.005 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.01, bevel: 0.004 });
    t.shell(torso, pad, { a0: 118 * DEG, a1: 170 * DEG, h0: m.chestY - 0.04, h1: m.armY - 0.06, na: 8, nh: 6, off: 0.014, th: 0.01, bevel: 0.004 });
    t.strap([[0.075, m.armY - 0.045, 0.12], [0.092, m.armY + 0.03, 0.05], [0.09, m.armY + 0.04, -0.06], [0.075, m.armY - 0.045, -0.13]], 0.044, M.leather, { off: 0.009, th: 0.007, n: 16 });
  });
  t.on('spine_03');
  const chest = f.chest(m.emblemY + 0.02, 0.016);
  t.prism(circle(0.043, 6, 0, 0, 1, PI / 6), 0.007, M.steel, I, { warp: chest, b: 0.002, holes: [circle(0.034, 6, 0, 0, 1, PI / 6)] });
  t.prism(circle(0.031, 6, 0, 0, 1, PI / 6), 0.005, M.trimGlow, I, { warp: chest, b: 0.0015, holes: [circle(0.017, 6, 0, 0, 1, PI / 6)] });
  t.prism(circle(0.012, 6, 0, 0, 1, PI / 6), 0.007, M.trimGlow, I, { warp: chest, b: 0.002 });
  f.collar(M.leather, M.trim, { h: 0.055, gap: 0.013, flare: 0.01, open: 20 * DEG });
  // hexagonal tiles riding on the shoulders
  const c = f.arm.centre(m.shoulderX + 0.05), r = f.arm.radius(0, m.shoulderX + 0.07);
  f.pauldron(M.leather, null, { lames: 1, len: 0.085, r: 0.9 });
  t.both(() => {
    t.on('upperarm_l');
    const hex = (x: number, z: number, s: number, tilt: number, tz: number) => { const F = place(m.shoulderX + x, c[0] + r + 0.014 - 6 * z * z, c[1] + z, -PI / 2 + tz, 0, 0).premultiply(new THREE.Matrix4()); F.multiply(new THREE.Matrix4().makeRotationY(tilt)); t.prism(circle(s, 6), 0.01, M.plate2, F, { b: 0.003, back: true }); t.prism(circle(s * 0.62, 6), 0.003, M.trimGlow, F.clone().multiply(place(0, 0, 0.0095)), { b: 0.001, holes: [circle(s * 0.46, 6)] }); };
    hex(0.01, 0, 0.037, -0.25, 0); hex(0.068, 0.034, 0.032, 0.25, 0.4); hex(0.068, -0.034, 0.032, 0.25, -0.4);
  });
  // visor: a glowing wrap-around band in a dark frame, hinged at the temples
  t.on('Head');
  const vis = new NeckSurf(() => f.headC[2] + 0.002, () => f.headR[0] + 0.008, () => m.eyeZ - f.headC[2] + 0.03);
  t.shell(vis, M.glow, { a0: -76 * DEG, a1: 76 * DEG, h0: (u) => m.eyeY - 0.014 + 0.008 * Math.pow(Math.abs(u - 0.5) * 2, 2), h1: m.eyeY + 0.017, na: 24, nh: 4, off: 0, th: 0.005 });
  t.shell(vis, M.dark, { a0: -80 * DEG, a1: 80 * DEG, h0: m.eyeY + 0.015, h1: m.eyeY + 0.027, na: 24, nh: 3, off: 0.004, th: 0.012, bevel: 0.003 });
  t.shell(vis, M.dark, { a0: -80 * DEG, a1: 80 * DEG, h0: (u) => m.eyeY - 0.021 + 0.008 * Math.pow(Math.abs(u - 0.5) * 2, 2), h1: (u) => m.eyeY - 0.012 + 0.008 * Math.pow(Math.abs(u - 0.5) * 2, 2), na: 24, nh: 3, off: 0.003, th: 0.01, bevel: 0.003 });
  t.both(() => t.prism(circle(0.026, 6), 0.016, M.plate2, place(f.headR[0] + 0.0, m.eyeY + 0.002, f.headC[2] - 0.002, 0, PI / 2, 0), { b: 0.004 }));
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
  const E = M.trim, gun: Mat = { ...M.plate2, shade: 1.9, rough: 0.46, metal: 0.65 };
  const boot = f.boots({ top: m.kneeY - 0.06, upper: gun, accent: M.steel, heavy: true, cuff: 'plain', toe: M.plate, shin: M.plate, ease: 0.02, flare: 0.012, straps: [] });
  t.both(() => {
    t.on(SHIN);
    // calf housing with a cooling grille
    t.shell(boot, M.plate, { a0: 112 * DEG, a1: 248 * DEG, h0: 1.3, h1: 1.94, na: 12, nh: 7, off: (u) => 0.006 + 0.012 * Math.sin(u * PI), th: 0.012, bevel: 0.004 });
    for (let i = 0; i < 3; i++) t.box(0.05, 0.008, 0.008, M.dark, t.frame(boot, PI, 1.5 + i * 0.13, 0.019), { b: 0.002 });
    t.lathe([[0.03, 0], [0.03, 0.012], [0.02, 0.016], [0, 0.016]], 14, M.steel, t.frame(boot, 90 * DEG, 1.02, 0.004).multiply(place(0, 0, 0, PI / 2)));
    t.box(0.012, 0.09, 0.006, M.trimGlow, t.frame(boot, 0, 1.6, 0.016), { b: 0.002 });
    // thighs: front and outer plates, held by a dark band
    t.on({ near: /^thigh_l$/ });
    const y0 = m.kneeY + 0.1, y1 = m.thighY - 0.085;
    t.shell(leg, gun, { h0: y0 + 0.03, h1: y0 + 0.06, na: 26, nh: 3, off: 0.009, th: 0.008 });
    t.shell(leg, gun, { h0: y1 - 0.075, h1: y1 - 0.045, na: 26, nh: 3, off: 0.009, th: 0.008 });
    t.shell(leg, M.plate, { a0: (v) => (-58 + 6 * v) * DEG, a1: (v) => (112 + 6 * v) * DEG, h0: y0, h1: (u) => y1 - 0.03 + 0.05 * u, na: 18, nh: 11, off: (u, v) => 0.017 + 0.008 * Math.sin(u * PI) * Math.sin(v * PI), th: 0.014, bevel: 0.005 });
    t.shell(leg, E, { a0: -40 * DEG, a1: 96 * DEG, h0: y0 + 0.022, h1: y0 + 0.032, na: 14, nh: 3, off: 0.026, th: 0.006, bevel: 0.002 });
    t.shell(leg, gun, { a0: 138 * DEG, a1: 286 * DEG, h0: y0 + 0.02, h1: y1 - 0.03, na: 14, nh: 8, off: 0.013, th: 0.01, bevel: 0.004 });
  });
  f.kneePads(M.plate, M.steel, 1.12);

  // belt, buckle and hip plates
  f.belt(gun, { h: 0.07, off: 0.016 });
  f.belt(E, { h: 0.01, off: 0.0195, y: f.beltY + 0.026 });
  t.on('pelvis').box(0.092, 0.074, 0.024, M.steel, f.onBelt(0, 0.018), { b: 0.007 });
  t.box(0.05, 0.03, 0.01, M.glow, f.onBelt(0, 0.028), { b: 0.003 });
  f.tasset(-26 * DEG, 26 * DEG, 0.13, M.plate, E, { tip: 0.06, off: 0.016, th: 0.01, flare: 0.05, stiff: 0.8 });
  f.tasset(150 * DEG, 210 * DEG, 0.13, M.plate, E, { tip: 0.05, off: 0.016, th: 0.01, flare: 0.08, stiff: 0.8 });
  t.both(() => { f.tasset(40 * DEG, 104 * DEG, 0.15, M.plate, E, { tip: 0.035, off: 0.022, th: 0.011, flare: 0.22, stiff: 0.55 }); });

  // torso: three overlapping belly lames, a two-part breastplate, a back shell
  t.on({ near: /^(spine_0\d)$/ });
  const b0 = f.beltY + 0.036, b1 = m.chestY + 0.02;
  for (let i = 0; i < 3; i++) { const y = mix(b0, b1, i / 3), h = (b1 - b0) / 3; t.shell(torso, i % 2 ? M.plate : gun, { h0: (u) => y + 0.012 * Math.cos(u * TAU), h1: (u) => y + h + 0.012 + 0.012 * Math.cos(u * TAU), na: 40, nh: 4, off: (_u, v) => 0.02 - 0.007 * v + i * 0.001, th: 0.01, bevel: 0.004 }); }
  t.on('spine_03');
  const c0 = m.chestY + 0.004, c1 = m.armY + 0.022;
  t.shell(torso, gun, { h0: c0 + 0.012, h1: m.armY - 0.05, na: 40, nh: 8, off: 0.014, th: 0.008 });
  t.both(() => {
    t.shell(torso, M.plate, { a0: (v) => (17 - 8 * v) * DEG, a1: (v) => (84 - 20 * v) * DEG, h0: (u) => c0 + 0.016 * Math.cos(u * PI), h1: (u) => c1 - 0.05 * u * u, na: 14, nh: 11, off: (_u, v) => 0.026 + 0.008 * smooth(0, 0.35, v) * smooth(1, 0.7, v), th: 0.02, bevel: 0.007 });
    t.shell(torso, M.plate, { a0: 104 * DEG, a1: 168 * DEG, h0: c0 + 0.01, h1: c1 - 0.01, na: 10, nh: 8, off: 0.026, th: 0.016, bevel: 0.006 });
    t.shell(torso, E, { a0: (v) => (17 - 8 * v) * DEG, a1: 80 * DEG, h0: (u) => c0 + 0.03 + 0.016 * Math.cos(u * PI), h1: (u) => c0 + 0.037 + 0.016 * Math.cos(u * PI), na: 12, nh: 3, off: 0.033, th: 0.006, bevel: 0.002 });
    t.lathe([[0.012, 0], [0.012, 0.005], [0.008, 0.009], [0, 0.009]], 6, M.steel, t.frame(torso, 66 * DEG, c0 + 0.06, 0.032).multiply(place(0, 0, 0, PI / 2)));
    t.lathe([[0.012, 0], [0.012, 0.005], [0.008, 0.009], [0, 0.009]], 6, M.steel, t.frame(torso, 40 * DEG, c1 - 0.03, 0.034).multiply(place(0, 0, 0, PI / 2)));
  });
  // engine vents down the middle: slats of light in a steel frame
  const V0 = t.frame(torso, 0, m.emblemY - 0.012, 0.022);
  t.box(0.074, 0.15, 0.02, M.steel, V0, { b: 0.006 });
  for (let i = 0; i < 4; i++) { const F = V0.clone().multiply(place(0, 0.048 - i * 0.032, 0.008)); t.box(0.056 - i * 0.005, 0.019, 0.01, M.dark, F, { b: 0.002 }); t.box(0.046 - i * 0.005, 0.008, 0.01, M.glow, F.clone().multiply(place(0, 0, 0.0035)), { b: 0.002 }); }
  // gorget
  const nr = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
  const gor = (g: number, slope: number) => new NeckSurf((h) => cz + 0.016 - (h - m.neckY) * 0.2, (h) => nr + g - (h - m.neckY) * slope, (h) => nr + g - 0.004 - (h - m.neckY) * slope);
  t.shell(gor(0.052, 0.7), gun, { h0: (u) => m.neckY - 0.045 - 0.03 * Math.cos(u * TAU), h1: m.neckY + 0.012, na: 32, nh: 5, off: 0, th: 0.01, bevel: 0.004, lining: true });
  t.shell(gor(0.034, 0.2), M.steel, { h0: m.neckY, h1: m.neckY + 0.036, na: 32, nh: 4, off: 0, th: 0.008, bevel: 0.003, lining: true });

  // arms
  const ac = arm.centre(m.shoulderX + 0.05), ar = arm.radius(0, m.shoulderX + 0.07);
  t.both((side) => {
    t.on('upperarm_l');
    // shoulder housing: a boxy dome over two lames, with a bolt and a trim ring
    const S = new BallSurf([m.shoulderX + 0.012, ac[0] - 0.01, ac[1]], [0.112, ar + 0.062, ar + 0.052], 'y', 0.66);
    for (let i = 2; i >= 1; i--) { const s2 = new BallSurf([m.shoulderX + 0.03 + i * 0.036, ac[0] - 0.012, ac[1]], [0.092 - i * 0.012, ar + 0.046 - i * 0.008, ar + 0.042 - i * 0.005], 'y', 0.75); t.shell(s2, i === 2 ? gun : M.steel, { h0: 0.1, h1: 88 * DEG, na: 24, nh: 5, off: 0, th: 0.008, bevel: 0.003 }); }
    t.shell(S, M.plate, { h0: 0.02, h1: (u) => (84 - 8 * Math.cos(u * TAU * 2)) * DEG, na: 32, nh: 8, off: 0, th: 0.012, bevel: 0.005 });
    t.shell(S, E, { h0: (u) => (66 - 8 * Math.cos(u * TAU * 2)) * DEG, h1: (u) => (71 - 8 * Math.cos(u * TAU * 2)) * DEG, na: 32, nh: 3, off: 0.003, th: 0.006, bevel: 0.002 });
    t.lathe([[0.026, 0], [0.026, 0.012], [0.019, 0.018], [0, 0.018]], 16, M.steel, place(m.shoulderX + 0.02, ac[0] + ar + 0.05, ac[1]));
    t.lathe([[0.012, 0.014], [0.009, 0.022], [0, 0.022]], 6, M.trimGlow, place(m.shoulderX + 0.02, ac[0] + ar + 0.05, ac[1]));
    // upper-arm sleeve and elbow cop
    t.on({ near: /^upperarm_l$/ });
    t.shell(arm, gun, { h0: m.shoulderX + 0.13, h1: m.elbowX - 0.035, na: 22, nh: 6, off: 0.012, th: 0.01, bevel: 0.004 });
    t.on('lowerarm_l');
    const el = arm.centre(m.elbowX);
    t.shell(new BallSurf([m.elbowX + 0.004, el[0], el[1] - 0.018], [0.05, 0.052, 0.05], 'z', 0.85), M.steel, { h0: 100 * DEG, h1: 178 * DEG, na: 18, nh: 6, off: 0, th: 0.008, bevel: 0.003, lining: true });
    // forearm: a square piston housing with two exposed rams
    const x0 = m.elbowX + 0.045, x1 = m.wristX - 0.012, fc = arm.centre((x0 + x1) / 2), L = x1 - x0;
    t.shell({ pt: (a, h, off, o) => { const u = (h - x0) / L, r = mix(0.056, 0.05, u) + off, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.pow(Math.pow(Math.abs(c), 5) + Math.pow(Math.abs(s), 5), 0.2); o[0] = h; o[1] = fc[0] + c * r * k; o[2] = fc[1] + s * r * k; } }, M.plate, { h0: x0, h1: x1 - 0.03, na: 32, nh: 7, off: 0.004, th: 0.014, bevel: 0.006, lining: true });
    t.shell(arm, M.steel, { h0: x1 - 0.034, h1: x1 + 0.004, na: 24, nh: 4, off: 0.014, th: 0.012, bevel: 0.004 });
    for (const z of [-0.03, 0.03]) {
      const Rm = place((x0 + x1) / 2, fc[0] + 0.07, fc[1] + z, 0, 0, -PI / 2);
      t.lathe([[0.014, -L * 0.46], [0.016, -L * 0.42], [0.016, L * 0.14], [0.012, L * 0.17]], 12, gun, Rm);
      t.lathe([[0.0075, L * 0.1], [0.0075, L * 0.5]], 10, M.steel, Rm);
      t.lathe([[0.012, L * 0.46], [0.012, L * 0.54], [0, L * 0.54]], 10, E, Rm);
    }
    t.box(L * 0.55, 0.01, 0.018, M.trimGlow, place((x0 + x1) / 2 - 0.01, fc[0] + 0.064, fc[1]), { b: 0.002 });
    // hand: plate and knuckle bar
    t.on('hand_l');
    t.shell(arm, M.plate, { a0: -66 * DEG, a1: 56 * DEG, h0: m.wristX + 0.008, h1: m.wristX + 0.088, na: 9, nh: 5, off: 0.012, th: 0.011, bevel: 0.004 });
    t.box(0.024, 0.026, 0.092, M.steel, place(m.wristX + 0.094, m.armY + 0.012, -0.045), { b: 0.006 });
    if (side < 0) {
      const p: V3 = [0, 0, 0]; arm.pt(PI, m.wristX + 0.055, 0.001, p);
      const P0 = place(p[0], p[1], -0.045, PI);
      t.lathe([[0.03, 0], [0.03, 0.008], [0.022, 0.012]], 8, M.steel, P0);
      t.lathe([[0.022, 0.009], [0, 0.012]], 8, M.glow, P0);
    }
  });

  // helmet: a blunt, boxy shell; heavy brow, long visor slit, ribbed jaw
  t.on('Head');
  const [hx, hy, hz] = f.headR, hc = f.headC;
  const dome = new BallSurf([0, hc[1] + 0.004, hc[2] - 0.004], [hx + 0.024, hy + 0.022, hz + 0.02], 'y', 0.8);
  const slit = Math.acos(clamp((m.eyeY - hc[1]) / (hy + 0.022), -1, 1));
  t.shell(dome, M.plate, { h0: 0.02, h1: (u) => slit - (4 + 5 * Math.pow(Math.max(0, Math.cos(u * TAU)), 0.5)) * DEG + (Math.cos(u * TAU) < 0.1 ? 34 * DEG * smooth(0.1, -0.3, Math.cos(u * TAU)) : 0), na: 32, nh: 10, off: 0.002, th: 0.01, bevel: 0.004, lining: true });
  t.shell(dome, M.dark, { h0: slit - 16 * DEG, h1: 140 * DEG, na: 24, nh: 6, off: -0.007, th: 0.004 });
  t.shell(dome, M.glow, { a0: -62 * DEG, a1: 62 * DEG, h0: slit - 3.2 * DEG, h1: slit + 3.4 * DEG, na: 20, nh: 3, off: -0.002, th: 0.006, bevel: 0.002 });
  t.shell(dome, M.steel, { a0: -78 * DEG, a1: 78 * DEG, h0: slit - 17 * DEG, h1: slit - 7 * DEG, na: 24, nh: 4, off: (_u, v) => 0.007 + 0.013 * v, th: 0.016, bevel: 0.004 });
  t.shell(dome, gun, { a0: -74 * DEG, a1: 74 * DEG, h0: slit + 6 * DEG, h1: (u) => (150 - 14 * Math.pow(Math.abs(u - 0.5) * 2, 2)) * DEG, na: 22, nh: 9, off: (u, v) => 0.004 + 0.02 * Math.sin(u * PI) * smooth(0, 0.6, v), th: 0.014, bevel: 0.005 });
  for (const s of [-1, 0, 1]) t.box(0.012, 0.036, 0.012, M.steel, t.frame(dome, s * 17 * DEG, 126 * DEG, 0.022).multiply(place(0, 0, 0, 0, 0, PI)), { b: 0.003 });
  t.both(() => {
    t.shell(dome, M.steel, { a0: 72 * DEG, a1: 108 * DEG, h0: slit - 10 * DEG, h1: 128 * DEG, na: 7, nh: 7, off: 0.008, th: 0.016, bevel: 0.005 });
    t.lathe([[0.027, 0], [0.027, 0.012], [0.02, 0.017], [0, 0.017]], 8, gun, place(hx + 0.026, m.eyeY - 0.02, hc[2] - 0.004, 0, 0, -PI / 2));
    // twin ridges over the crown
    t.tube([[0.03, m.eyeY + 0.052, hc[2] + hz + 0.008], [0.031, hc[1] + hy * 0.86, hc[2] + hz * 0.62], [0.032, hc[1] + hy + 0.022, hc[2] - 0.01], [0.031, hc[1] + hy * 0.72, hc[2] - hz * 0.8], [0.03, m.eyeY - 0.02, hc[2] - hz - 0.02]], 0.009, E, { n: 18, sides: 6 });
  });
  f.hideHead = true;

  // rocket pack
  t.on('spine_03');
  const bz: V3 = [0, 0, 0]; torso.pt(PI, m.chestY + 0.09, 0.035, bz);
  const by = m.chestY + 0.075, z0 = bz[2];
  t.box(0.12, 0.25, 0.075, gun, place(0, by, z0 - 0.025), { b: 0.014 });
  t.box(0.05, 0.16, 0.012, M.trimGlow, place(0, by + 0.01, z0 - 0.066, 0, PI, 0), { b: 0.003 });
  for (let i = 0; i < 3; i++) t.box(0.07, 0.012, 0.012, M.steel, place(0, by - 0.05 + i * 0.05, z0 - 0.07), { b: 0.003 });
  t.both(() => {
    const T = place(0.098, by - 0.01, z0 - 0.045, 0, 0, 0.05);
    t.lathe([[0.03, -0.15], [0.052, -0.125], [0.055, -0.1], [0.055, 0.1], [0.045, 0.13]], 18, M.plate, T, {});
    t.lathe([[0.0575, -0.06], [0.0575, -0.045]], 18, E, T); t.lathe([[0.0575, 0.055], [0.0575, 0.07]], 18, E, T);
    t.lathe([[0.045, 0.13], [0.043, 0.15], [0.034, 0.152], [0.03, 0.135], [0, 0.13]], 16, M.dark, T);
    t.lathe([[0.024, -0.14], [0.03, -0.165], [0.044, -0.2], [0.041, -0.202], [0.026, -0.165]].reverse() as [number, number][], 16, M.steel, T);
    t.lathe([[0.03, -0.172], [0, -0.166]], 14, M.glow, T);
    // launch rack: three tubes over each shoulder blade
    const K = place(0.075, by + 0.175, z0 - 0.04, -0.35, 0, 0);
    t.box(0.128, 0.05, 0.13, M.plate, K, { b: 0.01 });
    for (let i = 0; i < 3; i++) { const Q = K.clone().multiply(place(-0.04 + i * 0.04, 0.02, 0, 0)); t.lathe([[0.0165, 0], [0.0165, 0.014], [0.012, 0.014], [0.012, 0.006], [0, 0.006]], 12, M.steel, Q); t.lathe([[0.01, 0.008], [0, 0.02]], 10, M.trimGlow, Q); }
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
  const { t, m, torso, arm, leg } = f;
  const bronze: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.42, metal: 0.72 }, copper: Mat = { ...M.steel, rough: 0.3 };
  const wool: Mat = M.cloth, fold: Mat = { ...M.cloth, shade: 1.25 }, fur: Mat = { slot: Slot.Extra, kind: Kind.Leather, rough: 0.95, metal: 0 }, hair: Mat = { slot: Slot.Dark, kind: Kind.Knit, rough: 0.6, metal: 0 };
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---- fur-lined boots under bronze greaves
  const top = mix(m.ankleY, m.kneeY, 0.7);
  const boot = f.boots({ top, upper: M.leather, accent: M.leather, cuff: 'none', straps: [1.16], toe: M.leather, ease: 0.012, flare: 0.014 });
  t.both((side) => {
    t.on(LEG);
    // two halves of a greave: a keeled front, held by copper straps
    t.shell(boot, bronze, { a0: (v) => -(62 - 12 * v) * DEG, a1: (v) => (62 - 12 * v) * DEG, h0: (u) => 1.1 - 0.06 * Math.cos((u - 0.5) * PI), h1: (u) => 1.8 + 0.1 * Math.cos((u - 0.5) * PI), na: 13, nh: 9, off: (u) => 0.011 + 0.013 * Math.pow(Math.cos((u - 0.5) * PI), 3), th: 0.012, bevel: 0.004 });
    for (const y of [1.28, 1.62]) t.shell(boot, copper, { a0: 52 * DEG, a1: 308 * DEG, h0: y - 0.028, h1: y + 0.028, na: 18, nh: 3, off: 0.0075, th: 0.006, bevel: 0.002 });
    t.box(0.008, 0.075, 0.006, M.trimGlow, t.frame(boot, 0, 1.46, 0.025), { b: 0.002 });
    // the fur: four ragged rows of locks folded over the top
    const p: V3 = [0, 0, 0], q: V3 = [0, 0, 0], e: V3 = [0, 0, 0];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 20; i++) {
      const a = ((i + r * 0.5) / 20) * TAU, w = 0.2, y = top + 0.02 - r * 0.013, len = 0.036 + 0.016 * h(i + side, r), lean = (h(i, r + 9) - 0.5) * 0.18, o = 0.016 + 0.004 * (3 - r);
      leg.pt(a - w, y, o, p); leg.pt(a + w, y, o, q); leg.pt(a + lean, y - len, o + 0.013 + 0.006 * h(i, r + 4), e);
      const mid: V3 = [0, 0, 0]; leg.pt(a, y - len * 0.3, o + 0.012, mid);
      t.polys([[p, e, mid], [mid, e, q], [p, mid, q]], fur, undefined, undefined, 0.7 + 0.5 * h(i, r + 2));
    }
    t.shell(leg, fur, { h0: top - 0.012, h1: top + 0.028, na: 22, nh: 4, off: (_u, v) => 0.02 - 0.006 * v, th: 0.012, bevel: 0.006, lining: true, shade: () => 0.8 });
  });
  f.kneePads(bronze, M.leather, 0.82);

  // ---- grey wool: a tunic to the thigh under everything
  t.on(TORSO).shell(torso, wool, { h0: f.beltY - 0.01, h1: m.armY - 0.03, na: 44, nh: 10, off: 0.006, th: 0.005 });
  f.tasset(8 * DEG, 166 * DEG, 0.2, wool, M.leather, { flare: 0.13, off: 0.006, na: 20, pleats: [6, 0.012] });
  // the saffron half-skirt: wrapped round the right side only, from the middle of the back to just past the buckle
  f.tasset(-190 * DEG, 6 * DEG, 0.36, M.cloth2, bronze, { flare: 0.17, off: 0.014, na: 44, pleats: [13, 0.02], skew: 0.05, stiff: 0.2 });
  // a drover's girdle with a bronze boss
  f.belt(M.leather, { h: 0.085, off: 0.019, y: f.beltY + 0.012 });
  f.belt(copper, { h: 0.01, off: 0.0235, y: f.beltY + 0.046 });
  f.belt(copper, { h: 0.01, off: 0.0235, y: f.beltY - 0.022 });
  t.on('pelvis').lathe([[0.046, 0], [0.046, 0.006], [0.038, 0.012], [0.03, 0.01], [0.018, 0.02], [0, 0.023]], 18, bronze, f.onBelt(0, 0.018, 0.012).multiply(place(0, 0, 0, PI / 2)));
  t.both(() => { for (const a of [38, 74, 112]) t.on('pelvis').lathe([[0.013, 0], [0.012, 0.006], [0, 0.009]], 8, copper, f.onBelt(a * DEG, 0.022, 0.012).multiply(place(0, 0, 0, PI / 2))); });

  // ---- the cuirass: rows of scales, each hanging over the one below
  t.on(TORSO);
  const y0 = f.beltY + 0.066, y1 = m.armY - 0.052, rows = 7, dy = (y1 - y0) / (rows - 1);
  for (let r = 0; r < rows; r++) {
    const n = 24, y = y0 + r * dy;
    for (let i = 0; i < n; i++) {
      const a = ((i + (r % 2) * 0.5) / n) * TAU, w = ((torso.radius(a, y) + 0.014) * TAU) / n * 1.14;
      scale(t, t.frame(torso, a, y, 0.012), w, dy * 1.55, bronze, 0.5 + 0.4 * h(i, r) + 0.03 * r);
    }
  }
  t.shell(torso, M.leather, { h0: y1 + 0.018, h1: y1 + 0.038, na: 44, nh: 3, off: 0.0175, th: 0.01, bevel: 0.003 });
  // shoulder straps
  t.both(() => t.strap([[0.1, m.armY - 0.045, 0.12], [0.112, m.armY + 0.045, 0.045], [0.112, m.armY + 0.05, -0.05], [0.1, m.armY - 0.045, -0.13]], 0.06, M.leather, { off: 0.013, th: 0.009, n: 16 }));

  // ---- the wrap: a broad grey length thrown over the left shoulder, down across the scales and round under the right arm
  const across = (w: number, o: number, d: number, mt: Mat) => t.strap([[0.1, m.armY + 0.06 + d, 0.02], [0.075, m.emblemY + 0.05 + d, 0.15], [-0.02, m.emblemY - 0.06 + d, 0.17], [-0.12, m.chestY - 0.03 + d, 0.1], [-0.16, m.chestY - 0.055 + d, -0.01], [-0.1, m.chestY - 0.01 + d, -0.14], [0.0, m.emblemY - 0.02 + d, -0.17], [0.08, m.emblemY + 0.08 + d, -0.13]], w, mt, { off: o, th: 0.008, n: 44, closed: true, wrap: torso, across: 6 });
  across(0.115, 0.027, 0, wool); across(0.062, 0.034, 0.018, fold); across(0.012, 0.037, -0.04, M.cloth2);
  // its brooch: a weather arrow over a curl of wind
  t.on('spine_03');
  const B = t.frame(torso, 24 * DEG, m.emblemY + 0.034, 0.036);
  t.lathe([[0.043, 0], [0.043, 0.005], [0.036, 0.009], [0.034, 0.006], [0, 0.007]], 20, bronze, B.clone().multiply(place(0, 0, 0, PI / 2)));
  t.prism([[0.036, 0.006], [0.012, 0.022], [0.016, 0.01], [-0.018, 0.01], [-0.028, 0.02], [-0.036, 0.02], [-0.03, 0.006], [-0.036, -0.008], [-0.028, -0.008], [-0.018, 0.002], [0.016, 0.002], [0.012, -0.01]], 0.005, M.glow, B.clone().multiply(place(0, 0.002, 0.006)), { b: 0.001 });
  t.tube(Array.from({ length: 8 }, (_, i): V3 => { const a = 1.57 - i * 0.62, r = 0.009; const v = new THREE.Vector3(i ? 0.008 + Math.cos(a) * r : -0.022, i ? -0.021 + Math.sin(a) * r : -0.012, 0.009).applyMatrix4(B); return [v.x, v.y, v.z]; }), 0.0022, copper, { n: 14, sides: 5 });
  // the rest of it, rolled round the neck
  t.on({ near: /^(neck_01|spine_03|clavicle_.)$/ });
  { const n0 = f.neck.radius(PI / 2, m.neckY + 0.02), cz = f.neck.centre(m.neckY + 0.02)[1];
    for (const [y, r, w, tilt, mt] of [[m.neckY - 0.022, 0.052, 0.027, 0.034, wool], [m.neckY + 0.006, 0.034, 0.022, 0.004, fold]] as const) {
      const S: Surf = { pt: (a, hh, off, o) => { const c = Math.cos(hh), q = n0 + r + (w + off) * c + 0.004 * Math.sin(a * 4 + hh * 3); o[0] = Math.sin(a) * q * 1.08; o[1] = y - tilt * Math.cos(a) + (w * 0.95 + off) * Math.sin(hh); o[2] = cz + 0.004 + Math.cos(a) * q; } };
      t.shell(S, mt, { h0: -PI * 0.95, h1: PI * 0.95, na: 28, nh: 9, off: 0, th: 0.001, bevel: 0, shade: (_u, v) => 0.66 + 0.34 * Math.sin(v * PI) });
    } }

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
    ring(at, 0.36, 0.0145); ring(at, 0.62, 0.0145, 0.009); ring(at, 0.67, 0.0145, 0.009); ring(at, 0.955, 0.012, 0.016);
  });
}

const MAKE: Record<string, (f: Fitting) => void> = { thunderhead, ironroot, zephyra, helia, foldwalker, tessel, ramjack };
const cache = new Map<string, Dressed>();

export function dress(info: FighterInfo, scan: BodyScan, marks: Marks, head: THREE.Box3): Dressed {
  const old = cache.get(info.id);
  if (old) return old;
  const f = new Fitting(scan, marks, head);
  MAKE[info.id]?.(f);
  const { bootTop, cuffX, hideHead, hideHands } = f, wrist = marks.wristX;
  const made: Dressed = {
    geometry: f.t.build(),
    triangles: f.t.triangles,
    hidden: (x, y, _z, bone) => {
      if (/^(foot|ball)/.test(bone)) return true;
      if (/^calf/.test(bone)) return y < bootTop - 0.035;
      if (/^(lowerarm|hand)/.test(bone) || (hideHands && /^(index|middle|ring|pinky|thumb)/.test(bone))) return Math.abs(x) > cuffX && (hideHands || Math.abs(x) < wrist);
      return hideHead && bone === 'Head' && y > marks.chinY - 0.01;
    },
  };
  cache.set(info.id, made);
  return made;
}
