/** Colours and painted pictures of the four places: far hills, ruins, and what stands around in the rooms. */
import * as THREE from 'three';
import type { FinishLook } from '../../../platform/render/film';
import type { MissionDef } from '../sim/defs';
import { INK, Pen, mix, rng, torn, type Ctx, type Pt } from './ink';

export type BiomeId = MissionDef['biome'];

export interface Biome {
  /** The wash behind everything: top, middle, low. */
  sky: [string, string, string];
  /** Silhouettes: far, middle, near. */
  far: [string, string, string];
  glow: string;
  /** Colour everything is multiplied with, and how much lamps add to it. */
  amb: string; lamp: number;
  /** Inside of thick rock. */
  deep: string;
  rock: [string, string];
  /** The pale layer one walks on: light, shade. */
  top: [string, string];
  /** Plants: dark, light. */
  moss: [string, string];
  metal: [string, string]; trim: string;
  /** Wall right behind the rooms. */
  wall: [string, string];
  /** Air: colour, how they move. */
  motes: { color: string; speed: [number, number]; size: number };
  wind: number;
  rain: number;
  water: [string, string];
  finish: FinishLook;
  accent: string;
}

const paper = (o: Partial<FinishLook> = {}): FinishLook => ({ saturation: 1.02, contrast: 1.03, warmth: 0, vignette: 0.2, grain: 0.035, motionBlur: 0, bloom: 0.22, paint: true, ...o });

export const BIOMES: Record<BiomeId, Biome> = {
  glasshouse: {
    sky: ['#87966a', '#a6ae7b', '#d2cb92'], far: ['#8f9e74', '#6d7d5d', '#43313a'], glow: '#ffe08a',
    amb: '#fbf8ee', lamp: 0.26, deep: '#35242e',
    rock: ['#8d8176', '#63555a'], top: ['#e8dea0', '#bcaa6c'], moss: ['#6f8c48', '#b0bf63'], metal: ['#83a490', '#527169'], trim: '#d9a552', wall: ['#98a277', '#77865f'],
    motes: { color: '#f6f0c0', speed: [0.12, 0.1], size: 0.035 }, wind: 0.6, rain: 0, water: ['#3f8580', '#a9d6b8'],
    finish: paper(), accent: '#b7d26a',
  },
  waterworks: {
    sky: ['#67898f', '#8eb0ae', '#cbd6c0'], far: ['#7d9da0', '#56757b', '#363442'], glow: '#ffb468',
    amb: '#f3f6f6', lamp: 0.34, deep: '#2c2633',
    rock: ['#8d9197', '#5f5e6c'], top: ['#e7dab6', '#b59e80'], moss: ['#45877c', '#8cc2a4'], metal: ['#bd754e', '#7d4a42'], trim: '#e0a94e', wall: ['#86a3a4', '#668487'],
    motes: { color: '#e4f4ee', speed: [0.02, -0.25], size: 0.03 }, wind: 0.25, rain: 0, water: ['#2f7c90', '#a4d9d2'],
    finish: paper(), accent: '#8fd0d0',
  },
  stormcrown: {
    sky: ['#9c6076', '#d09a7c', '#f0cd9a'], far: ['#b77f79', '#875466', '#45263b'], glow: '#fff0c0',
    amb: '#fdf3ea', lamp: 0.28, deep: '#361e32',
    rock: ['#93705c', '#64444b'], top: ['#f1d392', '#c08f5c'], moss: ['#c0633c', '#e8a650'], metal: ['#a7956d', '#6f5e55'], trim: '#f0cf72', wall: ['#a96f73', '#7f4f60'],
    motes: { color: '#ffe2ac', speed: [2.2, -0.35], size: 0.05 }, wind: 2.2, rain: 0.5, water: ['#6a5a95', '#c9b8e0'],
    finish: paper(), accent: '#ffc070',
  },
  hush: {
    sky: ['#40303f', '#66485a', '#9a666c'], far: ['#5b4354', '#402b3a', '#1f121c'], glow: '#ff6a6a',
    amb: '#e2d6e2', lamp: 0.5, deep: '#1e111c',
    rock: ['#83707a', '#50404c'], top: ['#cfb7a2', '#927371'], moss: ['#74304a', '#c04f62'], metal: ['#8b808c', '#584c5c'], trim: '#cf8d5e', wall: ['#5f4858', '#473442'],
    motes: { color: '#ffb0a8', speed: [-0.1, 0.16], size: 0.035 }, wind: 0.35, rain: 0, water: ['#5a2b55', '#c078a4'],
    finish: paper({ vignette: 0.3, bloom: 0.3 }), accent: '#ff8e92',
  },
};

// ---------------------------------------------------------------------- brush helpers

type Draw = (p: Pen, r: () => number, W: number, H: number, b: Biome) => void;

/** Bare, ragged tree, all in one colour. */
function tree(p: Pen, x: number, y: number, h: number, w: number, fill: string, r: () => number, lean = 0, twigs = 3) {
  const grow = (x0: number, y0: number, a: number, len: number, wd: number, left: number) => {
    const pts: Pt[] = [], n = 5; let px = x0, py = y0, q = a;
    for (let i = 0; i < n; i++) { pts.push([px, py]); q += (r() - 0.5) * 0.45; px += Math.cos(q) * (len / (n - 1)); py += Math.sin(q) * (len / (n - 1)); }
    p.limb(pts, wd, wd * 0.36, fill, { line: 0.5, round: 0.25, rough: wd * 0.16 });
    if (left > 0) for (let i = 0; i < 2 + Math.floor(r() * 2); i++) { const k = 1 + Math.floor(r() * (n - 1)), s = r() < 0.5 ? -1 : 1; grow(pts[k][0], pts[k][1], a + s * (0.5 + r() * 0.7), len * (0.4 + r() * 0.25), wd * 0.5, left - 1); }
  };
  p.flat([[x - w * 2.2, y], [x - w * 0.8, y + h * 0.1], [x + w * 0.8, y + h * 0.1], [x + w * 2.3, y]], fill, 0.4);
  grow(x, y, Math.PI / 2 + lean, h, w, twigs);
}
/** Ragged ground line at the bottom of a strip. */
function ridge(p: Pen, W: number, y: number, up: number, fill: string, r: () => number, n = 26) {
  const pts: Pt[] = [[-40, -60]];
  for (let i = 0; i <= n; i++) pts.push([-40 + ((W + 80) * i) / n, y + (r() - 0.35) * up * (i % n === 0 ? 0 : 1)]);
  pts.push([W + 40, -60]);
  p.shape(pts, fill, { line: 0.7, round: 0.2, rough: 1 });
}
/** Big leaf plant. */
function fern(p: Pen, x: number, y: number, h: number, fill: string, shade: string, r: () => number) {
  const n = 6 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 + (i / (n - 1) - 0.5) * 2.6 + (r() - 0.5) * 0.2, len = h * (0.6 + r() * 0.5), c = Math.cos(a), s = Math.sin(a), w = h * 0.1;
    const at = (k: number, o: number): Pt => [x + c * len * k - s * o * w, y + s * len * k + c * o * w - k * k * len * 0.25 * Math.abs(c)];
    p.shape([at(0, 0.2), at(0.3, 0.8), at(0.6, 1), at(0.85, 0.5), at(1, 0), at(0.85, -0.5), at(0.6, -1), at(0.3, -0.8), at(0, -0.2)], fill, { shade, dx: 0, dy: w * 0.7, line: 0.55, round: 0.4 });
  }
}
/** Loose scratches over an area: this is what makes it look drawn. */
function scratches(p: Pen, x0: number, y0: number, w: number, h: number, n: number, len: number, a: number, wd: number, color: string, r: () => number) {
  for (let i = 0; i < n; i++) { const x = x0 + r() * w, y = y0 + r() * h, l = len * (0.4 + r()), q = a + (r() - 0.5) * 0.25; p.stroke([[x, y], [x + Math.cos(q) * l * 0.5 + (r() - 0.5) * l * 0.06, y + Math.sin(q) * l * 0.5], [x + Math.cos(q) * l, y + Math.sin(q) * l]], wd * (0.5 + r()), color); }
}

