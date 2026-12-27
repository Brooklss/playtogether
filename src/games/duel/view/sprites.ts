/**
 * Pooled sprites: every spark, streak, flash, smoke puff, halo and floor decal
 * in the game is a quad from one picture sheet, drawn with a single instanced
 * draw call per pool. Capacity is fixed; nothing is allocated after start-up.
 *
 * Two ways to use a pool each frame, between `begin()` and `end()`:
 *   emit(style, …)  particles the pool then moves by itself
 *   put(cell, …)    a sprite for this frame only (halos, muzzle glow, markers)
 */
import * as THREE from 'three';
import type { Bin } from './bin';
import { rng } from './rng';

export { rng };

/** Pictures on the sheet (4 columns, ROWS rows). */
export const CELL = {
  dot: 0, star: 1, ring: 2, shield: 3,
  smoke: 4, fire: 5, streak: 6, shaft: 7,
  bolt: 8, crack: 9, scorch: 10, marker: 11,
  blob: 12, lines: 13, flare: 14, hex: 15,
  // Close combat: a smear of light, a splinter of glass, a glint, a breath of light.
  burst: 16, shard: 17, glint: 18, rim: 19,
  // One shape for each hero's power (powers.ts): a curved cut, sunrays, a slit in space, an empty tile, shock diamonds in
  // a jet, a crystal, a potsherd, a four-pointed twinkle, the front of a pressure wave, a taut strand, a fault, wavering heat.
  crescent: 20, rays: 21, slit: 22, cell: 23,
  diamonds: 24, prism: 25, sherd: 26, twinkle: 27,
  ripple: 28, strand: 29, fault: 30, heat: 31,
} as const;
const ROWS = 8;


