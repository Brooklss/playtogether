/**
 * Faces. All heroes share two sculpted heads and a skeleton without a single
 * face bone; this file gives each of them a face of their own and makes it move.
 *
 * SHAPE. `FACES` holds a few numbers per hero (jaw, chin, nose, eyes…). They
 * drive one smooth bend of space (`warp`), measured in millimetres from the
 * eyes, that is applied once, to everything on the head: skin, eyeballs, brows,
 * hair, beard and whatever the costume puts there. So it all still fits.
 *
 * EXPRESSION. Eight movements (`M`: jaw, snarl, blink, brows…) are worked out
 * once per hero as an offset for each vertex they move, positions and normals.
 * Each frame `drive` reads the fighter's state and eases eight weights, and
 * `write` adds the offsets up for the thousand or so vertices of the face, which
 * lie next to each other in the buffer: one small upload, nothing at all while
 * the face is still. The geometry itself changes, so mirrors, afterimages and a
 * head that has been cut off all wear the same expression.
 *
 * Helmets have no face, but their lit visor flickers, narrows and goes out.
 */
import * as THREE from 'three';
import type { FighterState, MoveDef, MoveSlot } from '../sim/types';
import type { Template } from './bodies';
import type { Bin } from './bin';
import { Kind } from './garment';

// ---------------------------------------------------------------- who has which face

type RGB = readonly [number, number, number];
/** Lengths in millimetres, widths as a factor (1 = the head as sculpted), angles in radians. */
interface Shape {
  /** The whole head: breadth, how much higher the skull, how far the forehead comes forward. */
  wide: number; skull: number; forehead: number;
  jaw: number; jawLen: number; chin: number; chinWide: number;
  /** Cheekbones out, and the hollow under them. */
  cheek: number; hollow: number;
  ridge: number;
  nose: number; noseLen: number; noseOut: number; bridge: number;
  lips: number; mouth: number;
  eyes: number; eyeGap: number; eyeTilt: number; eyeUp: number;
  ear: number;
  /** Lines of age and weather, and an uneven surface (0 = smooth, 1 = deep). */
  worn: number;
  /** Eyebrows: thickness, tilt (outer end up), height; 0 thickness = none. */
  brow: number; browTilt: number; browUp: number;
  /** Tints that multiply the skin picture: lips, round the eyes, unshaven jaw, and the skin all over. */
  lipTint: RGB; eyeTint: RGB; stubble: RGB; skin: RGB;
  /** The face at rest, and what winning looks like. */
  rest: Partial<Record<keyof typeof M, number>>;
  win: Partial<Record<keyof typeof M, number>>;
}
const PLAIN: RGB = [1, 1, 1];
const SCULPTED: Shape = {
  wide: 1, skull: 0, forehead: 0, jaw: 1, jawLen: 0, chin: 0, chinWide: 1, cheek: 0, hollow: 0, ridge: 0, nose: 1, noseLen: 0, noseOut: 0, bridge: 0,
  lips: 0, mouth: 1, eyes: 1, eyeGap: 0, eyeTilt: 0, eyeUp: 0, ear: 1, worn: 0, brow: 1, browTilt: 0, browUp: 0,
  lipTint: PLAIN, eyeTint: PLAIN, stubble: PLAIN, skin: PLAIN, rest: {}, win: { smile: 0.7, squint: 0.3 },
};

/** The movements of a face. */
export const M = { jaw: 0, snarl: 1, smile: 2, sour: 3, blink: 4, squint: 5, browDown: 6, browUp: 7 } as const;
const MN = 8;
type Look = Partial<Record<keyof typeof M, number>>;

/** Keyed by variant, or by id for the original fighter. Whoever is missing has a helmet (or is as sculpted). */
const FACES: Record<string, Partial<Shape>> = {
  // A boulder of a man: broad and low, heavy ridge, wide flat nose, small deep eyes.
  ironroot: { wide: 1.06, skull: -7, jaw: 1.15, jawLen: 2, chin: 4, chinWide: 1.3, cheek: 4, ridge: 6, nose: 1.38, noseLen: -3, noseOut: 0, bridge: -2, lips: 0.6, mouth: 1.12, eyes: 0.87, eyeGap: 1, ear: 1.15, worn: 0.35, brow: 1.45, browUp: -2,
    lipTint: [0.86, 0.8, 0.8], eyeTint: [0.74, 0.7, 0.7], skin: [0.88, 0.84, 0.82], rest: { browDown: 0.3 }, win: { browDown: 0.7, squint: 0.4, sour: 0.25 } },
  // Only the eyes show between mask and veil: large, wide-set, turned up.
  zephyra: { wide: 0.96, jaw: 0.94, chinWide: 0.85, cheek: 2, nose: 0.88, eyes: 1.15, eyeGap: 1, eyeTilt: 0.1, eyeTint: [0.8, 0.72, 0.74], rest: { browDown: 0.12 }, win: { smile: 0.9, squint: 0.75 } },
  // Calm and regal: high cheekbones, tapered jaw, a fine straight nose, full lips, long raised eyes.
  helia: { wide: 0.98, skull: 3, jaw: 0.9, jawLen: 1, chin: 2, chinWide: 0.8, cheek: 5, hollow: 2, nose: 0.9, noseLen: 2, bridge: 3, lips: 2.6, mouth: 0.97, eyes: 1.1, eyeTilt: 0.1, ear: 0.9, brow: 0.75, browTilt: 0.12, browUp: 3,
    lipTint: [0.8, 0.45, 0.45], eyeTint: [0.72, 0.6, 0.55], skin: [0.95, 0.88, 0.84], rest: { browUp: 0.1 }, win: { smile: 0.75, browUp: 0.15, squint: 0.2 } },
  // Weathered and long: tall forehead, big hooked nose, hollow cheeks, narrow chin.
  thunderhead: { wide: 0.97, skull: 6, forehead: 3, jaw: 0.96, jawLen: 11, chin: 3, chinWide: 1.02, cheek: 6, hollow: 5, ridge: 3, nose: 1.12, noseLen: 6, noseOut: 5, bridge: 6, lips: 1.4, mouth: 1.02, eyes: 0.96, eyeGap: -1, eyeTilt: -0.05, ear: 1.05, worn: 0.6, brow: 1.15, browTilt: 0.1,
    lipTint: [0.8, 0.72, 0.74], eyeTint: [0.7, 0.66, 0.68], stubble: [0.72, 0.72, 0.76], skin: [0.72, 0.66, 0.64], rest: { browDown: 0.12 }, win: { browDown: 0.4, smile: 0.7, snarl: 0.3 } },
  // Young, lean and often hit: a nose broken flat, small pointed chin, thick lips, ears that have seen gloves.
  strait: { wide: 0.955, skull: -1, jaw: 0.87, jawLen: -5, chin: -1, chinWide: 0.76, cheek: 3, hollow: 1, ridge: 0, nose: 1.22, noseLen: -4, noseOut: -5, bridge: -5, lips: 2.6, mouth: 0.93, eyes: 1.12, eyeGap: 2, eyeTilt: 0.03, ear: 1.22, brow: 0.72, browTilt: 0.05, browUp: 1.5,
    lipTint: [0.92, 0.78, 0.78], stubble: [0.93, 0.92, 0.93], skin: [1.12, 1.08, 1.02], rest: {}, win: { smile: 1.2, snarl: 0.4, squint: 0.35, browUp: 0.15 } },
  // Made, not born: a slab of a jaw, a brow like a ledge, no eyebrows, hardly any lips or ears.
  kiln: { wide: 1.07, skull: 8, forehead: 4, jaw: 1.24, jawLen: 9, chin: 7, chinWide: 1.5, cheek: 6, hollow: 5, ridge: 9, nose: 1.12, noseLen: 1, noseOut: -3, bridge: 1, lips: -1.6, mouth: 1.2, eyes: 0.82, eyeGap: 1.5, ear: 0.72, worn: 1.15, brow: 0,
    lipTint: [0.78, 1.0, 1.02], eyeTint: [0.55, 0.5, 0.5], rest: { browDown: 0.35, sour: 0.2 }, win: { browDown: 0.9, squint: 0.3, sour: 0.3 } },
};

// ---------------------------------------------------------------- measuring

type V = [number, number, number];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 at `a`, 1 at `b` (either way round), smooth. */
const S = (a: number, b: number, v: number) => { const t = (v - a) / (b - a); return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };
/** A soft hill, in one direction and in space (nothing at all beyond three times its width). */
const G = (d: number, r: number) => { const q = (d * d) / (r * r); return q > 9 ? 0 : Math.exp(-q); };
const bump = (x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number) => { const a = x - cx, b = y - cy, c = z - cz, q = (a * a + b * b + c * c) / (r * r); return q > 9 ? 0 : Math.exp(-q); };

