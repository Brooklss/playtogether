/**
 * Procedural low-poly models built from primitives with vertex colours.
 * No model files to download, and every model has a cheap LOD version.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneryKind } from '../sim/mapTypes';

type V3 = [number, number, number];

/** Transform + colour a primitive so it can be merged with others. */
function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
  g.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // Tiny per-face variation gives the faceted look some life.
    const j = 0.94 + ((i / 3) % 5) * 0.03;
    col[i * 3] = c.r * j;
    col[i * 3 + 1] = c.g * j;
    col[i * 3 + 2] = c.b * j;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Randomly displace vertices for organic rocks (deterministic). */
function jitter(geo: THREE.BufferGeometry, amount: number, seed: number) {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, V3>();
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * amount;
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = map.get(key);
    if (!d) map.set(key, (d = [r(), r(), r()]));
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  return geo;
}

const C = THREE.CylinderGeometry;
const Cone = THREE.ConeGeometry;
const B = THREE.BoxGeometry;

/** [high detail, low detail] geometry per scenery kind. */
export function sceneryGeometry(kind: SceneryKind): [THREE.BufferGeometry, THREE.BufferGeometry] {
  switch (kind) {
    case 'pine':
    case 'snowPine': {
      const snow = kind === 'snowPine';
      const green = snow ? '#2f6b4f' : '#2f7d3a';
      const tip = snow ? '#f4f8ff' : '#3c9446';
      const hi = merge([
        part(new C(0.25, 0.35, 2.2, 5), '#6b4a2f', [0, 1.1, 0]),
        part(new Cone(2.4, 3.6, 7), green, [0, 3.2, 0]),
        part(new Cone(1.9, 3.0, 7), snow ? '#e8f0fa' : green, [0, 4.8, 0]),
        part(new Cone(1.3, 2.4, 7), tip, [0, 6.3, 0]),
      ]);
      const lo = merge([part(new C(0.3, 0.3, 2, 3), '#6b4a2f', [0, 1, 0]), part(new Cone(2.2, 6.5, 4), snow ? '#cfdbe6' : green, [0, 4.6, 0])]);
      return [hi, lo];
    }
    case 'palm': {
      const parts = [
        part(new C(0.22, 0.32, 2.5, 5), '#8a6a45', [0, 1.25, 0], [0, 0, 0.06]),
        part(new C(0.2, 0.24, 2.5, 5), '#93714a', [0.2, 3.6, 0], [0, 0, 0.14]),
        part(new C(0.17, 0.2, 2.4, 5), '#8a6a45', [0.55, 5.9, 0], [0, 0, 0.2]),
      ];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        parts.push(part(new B(3.6, 0.1, 0.9), i % 2 ? '#3a9a48' : '#2f8a3e', [0.75 + Math.cos(a) * 1.6, 7.1, Math.sin(a) * 1.6], [0, -a, -0.45]));
      }
      const lo = merge([part(new C(0.25, 0.3, 7, 3), '#8a6a45', [0.3, 3.5, 0], [0, 0, 0.1]), part(new Cone(3, 1.4, 5), '#2f8a3e', [0.7, 7, 0], [Math.PI, 0, 0])]);
      return [merge(parts), lo];
    }
    case 'broadleaf': {
      const hi = merge([
        part(new C(0.3, 0.45, 2.6, 5), '#6b4a2f', [0, 1.3, 0]),
        part(jitter(new THREE.IcosahedronGeometry(2.6, 1), 0.35, 3), '#4f9a3a', [0, 4.2, 0], [0, 0, 0], [1, 0.85, 1]),
        part(jitter(new THREE.IcosahedronGeometry(1.6, 0), 0.25, 7), '#5fae44', [1.2, 5.0, 0.6]),
      ]);
      const lo = merge([part(new C(0.35, 0.4, 2.6, 3), '#6b4a2f', [0, 1.3, 0]), part(new THREE.IcosahedronGeometry(2.8, 0), '#4f9a3a', [0, 4.2, 0])]);
      return [hi, lo];
    }
    case 'cactus': {
      const g = '#4f8f3f';
      const hi = merge([
        part(new C(0.45, 0.5, 4.5, 6), g, [0, 2.25, 0]),
        part(new C(0.28, 0.3, 1.4, 6), g, [0.75, 2.0, 0], [0, 0, Math.PI / 2]),
        part(new C(0.28, 0.3, 1.6, 6), g, [1.3, 2.8, 0]),
        part(new C(0.25, 0.28, 1.0, 6), g, [-0.65, 2.6, 0], [0, 0, Math.PI / 2]),
        part(new C(0.25, 0.28, 1.2, 6), g, [-1.1, 3.1, 0]),
      ]);
      return [hi, merge([part(new C(0.5, 0.5, 4.5, 4), g, [0, 2.25, 0])])];
    }
    case 'deadTree': {
      const b = '#7a5c44';
      const hi = merge([
        part(new C(0.18, 0.35, 4, 5), b, [0, 2, 0]),
        part(new C(0.08, 0.14, 2, 4), b, [0.6, 3.6, 0], [0, 0, -0.8]),
        part(new C(0.07, 0.12, 1.8, 4), b, [-0.5, 3.2, 0.2], [0.2, 0, 0.9]),
        part(new C(0.06, 0.1, 1.4, 4), b, [0.1, 4.4, -0.5], [-0.7, 0, 0]),
      ]);
      return [hi, merge([part(new C(0.2, 0.3, 4, 3), b, [0, 2, 0])])];
    }
    case 'rock':
      return [
        merge([part(jitter(new THREE.DodecahedronGeometry(1.6, 0), 0.35, 11), '#8a8580', [0, 0.6, 0], [0, 0, 0], [1, 0.7, 1])]),
        merge([part(new THREE.OctahedronGeometry(1.6, 0), '#8a8580', [0, 0.5, 0], [0, 0, 0], [1, 0.6, 1])]),
      ];
    case 'boulder':
      return [
        merge([part(jitter(new THREE.IcosahedronGeometry(3, 1), 0.6, 5), '#b0674a', [0, 1.6, 0], [0, 0, 0], [1, 0.8, 1])]),
        merge([part(new THREE.IcosahedronGeometry(3, 0), '#b0674a', [0, 1.6, 0], [0, 0, 0], [1, 0.8, 1])]),
      ];
    case 'iceRock':
      return [
        merge([part(jitter(new THREE.OctahedronGeometry(2.2, 1), 0.4, 9), '#a9d4ee', [0, 1.2, 0], [0, 0, 0], [1, 1.2, 1])]),
        merge([part(new THREE.OctahedronGeometry(2.2, 0), '#a9d4ee', [0, 1.2, 0])]),
      ];
    case 'mesa': {
      const hi = merge([
        part(jitter(new C(38, 48, 26, 9, 2), 3, 21), '#b5573a', [0, 13, 0]),
        part(jitter(new C(30, 38, 18, 8, 1), 2.5, 22), '#c8683f', [4, 34, 2]),
        part(new C(30, 30, 1.2, 8), '#d98c55', [4, 43.6, 2]),
      ]);
      return [hi, hi];
    }
    case 'building': {
      const hi = merge([
        part(new B(14, 18, 12), '#ffffff', [0, 9, 0]),
        part(new B(14.4, 0.8, 12.4), '#d8d0c4', [0, 18.4, 0]),
        // Window bands (dark strips) on the front and sides.
        ...[4, 8, 12, 16].map((y) => part(new B(14.1, 1.4, 12.1), '#3a4a6a', [0, y, 0])),
        part(new B(3, 3, 3), '#9aa0a8', [3, 20, -2]),
      ]);
      const lo = merge([part(new B(14, 18.8, 12), '#dddddd', [0, 9.4, 0])]);
      return [hi, lo];
    }
    case 'tower': {
      const hi = merge([
        part(new B(16, 60, 16), '#ffffff', [0, 30, 0]),
        ...[8, 16, 24, 32, 40, 48, 56].map((y) => part(new B(16.1, 2.2, 16.1), '#2f4466', [0, y, 0])),
        part(new C(0.3, 0.3, 10, 4), '#cccccc', [3, 65, 3]),
      ]);
      return [hi, merge([part(new B(16, 60, 16), '#cfcfcf', [0, 30, 0])])];
    }
    case 'house': {
      const roof = new Cone(7.2, 4, 4);
      const hi = merge([
        part(new B(9, 5, 8), '#ffffff', [0, 2.5, 0]),
        part(roof, '#c0533a', [0, 7, 0], [0, Math.PI / 4, 0], [1, 1, 0.9]),
        part(new B(1.6, 2.6, 0.2), '#6b4a2f', [0, 1.3, 4.05]),
        part(new B(1.6, 1.4, 0.2), '#7fb4e0', [-2.8, 2.8, 4.05]),
        part(new B(1.6, 1.4, 0.2), '#7fb4e0', [2.8, 2.8, 4.05]),
      ]);
      return [hi, merge([part(new B(9, 5, 8), '#e8e0d4', [0, 2.5, 0]), part(new Cone(7, 4, 4), '#c0533a', [0, 7, 0], [0, Math.PI / 4, 0])])];
    }
    case 'lamp': {
      const hi = merge([
        part(new C(0.12, 0.16, 6, 5), '#3a3d45', [0, 3, 0]),
        part(new B(0.2, 0.2, 1.6), '#3a3d45', [0, 6, -0.7]),
        part(new B(0.5, 0.25, 0.8), '#fff2b0', [0, 5.85, -1.4]),
      ]);
      return [hi, merge([part(new C(0.15, 0.15, 6, 3), '#3a3d45', [0, 3, 0])])];
    }
    case 'crate':
      return [merge([part(new B(2, 2, 2), '#b5853f', [0, 1, 0])]), merge([part(new B(2, 2, 2), '#b5853f', [0, 1, 0])])];
    case 'cone': {
      const hi = merge([
        part(new B(0.7, 0.08, 0.7), '#ff6a1c', [0, 0.04, 0]),
        part(new Cone(0.3, 0.9, 8), '#ff6a1c', [0, 0.5, 0]),
        part(new C(0.19, 0.24, 0.16, 8), '#ffffff', [0, 0.55, 0]),
      ]);
      return [hi, merge([part(new Cone(0.3, 0.9, 4), '#ff6a1c', [0, 0.45, 0])])];
    }
    case 'skyscraper': {
      const hi = merge([
        part(new B(18, 70, 18), '#2a2742', [0, 35, 0]),
        part(new B(19, 1.2, 19), '#1c1a2c', [0, 70.6, 0]),
        part(new B(13, 16, 13), '#302c4c', [0, 79, 0]),
        part(new B(13.6, 0.8, 13.6), '#1c1a2c', [0, 87.4, 0]),
        part(new C(0.3, 0.4, 14, 4), '#55506e', [2, 94, 2]),
      ]);
      return [hi, merge([part(new B(18, 86, 18), '#2a2742', [0, 43, 0])])];
    }
    case 'neonSign': {
      const hi = merge([
        part(new C(0.22, 0.28, 8, 5), '#2a2838', [-3.6, 4, 0]),
        part(new C(0.22, 0.28, 8, 5), '#2a2838', [3.6, 4, 0]),
        part(new B(10.4, 4.8, 0.5), '#16141f', [0, 9.6, 0]),
      ]);
      return [hi, merge([part(new B(10.4, 4.8, 0.5), '#16141f', [0, 9.6, 0]), part(new B(0.4, 8, 0.4), '#2a2838', [0, 4, 0])])];
    }
    case 'snowman': {
      const hi = merge([
        part(new THREE.IcosahedronGeometry(0.9, 1), '#f8fbff', [0, 0.8, 0]),
        part(new THREE.IcosahedronGeometry(0.65, 1), '#f8fbff', [0, 2.0, 0]),
        part(new THREE.IcosahedronGeometry(0.45, 1), '#f8fbff', [0, 2.9, 0]),
        part(new Cone(0.1, 0.5, 5), '#ff7a1c', [0, 2.9, 0.6], [Math.PI / 2, 0, 0]),
        part(new C(0.35, 0.35, 0.5, 8), '#222222', [0, 3.4, 0]),
        part(new B(1.1, 0.12, 0.3), '#d83a3a', [0, 2.45, 0]),
      ]);
      return [hi, merge([part(new THREE.IcosahedronGeometry(0.9, 0), '#f8fbff', [0, 1.3, 0], [0, 0, 0], [1, 1.6, 1])])];
    }
  }
}

