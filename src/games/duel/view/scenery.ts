/**
 * The bigger things a stage is dressed with, each kind one draw call:
 *   City        varied buildings whose windows live (lit, dark, flickering, curtained)
 *   beacons     points of light: aviation lamps, phones, camera flashes, sirens
 *   panels      flat screens and holograms, painted by a small shader per stage
 *   haze        sheets of mist between the depth layers
 *   Foreground  dark soft shapes between camera and fight that frame the picture
 *   crowd       hundreds of different people who watch and react
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Bin } from './bin';
import { rng } from './sprites';
import { CROWN, TAIL, nearFirst, tex, type StageUniforms } from './stagekit';

type G2 = CanvasRenderingContext2D;
type V3 = [number, number, number];

// ---------------------------------------------------------------- the city

/** What a building is faced with. */
export const FACE = { brick: 0, glass: 1, concrete: 2, deco: 3, plain: 4, sign: 5 } as const;
export type Face = (typeof FACE)[keyof typeof FACE];
const CELLS = 8;

/** Painted once per stage, however many cities it has. */
const painted = new WeakMap<Bin, THREE.DataArrayTexture>();
let fronts: Uint8Array<ArrayBuffer> | null = null;
const FRONT = 512;
/** The fronts of all buildings. Painted once and kept, like `paintSurface`. */
export function paintFronts() { return (fronts ??= frontPictures()); }
function facades(bin: Bin): THREE.DataArrayTexture {
  const had = painted.get(bin); if (had) return had;
  const t = bin.add(new THREE.DataArrayTexture(paintFronts(), FRONT, FRONT, 6));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  painted.set(bin, t);
  return t;
}
/** One layer per facing, 8 × 8 windows each. Red = the wall's shade, green = what a lit window shows, blue = glass. */
function frontPictures(): Uint8Array<ArrayBuffer> {
  const S = FRONT, q = S / CELLS, data = new Uint8Array(S * S * 4 * 6), r = rng(91);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const rgb = (a: number, b: number, d: number) => `rgb(${a | 0},${b | 0},${d | 0})`;
  /** A window: dark glass, and in green what is seen when the light is on. */
  const pane = (x: number, y: number, w: number, h: number, cols: number, rows: number) => {
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, rgb(26, 255, 255)); gr.addColorStop(1, rgb(20, 150, 170)); g.fillStyle = gr; g.fillRect(x, y, w, h);
    const k = r();
    if (k < 0.28) { g.fillStyle = rgb(60, 70, 60); g.fillRect(x, y, w, h * (0.25 + r() * 0.5)); } // blind
    else if (k < 0.55) { g.fillStyle = rgb(80, 105, 40); g.fillRect(x, y, w * (0.16 + r() * 0.14), h); g.fillRect(x + w * (0.72 + r() * 0.1), y, w * 0.3, h); } // curtains
    else if (k < 0.66) { g.fillStyle = rgb(20, 40, 120); const px = x + w * (0.3 + r() * 0.4); g.beginPath(); g.arc(px, y + h * 0.5, w * 0.1, 0, 7); g.fill(); g.fillRect(px - w * 0.15, y + h * 0.6, w * 0.3, h * 0.4); } // somebody
    else if (k < 0.8) { g.fillStyle = rgb(30, 60, 120); g.fillRect(x + w * 0.1, y + h * 0.7, w * 0.5, h * 0.3); }
    g.fillStyle = rgb(70, 0, 0);
    for (let i = 1; i < cols; i++) g.fillRect(x + (i / cols) * w - 1, y, 2, h);
    for (let i = 1; i < rows; i++) g.fillRect(x, y + (i / rows) * h - 1, w, 2);
  };
  const grime = (n: number, a: number) => { for (let i = 0; i < n; i++) { const x = r() * S, y = r() * S, h = 20 + r() * 90; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, `rgba(20,0,0,${a})`); gr.addColorStop(1, 'rgba(20,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 3 + r() * 14, h); } };
  const grid = (fn: (x: number, y: number, i: number, j: number) => void) => { for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) fn(i * q, j * q, i, j); };
  const layers: (() => void)[] = [
    () => { // brick: courses, sash windows with a lintel and a sill, a few air conditioners
      g.fillStyle = rgb(120, 0, 0); g.fillRect(0, 0, S, S);
      for (let y = 0; y < 64; y++) for (let x = -1; x < 32; x++) { g.fillStyle = rgb(88 + r() * 70, 0, 0); g.fillRect(x * 16 + (y % 2) * 8 + 1, y * 8 + 1, 14, 6); }
      grime(40, 0.35);
      grid((x, y) => { g.fillStyle = rgb(170, 0, 0); g.fillRect(x + 13, y + 8, 38, 6); g.fillStyle = rgb(190, 0, 0); g.fillRect(x + 11, y + 52, 42, 5); g.fillStyle = rgb(60, 0, 0); g.fillRect(x + 11, y + 57, 42, 3); g.fillStyle = rgb(150, 0, 0); g.fillRect(x + 14, y + 14, 36, 38); pane(x + 17, y + 16, 30, 35, 2, 2); if (r() < 0.14) { g.fillStyle = rgb(150, 0, 0); g.fillRect(x + 22, y + 40, 20, 13); g.fillStyle = rgb(50, 0, 0); for (let k = 0; k < 4; k++) g.fillRect(x + 24, y + 42 + k * 3, 16, 1); } });
    },
    () => { // glass wall: thin frames, dark bands between floors
      g.fillStyle = rgb(50, 0, 40); g.fillRect(0, 0, S, S);
      grid((x, y) => { pane(x + 2, y + 3, q - 4, q - 17, 2, 1); g.fillStyle = rgb(62, 0, 150); g.fillRect(x + 2, y + q - 13, q - 4, 11); g.fillStyle = rgb(130, 0, 0); g.fillRect(x, y, 2, q); g.fillStyle = rgb(110, 0, 0); g.fillRect(x, y + q - 14, q, 2); });
    },
    () => { // concrete: long window bands, panel joints, water stains
      g.fillStyle = rgb(130, 0, 0); g.fillRect(0, 0, S, S);
      for (let i = 0; i < 6000; i++) { g.fillStyle = rgb(100 + r() * 60, 0, 0); g.fillRect(r() * S, r() * S, 2, 2); }
      grid((x, y, i) => { pane(x + (i % 4 ? 0 : 9), y + 14, q - (i % 4 ? 0 : 9), 27, 1, 1); g.fillStyle = rgb(80, 0, 0); g.fillRect(x, y + 41, q, 3); g.fillStyle = rgb(160, 0, 0); g.fillRect(x, y + 11, q, 3); g.fillStyle = rgb(75, 0, 0); g.fillRect(x, y + 60, q, 2); if (!(i % 4)) g.fillRect(x, y, 2, q); });
      grime(60, 0.45);
    },
    () => { // tall pilasters, narrow windows in pairs, an ornament now and then
      g.fillStyle = rgb(105, 0, 0); g.fillRect(0, 0, S, S);
      grid((x, y, _i, j) => { pane(x + 14, y + 6, 15, 44, 1, 3); pane(x + 35, y + 6, 15, 44, 1, 3); g.fillStyle = rgb(70, 0, 0); g.fillRect(x + 12, y + 50, 40, 12); g.fillStyle = rgb(150, 0, 0); g.beginPath(); g.moveTo(x + 18, y + 60); g.lineTo(x + 32, y + 52); g.lineTo(x + 46, y + 60); g.fill(); if (j === 7) { g.fillStyle = rgb(180, 0, 0); g.fillRect(x, y + 52, q, 5); } const gr = g.createLinearGradient(x - 9, 0, x + 9, 0); gr.addColorStop(0, rgb(70, 0, 0)); gr.addColorStop(0.35, rgb(205, 0, 0)); gr.addColorStop(1, rgb(95, 0, 0)); g.fillStyle = gr; g.fillRect(x, y, 9, q); g.fillStyle = rgb(120, 0, 0); g.fillRect(x + q - 5, y, 5, q); });
      grime(24, 0.3);
    },
    () => { // plain metal and roofing
      g.fillStyle = rgb(128, 0, 0); g.fillRect(0, 0, S, S);
      for (let i = 0; i < 16; i++) { g.fillStyle = rgb(95 + r() * 50, 0, 0); g.fillRect(i * 32, 0, 30, S); g.fillStyle = rgb(170, 0, 0); g.fillRect(i * 32, 0, 2, S); }
      grime(60, 0.4);
    },
    () => { // signs: made-up signs of no alphabet, one per cell
      g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = 'round'; g.lineJoin = 'round';
      grid((x, y) => {
        g.save(); g.translate(x + q / 2, y + q / 2); g.strokeStyle = rgb(0, 255, 0); g.fillStyle = rgb(0, 255, 0); g.lineWidth = 6;
        const k = Math.floor(r() * 6), n = 3 + Math.floor(r() * 3);
        if (k === 0) { g.beginPath(); for (let i = 0; i <= n; i++) g.lineTo(Math.cos((i / n) * 6.283 - 1.57) * 20, Math.sin((i / n) * 6.283 - 1.57) * 20); g.stroke(); g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill(); }
        else if (k === 1) for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-20, -16 + i * 14); g.lineTo(-4, -8 + i * 14); g.lineTo(20, -16 + i * 14); g.stroke(); }
        else if (k === 2) { g.beginPath(); g.arc(0, 0, 19, 0.6, 5.2); g.stroke(); g.beginPath(); g.moveTo(-4, 0); g.lineTo(22, 0); g.stroke(); }
        else if (k === 3) for (let i = 0; i < 4; i++) g.fillRect(-20 + i * 11, 20 - (10 + r() * 28), 7, 30);
        else if (k === 4) { g.beginPath(); g.moveTo(0, -22); g.quadraticCurveTo(26, 0, 0, 22); g.quadraticCurveTo(-26, 0, 0, -22); g.stroke(); g.beginPath(); g.moveTo(0, -10); g.lineTo(0, 10); g.stroke(); }
        else { g.strokeRect(-18, -18, 36, 36); g.beginPath(); g.moveTo(-18, 18); g.lineTo(18, -18); g.stroke(); }
        g.restore();
      });
    },
  ];
  layers.forEach((draw, l) => { g.globalAlpha = 1; draw(); const d = g.getImageData(0, 0, S, S).data; for (let y = 0; y < S; y++) data.set(d.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), (l * S + y) * S * 4); });
  return data;
}