// ---------------------------------------------------------------------- far strips (1024 x 512, y up)

const STRIPS: Record<BiomeId, [Draw, Draw, Draw]> = {
  glasshouse: [
    (p, r, W, _H, b) => { // glass domes of a city of gardens
      const f = b.far[0], d = mix(f, b.far[1], 0.45), l = mix(f, b.sky[2], 0.45);
      p.ink = mix(f, b.far[1], 0.8);
      for (let i = 0; i < 4; i++) {
        const x = (i + 0.5) * (W / 4) + (r() - 0.5) * 50, R = 85 + r() * 70, y = 90 + r() * 50, broken = r() < 0.6;
        const pts: Pt[] = [[x - R, -20]];
        for (let k = 0; k <= 12; k++) { const a = Math.PI - (k / 12) * Math.PI, q = broken && (k === 8 || k === 9) ? 0.72 : 1; pts.push([x + Math.cos(a) * R * q, y + Math.sin(a) * R * q]); }
        pts.push([x + R, -20]);
        p.shape(pts, l, { shade: f, dx: R * 0.5, dy: R * 0.2, round: 0.3 });
        for (let k = -2; k <= 2; k++) p.stroke([[x + (k * R) / 2.9, y - 60], [x + (k * R) / 2.8, y + R * 0.4], [x + k * R * 0.12, y + R * 0.96]], 5, d);
        for (const k of [0, 0.42, 0.75]) { const hw = Math.sqrt(1 - k * k) * R; p.stroke([[x - hw, y + k * R], [x, y + k * R + 4], [x + hw, y + k * R]], 5, d); }
        p.shape([[x - 7, y + R - 4], [x - 5, y + R + 30], [x, y + R + 44], [x + 5, y + R + 30], [x + 7, y + R - 4]], d, { line: 0.6 });
      }
      for (let i = 0; i < 6; i++) tree(p, r() * W, 30, 110 + r() * 90, 6, d, r, (r() - 0.5) * 0.3, 2);
      ridge(p, W, 70, 46, d, r);
    },
    (p, r, W, _H, b) => { // broken iron arches, giant ferns
      const f = b.far[1], d = mix(f, b.far[2], 0.35), l = mix(f, b.sky[1], 0.35);
      p.ink = mix(f, b.far[2], 0.75);
      for (let i = 0; i < 3; i++) {
        const x = (i + 0.5) * (W / 3), w = W / 3, top = 330 + r() * 60;
        for (const s of [-1, 1]) { p.shape([[x + s * w * 0.42 - 12, -20], [x + s * w * 0.42 - 8, 230], [x + s * w * 0.42 + 8, 230], [x + s * w * 0.42 + 12, -20]], f, { shade: d, dx: -6, dy: 0, round: 0.1 }); p.shape([[x + s * w * 0.42 - 17, 214], [x + s * w * 0.42 - 17, 236], [x + s * w * 0.42 + 17, 236], [x + s * w * 0.42 + 17, 214]], l, { round: 0.1 }); }
        const gap = r() < 0.6 ? 0.62 : 1, arc: Pt[] = [];
        for (let k = 0; k <= 10 * gap; k++) { const a = Math.PI - (k / 10) * Math.PI; arc.push([x + Math.cos(a) * w * 0.42, 232 + Math.sin(a) * (top - 232)]); }
        p.limb(arc, 9, 7, f, { shade: d, dx: 0, dy: 5, round: 0.3 });
        for (let k = 1; k < arc.length - 1; k += 2) p.stroke([arc[k], [arc[k][0] + (r() - 0.5) * 12, arc[k][1] - 60], [arc[k][0], 236]], 5, d);
      }
      for (let i = 0; i < 7; i++) fern(p, r() * W, 10 + r() * 30, 100 + r() * 110, mix(f, b.moss[0], 0.3), d, r);
      ridge(p, W, 44, 40, d, r);
    },
    (p, r, W, H, b) => { // near: ragged trees and vines, nearly black
      const f = b.far[2]; p.ink = f;
      for (let i = 0; i < 4; i++) tree(p, (i + r() * 0.8) * (W / 4), 0, 210 + r() * 160, 15 + r() * 9, f, r, (r() - 0.5) * 0.5, 3);
      for (let i = 0; i < 8; i++) { const x = r() * W, l = 40 + r() * 110; p.stroke([[x, H + 4], [x + 8, H - l * 0.5], [x - 3, H - l]], 5, f); for (let k = 0; k < 6; k++) { const y = H - (k / 6) * l, s = k % 2 ? 1 : -1; p.flat([[x, y], [x + s * 10, y + 4], [x + s * 22, y - 8], [x + s * 9, y - 7]], f, 0.5); } }
      for (let i = 0; i < 9; i++) fern(p, r() * W, -6, 50 + r() * 60, f, f, r);
      ridge(p, W, 20, 30, f, r);
      scratches(p, 0, 0, W, 180, 40, 30, Math.PI / 2, 2, mix(f, b.far[1], 0.4), r);
    },
  ],
  waterworks: [
    (p, r, W, _H, b) => { // water towers and falls
      const f = b.far[0], d = mix(f, b.far[1], 0.5), l = mix(f, b.sky[2], 0.5);
      p.ink = mix(f, b.far[1], 0.85);
      for (let i = 0; i < 5; i++) {
        const x = (i + 0.3 + r() * 0.4) * (W / 5), w = 26 + r() * 22, y = 200 + r() * 130;
        p.shape([[x - w * 1.25, -20], [x - w * 0.8, y], [x + w * 0.8, y], [x + w * 1.25, -20]], l, { shade: f, dx: -w * 0.7, dy: 0, round: 0.1 });
        p.shape([[x - w * 1.3, y - 6], [x - w * 1.35, y + 44], [x + w * 1.35, y + 44], [x + w * 1.3, y - 6]], l, { shade: f, dx: -w * 0.9, dy: 6, round: 0.15 });
        p.shape([[x - w * 1.5, y + 42], [x, y + 86 + r() * 20], [x + w * 1.5, y + 42]], d, { shade: undefined, round: 0.1 });
        for (let k = 0; k < 3; k++) p.shape([[x - 6, y - 40 - k * 46], [x - 6, y - 22 - k * 46], [x, y - 14 - k * 46], [x + 6, y - 22 - k * 46], [x + 6, y - 40 - k * 46]], p.ink, { line: 0, round: 0.2 });
        if (r() < 0.6) { const q = x + w * 1.1; p.flat([[q, y + 4], [q + 18, y - 8], [q + 24, 0], [q + 2, 0]], mix(l, '#ffffff', 0.5), 0.2); for (let k = 0; k < 4; k++) p.stroke([[q + 4 + k * 5, y - 20], [q + 5 + k * 5, y * 0.5], [q + 4 + k * 5, 20]], 2.5, f); }
      }
      ridge(p, W, 60, 30, d, r);
    },
    (p, r, W, _H, b) => { // aqueduct and wheels
      const f = b.far[1], d = mix(f, b.far[2], 0.35), l = mix(f, b.sky[1], 0.35);
      p.ink = mix(f, b.far[2], 0.8);
      for (let i = 0; i < 4; i++) {
        const x = (i * W) / 4, w = W / 4, arch: Pt[] = [];
        for (let k = 0; k <= 8; k++) { const a = Math.PI - (k / 8) * Math.PI; arch.push([x + w / 2 + Math.cos(a) * w * 0.36, 230 + Math.sin(a) * w * 0.36]); }
        p.shape([[x - 1, -20], [x - 1, 372], [x + w + 1, 372], [x + w + 1, -20], [x + w * 0.86, -20], ...arch.slice().reverse(), [x + w * 0.14, -20]], f, { shade: d, dx: 0, dy: 26, line: 0.8, round: 0.05 });
        for (let k = 0; k < 9; k++) { const q = x + r() * w, y = 330 + r() * 30; p.stroke([[q, y], [q + 14, y + 1], [q + 26, y]], 2.5, p.ink); }
        p.shape([[x - 4, 368], [x - 4, 392], [x + w + 4, 392], [x + w + 4, 368]], l, { shade: f, dx: 0, dy: 8, round: 0.05 });
      }
      for (let i = 0; i < 2; i++) {
        const x = W * (0.25 + i * 0.5) - 128 + 128, y = 150, R = 88;
        for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 + 0.2; p.limb([[x, y], [x + Math.cos(a) * R * 1.1, y + Math.sin(a) * R * 1.1]], 4, 4, l, { line: 0.6, shade: f, dx: 0, dy: 3 }); p.at(x + Math.cos(a) * R * 1.12, y + Math.sin(a) * R * 1.12, a, () => p.shape([[-5, -16], [-5, 16], [7, 16], [7, -16]], l, { shade: d, dx: 3, dy: 3, line: 0.6, round: 0.1 })); }
        p.g.lineWidth = 16; p.g.strokeStyle = p.ink; p.g.beginPath(); p.g.arc(x, y, R, 0, 7); p.g.stroke(); p.g.lineWidth = 9; p.g.strokeStyle = l; p.g.beginPath(); p.g.arc(x, y, R, 0, 7); p.g.stroke();
        p.oval(x, y, 15, 15, d, {});
      }
      ridge(p, W, 26, 24, d, r);
    },
    (p, r, W, H, b) => { // near pipes, chains
      const f = b.far[2]; p.ink = f;
      for (let i = 0; i < 5; i++) { const x = r() * W, y = 90 + r() * 260, w = 9 + r() * 12, x2 = x + (r() - 0.5) * 420; p.limb([[x, H + 30], [x, y], [x, y]], w, w, f, { round: 0.05 }); p.limb([[x, y], [x2, y]], w, w, f, { round: 0.05 }); p.limb([[x2, y], [x2, -30]], w, w, f, { round: 0.05 }); for (const [a, c] of [[x, y + 50], [x2, y - 40]] as Pt[]) p.flat([[a - w * 1.6, c], [a - w * 1.6, c + 14], [a + w * 1.6, c + 14], [a + w * 1.6, c]], f, 0.1); }
      for (let i = 0; i < 4; i++) { const x = r() * W, l = 80 + r() * 160; for (let k = 0; k * 15 < l; k++) { p.g.lineWidth = 3.4; p.g.strokeStyle = f; p.g.beginPath(); p.g.ellipse(x, H - k * 15, k % 2 ? 2 : 5, 9, 0, 0, 7); p.g.stroke(); } }
      ridge(p, W, 18, 26, f, r);
      scratches(p, 0, 0, W, 160, 30, 26, 0, 2, mix(f, b.far[1], 0.4), r);
    },
  ],
  stormcrown: [
    (p, r, W, _H, b) => { // trees as big as towers, standing in clouds
      const f = b.far[0], d = mix(f, b.far[1], 0.45), l = mix(f, b.sky[2], 0.5);
      p.ink = mix(f, b.far[1], 0.8);
      for (let i = 0; i < 5; i++) {
        const x = (i + 0.2 + r() * 0.6) * (W / 5), y = 210 + r() * 120; tree(p, x, 0, y, 11 + r() * 6, d, r, (r() - 0.5) * 0.15, 1);
        for (let k = 0; k < 5; k++) { const cx = x + (r() - 0.5) * 120, cy = y + (r() - 0.4) * 60, R = 28 + r() * 26, q: Pt[] = []; for (let j = 0; j < 11; j++) { const a = (j / 11) * Math.PI * 2, e = j % 2 ? 0.82 : 1.1; q.push([cx + Math.cos(a) * R * 1.5 * e, cy + Math.sin(a) * R * e]); } p.shape(q, k % 2 ? l : f, { shade: k % 2 ? f : d, dx: 6, dy: R * 0.5, round: 0.6 }); }
      }
      for (let i = 0; i < 9; i++) { const cx = r() * W, cy = 10 + r() * 60, R = 40 + r() * 40, q: Pt[] = []; for (let j = 0; j < 12; j++) { const a = (j / 12) * Math.PI * 2, e = j % 2 ? 0.86 : 1.06; q.push([cx + Math.cos(a) * R * 2 * e, cy + Math.sin(a) * R * 0.7 * e]); } p.shape(q, mix(l, b.sky[2], 0.5), { shade: l, dx: 0, dy: R * 0.3, round: 0.8, line: 0.7 }); p.stroke([[cx - R, cy], [cx - R * 0.4, cy + R * 0.2], [cx, cy], [cx + R * 0.3, cy + R * 0.16]], 3, f); }
    },
    (p, r, W, _H, b) => { // limbs with huts, rope bridges, flags
      const f = b.far[1], d = mix(f, b.far[2], 0.35), l = mix(f, b.sky[1], 0.4);
      p.ink = mix(f, b.far[2], 0.8);
      for (let i = 0; i < 5; i++) { const y = 260 + r() * 200; p.stroke([[-20, y], [W / 2, y - 60 - r() * 40], [W + 20, y]], 4, d); for (let k = 0; k < 16; k++) { const u = k / 16, x = u * W, q = y - Math.sin(u * Math.PI) * 48 - 2; p.flat([[x, q], [x + 14, q - 1], [x + 7 + (r() - 0.5) * 6, q - 20]], k % 3 ? d : b.moss[0], 0.1); } }
      for (let i = 0; i < 3; i++) {
        const x = (i + 0.5) * (W / 3) + (r() - 0.5) * 70, w = 30 + r() * 12;
        p.limb([[x - 8, -20], [x + 6, 150], [x - 6, 330], [x + 8, 540]], w * 1.3, w * 0.9, f, { shade: d, dx: -w * 0.7, dy: 0, round: 0.3, rough: 3 });
        scratches(p, x - w * 0.8, 0, w * 1.6, 500, 22, 60, Math.PI / 2, 3, d, r);
        for (const s of [-1, 1]) {
          const y = 130 + r() * 210, hx = x + s * 105;
          p.limb([[x, y - 50], [x + s * 60, y - 12], [x + s * 160, y + 6]], 13, 5, f, { shade: d, dx: 0, dy: 6, round: 0.4 });
          p.shape([[hx - 26, y + 2], [hx - 23, y + 40], [hx + 23, y + 40], [hx + 26, y + 2]], l, { shade: f, dx: -14, dy: 0, round: 0.05 });
          p.shape([[hx - 40, y + 36], [hx - 6, y + 82], [hx + 6, y + 82], [hx + 40, y + 36], [hx, y + 44]], b.moss[0], { shade: mix(b.moss[0], d, 0.5), dx: -10, dy: 8, round: 0.1 });
          p.shape([[hx - 7, y + 4], [hx - 7, y + 24], [hx, y + 30], [hx + 7, y + 24], [hx + 7, y + 4]], b.glow, { line: 0.6, round: 0.2 });
        }
      }
    },
    (p, r, W, H, b) => { // near leaves above and below
      const f = b.far[2]; p.ink = f;
      for (let i = 0; i < 6; i++) { const x = r() * W, up = i % 2 === 0, y = up ? H + 6 : -6; for (let k = 0; k < 8; k++) { const a = (up ? -1 : 1) * (Math.PI / 2 + (r() - 0.5) * 1.8), l = 60 + r() * 70, q = x + (r() - 0.5) * 80, c = Math.cos(a), s = Math.sin(a); p.flat([[q, y], [q + c * l * 0.4 - s * 11, y + s * l * 0.4 + c * 11], [q + c * l, y + s * l], [q + c * l * 0.4 + s * 11, y + s * l * 0.4 - c * 11]], f, 0.6); } }
      for (let i = 0; i < 3; i++) tree(p, (i + r()) * (W / 3), -10, 170 + r() * 120, 12, f, r, (r() - 0.5) * 0.9, 3);
    },
  ],
  hush: [
    (p, r, W, H, b) => { // ribs of the great lamp from inside
      const f = b.far[0], d = mix(f, b.far[1], 0.5), l = mix(f, b.sky[2], 0.3);
      p.ink = mix(f, b.far[1], 0.9);
      for (let i = 0; i < 6; i++) { const x = (i / 6) * W, w = 17; p.limb([[x + 20, -20], [x - 26, 150], [x - 20, 330], [x + 40, H + 20]], w, w * 0.8, l, { shade: f, dx: -12, dy: 0, round: 0.7 }); for (const y of [90, 250, 420]) p.shape([[x - 48, y - 12], [x - 48, y + 12], [x + 10, y + 14], [x + 12, y - 12]], f, { shade: d, dx: 0, dy: 7, line: 0.8, round: 0.2 }); }
      for (let i = 0; i < 5; i++) { const x = (i + 0.5) * (W / 5), y = 150 + r() * 230; p.stroke([[x, H], [x + 4, y + 60], [x, y + 30]], 3, d); mask(p, x, y, 26 + r() * 14, l, d, r() < 0.5); }
    },
    (p, r, W, H, b) => { // roots hanging in the dark
      const f = b.far[1]; p.ink = mix(f, b.far[2], 0.85);
      for (let i = 0; i < 9; i++) { let x = r() * W, y = H + 20; const l = 150 + r() * 330, pts: Pt[] = []; for (let k = 0; k < 9; k++) { pts.push([x, y]); x += (r() - 0.5) * 60; y -= l / 8; } p.limb(pts, 13, 2, f, { shade: mix(f, b.far[2], 0.5), dx: -5, dy: 0, round: 0.4, line: 0.8 }); }
      for (let i = 0; i < 7; i++) { const x = r() * W, l = 140 + r() * 260; p.stroke([[x, H + 5], [x + (r() - 0.5) * 30, H - l * 0.5], [x, H - l]], 3, '#a83248'); p.dot(x, H - l, 6, '#a83248'); }
      ridge(p, W, 40, 46, f, r);
    },
    (p, r, W, _H, b) => { const f = b.far[2]; p.ink = f; for (let i = 0; i < 9; i++) { let x = r() * W, y = -10; const pts: Pt[] = [], a = (r() - 0.5) * 60; for (let k = 0; k < 7; k++) { pts.push([x, y]); if (k > 1) { const s = k % 2 ? 1 : -1; p.flat([[x - 3, y - 5], [x + s * 22, y + 12], [x + 3, y + 6]], f, 0.1); } x += (r() - 0.5) * 50 + a * 0.4; y += 26 + r() * 20; } p.limb(pts, 11, 1.5, f, { round: 0.3 }); } ridge(p, W, 22, 30, f, r); },
  ],
};