/** Kinds visible from very far away (kept up to the full view distance). */
export const BIG_KINDS = new Set<SceneryKind>(['mesa', 'tower', 'building', 'skyscraper']);

// ------------------------------------------------------------------ night glow

/** Glowing parts drawn on top of scenery at night (additive, tinted per instance). */
export interface GlowPart {
  geo: THREE.BufferGeometry;
  /** Texture to use: lit windows, a neon sign, or none (solid glow). */
  map: 'windows' | 'sign';
}

/** A vertical rectangle facing +z (before `rot`), with UVs scaled by `rep`. */
function glowPlane(w: number, hgt: number, pos: V3, rotY: number, rep: [number, number] = [1, 1]) {
  const g = new THREE.PlaneGeometry(w, hgt);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep[0], uv.getY(i) * rep[1]);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(1, 1, 1)));
  return g.toNonIndexed();
}

/** Four facades around a box (windows), centred at y. */
function facades(w: number, d: number, hgt: number, y: number, rep: [number, number]) {
  const e = 0.08;
  return [
    glowPlane(w, hgt, [0, y, d / 2 + e], 0, rep),
    glowPlane(w, hgt, [0, y, -d / 2 - e], Math.PI, rep),
    glowPlane(d, hgt, [w / 2 + e, y, 0], Math.PI / 2, rep),
    glowPlane(d, hgt, [-w / 2 - e, y, 0], -Math.PI / 2, rep),
  ];
}