/** The edges of the lids, out from the nose, measured from the middle of the eye (mm); upper and lower. */
const LIDS: Record<Template['kind'], readonly [readonly (readonly [number, number])[], readonly (readonly [number, number])[]]> = {
  male: [[[-15, -3.4], [-10.4, 2.8], [-6.7, 3.8], [-0.6, 3.6], [5.3, 3.6], [12.2, 3.5], [15.7, 2.6], [19, 2.4]], [[-15, -3.8], [-10.6, -5.5], [-6.9, -6.7], [-2, -7.5], [3.9, -6.8], [7.3, -5.5], [10.6, -4.1], [13.8, -1.8], [19, 2]]],
  female: [[[-16, -0.6], [-10.5, 1.1], [-7, 1.7], [-1.4, 2.4], [4.9, 2.9], [11.2, 3], [14.6, 2.4], [19, 1.4]], [[-16, -5.6], [-9.5, -7.5], [-4.2, -7.7], [2.5, -7.8], [6.3, -7.4], [11.5, -6.6], [15.5, -3.1], [19, 0.6]]],
};
const along = (line: readonly (readonly [number, number])[], x: number) => {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) if (x <= line[i][0]) { const [a, p] = line[i - 1], [b, q] = line[i]; return p + ((q - p) * (x - a)) / (b - a); }
  return line[line.length - 1][1];
};

/** Which lip a vertex belongs to: they touch, so the place alone does not say. 1 = lower, 0 = upper, -1 = neither knows (go by height). */
type Lip = -1 | 0 | 1;
/** What a piece of a face is, for the movements that not everything follows. */
const enum Part { Skin, Tooth, Lash, Brow, Beard, Hair, Worn, Veil }

/** A head measured in face space: millimetres from the point between the eyes at the depth of the nose tip, scaled to the male head. */
class Head {
  /** Metres per face millimetre. */
  readonly k: number;
  readonly oy: number; readonly oz: number;
  /** Middle of the hero's left eyeball, height of the line between the lips. */
  readonly eye: V; readonly lipY: number;
  readonly lids: (typeof LIDS)['male'];
  constructor(tpl: Template, eye: V) {
    const m = tpl.marks;
    this.k = (m.eyeY - m.chinY) / 128;
    this.oy = m.eyeY; this.oz = m.faceZ;
    this.eye = this.to(eye);
    this.lids = LIDS[tpl.kind];
    // The mouth is a flat pocket: the back of it lies at the height of the line between the lips.
    let sum = 0, n = 0;
    const v = tpl.verts, p: V = [0, 0, 0];
    for (let i = 0; i < v.length; i += 3) {
      p[0] = v[i]; p[1] = v[i + 1]; p[2] = v[i + 2];
      if (Math.abs(p[0]) > 0.007 * this.k * 1000 || p[2] < 0) continue;
      const q = this.to(p);
      if (q[1] < -60 && q[1] > -95 && q[2] < -40 && q[2] > -52) { sum += q[1]; n++; }
    }
    this.lipY = n ? sum / n - 1.8 : -78;
  }
  to(p: V): V { return [p[0] / this.k, (p[1] - this.oy) / this.k, (p[2] - this.oz) / this.k]; }
  from(p: V): V { return [p[0] * this.k, p[1] * this.k + this.oy, p[2] * this.k + this.oz]; }

  /** How deep in a line of the face a point lies (0…1): nose to mouth corner, under the eye, across the forehead, between the brows, down the cheek. */
  crease(x: number, y: number, z: number): number {
    if (z < -95) return 0;
    const L = this.lipY, E = this.eye;
    const line = (ax: number, ay: number, bx: number, by: number, r: number) => { const dx = bx - ax, dy = by - ay, t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)); return G(Math.hypot(x - ax - dx * t, y - ay - dy * t), r); };
    const h = x * x * 0.004;
    return clamp01(line(18, L + 26, 40, L - 18, 5.2) + 0.7 * line(E[0] - 11, E[1] - 18, E[0] + 13, E[1] - 20, 4) + 0.8 * (G(y - 37 + h, 3.6) + G(y - 52 + h, 3.6)) * S(46, 26, x) + 0.9 * line(6, 14, 5, 27, 3) + 0.8 * line(53, -52, 47, L - 14, 5));
  }

  /** The bend that makes this head that hero's. Face space; `ears`: false for hair, which lies beside them. */
  warp(p: V, f: Shape, ears = true): V {
    const s = p[0] < 0 ? -1 : 1, L = this.lipY, E = this.eye;
    let x = Math.abs(p[0]), y = p[1], z = p[2];
    { // eyes: a ball of space round each is moved, turned and scaled as one piece
      const w = 1 - S(21, 40, Math.hypot(x - E[0], y - E[1], (z - E[2] - 10) * 0.5));
      if (w > 0) {
        const a = f.eyeTilt * w, c = Math.cos(a), t = Math.sin(a), k = 1 + (f.eyes - 1) * w, dx = (x - E[0]) * k, dy = (y - E[1]) * k;
        x = E[0] + dx * c - dy * t + f.eyeGap * w; y = E[1] + dx * t + dy * c + f.eyeUp * w; z = E[2] + (z - E[2]) * (1 + (f.eyes - 1) * w * 0.6);
      }
    }
    const front = S(-85, -30, z);
    { // nose
      const m = S(28, 14, x) * S(-66, -56, y) * (1 - S(-24, 2, y)) * S(-45, -20, z);
      x *= 1 + (f.nose - 1) * m;
      const mid = S(27, 9, x);
      y -= f.noseLen * mid * S(-4, -40, y) * S(-68, -54, y);
      z += f.noseOut * mid * S(-8, -40, y) * S(-66, -52, y);
      z += f.bridge * G(x, 9) * G(y + 16, 15);
    }
    { // mouth
      const u = y - L, near = S(34, 14, x) * front;
      x *= 1 + (f.mouth - 1) * G(u, 18) * S(48, 26, x) * front;
      z += f.lips * 0.8 * G(u, 10) * near;
      y += f.lips * 1.1 * (u / 7) * Math.exp(0.5 - (u * u) / 98) * near;
    }
    // cheeks
    { const w = bump(x, y, z, 58, -30, -52, 25); x += f.cheek * 0.8 * w; z += f.cheek * 0.5 * w; }
    { const w = bump(x, y, z, 52, -74, -48, 23); x -= f.hollow * w; z -= f.hollow * 0.5 * w; }
    // brow and forehead
    z += f.ridge * G(y - 15, 11) * S(58, 34, x) * front;
    z += f.forehead * S(14, 45, y) * S(120, 70, y) * front * S(70, 20, x);
    y += f.skull * S(18, 100, y);
    if (f.worn && z > -110) { // lines, and lumps that are not the same on both sides (none near the lids and lips, which have to meet)
      const q = p[0], away = S(20, 32, Math.hypot(x - E[0], y - E[1])) * S(12, 24, Math.hypot(Math.max(0, x - 22), y - L)) * S(-110, -85, z);
      z += f.worn * (away * 1.5 * Math.sin(q * 0.105 + 1.3) * Math.sin(y * 0.12 + q * 0.03) - 2.3 * this.crease(Math.abs(p[0]), p[1], p[2]));
    }
    // jaw and chin
    x *= 1 + (f.jaw - 1) * S(-32, -92, y);
    { const w = S(-94, -122, y) * S(-75, -38, z); x *= 1 + (f.chinWide - 1) * w; }
    z += f.chin * G(y + 118, 20) * S(40, 14, x) * S(-75, -45, z);
    y -= f.jawLen * S(-62, -120, y);
    if (ears) { const w = S(76, 83, x) * (z > -150 && z < -70 ? 1 : 0) * S(-90, -75, y) * S(15, 0, y); if (w > 0) { const k = 1 + (f.ear - 1) * w; x = 78 + (x - 78) * k; y = -36 + (y + 36) * k; z = -112 + (z + 112) * k; } }
    return [s * x * f.wide, y, z];
  }

  /** Where movement `m`, all the way, takes a point of the head as sculpted. */
  move(m: number, p: V, lip: Lip, part: Part): V {
    const s = p[0] < 0 ? -1 : 1, x = Math.abs(p[0]), y = p[1], z = p[2], L = this.lipY, u = y - L;
    const front = S(-100, -55, z), lower = lip < 0 ? (u < 0 ? 1 : 0) : lip, corner = bump(x, y, z, 26, L, -32, 15);
    let dx = 0, dy = 0, dz = 0;
    switch (m) {
      case M.jaw: {
        // The lower half turns about the hinge in front of the ears; the lips part only between the corners.
        let w = 1 - S(-26, 13, u);
        if (part !== Part.Worn && part !== Part.Veil) { const b = S(27, 21.5, x) * (lip < 0 ? S(4, 1, Math.abs(u)) || (Math.abs(u) < 40 ? 1 : 0) : 1); w = lower ? w + (1 - w) * b : w * (1 - b); }
        w *= part === Part.Veil ? S(-175, -110, z) : S(74, 62, x) * S(-108, -78, z);
        w *= z < -45 ? S(-170, -132, y) : 1;
        const a = 0.27 * w, hy = -44, hz = -110, c = Math.cos(a), t = Math.sin(a), ry = y - hy, rz = z - hz;
        dy = ry * c - rz * t - ry; dz = ry * t + rz * c - rz;
        dx = -2.5 * corner;
        if (part === Part.Skin) {
          // the upper lip gives a little; behind the lips floor and roof draw back, or there would be no room in there
          const deep = lip < 0 || z < -58 ? 0 : S(29, 25, x) * S(12, 7, Math.abs(u)) * S(-3, 9, -31 - x * x * 0.022 - z);
          dy += deep * (lower ? -13 * w : 7); if (!lower) dy += 1.8 * S(24, 8, x) * S(22, 4, u) * front * (1 - deep);
        }
        break;
      }
      case M.snarl: {
        const mid = S(29, 17, x) * front;
        if (lower) dy = -5.2 * mid * S(-20, -2, u); else dy = 5 * mid * S(24, 3, u) * (0.72 + 0.28 * G(x - 13, 8));
        dx = 3.2 * corner; dy -= 0.5 * corner; dz = -0.8 * mid * G(u, 14);
        { const w = bump(x, y, z, 17, -50, -22, 11); dy += 1.8 * w; dx += 1.2 * w; }
        { const w = bump(x, y, z, 36, -32, -38, 18); dy += 1.6 * w; dz += 1.2 * w; }
        break;
      }
      case M.smile: {
        const c = bump(x, y, z, 27, L, -34, 18);
        dx = 6.5 * c; dy = 7.5 * c; dz = -3 * c;
        { const w = bump(x, y, z, 43, -44, -38, 19); dx += 1.6 * w; dy += 4.2 * w; dz += 3.6 * w; }
        dy += (lower ? 0.4 : 1.1) * G(x - 14, 8) * G(u, 9) * front;
        break;
      }
      case M.sour: {
        dx = 4 * corner; dy = -5.5 * corner; dz = -1.2 * corner;
        { const w = bump(x, y, z, 0, L - 24, -26, 14); dy += 2.4 * w; dz += 1.2 * w; }
        dy += 1.2 * S(24, 8, x) * G(u, 8) * front;
        break;
      }
      case M.blink: case M.squint: {
        if (part === Part.Worn || part === Part.Veil || part === Part.Brow) break;
        // the lids slide over the eyeball
        const E = this.eye, e = x - E[0], h = y - E[1], d = z - E[2], up = along(this.lids[0], e), lo = along(this.lids[1], e), side = S(24, 17.5, Math.abs(e)), skin = part === Part.Lash ? 1 : S(1, 9, d);
        if (h > (up + lo) / 2) {
          const t = Math.max(0, h - up), w = side * skin * (part === Part.Lash ? 1 : Math.exp(-Math.max(0, t - 0.5) / 2.6) * S(12, 6, t)), to = m === M.blink ? lo + 0.16 * (up - lo) : up - 0.22 * (up - lo);
          dy = (to - up) * w;
          const R = part === Part.Lash ? 17 : 16.6, z0 = Math.sqrt(Math.max(9, R * R - e * e - up * up)), z1 = Math.sqrt(Math.max(9, R * R - e * e - to * to));
          dz = (z1 - z0) * w + (part === Part.Lash ? 0 : 0.5 * w * (m === M.blink ? 1 : 0.2));
        } else {
          const t = Math.max(0, lo - h), w = side * skin * Math.exp(-t / 6) * S(20, 12, t);
          dy = (m === M.blink ? 0.16 : 0.3) * (up - lo) * w; dz = 0.5 * w;
        }
        if (m === M.squint) { const w = bump(x, y, z, 38, -30, -40, 17); dy += 2.6 * w; dz += 1.4 * w; }
        break;
      }
      case M.browDown: {
        // (between the eyes it starts further down the nose, or the skin would fold)
        const h = S(4.5 - 20 * S(19, 8, x), 12 + 4 * S(19, 8, x), y) * S(48, 22, y) * front, inner = S(48, 12, x);
        dy = -(1.2 + 5.6 * inner) * h; dx = -3 * h * S(2, 14, x) * S(38, 20, x); dz = 1.6 * h * inner;
        break;
      }
      case M.browUp: {
        const h = S(4.5, 12, y) * S(60, 24, y) * front, inner = S(44, 10, x);
        dy = (7.5 * inner - 1) * h; dx = -1.2 * h * S(2, 14, x) * S(38, 20, x);
        break;
      }
    }
    return [s * (x + dx), y + dy, z + dz];
  }
}

