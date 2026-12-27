/**
 * Weapons that leave or turn in the hand: Foldwalker's spear, Zephyra's
 * daggers and Thunderhead's returning storm hammer. All are built along +Z (towards the point) with the origin where
 * the hand closes, and share the costume material.
 * (Stone fists, the wrist launcher and the rocket pack are part of the costume.)
 */
import * as THREE from 'three';
import { Kind, Slot, Tailor, place, type Mat, type V3 } from './garment';

const steel: Mat = { slot: Slot.Metal, kind: Kind.Brushed, rough: 0.28, metal: 0.9 };
const trim: Mat = { slot: Slot.Trim, kind: Kind.Brushed, rough: 0.3, metal: 0.8 };
const wrap: Mat = { slot: Slot.Leather, kind: Kind.Leather, rough: 0.6, metal: 0 };
const shaft: Mat = { slot: Slot.Dark, kind: Kind.Brushed, rough: 0.42, metal: 0.5 };
const light: Mat = { slot: Slot.Glow, kind: Kind.Panel, rough: 0.2, metal: 0.1, glow: 1.7 };

/** Distance from the rear hand to the spear's point and to its butt (2.1 m in all). */
export const SPEAR_TIP = 1.36, SPEAR_BUTT = 0.74;
/** Distance from the hand to the dagger's point. */
export const DAGGER_TIP = 0.31;
/** Distances from the rear hand to the strike head, its far edge and the pommel. */
export const HAMMER_CORE = 0.71, HAMMER_TIP = 0.885, HAMMER_BUTT = 0.235;

const cache = new Map<string, THREE.BufferGeometry>();
const once = (k: string, f: () => THREE.BufferGeometry) => { let g = cache.get(k); if (!g) { g = f(); cache.set(k, g); } return g; };

/** A double-edged blade in the y/z plane: `line` is [z, y centre, half width]; edges glow or shine. */
function blade(t: Tailor, line: [number, number, number][], thick: number, face: Mat, edge: Mat, bevel: number) {
  const F: V3[][] = [], E: V3[][] = [];
  for (const s of [1, -1]) for (let i = 0; i < line.length - 1; i++) {
    const [z0, y0, w0] = line[i], [z1, y1, w1] = line[i + 1];
    const h = (w: number) => (thick / 2) * Math.min(1, w / 0.02) * s;
    for (const d of [1, -1]) {
      const a: V3 = [h(w0), y0, z0], b: V3 = [h(w1), y1, z1], c: V3 = [h(w1) * 0.55, y1 + d * w1 * bevel, z1], e: V3 = [h(w0) * 0.55, y0 + d * w0 * bevel, z0];
      const g: V3 = [0, y1 + d * w1, z1], k: V3 = [0, y0 + d * w0, z0];
      const q = [a, b, c, e], r = [e, c, g, k];
      if (s * d > 0) { F.push(q.reverse()); E.push(r.reverse()); } else { F.push(q); E.push(r); }
    }
  }
  t.polys(F, face); t.polys(E, edge);
}

export const spearGeometry = () => once('spear', () => {
  const t = new Tailor(null), A = place(0, 0, 0, Math.PI / 2), z = (r: number, y: number): [number, number] => [r, y];
  const neck = SPEAR_TIP - 0.36;
  t.lathe([z(0.0135, -SPEAR_BUTT + 0.07), z(0.0145, 0), z(0.0135, neck)], 10, shaft, A, { soft: true });
  for (const [a, b] of [[-0.11, 0.12], [0.36, 0.64]]) {
    t.lathe([z(0.0165, a), z(0.0175, (a + b) / 2), z(0.0165, b)], 10, wrap, A, { soft: true });
    for (const e of [a, b]) t.lathe([z(0.0195, e - 0.008), z(0.0195, e + 0.008)], 10, trim, A);
    for (let i = 1; i < 6; i++) { const y = a + ((b - a) * i) / 6; t.lathe([z(0.0185, y - 0.004), z(0.0185, y + 0.004)], 8, wrap, A); }
  }
  t.lathe([z(0, -SPEAR_BUTT), z(0.012, -SPEAR_BUTT + 0.055), z(0.02, -SPEAR_BUTT + 0.075), z(0.02, -SPEAR_BUTT + 0.1), z(0.0135, -SPEAR_BUTT + 0.115)], 8, steel, A);
  t.lathe([z(0.0135, neck - 0.09), z(0.021, neck - 0.075), z(0.021, neck - 0.03), z(0.028, neck - 0.012), z(0.016, neck + 0.035)], 8, steel, A);
  t.lathe([z(0.0225, neck - 0.06), z(0.0225, neck - 0.046)], 8, light, A);
  // two folded leaves behind the blade, one swept up, one down
  for (const s of [1, -1]) t.prism((s > 0 ? [[0, 0.01], [0.055, 0.05], [0.09, 0.052], [0.05, 0.012]] : [[-0.02, 0.01], [0.02, 0.036], [0.05, 0.038], [0.03, 0.012]]) as [number, number][], 0.008, steel, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, s, 0), new THREE.Vector3(-s, 0, 0)).setPosition(s * 0.004, 0, neck - 0.03), { b: 0.002, back: true });
  const n = neck + 0.02;
  blade(t, [[n, 0, 0.012], [n + 0.045, 0, 0.034], [n + 0.095, 0, 0.046], [n + 0.16, 0, 0.043], [n + 0.24, 0, 0.027], [n + 0.31, 0, 0.01], [SPEAR_TIP, 0, 0.0005]], 0.017, steel, light, 0.52);
  return t.build();
});

