/**
 * Turns the two downloaded car models (CC-BY 4.0, see CREDITS.md) into compact
 * game cars: public/racing/cars/{coupe,rally}.glb
 *
 *  - brand badges removed, car centred on its wheels, facing +Z
 *  - all parts merged into paint / glass / trim + one wheel, so a car needs
 *    only a handful of draw calls
 *  - material properties stored per vertex in `_SURF`:
 *      x roughness, y metalness, z kind (see KIND), w ambient occlusion
 *  - three levels of detail (own car / nearby cars / far cars and shadows)
 *
 * Run: node scripts/build-racing-cars.mjs   (sources: npm run fetch:racing-assets)
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { mkdirSync, statSync } from 'node:fs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const KIND = { none: 0, head: 1, tail: 2, turn: 3, rim: 4, rubber: 5 };
const S = (group, color, rough, metal, kind = 0) => ({ group, color, rough, metal, kind });

const CARS = {
  coupe: {
    src: 'public/assets/racing/cars/ferrari.glb',
    flip: true,
    scale: 1.03,
    wheel: /^(wheel|tire|rim_..|brake|nuts)$/,
    drop: /^(centre|yellow_trim|steering_centre|blue)$/,
    // Small ornaments in the middle of nose and tail are badges.
    badge: (name, c, size) => name === 'chrome' && Math.abs(c[0]) < 0.13 && Math.max(...size) < 0.34 && (c[2] > 1.7 || (c[2] < -1.7 && c[1] > 0.6)),
    mats: {
      Body_Color: S('paint', [1, 1, 1], 0.3, 0.6),
      Glass_Gray: S('glass', [0.02, 0.024, 0.028], 0.02, 0),
      Projector_Glass: S('trim', [0.95, 0.97, 1], 0.08, 0.6, KIND.head),
      Taillight_Glass: S('trim', [0.42, 0.006, 0.01], 0.1, 0, KIND.tail),
      Turn_Signal_LED: S('trim', [0.7, 0.72, 0.75], 0.15, 0.5, KIND.head),
      plastic_gray: S('trim', [0.022, 0.023, 0.025], 0.5, 0),
      metal_gray: S('trim', [0.36, 0.37, 0.39], 0.3, 0.95),
      metal_chrome: S('trim', [0.62, 0.63, 0.65], 0.14, 1),
      Tires: S('trim', [0.012, 0.012, 0.013], 0.82, 0),
      Carbon_Fiber: S('trim', [0.03, 0.03, 0.033], 0.3, 0.2),
      Leather: S('trim', [0.03, 0.03, 0.033], 0.65, 0),
      Leather_red: S('trim', [0.16, 0.02, 0.02], 0.65, 0),
      Interior_dark: S('trim', [0.018, 0.018, 0.02], 0.7, 0),
      Interior_light: S('trim', [0.045, 0.046, 0.05], 0.6, 0),
      Carpet: S('trim', [0.02, 0.02, 0.02], 0.95, 0),
    },
    // Red "lights" further forward are markers and brake calipers.
    fix: (name, c, s) => (name === 'lights_red' && c[2] > -1.2 ? { ...s, color: [0.03, 0.03, 0.032], kind: 0 } : name === 'brakes' ? s : s),
  },
  rally: {
    src: 'public/assets/racing/cars/subaru-impreza.glb',
    flip: false,
    scale: 0.93,
    wheel: /^(Tire|Rim)/,
    drop: /^(Trunk Key|Aftermarket Horns)/,
    badge: (name, c, size) => /Grill_Car Paint|Trunk_/.test(name) && Math.abs(c[0]) < 0.12 && Math.max(...size) < 0.2,
    mats: {
      Car_Paint: S('paint', [1, 1, 1], 0.3, 0.6),
      Window: S('glass', [0.012, 0.014, 0.016], 0.02, 0),
      Clear: S('glass', [0.05, 0.05, 0.05], 0.03, 0),
      Clear_Side_Signal_Glass: S('trim', [0.6, 0.6, 0.6], 0.1, 0.3),
      material: S('trim', [0.4, 0.006, 0.01], 0.1, 0, KIND.tail),
      Reflector: S('trim', [0.9, 0.92, 1], 0.1, 0.6, KIND.head),
      Turn_Signals: S('trim', [0.6, 0.2, 0.01], 0.15, 0, KIND.turn),
      Matte_Shiny: S('trim', [0.016, 0.016, 0.017], 0.3, 0),
      Matte_Rough: S('trim', [0.018, 0.018, 0.019], 0.62, 0),
      Chrome: S('trim', [0.66, 0.67, 0.69], 0.12, 1),
      Chrome_Textured: S('trim', [0.8, 0.82, 0.86], 0.16, 0.9, KIND.head),
      Chrome_Rough: S('trim', [0.5, 0.5, 0.52], 0.42, 1),
      Dark_Chrome: S('trim', [0.05, 0.05, 0.055], 0.16, 0.8),
      Exhaust: S('trim', [0.5, 0.48, 0.46], 0.28, 1),
      Bottom: S('trim', [0.008, 0.008, 0.008], 0.95, 0),
      Tow_Hook: S('trim', [0.5, 0.03, 0.02], 0.4, 0.2),
      Horns: S('trim', [0.05, 0.05, 0.05], 0.6, 0.2),
      Cooler: S('trim', [0.14, 0.14, 0.15], 0.4, 0.9),
      Grill: S('trim', [0.008, 0.008, 0.008], 0.8, 0),
      Tire: S('trim', [0.012, 0.012, 0.013], 0.82, 0),
      material_20: S('trim', [0.5, 0.5, 0.52], 0.28, 0.95, KIND.rim),
    },
    fix: (_n, _c, s) => s,
  },
};
/** Triangle budgets per level of detail: [paint, glass, trim, wheel]. */
const LODS = [
  [34000, 2600, 20000, 3600],
  [7000, 700, 3600, 700],
  [1500, 160, 500, 110],
];