// ---------------------------------------------------------------- working it out, once per hero

/** The moving vertices of one mesh: where they are at rest, and the sparse offsets (position, normal) of each movement. In the mesh's own space. */
interface Moving { n: number; base: Float32Array; norm: Float32Array; morphs: { at: Uint16Array; d: Float32Array }[] }

const _m3 = new THREE.Matrix3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();

/** From a mesh's own space to the head's rest pose. */
function toRest(tpl: Template, mesh: THREE.Mesh): THREE.Matrix4 {
  const arm = tpl.scene.getObjectByName('Armature') ?? tpl.scene, k = arm.matrixWorld.clone().invert().multiply(mesh.matrixWorld), s = mesh as THREE.SkinnedMesh;
  if (!s.isSkinnedMesh) return k;
  const i = s.skeleton.bones.findIndex((b) => b.name === 'Head');
  return k.multiply(s.bindMatrixInverse).multiply(s.skeleton.bones[i].matrixWorld).multiply(s.skeleton.boneInverses[i]).multiply(s.bindMatrix);
}

interface Pt { i: number; w: number; lip: Lip; part: Part }
/** Bend a mesh's head vertices for good, and work out their movements. `pts[j]` ends up as vertex j of the result. */
function shape(head: Head, f: Shape, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, nor: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, M4: THREE.Matrix4, pts: Pt[], moves: readonly number[], before?: (p: V, part: Part) => void): Moving {
  const n = pts.length, base = new Float32Array(n * 3), norm = new Float32Array(n * 3), inv = M4.clone().invert(), e = inv.elements, H = 0.6;
  const morphs = Array.from({ length: MN }, () => ({ at: [] as number[], d: [] as number[] }));
  _m3.setFromMatrix4(M4);
  const N2 = _m3.clone(), back = new THREE.Matrix3().setFromMatrix4(inv);
  const p: V = [0, 0, 0], F = (m: number, x: number, y: number, z: number, lip: Lip, part: Part, w: number): V => {
    let q: V = [x, y, z];
    if (m >= 0) { const r = head.move(m, q, lip, part); q = w < 1 ? [x + (r[0] - x) * w, y + (r[1] - y) * w, z + (r[2] - z) * w] : r; }
    const r = head.warp(q, f, part !== Part.Beard && part !== Part.Hair);
    return w < 1 ? [q[0] + (r[0] - q[0]) * w, q[1] + (r[1] - q[1]) * w, q[2] + (r[2] - q[2]) * w] : r;
  };
  // A normal goes with the inverse transpose of the bend's derivative, taken by differences.
  const turn = (m: number, q: V, at: V, lip: Lip, part: Part, w: number, a: THREE.Vector3): THREE.Vector3 => {
    const X = F(m, q[0] + H, q[1], q[2], lip, part, w), Y = F(m, q[0], q[1] + H, q[2], lip, part, w), Z = F(m, q[0], q[1], q[2] + H, lip, part, w);
    for (const D of [X, Y, Z]) for (let c = 0; c < 3; c++) D[c] = (D[c] - at[c]) / H;
    // rows of the cofactor matrix are cross products of the columns
    _w.set(
      a.x * (Y[1] * Z[2] - Y[2] * Z[1]) + a.y * (Z[1] * X[2] - Z[2] * X[1]) + a.z * (X[1] * Y[2] - X[2] * Y[1]),
      a.x * (Y[2] * Z[0] - Y[0] * Z[2]) + a.y * (Z[2] * X[0] - Z[0] * X[2]) + a.z * (X[2] * Y[0] - X[0] * Y[2]),
      a.x * (Y[0] * Z[1] - Y[1] * Z[0]) + a.y * (Z[0] * X[1] - Z[1] * X[0]) + a.z * (X[0] * Y[1] - X[1] * Y[0]));
    // folded over (deep in a corner): leave it as it was
    if (_w.dot(a) <= 0.05 * _w.length()) return _w.copy(a);
    return _w.normalize();
  };
  const a = new THREE.Vector3(), n0 = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const { i, w, lip, part } = pts[j];
    _v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(M4);
    p[0] = _v.x; p[1] = _v.y; p[2] = _v.z;
    const q = head.to(p);
    before?.(q, part);
    a.set(nor.getX(i), nor.getY(i), nor.getZ(i)).applyMatrix3(N2).normalize();
    const at = F(-1, q[0], q[1], q[2], lip, part, w), r = head.from(at);
    _v.set(r[0], r[1], r[2]).applyMatrix4(inv); base[j * 3] = _v.x; base[j * 3 + 1] = _v.y; base[j * 3 + 2] = _v.z;
    n0.copy(turn(-1, q, at, lip, part, w, a));
    _v.copy(n0).applyMatrix3(back).normalize(); norm[j * 3] = _v.x; norm[j * 3 + 1] = _v.y; norm[j * 3 + 2] = _v.z;
    for (const m of moves) {
      const r = head.move(m, q, lip, part);
      if (Math.abs(r[0] - q[0]) + Math.abs(r[1] - q[1]) + Math.abs(r[2] - q[2]) < 0.04) continue;
      const to = F(m, q[0], q[1], q[2], lip, part, w), dx = (to[0] - at[0]) * head.k, dy = (to[1] - at[1]) * head.k, dz = (to[2] - at[2]) * head.k;
      if (dx * dx + dy * dy + dz * dz < 2.5e-9) continue; // less than a twentieth of a millimetre
      const o = morphs[m], nm = turn(m, q, to, lip, part, w, a);
      _v.copy(nm).applyMatrix3(back).normalize();
      o.at.push(j);
      o.d.push(e[0] * dx + e[4] * dy + e[8] * dz, e[1] * dx + e[5] * dy + e[9] * dz, e[2] * dx + e[6] * dy + e[10] * dz, _v.x - norm[j * 3], _v.y - norm[j * 3 + 1], _v.z - norm[j * 3 + 2]);
    }
  }
  return { n, base, norm, morphs: morphs.map((o) => ({ at: Uint16Array.from(o.at), d: Float32Array.from(o.d) })) };
}