export interface CityLook {
  /** Colours of lit windows. */
  windows: [string, string, string];
  /** Share of lit windows. */
  lit: number;
  /** Light rising from the streets: colour, and over how many metres it fades. */
  street: string; streetH: number;
  /** Light on the sides that face the bright part of the sky. */
  key: string; keyX: number;
  /** What the glass mirrors: low and high sky. */
  mirror: [string, string];
  /** Floor height in metres. */
  cell: number;
  /** Buildings may be broken off at the top, with fire along the edge. */
  ruins?: boolean;
}
export interface TowerLook { face?: Face; lit?: number; ruin?: number; top?: 'flat' | 'spire' | 'tank' | 'mast' | 'wedge' | 'dome' | 'none'; tiers?: number; sign?: string; escape?: boolean }

/** Collects buildings, then becomes one mesh. */
export class City {
  /** Where the masts end, for warning lamps. */
  readonly tips: V3[] = [];
  private pos: number[] = []; private uv: number[] = []; private tint: number[] = []; private par: number[] = []; private nor: number[] = []; private idx: number[] = [];
  private r: () => number; private col = new THREE.Color(); private cell = 1; private seed = 0; private ruin = 0; private top = 0;
  constructor(private bin: Bin, private look: CityLook, seed: number) { this.r = rng(seed); }

