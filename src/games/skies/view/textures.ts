/**
 * Procedural Canvas textures for Kindred Skies (zero network overhead).
 * Greyscale detail maps multiply cleanly with per-face vertex colours so one
 * set of textures works across both bright sunlit Chapter 1 and twilight Chapter 2.
 */
import * as THREE from 'three';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function finish(c: HTMLCanvasElement, renderer: THREE.WebGLRenderer | null, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  t.generateMipmaps = true;
  return t;
}

function addTileNoise(g: CanvasRenderingContext2D, size: number, cells: number, amp: number, r: () => number) {
  const grid = Array.from({ length: cells * cells }, () => r());
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const cs = size / cells;
  const v = (ix: number, iy: number) => grid[((iy % cells) * cells) + (ix % cells)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x / cs, gy = y / cs;
      const x0 = Math.floor(gx), y0 = Math.floor(gy);
      const fx = gx - x0, fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
      const bot = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
      const n = (top + (bot - top) * sy - 0.5) * 2 * amp * 255;
      const k = (y * size + x) * 4;
      d[k] += n; d[k + 1] += n; d[k + 2] += n;
    }
  }
  g.putImageData(img, 0, 0);
}

export interface SkiesTextures {
  grassMap: THREE.Texture;
  grassBump: THREE.Texture;
  stoneMap: THREE.Texture;
  stoneBump: THREE.Texture;
  woodMap: THREE.Texture;
  woodBump: THREE.Texture;
  brassMap: THREE.Texture;
  brassBump: THREE.Texture;
  metalMap: THREE.Texture;
  crackMap: THREE.Texture;
  crackGlow: THREE.Texture;
  paperMap: THREE.Texture;
  frostMap: THREE.Texture;
  runeRing: THREE.Texture;
  softGlow: THREE.Texture;
}

let cached: SkiesTextures | null = null;

