/**
 * Procedural textures drawn on a canvas at load time (no image downloads).
 * They are greyscale "detail" maps that multiply the vertex colours, so one
 * texture works for every map's palette.
 */
import * as THREE from 'three';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function finish(c: HTMLCanvasElement, renderer: THREE.WebGLRenderer | null, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  t.generateMipmaps = true;
  return t;
}

/** Tileable value noise on a canvas (wraps at the edges). */
function noiseLayer(g: CanvasRenderingContext2D, size: number, cells: number, alpha: number, r: () => number) {
  const grid: number[] = [];
  for (let i = 0; i < cells * cells; i++) grid.push(r());
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const cs = size / cells;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x / cs, gy = y / cs;
      const x0 = Math.floor(gx), y0 = Math.floor(gy);
      const fx = gx - x0, fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const v = (ix: number, iy: number) => grid[((iy % cells) * cells) + (ix % cells)];
      const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
      const bot = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
      const n = (top + (bot - top) * sy - 0.5) * 2 * alpha * 255;
      const k = (y * size + x) * 4;
      d[k] += n; d[k + 1] += n; d[k + 2] += n;
    }
  }
  g.putImageData(img, 0, 0);
}

let asphalt: THREE.Texture | null = null;
/** Asphalt: fine speckle, darker tyre lanes and a few patches. ~4 m per tile. */
export function asphaltTexture(renderer: THREE.WebGLRenderer | null): THREE.Texture {
  if (asphalt) return asphalt;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = 'rgb(222,222,222)';
  g.fillRect(0, 0, S, S);
  const r = rng(7);
  noiseLayer(g, S, 4, 0.06, r);
  noiseLayer(g, S, 16, 0.05, r);
  // Speckle (aggregate stones).
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 46 + (r() < 0.04 ? 40 : 0) - (r() < 0.04 ? 40 : 0);
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  asphalt = finish(c, renderer);
  return asphalt;
}

let ground: THREE.Texture | null = null;
/** Ground detail: soft blotches + grain, multiplies the terrain colours. ~12 m per tile. */
export function groundTexture(renderer: THREE.WebGLRenderer | null): THREE.Texture {
  if (ground) return ground;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = 'rgb(225,225,225)';
  g.fillRect(0, 0, S, S);
  const r = rng(99);
  noiseLayer(g, S, 4, 0.1, r);
  noiseLayer(g, S, 8, 0.08, r);
  noiseLayer(g, S, 32, 0.07, r);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  ground = finish(c, renderer);
  return ground;
}

let windows: THREE.Texture | null = null;
/** Building facade: grid of lit/unlit windows (white = lit). Used as emissive map at night. */
export function windowTexture(renderer: THREE.WebGLRenderer | null): THREE.Texture {
  if (windows) return windows;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const r = rng(3);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 8; x++) {
      const lit = r();
      if (lit < 0.45) continue;
      const v = 120 + Math.floor(r() * 135);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x * 16 + 3, y * 8 + 2, 10, 4);
    }
  }
  // Always-white corner: solid glow parts (roof outlines, bulbs) sample it.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 16, 16);
  windows = finish(c, renderer);
  return windows;
}
