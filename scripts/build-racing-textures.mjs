/**
 * Generates the racing textures into public/racing/tex/ (all drawn by this
 * script, except bark, sand and dry grass which are re-encoded CC0 photos from
 * Poly Haven, see CREDITS.md).
 *
 * `*_c.webp` = colour (foliage: with alpha), `*_n.webp` = R,G normal, B roughness.
 *
 * Run: node scripts/build-racing-textures.mjs [name…]
 */
import sharp from 'sharp';
import { existsSync, mkdirSync, statSync } from 'node:fs';

const OUT = 'public/racing/tex';
const SRC = 'public/assets/racing/textures';
mkdirSync(OUT, { recursive: true });

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Tiling value noise. */
function tileNoise(size, cells, seed) {
  const r = rng(seed), g = Float32Array.from({ length: cells * cells }, r), out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const gx = (x / size) * cells, gy = (y / size) * cells, i = Math.floor(gx), j = Math.floor(gy);
    let u = gx - i, v = gy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const at = (a, b) => g[((b + cells) % cells) * cells + ((a + cells) % cells)];
    out[y * size + x] = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  }
  return out;
}
function fbm(size, cells, oct, seed) {
  const out = new Float32Array(size * size);
  let a = 0.5, sum = 0;
  for (let o = 0; o < oct; o++) { const n = tileNoise(size, cells << o, seed + o * 17); for (let i = 0; i < out.length; i++) out[i] += n[i] * a; sum += a; a *= 0.5; }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}
/** Tiling cellular noise: distance to nearest and second nearest stone + stone id. */
function stones(size, cells, seed, jitter = 0.9) {
  const r = rng(seed), px = [], py = [], id = [];
  for (let i = 0; i < cells * cells; i++) { px.push(0.5 + (r() - 0.5) * jitter); py.push(0.5 + (r() - 0.5) * jitter); id.push(r()); }
  const f1 = new Float32Array(size * size), f2 = new Float32Array(size * size), who = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const gx = (x / size) * cells, gy = (y / size) * cells, i = Math.floor(gx), j = Math.floor(gy);
    let a = 9, b = 9, w = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const c = ((j + dj + cells) % cells) * cells + ((i + di + cells) % cells);
      const d = Math.hypot(i + di + px[c] - gx, j + dj + py[c] - gy);
      if (d < a) { b = a; a = d; w = id[c]; } else if (d < b) b = d;
    }
    const k = y * size + x; f1[k] = a; f2[k] = b; who[k] = w;
  }
  return { f1, f2, who };
}
/** Height → packed normal (RG) + roughness (B). */
function packNormal(size, h, strength, rough) {
  const d = Buffer.alloc(size * size * 3);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1), k = y * size + x;
    d[k * 3] = 255 * (dx / l * 0.5 + 0.5); d[k * 3 + 1] = 255 * (-dy / l * 0.5 + 0.5); d[k * 3 + 2] = 255 * clamp(rough(k));
  }
  return d;
}
const report = [];
async function save(name, img, q = 80) {
  const f = `${OUT}/${name}.webp`;
  await img.webp({ quality: q, alphaQuality: 90, effort: 6, smartSubsample: true, ...(q === 100 ? {} : {}) }).toFile(f);
  report.push(`${name} ${(statSync(f).size / 1024).toFixed(0)}K`);
}
const raw = (buf, size, channels) => sharp(buf, { raw: { width: size, height: size, channels } });

// ---------------------------------------------------------------- surfaces