function sheet(bin: Bin, low: boolean): THREE.Texture {
  const S = low ? 128 : 256;
  const c = document.createElement('canvas');
  c.width = S * 4; c.height = S * ROWS;
  const g = c.getContext('2d')!;
  const r = rng(77);
  const cell = (i: number, draw: (s: number) => void) => {
    g.save();
    g.translate((i % 4) * S, Math.floor(i / 4) * S);
    g.beginPath(); g.rect(2, 2, S - 4, S - 4); g.clip();
    g.translate(S / 2, S / 2);
    draw(S / 2 - 6);
    g.restore();
  };
  const W = (a: number) => `rgba(255,255,255,${a})`;
  const radial = (R: number, stops: [number, number][], x = 0, y = 0) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, R);
    for (const [o, a] of stops) gr.addColorStop(o, W(a));
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
  };
  const hexPath = (R: number, turn = 0) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + turn; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R, Math.sin(a) * R); } g.closePath(); };
  const soft: [number, number][] = [[0, 1], [0.15, 0.75], [0.4, 0.26], [0.7, 0.06], [1, 0]];

  cell(CELL.dot, (R) => radial(R, soft));
  // A flash as a camera sees it: burnt out in the middle, uneven at the edge.
  cell(CELL.star, (R) => { radial(R * 0.5, soft); for (let i = 0; i < 16; i++) { const a = r() * 6.283, d = R * (0.12 + r() * 0.3); radial(R * (0.14 + r() * 0.2), [[0, 0.16], [0.5, 0.06], [1, 0]], Math.cos(a) * d, Math.sin(a) * d); } });
  // Air pushed outward: a soft, broken swell, not a line.
  cell(CELL.ring, (R) => { for (let i = 0; i < 90; i++) { const a = r() * 6.283, d = R * (0.66 + r() * 0.16); radial(R * (0.08 + r() * 0.1), [[0, 0.11], [0.5, 0.06], [1, 0]], Math.cos(a) * d, Math.sin(a) * d); } });
  // A blow on a raised guard: a small hard flash.
  cell(CELL.shield, (R) => { radial(R * 0.42, soft); radial(R * 0.14, soft); });
  cell(CELL.smoke, (R) => { for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * R * 0.58; radial(R * (0.2 + r() * 0.2), [[0, 0.24], [0.6, 0.12], [1, 0]], Math.cos(a) * d, Math.sin(a) * d); } });
  // A tongue of flame: a hot root that tears into thin licks.
  cell(CELL.fire, (R) => { for (let i = 0; i < 70; i++) { const u = r(), y = R * (0.62 - 1.35 * u), w = R * (0.42 * (1 - u) + 0.05), x = (r() - 0.5) * 2 * w + Math.sin(u * 7) * R * 0.1; radial(R * (0.06 + 0.16 * (1 - u) * r() + 0.04), [[0, 0.3 * (1 - u * 0.6)], [0.5, 0.12], [1, 0]], x, y); } });
  // A comet: bright head on the right, tail to the left.
  cell(CELL.streak, (R) => {
    for (let k = 0; k < 3; k++) { const w = R * [0.5, 0.26, 0.1][k]; const gr = g.createLinearGradient(-R, 0, R, 0); gr.addColorStop(0, W(0)); gr.addColorStop(0.75, W([0.25, 0.6, 1][k])); gr.addColorStop(1, W(0)); g.fillStyle = gr; g.beginPath(); g.moveTo(-R, 0); g.quadraticCurveTo(R * 0.5, -w * 1.3, R, 0); g.quadraticCurveTo(R * 0.5, w * 1.3, -R, 0); g.fill(); }
  });
  // A light cone: narrow and bright at the bottom, wide and faint at the top.
  cell(CELL.shaft, (R) => {
    const n = 60;
    for (let i = 0; i < n; i++) { const k = i / (n - 1), y = R - k * 2 * R, w = R * (0.08 + 0.8 * k), a = 0.55 * Math.pow(1 - k, 1.3); const gr = g.createLinearGradient(-w, 0, w, 0); gr.addColorStop(0, W(0)); gr.addColorStop(0.5, W(a)); gr.addColorStop(1, W(0)); g.fillStyle = gr; g.fillRect(-w, y - (2 * R) / n, 2 * w, (2 * R) / n + 1); }
  });
  cell(CELL.bolt, (R) => {
    const line = (x: number, y: number, len: number, dir: number, w: number, depth: number) => {
      const steps = 12;
      for (let i = 0; i < steps; i++) {
        const nx = x + Math.cos(dir) * len / steps + (r() - 0.5) * len * 0.09, ny = y + Math.sin(dir) * len / steps;
        for (const [m, a] of [[7, 0.08], [3, 0.25], [1, 1]] as const) { g.strokeStyle = W(a); g.lineWidth = w * m * (1 - i / steps * 0.5); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); }
        x = nx; y = ny;
        if (depth < 2 && r() < 0.3) line(x, y, len * 0.35, dir + (r() - 0.5) * 1.7, w * 0.5, depth + 1);
      }
    };
    g.lineCap = 'round'; line(0, -R, R * 1.95, Math.PI / 2, S / 110, 0);
  });
  cell(CELL.crack, (R) => {
    radial(R * 0.42, [[0, 0.95], [0.5, 0.55], [1, 0]]);
    g.strokeStyle = W(1); g.lineCap = 'round';
    const arms = 9;
    for (let i = 0; i < arms; i++) {
      let a = (i / arms) * Math.PI * 2 + r() * 0.4, x = 0, y = 0; const L = R * (0.65 + r() * 0.33); let w = S / 40;
      for (let k = 0; k < 8; k++) { a += (r() - 0.5) * 0.8; const nx = x + Math.cos(a) * L / 8, ny = y + Math.sin(a) * L / 8; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); if (r() < 0.45) { const b = a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), q = L * 0.2; g.lineWidth = w * 0.5; g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(b) * q, ny + Math.sin(b) * q); g.stroke(); } x = nx; y = ny; w *= 0.82; }
    }
    g.lineWidth = S / 110;
    for (const q of [0.35, 0.6]) for (let i = 0; i < arms; i++) if (r() < 0.7) { const a = (i / arms) * 6.28; g.beginPath(); g.arc(0, 0, R * q * (0.9 + r() * 0.2), a, a + 0.5); g.stroke(); }
  });
  cell(CELL.scorch, (R) => { radial(R * 0.75, [[0, 0.9], [0.4, 0.6], [1, 0]]); for (let i = 0; i < 34; i++) { const a = r() * 6.28, d = R * (0.3 + r() * 0.4); radial(R * (0.08 + r() * 0.2), [[0, 0.4], [1, 0]], Math.cos(a) * d, Math.sin(a) * d); } });
  // Where something is about to come down: heat on the floor, a clear edge.
  cell(CELL.marker, (R) => {
    radial(R * 0.95, [[0, 0.5], [0.45, 0.18], [0.8, 0.12], [0.92, 0.5], [0.97, 0.3], [1, 0]]);
    g.strokeStyle = W(0.9); g.lineWidth = R * 0.035; for (let i = 0; i < 24; i++) { g.beginPath(); g.arc(0, 0, R * 0.88, i / 24 * 6.283, (i + 0.55) / 24 * 6.283); g.stroke(); }
  });
  cell(CELL.blob, (R) => radial(R, [[0, 0.9], [0.45, 0.7], [0.75, 0.25], [1, 0]]));
  // Grit thrown out in all directions.
  cell(CELL.lines, (R) => { for (let i = 0; i < 60; i++) { const a = r() * 6.28, d = R * (0.35 + r() * 0.6), w = R * (0.008 + r() * 0.014); g.fillStyle = W(0.25 + r() * 0.5); g.save(); g.rotate(a); g.beginPath(); g.ellipse(d, 0, w * (2 + r() * 5), w, 0, 0, 7); g.fill(); g.restore(); } });
  cell(CELL.flare, (R) => {
    radial(R * 0.5, soft);
    for (const [L, w] of [[1, 0.05], [0.55, 0.035]] as const) { g.save(); if (L < 1) g.rotate(Math.PI / 2); const gr = g.createLinearGradient(-R * L, 0, R * L, 0); gr.addColorStop(0, W(0)); gr.addColorStop(0.5, W(1)); gr.addColorStop(1, W(0)); g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, R * L, R * w, 0, 0, 7); g.fill(); g.restore(); }
  });
  cell(CELL.hex, (R) => { hexPath(R * 0.8); g.fillStyle = W(0.35); g.fill(); g.strokeStyle = W(1); g.lineWidth = R * 0.14; g.stroke(); radial(R * 0.3, soft); });

  // Light and grit smeared the way a blow drives through (+x), thinning out.
  cell(CELL.burst, (R) => { for (let i = 0; i < 60; i++) { const u = Math.pow(r(), 1.4), x = R * (-0.1 + 0.95 * u), y = (r() + r() - 1) * R * (0.08 + 0.42 * u); radial(R * (0.05 + 0.13 * u), [[0, 0.24 * (1 - u * 0.8)], [0.5, 0.09 * (1 - u)], [1, 0]], x, y); } });
  cell(CELL.shard, (R) => {
    g.beginPath(); g.moveTo(-R * 0.75, R * 0.35); g.lineTo(R * 0.15, -R * 0.8); g.lineTo(R * 0.8, R * 0.1); g.lineTo(-R * 0.1, R * 0.62); g.closePath();
    const gr = g.createLinearGradient(-R, R, R, -R); gr.addColorStop(0, W(0.15)); gr.addColorStop(0.55, W(0.45)); gr.addColorStop(1, W(0.9)); g.fillStyle = gr; g.fill();
    g.strokeStyle = W(0.5); g.lineWidth = R * 0.03; g.lineJoin = 'round'; g.stroke();
  });
  // A small hard glint.
  cell(CELL.glint, (R) => radial(R * 0.6, [[0, 1], [0.1, 0.8], [0.3, 0.16], [1, 0]]));
  cell(CELL.rim, (R) => radial(R, [[0, 0], [0.7, 0], [0.86, 0.16], [0.93, 0.3], [1, 0]]));

  // A cut: a thin moon, its belly towards +x.
  cell(CELL.crescent, (R) => { for (const [w, a] of [[0.34, 0.16], [0.2, 0.35], [0.08, 1]] as const) { g.fillStyle = W(a); g.beginPath(); g.moveTo(-R * 0.35, -R * 0.96); g.quadraticCurveTo(R * (0.75 + w), 0, -R * 0.35, R * 0.96); g.quadraticCurveTo(R * (0.75 - w), 0, -R * 0.35, -R * 0.96); g.fill(); } });
  // Sunrays, long and short, round an open middle.
  cell(CELL.rays, (R) => { radial(R * 0.42, [[0, 0.5], [0.5, 0.2], [1, 0]]); for (let i = 0; i < 24; i++) { const L = R * (i % 2 ? 0.62 : 0.96) * (0.9 + 0.1 * r()); g.save(); g.rotate((i / 24) * 6.283); const gr = g.createLinearGradient(R * 0.2, 0, L, 0); gr.addColorStop(0, W(0)); gr.addColorStop(0.25, W(0.95)); gr.addColorStop(1, W(0)); g.fillStyle = gr; g.beginPath(); g.moveTo(R * 0.2, -R * 0.026); g.lineTo(L, 0); g.lineTo(R * 0.2, R * 0.026); g.fill(); g.restore(); } });
  // A slit in space: two hard lips, an echo of them outside, and nothing between.
  cell(CELL.slit, (R) => { g.lineJoin = 'miter'; for (const [dx, k, w, a] of [[0.42, 0.93, 0.11, 0.22], [0.42, 0.93, 0.045, 1], [0.66, 0.7, 0.02, 0.45], [0.82, 0.5, 0.014, 0.25]] as const) for (const s of [-1, 1]) { g.strokeStyle = W(a); g.lineWidth = R * w; g.beginPath(); g.moveTo(k < 0.9 ? s * R * dx * 0.55 : 0, -R * k); g.lineTo(s * R * dx, 0); g.lineTo(k < 0.9 ? s * R * dx * 0.55 : 0, R * k); g.stroke(); } });
  cell(CELL.cell, (R) => { for (const [w, a] of [[0.2, 0.18], [0.07, 1]] as const) { hexPath(R * 0.84, Math.PI / 6); g.strokeStyle = W(a); g.lineWidth = R * w; g.stroke(); } hexPath(R * 0.8, Math.PI / 6); g.fillStyle = W(0.1); g.fill(); });
  // The exhaust of something very fast: bright diamonds, smaller and fainter to the left.
  cell(CELL.diamonds, (R) => { let x = R * 0.8; for (let i = 0; i < 6; i++) { const w = R * 0.24 * Math.pow(0.88, i), h = R * 0.23 * Math.pow(0.8, i), a = Math.pow(0.76, i); for (const [k, q] of [[1.35, 0.25], [1, 0.6], [0.5, 1]] as const) { g.fillStyle = W(a * q); g.beginPath(); g.moveTo(x + w * k, 0); g.lineTo(x, -h * k); g.lineTo(x - w * k, 0); g.lineTo(x, h * k); g.fill(); } x -= w * 1.5; } });
  // A crystal lying along +x: a six-sided stem seen as three facets, and its point.
  cell(CELL.prism, (R) => { const face = (y0: number, y1: number, tip: number, a: number) => { g.fillStyle = W(a); g.beginPath(); g.moveTo(-R * 0.92, y0 * 0.6); g.lineTo(R * 0.45, y0); g.lineTo(R * 0.95, tip); g.lineTo(R * 0.45, y1); g.lineTo(-R * 0.92, y1 * 0.6); g.fill(); }; face(-R * 0.21, -R * 0.07, 0, 0.95); face(-R * 0.07, R * 0.1, 0, 0.34); face(R * 0.1, R * 0.21, 0, 0.62); g.strokeStyle = W(1); g.lineWidth = R * 0.018; g.beginPath(); g.moveTo(-R * 0.92, -R * 0.042); g.lineTo(R * 0.45, -R * 0.07); g.lineTo(R * 0.95, 0); g.lineTo(R * 0.45, R * 0.1); g.stroke(); });
  // A curved piece of a broken pot: a thick lip, and a ragged lower edge.
  cell(CELL.sherd, (R) => { g.beginPath(); g.arc(0, R * 0.62, R * 1.25, -2.25, -0.95); g.lineTo(R * 0.5, R * 0.3); g.lineTo(R * 0.22, R * 0.1); g.lineTo(-R * 0.08, R * 0.52); g.lineTo(-R * 0.34, R * 0.16); g.closePath(); g.fillStyle = W(0.62); g.fill(); g.strokeStyle = W(1); g.lineWidth = R * 0.09; g.beginPath(); g.arc(0, R * 0.62, R * 1.22, -2.23, -0.97); g.stroke(); });
  cell(CELL.twinkle, (R) => { radial(R * 0.24, soft); g.fillStyle = W(1); g.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, L = R * (i % 2 ? 0.92 : 0.62), b = a + Math.PI / 4; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * L, Math.sin(a) * L); g.lineTo(Math.cos(b) * R * 0.09, Math.sin(b) * R * 0.09); } g.fill(); });
  // The front of a pressure wave, moving to +x: a hard leading edge, the air thinning out behind it.
  cell(CELL.ripple, (R) => { for (let i = 0; i < 16; i++) { const q = i / 15, x = -R * (0.62 + 0.4 * q), a = 0.95 - 0.32 * q; g.strokeStyle = W(i ? 0.1 * (1 - q) * (1 - q) : 0.9); g.lineWidth = R * (i ? 0.06 : low ? 0.045 : 0.026); g.beginPath(); g.ellipse(x, 0, R * 1.5, R * 1.1, 0, -a, a); g.stroke(); } });
  // A taut strand from end to end, and the lay of the wire along it.
  cell(CELL.strand, (R) => { for (const [w, a] of [[0.1, 0.1], [0.018, 1]] as const) { const gr = g.createLinearGradient(-R, 0, R, 0); gr.addColorStop(0, W(0)); gr.addColorStop(0.12, W(a)); gr.addColorStop(0.88, W(a)); gr.addColorStop(1, W(0)); g.fillStyle = gr; g.fillRect(-R, -R * w, 2 * R, 2 * R * w); } g.strokeStyle = W(0.7); g.lineWidth = R * 0.014; for (let x = -0.8; x < 0.8; x += 0.1) { g.beginPath(); g.moveTo(R * x, R * 0.045); g.lineTo(R * (x + 0.05), -R * 0.045); g.stroke(); } });
  // The ground giving way along +x: straight runs, sudden corners, slabs shoved aside.
  cell(CELL.fault, (R) => { g.lineJoin = 'miter'; g.lineCap = 'butt'; const run = (x: number, y: number, dir: number, len: number, w: number, deep: number) => { const n = deep ? 3 : 7; for (let i = 0; i < n; i++) { const a = dir + (i % 2 ? 1 : -1) * (0.3 + 0.35 * r()), L = (len / n) * (0.8 + 0.4 * r()), nx = x + Math.cos(a) * L, ny = y + Math.sin(a) * L, q = w * (1 - (i / n) * 0.8); g.fillStyle = W(1 - 0.4 * (i / n)); g.beginPath(); g.moveTo(x, y - q); g.lineTo(nx, ny - q * 0.7); g.lineTo(nx, ny + q * 0.7); g.lineTo(x, y + q); g.fill(); if (!deep && i > 0) run(nx, ny, dir + (i % 2 ? 1 : -1) * (0.75 + 0.3 * r()), len * 0.3, q * 0.6, 1); x = nx; y = ny; } }; radial(R * 0.3, [[0, 0.5], [1, 0]], -R * 0.75, 0); run(-R * 0.94, 0, 0, R * 1.95, R * 0.062, 0); });
  // Hot air: strands that waver as they climb.
  cell(CELL.heat, (R) => { for (let i = 0; i < 9; i++) { const x0 = (i / 8 - 0.5) * 1.3 * R, p = r() * 6.28, h = 0.6 + 0.4 * r(); for (let k = 0; k < 26; k++) { const u = k / 25, y = R * (0.92 - 1.84 * u * h); radial(R * (0.05 + 0.03 * Math.sin(u * 9 + p)), [[0, 0.32 * Math.sin(u * Math.PI)], [1, 0]], x0 * (1 - 0.35 * u) + Math.sin(u * 8 + p) * R * 0.09, y); } } });

  const t = bin.add(new THREE.CanvasTexture(c));
  t.anisotropy = 4;
  return t;
}