/** Which lip each vertex near the mouth belongs to: whichever of nose and chin is nearer along the skin. */
function lips(tpl: Template, head: Head, index: ArrayLike<number>): Int8Array {
  const v = tpl.verts, n = v.length / 3, out = new Int8Array(n).fill(-1), P: V[] = [], id = new Map<string, number>(), weld = new Int32Array(n).fill(-1), L = head.lipY;
  const near = (q: V) => Math.abs(q[0]) < 34 && q[1] > L - 26 && q[1] < L + 24 && q[2] > -55;
  for (let i = 0; i < n; i++) {
    const q = head.to([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]); P.push(q);
    if (!near(q)) continue;
    const key = `${Math.round(v[i * 3] * 5e4)},${Math.round(v[i * 3 + 1] * 5e4)},${Math.round(v[i * 3 + 2] * 5e4)}`;
    if (!id.has(key)) id.set(key, i);
    weld[i] = id.get(key)!;
  }
  const next = new Map<number, Set<number>>(), link = (a: number, b: number) => { let s = next.get(a); if (!s) next.set(a, (s = new Set())); s.add(b); };
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) { const a = weld[index[t + c]], b = weld[index[t + ((c + 1) % 3)]]; if (a >= 0 && b >= 0 && a !== b) { link(a, b); link(b, a); } }
  const run = (seed: (q: V) => boolean) => {
    const d = new Map<number, number>(), open = new Set<number>();
    for (const a of next.keys()) if (seed(P[a])) { d.set(a, 0); open.add(a); }
    while (open.size) {
      let a = -1, best = 1e9;
      for (const o of open) if (d.get(o)! < best) { best = d.get(o)!; a = o; }
      open.delete(a);
      for (const b of next.get(a)!) { const w = best + Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1], P[a][2] - P[b][2]); if (w < (d.get(b) ?? 1e9)) { d.set(b, w); open.add(b); } }
    }
    return d;
  };
  const up = run((q) => q[1] > L + 9), lo = run((q) => q[1] < L - 11);
  for (let i = 0; i < n; i++) if (weld[i] >= 0) out[i] = (lo.get(weld[i]) ?? 1e9) < (up.get(weld[i]) ?? 1e9) ? 1 : 0;
  // The far end of the pocket is as far from the one as from the other: it goes with the lip it is joined to.
  const far = (q: V) => q[2] < -38 && q[2] < -36 - q[0] * q[0] * 0.012 && Math.abs(q[1] - L) < 6, side = new Map<number, number>();
  for (const [a, to] of next) if (far(P[a])) { let s = 0; for (const b of to) if (!far(P[b])) s += out[b] ? 1 : -1; if (s) side.set(a, s > 0 ? 1 : 0); }
  for (let i = 0; i < n; i++) { const s = weld[i] >= 0 ? side.get(weld[i]) : undefined; if (s !== undefined) out[i] = s; }
  return out;
}

/** Everything about a hero's head that is the same however often they are built. */
interface Made {
  head: Head; shape: Shape;
  /** The skin: which vertex goes where (moving ones first), its fixed attributes, colours. */
  order: Uint32Array; back: Uint32Array; body: Moving; fixed: Map<string, THREE.BufferAttribute>; rest: { pos: Float32Array; nor: Float32Array };
  brows: Moving | null; eyes: { pos: Float32Array; nor: Float32Array; side: Int8Array; c: [V, V] } | null;
  pieces: Map<string, Moving>;
  worn: { at: Uint32Array; m: Moving } | null;
  teeth: { geometry: THREE.BufferGeometry; m: Moving };
}
const made = new Map<string, Made>();
const ALL = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** Copy an attribute with its vertices in a new order. */
function reorder(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, order: Uint32Array): THREE.BufferAttribute {
  const n = a.itemSize, src = a.array, T = src.constructor as { new(n: number): THREE.TypedArray }, out = new T(order.length * n), ia = a as THREE.InterleavedBufferAttribute, step = ia.isInterleavedBufferAttribute ? ia.data.stride : n, off = ia.isInterleavedBufferAttribute ? ia.offset : 0;
  for (let i = 0; i < order.length; i++) for (let c = 0; c < n; c++) out[i * n + c] = src[order[i] * step + off + c];
  const b = new THREE.BufferAttribute(out, n, a.normalized);
  const g = (a as THREE.BufferAttribute).gpuType; if (g !== undefined) b.gpuType = g;
  return b;
}

/** Give a copy of a geometry its own positions and normals and share the rest. */
function fork(g: THREE.BufferGeometry, bin: Bin): THREE.BufferGeometry {
  const o = new THREE.BufferGeometry();
  for (const n in g.attributes) o.setAttribute(n, g.attributes[n]);
  o.setIndex(g.index);
  own(o, bin, ['position', 'normal']);
  return o;
}
/** On dispose, free only the buffers that belong to this hero: the others are in use elsewhere. */
function own(o: THREE.BufferGeometry, bin: Bin, mine: string[]) {
  bin.add({ dispose() { for (const n of Object.keys(o.attributes)) if (!mine.includes(n)) o.deleteAttribute(n); o.index = null; o.dispose(); } });
}
const floats = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => { const out = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); } return out; };

/** Two rows of teeth and a tongue, in the rest pose. The lower half goes with the jaw. */
function makeTeeth(head: Head, f: Shape): Made['teeth'] {
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [], pts: Pt[] = [], L = head.lipY;
  const put = (q: V, n: V, c: RGB, low: boolean) => { const r = head.from(q); P.push(...r); N.push(...n); C.push(...c); pts.push({ i: pts.length, w: 1, lip: low ? 1 : 0, part: Part.Tooth }); return pts.length - 1; };
  const arc = (x: number) => -30.5 - x * x * 0.031;
  const row = (low: boolean) => {
    const count = low ? 12 : 10, half = low ? 19 : 21, d = low ? -1 : 1, bite = L + (low ? -2.9 : -3.4 - 0.9 * Math.max(0, 2 - f.lips)), // (thin lips hide more of them)
      long = low ? 7 : 8.5;
    let x = -half;
    for (let t = 0; t < count; t++) {
      const w = (2 * half) / count, x1 = x + w, start = pts.length;
      for (const [u, dark, out] of [[0.04, 0.5, -0.9], [0.22, 0.95, 0], [0.78, 0.95, 0], [0.96, 0.5, -0.9]] as const) for (const [h, k, o] of [[0, 0.92, -0.6], [0.2, 1, 0], [0.7, 0.92, 0], [1, 0.45, -0.4]] as const) {
        const px = x + (x1 - x) * u, slope = -px * 0.062, l = Math.hypot(1, slope), g = h === 1 ? [0.55, 0.22, 0.2] : [0.86, 0.82, 0.72];
        const back = 1 - 0.5 * S(10, 21, Math.abs(px)); // darker towards the corners
        put([px, bite + d * (h * long + (h === 0 && (u < 0.1 || u > 0.9) ? 0.5 : 0)), arc(px) + out + o - (low ? 1.6 : 0)], [-slope / l, 0, 1 / l], [g[0] * k * dark * back, g[1] * k * dark * back, g[2] * k * dark * back], low);
      }
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) { const a = start + c * 4 + r, b = a + 4; if (low) I.push(a, a + 1, b, b, a + 1, b + 1); else I.push(a, b, a + 1, b, b + 1, a + 1); }
      x = x1;
    }
  };
  row(false); row(true);
  { // tongue: a flattened dome
    const start = pts.length, nu = 8, nv = 5;
    for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) {
      const a = (u / nu - 0.5) * Math.PI, b = (v / nv) * Math.PI * 0.5, nx = Math.sin(a) * Math.cos(b), ny = Math.sin(b), nz = Math.cos(a) * Math.cos(b);
      put([nx * 14, L - 9.5 + ny * 5, -47 + nz * 11], [nx, ny, nz], [0.42, 0.13, 0.12], true);
    }
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = start + v * (nu + 1) + u, b = a + nu + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  const pos = new THREE.BufferAttribute(new Float32Array(P), 3), nor = new THREE.BufferAttribute(new Float32Array(N), 3), g = new THREE.BufferGeometry();
  const m = shape(head, { ...f, lips: 0 }, pos, nor, new THREE.Matrix4(), pts, [M.jaw]);
  g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3));
  g.setIndex(I);
  return { geometry: g, m };
}