const JOBS = {
  /** Road surface: crushed stone set in bitumen, worn smooth on top. 3 m tile. */
  async asphalt() {
    const N = 1024;
    const big = stones(N, 88, 3), small = stones(N, 190, 5), wear = fbm(N, 4, 4, 9), grain = fbm(N, 256, 2, 21), patch = fbm(N, 2, 3, 77);
    const h = new Float32Array(N * N), c = Buffer.alloc(N * N * 3);
    for (let i = 0; i < N * N; i++) {
      const s1 = smooth(0.02, 0.28, big.f2[i] - big.f1[i]) * (big.who[i] > 0.25 ? 1 : 0), s2 = smooth(0.03, 0.3, small.f2[i] - small.f1[i]);
      h[i] = Math.max(s1 * (0.55 + big.who[i] * 0.45), s2 * 0.45) + grain[i] * 0.15;
      const stone = Math.max(s1, s2 * 0.6);
      // Mostly dark grey stones with a few pale and rusty ones.
      const id = s1 > 0.3 ? big.who[i] : small.who[i];
      let v = 62 + stone * (12 + id * 30) + (id > 0.95 ? 16 : 0) + (wear[i] - 0.5) * 22 + (patch[i] - 0.5) * 16 + (grain[i] - 0.5) * 26;
      const warm = id > 0.86 && id < 0.94 ? 7 : 0;
      c[i * 3] = clamp(v + warm, 0, 255); c[i * 3 + 1] = clamp(v + 0.5, 0, 255); c[i * 3 + 2] = clamp(v + 2 - warm, 0, 255);
    }
    await save('asphalt_c', raw(c, N, 3), 72);
    await save('asphalt_n', raw(packNormal(N, h, 1.5, (i) => 0.82 - h[i] * 0.2 + (wear[i] - 0.5) * 0.2), N, 3), 70);
  },
  /** Lawn/meadow seen from above: thousands of overlapping blades. 2.5 m tile. */
  async grass() {
    const N = 1024, r = rng(11);
    const blades = [];
    const draw = (n, len, w, l0, l1) => {
      for (let i = 0; i < n; i++) {
        const x = r() * N, y = r() * N, a = r() * 6.283, L = len * (0.6 + r() * 0.8), b = a + (r() - 0.5) * 1.1;
        const dry = r() < 0.16, light = l0 + r() * (l1 - l0);
        const col = dry ? `hsl(${46 + r() * 12},${28 + r() * 18}%,${light + 9}%)` : `hsl(${76 + r() * 26},${30 + r() * 20}%,${light}%)`;
        const p = `q${(Math.cos(a) * L * 0.5).toFixed(1)} ${(Math.sin(a) * L * 0.5).toFixed(1)} ${((Math.cos(a) + Math.cos(b)) * L * 0.5).toFixed(1)} ${((Math.sin(a) + Math.sin(b)) * L * 0.5).toFixed(1)}`;
        // Wrap around the edges so the tile is seamless.
        for (const ox of x < 60 ? [0, N] : x > N - 60 ? [0, -N] : [0]) for (const oy of y < 60 ? [0, N] : y > N - 60 ? [0, -N] : [0])
          blades.push(`<path d="M${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}${p}" stroke="${col}" stroke-width="${(w * (0.7 + r() * 0.6)).toFixed(1)}"/>`);
      }
    };
    draw(9000, 34, 4, 9, 15); draw(9000, 32, 3.2, 14, 23); draw(7000, 28, 2.6, 21, 33);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><rect width="100%" height="100%" fill="#1c1a10"/><g fill="none" stroke-linecap="round">${blades.join('')}</g></svg>`;
    const png = await sharp(Buffer.from(svg), { unlimited: true }).removeAlpha().png().toBuffer();
    await save('grass_c', sharp(png), 68);
    const { data } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
    const h = Float32Array.from({ length: N * N }, (_, i) => data[i * (data.length / (N * N))] / 255);
    await save('grass_n', raw(packNormal(N, h, 2.6, (i) => 0.93 - h[i] * 0.3), N, 3), 62);
  },
  /** Wind-packed snow: soft drifts, crisp sparkle grain. */
  async snow() {
    const N = 1024, a = fbm(N, 5, 5, 31), g = fbm(N, 200, 2, 41), d = fbm(N, 12, 4, 51);
    const h = Float32Array.from(a, (v, i) => v * 3 + d[i] * 0.8 + g[i] * 0.12), c = Buffer.alloc(N * N * 3);
    for (let i = 0; i < N * N; i++) { const v = 224 + (a[i] - 0.5) * 26 + (g[i] - 0.5) * 18; c[i * 3] = clamp(v - 3, 0, 255); c[i * 3 + 1] = clamp(v, 0, 255); c[i * 3 + 2] = clamp(v + 6, 0, 255); }
    await save('snow_c', raw(c, N, 3).resize(512), 70);
    await save('snow_n', raw(packNormal(N, h, 3.2, (i) => 0.62 + g[i] * 0.3), N, 3), 65);
  },
  /** Weathered rock face: ridged noise, broken by a few warped fractures. */
  async rock() {
    const N = 1024, big = stones(N, 4, 61, 1), n = fbm(N, 5, 7, 63), f = fbm(N, 64, 3, 64), s = fbm(N, 3, 5, 65), wx = fbm(N, 4, 5, 66), wy = fbm(N, 4, 5, 67), m = fbm(N, 9, 6, 68);
    const h = new Float32Array(N * N), c = Buffer.alloc(N * N * 3);
    const wrap = (v) => ((Math.round(v) % N) + N) % N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, q = wrap(y + (wy[i] - 0.5) * 420) * N + wrap(x + (wx[i] - 0.5) * 420);
      const crack = smooth(0, 0.05, big.f2[q] - big.f1[q]);
      const ridge = 1 - Math.abs(n[q] * 2 - 1), ridge2 = 1 - Math.abs(m[q] * 2 - 1);
      h[i] = crack * 0.5 + ridge * 1.9 + ridge2 * 0.9 + big.who[q] * 0.35 + f[i] * 0.22;
      const v = 104 + (crack - 1) * 30 + (ridge - 0.75) * 120 + (ridge2 - 0.75) * 60 + (f[i] - 0.5) * 40, warm = (s[i] - 0.5) * 30;
      c[i * 3] = clamp(v + 4 + warm, 0, 255); c[i * 3 + 1] = clamp(v, 0, 255); c[i * 3 + 2] = clamp(v - 5 - warm * 0.6, 0, 255);
    }
    await save('rock_c', raw(c, N, 3), 66);
    await save('rock_n', raw(packNormal(N, h, 5, (i) => 0.8 + (f[i] - 0.5) * 0.3), N, 3), 62);
  },

  // -------------------------------------------------------------- photos (CC0)
  async photos() {
    for (const [src, name, size, tint] of [['bark_brown_01', 'bark', 512, { saturation: 0.62, brightness: 0.86 }], ['coast_sand_01', 'sand', 1024, { saturation: 0.85, brightness: 1.35 }], ['red_sand', 'redsand', 1024, { saturation: 1, brightness: 1.1 }], ['aerial_grass_rock', 'meadow', 1024, { saturation: 0.62, brightness: 0.92, hue: 18 }]]) {
      if (!existsSync(`${SRC}/${src}`)) { console.warn(`skipped ${name}: run npm run fetch:racing-assets first`); continue; }
      await save(`${name}_c`, sharp(`${SRC}/${src}/diff.jpg`).resize(size).modulate(tint), 72);
      const [n, r] = await Promise.all(['nor', 'rough'].map((k) => sharp(`${SRC}/${src}/${k}.jpg`).resize(size).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
      const d = Buffer.alloc(size * size * 3), nc = n.info.channels, rc = r.info.channels;
      for (let i = 0; i < size * size; i++) { d[i * 3] = n.data[i * nc]; d[i * 3 + 1] = n.data[i * nc + 1]; d[i * 3 + 2] = r.data[i * rc]; }
      await save(`${name}_n`, raw(d, size, 3), 64);
    }
  },

  // -------------------------------------------------------------- foliage
  /** A leafy twig cluster of a broad-leaved tree. */
  async leaf() {
    const N = 1024, r = rng(5), back = [], front = [], twigs = [];
    const leaf = (x, y, a, L, light, hue) => {
      const W = L * (0.3 + r() * 0.1), bend = (r() - 0.5) * L * 0.2;
      const col = `hsl(${hue},${38 + r() * 16}%,${light}%)`, dark = `hsl(${hue + 3},${40 + r() * 12}%,${light * 0.68}%)`, rib = `hsl(${hue - 8},34%,${light + 13}%)`;
      const t = `transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((a * 180) / Math.PI).toFixed(1)})"`;
      return `<g ${t}><path d="M0 0C${L * 0.25} ${-W} ${L * 0.72} ${-W * 0.9} ${L} ${bend}L0 0" fill="${col}"/><path d="M0 0C${L * 0.25} ${W} ${L * 0.72} ${W * 0.9} ${L} ${bend}L0 0" fill="${dark}"/><path d="M0 0Q${L * 0.5} ${bend * 0.4} ${L} ${bend}" stroke="${rib}" stroke-width="1.6" fill="none"/></g>`;
    };
    for (let b = 0; b < 15; b++) {
      const a0 = (b / 15) * 6.283 + r() * 0.4, len = 260 + r() * 190;
      let x = N / 2, y = N / 2, a = a0;
      const pts = [[x, y]];
      for (let k = 0; k < 9; k++) { a += (r() - 0.5) * 0.5; x += (Math.cos(a) * len) / 9; y += (Math.sin(a) * len) / 9; pts.push([x, y]); }
      twigs.push(`<path d="M${pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}" stroke="#3a2d1f" stroke-width="5" fill="none"/>`);
      pts.forEach(([px, py], k) => {
        if (!k) return;
        for (let q = 0; q < 5; q++) {
          const depth = r(), light = 11 + depth * 19 + (k / 9) * 5, hue = 82 + r() * 26;
          (depth < 0.5 ? back : front).push([depth, leaf(px + (r() - 0.5) * 46, py + (r() - 0.5) * 46, a0 + (r() - 0.5) * 2.7, 52 + r() * 34, light, hue)]);
        }
      });
    }
    const body = [...back.sort((a, b) => a[0] - b[0]).map((v) => v[1]), ...twigs, ...front.sort((a, b) => a[0] - b[0]).map((v) => v[1])].join('');
    await cutout('leaf', N, N, body, [52, 66, 26], 512);
  },
  /** A conifer branch seen from above, needles all along it. */
  async pine() {
    const N = 1024, r = rng(8), out = [];
    const twig = (x, y, a, len, w, depth) => {
      const steps = Math.ceil(len / 7);
      const nd = [];
      let px = x, py = y, aa = a;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        for (let q = 0; q < 6; q++) {
          const s = q % 2 ? 1 : -1, na = aa + s * (0.55 + r() * 0.55) , L = (34 + r() * 16) * (1 - t * 0.35), light = 9 + r() * 17 + depth * 3;
          nd.push([light, `<path d="M${px.toFixed(1)} ${py.toFixed(1)}q${(Math.cos(na) * L * 0.5).toFixed(1)} ${(Math.sin(na) * L * 0.5).toFixed(1)} ${(Math.cos(na - s * 0.18) * L).toFixed(1)} ${(Math.sin(na - s * 0.18) * L).toFixed(1)}" stroke="hsl(${104 + r() * 34},${24 + r() * 16}%,${light.toFixed(0)}%)" stroke-width="${(3 + r() * 1.5).toFixed(1)}"/>`]);
        }
        px += (Math.cos(aa) * len) / steps; py += (Math.sin(aa) * len) / steps; aa += (r() - 0.5) * 0.06;
      }
      out.push(`<path d="M${x} ${y}L${px.toFixed(1)} ${py.toFixed(1)}" stroke="#35281b" stroke-width="${w}"/>`, ...nd.sort((p, q) => p[0] - q[0]).map((v) => v[1]));
    };
    // Main stem grows from the bottom centre to the top; side twigs alternate.
    for (let k = 0; k < 15; k++) {
      const t = k / 15, y = N - 30 - t * 860, s = k % 2 ? 1 : -1, len = (1 - t) ** 0.75 * 400 + 60;
      twig(N / 2, y, -Math.PI / 2 + s * (0.92 - t * 0.25), len, 6, 0);
    }
    twig(N / 2, N - 10, -Math.PI / 2, 930, 11, 1);
    await cutout('pine', N, N, `<g fill="none" stroke-linecap="round">${out.join('')}</g>`, [30, 42, 26], 512);
  },
  /** Coconut palm frond, base at the bottom. */
  async frond() {
    const W = 512, H = 1024, r = rng(15), out = [];
    // Separate narrow leaflets with air between them, sweeping towards the tip.
    for (const s of [-1, 1]) for (let k = 0; k < 46; k++) {
      const t = k / 46, y = H - 70 - t * 900, L = (Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.17)) ** 0.7) * 300 * (1 - t * 0.3) * (0.86 + r() * 0.2), a = -0.72 - t * 0.5 + (r() - 0.5) * 0.22, light = 13 + r() * 15, hue = 76 + r() * 24;
      if (r() < 0.05) continue; // torn out by the wind
      const dx = Math.min(W / 2 - 8, Math.cos(a) * L) * s, dy = Math.sin(a) * L, w = 5.5 + r() * 3;
      const sag = 18 + r() * 26;
      out.push(`<path d="M${W / 2} ${y}Q${W / 2 + dx * 0.5} ${y + dy * 0.62 - w} ${W / 2 + dx} ${y + dy + sag}Q${W / 2 + dx * 0.48} ${y + dy * 0.5 + w} ${W / 2} ${y + w}Z" fill="hsl(${hue.toFixed(0)},${32 + r() * 16}%,${light.toFixed(0)}%)"/>`);
      out.push(`<path d="M${W / 2} ${y + 2}Q${W / 2 + dx * 0.5} ${y + dy * 0.58} ${W / 2 + dx} ${y + dy + sag}" stroke="hsl(${hue - 8},28%,${light + 11}%)" stroke-width="1.3" fill="none"/>`);
    }
    out.push(`<path d="M${W / 2 - 9} ${H}L${W / 2 - 2} 30L${W / 2 + 2} 30L${W / 2 + 9} ${H}Z" fill="#8d8747"/>`);
    await cutout('frond', W, H, out.join(''), [70, 78, 32], 256);
  },
  /** A tuft of roadside grass with a few seed heads. */
  async tuft() {
    const W = 1024, H = 512, r = rng(25), out = [];
    for (let k = 0; k < 120; k++) {
      const x = W / 2 + (r() + r() + r() - 1.5) * W * 0.27, L = (0.28 + r() ** 1.6 * 0.68) * H, lean = (x - W / 2) * 0.3 * r() + (r() - 0.5) * 120, w = 4.5 + r() * 5, dry = r() < 0.3, light = 14 + (k / 210) * 18 + r() * 8;
      const col = (l) => (dry ? `hsl(${45 + r() * 10},${32 + r() * 12}%,${l + 10}%)` : `hsl(${74 + r() * 24},${32 + r() * 16}%,${l}%)`);
      out.push(`<linearGradient id="g${k}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${col(light * 0.5)}"/><stop offset="1" stop-color="${col(light + 6)}"/></linearGradient><path d="M${x - w / 2} ${H}Q${x + lean * 0.25} ${H - L * 0.6} ${x + lean} ${H - L}Q${x + lean * 0.35 + w} ${H - L * 0.55} ${x + w / 2} ${H}Z" fill="url(#g${k})"/>`);
    }
    await cutout('tuft', W, H, out.join(''), [84, 90, 44], 512);
  },
  /** Bare twigs. */
  async twig() {
    const N = 1024, r = rng(37), out = [];
    const grow = (x, y, a, len, w) => {
      if (w < 1.3) return;
      const n = 5;
      let px = x, py = y;
      for (let k = 0; k < n; k++) {
        const nx = px + (Math.cos(a) * len) / n, ny = py + (Math.sin(a) * len) / n;
        out.push(`<path d="M${px.toFixed(1)} ${py.toFixed(1)}L${nx.toFixed(1)} ${ny.toFixed(1)}" stroke="hsl(${28 + r() * 10},${12 + r() * 8}%,${26 + r() * 14}%)" stroke-width="${(w * (1 - (k / n) * 0.35)).toFixed(1)}"/>`);
        px = nx; py = ny; a += (r() - 0.5) * 0.5 + (-Math.PI / 2 - a) * 0.12;
        if (k > 0) grow(px, py, a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), len * (0.55 + r() * 0.2), w * 0.55);
      }
    };
    grow(N / 2, N, -Math.PI / 2, 520, 16);
    await cutout('twig', N, N, `<g fill="none" stroke-linecap="round">${out.join('')}</g>`, [92, 80, 66], 512);
  },
};