/** How a kind of particle looks and moves. Define these once (module constants), never per frame. */
export interface Style {
  cell: number;
  size: number;
  /** Size at the end of its life as a factor. */
  grow?: number;
  life: number;
  speed?: number;
  /** Fan around the direction, in radians (default: all round). */
  spread?: number;
  up?: number;
  grav?: number;
  drag?: number;
  alpha?: number;
  /** Speed towards / away from the camera. */
  vz?: number;
  /** Stretch along the flight path: metres of length per m/s. */
  streak?: number;
  spin?: number;
  /** Random start offset. */
  jitter?: number;
  /** Lies on the floor. */
  flat?: boolean;
  /** Colour multiplier (above 1 glows). */
  hot?: number;
  /** Stops at the floor. */
  floor?: boolean;
  /** Not random in size, life or angle: one flash, ring or decal. */
  exact?: boolean;
  /** Turned to the direction it is emitted in, and this wide across it (1 = as drawn). */
  aim?: number;
  /** Fade curve: 1 = straight, 2 = quick, 0.4 = holds then goes. */
  fade?: number;
}

const F = 22; // floats per particle
const O = 12; // floats per drawn sprite

const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iBox; attribute vec4 iCol; attribute float iCell;
varying vec2 vUv; varying vec4 vC;
void main() {
  float c = cos(iBox.z), s = sin(iBox.z);
  vec2 q = position.xy * iBox.xy;
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (iBox.w > 0.5) gl_Position = projectionMatrix * viewMatrix * vec4(iPos.x + q.x, iPos.y, iPos.z - q.y, 1.0);
  else { vec4 mv = viewMatrix * vec4(iPos, 1.0); mv.xy += q; gl_Position = projectionMatrix * mv; }
  vec2 cell = vec2(mod(iCell, 4.0), ${ROWS - 1}.0 - floor(iCell / 4.0 + 0.01));
  vUv = (cell + 0.012 + uv * 0.976) * vec2(0.25, ${(1 / ROWS).toFixed(4)});
  vC = iCol;
}`;
const FRAG = /* glsl */ `
uniform sampler2D map; varying vec2 vUv; varying vec4 vC;
void main() {
  float a = texture2D(map, vUv).a * vC.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vC.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SpriteSheet {
  readonly map: THREE.Texture;
  constructor(bin: Bin, low: boolean) { this.map = sheet(bin, low); }
}

export class Sprites {
  readonly mesh: THREE.Mesh;
  private d: Float32Array;
  private out: Float32Array;
  private n = 0;
  private drawn = 0;
  private geo: THREE.InstancedBufferGeometry;
  private buf: THREE.InstancedInterleavedBuffer;

  constructor(bin: Bin, sheet: SpriteSheet, readonly cap: number, private extra: number, additive: boolean, order: number, offset = false) {
    this.d = new Float32Array(cap * F);
    this.out = new Float32Array((cap + extra) * O);
    const g = this.geo = bin.add(new THREE.InstancedBufferGeometry());
    const quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    this.buf = new THREE.InstancedInterleavedBuffer(this.out, O);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.buf, 3, 0));
    g.setAttribute('iBox', new THREE.InterleavedBufferAttribute(this.buf, 4, 3));
    g.setAttribute('iCol', new THREE.InterleavedBufferAttribute(this.buf, 4, 7));
    g.setAttribute('iCell', new THREE.InterleavedBufferAttribute(this.buf, 1, 11));
    g.instanceCount = 0;
    const mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { map: { value: sheet.map } }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      polygonOffset: offset, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  /** `dir` is an angle in radians (0 = right, π/2 = up). `k` scales size and speed. */
  emit(st: Style, x: number, y: number, z: number, count: number, col: THREE.Color, dir = Math.PI / 2, k = 1) {
    const d = this.d, spread = st.spread ?? Math.PI * 2, jit = (st.jitter ?? 0) * k, hot = st.hot ?? 1, exact = !!st.exact;
    for (let c = 0; c < count; c++) {
      let i = this.n;
      if (i >= this.cap) i = Math.floor(Math.random() * this.cap); else this.n++;
      const o = i * F;
      const a = dir + (exact ? 0 : (Math.random() - 0.5) * spread);
      const v = (st.speed ?? 0) * k * (exact ? 1 : 0.3 + Math.random() * 0.7);
      d[o] = x + (Math.random() - 0.5) * 2 * jit;
      d[o + 1] = y + (Math.random() - 0.5) * 2 * jit;
      d[o + 2] = z + (st.flat ? 0 : (Math.random() - 0.5) * jit);
      d[o + 3] = Math.cos(a) * v;
      d[o + 4] = Math.sin(a) * v + (st.up ?? 0);
      d[o + 5] = (Math.random() - 0.5) * 2 * (st.vz ?? 0) * k;
      const life = st.life * (exact ? 1 : 0.6 + Math.random() * 0.7);
      d[o + 6] = life; d[o + 7] = life;
      const s = st.size * k * (exact ? 1 : 0.6 + Math.random() * 0.8);
      d[o + 8] = s; d[o + 9] = s * (st.grow ?? 1);
      d[o + 10] = st.aim ? dir : Math.random() * 6.283;
      d[o + 11] = (Math.random() - 0.5) * 2 * (st.spin ?? 0);
      d[o + 12] = col.r * hot; d[o + 13] = col.g * hot; d[o + 14] = col.b * hot;
      d[o + 15] = st.alpha ?? 1;
      d[o + 16] = st.grav ?? 0;
      d[o + 17] = st.drag ?? 1;
      d[o + 18] = st.cell + (st.flat ? 100 : 0) + (st.floor ? 1000 : 0);
      d[o + 19] = st.streak ?? 0;
      d[o + 20] = st.fade ?? 1;
      d[o + 21] = st.aim ?? 1;
    }
  }

  /** Move the particles and start this frame's list. */
  begin(dt: number) {
    const d = this.d, q = this.out;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      let o = i * F;
      d[o + 6] -= dt;
      while (d[o + 6] <= 0) {
        this.n--;
        if (i >= this.n) break;
        d.copyWithin(o, this.n * F, (this.n + 1) * F);
        d[o + 6] -= dt;
      }
      if (i >= this.n) break;
      o = i * F;
      const k = d[o + 6] / d[o + 7], dr = Math.exp(-d[o + 17] * dt);
      d[o + 3] *= dr; d[o + 4] = d[o + 4] * dr + d[o + 16] * dt; d[o + 5] *= dr;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      d[o + 10] += d[o + 11] * dt;
      let code = d[o + 18];
      if (code >= 1000) { code -= 1000; if (d[o + 1] < 0.02) { d[o + 1] = 0.02; d[o + 4] *= -0.35; d[o + 3] *= 0.7; } }
      const flat = code >= 100;
      if (flat) code -= 100;
      const s = d[o + 9] + (d[o + 8] - d[o + 9]) * k;
      let sx = s, sy = s * d[o + 21], rot = d[o + 10];
      if (d[o + 19] > 0) { const sp = Math.hypot(d[o + 3], d[o + 4]); sx = Math.max(s, sp * d[o + 19]); rot = Math.atan2(d[o + 4], d[o + 3]); }
      const fade = d[o + 20];
      const a = d[o + 15] * (fade === 1 ? k : Math.pow(k, fade));
      q[w] = d[o]; q[w + 1] = d[o + 1]; q[w + 2] = d[o + 2];
      q[w + 3] = sx; q[w + 4] = sy; q[w + 5] = rot; q[w + 6] = flat ? 1 : 0;
      q[w + 7] = d[o + 12]; q[w + 8] = d[o + 13]; q[w + 9] = d[o + 14]; q[w + 10] = a;
      q[w + 11] = code;
      w += O;
    }
    this.drawn = w / O;
  }

  /** One sprite for this frame only. */
  put(cell: number, x: number, y: number, z: number, w: number, h: number, rot: number, col: THREE.Color, alpha: number, hot = 1, flat = false) {
    if (alpha <= 0.004 || this.drawn >= this.cap + this.extra) return;
    const q = this.out, o = this.drawn++ * O;
    q[o] = x; q[o + 1] = y; q[o + 2] = z; q[o + 3] = w; q[o + 4] = h; q[o + 5] = rot; q[o + 6] = flat ? 1 : 0;
    q[o + 7] = col.r * hot; q[o + 8] = col.g * hot; q[o + 9] = col.b * hot; q[o + 10] = alpha; q[o + 11] = cell;
  }

  end() {
    this.geo.instanceCount = this.drawn;
    this.mesh.visible = this.drawn > 0;
    if (!this.drawn) return;
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, this.drawn * O);
    this.buf.needsUpdate = true;
  }

  clear() { this.n = 0; }
}
