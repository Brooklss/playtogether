/**
 * Shared by the scripts that make the cars: merging, simplifying, baked
 * occlusion, and writing the compact file the game loads.
 *
 * Material properties are stored per vertex in `_SURF`:
 *   x roughness, y metalness, z kind (see KIND), w ambient occlusion
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { mkdirSync, statSync } from 'node:fs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

export const KIND = { none: 0, head: 1, tail: 2, turn: 3, rim: 4, rubber: 5 };
export const S = (group, color, rough, metal, kind = 0) => ({ group, color, rough, metal, kind });

/** Triangle budgets per level of detail: [paint, glass, trim, wheel]. */
export const LODS = [
  [34000, 2600, 20000, 3600],
  [7000, 700, 3600, 700],
  [1500, 160, 500, 110],
];

// ------------------------------------------------------------ small mesh kit

/** Merged triangle soup with position, normal, colour and surface data. */
export class Soup {
  p = []; n = []; c = []; s = []; idx = [];
  add(pos, nor, index, surf) {
    const base = this.p.length / 3;
    for (let i = 0; i < pos.length; i++) { this.p.push(pos[i]); this.n.push(nor[i]); }
    for (let i = 0; i < pos.length / 3; i++) { this.c.push(...surf.color); this.s.push(surf.rough, surf.metal, surf.kind / 8, 1); }
    for (const i of index) this.idx.push(base + i);
  }
}

/** Join vertices that are the same in every attribute. */
export function weld(m) {
  const map = new Map();
  const remap = new Uint32Array(m.p.length / 3);
  const out = new Soup();
  for (let i = 0; i < remap.length; i++) {
    const a = i * 3, b = i * 4;
    const key = [m.p[a], m.p[a + 1], m.p[a + 2]].map((v) => Math.round(v * 5000)).join() + '|' + [m.n[a], m.n[a + 1], m.n[a + 2]].map((v) => Math.round(v * 24)).join() + '|' + [m.c[a], m.c[a + 1], m.s[b], m.s[b + 2]].map((v) => Math.round(v * 255)).join();
    let k = map.get(key);
    if (k === undefined) {
      map.set(key, (k = out.p.length / 3));
      out.p.push(m.p[a], m.p[a + 1], m.p[a + 2]); out.n.push(m.n[a], m.n[a + 1], m.n[a + 2]);
      out.c.push(m.c[a], m.c[a + 1], m.c[a + 2]); out.s.push(m.s[b], m.s[b + 1], m.s[b + 2], m.s[b + 3]);
    }
    remap[i] = k;
  }
  for (let i = 0; i < m.idx.length; i += 3) {
    const [x, y, z] = [remap[m.idx[i]], remap[m.idx[i + 1]], remap[m.idx[i + 2]]];
    if (x !== y && y !== z && x !== z) out.idx.push(x, y, z);
  }
  return out;
}

/** Fewer triangles, keeping the outline and the shading. */
export function simplify(m, tris, maxError, permissive) {
  const pos = new Float32Array(m.p);
  let idx = new Uint32Array(m.idx);
  if (idx.length / 3 > tris) {
    const attr = new Float32Array((m.p.length / 3) * 7);
    for (let i = 0; i < m.p.length / 3; i++) {
      attr.set([m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2], m.c[i * 3], m.c[i * 3 + 1], m.s[i * 4], m.s[i * 4 + 2]], i * 7);
    }
    const w = [0.2, 0.2, 0.2, 0.05, 0.05, 0.02, 0.1];
    [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attr, 7, w, null, tris * 3, maxError, permissive ? ['Prune', 'Permissive'] : ['Prune']);
    if (idx.length / 3 > tris * 1.15) {
      const [sloppy] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, tris * 3, maxError * 2);
      if (maxError > 0.1) idx = sloppy;
    }
  }
  const used = new Map();
  const out = new Soup();
  for (const i of idx) {
    let k = used.get(i);
    if (k === undefined) {
      used.set(i, (k = out.p.length / 3));
      out.p.push(...m.p.slice(i * 3, i * 3 + 3)); out.n.push(...m.n.slice(i * 3, i * 3 + 3));
      out.c.push(...m.c.slice(i * 3, i * 3 + 3)); out.s.push(...m.s.slice(i * 4, i * 4 + 4));
    }
    out.idx.push(k);
  }
  return out;
}

/**
 * Simplify a surface that was cut into groups (see sculpt.mjs) as one piece, so
 * that no cracks open along the cuts, then hand out one soup per group.
 */
export function simplifyCut(m, tris, maxError) {
  let idx = new Uint32Array(m.idx);
  if (idx.length / 3 > tris) [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, new Float32Array(m.p), 3, new Float32Array(m.n), 3, [0.22, 0.22, 0.22], null, tris * 3, maxError, ['Prune']);
  const out = { paint: new Soup(), glass: new Soup(), trim: new Soup() }, maps = { paint: new Map(), glass: new Map(), trim: new Map() };
  for (const i of idx) {
    const g = m.g[i], o = out[g];
    let k = maps[g].get(i);
    if (k === undefined) {
      maps[g].set(i, (k = o.p.length / 3));
      for (let a = 0; a < 3; a++) { o.p.push(m.p[i * 3 + a]); o.n.push(m.n[i * 3 + a]); o.c.push(m.c[i * 3 + a]); }
      for (let a = 0; a < 4; a++) o.s.push(m.s[i * 4 + a]);
    }
    o.idx.push(k);
  }
  return out;
}