/** Thin glowing outline around the top edge of a box. */
function roofOutline(w: number, d: number, y: number, t = 0.35) {
  return [
    new THREE.BoxGeometry(w + t, t, t).translate(0, y, d / 2),
    new THREE.BoxGeometry(w + t, t, t).translate(0, y, -d / 2),
    new THREE.BoxGeometry(t, t, d + t).translate(w / 2, y, 0),
    new THREE.BoxGeometry(t, t, d + t).translate(-w / 2, y, 0),
  ].map((g) => g.toNonIndexed());
}

/**
 * Merge glow pieces into one geometry. Window facades keep their UVs and a
 * white vertex colour; solid pieces (roof outlines, bulbs) get a colour and
 * UVs pointing at the always-white corner of the window texture, so both
 * draw with a single material and one draw call.
 */
function glowMerge(windows: THREE.BufferGeometry[], solid: THREE.BufferGeometry[] = [], solidColor = '#ffffff') {
  const white = new THREE.Color('#ffffff');
  const sc = new THREE.Color(solidColor);
  const prep = (p: THREE.BufferGeometry, c: THREE.Color, fixUv: boolean) => {
    const n = p.attributes.position.count;
    if (fixUv || !p.attributes.uv) {
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { uv[i * 2] = 0.03; uv[i * 2 + 1] = 0.97; }
      p.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    p.setAttribute('color', new THREE.BufferAttribute(col, 3));
    p.deleteAttribute('normal');
    return p;
  };
  const g = mergeGeometries([...windows.map((p) => prep(p, white, false)), ...solid.map((p) => prep(p, sc, true))], false)!;
  g.computeBoundingSphere();
  return g;
}

/** Night-only glowing geometry for a scenery kind (null = nothing glows). */
export function sceneryGlow(kind: SceneryKind): GlowPart[] | null {
  switch (kind) {
    case 'skyscraper':
      return [{
        geo: glowMerge([...facades(18, 18, 66, 35, [1.1, 2.2]), ...facades(13, 13, 14, 79, [0.8, 0.5])],
          [...roofOutline(18.6, 18.6, 71.3), ...roofOutline(13.4, 13.4, 87.9), new THREE.BoxGeometry(0.7, 0.7, 0.7).translate(2, 101, 2).toNonIndexed()], '#ff3d9a'),
        map: 'windows',
      }];
    case 'tower':
      return [{ geo: glowMerge(facades(16, 16, 56, 30, [1, 2]), roofOutline(16.4, 16.4, 60.2), '#22d3ee'), map: 'windows' }];
    case 'building':
      return [{ geo: glowMerge(facades(14, 12, 16, 9, [0.9, 0.6]), roofOutline(14.6, 12.6, 18.9, 0.3), '#b18cff'), map: 'windows' }];
    case 'neonSign':
      return [{ geo: glowMerge([glowPlane(9.8, 4.2, [0, 9.6, 0.3], 0), glowPlane(9.8, 4.2, [0, 9.6, -0.3], Math.PI)]), map: 'sign' }];
    case 'lamp':
      return [{ geo: glowMerge([], [new THREE.BoxGeometry(0.55, 0.2, 0.85).translate(0, 5.78, -1.4).toNonIndexed()], '#ffcf8a'), map: 'windows' }];
    default:
      return null;
  }
}

let signTex: THREE.Texture | null = null;
/** Neon sign face: glowing border + chevrons + "TURBO" lettering (tinted per sign). */
export function signTexture(): THREE.Texture {
  if (signTex) return signTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 110;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 110);
  g.shadowColor = '#fff';
  g.shadowBlur = 10;
  g.strokeStyle = '#fff';
  g.lineWidth = 5;
  g.strokeRect(8, 8, 240, 94);
  g.font = 'italic 900 50px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3;
  g.strokeText('TURBO', 150, 57);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillText('TURBO', 150, 57);
  g.lineWidth = 5;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    g.moveTo(26 + k * 18, 30);
    g.lineTo(44 + k * 18, 55);
    g.lineTo(26 + k * 18, 80);
    g.stroke();
  }
  signTex = new THREE.CanvasTexture(c);
  signTex.colorSpace = THREE.SRGBColorSpace;
  return signTex;
}