/** The empty face the Hush wears everywhere. */
export function mask(p: Pen, x: number, y: number, R: number, fill: string, shade: string, cracked = false) {
  p.shape([[x - R * 0.72, y + R * 0.75], [x, y + R], [x + R * 0.72, y + R * 0.75], [x + R * 0.8, y], [x + R * 0.42, y - R * 0.85], [x, y - R * 1.15], [x - R * 0.42, y - R * 0.85], [x - R * 0.8, y]], fill, { shade, dx: -R * 0.3, dy: R * 0.12, round: 0.5 });
  for (const s of [-1, 1]) p.flat([[x + s * R * 0.14, y + R * 0.1], [x + s * R * 0.34, y + R * 0.32], [x + s * R * 0.6, y + R * 0.12], [x + s * R * 0.36, y - R * 0.12]], p.ink, 0.5);
  if (cracked) p.stroke([[x + R * 0.2, y + R], [x + R * 0.05, y + R * 0.4], [x + R * 0.22, y], [x + R * 0.02, y - R * 0.5]], R * 0.09);
}

/** Paints the three strips; they repeat to the sides. */
export function paintLayers(id: BiomeId, size: number): THREE.CanvasTexture[] {
  return STRIPS[id].map((d, i) => {
    const c = document.createElement('canvas'); c.width = size; c.height = size / 2;
    const g = c.getContext('2d')!, b = BIOMES[id]; g.scale(size / 1024, -size / 1024); g.translate(0, -512);
    // Drawn three times next to each other, so that it repeats without a seam.
    for (const k of [-1024, 0, 1024]) { const p = new Pen(g, 5 + i); p.w = [2.6, 3, 2.4][i]; g.save(); g.translate(k, 0); d(p, rng(77 + i * 13 + id.length * 7), 1024, 512, b); g.restore(); }
    return texture(c, true);
  });
}
/** Dark plants right in front of the lens: they grow from the bottom of the strip. */
export function paintFront(id: BiomeId, size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = size; c.height = size / 4;
  const g = c.getContext('2d')!, b = BIOMES[id], f = mix(b.deep, '#000000', 0.25); g.scale(size / 1024, -size / 1024); g.translate(0, -256);
  for (const k of [-1024, 0, 1024]) {
    const p = new Pen(g, 9), r = rng(41 + id.length); p.ink = f; p.w = 1.5; g.save(); g.translate(k, 0);
    for (let i = 0; i < 9; i++) {
      const x = (i + r()) * (1024 / 9), h = 60 + r() * 120;
      if (id === 'waterworks' && i % 2) { p.limb([[x, -10], [x, h * 0.8], [x + 60, h * 0.8], [x + 60, -10]], 11, 11, f, { round: 0.05 }); p.flat([[x - 20, h * 0.5], [x - 20, h * 0.5 + 14], [x + 20, h * 0.5 + 14], [x + 20, h * 0.5]], f, 0.05); }
      else if (id === 'hush') { const q: Pt[] = []; let y = -10, u = x; for (let n = 0; n < 6; n++) { q.push([u, y]); if (n > 1) p.flat([[u - 4, y - 6], [u + (n % 2 ? 26 : -26), y + 14], [u + 4, y + 8]], f, 0.1); u += (r() - 0.5) * 50; y += h / 5; } p.limb(q, 12, 2, f, { round: 0.3 }); }
      else fern(p, x, -8, h, f, f, r);
      for (let n = 0; n < 7; n++) { const u = x + (r() - 0.5) * 120, l = 26 + r() * 60; p.flat([[u - 5, -5], [u + (r() - 0.5) * 24, l], [u + 5, -5]], f, 0.1); }
    }
    g.restore();
  }
  return texture(c, true);
}
function texture(c: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true;
  return t;
}

