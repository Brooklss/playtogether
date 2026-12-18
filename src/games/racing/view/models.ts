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
export const BIG_KINDS = new Set<SceneryKind>(['mesa', 'tower', 'building']);

// ------------------------------------------------------------------ cars

export interface CarModel {
  root: THREE.Group;
  body: THREE.Mesh;
  /** Pivot groups for the wheels: [FL, FR, RL, RR]. */
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  shield: THREE.Mesh;
  flame: THREE.Mesh;
  blob: THREE.Mesh;
  /** Things that tilt with the chassis (body + driver). */
  chassis: THREE.Group;
}

let carGeos: { body: THREE.BufferGeometry; detail: THREE.BufferGeometry; wheel: THREE.BufferGeometry } | null = null;

function carGeometries() {
  if (carGeos) return carGeos;
  // White parts get tinted with the player's colour by the material.
  const body = merge([
    part(new B(1.7, 0.45, 3.2), '#ffffff', [0, 0.55, 0]),
    part(new B(1.3, 0.35, 1.2), '#ffffff', [0, 0.6, 1.9], [0.15, 0, 0]),
    part(new B(2.3, 0.35, 1.0), '#ffffff', [0, 0.5, -0.2]),
    part(new B(1.9, 0.08, 0.6), '#ffffff', [0, 1.35, -1.75]),
    part(new B(0.5, 0.36, 0.25), '#ffffff', [0, 0.9, 2.25]),
  ]);
  const detail = merge([
    // seat + driver
    part(new B(0.9, 0.6, 0.3), '#222428', [0, 1.0, -0.55], [-0.2, 0, 0]),
    part(new C(0.38, 0.45, 0.6, 7), '#2a2d36', [0, 1.15, -0.25]),
    part(new THREE.IcosahedronGeometry(0.36, 1), '#f4f4f4', [0, 1.7, -0.2]),
    part(new B(0.5, 0.16, 0.1), '#1a2233', [0, 1.72, 0.12]),
    // steering wheel
    part(new THREE.TorusGeometry(0.2, 0.04, 4, 8), '#111111', [0, 1.15, 0.35], [-0.9, 0, 0]),
    // wing struts, exhausts, front bumper
    part(new B(0.08, 0.5, 0.08), '#333333', [0.6, 1.1, -1.7]),
    part(new B(0.08, 0.5, 0.08), '#333333', [-0.6, 1.1, -1.7]),
    part(new C(0.12, 0.14, 0.5, 6), '#9a9aa0', [0.35, 0.65, -1.75], [Math.PI / 2, 0, 0]),
    part(new C(0.12, 0.14, 0.5, 6), '#9a9aa0', [-0.35, 0.65, -1.75], [Math.PI / 2, 0, 0]),
    part(new B(2.0, 0.2, 0.3), '#2a2a2a', [0, 0.35, 2.45]),
    part(new B(0.8, 0.12, 0.02), '#ffef9a', [0, 0.62, 2.53]),
  ]);
  const wheel = merge([
    part(new C(0.42, 0.42, 0.45, 10), '#1c1c1f', [0, 0, 0], [0, 0, Math.PI / 2]),
    part(new C(0.22, 0.22, 0.47, 6), '#b8bcc4', [0, 0, 0], [0, 0, Math.PI / 2]),
  ]);
  carGeos = { body, detail, wheel };
  return carGeos;
}

export function buildCar(bodyMat: THREE.Material, detailMat: THREE.Material, castShadow: boolean): CarModel {
  const g = carGeometries();
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const body = new THREE.Mesh(g.body, bodyMat);
  const detail = new THREE.Mesh(g.detail, detailMat);
  chassis.add(body, detail);
  body.castShadow = detail.castShadow = castShadow;
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const positions: V3[] = [[0.98, 0.42, 1.25], [-0.98, 0.42, 1.25], [1.0, 0.42, -1.2], [-1.0, 0.42, -1.2]];
  positions.forEach((p, i) => {
    const pivot = new THREE.Object3D();
    pivot.position.set(...p);
    const w = new THREE.Mesh(g.wheel, detailMat);
    w.castShadow = castShadow;
    if (i >= 2) w.scale.set(1.15, 1.08, 1.08);
    pivot.add(w);
    chassis.add(pivot);
    wheels.push(w);
    if (i < 2) frontPivots.push(pivot);
  });

  const shield = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.4, 2),
    new THREE.MeshBasicMaterial({ color: 0x66aaff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  shield.position.y = 0.9;
  shield.visible = false;
  root.add(shield);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 1.6, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0.65, -2.6);
  flame.visible = false;
  chassis.add(flame);

  // Blob shadow (used when real-time shadows are off).
  const blob = new THREE.Mesh(new THREE.CircleGeometry(1.9, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.scale.set(1, 1.5, 1);
  blob.renderOrder = 1;
  root.add(blob);
  return { root, body, wheels, frontPivots, shield, flame, blob, chassis };
}

// ------------------------------------------------------------------ items

export function itemBoxTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, '#ff5fa2');
  grad.addColorStop(0.5, '#ffd23f');
  grad.addColorStop(1, '#3a86ff');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);
  g.fillStyle = '#ffffff';
  g.font = 'bold 84px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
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