/** The eyebrow mesh has the lashes in it too: tell them apart by the piece they are in. */
function lashes(index: ArrayLike<number>, n: number, y: (i: number) => number): Uint8Array {
  const up = Int32Array.from({ length: n }, (_, i) => i), find = (a: number) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let t = 0; t < index.length; t += 3) { const a = find(index[t]); up[find(index[t + 1])] = a; up[find(index[t + 2])] = a; }
  const sum = new Float32Array(n), cnt = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = find(i); sum[r] += y(i); cnt[r]++; }
  return Uint8Array.from({ length: n }, (_, i) => { const r = find(i); return sum[r] / cnt[r] < 6.5 ? 1 : 0; });
}

/** `hair`: the hair pieces this hero wears. */
function make(key: string, tpl: Template, wear: THREE.BufferGeometry, hair: ReadonlySet<string>): Made | null {
  const old = made.get(key);
  if (old) return old;
  const get = (n: string) => tpl.scene.getObjectByName(n) as THREE.SkinnedMesh | undefined, body = get('Body')!, eyes = get('Eyes');
  if (!eyes) return null;
  const f: Shape = { ...SCULPTED, ...FACES[key] };
  // ---- eyeballs
  const eM = toRest(tpl, eyes), eP = eyes.geometry.getAttribute('position'), lo = new THREE.Vector3(9, 9, 9), hi = lo.clone().negate();
  for (let i = 0; i < eP.count; i++) { _v.set(eP.getX(i), eP.getY(i), eP.getZ(i)).applyMatrix4(eM); if (_v.x > 0) { lo.min(_v); hi.max(_v); } }
  const mid = lo.add(hi).multiplyScalar(0.5), head = new Head(tpl, [mid.x, mid.y, mid.z]);
  const eInv = eM.clone().invert(), eN = floats(eyes.geometry.getAttribute('normal')), side = new Int8Array(eP.count), rel = new Float32Array(eP.count * 3), scale = f.eyes * 0.998;
  const centre = (s: number): V => { const r = head.from(head.warp([s * head.eye[0], head.eye[1], head.eye[2]], f)); _v.set(r[0], r[1], r[2]).applyMatrix4(eInv); return [_v.x, _v.y, _v.z]; };
  const was = (s: number) => _w.set(s * mid.x, mid.y, mid.z).applyMatrix4(eInv);
  for (let i = 0; i < eP.count; i++) {
    _v.set(eP.getX(i), eP.getY(i), eP.getZ(i)); const s = _w.copy(_v).applyMatrix4(eM).x > 0 ? 1 : -1; side[i] = s;
    _v.sub(was(s)).multiplyScalar(scale); rel[i * 3] = _v.x; rel[i * 3 + 1] = _v.y; rel[i * 3 + 2] = _v.z;
  }
  // ---- skin: the vertices of the head first, so that they can be sent as one block
  const g = body.geometry, n = tpl.verts.length / 3, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), hb = body.skeleton.bones.findIndex((b) => b.name === 'Head'), lip = lips(tpl, head, g.index!.array);
  const first: Pt[] = [], others: number[] = [], weight = new Float32Array(n);
  for (let i = 0; i < n; i++) { let w = 0; for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === hb) w += sw.getComponent(i, c); weight[i] = w = clamp01(w * 1.02); if (w > 0.004) first.push({ i, w, lip: lip[i] as Lip, part: Part.Skin }); else others.push(i); }
  // what moves goes in front of what is only bent
  const bM = toRest(tpl, body), bp = g.getAttribute('position'), bn = g.getAttribute('normal');
  let bodyM = shape(head, f, bp, bn, bM, first, ALL);
  const moves = new Uint8Array(first.length);
  for (const o of bodyM.morphs) for (const j of o.at) moves[j] = 1;
  const sorted = [...first.keys()].sort((a, b) => moves[b] - moves[a]);
  const live = moves.reduce((s, v) => s + v, 0), to = new Uint32Array(first.length), fp = new Float32Array(first.length * 3), fn = new Float32Array(first.length * 3);
  sorted.forEach((j, k) => { to[j] = k; for (let c = 0; c < 3; c++) { fp[k * 3 + c] = bodyM.base[j * 3 + c]; fn[k * 3 + c] = bodyM.norm[j * 3 + c]; } });
  bodyM = { n: live, base: fp.slice(0, live * 3), norm: fn.slice(0, live * 3), morphs: bodyM.morphs.map((o) => ({ at: o.at.map((j) => to[j]), d: o.d })) };
  const order = Uint32Array.from([...sorted.map((j) => first[j].i), ...others]), back = new Uint32Array(n);
  order.forEach((i, k) => { back[i] = k; });
  const fixed = new Map<string, THREE.BufferAttribute>();
  for (const name in g.attributes) if (name !== 'position' && name !== 'normal' && name !== 'color') fixed.set(name, reorder(g.attributes[name] as THREE.BufferAttribute, order));
  { // The skin of the face goes with the head alone, like the eyes and teeth in it: a bent neck (or none: a head cut off) must not pull it off them.
    const J = fixed.get('skinIndex')!, W0 = fixed.get('skinWeight')!, W = new THREE.BufferAttribute(new Float32Array(n * 4), 4), v = tpl.verts;
    for (let k = 0; k < n; k++) {
      let b = 0;
      if (k < first.length) { const i = order[k], q = head.to([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]), edge = -58 - 58 * S(-125, -62, q[2]); b = S(edge - 16, edge + 4, q[1]); }
      for (let c = 0; c < 4; c++) { const w = W0.getComponent(k, c); W.setComponent(k, c, J.getComponent(k, c) === hb ? w + (1 - w) * b : w * (1 - b)); }
    }
    fixed.set('skinWeight', W);
  }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  order.forEach((i, k) => { pos[k * 3] = bp.getX(i); pos[k * 3 + 1] = bp.getY(i); pos[k * 3 + 2] = bp.getZ(i); nor[k * 3] = bn.getX(i); nor[k * 3 + 1] = bn.getY(i); nor[k * 3 + 2] = bn.getZ(i); });
  pos.set(fp); nor.set(fn);
  fixed.set('color', paint(tpl, head, f, order, first.length, weight));

  // ---- brows and lashes
  const brow = get('Eyebrows');
  let brows: Moving | null = null;
  if (brow) {
    const mat = toRest(tpl, brow), p = brow.geometry.getAttribute('position'), count = p.count, y: number[] = [], x: number[] = [];
    for (let i = 0; i < count; i++) { _v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(mat); const q = head.to([_v.x, _v.y, _v.z]); y.push(q[1]); x.push(Math.abs(q[0])); }
    const lash = lashes(brow.geometry.index!.array, count, (i) => y[i]);
    // the line down the middle of a brow
    const line: [number, number][] = [];
    for (let b = 0; b < 12; b++) { let s = 0, c = 0; for (let i = 0; i < count; i++) if (!lash[i] && Math.abs(x[i] - (8 + b * 5)) < 5) { s += y[i]; c++; } if (c) line.push([8 + b * 5, s / c]); }
    const pts = Array.from({ length: count }, (_, i): Pt => ({ i, w: 1, lip: -1, part: lash[i] ? Part.Lash : Part.Brow }));
    brows = shape(head, f, p, brow.geometry.getAttribute('normal'), mat, pts, [M.blink, M.squint, M.browDown, M.browUp], (q, part) => {
      if (part !== Part.Brow || !line.length) return;
      const ax = Math.abs(q[0]), c = along(line, ax);
      if (!f.brow) { q[2] -= 25; return; } // none: they stay under the skin
      q[1] = c + (q[1] - c) * f.brow + (ax - 34) * f.browTilt + f.browUp;
    });
  }
  // ---- hair and beard
  const pieces = new Map<string, Moving>();
  tpl.scene.traverse((o) => {
    const h = o as THREE.Mesh;
    if (!h.isMesh || !hair.has(h.name)) return;
    const beard = /Beard/.test(h.name) || /Beard/.test(h.parent?.name ?? ''), p = h.geometry.getAttribute('position');
    pieces.set(h.name, shape(head, f, p, h.geometry.getAttribute('normal'), toRest(tpl, h), Array.from({ length: p.count }, (_, i): Pt => ({ i, w: 1, lip: -1, part: beard ? Part.Beard : Part.Hair })), beard ? [M.jaw, M.snarl, M.smile, M.sour] : [], beard ? (q) => { const l = Math.hypot(q[0], q[2] + 105) || 1; q[0] += (3.2 * q[0]) / l; q[2] += (3.2 * (q[2] + 105)) / l; q[1] -= 2.4 * S(-105, -125, q[1]); } : undefined)); // (its few big triangles would sink into a rounder jaw)
  });
  // ---- what the costume puts on the head: it bends with it, and what lies on the skin moves with it
  let worn: Made['worn'] = null;
  {
    const wi = wear.getAttribute('skinIndex'), ww = wear.getAttribute('skinWeight'), p = wear.getAttribute('position'), pts: Pt[] = [], veil = key === 'zephyra', marks = key === 'kiln' || key === 'thunderhead';
    for (let i = 0; i < p.count; i++) {
      let w = 0; for (let c = 0; c < 4; c++) if (wi.getComponent(i, c) === hb) w += ww.getComponent(i, c);
      if (w > 0.02) pts.push({ i, w: clamp01(w), lip: -1, part: veil && p.getY(i) < head.oy - 0.028 ? Part.Veil : Part.Worn });
    }
    if (pts.length) worn = { at: Uint32Array.from(pts, (q) => q.i), m: shape(head, f, p, wear.getAttribute('normal'), new THREE.Matrix4(), pts, veil ? [M.jaw] : marks ? [M.jaw, M.smile, M.sour, M.squint, M.browDown, M.browUp] : []) };
  }
  const out: Made = { head, shape: f, order, back, body: bodyM, fixed, rest: { pos, nor }, brows, eyes: { pos: rel, nor: eN, side, c: [centre(1), centre(-1)] }, pieces, worn, teeth: makeTeeth(head, f) };
  made.set(key, out);
  return out;
}