// ---------------------------------------------------------------------- things that stand and hang in the rooms

/** Size in units, drawn with y up from the middle of the foot (or, for hanging things, down from the hook). */
interface Prop { w: number; h: number; hang?: boolean; small?: boolean; draw: (p: Pen, r: () => number, c: (k: string) => string, b: Biome) => void }

const STONE = '#a59c93', STONE2 = '#756a6d';
const stones: Prop = { w: 1.6, h: 0.8, small: true, draw: (p, r, c) => { for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.42, s = 0.16 + r() * 0.16; p.shape([[x - s * 1.3, 0], [x - s, s * 1.1], [x + s * 0.2, s * 1.5], [x + s * 1.2, s * 0.8], [x + s * 1.4, 0]], c(STONE), { shade: c(STONE2), dx: -s * 0.5, dy: s * 0.4, round: 0.3, specks: 3 }); } } };
const pot: Prop = { w: 1.4, h: 1.5, small: true, draw: (p, r, c, b) => { p.shape([[-0.22, 0], [-0.36, 0.3], [-0.3, 0.58], [0.3, 0.58], [0.36, 0.3], [0.2, 0]], c('#b8694a'), { shade: c('#7a4038'), dx: -0.14, dy: 0.04, round: 0.4, specks: 4 }); p.shape([[-0.36, 0.54], [-0.36, 0.68], [0.36, 0.68], [0.36, 0.54]], c('#c97c56'), { shade: c('#8a4a3d'), dx: -0.1, dy: 0.05, round: 0.1 }); for (let i = 0; i < 4; i++) p.stroke([[(i - 1.5) * 0.12, 0.66], [(i - 1.5) * 0.2, 0.95], [(i - 1.5) * 0.34 + (r() - 0.5) * 0.1, 1.15 + r() * 0.15]], 0.07, c(b.moss[0])); } };
const shroom: Prop = { w: 1.6, h: 1.3, small: true, draw: (p, r, c, b) => { for (const [x, h, k] of [[-0.35, 0.5, 0.8], [0.12, 0.85, 1.15], [0.5, 0.38, 0.6]]) { p.limb([[x, 0], [x + 0.03, h * 0.5], [x, h]], 0.06 * k, 0.045 * k, c('#eadfc4'), { line: 0.8 }); p.shape([[x - 0.3 * k, h - 0.03], [x - 0.2 * k, h + 0.2 * k], [x, h + 0.29 * k], [x + 0.2 * k, h + 0.2 * k], [x + 0.3 * k, h - 0.03], [x, h + 0.03]], c(b.moss[1]), { shade: c(b.moss[0]), dx: -0.08, dy: 0.06, round: 0.4 }); for (let i = 0; i < 3; i++) p.dot(x + (r() - 0.5) * 0.3 * k, h + (0.09 + r() * 0.1) * k, 0.03, c('#f3ead0')); } } };
const cog: Prop = { w: 1.6, h: 0.9, small: true, draw: (p, _r, c, b) => { const q: Pt[] = []; for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, R = i % 4 < 2 ? 0.44 : 0.33; q.push([Math.cos(a) * R, 0.25 + Math.sin(a) * R]); } p.shape(q, c(b.metal[0]), { shade: c(b.metal[1]), dx: -0.12, dy: 0.1, round: 0.1, specks: 4 }); p.oval(0, 0.25, 0.13, 0.13, c(b.deep), {}); p.flat([[-0.8, -0.3], [-0.8, 0], [0.8, 0], [0.8, -0.3]], '#000', 0); } };

