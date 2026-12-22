/**
 * Downloads the raw source files used by `scripts/build-racing-cars.mjs` and
 * `scripts/build-racing-textures.mjs` into `public/assets/racing/` (gitignored):
 *   - Two CC-BY 4.0 car meshes (`ferrari.glb`, `subaru-impreza.glb`)
 *   - Four CC0 Poly Haven 1K texture sets (`bark_brown_01`, `coast_sand_01`,
 *     `red_sand`, `aerial_grass_rock`)
 *
 * Run with: npm run fetch:racing-assets
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = 'public/assets/racing';

async function download(url, dest) {
  if (existsSync(dest)) return;
  mkdirSync(dirname(dest), { recursive: true });
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  writeFileSync(dest, buf);
  console.log(`downloaded ${dest} (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function downloadPhTex(id) {
  const j = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const dir = join(ROOT, 'textures', id);
  const diff = j.Diffuse?.['1k']?.jpg?.url;
  const nor = j.nor_gl?.['1k']?.jpg?.url;
  const rough = j.Rough?.['1k']?.jpg?.url;
  await Promise.all([
    diff && download(diff, join(dir, 'diff.jpg')),
    nor && download(nor, join(dir, 'nor.jpg')),
    rough && download(rough, join(dir, 'rough.jpg')),
  ]);
}

// 1. Source car meshes (CC-BY 4.0, see CREDITS.md)
await Promise.all([
  download('https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb', join(ROOT, 'cars/ferrari.glb')),
  download('https://raw.githubusercontent.com/pedrosoandre/carros/main/assets/subaru-impreza.glb', join(ROOT, 'cars/subaru-impreza.glb')),
]);

// 2. Source 1K PBR texture sets (CC0 Poly Haven)
await Promise.all([
  downloadPhTex('aerial_grass_rock'),
  downloadPhTex('coast_sand_01'),
  downloadPhTex('red_sand'),
  downloadPhTex('bark_brown_01'),
]);

console.log('Racing source assets ready! Rebuild compact assets with: npm run build:racing-assets');