/** Split a primitive into connected pieces (to find badges). */
export function pieces(pos, index) {
  const parent = new Int32Array(pos.length / 3).map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const at = new Map();
  for (let i = 0; i < parent.length; i++) {
    const k = [0, 1, 2].map((a) => Math.round(pos[i * 3 + a] * 2000)).join();
    if (at.has(k)) parent[find(i)] = find(at.get(k)); else at.set(k, i);
  }
  for (let i = 0; i < index.length; i += 3) { parent[find(index[i])] = find(index[i + 1]); parent[find(index[i + 1])] = find(index[i + 2]); }
  const groups = new Map();
  for (let i = 0; i < index.length; i += 3) { const r = find(index[i]); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(index[i], index[i + 1], index[i + 2]); }
  return [...groups.values()];
}

/** Ambient occlusion for `parts` by marching rays through a voxel copy of everything in `solid`. */
export function bakeAO(parts, solid = parts, tall = 50) {
  const V = 0.035, min = [-1.35, -0.02, -2.7], dim = [78, tall, 155];
  const grid = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const cell = (x, y, z) => {
    const i = Math.floor((x - min[0]) / V), j = Math.floor((y - min[1]) / V), k = Math.floor((z - min[2]) / V);
    return i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2] ? -1 : (k * dim[1] + j) * dim[0] + i;
  };
  for (const m of solid) for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]].map((i) => m.p.slice(i * 3, i * 3 + 3));
    const L = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]));
    const n = Math.min(40, Math.ceil(L / (V * 0.7)));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const s = u / n, r = v / n;
      const q = cell(...[0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * s + (c[k] - a[k]) * r));
      if (q >= 0) grid[q] = 1;
    }
  }
  const dirs = [];
  for (let i = 0; i < 40; i++) { const y = 1 - (2 * (i + 0.5)) / 40, r = Math.sqrt(1 - y * y), f = i * 2.39996; dirs.push([Math.cos(f) * r, y, Math.sin(f) * r]); }
  for (const m of parts) for (let i = 0; i < m.p.length / 3; i++) {
    const p = m.p.slice(i * 3, i * 3 + 3), n = m.n.slice(i * 3, i * 3 + 3);
    let open = 0, total = 0;
    for (const d of dirs) {
      const w = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      if (w <= 0.05) continue;
      total += w;
      let hit = 0;
      for (let s = 0.075; s < 0.75; s += V * 0.9) {
        const y = p[1] + n[1] * 0.045 + d[1] * s;
        if (y < 0) { hit = 0.75; break; } // the road
        const q = cell(p[0] + n[0] * 0.045 + d[0] * s, y, p[2] + n[2] * 0.045 + d[2] * s);
        if (q >= 0 && grid[q]) { hit = 1 - s / 1.1; break; }
      }
      open += w * (1 - hit);
    }
    m.s[i * 4 + 3] = total ? Math.min(1, 0.08 + (open / total) * 1.02) : 1;
  }
}

/** Write `public/racing/cars/<name>.glb`. `levels[lod]` holds the finished paint, glass, trim and wheel meshes. */
export async function writeCar(name, levels, extras) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(name);
  const mat = doc.createMaterial('m');
  const report = [];
  levels.forEach((parts, lod) => {
    for (const part of ['paint', 'glass', 'trim', 'wheel']) {
      const s = parts[part];
      report.push(`${part}${lod}:${s.idx.length / 3}`);
      const acc = (type, arr, norm = false) => doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buffer);
      const u8 = (a) => new Uint8Array(a.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)));
      const prim = doc.createPrimitive().setMaterial(mat)
        .setIndices(acc('SCALAR', new Uint32Array(s.idx)))
        .setAttribute('POSITION', acc('VEC3', new Float32Array(s.p)))
        .setAttribute('NORMAL', acc('VEC3', new Float32Array(s.n)))
        .setAttribute('_SURF', acc('VEC4', u8(s.s), true));
      if (part !== 'paint' && part !== 'glass') prim.setAttribute('COLOR_0', acc('VEC3', u8(s.c.map((v) => Math.sqrt(v))), true)); // stored as sqrt for precision in darks
      scene.addChild(doc.createNode(`${part}${lod}`).setMesh(doc.createMesh(`${part}${lod}`).addPrimitive(prim)));
    }
  });
  scene.setExtras(extras);
  scene.addChild(doc.createNode('info').setExtras(extras));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10 }));
  mkdirSync('public/racing/cars', { recursive: true });
  const out = `public/racing/cars/${name}.glb`;
  await io.write(out, doc);
  return `${name} ${(statSync(out).size / 1024).toFixed(0)} KB ${report.join(' ')}`;
}