const column: Prop = { w: 2.4, h: 6.4, draw: (p, r, c, b) => {
  const h = 4 + r() * 1.6; p.shape([[-0.62, 0], [-0.62, 0.35], [-0.45, 0.5], [0.45, 0.5], [0.62, 0.35], [0.62, 0]], c(STONE), { shade: c(STONE2), dx: -0.25, dy: 0.08, round: 0.1 });
  p.shape([[-0.38, 0.45], [-0.34, h], ...torn([-0.34, h], [0.34, h - 0.5], 5, -0.25, 9), [0.38, 0.45]], c(STONE), { shade: c(STONE2), dx: -0.3, dy: 0, round: 0.1, hatch: 8, specks: 10 });
  for (const x of [-0.16, 0.06]) p.stroke([[x, 0.6], [x + 0.01, h * 0.5], [x, h - 0.6]], 0.05);
  p.stroke([[-0.4, 0.5], [0.3, 1.4], [-0.3, 2.3], [0.32, 3.1], [-0.1, 3.8]], 0.09, c(b.moss[0])); for (let i = 0; i < 9; i++) { const y = 0.6 + i * 0.36, x = Math.sin(i * 1.25) * 0.36; p.shape([[x, y], [x + 0.16, y + 0.12], [x + 0.26, y - 0.04], [x + 0.1, y - 0.1]], c(b.moss[1]), { line: 0.5, round: 0.5 }); }
} };
const archWindow: Prop = { w: 4.4, h: 6.6, draw: (p, r, c, b) => {
  const arc = (R: number, y: number): Pt[] => Array.from({ length: 9 }, (_, i) => { const a = Math.PI - (i / 8) * Math.PI; return [Math.cos(a) * R, y + Math.sin(a) * R * 1.15] as Pt; });
  p.shape([[-1.9, 0], ...arc(1.9, 3.7), [1.9, 0], [1.5, 0], ...arc(1.5, 3.7).reverse(), [-1.5, 0]], c(b.metal[0]), { shade: c(b.metal[1]), dx: -0.12, dy: 0.1, round: 0.06, specks: 10 });
  p.g.globalAlpha = 0.45; for (const [x, y, w, h] of [[-1.42, 0.5, 0.86, 1.5], [-0.42, 2.2, 0.86, 1.4], [0.56, 0.5, 0.86, 1.5]]) if (r() < 0.85) { p.flat([[x, y], [x, y + h], [x + w, y + h], [x + w, y]], c('#dfeed4'), 0.02); p.stroke([[x + 0.1, y + 0.2], [x + w * 0.5, y + h * 0.5], [x + w - 0.1, y + h - 0.2]], 0.1, '#ffffff'); } p.g.globalAlpha = 1;
  for (const x of [-0.5, 0.5]) p.limb([[x, 0], [x, 2.2], [x, 5]], 0.06, 0.05, c(b.metal[0]), { line: 0.7 }); for (const y of [2.1, 3.75]) p.limb([[-1.5, y], [0, y], [1.5, y]], 0.06, 0.06, c(b.metal[0]), { line: 0.7 });
  p.shape([[-2.1, -0.02], [-2.1, 0.3], [2.1, 0.3], [2.1, -0.02]], c(STONE), { shade: c(STONE2), dx: 0, dy: 0.12, round: 0.05 });
} };
const grower: Prop = { w: 3, h: 4.6, draw: (p, r, c, b) => { // a kneeling Grower of stone holding a bowl
  p.shape([[-1.2, 0], [-1.1, 0.55], [1.1, 0.55], [1.2, 0]], c(STONE2), { shade: c('#5f555a'), dx: -0.3, dy: 0.15, round: 0.08, specks: 6 });
  p.shape([[-0.95, 0.5], [-0.85, 1.2], [-0.5, 1.9], [-0.42, 2.5], [0.2, 2.62], [0.42, 2.1], [0.5, 1.4], [1.0, 1.05], [1.05, 0.5]], c(STONE), { shade: c(STONE2), dx: -0.3, dy: 0.12, round: 0.45, hatch: 9, specks: 12 });
  p.shape([[-0.42, 2.45], [-0.5, 3.0], [-0.2, 3.35], [0.25, 3.3], [0.42, 2.9], [0.3, 2.5]], c(STONE), { shade: c(STONE2), dx: -0.2, dy: 0.1, round: 0.6, specks: 4 });
  p.stroke([[0.1, 2.86], [0.2, 2.82], [0.3, 2.88]], 0.05); for (const s of [-1, 1]) p.shape([[-0.05 + s * 0.05, 3.28], [-0.05 + s * 0.42, 3.6], [-0.05 + s * 0.5, 4.1], [-0.05 + s * 0.16, 3.85]], c(b.moss[1]), { shade: c(b.moss[0]), dx: -0.05, dy: 0.1, round: 0.5 });
  p.limb([[-0.2, 2.1], [0.35, 1.72], [0.85, 1.9]], 0.18, 0.13, c(STONE), { shade: c(STONE2), dx: 0, dy: 0.08 }); p.shape([[0.55, 2.02], [0.66, 1.72], [1.2, 1.72], [1.32, 2.02]], c(b.trim), { shade: c(mix(b.trim, INK, 0.4)), dx: -0.1, dy: 0.06, round: 0.3 });
  p.stroke([[-0.5, 1.9], [-0.2, 1.3 + r() * 0.2], [-0.35, 0.9]], 0.05);
} };
const lampman: Prop = { w: 3, h: 5.4, draw: (p, _r, c, b) => { // a Lamplighter of stone with the lamp held up; the head is gone
  p.shape([[-1.1, 0], [-1, 0.6], [1, 0.6], [1.1, 0]], c(STONE2), { shade: c('#5f555a'), dx: -0.3, dy: 0.15, round: 0.08, specks: 6 });
  p.shape([[-0.6, 0.55], [-0.45, 1.8], [-0.5, 3.1], [-0.2, 3.42], ...torn([-0.2, 3.42], [0.25, 3.35], 3, -0.15, 4), [0.48, 3.05], [0.4, 1.8], [0.62, 0.9], [0.5, 0.55]], c(STONE), { shade: c(STONE2), dx: -0.3, dy: 0.04, round: 0.3, hatch: 12, specks: 12 });
  p.limb([[0.3, 3.0], [0.85, 3.4], [0.95, 4.1]], 0.17, 0.12, c(STONE), { shade: c(STONE2), dx: -0.05, dy: 0 }); p.shape([[0.68, 4.15], [0.62, 4.75], [0.95, 5.05], [1.28, 4.75], [1.22, 4.15]], c(mix(b.glow, STONE, 0.35)), { shade: c(b.trim), dx: -0.1, dy: 0.1, round: 0.15 }); p.stroke([[0.95, 4.2], [0.96, 4.6], [0.95, 4.95]], 0.05);
  p.limb([[-0.3, 2.9], [-0.62, 2.3], [-0.4, 1.7]], 0.17, 0.13, c(STONE), { shade: c(STONE2), dx: -0.05, dy: 0 }); p.stroke([[0.1, 2.6], [0.02, 1.8], [0.14, 0.9]], 0.05);
} };
const valve: Prop = { w: 3.4, h: 4.6, draw: (p, r, c, b) => {
  const m = c(b.metal[0]), d = c(b.metal[1]);
  p.limb([[-1.0, 0], [-1.0, 2.6]], 0.3, 0.3, m, { shade: d, dx: -0.2, dy: 0, round: 0.05, specks: 6 }); p.limb([[-1.0, 2.6], [1.0, 2.6]], 0.3, 0.3, m, { shade: d, dx: 0, dy: 0.18, round: 0.05, specks: 6 }); p.limb([[1.0, 2.6], [1.0, 0]], 0.3, 0.3, m, { shade: d, dx: -0.2, dy: 0, round: 0.05 });
  p.shape([[-1.34, 2.3], [-1.34, 2.94], [-0.66, 2.94], [-0.66, 2.3]], m, { shade: d, dx: -0.2, dy: 0.1, round: 0.4 }); p.shape([[0.66, 2.3], [0.66, 2.94], [1.34, 2.94], [1.34, 2.3]], m, { shade: d, dx: -0.2, dy: 0.1, round: 0.4 });
  for (const [x, y] of [[-1, 0.9], [1, 0.9], [-1, 1.8], [1, 1.8]] as Pt[]) p.shape([[x - 0.4, y - 0.09], [x - 0.4, y + 0.09], [x + 0.4, y + 0.09], [x + 0.4, y - 0.09]], c(b.trim), { shade: d, dx: -0.2, dy: 0.05, round: 0.1 });
  p.limb([[0, 2.8], [0, 3.4]], 0.08, 0.08, d, {}); p.g.lineWidth = 0.24; p.g.strokeStyle = p.ink; p.g.beginPath(); p.g.ellipse(0, 3.55, 0.66, 0.3, 0, 0, 7); p.g.stroke(); p.g.lineWidth = 0.13; p.g.strokeStyle = c('#c2503c'); p.g.stroke(); p.stroke([[-0.6, 3.55], [0.6, 3.55]], 0.1); p.stroke([[0, 3.28], [0, 3.82]], 0.1);
  for (let i = 0; i < 3; i++) { const x = -0.1 + r() * 0.2; p.stroke([[x, 2.25], [x + 0.02, 1.5], [x, 0.5 + r()]], 0.05, c(b.water[1])); }
} };
const barrels: Prop = { w: 3, h: 2.6, draw: (p, r, c, b) => { for (const [x, y, s] of [[-0.62, 0, 1], [0.56, 0, 0.95], [0.02, 1.06, 0.85]]) { const w = 0.5 * s, h = 1.06 * s; p.shape([[x - w * 0.8, y], [x - w, y + h * 0.5], [x - w * 0.8, y + h], [x + w * 0.8, y + h], [x + w, y + h * 0.5], [x + w * 0.8, y]], c('#a3764f'), { shade: c('#684538'), dx: -0.18, dy: 0, round: 0.3, specks: 5 }); for (const k of [0.2, 0.76]) p.stroke([[x - w * 0.95, y + h * k], [x, y + h * (k - 0.05)], [x + w * 0.95, y + h * k]], 0.12, c(b.metal[1])); p.stroke([[x - w * 0.3, y + 0.08], [x - w * 0.34, y + h * 0.5], [x - w * 0.3, y + h - 0.05]], 0.035); p.stroke([[x + w * 0.3, y + 0.08], [x + w * (0.3 + r() * 0.1), y + h * 0.5], [x + w * 0.3, y + h - 0.05]], 0.035); } } };
const totem: Prop = { w: 2.6, h: 5.6, draw: (p, r, c, b) => {
  p.limb([[0, 0], [0.05, 2.4], [-0.03, 5]], 0.2, 0.15, c('#8f6247'), { shade: c('#5c3b39'), dx: -0.12, dy: 0, round: 0.2, hatch: 6 });
  mask(p, 0.02, 3.6, 0.72, c('#e4d3b0'), c('#ad9179'), false); mask(p, 0, 2.05, 0.55, c(b.moss[0]), c(mix(b.moss[0], INK, 0.4)), true);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.shape([[s * 0.4, 4.1 + i * 0.1], [s * (0.9 + i * 0.12), 4.7 - i * 0.34], [s * (1.1 + i * 0.05), 4.35 - i * 0.36]], c(i % 2 ? b.moss[1] : b.moss[0]), { line: 0.7, round: 0.2 });
  for (let i = 0; i < 4; i++) { const y = 1.2 - i * 0.22; p.stroke([[0.12, y], [0.5, y - 0.1 - r() * 0.1], [0.85, y + 0.05]], 0.09, c(i % 2 ? b.trim : '#c2503c')); }
} };
const bell: Prop = { w: 3.6, h: 5, draw: (p, _r, c, b) => {
  for (const s of [-1, 1]) p.limb([[s * 1.4, 0], [s * 1.2, 2.2], [s * 1.15, 4.1]], 0.16, 0.13, c('#8f6247'), { shade: c('#5c3b39'), dx: -0.08, dy: 0, hatch: 3 });
  p.shape([[-1.65, 4.0], [0, 4.75], [1.65, 4.0], [1.5, 3.86], [0, 4.45], [-1.5, 3.86]], c(b.moss[0]), { shade: c(mix(b.moss[0], INK, 0.35)), dx: 0, dy: 0.14, round: 0.05 }); p.limb([[-1.2, 3.7], [1.2, 3.7]], 0.09, 0.09, c('#8f6247'), {});
  p.shape([[-0.62, 1.9], [-0.42, 2.3], [-0.38, 3.0], [-0.16, 3.4], [0.16, 3.4], [0.38, 3.0], [0.42, 2.3], [0.62, 1.9]], c(b.trim), { shade: c(mix(b.trim, INK, 0.45)), dx: -0.2, dy: 0.05, round: 0.3, specks: 8 }); p.stroke([[-0.5, 2.15], [0, 2.08], [0.5, 2.15]], 0.06); p.oval(0, 1.8, 0.12, 0.13, c(b.metal[1]), {}); p.stroke([[0, 1.7], [0.05, 1.2], [-0.02, 0.8]], 0.05, c('#e4d3b0'));
} };
const deadLamp: Prop = { w: 2.4, h: 5.2, draw: (p, _r, c, b) => {
  p.limb([[0, 0], [0.04, 1.8], [-0.1, 3.4], [0.3, 4.3], [0.8, 4.2]], 0.13, 0.08, c(b.metal[0]), { shade: c(b.metal[1]), dx: -0.06, dy: 0, round: 0.4 }); p.shape([[-0.42, 0], [-0.24, 0.32], [0.24, 0.32], [0.42, 0]], c(b.metal[1]), { round: 0.1 });
  p.stroke([[0.8, 4.15], [0.8, 3.9]], 0.05); p.shape([[0.55, 3.9], [0.8, 4.08], [1.05, 3.9]], c(b.metal[1]), { round: 0.1 }); p.shape([[0.58, 3.88], [0.5, 3.3], [0.72, 3.12], [0.94, 3.18], [1.1, 3.4], [1.02, 3.88]], c('#8d8a93'), { shade: c('#615a68'), dx: -0.1, dy: 0.05, round: 0.15 }); p.stroke([[0.62, 3.8], [0.82, 3.5], [0.7, 3.25]], 0.04); p.stroke([[0.82, 3.5], [1.0, 3.42]], 0.035);
} };
const thornArch: Prop = { w: 5, h: 5.2, draw: (p, r, c, b) => {
  for (const k of [0, 1]) { const pts: Pt[] = []; for (let i = 0; i <= 10; i++) { const a = Math.PI - (i / 10) * Math.PI * (k ? 0.72 : 1); pts.push([Math.cos(a) * (2 - k * 0.35) + (r() - 0.5) * 0.2, Math.sin(a) * (4.2 - k * 0.6)]); } for (let i = 1; i < pts.length - 1; i++) { const s = i % 2 ? 1 : -1, l = Math.hypot(pts[i][0], pts[i][1] - 1) || 1; p.shape([[pts[i][0] - 0.1, pts[i][1] - 0.1], [pts[i][0] + (pts[i][0] / l) * 0.5 * s, pts[i][1] + ((pts[i][1] - 1) / l) * 0.5 * s], [pts[i][0] + 0.1, pts[i][1] + 0.1]], c(b.moss[1]), { line: 0.6, round: 0.05 }); } p.limb(pts, 0.24 - k * 0.08, 0.1, c('#5e4350'), { shade: c('#3a2733'), dx: 0, dy: 0.12, round: 0.4, hatch: 6 }); }
} };
const candles: Prop = { w: 2, h: 1.6, small: true, draw: (p, r, c) => { for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.3, h = 0.3 + r() * 0.6; p.shape([[x - 0.1, 0], [x - 0.1, h], [x - 0.04, h - 0.06], [x + 0.03, h + 0.02], [x + 0.1, h - 0.03], [x + 0.11, 0]], c('#e8dcc2'), { shade: c('#a8948c'), dx: -0.06, dy: 0, round: 0.2 }); p.stroke([[x, h], [x + 0.02, h + 0.1], [x + 0.06, h + 0.14]], 0.035); } } };
const maskPile: Prop = { w: 2.6, h: 1.8, small: true, draw: (p, r, c) => { p.at(-0.62, 0.45, 0.5, () => mask(p, 0, 0, 0.42, c('#d9c9ba'), c('#988088'), true)); p.at(0.6, 0.42, -0.6, () => mask(p, 0, 0, 0.4, c('#cdbab0'), c('#8d747e'), false)); p.at(0, 0.62, -0.1 + r() * 0.2, () => mask(p, 0, 0, 0.55, c('#e6d7c6'), c('#a68e90'), true)); } };
// Hanging
const vines: Prop = { w: 2.4, h: 4, hang: true, draw: (p, r, c, b) => { for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.5, l = 1.2 + r() * 2.2; p.stroke([[x, 0.1], [x + 0.12, -l * 0.5], [x - 0.04, -l]], 0.08, c(b.moss[0])); for (let k = 1; k < l * 3; k++) { const y = -k / 3, s = k % 2 ? 1 : -1, q = x + 0.1 * Math.sin((k / 3 / l) * 3); p.shape([[q, y], [q + s * 0.14, y + 0.08], [q + s * 0.3, y - 0.08], [q + s * 0.12, y - 0.12]], c(k % 3 ? b.moss[0] : b.moss[1]), { line: 0.55, round: 0.5 }); } } } };
const chain: Prop = { w: 1.4, h: 4, hang: true, draw: (p, r, c, b) => { const l = 1.6 + r() * 1.4; for (let k = 0; k * 0.2 < l; k++) { const s = k % 2 ? 0.035 : 0.09; p.g.lineWidth = 0.11; p.g.strokeStyle = p.ink; p.g.beginPath(); p.g.ellipse(0, -k * 0.2, s, 0.13, 0, 0, 7); p.g.stroke(); p.g.lineWidth = 0.045; p.g.strokeStyle = c(b.metal[0]); p.g.stroke(); } p.limb([[0, -l], [0.02, -l - 0.3], [0.24, -l - 0.48], [0.4, -l - 0.26], [0.36, -l - 0.1]], 0.08, 0.04, c(b.metal[0]), { shade: c(b.metal[1]), dx: -0.03, dy: 0.02 }); } };
const lantern: Prop = { w: 1.6, h: 3.6, hang: true, draw: (p, r, c, b) => { const l = 1 + r() * 1.2; p.stroke([[0, 0.1], [0.04, -l * 0.5], [0, -l]], 0.06); p.shape([[-0.34, -l - 0.1], [0, -l + 0.16], [0.34, -l - 0.1]], c(b.trim), { shade: c(mix(b.trim, INK, 0.4)), dx: -0.1, dy: 0.03, round: 0.1 }); p.shape([[-0.28, -l - 0.1], [-0.33, -l - 0.7], [0.33, -l - 0.7], [0.28, -l - 0.1]], c('#a7a79c'), { shade: c('#6f6c70'), dx: -0.16, dy: 0, round: 0.1 }); p.stroke([[0, -l - 0.12], [0.02, -l - 0.4], [0, -l - 0.68]], 0.05); p.shape([[-0.38, -l - 0.66], [-0.38, -l - 0.8], [0.38, -l - 0.8], [0.38, -l - 0.66]], c(b.trim), { shade: c(mix(b.trim, INK, 0.4)), dx: -0.1, dy: 0.05, round: 0.1 }); } };
const pennants: Prop = { w: 4.4, h: 2, hang: true, draw: (p, _r, c, b) => { p.stroke([[-2.1, 0.1], [0, -0.75], [2.1, 0.1]], 0.07); for (let i = 0; i < 7; i++) { const x = -1.7 + i * 0.57, y = -0.72 + (x / 2.1) ** 2 * 0.8; p.shape([[x - 0.17, y], [x + 0.17, y - 0.02], [x + 0.02, y - 0.62]], c([b.moss[0], b.trim, '#c2503c'][i % 3]), { shade: c(mix([b.moss[0], b.trim, '#c2503c'][i % 3], INK, 0.3)), dx: -0.08, dy: 0.05, line: 0.8, round: 0.05 }); } } };
const threads: Prop = { w: 2.6, h: 5, hang: true, draw: (p, r, c) => { for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.6, l = 1 + r() * 2.6; p.stroke([[x, 0.1], [x + (r() - 0.5) * 0.3, -l * 0.5], [x, -l]], 0.055, c('#b23a4e')); if (i % 2) p.at(x, -l - 0.4, (r() - 0.5) * 0.5, () => mask(p, 0, 0, 0.36, c('#dccbbd'), c('#9a828a'), r() < 0.5)); else p.oval(x, -l - 0.05, 0.07, 0.1, c('#b23a4e'), { line: 0.6 }); } } };