/** What multiplies the skin picture: lips, round the eyes, an unshaven jaw; and the inside of the mouth is dark. */
function paint(tpl: Template, head: Head, f: Shape, order: Uint32Array, n: number, weight: Float32Array): THREE.BufferAttribute {
  const c = new Uint8Array(order.length * 4).fill(255), v = tpl.verts, L = head.lipY;
  // (nothing above 1 fits in a byte: half of what the colour does is in `skin`, see Face)
  for (let k = 0; k < n; k++) {
    const i = order[k], q = head.to([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]), x = Math.abs(q[0]), u = q[1] - L, d = -31 - x * x * 0.022 - q[2] + 5 * S(14, 22, x);
    const mouth = S(29, 25, x) * S(9, 6, Math.abs(u)), deep = mouth * S(-3, 3, d) * (q[2] > -58 ? 1 : 0);
    const lip = S(27, 21, x) * S(u > 0 ? 9 : 12, u > 0 ? 5 : 7, Math.abs(u)) * S(-48, -40, q[2]) * (1 - deep);
    const eye = 1 - S(8, 24, Math.hypot((x - head.eye[0]) * 0.8, q[1] - 1, Math.min(0, q[2] + 55) * 0.5));
    const beard = S(L + 16, L + 4, q[1]) * S(-150, -128, q[1]) * S(-122, -100, q[2]) * (1 - lip) * (x < 40 ? 1 : S(L + 30, L - 5, q[1])) * weight[i];
    const line = f.worn ? Math.min(1, f.worn) * head.crease(x, q[1], q[2]) * (1 - deep) * (1 - lip) : 0;
    for (let j = 0; j < 3; j++) {
      let t = 1 + (f.lipTint[j] - 1) * lip;
      t *= 1 + (f.eyeTint[j] - 1) * eye; t *= 1 + (f.stubble[j] - 1) * beard;
      if (line) t *= 1 - line * (j ? 0.42 : 0.3);
      t *= 1 - deep * (j ? 0.93 : 0.8);
      c[k * 4 + j] = Math.round(255 * clamp01(t));
    }
  }
  return new THREE.BufferAttribute(c, 4, true);
}

// ---------------------------------------------------------------- a face in use

const TOOTH = { roughness: 0.42, metalness: 0 };
const BIG: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['heavy', 'heavy2', 'forwardHeavy', 'crouchHeavy', 'airHeavy', 'dashAttack', 'special1', 'special2', 'crownArt', 'finisher', 'throw', 'backThrow']);
const _to = new THREE.Vector3(), _hm = new THREE.Matrix4();

/** One mesh whose vertices move with the face. */
interface Live { m: Moving; pos: THREE.BufferAttribute; nor: THREE.BufferAttribute; at: Uint32Array | null }

export interface FaceParts {
  key: string; tpl: Template; group: THREE.Object3D; body: THREE.SkinnedMesh; wear: THREE.SkinnedMesh; head: THREE.Object3D;
  /** The whole head is inside a helmet, or a cowl that leaves nothing of it to see. */
  covered: boolean; calm: boolean; bin: Bin;
}

export class Face {
  /** Teeth and tongue (only drawn while the mouth is open); null under a helmet. */
  readonly teeth: THREE.SkinnedMesh | null = null;
  /** Multiplies the suit's skin tint. */
  readonly skin: RGB = PLAIN;
  private readonly live: Live[] = [];
  private readonly w = new Float32Array(MN);
  private readonly goal = new Float32Array(MN);
  private readonly drawn = new Float32Array(MN).fill(9);
  private readonly rest: Look = {}; private readonly win: Look = {};
  // eyes
  private ball: { attr: THREE.BufferAttribute; nor: THREE.BufferAttribute; made: NonNullable<Made['eyes']> } | null = null;
  private readonly mid = new THREE.Vector3();
  private yaw = 0; private pitch = 0; private drawnYaw = 9; private drawnPitch = 9; private drawnShut = 9;
  private lid = 0; private nextBlink = 1 + Math.random() * 3; private blinkT = -1;
  private darting = 0; private dartX = 0; private dartY = 0;
  // the state as last seen
  private state: FighterState['state'] = 'idle'; private ticks = 0; private health = -1; private hurt = 9;
  // visor
  private readonly visor: { at: Uint32Array; fx: THREE.BufferAttribute; pos: THREE.BufferAttribute; glow: Float32Array; tone: Float32Array; y: Float32Array; mid: Float32Array; lo: number; hi: number } | null = null;
  private lit = 1; private slit = 0; private drawnLit = 1; private drawnSlit = 0; private flick = 0;