/** SVG shapes → colour + alpha, with colour bled under the transparent parts. */
async function cutout(name, W, H, body, fill, outW) {
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`;
  const outH = Math.round((outW * H) / W);
  const bg = `<rect width="100%" height="100%" fill="rgb(${fill})"/>`;
  const [rgb, a] = await Promise.all([
    sharp(Buffer.from(`${open}${bg}${body}</svg>`), { unlimited: true }).resize(outW, outH).removeAlpha().raw().toBuffer(),
    sharp(Buffer.from(`${open}${body}</svg>`), { unlimited: true }).resize(outW, outH).extractChannel(3).raw().toBuffer(),
  ]);
  // Side by side (colour | alpha) keeps the bled colour intact through compression.
  const d = Buffer.alloc(outW * 2 * outH * 3);
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const i = y * outW + x, k = (y * outW * 2 + x) * 3, m = k + outW * 3;
    d[k] = rgb[i * 3]; d[k + 1] = rgb[i * 3 + 1]; d[k + 2] = rgb[i * 3 + 2];
    d[m] = d[m + 1] = d[m + 2] = a[i];
  }
  await save(`${name}_c`, sharp(d, { raw: { width: outW * 2, height: outH, channels: 3 } }), 82);
}

const want = process.argv.slice(2);
await Promise.all(Object.entries(JOBS).filter(([n]) => !want.length || want.includes(n)).map(([, f]) => f()));
console.log(report.join('  '));