export function getSkiesTextures(renderer: THREE.WebGLRenderer | null): SkiesTextures {
  if (cached) return cached;
  const S = 256;

  // 1. Grass meadow: dappled turf + blade strokes + clover dots
  const [gc, gg] = makeCanvas(S);
  const gr = rng(11);
  gg.fillStyle = 'rgb(225,225,225)';
  gg.fillRect(0, 0, S, S);
  addTileNoise(gg, S, 6, 0.08, gr);
  addTileNoise(gg, S, 18, 0.06, gr);
  for (let i = 0; i < 420; i++) {
    const x = gr() * S, y = gr() * S, len = 5 + gr() * 9;
    gg.strokeStyle = gr() < 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(130,150,120,0.22)';
    gg.lineWidth = 1.5;
    gg.beginPath();
    gg.moveTo(x, y);
    gg.lineTo(x + (gr() - 0.5) * 4, y - len);
    gg.stroke();
  }
  // Tiny clover/petal speckles
  for (let i = 0; i < 70; i++) {
    gg.fillStyle = gr() < 0.7 ? 'rgba(255,255,255,0.35)' : 'rgba(180,220,170,0.35)';
    gg.beginPath();
    gg.arc(gr() * S, gr() * S, 1.5 + gr() * 2, 0, Math.PI * 2);
    gg.fill();
  }
  const grassMap = finish(gc, renderer, true);

  // 2. Carved sky-stone masonry (running bond blocks + mortar seams + speckle)
  const [sc, sg] = makeCanvas(S);
  const [sbc, sbg] = makeCanvas(S);
  const sr = rng(23);
  sg.fillStyle = 'rgb(228,228,228)';
  sg.fillRect(0, 0, S, S);
  sbg.fillStyle = 'rgb(210,210,210)';
  sbg.fillRect(0, 0, S, S);
  addTileNoise(sg, S, 8, 0.07, sr);
  addTileNoise(sg, S, 24, 0.05, sr);
  const rows = 4, cols = 4;
  const bh = S / rows, bw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * bw + off, by = r * bh;
      const shade = 200 + Math.floor(sr() * 45);
      sg.fillStyle = `rgba(${shade},${shade},${shade},0.45)`;
      sg.fillRect(bx + 3, by + 3, bw - 6, bh - 6);
      // Highlight top/left bevel, dark mortar edge
      sg.strokeStyle = 'rgba(70,75,90,0.55)';
      sg.lineWidth = 4;
      sg.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
      sg.strokeStyle = 'rgba(255,255,255,0.35)';
      sg.lineWidth = 2;
      sg.beginPath();
      sg.moveTo(bx + 4, by + bh - 4);
      sg.lineTo(bx + 4, by + 4);
      sg.lineTo(bx + bw - 4, by + 4);
      sg.stroke();

      sbg.fillStyle = 'rgb(220,220,220)';
      sbg.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
      sbg.strokeStyle = 'rgb(70,70,70)';
      sbg.lineWidth = 5;
      sbg.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
    }
  }
  const stoneMap = finish(sc, renderer, true);
  const stoneBump = finish(sbc, renderer, false);

  // 3. Warm wood planks + grain + brass nail heads
  const [wc, wg] = makeCanvas(S);
  const [wbc, wbg] = makeCanvas(S);
  const wr = rng(37);
  wg.fillStyle = 'rgb(224,224,224)';
  wg.fillRect(0, 0, S, S);
  wbg.fillStyle = 'rgb(200,200,200)';
  wbg.fillRect(0, 0, S, S);
  const planks = 4, ph = S / planks;
  for (let p = 0; p < planks; p++) {
    const py = p * ph;
    const tone = 205 + Math.floor(wr() * 40);
    wg.fillStyle = `rgb(${tone},${tone},${tone})`;
    wg.fillRect(0, py + 2, S, ph - 4);
    for (let s = 0; s < 18; s++) {
      const sy = py + 4 + wr() * (ph - 8);
      wg.strokeStyle = wr() < 0.5 ? 'rgba(95,70,50,0.22)' : 'rgba(255,255,255,0.16)';
      wg.lineWidth = 1 + wr() * 1.5;
      wg.beginPath();
      wg.moveTo(0, sy);
      wg.bezierCurveTo(S * 0.3, sy + (wr() - 0.5) * 6, S * 0.7, sy + (wr() - 0.5) * 6, S, sy);
      wg.stroke();
    }
    // Plank seam
    wg.fillStyle = 'rgba(65,45,30,0.6)';
    wg.fillRect(0, py, S, 3);
    wbg.fillStyle = 'rgb(60,60,60)';
    wbg.fillRect(0, py, S, 3);
    // Cross joint + nails
    const jx = ((p * 97 + 40) % (S - 40)) + 20;
    wg.fillRect(jx, py, 3, ph);
    wbg.fillRect(jx, py, 3, ph);
    for (const nx of [jx - 10, jx + 12]) {
      for (const ny of [py + 12, py + ph - 12]) {
        wg.fillStyle = 'rgba(60,40,30,0.65)';
        wg.beginPath(); wg.arc(nx, ny, 3, 0, Math.PI * 2); wg.fill();
        wbg.fillStyle = 'rgb(255,255,255)';
        wbg.beginPath(); wbg.arc(nx, ny, 3.2, 0, Math.PI * 2); wbg.fill();
      }
    }
  }
  const woodMap = finish(wc, renderer, true);
  const woodBump = finish(wbc, renderer, false);

  // 4. Brushed & riveted brass
  const [bc, bg] = makeCanvas(S);
  const [bbc, bbg] = makeCanvas(S);
  const br = rng(51);
  bg.fillStyle = 'rgb(232,232,232)';
  bg.fillRect(0, 0, S, S);
  bbg.fillStyle = 'rgb(190,190,190)';
  bbg.fillRect(0, 0, S, S);
  for (let i = 0; i < 240; i++) {
    const y = br() * S;
    bg.strokeStyle = br() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(120,100,80,0.1)';
    bg.lineWidth = 1;
    bg.beginPath(); bg.moveTo(0, y); bg.lineTo(S, y); bg.stroke();
  }
  // Panel border & corner rivets
  for (let qy = 0; qy < 2; qy++) for (let qx = 0; qx < 2; qx++) {
    const px = qx * 128, py = qy * 128;
    bg.strokeStyle = 'rgba(70,55,40,0.45)';
    bg.lineWidth = 3;
    bg.strokeRect(px + 2, py + 2, 124, 124);
    bbg.strokeStyle = 'rgb(80,80,80)';
    bbg.lineWidth = 4;
    bbg.strokeRect(px + 2, py + 2, 124, 124);
    for (const [rx, ry] of [[12, 12], [116, 12], [12, 116], [116, 116]]) {
      bg.fillStyle = 'rgba(255,255,255,0.55)';
      bg.beginPath(); bg.arc(px + rx, py + ry, 4, 0, Math.PI * 2); bg.fill();
      bbg.fillStyle = 'rgb(255,255,255)';
      bbg.beginPath(); bbg.arc(px + rx, py + ry, 4.5, 0, Math.PI * 2); bbg.fill();
    }
  }
  const brassMap = finish(bc, renderer, true);
  const brassBump = finish(bbc, renderer, false);

  // 5. Forged dark iron / gate metal
  const [mc, mg] = makeCanvas(S);
  const mr = rng(67);
  mg.fillStyle = 'rgb(218,218,218)';
  mg.fillRect(0, 0, S, S);
  addTileNoise(mg, S, 12, 0.1, mr);
  mg.strokeStyle = 'rgba(50,55,70,0.45)';
  mg.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    mg.beginPath(); mg.moveTo(0, i * 64); mg.lineTo(S, i * 64); mg.stroke();
    mg.beginPath(); mg.moveTo(i * 64, 0); mg.lineTo(i * 64, S); mg.stroke();
  }
  const metalMap = finish(mc, renderer, true);

  // 6. Cracked stone + glowing fissure mask
  const [cc, cg] = makeCanvas(S);
  const [cgc, cgg] = makeCanvas(S);
  const cr = rng(83);
  cg.fillStyle = 'rgb(220,220,220)';
  cg.fillRect(0, 0, S, S);
  addTileNoise(cg, S, 10, 0.1, cr);
  cgg.fillStyle = '#000000';
  cgg.fillRect(0, 0, S, S);
  const drawCrack = (x0: number, y0: number, ang: number, len: number, depth: number) => {
    if (depth > 3 || len < 14) return;
    let x = x0, y = y0;
    const steps = 6;
    cg.beginPath(); cg.moveTo(x, y);
    cgg.beginPath(); cgg.moveTo(x, y);
    for (let i = 0; i < steps; i++) {
      ang += (cr() - 0.5) * 0.65;
      x += Math.cos(ang) * (len / steps);
      y += Math.sin(ang) * (len / steps);
      cg.lineTo(x, y);
      cgg.lineTo(x, y);
      if (cr() < 0.35 && depth < 3) drawCrack(x, y, ang + (cr() < 0.5 ? 0.8 : -0.8), len * 0.58, depth + 1);
    }
    cg.strokeStyle = 'rgba(40,32,26,0.85)';
    cg.lineWidth = Math.max(1.5, 5 - depth * 1.2);
    cg.stroke();
    cgg.strokeStyle = depth === 0 ? '#ffd166' : '#ff9933';
    cgg.lineWidth = Math.max(1, 3.2 - depth * 0.8);
    cgg.stroke();
  };
  for (let i = 0; i < 6; i++) drawCrack(S * 0.5 + (cr() - 0.5) * 70, S * 0.5 + (cr() - 0.5) * 70, cr() * Math.PI * 2, 75, 0);
  const crackMap = finish(cc, renderer, true);
  const crackGlow = finish(cgc, renderer, true);

  // 7. Paper theatre craft texture (subtle cardstock fiber + stitched edge)
  const [pc, pg] = makeCanvas(S);
  const pr = rng(97);
  pg.fillStyle = 'rgb(242,242,242)';
  pg.fillRect(0, 0, S, S);
  addTileNoise(pg, S, 16, 0.04, pr);
  for (let i = 0; i < 400; i++) {
    pg.strokeStyle = pr() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(180,170,190,0.14)';
    pg.lineWidth = 1;
    const x = pr() * S, y = pr() * S, a = pr() * Math.PI * 2;
    pg.beginPath(); pg.moveTo(x, y); pg.lineTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); pg.stroke();
  }
  const paperMap = finish(pc, renderer, true);

  // 8. Frost / crystal lattice texture
  const [fc, fg] = makeCanvas(S);
  const fr = rng(109);
  fg.fillStyle = 'rgb(210,245,255)';
  fg.fillRect(0, 0, S, S);
  for (let i = 0; i < 55; i++) {
    const x = fr() * S, y = fr() * S, r = 10 + fr() * 24;
    fg.strokeStyle = 'rgba(255,255,255,0.55)';
    fg.lineWidth = 1.6;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI + fr() * 0.4;
      fg.beginPath();
      fg.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
      fg.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      fg.stroke();
    }
  }
  const frostMap = finish(fc, renderer, true);

  // 9. Glowing rune ring decal (for plates, launch pads, vents)
  const [rc, rg] = makeCanvas(256);
  rg.clearRect(0, 0, 256, 256);
  rg.strokeStyle = '#ffffff';
  rg.lineWidth = 6;
  rg.beginPath(); rg.arc(128, 128, 114, 0, Math.PI * 2); rg.stroke();
  rg.lineWidth = 3;
  rg.beginPath(); rg.arc(128, 128, 92, 0, Math.PI * 2); rg.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    rg.beginPath();
    rg.moveTo(128 + Math.cos(a) * 94, 128 + Math.sin(a) * 94);
    rg.lineTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
    rg.stroke();
  }
  const runeRing = finish(rc, renderer, true, false);

  // 10. Soft radial glow sprite for particles & landing aura
  const [sc2, sg2] = makeCanvas(128);
  const grad = sg2.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  sg2.fillStyle = grad;
  sg2.fillRect(0, 0, 128, 128);
  const softGlow = finish(sc2, renderer, true, false);

  cached = {
    grassMap, grassBump: grassMap,
    stoneMap, stoneBump,
    woodMap, woodBump,
    brassMap, brassBump,
    metalMap,
    crackMap, crackGlow,
    paperMap,
    frostMap,
    runeRing,
    softGlow,
  };
  return cached;
}