  constructor(private readonly o: FaceParts) {
    const { key, tpl, bin } = o;
    if (o.covered) { this.visor = this.findVisor(); return; }
    const hair = new Set<string>();
    o.group.traverse((x) => { if ((x as THREE.Mesh).isMesh && x.visible && (/^Hair/.test(x.name) || /^Hair/.test(x.parent?.name ?? ''))) hair.add(x.name); });
    const has = make(key, tpl, o.wear.geometry, hair);
    if (!has) return;
    this.skin = has.shape.skin; this.rest = has.shape.rest; this.win = has.shape.win;
    { // skin
      const src = o.body.geometry, g = new THREE.BufferGeometry(), index = src.index!.array, ix = new Uint16Array(index.length);
      for (let i = 0; i < ix.length; i++) ix[i] = has.back[index[i]];
      for (const [n, a] of has.fixed) g.setAttribute(n, a);
      const pos = new THREE.BufferAttribute(has.rest.pos.slice(), 3), nor = new THREE.BufferAttribute(has.rest.nor.slice(), 3);
      g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setIndex(new THREE.BufferAttribute(ix, 1));
      own(g, bin, ['position', 'normal']);
      o.body.geometry = g;
      (o.body.material as THREE.MeshStandardMaterial).vertexColors = true;
      this.add(has.body, pos, nor, null);
    }
    const dress = (mesh: THREE.Mesh, m: Moving, at: Uint32Array | null) => {
      const src = mesh.geometry, g = fork(src, bin), p = floats(src.getAttribute('position')), q = floats(src.getAttribute('normal'));
      for (let j = 0; j < m.n; j++) { const i = at ? at[j] : j; for (let c = 0; c < 3; c++) { p[i * 3 + c] = m.base[j * 3 + c]; q[i * 3 + c] = m.norm[j * 3 + c]; } }
      const pos = new THREE.BufferAttribute(p, 3), nor = new THREE.BufferAttribute(q, 3);
      g.setAttribute('position', pos); g.setAttribute('normal', nor);
      mesh.geometry = g;
      if (m.morphs.some((d) => d.at.length)) this.add(m, pos, nor, at);
    };
    o.group.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name === 'Eyebrows' && has.brows) dress(m, has.brows, null);
      else if (m.name === 'Eyes' && has.eyes) {
        const g = fork(m.geometry, bin), pos = new THREE.BufferAttribute(new Float32Array(has.eyes.pos.length), 3), nor = new THREE.BufferAttribute(new Float32Array(has.eyes.pos.length), 3);
        pos.setUsage(THREE.DynamicDrawUsage); nor.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('position', pos); g.setAttribute('normal', nor); m.geometry = g;
        this.ball = { attr: pos, nor, made: has.eyes };
      } else { const p = has.pieces.get(m.name); if (p && m.visible) dress(m, p, null); }
    });
    if (has.worn) dress(o.wear, has.worn.m, has.worn.at);
    { // teeth
      const g = fork(has.teeth.geometry, bin), pos = (has.teeth.geometry.getAttribute('position') as THREE.BufferAttribute).clone(), nor = (has.teeth.geometry.getAttribute('normal') as THREE.BufferAttribute).clone(), n = pos.count;
      (pos.array as Float32Array).set(has.teeth.m.base); (nor.array as Float32Array).set(has.teeth.m.norm);
      const hb = o.body.skeleton.bones.findIndex((b) => b.name === 'Head'), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = hb; sw[i * 4] = 1; }
      g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      const t = new THREE.SkinnedMesh(g, bin.add(new THREE.MeshStandardMaterial({ ...TOOTH, vertexColors: true })));
      t.name = 'Teeth'; t.bind(o.body.skeleton, tpl.bind); t.frustumCulled = false; t.boundingSphere = tpl.round.clone(); t.visible = false;
      o.body.parent!.add(t);
      this.teeth = t;
      this.add(has.teeth.m, pos, nor, null);
    }
    this.mid.set(0, has.head.from(has.head.eye)[1], has.head.from(has.head.eye)[2]);
    this.reset();
  }

  private add(m: Moving, pos: THREE.BufferAttribute, nor: THREE.BufferAttribute, at: Uint32Array | null) {
    pos.setUsage(THREE.DynamicDrawUsage); nor.setUsage(THREE.DynamicDrawUsage);
    this.live.push({ m, pos, nor, at });
  }

  /** At once to the face at rest (a new round). */
  reset() {
    this.look(this.goal, this.rest, 1, true); this.w.set(this.goal); this.lid = 0; this.blinkT = -1; this.hurt = 9; this.health = -1; this.lit = 1; this.slit = 0; this.flick = 0;
    this.write(); this.roll();
  }

  private look(out: Float32Array, l: Look, k = 1, clear = false) {
    if (clear) out.fill(0);
    for (const n in l) { const i = M[n as keyof typeof M]; out[i] = Math.max(out[i], l[n as keyof Look]! * k); }
  }

  /**
   * One frame. `rival`: the middle of the other one's head, in the world, or null.
   * Call it when the bones are in place (`head`'s world matrix is this frame's).
   */
  update(fs: FighterState, def: MoveDef | undefined, rival: THREE.Vector3 | null, dt: number, time: number) {
    const began = fs.state !== this.state || fs.stateTicks < this.ticks;
    // Struck again while already reeling: the pain starts over.
    if (this.health >= 0 && fs.health < this.health - 0.5 && fs.state !== 'block' && fs.state !== 'crouchBlock') { this.hurt = 0; this.flick = 0.3; } else if (began && fs.state === 'hit') { this.hurt = 0; this.flick = 0.3; }
    this.hurt += dt; this.flick = Math.max(0, this.flick - dt);
    this.state = fs.state; this.ticks = fs.stateTicks; this.health = fs.health;
    if (this.visor) { this.shine(fs, dt, time); return; }
    if (!this.ball) return;
    const rate = this.feel(fs, def, time), w = this.w, g = this.goal;
    this.blink(fs, dt);
    for (let i = 0; i < MN; i++) w[i] += (g[i] - w[i]) * (1 - Math.exp(-dt * (g[i] > w[i] ? rate : Math.min(rate, i === M.blink ? 16 : 9))));
    this.aim(fs, rival, dt);
    this.write(); this.roll();
  }

  /** What the state asks of the face. Returns how fast it takes hold (per second). */
  private feel(fs: FighterState, def: MoveDef | undefined, time: number): number {
    const g = this.goal, t = fs.stateTicks, hurt = this.hurt, weak = fs.maxHealth > 1 ? clamp01((0.35 - fs.health / fs.maxHealth) / 0.25) : 0;
    g.fill(0);
    const pain = clamp01((0.34 - hurt) / 0.12);
    switch (fs.state) {
      case 'hit': case 'stagger': case 'wallBounce': case 'launched': case 'thrown': case 'pulled': {
        // a wince as it lands; in the air after it, eyes half open and gasping
        this.look(g, { blink: 1, snarl: 0.75, sour: 0.7, browDown: 0.75, squint: 0.8, jaw: fs.reel === 'body' ? 0.55 : 0.12 }, pain);
        this.look(g, fs.state === 'thrown' || fs.state === 'pulled' ? { jaw: 0.55, browUp: 0.8 } : { jaw: 0.35, browUp: 0.6, blink: 0.3, sour: 0.3 }, 1 - pain);
        return pain > 0.5 ? 48 : 12;
      }
      case 'ko': case 'down':
        if (fs.state === 'ko' || fs.health <= 0) { this.look(g, { blink: 1, jaw: 0.95, browUp: 0.12, sour: 0.55 }); g[M.snarl] = -1; return t < 6 ? 30 : 6; } // (the lips hang over the teeth)
        this.look(g, { blink: 0.9, jaw: 0.25, browUp: 0.3, sour: 0.3 });
        return 14;
      case 'dazed':
        this.look(g, { blink: 0.52 + 0.24 * Math.sin(time * 1.9), jaw: 0.3 + 0.08 * Math.sin(time * 3.1), browUp: 0.55 });
        this.look(g, { blink: 1, snarl: 0.6, sour: 0.6 }, pain);
        return pain > 0.3 ? 40 : 7;
      case 'getup': this.look(g, { browDown: 0.6, snarl: 0.5, squint: 0.3, blink: 0.15 }); return 10;
      case 'block': case 'crouchBlock': case 'clash': case 'parry':
        this.look(g, { browDown: 1, snarl: fs.state === 'clash' ? 1 : 0.72, squint: 0.55 });
        this.look(g, { blink: 0.8, sour: 0.4 }, pain);
        return 18;
      case 'burst': this.look(g, { jaw: 1.2, snarl: 0.6, browDown: 0.9 }); return 30;
      case 'win': this.look(g, this.rest, 0.4); this.look(g, this.win, S(8, 30, t)); return 6;
      case 'taunt': this.look(g, { browDown: 0.25 }); this.look(g, this.win); if (this.win.smile) g[M.jaw] = 0.12 + 0.12 * Math.max(0, Math.sin(time * 13)) * S(10, 20, t); return 9;
      case 'attack': {
        const slot = fs.move, big = !!slot && BIG.has(slot), at = def?.hitTicks, s = at?.[0] ?? def?.startup ?? 6, e = at?.[at.length - 1] ?? s;
        const on = S(s - 5, s - 1, t) * (1 - S(e + (def ? Math.min(def.active, 20) : 4) + 6, e + (def ? Math.min(def.active, 20) : 4) + 18, t)), wind = 1 - S(s - 5, s - 1, t);
        const end = 1 - S(e + 12, e + 26, t);
        this.look(g, { browDown: 0.9, snarl: 0.72, squint: 0.4 }, Math.max(wind, 0.55 * end));
        if (big) {
          // the mouth snaps open with the blow; a long flurry shouts on every beat of it
          const beat = at && at.length > 2 ? 0.72 + 0.28 * Math.cos(t * 0.6) : 1, loud = slot === 'crownArt' || slot === 'finisher' ? 1.25 : slot === 'throw' || slot === 'backThrow' ? 0.6 : 1.05;
          this.look(g, { jaw: loud * beat, snarl: 0.55, browDown: 1 }, on);
        } else this.look(g, { jaw: 0.3, snarl: 0.45, browDown: 0.9 }, on);
        if (def?.anim === 'eyebeam') { g[M.squint] = 0; g[M.blink] = -0.18 * on; }
        return 30;
      }
      case 'dash': case 'jump': case 'grab': case 'dodge': case 'backdash': this.look(g, this.rest, 0.6); this.look(g, { browDown: 0.55, snarl: fs.state === 'grab' ? 0.5 : 0.15 }); return 12;
      default: {
        // Standing: the face they were born with; out of breath when it goes badly.
        this.look(g, this.rest); if (fs.state !== 'intro') g[M.browDown] = Math.max(g[M.browDown], fs.maxHealth > 1 ? 0.35 : 0);
        if (weak > 0) this.look(g, { jaw: 0.2 + 0.09 * Math.sin(time * 5.2), browUp: 0.35, blink: 0.12 }, weak);
        return 8;
      }
    }
  }

  private blink(fs: FighterState, dt: number) {
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      // Not in the middle of a blow. Now and then twice in a row.
      if (fs.state === 'attack' || fs.state === 'dash') this.nextBlink = 0.25;
      else { this.blinkT = 0; this.nextBlink = Math.random() < 0.16 ? 0.26 : 1.6 + Math.random() * 1.6 + Math.random() * Math.random() * 5; }
    }
    if (this.blinkT >= 0) { this.blinkT += dt; const u = this.blinkT; this.lid = u < 0.06 ? u / 0.06 : u < 0.09 ? 1 : 1 - (u - 0.09) / 0.13; if (u > 0.22) { this.blinkT = -1; this.lid = 0; } }
  }

  /** Eyes on the rival, with the small jumps that eyes make. */
  private aim(fs: FighterState, rival: THREE.Vector3 | null, dt: number) {
    let y = 0, p = 0;
    if ((this.darting -= dt) <= 0) { this.darting = 0.5 + Math.random() * 1.8; this.dartX = (Math.random() - 0.5) * (rival ? 0.09 : 0.26); this.dartY = (Math.random() - 0.5) * (rival ? 0.05 : 0.1); }
    if (rival && fs.state !== 'ko' && fs.state !== 'win' && fs.state !== 'taunt') {
      _hm.copy(this.o.head.matrixWorld).invert().premultiply(this.o.tpl.rest.get('Head')!);
      _to.copy(rival).applyMatrix4(_hm).sub(this.mid);
      const flat = Math.hypot(_to.x, _to.z);
      // out of sight behind them: they look where the head points
      const seen = S(-0.5, 0.1, _to.z / (flat || 1));
      y = Math.max(-0.5, Math.min(0.5, Math.atan2(_to.x, Math.max(0.02, _to.z)))) * seen; p = Math.max(-0.3, Math.min(0.28, Math.atan2(_to.y, flat || 1))) * seen;
    }
    if (fs.state === 'ko' || fs.state === 'dazed') { p += 0.2; } else { y += this.dartX; p += this.dartY; }
    const k = 1 - Math.exp(-dt * 26);
    this.yaw += (y - this.yaw) * k; this.pitch += (p - this.pitch) * k;
  }

  /** How far the eyes are open (0…1). */
  get open(): number { return 1 - clamp01(this.shut()); }
  private shut() { return Math.max(this.w[M.blink], this.lid); }

  /** Add the movements up, if anything has changed that could be seen. */
  private write() {
    const w = this.w, d = this.drawn, shut = Math.min(1, Math.max(-0.3, this.shut() - Math.max(-0.35, Math.min(0.25, this.pitch)) * 0.55 * (1 - clamp01(this.shut()))));
    let moved = false;
    for (let i = 0; i < MN; i++) { const v = i === M.blink ? shut : w[i]; if (Math.abs(v - d[i]) > 0.004) moved = true; }
    if (!moved) return;
    for (let i = 0; i < MN; i++) d[i] = i === M.blink ? shut : w[i];
    // lids that are shut need no squint on top, and an open mouth is not pulled up as far
    const squint = d[M.squint] * (1 - 0.8 * clamp01(shut)), snarl = d[M.snarl];
    if (this.teeth) this.teeth.visible = d[M.jaw] > 0.03 || snarl > 0.06;
    for (const l of this.live) {
      const { m, at } = l, P = l.pos.array as Float32Array, N = l.nor.array as Float32Array;
      if (l.pos === this.teeth?.geometry.attributes.position && !this.teeth.visible) continue;
      if (!at) { P.set(m.base); N.set(m.norm); } else for (let j = 0; j < m.n; j++) { const i = at[j] * 3; for (let c = 0; c < 3; c++) { P[i + c] = m.base[j * 3 + c]; N[i + c] = m.norm[j * 3 + c]; } }
      for (let k = 0; k < MN; k++) {
        const v = k === M.squint ? squint : d[k]; if (Math.abs(v) < 0.002) continue;
        const { at: J, d: D } = m.morphs[k];
        for (let q = 0, o = 0; q < J.length; q++, o += 6) {
          const i = (at ? at[J[q]] : J[q]) * 3;
          P[i] += D[o] * v; P[i + 1] += D[o + 1] * v; P[i + 2] += D[o + 2] * v; N[i] += D[o + 3] * v; N[i + 1] += D[o + 4] * v; N[i + 2] += D[o + 5] * v;
        }
      }
      const lo = at ? at[0] : 0, hi = at ? at[at.length - 1] + 1 : m.n;
      for (const a of [l.pos, l.nor]) { a.clearUpdateRanges(); a.addUpdateRange(lo * 3, (hi - lo) * 3); a.needsUpdate = true; }
    }
  }

  /** Turn the eyeballs. */
  private roll() {
    const b = this.ball; if (!b) return;
    const shut = clamp01(this.shut());
    if (Math.abs(this.yaw - this.drawnYaw) < 0.003 && Math.abs(this.pitch - this.drawnPitch) < 0.003 && Math.abs(shut - this.drawnShut) < 0.02) return;
    this.drawnYaw = this.yaw; this.drawnPitch = this.pitch; this.drawnShut = shut;
    const { pos, nor, side, c } = b.made, P = b.attr.array as Float32Array, N = b.nor.array as Float32Array, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), k = 1 - 0.05 * shut - 0.12 * S(0.6, 1, shut); // smaller under closed lids, so that it does not come through them
    for (let i = 0; i < side.length; i++) {
      const o = i * 3, e = side[i] > 0 ? c[0] : c[1];
      for (let q = 0; q < 2; q++) {
        const s = q ? nor : pos, x = s[o], y0 = s[o + 1], z0 = s[o + 2], y = y0 * cp + z0 * sp, z = z0 * cp - y0 * sp, X = x * cy + z * sy, Z = z * cy - x * sy;
        if (q) { N[o] = X; N[o + 1] = y; N[o + 2] = Z; } else { P[o] = e[0] + X * k; P[o + 1] = e[1] + y * k; P[o + 2] = e[2] + Z * k; }
      }
    }
    b.attr.needsUpdate = true; b.nor.needsUpdate = true;
  }

  // -------------------------------------------------------------- helmets

  /** The lit pieces on the front of a helmet at the height of the eyes. */
  private findVisor(): Face['visor'] {
    const { wear, tpl, bin, body } = this.o, src = wear.geometry, mat = src.getAttribute('aMat'), fx = src.getAttribute('aFx'), p = src.getAttribute('position'), si = src.getAttribute('skinIndex'), hb = body.skeleton.bones.findIndex((b) => b.name === 'Head'), m = tpl.marks, cz = tpl.head.getCenter(_v).z;
    if (!mat || !fx) return null;
    const at: number[] = [];
    for (let i = 0; i < p.count; i++) if (Math.round(mat.getY(i)) === Kind.Panel && si.getX(i) === hb && fx.getX(i) > 0 && Math.abs(p.getY(i) - m.eyeY) < 0.085 && p.getZ(i) > cz + 0.01) at.push(i);
    if (at.length < 6) return null;
    // The line down the middle of the slit: a curve through all of it, by how far round the head (the same on both sides).
    const A = Array.from({ length: 3 }, () => [0, 0, 0, 0]), turn = (i: number) => Math.atan2(Math.abs(p.getX(i)), p.getZ(i) - cz);
    for (const i of at) { const u = turn(i), q = [1, u, u * u]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) A[r][c] += q[r] * q[c]; A[r][3] += q[r] * p.getY(i); } }
    for (let r = 0; r < 3; r++) A[r][r] += at.length * 1e-6;
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) if (q !== r) { const k = A[q][r] / A[r][r]; for (let c = r; c < 4; c++) A[q][c] -= k * A[r][c]; }
    const [c0, c1, c2] = A.map((row, r) => row[3] / row[r]), middle = (i: number) => { const u = turn(i); return c0 + c1 * u + c2 * u * u; };
    const g = new THREE.BufferGeometry();
    for (const n in src.attributes) g.setAttribute(n, src.attributes[n]);
    g.setIndex(src.index);
    const pos = new THREE.BufferAttribute(floats(p), 3), f = new THREE.BufferAttribute(new Float32Array(fx.array as Float32Array), 4);
    pos.setUsage(THREE.DynamicDrawUsage); f.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos); g.setAttribute('aFx', f);
    own(g, bin, ['position', 'aFx']);
    wear.geometry = g;
    return { at: Uint32Array.from(at), fx: f, pos, glow: Float32Array.from(at, (i) => fx.getX(i)), tone: Float32Array.from(at, (i) => fx.getY(i)), y: Float32Array.from(at, (i) => p.getY(i)), mid: Float32Array.from(at, middle), lo: at[0], hi: at[at.length - 1] + 1 };
  }

  private shine(fs: FighterState, dt: number, time: number) {
    const v = this.visor!, s = fs.state;
    let lit = 1, slit = 0, rate = 14;
    if (s === 'block' || s === 'crouchBlock' || s === 'parry' || s === 'clash') { lit = 1.25; slit = 0.62; }
    else if (s === 'attack') { const big = !!fs.move && BIG.has(fs.move); lit = big ? 1.6 : 1.25; slit = big ? 0.3 : 0.2; }
    else if (s === 'ko' || (s === 'down' && fs.health <= 0)) { lit = this.o.calm || fs.stateTicks > 70 ? 0.03 : 0.03 + 0.5 * Math.max(0, Math.sin(time * 31) * Math.sin(time * 7.3)); slit = 0.5; }
    else if (s === 'dazed' || s === 'down') { lit = 0.35 + (this.o.calm ? 0 : 0.18 * Math.sin(time * 6)); slit = 0.4; rate = 8; }
    else if (s === 'win' || s === 'taunt') { lit = 1.35; slit = 0.35; rate = 6; }
    // struck: the light breaks up and comes back
    if (this.flick > 0) { slit = Math.max(slit, 0.35); lit = this.o.calm ? 0.4 : Math.sin(time * 71) + Math.sin(time * 43) > 0 ? 1.1 : 0.16; rate = 60; }
    const k = 1 - Math.exp(-dt * rate);
    this.lit += (lit - this.lit) * k; this.slit += (slit - this.slit) * (1 - Math.exp(-dt * 16));
    if (Math.abs(this.lit - this.drawnLit) > 0.015) {
      const a = v.fx.array as Float32Array; this.drawnLit = this.lit;
      const dim = 0.06 + 0.94 * clamp01(this.lit); // (its own bright colour has to go out as well)
      for (let j = 0; j < v.at.length; j++) { a[v.at[j] * 4] = v.glow[j] * this.lit; a[v.at[j] * 4 + 1] = v.tone[j] * dim; }
      v.fx.clearUpdateRanges(); v.fx.addUpdateRange(v.lo * 4, (v.hi - v.lo) * 4); v.fx.needsUpdate = true;
    }
    if (Math.abs(this.slit - this.drawnSlit) > 0.008) {
      const a = v.pos.array as Float32Array, q = 1 - this.slit; this.drawnSlit = this.slit;
      for (let j = 0; j < v.at.length; j++) a[v.at[j] * 3 + 1] = v.mid[j] + (v.y[j] - v.mid[j]) * q;
      v.pos.clearUpdateRanges(); v.pos.addUpdateRange(v.lo * 3, (v.hi - v.lo) * 3); v.pos.needsUpdate = true;
    }
  }
}