  private quad(a: V3, b: V3, c: V3, d: V3, n: V3, wu: number, wv: number, face: number, k: number, lit: number) {
    const o = this.pos.length / 3, L = CELLS, u0 = face > 3 ? 0 : Math.floor(this.r() * 64) / L, v0 = face > 3 ? 0 : Math.floor(this.r() * 64) / L;
    for (const [i, p] of [a, b, c, d].entries()) {
      this.pos.push(...p); this.nor.push(...n); this.uv.push(u0 + (i === 1 || i === 2 ? wu / L : 0), v0 + (i > 1 ? wv / L : 0));
      this.tint.push(this.col.r * k, this.col.g * k, this.col.b * k); this.par.push(face, this.seed, lit, this.ruin > 0 ? (this.top - p[1]) / this.ruin : 9);
    }
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  /** A box; x is its middle, z its front. Only the sides that can be seen are made. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, face: Face, lit = 1) {
    const x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z1 = z - d, plain = face > 3, cu = plain ? 4 : this.cell, cv = plain ? 4 : this.cell * 1.2;
    const n = (v: number, q: number) => (plain ? v / q : Math.max(1, Math.round(v / q)));
    this.quad([x0, y, z], [x1, y, z], [x1, y1, z], [x0, y1, z], [0, 0, 1], n(w, cu), n(h, cv), face, 1, lit);
    if (x1 < 14) this.quad([x1, y, z], [x1, y, z1], [x1, y1, z1], [x1, y1, z], [1, 0, 0], n(d, cu), n(h, cv), face, 0.8, lit);
    if (x0 > -14) this.quad([x0, y, z1], [x0, y, z], [x0, y1, z], [x0, y1, z1], [-1, 0, 0], n(d, cu), n(h, cv), face, 0.8, lit);
    if (y1 < 12) this.quad([x0, y1, z], [x1, y1, z], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], w / 4, d / 4, FACE.plain, 0.7, 0);
  }
  /** A round or tapering thing: tanks, spires, domes. */
  cone(x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 8) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * 6.2832, b = ((i + 1) / seg) * 6.2832, m = (a + b) / 2;
      if (Math.cos(m) < -0.15) continue;
      this.quad([x + Math.sin(a) * r0, y, z + Math.cos(a) * r0], [x + Math.sin(b) * r0, y, z + Math.cos(b) * r0], [x + Math.sin(b) * r1, y + h, z + Math.cos(b) * r1], [x + Math.sin(a) * r1, y + h, z + Math.cos(a) * r1], [Math.sin(m), 0.2, Math.cos(m)], 1, h / 4, FACE.plain, 1, 0);
    }
  }
  colour(c: string, k = 1) { this.col.set(c).multiplyScalar(k); return this; }

  tower(x: number, z: number, w: number, h: number, d: number, c: string, o: TowerLook = {}, y0 = 0) {
    const r = this.r, face = o.face ?? (Math.floor(r() * 4) as Face), lit = o.lit ?? 1;
    this.cell = this.look.cell * (face === FACE.glass ? 1.15 : 1) * (0.9 + r() * 0.25); this.seed = r() * 50;
    this.ruin = o.ruin ? o.ruin * this.cell : 0;
    const tiers = o.ruin ? 1 : o.tiers ?? (h - Math.max(0, y0) > w * 1.6 ? 1 + Math.floor(r() * 3) : 1);
    let y = y0, W = w, D = d, Z = z; const span = h - Math.max(0, y0);
    for (let i = 0; i < tiers; i++) {
      const last = i === tiers - 1, H = last ? h - y : (i ? span * 0.2 : h - span * (0.24 * (tiers - 1)) - y);
      this.top = y + H; this.colour(c);
      this.box(x, y, Z, W, H, D, face, lit);
      this.colour(c, 1.5);
      if (!o.ruin) this.box(x, y + H, Z + W * 0.02, W * 1.05, this.cell * 0.35, D + W * 0.04, FACE.plain, 0);
      if (face === FACE.concrete || face === FACE.deco) for (const s of [-1, 1]) this.box(x + s * W * 0.485, y, Z + W * 0.03, W * 0.06, H, W * 0.06, FACE.plain, 0);
      y += H; if (!last) { const k = 0.62 + r() * 0.2; Z -= (D * (1 - k)) / 2; W *= k; D *= k; }
    }
    if (o.escape) this.escape(x + w * (r() < 0.5 ? -0.22 : 0.22), z, w * 0.3, Math.max(0, y0) + this.cell, h - this.cell);
    if (o.sign) this.sign(x + (x < 0 ? 0.36 : -0.36) * w, Math.max(1, h * 0.45), z + 0.5, this.cell * 1.5, 4, o.sign);
    this.ruin = 0;
    const top = o.ruin ? 'none' : o.top ?? (['flat', 'spire', 'tank', 'mast', 'wedge', 'dome', 'flat', 'mast'] as const)[Math.floor(r() * 8)];
    this.colour(c, 1.35);
    const Q = W * 0.4, zc = Z - D / 2;
    if (top === 'spire') { this.cone(x, y, zc, Q, Q * 0.35, Q * 1.4, 4); this.cone(x, y + Q * 1.4, zc, Q * 0.28, 0.02, Q * 3.2, 4); this.tips.push([x, y + Q * 4.6, zc]); }
    else if (top === 'tank') { const R = Math.min(W * 0.2, 2.2), X = x + W * 0.2; for (const s of [-1, 1]) this.box(X + s * R * 0.75, y, zc + R, R * 0.14, R, R * 0.14, FACE.plain, 0); this.cone(X, y + R, zc, R, R, R * 1.5, 9); this.cone(X, y + R * 2.5, zc, R * 1.1, 0.02, R * 0.7, 9); this.box(x - W * 0.2, y, zc + 1, W * 0.3, R, D * 0.3, FACE.plain, 0); }
    else if (top === 'mast') { const H = Q * (1.6 + r() * 1.6); this.box(x, y, zc + 0.5, W * 0.4, this.cell, D * 0.4, FACE.plain, 0); this.box(x, y, zc, W * 0.035, H, W * 0.035, FACE.plain, 0); for (let i = 1; i < 4; i++) this.box(x, y + H * (0.4 + i * 0.15), zc, W * (0.3 - i * 0.06), W * 0.02, 0.1, FACE.plain, 0); this.tips.push([x, y + H, zc]); }
    else if (top === 'wedge') { const o0 = W * 0.5, H = W * (0.35 + r() * 0.4), s = r() < 0.5 ? 1 : -1, A: V3 = [x - o0, y, Z], B: V3 = [x + o0, y, Z], T: V3 = [x + s * o0, y + H, Z]; this.quad(A, B, T, T, [0, 0.3, 1], 1, 1, FACE.plain, 0.9, 0); const lo: V3 = [x - s * o0, y, Z]; this.quad(lo, T, [T[0], T[1], Z - D], [lo[0], lo[1], Z - D], [-s * 0.6, 0.8, 0], 1, 1, FACE.plain, 1.2, 0); this.tips.push(T); }
    else if (top === 'dome') { this.cone(x, y, zc, Q, Q * 0.8, Q * 0.5, 10); this.cone(x, y + Q * 0.5, zc, Q * 0.8, Q * 0.3, Q * 0.4, 10); this.cone(x, y + Q * 0.9, zc, Q * 0.3, 0.02, Q * 0.7, 10); this.tips.push([x, y + Q * 1.6, zc]); }
    else if (top === 'flat') { this.box(x - W * 0.18, y, zc + D * 0.2, W * 0.34, this.cell * 0.9, D * 0.3, FACE.plain, 0); this.box(x + W * 0.24, y, zc + D * 0.1, W * 0.2, this.cell * 0.5, D * 0.3, FACE.plain, 0); }
  }
  /** Balconies and zigzag stairs down a front. */
  private escape(x: number, z: number, w: number, y0: number, y1: number) {
    const step = this.cell * 1.2, t = this.cell * 0.07; this.colour('#0a0a12');
    let i = 0;
    for (let y = y0; y < y1 - step; y += step, i++) {
      this.box(x, y, z + this.cell * 0.5, w, t, this.cell * 0.5, FACE.plain, 0); this.box(x, y + step * 0.32, z + this.cell * 0.5, w, t * 0.6, t, FACE.plain, 0);
      const s = i % 2 ? 1 : -1, A = x - s * w * 0.35, B = x + s * w * 0.35, zz = z + this.cell * 0.4;
      this.quad([A, y, zz], [A + t * 2, y, zz], [B + t * 2, y + step, zz], [B, y + step, zz], [0, 0, 1], 1, 1, FACE.plain, 1, 0);
    }
  }
  /** A glowing sign of `n` glyphs, one above the other (`n` < 0: side by side). */
  sign(x: number, y: number, z: number, s: number, n: number, c: string) {
    const m = Math.abs(n), tall = n > 0, w = tall ? s : s * m, h = tall ? s * m : s, u0 = Math.floor(this.r() * 8) / 8, v0 = Math.floor(this.r() * 8) / 8;
    this.colour('#07070d'); this.box(x, y - s * 0.12, z - 0.05, w * 1.12, h + s * 0.24, 0.3, FACE.plain, 0);
    this.colour(c, 2.6);
    for (const [i, p] of ([[-1, 0], [1, 0], [1, 1], [-1, 1]] as const).entries()) { this.pos.push(x + p[0] * w / 2, y + p[1] * h, z + 0.05); this.nor.push(0, 0, 1); this.uv.push(u0 + (i === 1 || i === 2 ? (tall ? 1 : m) / 8 : 0), v0 + (i > 1 ? (tall ? m : 1) / 8 : 0)); this.tint.push(this.col.r, this.col.g, this.col.b); this.par.push(FACE.sign, this.r() * 9, 1, 9); }
    const b = this.pos.length / 3 - 4; this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /** A covered bridge between two towers. */
  bridge(x0: number, x1: number, y: number, z: number, h: number, c: string) { this.cell = h; this.seed = this.r() * 50; this.colour(c, 1.2); this.box((x0 + x1) / 2, y, z, x1 - x0, h, 2, FACE.glass, 1.6); this.box((x0 + x1) / 2, y - h * 0.2, z + 0.2, x1 - x0, h * 0.2, 2, FACE.plain, 0); }

  build(u: StageUniforms): THREE.Mesh {
    const { bin, look } = this, C = (v: string) => ({ value: new THREE.Color(v) }), ruins = !!look.ruins, n = this.pos.length / 3;
    const geo = bin.add(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 3)); geo.setAttribute('par', new THREE.Float32BufferAttribute(this.par, 4));
    const idx = nearFirst(this.idx, this.pos);
    geo.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    const mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, map: { value: facades(bin) }, uW0: C(look.windows[0]), uW1: C(look.windows[1]), uW2: C(look.windows[2]), uLit: { value: look.lit }, uStreet: C(look.street), uStreetH: { value: look.streetH }, uKeyC: C(look.key), uKeyX: { value: look.keyX }, uM0: C(look.mirror[0]), uM1: C(look.mirror[1]) },
      vertexShader: `${CROWN}
        attribute vec3 tint; attribute vec4 par; uniform vec3 uStreet, uKeyC, uFlash; uniform float uStreetH, uKeyX; uniform vec2 uFogK;
        varying vec2 vUv; varying vec3 vT, vR; varying vec4 vPar; varying float vF, vW;
        void main() {
          vUv = uv; vPar = par;
          vec3 l = vec3(0.55) + uKeyC * max(0.0, normal.x * uKeyX + normal.z * 0.12 + normal.y * 0.3) + uStreet * exp(-max(0.0, position.y) / uStreetH) + uFlash * (6.0 + 10.0 * abs(normal.x));
          vT = par.x > 4.5 ? tint : tint * l;
          vR = reflect(normalize(position - cameraPosition), normal);
          vF = 1.0 - exp(-max(0.0, -position.z - uFogK.x) * uFogK.y); vF *= 0.72 + 0.28 * exp(-max(0.0, position.y) * 0.05);
          vW = crownWave(position);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `precision highp sampler2DArray;
        uniform sampler2DArray map; uniform vec3 uFog, uFlash, uW0, uW1, uW2, uM0, uM1; uniform vec4 uCrown; uniform float uTime, uDim, uLit, uHeat; ${ruins ? 'uniform sampler2D uNoise;' : ''}
        varying vec2 vUv; varying vec3 vT, vR; varying vec4 vPar; varying float vF, vW;
        void main() {
          ${ruins ? 'float cut = 9.0; if (vPar.w < 3.0) { cut = vPar.w - texture2D(uNoise, vec2(vUv.x * 0.9 + vPar.y, vUv.y * 0.12)).b * 1.3 - 0.35 * step(0.5, fract(vUv.x * 4.0 + vPar.y)); if (cut < 0.0) discard; }' : ''}
          vec3 t = texture(map, vec3(vUv, floor(vPar.x + 0.5))).rgb, c;
          if (vPar.x > 4.5) { float s = step(0.12, fract(sin(floor(uTime * 9.0) + vPar.y) * 43.7) + 0.6 * step(0.0, sin(uTime * 0.7 + vPar.y))); c = vT * t.g * (0.25 + 0.75 * s) + vT * 0.03; }
          else {
            vec2 id = floor(vUv * 8.0); float h = fract(sin(dot(id + floor(vPar.y), vec2(12.9898, 78.233))) * 43758.5453), k = fract(h * 17.31);
            float on = step(h, uLit * vPar.z); on *= 1.0 - step(0.965, k) * step(0.0, sin(uTime * (3.0 + k * 40.0)) * sin(uTime * 1.7 + h * 90.0));
            on = max(on, step(k, vW * 0.6) * step(0.01, uCrown.r + uCrown.g + uCrown.b));
            vec3 w = k < 0.5 ? uW0 : k < 0.8 ? uW1 : uW2; w *= 0.45 + 1.1 * fract(h * 7.7);
            vec3 sky = mix(uM0, uM1, clamp(vR.y * 2.2 + 0.25, 0.0, 1.0)) + uFlash;
            c = vT * t.r * 2.0 + mix(sky * t.b * (0.35 + 0.65 * k), w * t.g * 1.7, on * step(0.02, t.g));
          }
          ${ruins ? 'float em = smoothstep(0.55, 0.0, cut); c = mix(c, vec3(0.02, 0.012, 0.012), em * 0.8) + vec3(1.0, 0.3, 0.06) * smoothstep(0.22, 0.02, cut) * (0.5 + 1.4 * uHeat) * (0.6 + 0.4 * sin(uTime * 7.0 + vUv.x * 30.0));' : ''}
          c = mix(c, uFog + uFlash * 0.5, vF);
          gl_FragColor = vec4(c * uDim + uCrown.rgb * vW * (0.04 + t.g * 0.9 + t.b * 0.25) * (1.0 - vF * 0.6), 1.0);${TAIL}}`,
    }));
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 0.2;
    return m;
  }
}

// ---------------------------------------------------------------- points of light

/** How a point of light behaves. */
export const BLINK = { steady: 0, beacon: 1, phone: 2, camera: 3, siren: 4, bad: 5 } as const;
export interface Beacon { p: V3; c: string; s: number; k?: number; mode?: number }
export type Beacons = THREE.Points & { /** How many cameras flash, 0…1. */ flash: THREE.IUniform<number>; px: THREE.IUniform<number> };

export function beacons(bin: Bin, u: StageUniforms, list: Beacon[]): Beacons {
  const pos: number[] = [], col: number[] = [], par: number[] = [], c = new THREE.Color(), r = rng(55);
  for (const b of list) { pos.push(...b.p); c.set(b.c).multiplyScalar(b.k ?? 1); col.push(c.r, c.g, c.b); par.push(b.s, b.mode ?? 0, r()); }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('col', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 3));
  const flash = { value: 0.05 }, px = { value: 600 };
  const m = new THREE.Points(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, uShots: flash, uPx: px }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${CROWN}
      attribute vec3 col, par; uniform float uTime, uShots, uPx, uDim, uPulse, uHeat; varying vec3 vC; varying float vS;
      void main() {
        float r = par.z, m = par.y, k = 1.0, s = par.x; vS = 0.0;
        if (m > 0.5 && m < 1.5) k = 0.12 + pow(max(0.0, sin(uTime * (1.2 + r * 1.6) + r * 20.0)), 8.0);
        else if (m > 1.5 && m < 2.5) k = 0.35 + 0.65 * sin(uTime * (0.8 + r) + r * 40.0) * sin(uTime * 0.6 + r * 9.0);
        else if (m > 2.5 && m < 3.5) { float f = floor(uTime * 11.0 + r * 30.0); k = step(1.0 - uShots, fract(sin(f * 12.99 + r * 531.7) * 43758.5)); vS = 1.0; }
        else if (m > 3.5 && m < 4.5) k = step(0.0, sin(uTime * 8.0 + r * 6.0)) * step(0.0, sin(uTime * 50.0));
        else if (m > 4.5) k = uPulse;
        vec4 mv = viewMatrix * vec4(position, 1.0); gl_Position = k < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        gl_PointSize = clamp(s * uPx / -mv.z, 1.0, 420.0);
        vC = col * k * mix(0.25, 1.0, uDim) + uCrown.rgb * crownWave(position) * 0.4;
      }`,
    fragmentShader: `varying vec3 vC; varying float vS;
      void main() { vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0; float a = max(0.0, 1.0 - d); a = a * a * a + 0.6 * smoothstep(0.16, 0.05, d); a += vS * (smoothstep(0.05, 0.0, abs(q.y)) * a + smoothstep(0.05, 0.0, abs(q.x)) * a); gl_FragColor = vec4(vC * a, 1.0);${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 4.5;
  return Object.assign(m, { flash, px }) as Beacons;
}

// ---------------------------------------------------------------- screens and holograms

export interface Panel { p: V3; w: number; h: number; ry?: number; rx?: number; mode: number; seed?: number }
export const PANEL_TOOLS = /* glsl */ `
  float box2(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float ring(float d, float w) { return smoothstep(w, w * 0.4, abs(d)); }
  float fill(float d) { return smoothstep(0.012, -0.012, d); }
  mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  float ngon(vec2 p, float n, float r) { float a = atan(p.x, p.y), k = 6.28318 / n; return cos(floor(0.5 + a / k) * k - a) * length(p) - r; }
  float hash1(float n) { return fract(sin(n) * 43758.5453); }`;

/**
 * Flat pictures painted by GLSL. `paint` is the body of
 * Holograms (`additive`) add their light and dim what is behind them a little.
 * `vec3 paint(vec2 q, float mode, float seed)` with q.y in −1…1 and q.x scaled by the aspect (`vAsp`).
 */
export function panels(bin: Bin, u: StageUniforms, list: Panel[], paint: string, own: Record<string, THREE.IUniform>, additive: boolean, declare = ''): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], par: number[] = [], idx: number[] = [], m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const p of list) {
    const b = pos.length / 3; m4.makeRotationFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, 0)).setPosition(...p.p);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { v.set(x * p.w / 2, y * p.h / 2, 0).applyMatrix4(m4); pos.push(v.x, v.y, v.z); uv.push(x, y); par.push(p.mode, p.seed ?? b, p.w / p.h); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 3)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, ...own }, side: THREE.DoubleSide, transparent: additive, depthWrite: !additive, blending: additive ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `${CROWN} attribute vec3 par; varying vec2 vQ; varying vec3 vPar; varying float vW; void main() { vQ = uv * vec2(par.z, 1.0); vPar = par; vW = crownWave(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D uNoise; uniform float uTime, uDim, uPulse, uHeat; uniform vec4 uCrown; varying vec2 vQ; varying vec3 vPar; varying float vW;
      ${declare} ${PANEL_TOOLS}
      vec3 paint(vec2 q, float mode, float seed) { float vAsp = vPar.z; ${paint} }
      void main() { vec3 c = paint(vQ, vPar.x, vPar.y); float l = dot(c, vec3(0.3, 0.5, 0.2)); gl_FragColor = vec4(c * uDim + uCrown.rgb * vW * (0.15 + l) * ${additive ? 'min(1.0, l * 3.0)' : '1.0'}, ${additive ? 'min(0.8, 0.45 + l * 0.6)' : '1.0'});${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = additive ? 4.2 : 0;
  return m;
}

// ---------------------------------------------------------------- mist

export interface Mist { y: number; z: number; w: number; h: number; c: string; a: number; v: number }
/** Sheets of drifting mist, thickest at the bottom. `glow` adds light instead of covering. */
export function haze(bin: Bin, u: StageUniforms, list: Mist[], glow = false): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], par: number[] = [], idx: number[] = [], c = new THREE.Color();
  list.forEach((m, i) => { const b = i * 4; c.set(m.c); for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x * m.w / 2, m.y + y * m.h, m.z); uv.push(x * m.w / m.h * 0.5, y); col.push(c.r, c.g, c.b); par.push(m.a, m.v, i * 0.37); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); });
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('col', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 3)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u }, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `${CROWN} attribute vec3 col, par; varying vec2 vUv; varying vec3 vC, vP; varying float vW; void main() { vUv = uv; vC = col; vP = par; vW = crownWave(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uFlash; uniform vec4 uCrown; uniform float uTime, uDim, uHeat; varying vec2 vUv; varying vec3 vC, vP; varying float vW;
      void main() { float n = texture2D(uNoise, vUv * vec2(0.22, 0.3) + vec2(uTime * vP.y + vP.z, vP.z)).r * 0.6 + texture2D(uNoise, vUv * vec2(0.5, 0.7) - vec2(uTime * vP.y * 0.6, vP.z)).r * 0.4;
        float y = vUv.y, a = vP.x * smoothstep(0.32, 0.66, n + 0.3 * (1.0 - y)) * smoothstep(1.0, 0.35, y) * smoothstep(0.0, 0.06, y) * (0.8 + 0.25 * uHeat);
        gl_FragColor = vec4((vC + uFlash * 0.6) * uDim + uCrown.rgb * vW * 0.18, min(0.9, a));${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 2;
  return m;
}

// ---------------------------------------------------------------- shafts of light

const BW = 13;
/** Shafts of light and laser beams between two points in the world, all in one draw call. Set them every frame between `begin` and `end`. */
export class Beams {
  readonly mesh: THREE.Mesh;
  private d: Float32Array; private n = 0; private geo = new THREE.InstancedBufferGeometry(); private buf: THREE.InstancedInterleavedBuffer;
  constructor(bin: Bin, u: StageUniforms, readonly cap: number) {
    this.d = new Float32Array(cap * BW); bin.add(this.geo);
    const q = new THREE.PlaneGeometry(1, 1); this.geo.index = q.index; this.geo.setAttribute('position', q.getAttribute('position'));
    this.buf = new THREE.InstancedInterleavedBuffer(this.d, BW); this.buf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('a', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); this.geo.setAttribute('b', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); this.geo.setAttribute('c', new THREE.InterleavedBufferAttribute(this.buf, 4, 8)); this.geo.setAttribute('e', new THREE.InterleavedBufferAttribute(this.buf, 1, 12));
    this.mesh = new THREE.Mesh(this.geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 a, b, c; attribute float e; varying vec2 vQ; varying vec4 vC; varying float vE;
        void main() { float t = position.y + 0.5; vec3 p = mix(a.xyz, b.xyz, t), s = normalize(cross(b.xyz - a.xyz, cameraPosition - p)); p += s * position.x * 2.0 * mix(a.w, b.w, t); vQ = vec2(position.x * 2.0, t); vC = c; vE = e; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform sampler2D uNoise; uniform float uDim, uTime; varying vec2 vQ; varying vec4 vC; varying float vE;
        void main() { // Smoothed edges can reach a hair outside the shape: never take a root of less than nothing.
          float x = clamp(1.0 - abs(vQ.x), 0.0, 1.0), k = mix(x * x * (3.0 - 2.0 * x) * (0.7 + 0.6 * texture2D(uNoise, vec2(vQ.x * 0.12 + uTime * 0.012, vQ.y * 0.3 - uTime * 0.02)).r) * pow(clamp(1.0 - vQ.y, 0.001, 1.0), max(0.001, vC.a)), exp(-(1.0 - x) * (1.0 - x) * 9.0) + 2.0 * smoothstep(0.75, 1.0, x), vE); gl_FragColor = vec4(vC.rgb * k * mix(0.4, 1.0, uDim), 1.0);${TAIL}}`,
    })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4.4;
  }
  begin() { this.n = 0; }
  /** From a to b, `wa` and `wb` metres wide to each side. `fade`: how quickly it loses strength; `laser` 1 = a hard thin line. */
  add(ax: number, ay: number, az: number, wa: number, bx: number, by: number, bz: number, wb: number, c: THREE.Color, k: number, fade = 1, laser = 0) {
    if (this.n >= this.cap || k < 0.004) return;
    const d = this.d, o = this.n++ * BW;
    d[o] = ax; d[o + 1] = ay; d[o + 2] = az; d[o + 3] = wa; d[o + 4] = bx; d[o + 5] = by; d[o + 6] = bz; d[o + 7] = wb; d[o + 8] = c.r * k; d[o + 9] = c.g * k; d[o + 10] = c.b * k; d[o + 11] = fade; d[o + 12] = laser;
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; if (!this.n) return; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * BW); this.buf.needsUpdate = true; }
}