export const PROPS: Record<BiomeId, Prop[]> = {
  glasshouse: [column, archWindow, grower, lantern, vines, pot, shroom, stones, vines],
  waterworks: [valve, archWindow, lampman, barrels, chain, chain, cog, stones, lantern],
  stormcrown: [totem, bell, grower, barrels, pennants, vines, shroom, pot, pennants],
  hush: [deadLamp, thornArch, lampman, column, threads, chain, candles, maskPile, threads],
};

export interface Sheet { tex: THREE.CanvasTexture; at: { x: number; y: number; w: number; h: number; ox: number; oy: number; hang: boolean; small: boolean }[] }
/** All things of a place on one sheet; two versions of each. */
export function paintProps(id: BiomeId, per: number): Sheet {
  const S = 32, c = document.createElement('canvas'), b = BIOMES[id], at: Sheet['at'] = []; c.width = c.height = S * per;
  const g = c.getContext('2d')!; g.scale(per, -per); g.translate(0, -S);
  let x = 0, y = 0, row = 0;
  for (let v = 0; v < 2; v++) PROPS[id].forEach((q, i) => {
    const w = q.w + 0.4, h = q.h + 0.4;
    if (x + w > S) { x = 0; y += row; row = 0; }
    if (y + h > S) return;
    const p = new Pen(g, 11 + i * 7 + v * 31), back = q.small ? 0.14 : 0.34; p.w = 0.045; p.ink = mix(INK, b.wall[0], q.small ? 0.08 : 0.24);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, q.hang ? y + h - 0.2 : y + 0.2);
    q.draw(p, rng(5 + i * 3 + v * 101), (k) => mix(k, b.wall[0], back), b);
    g.restore();
    at.push({ x: x / S, y: y / S, w: w / S, h: h / S, ox: w, oy: h, hang: !!q.hang, small: !!q.small });
    x += w; row = Math.max(row, h);
  });
  return { tex: texture(c), at };
}
export type { Ctx };
