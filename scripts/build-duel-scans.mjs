/**
 * Makes the game files of the photo-scanned props and photographed backdrops
 * (see fetch-duel-scans.mjs) in public/duel/scans:
 *   <prop>.glb   the mesh, thinned to a few thousand triangles, with its three
 *                pictures (colour, normal, occlusion/roughness/metal) at 512 px as WebP
 *   skyline.webp, harbour.webp   the far view of a stage, cut from a panorama
 *
 *   node scripts/build-duel-scans.mjs
 */
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMaterialsEmissiveStrength, KHRTextureTransform } from '@gltf-transform/extensions';
import { dedup, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'assets-src', 'duel', 'scans'), OUT = join(HERE, '..', 'public', 'duel', 'scans');
/** The most triangles a prop keeps. (They stand behind a fight: none is seen from closer than a few metres.) */
const MOST = 7000;
await mkdir(OUT, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([EXTTextureWebP, KHRMaterialsEmissiveStrength, KHRTextureTransform]);
const tris = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);

for (const id of (await readdir(join(SRC, 'props'))).sort()) {
  const doc = await io.read(join(SRC, 'props', id, `${id}.gltf`));
  const before = tris(doc);
  await doc.transform(dedup(), weld());
  if (before > MOST) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MOST / before, error: 0.01, lockBorder: false }));
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 78 }));
  const to = join(OUT, `${id}.glb`);
  await io.write(to, doc);
  console.log(`${id.padEnd(30)} ${String(Math.round(before)).padStart(7)} → ${String(Math.round(tris(doc))).padStart(6)} triangles  ${((await stat(to)).size / 1024).toFixed(0)} KB`);
}

// The far view of a stage is cut from a panorama: `mid` and `span` across it (0 … 1 is once round), `top` and `bottom` down it.
// Only what is far away is kept (a skyline, the other bank of a harbour): the ground the photographer stood on, and the people on it, are left out.
const VIEWS = [
  // (a plain stretch of towers, between the two that anybody would know the city by)
  { to: 'skyline', from: 'shanghai_bund', mid: 0.51, span: 0.13, top: 0.415, bottom: 0.4925 },
  { to: 'harbour', from: 'neuer_zollhof', mid: 0.765, span: 0.27, top: 0.30, bottom: 0.503 },
];
for (const f of (await readdir(OUT))) if (f.endsWith('.webp')) await rm(join(OUT, f));
for (const v of VIEWS) {
  const img = sharp(join(SRC, 'backdrops', `${v.from}.jpg`), { limitInputPixels: false }), { width: w, height: h } = await img.metadata();
  const box = { left: Math.round((v.mid - v.span / 2) * w), top: Math.round(v.top * h), width: Math.round(v.span * w), height: Math.round((v.bottom - v.top) * h) };
  const to = join(OUT, `${v.to}.webp`);
  await img.extract(box).resize(Math.min(2048, box.width)).webp({ quality: 82 }).toFile(to);
  console.log(`${v.to.padEnd(30)} ${box.width}x${box.height} of ${v.from} → ${((await stat(to)).size / 1024).toFixed(0)} KB`);
}
