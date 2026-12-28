/**
 * Pictures worked out pixel by pixel: the photographed surfaces packed for the
 * stages, the cloth all costumes are worn with, and the painted ones (concrete,
 * steel, brick, the fronts of buildings). None of this needs the page: it runs
 * in a worker (paintWorker.ts), so that nothing stands still meanwhile.
 */
import { rng } from './rng';

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** An empty square canvas that will be read back. */
export type Sheet = (size: number) => Pen;
/** Mean colours are taken out (a surface's paint says how light it is); this is where they are put. */
export const MEAN = 0.3;
/** Pixels of the painted pictures, and windows across a front. */
export const SURF = 512, FRONT = 512, CELLS = 8, CLOTH = 256;

export type Task = { what: 'photo'; name: string; size: number; /** Where the three pictures are. */ urls: string[] } | { what: 'cloth' | 'surface' | 'fronts' };
export type Done = Uint8Array<ArrayBuffer>[];

export const sheet: Sheet = (size) => {
  const o = { willReadFrequently: true };
  if (typeof OffscreenCanvas !== 'undefined') { const g = new OffscreenCanvas(size, size).getContext('2d', o); if (g) return g; }
  const c = document.createElement('canvas'); c.width = c.height = size;
  return c.getContext('2d', o) as CanvasRenderingContext2D;
};

export async function paint(t: Task): Promise<Done> {
  if (t.what === 'cloth') return [clothPicture()];
  if (t.what === 'surface') return [new Uint8Array(surfacePicture(sheet).buffer as ArrayBuffer)];
  if (t.what === 'fronts') return [frontPictures(sheet)];
  if (t.what !== 'photo') throw new Error('no such picture');
  const [d, o, m] = await Promise.all(t.urls.map(async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`${u}: ${r.status}`);
    return createImageBitmap(await r.blob());
  }));
  const g = sheet(t.size), read = (p: ImageBitmap) => { g.drawImage(p, 0, 0, t.size, t.size); p.close(); return g.getImageData(0, 0, t.size, t.size).data; };
  const p = pack(t.name, t.size, read(d), read(o), read(m));
  return [p.a, p.b];
}

// ---------------------------------------------------------------- photographed surfaces

export interface Pair { a: Uint8Array<ArrayBuffer>; b: Uint8Array<ArrayBuffer> }
const LIN = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const gamma = new Uint8Array(4097).map((_, i) => { const v = i / 4096; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });

/** a: colour (mean taken out), ambient occlusion. b: bumps x and y, roughness, metalness. Rows are turned round: v goes up. */
export function pack(name: string, size: number, d: Uint8ClampedArray, o: Uint8ClampedArray, m: Uint8ClampedArray): Pair {
  const out: Pair = { a: new Uint8Array(size * size * 4), b: new Uint8Array(size * size * 4) }, at = 0;
  const n = size * size;
  // Green paint becomes grey, so that it can be painted any colour; plaster and rust under it keep theirs.
  const paint = name === 'painted_concrete' || name === 'factory_wall', cool = name === 'metal_plate' || name === 'worn_asphalt' || name === 'dirty_carpet';
  let sum = 0;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let r = LIN[d[i * 4]], g = LIN[d[i * 4 + 1]], b = LIN[d[i * 4 + 2]];
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (paint) { const k = Math.min(1, Math.max(0, (g - Math.max(r, b)) / (l + 0.01) * 6)), q = l * 1.05; r += (q - r) * k; g += (q - g) * k; b += (q - b) * k; }
    if (cool) { r += (l - r) * 0.75; g += (l - g) * 0.75; b += (l - b) * 0.75; }
    c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; sum += l;
  }
  const k = MEAN / Math.max(1e-4, sum / n) * 4096;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, q = (at + (size - 1 - y) * size + x) * 4;
    out.a[q] = gamma[Math.min(4096, c[i * 3] * k) | 0]; out.a[q + 1] = gamma[Math.min(4096, c[i * 3 + 1] * k) | 0]; out.a[q + 2] = gamma[Math.min(4096, c[i * 3 + 2] * k) | 0]; out.a[q + 3] = m[i * 4];
    out.b[q] = o[i * 4]; out.b[q + 1] = o[i * 4 + 1]; out.b[q + 2] = m[i * 4 + 1]; out.b[q + 3] = m[i * 4 + 2];
  }
  return out;
}

// ---------------------------------------------------------------- cloth and wear