// ---------------------------------------------------------------- columns of smoke, steam, water, fire

export interface Plume { p: V3; w: number; h: number; /** Width at the foot, 0…1. */ foot: number; lo: string; hi: string; a: number; /** Speed; below 0 it falls. */ v: number; /** Leans with height, metres. */ lean?: number; /** 1 = gives light (fire, glowing water) instead of covering. */ light?: number }
export type Plumes = THREE.Mesh & { /** 0…1 for each plume. */ on: Float32Array; tint: THREE.IUniform<THREE.Color> };
/** Rising or falling columns, one quad each, one draw call. */
export function plumes(bin: Bin, u: StageUniforms, list: Plume[]): Plumes {
  const pos: number[] = [], uv: number[] = [], lo: number[] = [], hi: number[] = [], par: number[] = [], idx: number[] = [], c = new THREE.Color(), on = new Float32Array(list.length).fill(1);
  list.forEach((p, i) => {
    const b = pos.length / 3;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(p.p[0] + x * p.w / 2 + (p.lean ?? 0) * y, p.p[1] + y * p.h, p.p[2]); uv.push(x, y); c.set(p.lo); lo.push(c.r, c.g, c.b, p.a); c.set(p.hi); hi.push(c.r, c.g, c.b, p.light ?? 0); par.push(p.foot, p.v / p.h, p.w / p.h, i); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = bin.add(new THREE.BufferGeometry()), tint = { value: new THREE.Color(1, 1, 1) };
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('lo', new THREE.Float32BufferAttribute(lo, 4)); geo.setAttribute('hi', new THREE.Float32BufferAttribute(hi, 4)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 4)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, uOn: { value: on }, uTint: tint }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    // Colour already multiplied by coverage, so one mesh can hold both smoke and light.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: `${CROWN} attribute vec4 lo, hi, par; uniform float uOn[${list.length}]; varying vec2 vUv; varying vec4 vLo, vHi, vPar; varying float vOn, vW;
      void main() { vUv = uv; vLo = lo; vHi = hi; vPar = par; vOn = uOn[int(par.w + 0.5)]; vW = crownWave(position); gl_Position = vOn < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uFlash, uTint; uniform vec4 uCrown; uniform float uTime, uDim; varying vec2 vUv; varying vec4 vLo, vHi, vPar; varying float vOn, vW;
      void main() {
        float y = vUv.y, t = uTime * vPar.y, s = vPar.w * 0.37, wd = mix(vPar.x, 1.0, pow(clamp(y, 0.001, 1.0), 0.7)), x = vUv.x / wd;
        float fall = step(vPar.y, 0.0); vec2 q = vec2(vUv.x * vPar.z * mix(0.32, 0.9, fall) + s, (y - t) * mix(0.32, 0.075, fall));
        float n = texture2D(uNoise, q).r * 0.62 + texture2D(uNoise, q * 2.7 + vec2(s, -t * 0.25)).r * 0.38;
        x += (n - 0.5) * 1.1 * y;
        float body = smoothstep(1.0, 0.25, abs(x) + (n - 0.5) * 0.7), end = smoothstep(1.0, 0.45, y / (0.35 + 0.65 * vOn) + (n - 0.5) * 0.5);
        float a = body * end * vLo.a * smoothstep(0.0, 0.03, y) * mix(smoothstep(0.3, 0.6, n + 0.25 * (1.0 - y)), 1.0, fall);
        vec3 c = mix(vLo.rgb, vHi.rgb, smoothstep(0.0, 0.8, y + (n - 0.5) * 0.6)) * (0.55 + 0.9 * n);
        c = mix(c * uDim + uFlash * 0.4, c * uTint * mix(0.4, 1.0, uDim) * (0.6 + 1.2 * smoothstep(0.42, 0.62, n)) * mix(1.0, 0.25 + 2.2 * smoothstep(0.47, 0.6, n), fall), vHi.a) + uCrown.rgb * vW * 0.25;
        gl_FragColor = vec4(c * a, a * (1.0 - vHi.a) );${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 3;
  return Object.assign(m, { on, tint }) as Plumes;
}

// ---------------------------------------------------------------- foreground

/** A dark shape close to the lens. `x` is where it stands along the stage, `y` its lower edge in screen halves (−1 bottom … 1 top); sizes in screen halves. */
export interface Fore { cell: number; x: number; y: number; w: number; h: number; /** How much faster than the fighters it slides by. */ rate?: number; flip?: boolean; sway?: number; k?: number; /** Along the bottom or the top edge: it may pass in front of the fighters' place, and makes way downwards or upwards instead of sideways. */ edge?: 'low' | 'top' }

/**
 * Shapes between the lens and the fight. They slide past faster than the
 * fighters, and dissolve before they could ever cover one of them.
 */
export class Foreground {
  readonly mesh: THREE.Mesh;
  private view = { value: new THREE.Vector4(0, 4.6, 1.78, 0) };
  private safe = { value: new THREE.Vector4(-1, 1, -1, 1) };
  private kick = { value: new THREE.Vector4() };
  constructor(bin: Bin, u: StageUniforms, list: Fore[], edge: string, draw: (g: G2, cell: number, s: number) => void) {
    const S = 192, map = tex(bin, S * 4, S * 2, (g) => {
      for (let i = 0; i < 8; i++) {
        const c = document.createElement('canvas'); c.width = c.height = S; const q = c.getContext('2d')!; q.translate(S / 2, S / 2); q.scale(S / 2 - 6, S / 2 - 6); draw(q, i, 1);
        // Out of focus: the same shape laid down many times, slightly apart.
        g.globalAlpha = 0.14; for (let k = 0; k < 18; k++) { const a = k * 2.4, d = Math.sqrt(k / 18) * 3.4; g.drawImage(c, (i % 4) * S + Math.cos(a) * d, Math.floor(i / 4) * S + Math.sin(a) * d); } g.globalAlpha = 1;
      }
    }, false);
    const pos: number[] = [], uv: number[] = [], par: number[] = [], idx: number[] = [];
    list.forEach((f, i) => {
      const b = i * 4, e = 0.004, u0 = (f.cell % 4) / 4 + e, u1 = u0 + 0.25 - 2 * e, v1 = 1 - Math.floor(f.cell / 4) / 2 - e, v0 = v1 - 0.5 + 2 * e;
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x * f.w / 2, f.y + y * f.h, f.x); uv.push((x < 0) !== !!f.flip ? u0 : u1, y ? v1 : v0); par.push(f.rate ?? 2, f.sway ?? 0, f.w / 2, (f.k ?? 1) + (f.edge === 'low' ? 10 : f.edge === 'top' ? 20 : 0)); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const geo = bin.add(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 4)); geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, map: { value: map }, uView: this.view, uSafe: this.safe, uJolt: this.kick, uEdge: { value: new THREE.Color(edge) } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 par; uniform vec4 uView, uSafe, uJolt; uniform float uTime; varying vec2 vUv; varying float vA;
        void main() {
          vUv = uv;
          // uView: camera x, metres in the picture's height, aspect, how much is shown at all.
          float mid = (position.z - uView.x) * par.x * 2.0 / uView.y, half_ = par.z;
          float sway = par.y * (sin(uTime * 0.9 + position.z) * 0.035 + uJolt.x * sin(uTime * 19.0) * 0.06) * (1.0 - uv.y);
          float x = mid + position.x + sway + uJolt.y, y = position.y + uJolt.z, kind = floor(par.w / 10.0), k = par.w - kind * 10.0;
          float room = mid < 0.0 ? uSafe.x - (mid + half_) : (mid - half_) - uSafe.y;
          vA = (kind > 0.5 ? 1.0 : smoothstep(0.0, 0.14, room)) * uView.w * k;
          if (kind > 1.5) y += uSafe.w + 1.2 * (1.0 - uView.w); else if (kind > 0.5) y += uSafe.z - 0.5 * (1.0 - uView.w);
          gl_Position = vA < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(x / uView.z, y, 0.0, 1.0);
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uEdge, uFlash; uniform vec4 uCrown; uniform float uDim; varying vec2 vUv; varying float vA;
        void main() { vec4 t = texture2D(map, vUv); float l = t.r / max(0.02, t.a); gl_FragColor = vec4(uEdge * (0.035 + l * 0.8) * (0.4 + 0.6 * uDim) + (uFlash * 1.5 + uCrown.rgb * 0.5) * l, t.a * vA * 0.97);${TAIL}}`,
    })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
  /** `lo`, `hi`: the outer edges of both fighters in metres. */
  /** `foot`, `head`: how far (in screen halves) the lowest foot and the highest head are beyond where edge pieces may reach. */
  update(camX: number, view: number, aspect: number, lo: number, hi: number, foot: number, head: number, shown: number, jolt: number, sx: number, sy: number) {
    const k = 2 / view, least = 0.6 * aspect;
    this.view.value.set(camX, view, aspect, shown);
    this.safe.value.set(Math.min(-least, (lo - camX) * k), Math.max(least, (hi - camX) * k), Math.min(0, foot), Math.max(0, head));
    this.kick.value.set(jolt, sx, sy, 0);
    this.mesh.visible = shown > 0.01;
  }
}

// ---------------------------------------------------------------- the crowd

/** Where people are: a block of seats that rises towards the back. */
export interface Stand { x0: number; x1: number; y: number; z: number; rows: number; dy: number; dz: number; /** Seat width and size of a person. */ step: number; size: number; lum: number }
/** Pieces of a foreground spread along the stage, so the frame is never bare for long. `cells`: which shapes, and their size on screen. */
export function along(cells: Omit<Fore, 'x'>[], step: number, half = 11): Fore[] {
  const out: Fore[] = [];
  for (let i = 0, x = -half; x <= half; i++, x += step) { const c = cells[i % cells.length]; out.push({ ...c, x, flip: x > 0 !== !!c.flip }); }
  return out;
}

export type Crowd = THREE.Mesh & { /** x: how loud (0…1), y: standing (0…1), z: where a ripple started, w: how far it has run. */ mood: THREE.IUniform<THREE.Vector4>; colours: THREE.IUniform<THREE.Color[]> };

const PEOPLE = 8;
/** Eight people in three poses (sitting, cheering, arms up). Red = hair and dark things, green = clothes, blue = skin. */
function people(bin: Bin): THREE.Texture {
  const W = 96, H = 128, r = rng(44);
  const t = tex(bin, W * PEOPLE, H * 3, (g) => {
    for (let i = 0; i < PEOPLE; i++) {
      const wide = 0.85 + r() * 0.4, tall = r() * 8, hair = i % 8, hat = i === 3 || i === 6, scarf = i === 2 || i === 5;
      for (let p = 0; p < 3; p++) {
        g.save(); g.beginPath(); g.rect(i * W + 1, p * H + 1, W - 2, H - 2); g.clip(); g.translate(i * W + W / 2, p * H + H); g.lineCap = 'round'; g.lineJoin = 'round';
        const cloth = g.createLinearGradient(0, -78, 0, 0); cloth.addColorStop(0, '#00f000'); cloth.addColorStop(0.5, '#009000'); cloth.addColorStop(1, '#002800');
        const skin = '#0000e6', dark = '#c80000', up = p ? 10 : 0, y = -72 - tall - up, sh = 21 * wide;
        // Arms behind the body.
        const arm = (s: number, ax: number, ay: number, bx: number, by: number) => { g.strokeStyle = cloth; g.lineWidth = 12; g.beginPath(); g.moveTo(s * (sh - 4), y + 20); g.lineTo(ax, ay); g.lineTo((ax + bx) / 2, (ay + by) / 2); g.stroke(); g.strokeStyle = skin; g.lineWidth = 8; g.beginPath(); g.moveTo((ax + bx) / 2, (ay + by) / 2); g.lineTo(bx, by); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(bx, by, 6, 0, 7); g.fill(); };
        if (p === 1) { if (i % 3 !== 1) arm(-1, -sh - 9, y + 26, -sh + (i % 2) * 5, y - 2); if (i % 3 !== 0) arm(1, sh + 9, y + 26, sh - 4, y - 6 - (i % 3) * 5); if (i % 3 === 1) arm(-1, -sh - 5, y + 40, -6, y + 34); if (i % 3 === 0) arm(1, sh + 5, y + 40, 8, y + 34); }
        if (p === 2) { arm(-1, -sh - 6 - (i % 3) * 2, y + 2, -sh - (i % 2) * 8, y - 28 - (i % 4) * 3); arm(1, sh + 6 + (i % 2) * 3, y + 2, sh - 4 + (i % 3) * 5, y - 30 + (i % 3) * 4); }
        // Body.
        g.fillStyle = cloth; g.beginPath(); g.moveTo(-sh * 0.9, 2); g.lineTo(-sh, y + 26); g.quadraticCurveTo(-sh, y + 14, -9, y + 11); g.lineTo(9, y + 11); g.quadraticCurveTo(sh, y + 14, sh, y + 26); g.lineTo(sh * 0.9, 2); g.fill();
        g.fillStyle = 'rgba(0,0,0,.45)'; if (i % 4 === 1) { g.fillRect(-2, y + 14, 4, 80); g.beginPath(); g.moveTo(-9, y + 11); g.lineTo(0, y + 32); g.lineTo(9, y + 11); g.fill(); } if (i % 4 === 2) for (let k = 0; k < 4; k++) g.fillRect(-sh, y + 28 + k * 13, sh * 2, 5);
        // Neck, head, hair.
        const hy = y - 3, hx = (i % 3 - 1) * 2;
        if (hair === 0 || hair === 5) { g.fillStyle = dark; g.beginPath(); g.ellipse(hx, hy + 6, 16, 22, 0, 0, 7); g.fill(); }
        g.fillStyle = '#0000a0'; g.fillRect(hx - 5, hy + 6, 10, 12);
        g.fillStyle = skin; g.beginPath(); g.ellipse(hx, hy, 11.5, 14, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(hx, hy + (p ? 6 : 5), 4, p ? 4 : 1.2, 0, 0, 7); g.fill(); g.fillRect(hx - 6, hy - 2, 4, 2); g.fillRect(hx + 2, hy - 2, 4, 2);
        g.fillStyle = dark; g.beginPath(); if (hair !== 4) { g.arc(hx, hy - 3, 13, Math.PI * (hair % 2 ? 1.02 : 0.95), Math.PI * (hair % 2 ? 1.98 : 2.1)); g.fill(); } if (hair === 7) { g.beginPath(); g.arc(hx, hy - 19, 7, 0, 7); g.fill(); } if (hair === 1) for (let k = -2; k < 3; k++) { g.beginPath(); g.arc(hx + k * 5, hy - 13, 6, 0, 7); g.fill(); }
        if (hat) { g.fillStyle = '#00d000'; g.beginPath(); g.arc(hx, hy - 5, 13, Math.PI, 0); g.fill(); g.fillRect(hx - (i === 3 ? 20 : 13), hy - 7, i === 3 ? 30 : 26, 4); }
        if (scarf) { g.strokeStyle = '#00ff00'; g.lineWidth = 7; g.beginPath(); g.moveTo(-10, y + 14); g.quadraticCurveTo(0, y + 22, 10, y + 14); g.stroke(); if (p === 2) { g.lineWidth = 9; g.beginPath(); g.moveTo(-sh - 4, y - 30); g.quadraticCurveTo(0, y - 18, sh + 2, y - 30); g.stroke(); } }
        // Light from above.
        g.globalCompositeOperation = 'source-atop'; const li = g.createLinearGradient(0, y - 20, 0, -10); li.addColorStop(0, 'rgba(0,0,0,0)'); li.addColorStop(1, 'rgba(0,0,0,.65)'); g.fillStyle = li; g.fillRect(-W / 2, -H, W, H);
        g.restore();
      }
    }
  }, false);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 2;
  return t;
}

export function crowd(core: RenderCore, bin: Bin, u: StageUniforms, stands: Stand[]): Crowd {
  const pos: number[] = [], uv: number[] = [], par: number[] = [], cl: number[] = [], sk: number[] = [], idx: number[] = [], q = rng(6), c = new THREE.Color(), low = core.preset.name === 'low';
  const skins = ['#5a3420', '#8a5a3c', '#c08a62', '#e0b08c', '#6e4630', '#a87048'], cloths = ['#7a2430', '#28407a', '#c8a050', '#d8d0c8', '#2c2c38', '#3a6a5c', '#6a4a86', '#a85a2c', '#40404c', '#8a8a96'];
  for (const s of stands) for (let j = s.rows - 1; j >= 0; j--) for (let x = s.x0 + (j % 2) * s.step * 0.5; x < s.x1; x += s.step * (low ? 1.35 : 1)) {
    if (q() < 0.05) continue; // an empty seat
    const X = x + (q() - 0.5) * s.step * 0.4, y = s.y + j * s.dy + (q() - 0.5) * 0.06, z = s.z - j * s.dz, S = s.size * (0.92 + q() * 0.2), b = pos.length / 3, v = Math.floor(q() * PEOPLE), flip = q() < 0.5, id = q(), lum = s.lum * (0.65 + q() * 0.7);
    for (const [a, e] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(X + (a - 0.5) * S * 0.75, y + e * S, z); uv.push((v + ((a > 0) !== flip ? 0.985 : 0.015)) / PEOPLE, e); par.push(id, lum); }
    // Two of three wear a colour of their own; the others the colours of a side.
    const side = q() < 0.3 ? (X < 0 ? 1 : 2) : 0;
    c.set(cloths[Math.floor(q() * cloths.length)]); for (let i = 0; i < 4; i++) cl.push(c.r, c.g, c.b, side);
    c.set(skins[Math.floor(q() * skins.length)]); for (let i = 0; i < 4; i++) sk.push(c.r, c.g, c.b);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 2)); geo.setAttribute('cloth', new THREE.Float32BufferAttribute(cl, 4)); geo.setAttribute('skin', new THREE.Float32BufferAttribute(sk, 3)); geo.setIndex(nearFirst(idx, pos));
  const mood = { value: new THREE.Vector4(0, 0, 0, -99) }, colours = { value: [new THREE.Color('#c03040'), new THREE.Color('#3050c0')] };
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, map: { value: people(bin) }, uMood: mood, uSide: colours },
    vertexShader: `${CROWN}
      attribute vec2 par; attribute vec4 cloth; attribute vec3 skin; uniform vec4 uMood; uniform vec3 uSide[2], uFlash; uniform float uTime, uHeat; uniform vec4 uFxPos[3]; uniform vec3 uFxCol[3]; uniform vec2 uFogK;
      varying vec2 vUv; varying vec3 vCl, vSk, vL, vX; varying float vF, vE;
      void main() {
        float id = par.x, t = uTime * (2.6 + uMood.x * 3.0) + id * 40.0, d = (abs(position.x - uMood.z) + max(0.0, -position.z - 7.0) - uMood.w) / 2.5, wave = exp(-d * d);
        float act = uMood.x * 0.75 + 0.35 * step(0.55, sin(uTime * 0.23 + id * 31.0)) * uHeat * 0.6 + wave, up = max(uMood.y, wave * 0.7);
        float pose = act > 0.55 + id * 0.7 || up > 0.35 + id * 0.4 ? 2.0 : act > id * 0.9 + 0.08 ? 1.0 : 0.0;
        vec3 p = position; float hop = pose > 0.5 ? abs(sin(t)) * (0.05 + 0.13 * uMood.x + 0.08 * wave) : 0.02 * sin(t * 0.3); p.y += hop + up * 0.22; p.x += sin(t * 0.5) * 0.025 * (1.0 + uMood.x);
        vUv = vec2(uv.x, (uv.y * 0.985 + 0.0075 + 2.0 - pose) / 3.0);
        vCl = cloth.a > 1.5 ? uSide[1] : cloth.a > 0.5 ? uSide[0] : cloth.rgb; vSk = skin; vE = uv.y;
        vec3 l = vec3(0.0); for (int i = 0; i < 3; i++) { vec3 e = uFxPos[i].xyz - p; float r = uFxPos[i].w; l += uFxCol[i] * r * r / (dot(e, e) + r * r * 0.35); }
        // Coloured show light that wanders over the stands.
        float w0 = sin(position.x * 0.34 + uTime * 0.5) * sin(position.y * 0.8 - uTime * 0.37), w1 = sin(position.x * 0.27 - uTime * 0.41 + 2.0);
        vL = par.y * (vec3(0.42, 0.36, 0.46) + vec3(0.9, 0.55, 0.25) * max(0.0, w0) * (0.6 + 0.5 * uHeat) + vec3(0.25, 0.4, 0.95) * max(0.0, w1) * (0.4 + 0.5 * uHeat)) + l + uFlash;
        vX = uCrown.rgb * crownWave(position) * 0.55;
        vF = 1.0 - exp(-max(0.0, -p.z - uFogK.x) * uFogK.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uFog; uniform float uDim; varying vec2 vUv; varying vec3 vCl, vSk, vL, vX; varying float vF, vE;
      void main() { vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; vec3 a = vCl * t.g + vSk * t.b + vec3(0.05, 0.03, 0.025) * t.r + 0.006; float top = 0.25 + 0.95 * smoothstep(0.15, 0.85, vE); vec3 c = mix(a * vL * top, uFog, vF); gl_FragColor = vec4(c * uDim + a * vX * top * 2.0, 1.0);${TAIL}}`,
  })));
  m.frustumCulled = false;
  return Object.assign(m, { mood, colours }) as Crowd;
}

/** The seven heroes' marks and the cracked crown, white on clear, four to a row. Cells: 0 left hero, 1 right hero, 2 crown. */
export type Mark = 'peaks' | 'gust' | 'sun' | 'fold' | 'hex' | 'piston' | 'squall';
export function drawMark(g: G2, m: Mark) {
  g.lineWidth = 0.16; g.lineJoin = 'miter'; g.lineCap = 'butt';
  const poly = (p: number[][], close = true) => { g.beginPath(); for (const [x, y] of p) g.lineTo(x, y); if (close) g.closePath(); };
  switch (m) {
    case 'peaks': poly([[-0.95, 0.6], [-0.35, -0.45], [0, 0.1], [0.35, -0.8], [0.95, 0.6]]); g.fill(); g.globalCompositeOperation = 'destination-out'; poly([[-0.2, 0.6], [0.05, 0.2], [0.16, 0.32], [0.33, -0.1], [0.6, 0.6]]); g.fill(); g.globalCompositeOperation = 'source-over'; break;
    case 'gust': for (const [y, w] of [[-0.45, 0.7], [0, 0.95], [0.45, 0.55]]) { g.beginPath(); g.moveTo(-0.9, y + 0.12); g.quadraticCurveTo(w * 0.2, y + 0.16, w * 0.7, y - 0.05); g.arc(w * 0.7, y - 0.22, 0.17, 1.57, -2.4, true); g.stroke(); } break;
    case 'sun': g.beginPath(); g.arc(0, 0.25, 0.42, Math.PI, 0); g.fill(); for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; poly([[Math.cos(a - 0.09) * 0.54, 0.25 + Math.sin(a - 0.09) * 0.54], [Math.cos(a) * 0.98, 0.25 + Math.sin(a) * 0.98], [Math.cos(a + 0.09) * 0.54, 0.25 + Math.sin(a + 0.09) * 0.54]]); g.fill(); } g.fillRect(-0.95, 0.38, 1.9, 0.12); break;
    case 'fold': poly([[-0.85, -0.5], [0.15, -0.8], [0.15, 0.3], [-0.85, 0.6]]); g.fill(); g.globalAlpha = 0.6; poly([[0.22, -0.8], [0.85, -0.4], [0.85, 0.75], [0.22, 0.32]]); g.fill(); g.globalAlpha = 1; break;
    case 'hex': for (const [x, y] of [[0, 0], [0, -0.62], [0.54, -0.31], [0.54, 0.31], [0, 0.62], [-0.54, 0.31], [-0.54, -0.31]]) { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * 1.0472) * 0.3, y + Math.sin(i * 1.0472) * 0.3); g.closePath(); if (x || y) { g.lineWidth = 0.09; g.stroke(); } else g.fill(); } break;
    case 'piston': g.fillRect(-0.55, -0.85, 1.1, 0.4); g.fillRect(-0.14, -0.45, 0.28, 0.6); poly([[-0.8, 0.15], [0.8, 0.15], [0.55, 0.8], [-0.55, 0.8]]); g.fill(); g.globalCompositeOperation = 'destination-out'; for (const x of [-0.3, 0, 0.3]) g.fillRect(x - 0.06, 0.32, 0.12, 0.34); g.globalCompositeOperation = 'source-over'; break;
    // A weather arrow over a curl of wind.
    case 'squall': poly([[0.98, -0.42], [0.4, -0.8], [0.52, -0.5], [-0.5, -0.5], [-0.72, -0.76], [-0.96, -0.76], [-0.8, -0.42], [-0.96, -0.08], [-0.72, -0.08], [-0.5, -0.34], [0.52, -0.34], [0.4, -0.04]]); g.fill();
      g.beginPath(); g.moveTo(-0.9, 0.2); g.lineTo(0.28, 0.2); g.arc(0.28, 0.5, 0.3, -Math.PI / 2, Math.PI * 0.95); g.stroke(); g.beginPath(); g.moveTo(-0.55, 0.52); g.lineTo(-0.02, 0.52); g.stroke(); break;
  }
}
/** The game's own emblem: a five-pointed crown split by a crack. Drawn around (0,0), about 2 units wide. */
export function crackedCrown(g: G2, x: number, y: number, s: number, fill: string) {
  g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = fill;
  const half = (m: number) => {
    g.save(); g.scale(m, 1); if (m > 0) { g.translate(0.05, 0.03); g.rotate(0.05); }
    g.beginPath(); g.moveTo(0.05, 0.55); g.lineTo(0.95, 0.55); g.lineTo(1.05, -0.35); g.lineTo(0.62, 0.05); g.lineTo(0.5, -0.62); g.lineTo(0.22, -0.02); g.lineTo(0.06, -0.85);
    g.lineTo(0.16, -0.4); g.lineTo(0.02, -0.12); g.lineTo(0.15, 0.12); g.lineTo(0.03, 0.32); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0.08, 0.64); g.lineTo(0.95, 0.64); g.lineTo(0.93, 0.8); g.lineTo(0.05, 0.8); g.closePath(); g.fill();
    for (const [a, b] of [[1.05, -0.42], [0.5, -0.7]]) { g.beginPath(); g.arc(a, b, 0.07, 0, 7); g.fill(); }
    g.restore();
  };
  half(1); half(-1);
  g.restore();
}
/** A strip of four square pictures: left hero's mark, right hero's mark, the cracked crown, empty. */
export function markStrip(bin: Bin, marks: [Mark, Mark]): THREE.Texture {
  return tex(bin, 1024, 256, (g) => {
    marks.forEach((m, i) => { g.save(); g.translate(128 + i * 256, 128); g.scale(100, 100); g.fillStyle = g.strokeStyle = '#fff'; drawMark(g, m); g.restore(); });
    crackedCrown(g, 128 + 512, 128, 96, '#fff');
  }, false);
}
