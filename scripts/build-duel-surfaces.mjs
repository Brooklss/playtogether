/**
 * Turns the Poly Haven sources (CC0, see CREDITS.md) into the small files
 * Crownbreakers loads for its real-life look:
 *
 *   public/duel/tex/<name>_diff.webp   colour
 *   public/duel/tex/<name>_nor.webp    bumps (OpenGL normal map)
 *   public/duel/tex/<name>_arm.webp    red = ambient occlusion, green = roughness, blue = metalness
 *   public/duel/env/<name>.hdr         light from a real place: 256 x 128, Radiance RGBE, not run-length coded
 *
 * The sources are in assets-src/duel/pack/polyhaven (1k versions). Run:
 *   node scripts/build-duel-surfaces.mjs
 */
import sharp from 'sharp';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/duel/pack/polyhaven';
/** Surface name -> size of its square pictures. Floors, seen up close, get the larger size. */
const SURFACES = {
  concrete_floor_worn_001: 1024, worn_asphalt: 1024, metal_plate: 1024, dirty_carpet: 1024,
  painted_concrete: 512, rusty_metal_02: 512, factory_wall: 512, red_brick_03: 512,
};
const LIGHTS = ['rooftop_night', 'hansaplatz', 'autoshop_01', 'studio_small_08'];
const ENV_W = 256, ENV_H = 128;

mkdirSync('public/duel/tex', { recursive: true });
mkdirSync('public/duel/env', { recursive: true });
let total = 0;
const done = (f) => { total += statSync(f).size; };

for (const [name, size] of Object.entries(SURFACES)) {
  for (const [map, quality] of [['diff', 80], ['nor', 86], ['arm', 78]]) {
    const out = `public/duel/tex/${name}_${map}.webp`;
    await sharp(`${SRC}/${name}/${name}_${map}_1k.jpg`).resize(size, size, { kernel: 'lanczos3' }).webp({ quality, effort: 6 }).toFile(out);
    done(out);
  }
}

/** Reads a Radiance .hdr picture into linear floats (r, g, b per pixel). */
function readHdr(file) {
  const b = readFileSync(file);
  let p = 0;
  const line = () => { let s = ''; while (b[p] !== 10) s += String.fromCharCode(b[p++]); p++; return s; };
  if (!line().startsWith('#?')) throw new Error(`${file}: not a Radiance picture`);
  while (line() !== '') { /* header */ }
  const m = /-Y (\d+) \+X (\d+)/.exec(line());
  if (!m) throw new Error(`${file}: unusual orientation`);
  const h = +m[1], w = +m[2], out = new Float32Array(w * h * 3), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (b[p] !== 2 || b[p + 1] !== 2 || ((b[p + 2] << 8) | b[p + 3]) !== w) throw new Error(`${file}: not run-length coded as expected`);
    p += 4;
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < w;) {
        let n = b[p++];
        if (n > 128) { n -= 128; const v = b[p++]; while (n--) row[x++ * 4 + c] = v; } else while (n--) row[x++ * 4 + c] = b[p++];
      }
    }
    for (let x = 0; x < w; x++) {
      const e = row[x * 4 + 3], f = e ? Math.pow(2, e - 136) : 0, o = (y * w + x) * 3;
      out[o] = row[x * 4] * f; out[o + 1] = row[x * 4 + 1] * f; out[o + 2] = row[x * 4 + 2] * f;
    }
  }
  return { w, h, data: out };
}

/** Averages blocks of pixels down to a small picture and writes it as plain RGBE. */
function writeSmallHdr(src, file) {
  const fx = src.w / ENV_W, fy = src.h / ENV_H, px = Buffer.alloc(ENV_W * ENV_H * 4);
  for (let y = 0; y < ENV_H; y++) for (let x = 0; x < ENV_W; x++) {
    let r = 0, g = 0, bl = 0, n = 0;
    for (let sy = Math.floor(y * fy); sy < Math.floor((y + 1) * fy); sy++) for (let sx = Math.floor(x * fx); sx < Math.floor((x + 1) * fx); sx++) {
      const o = (sy * src.w + sx) * 3; r += src.data[o]; g += src.data[o + 1]; bl += src.data[o + 2]; n++;
    }
    r /= n; g /= n; bl /= n;
    const mx = Math.max(r, g, bl), o = (y * ENV_W + x) * 4;
    if (mx < 1e-32) continue;
    const e = Math.ceil(Math.log2(mx)), s = 256 / Math.pow(2, e);
    px[o] = Math.min(255, r * s); px[o + 1] = Math.min(255, g * s); px[o + 2] = Math.min(255, bl * s); px[o + 3] = e + 128;
  }
  writeFileSync(file, Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${ENV_H} +X ${ENV_W}\n`, 'latin1'), px]));
}

for (const name of LIGHTS) {
  const out = `public/duel/env/${name}.hdr`;
  writeSmallHdr(readHdr(`${SRC}/${name}/${name}_1k.hdr`), out);
  done(out);
}
console.log(`${Object.keys(SURFACES).length} surfaces, ${LIGHTS.length} lighting maps: ${(total / 1024).toFixed(0)} KB`);