/** It tiles. Red = creases (height), green = fine grain, blue = stains and wear, alpha = scratches. */
export function clothPicture(): Uint8Array<ArrayBuffer> {
  const n = CLOTH, d = new Uint8Array(n * n * 4);
  const h = (x: number, y: number, s: number) => { let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); v = Math.imul(v ^ (v >>> 13), 1103515245); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
  const noise = (u: number, v: number, fx: number, fy: number, s: number) => { const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), w = (k: number, m: number) => ((k % m) + m) % m, X = w(i, fx), Y = w(j, fy), X1 = w(i + 1, fx), Y1 = w(j + 1, fy); return (h(X, Y, s) * (1 - p) + h(X1, Y, s) * p) * (1 - q) + (h(X, Y1, s) * (1 - p) + h(X1, Y1, s) * p) * q; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, w1 = noise(u, v, 3, 3, 1) - 0.5, w2 = noise(u, v, 4, 4, 2) - 0.5, U = u + w1 * 0.16, V = v + w2 * 0.16;
    const f = (a: number) => 1 - Math.abs(a * 2 - 1), c = Math.pow(f(noise(U, V, 3, 7, 3)), 1.6) * 0.55 + Math.pow(f(noise(U, V, 6, 13, 4)), 1.8) * 0.3 + noise(u, v, 9, 9, 5) * 0.15;
    const g = noise(u, v, 64, 64, 6) * 0.5 + noise(u, v, 128, 128, 7) * 0.5, st = noise(u, v, 4, 4, 8) * 0.45 + noise(U, V, 9, 9, 9) * 0.3 + noise(u, v, 26, 26, 10) * 0.25;
    const sc = Math.pow(f(noise(U * 1, V, 5, 48, 11)), 26) * noise(u, v, 11, 5, 12) + Math.pow(f(noise(u, V, 44, 5, 13)), 30) * noise(u, v, 5, 12, 14);
    const o = (y * n + x) * 4; d[o] = 255 * c; d[o + 1] = 255 * g; d[o + 2] = 255 * st; d[o + 3] = 255 * Math.min(1, sc * 1.3);
  }
  return d;
}

// ---------------------------------------------------------------- painted surfaces

/** R = concrete, G = metal panels, B = brick, each centred on mid grey. 512 px = 4 m. */
export function surfacePicture(sheet: Sheet): Uint8ClampedArray {
  const S = SURF, r = rng(5);
  const layer = (draw: (g: Pen, w: number, h: number) => void) => { const g = sheet(S); g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S); draw(g, S, S); return g.getImageData(0, 0, S, S).data; };
  // Blotches that wrap around the edges, so the picture tiles.
  const blot = (g: Pen, n: number, R0: number, R1: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, R = R0 + r() * (R1 - R0), v = r() < 0.5 ? 0 : 255;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        if (x + dx + R < 0 || x + dx - R > S || y + dy + R < 0 || y + dy - R > S) continue;
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, R);
        gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr; g.fillRect(x + dx - R, y + dy - R, 2 * R, 2 * R);
      }
    }
  };
  const speck = (g: Pen, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); } };
  const a = layer((g) => {
    blot(g, 60, 30, 130, 0.16); blot(g, 120, 6, 30, 0.12); speck(g, 9000, 0.3);
    g.strokeStyle = 'rgba(0,0,0,.55)';
    for (let i = 0; i < 9; i++) { let x = r() * S, y = r() * S, t = r() * 6.28; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { t += (r() - 0.5) * 0.9; x += Math.cos(t) * 11; y += Math.sin(t) * 11; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, h = 40 + r() * 120; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 7, h); }
  });
  const b = layer((g) => {
    blot(g, 40, 30, 110, 0.12); speck(g, 4000, 0.16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const q = S / 4, v = (r() - 0.5) * 0.24; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * q, y * q, q, q);
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x * q, y * q, q, 3); g.fillRect(x * q, y * q, 3, q);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x * q + 3, y * q + 3, q - 3, 2); g.fillRect(x * q + 3, y * q + 3, 2, q - 3);
      for (const [u, w] of [[12, 12], [q - 12, 12], [12, q - 12], [q - 12, q - 12]]) { g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(x * q + u, y * q + w, 4, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x * q + u - 1, y * q + w - 1, 2, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + r() * 0.2})`; g.lineWidth = 1; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 70, y + (r() - 0.5) * 70); g.stroke(); }
  });
  const c = layer((g) => {
    const rows = 24, bh = S / rows, bw = S / 8;
    for (let y = 0; y < rows; y++) for (let x = -1; x < 9; x++) { const v = (r() - 0.45) * 0.55; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, bw, bh); }
    g.fillStyle = 'rgba(0,0,0,.6)';
    for (let y = 0; y < rows; y++) { g.fillRect(0, y * bh, S, 2.5); for (let x = 0; x < 9; x++) g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, 2.5, bh); }
    blot(g, 40, 30, 120, 0.2); speck(g, 5000, 0.2);
  });
  const out = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) { out[i * 4] = a[i * 4]; out[i * 4 + 1] = b[i * 4]; out[i * 4 + 2] = c[i * 4]; out[i * 4 + 3] = 255; }
  return out;
}

/** One layer per facing, 8 × 8 windows each. Red = the wall's shade, green = what a lit window shows, blue = glass. */
export function frontPictures(sheet: Sheet): Uint8Array<ArrayBuffer> {
  const S = FRONT, q = S / CELLS, data = new Uint8Array(S * S * 4 * 6), r = rng(91);
  const g = sheet(S);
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
