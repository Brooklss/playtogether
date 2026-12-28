/**
 * Downloads the photo-scanned props and photographed night backdrops the fight
 * stages are dressed with, from Poly Haven (CC0), into assets-src/duel/scans.
 * Run once; `build-duel-scans.mjs` then makes the small game files from them.
 *
 *   node scripts/fetch-duel-scans.mjs
 */
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets-src', 'duel', 'scans');
const API = 'https://api.polyhaven.com/files/';
const HEAD = { 'User-Agent': 'asset-fetch' };

export const PROPS = ['concrete_road_barrier', 'barrel_03', 'metal_trash_can', 'fire_hydrant', 'old_tyre', 'exterior_aircon_unit', 'modular_chainlink_fence', 'old_military_crate', 'covered_car', 'modular_industrial_pipes_01', 'hanging_industrial_lamp', 'cardboard_box_01'];
export const BACKDROPS = ['modern_buildings_night', 'shanghai_bund', 'dresden_station_night', 'neuer_zollhof'];

async function save(url, to, size) {
  // (a path from the listing must stay inside the folder it belongs to)
  if (!resolve(to).startsWith(resolve(ROOT) + sep)) throw new Error(`refusing path outside the folder: ${to}`);
  try { const s = await stat(to); if (!size || s.size === size) return s.size; } catch { /* not there yet */ }
  // (the file server now and then answers with a time-out: ask again a few times)
  let b = null;
  for (let go = 0; !b; go++) {
    try { const r = await fetch(url, { headers: HEAD }); if (!r.ok) throw new Error(`${r.status} ${url}`); b = Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (go >= 4) throw e; await new Promise((ok) => setTimeout(ok, 3000 * (go + 1))); }
  }
  await mkdir(dirname(to), { recursive: true });
  await writeFile(to, b);
  return b.length;
}

let total = 0;
for (const id of PROPS) {
  const j = await (await fetch(API + id, { headers: HEAD })).json();
  const g = j.gltf['1k'].gltf;
  let n = await save(g.url, join(ROOT, 'props', id, `${id}.gltf`), g.size);
  for (const [path, f] of Object.entries(g.include ?? {})) n += await save(f.url, join(ROOT, 'props', id, path), f.size);
  total += n;
  console.log(`${id.padEnd(30)} ${(n / 1048576).toFixed(1)} MB`);
}
for (const id of BACKDROPS) {
  const j = await (await fetch(API + id, { headers: HEAD })).json();
  const n = await save(j.tonemapped.url, join(ROOT, 'backdrops', `${id}.jpg`), j.tonemapped.size);
  total += n;
  console.log(`${id.padEnd(30)} ${(n / 1048576).toFixed(1)} MB`);
}
console.log(`total ${(total / 1048576).toFixed(1)} MB in ${ROOT}`);