// ------------------------------------------------------------------ items

export function itemBoxTexture(): THREE.CanvasTexture {
  // Neon glass cube face: dark tinted glass, glowing gradient frame, "?" glyph.
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 128, 128);
  bg.addColorStop(0, '#2a0f4a');
  bg.addColorStop(1, '#0a1f3f');
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 128);
  const frame = g.createLinearGradient(0, 0, 128, 128);
  frame.addColorStop(0, '#ff3d9a');
  frame.addColorStop(0.5, '#ffd23f');
  frame.addColorStop(1, '#22d3ee');
  g.shadowColor = '#fff';
  g.shadowBlur = 8;
  g.strokeStyle = frame;
  g.lineWidth = 9;
  g.strokeRect(7, 7, 114, 114);
  g.fillStyle = '#ffffff';
  g.font = '900 78px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = '#22d3ee';
  g.shadowBlur = 14;
  g.fillText('?', 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function missileGeometry() {
  return merge([
    part(new C(0.25, 0.25, 1.6, 8), '#eeeeee', [0, 0, 0], [Math.PI / 2, 0, 0]),
    part(new Cone(0.25, 0.6, 8), '#ff4d4d', [0, 0, 1.1], [Math.PI / 2, 0, 0]),
    part(new B(1.0, 0.06, 0.4), '#ff4d4d', [0, 0, -0.6]),
    part(new B(0.06, 1.0, 0.4), '#ff4d4d', [0, 0, -0.6]),
  ]);
}