/** Twin octagonal anvils, separated from the central flywheel by glowing insulators. */
export const hammerGeometry = () => once('hammer', () => {
  const t = new Tailor(null), h = HAMMER_CORE;
  const grip = place(0, 0, 0, Math.PI / 2);
  const blue: Mat = { slot: Slot.Cloth, kind: Kind.Brushed, rough: 0.32, metal: 0.68 };
  t.lathe([[0, -HAMMER_BUTT], [0.044, -0.21], [0.044, -0.176], [0.021, -0.145],
    [0.021, 0.47], [0.038, 0.52], [0.047, 0.56], [0.047, h]], 12, steel, grip);
  t.lathe([[0.022, -0.144], [0.023, 0.45]], 14, wrap, grip);
  for (let i = 0; i < 19; i++) {
    const z = -0.14 + i * 0.031;
    t.lathe([[0.024, z], [0.024, z + 0.009]], 12, i % 6 ? shaft : trim, grip);
  }
  for (const z of [-0.203, 0.496]) t.lathe([[0.045, z], [0.045, z + 0.014]], 12, light, grip);
  t.box(0.23, 0.205, 0.31, blue, place(0, 0, h), { b: 0.044 });
  for (const sign of [-1, 1]) {
    const anvil = place(0, 0, h, sign < 0 ? Math.PI : 0);
    t.lathe([[0.11, 0.08], [0.135, 0.108], [0.135, 0.163]], 8, shaft, anvil);
    t.lathe([[0.139, 0.11], [0.139, 0.128]], 8, light, anvil);
    t.lathe([[0.135, 0.135], [0.18, 0.164], [0.18, 0.196], [0.162, 0.202]], 8, steel, anvil);
    t.lathe([[0.161, 0.195], [0.166, 0.212], [0.166, 0.245], [0.149, 0.259], [0, 0.259]], 8, blue, anvil);
    t.lathe([[0.167, 0.22], [0.167, 0.228]], 8, light, anvil);
    const wheel = place(0, 0, h, 0, 0, -sign * Math.PI / 2);
    t.lathe([[0.124, 0.077], [0.119, 0.115], [0.096, 0.134], [0.079, 0.134], [0.079, 0.113]], 12, trim, wheel);
    t.lathe([[0.078, 0.114], [0.078, 0.122], [0.053, 0.127], [0, 0.127]], 12, shaft, wheel);
    t.lathe([[0.063, 0.127], [0.038, 0.146], [0, 0.155]], 6, light, wheel);
  }
  t.lathe([[0.055, h + 0.139], [0.065, h + 0.154], [0.049, HAMMER_TIP], [0, HAMMER_TIP]], 8, trim, grip);
  return t.build();
});

export const daggerGeometry = () => once('dagger', () => {
  const t = new Tailor(null), A = place(0, 0, 0, Math.PI / 2), z = (r: number, y: number): [number, number] => [r, y];
  t.lathe([z(0.0125, -0.05), z(0.0145, -0.01), z(0.0125, 0.052)], 8, wrap, A, { soft: true, sz: 1.25 });
  for (let i = 0; i < 4; i++) t.lathe([z(0.0158, -0.038 + i * 0.024), z(0.0158, -0.03 + i * 0.024)], 8, wrap, A, { sz: 1.2 });
  t.lathe([z(0, -0.07), z(0.012, -0.066), z(0.018, -0.056), z(0.0135, -0.046)], 8, trim, A);
  t.box(0.02, 0.062, 0.013, trim, place(0, 0, 0.058, 0.12), { b: 0.004 });
  const L: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) { const u = i / 8; L.push([0.062 + u * (DAGGER_TIP - 0.062), 0.052 * u * u, 0.0165 * (1 - Math.pow(u, 3)) + 0.004 * Math.sin(u * Math.PI)]); }
  blade(t, L, 0.009, steel, { ...light, glow: 0.7 }, 0.68);
  return t.build();
});