// ------------------------------------------------------------ small mesh kit

/** Merged triangle soup with position, normal, colour and surface data. */
class Soup {
  p = []; n = []; c = []; s = []; idx = [];
  add(pos, nor, index, surf) {
    const base = this.p.length / 3;
    for (let i = 0; i < pos.length; i++) { this.p.push(pos[i]); this.n.push(nor[i]); }
    for (let i = 0; i < pos.length / 3; i++) { this.c.push(...surf.color); this.s.push(surf.rough, surf.metal, surf.kind / 8, 1); }
    for (const i of index) this.idx.push(base + i);
  }
}

/** Join vertices that are the same in every attribute. */
function weld(m) {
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
function simplify(m, tris, maxError, permissive) {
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

/** Split a primitive into connected pieces (to find badges). */
function pieces(pos, index) {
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

/** Ambient occlusion by marching rays through a voxel copy of the car. */
function bakeAO(parts) {
  const V = 0.035, min = [-1.35, -0.02, -2.7], dim = [78, 50, 155];
  const grid = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const cell = (x, y, z) => {
    const i = Math.floor((x - min[0]) / V), j = Math.floor((y - min[1]) / V), k = Math.floor((z - min[2]) / V);
    return i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2] ? -1 : (k * dim[1] + j) * dim[0] + i;
  };
  for (const m of parts) for (let t = 0; t < m.idx.length; t += 3) {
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

// ------------------------------------------------------------ build

mkdirSync('public/racing/cars', { recursive: true });
const only = process.argv[2];
await Promise.all(Object.entries(CARS).filter(([n]) => !only || n === only).map(async ([name, car]) => {
  const src = await io.read(car.src);
  const body = { paint: new Soup(), glass: new Soup(), trim: new Soup() };
  const wheelsRaw = new Map();
  const centers = [];
  const badges = [];
  src.getRoot().listScenes()[0].traverse((node) => {
    const mesh = node.getMesh();
    const nm = node.getName();
    if (!mesh || car.drop.test(nm)) return;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL');
      const count = P.getCount();
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
      const v = [], k = car.flip ? -1 : 1, sc = car.scale;
      const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
      for (let i = 0; i < count; i++) {
        P.getElement(i, v);
        const x = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], y = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], z = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
        pos.set([x * k * sc, y * sc, z * k * sc], i * 3);
        N.getElement(i, v);
        const a = M[0] * v[0] + M[4] * v[1] + M[8] * v[2], b = M[1] * v[0] + M[5] * v[1] + M[9] * v[2], c = M[2] * v[0] + M[6] * v[1] + M[10] * v[2];
        const l = Math.hypot(a, b, c) || 1;
        nor.set([(a / l) * k, b / l, (c / l) * k], i * 3);
      }
      let index = prim.getIndices() ? [...prim.getIndices().getArray()] : [...Array(count).keys()];
      if (det < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
      const surf0 = car.mats[prim.getMaterial()?.getName()] ?? S('trim', [0.03, 0.03, 0.03], 0.6, 0);
      const isWheel = car.wheel.test(nm);
      for (const piece of isWheel ? [index] : pieces(pos, index)) {
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (const i of piece) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[i * 3 + a]); hi[a] = Math.max(hi[a], pos[i * 3 + a]); }
        const c = lo.map((l, a) => (l + hi[a]) / 2), size = lo.map((l, a) => hi[a] - l);
        if (!isWheel && car.badge(nm, c, size)) { badges.push(`${nm}@${c.map((x) => x.toFixed(2))}`); continue; }
        const used = [...new Set(piece)];
        const map = new Map(used.map((u, i) => [u, i]));
        const pp = used.flatMap((u) => [...pos.slice(u * 3, u * 3 + 3)]), nn = used.flatMap((u) => [...nor.slice(u * 3, u * 3 + 3)]);
        let surf = car.fix(nm, c, surf0);
        if (isWheel) {
          const key = `${c[2] > 0 ? 'f' : 'r'}${c[0] > 0 ? 'l' : 'r'}`;
          if (/^(wheel|rim_)/.test(nm)) surf = { ...surf, kind: KIND.rim };
          if (/^tire/i.test(nm)) { surf = { ...surf, kind: KIND.rubber }; centers.push([key, c, size]); }
          if (!wheelsRaw.has(key)) wheelsRaw.set(key, new Soup());
          wheelsRaw.get(key).add(pp, nn, piece.map((i) => map.get(i)), surf);
        } else {
          body[surf.group].add(pp, nn, piece.map((i) => map.get(i)), surf);
        }
      }
    }
  });

  // Centre on the wheels, tyres touching y = 0.
  const hub = Object.fromEntries(centers.map(([k, c]) => [k, c]));
  const radius = Math.max(...centers.map(([, , s]) => s[1])) / 2;
  const cz = (hub.fl[2] + hub.rl[2]) / 2, cx = (hub.fl[0] + hub.fr[0]) / 2, dy = radius - hub.fl[1];
  const move = (m, o) => { for (let i = 0; i < m.p.length; i += 3) { m.p[i] -= o[0]; m.p[i + 1] -= o[1]; m.p[i + 2] -= o[2]; } };
  for (const m of Object.values(body)) move(m, [cx, -dy, cz]);
  const wheel = wheelsRaw.get('fl');
  move(wheel, hub.fl);
  const wheels = ['fl', 'fr', 'rl', 'rr'].map((k) => [hub[k][0] - cx, hub[k][1] + dy, hub[k][2] - cz]);

  const full = Object.values(body).map(weld);
  // Copies of the wheels take part in the occlusion of the body.
  const wheelIn = wheels.map((h, i) => { const w = new Soup(); w.idx = wheel.idx; w.n = wheel.n; w.s = [...wheel.s]; w.p = wheel.p.map((v, j) => (j % 3 === 0 ? (i % 2 ? -v : v) : v) + h[j % 3]); return w; });
  bakeAO([...full, ...wheelIn]);
  const wheelW = weld(wheel);

  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(name);
  const mat = doc.createMaterial('m');
  const report = [];
  LODS.forEach((budget, lod) => {
    const err = [0.012, 0.05, 0.2][lod];
    const parts = { paint: full[0], glass: full[1], trim: full[2], wheel: wheelW };
    Object.entries(parts).forEach(([part, m], i) => {
      const s = simplify(m, budget[i], err, true);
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
    });
  });
  scene.setExtras({ wheels, radius });
  scene.addChild(doc.createNode('info').setExtras({ wheels, radius }));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10 }));
  const out = `public/racing/cars/${name}.glb`;
  await io.write(out, doc);
  console.log(name, `${(statSync(out).size / 1024).toFixed(0)} KB`, report.join(' '), '\n  removed:', badges.join('  '), '\n  wheels', JSON.stringify(wheels.map((w) => w.map((v) => +v.toFixed(2)))), 'r', radius.toFixed(3));
}));
