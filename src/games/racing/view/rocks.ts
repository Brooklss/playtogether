/**
 * Rocks, mesas and small road props. A boulder starts as a ball, gets split
 * along random planes like real stone and is then weathered with noise.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Atmosphere } from './atmosphere';
import type { Surfaces } from './ground';
import { NOISE, extend, swap } from './shading';

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function wave(x: number, y: number, z: number, s: number) {
  return Math.sin(x * 2.3 + s) * Math.cos(y * 2.9 + s * 1.7) * 0.5 + Math.sin(z * 4.1 + x * 3.3 + s) * 0.27 + Math.cos(y * 7.3 + z * 5.9 + s) * 0.15 + Math.sin(x * 13 + z * 11 + y * 9 + s) * 0.08;
}

/** A boulder about 2 m across (radius 1), sunk slightly into the ground. */
export function boulder(seed: number, detail: number): THREE.BufferGeometry {
  const r = rng(seed);
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw, 1e-4);
  const cuts = Array.from({ length: 15 }, () => {
    const n = new THREE.Vector3(r() - 0.5, (r() - 0.35) * 0.9, r() - 0.5).normalize();
    return { n, d: 0.6 + r() * 0.3 };
  });
  const p = g.attributes.position, v = new THREE.Vector3();
  const sx = 1 + r() * 0.35, sy = 0.68 + r() * 0.25, sz = 0.85 + r() * 0.25;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over * 0.94);
    }
    v.multiplyScalar(1 + wave(v.x, v.y, v.z, seed) * 0.075);
    p.setXYZ(i, v.x * sx, v.y * sy + sy * 0.42, v.z * sz);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Flat-topped table mountain, ~45 m tall. */
export function mesa(detail: number): THREE.BufferGeometry {
  const R = detail ? 30 : 72, H = detail ? 14 : 34;
  const pos: number[] = [], idx: number[] = [];
  // Height profile: scree slope, cliff, ledge, cliff, flat top.
  const prof = (t: number): [number, number] => {
    if (t < 0.3) { const k = t / 0.3; return [58 - 22 * k ** 0.8, -6 + 20 * k]; }
    if (t < 0.55) { const k = (t - 0.3) / 0.25; return [36 - 3 * k, 14 + 15 * k]; }
    if (t < 0.64) { const k = (t - 0.55) / 0.09; return [33 - 5 * k, 29 + 1 * k]; }
    if (t < 0.88) { const k = (t - 0.64) / 0.24; return [28 - 2 * k, 30 + 16 * k]; }
    const k = (t - 0.88) / 0.12;
    return [26 * (1 - k), 46 + 0.7 * Math.sin(k * 3)];
  };
  for (let j = 0; j <= H; j++) for (let i = 0; i <= R; i++) {
    const a = (i / R) * Math.PI * 2, [r, y] = prof(j / H);
    const c = Math.cos(a), s = Math.sin(a);
    // Buttresses and gullies.
    const gully = Math.abs(Math.sin(a * 5 + Math.sin(a * 3) * 1.4)) * 0.6 + Math.abs(Math.sin(a * 13 + 1)) * 0.25;
    const k = r * (0.84 + 0.24 * gully + wave(c * 2, y * 0.05, s * 2, 3) * 0.12);
    pos.push(c * k * 1.15, y + (j > H * 0.3 ? wave(c * 3, 0, s * 3, 9) * 1.2 : 0), s * k * 0.95);
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < R; i++) {
    const a = j * (R + 1) + i, b = a + R + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Stone textured from three sides, with moss, snow or dust settled on top. */
export function rockMaterial(core: RenderCore, sf: Surfaces, atmo: Atmosphere, top: THREE.Color | null, topAmount: number, tile: number): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  return extend(core, m, 'rock', (s) => {
    Object.assign(s.uniforms, {
      tRc: { value: sf.rock.c }, tRn: { value: sf.rock.n }, uTr: { value: sf.tint.rock }, uStrata: { value: sf.strata },
      uTop: { value: top ?? new THREE.Color(0, 0, 0) }, uTopAmt: { value: top ? topAmount : 0 }, uTile: { value: tile },
    });
    s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n varying vec3 vW; varying vec3 vWN; varying float vH;');
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      mat4 rockM = mat4(1.0);
      #ifdef USE_INSTANCING
        rockM = instanceMatrix;
      #endif
      vW = (rockM * vec4(position, 1.0)).xyz; vWN = normalize(mat3(rockM) * normal); vH = vW.y - rockM[3].y;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vWN; varying float vH; uniform sampler2D tRc, tRn; uniform vec3 uTr, uTop; uniform float uStrata, uTopAmt, uTile; ${NOISE}
      vec3 gN; float gR, gAo;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      {
        vec3 N = normalize(vWN), w = pow(abs(N), vec3(4.0)); w /= w.x + w.y + w.z;
        vec3 p = vW / uTile;
        vec3 c = texture2D(tRc, p.zy).rgb * w.x + texture2D(tRc, p.xz).rgb * w.y + texture2D(tRc, p.xy).rgb * w.z;
        vec3 nx = texture2D(tRn, p.zy).rgb, ny = texture2D(tRn, p.xz).rgb, nz = texture2D(tRn, p.xy).rgb;
        vec3 bump = vec3(0.0, nx.y * 2.0 - 1.0, nx.x * 2.0 - 1.0) * w.x + vec3(ny.x * 2.0 - 1.0, 0.0, ny.y * 2.0 - 1.0) * w.y + vec3(nz.x * 2.0 - 1.0, nz.y * 2.0 - 1.0, 0.0) * w.z;
        gN = normalize(N + bump * 0.9);
        float blot = vnoise3(vW * 0.7) * 0.6 + vnoise3(vW * 2.9) * 0.4;
        c *= uTr * mix(0.75, 1.25, blot);
        if (uStrata > 0.5) {
          float y = vW.y + (vnoise(vW.xz * 0.05) - 0.5) * 6.0;
          c *= mix(vec3(0.66, 0.55, 0.52), vec3(1.3, 1.22, 1.1), vnoise(vec2(y * 0.5, 3.0)) * 0.6 + vnoise(vec2(y * 2.1, 9.0)) * 0.4);
        }
        gR = nx.z * w.x + ny.z * w.y + nz.z * w.z;
        float lay = smoothstep(0.55, 0.8, gN.y + (blot - 0.5) * 0.5) * uTopAmt;
        c = mix(c, uTop * (0.8 + blot * 0.4), lay);
        // Damp, dirty and shaded where it meets the ground.
        gAo = 0.45 + 0.55 * smoothstep(-0.1, 0.9, vH);
        diffuseColor.rgb = c * mix(0.6, 1.0, gAo);
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = gR;');
    s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
    s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAo; reflectedLight.indirectSpecular *= gAo;');
    atmo.haze(s);
  });
}

/** Paint every vertex of a shape in one colour and merge several into one. */
export function assemble(parts: [THREE.BufferGeometry, THREE.ColorRepresentation][]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const [g, c] of parts) {
    const q = g.index ? g.toNonIndexed() : g;
    const k = new THREE.Color(c);
    pos.push(...(q.attributes.position.array as Float32Array));
    nor.push(...(q.attributes.normal.array as Float32Array));
    for (let i = 0; i < q.attributes.position.count; i++) col.push(k.r, k.g, k.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function trafficCone(): THREE.BufferGeometry {
  const seg = (r0: number, r1: number, y0: number, y1: number) => new THREE.CylinderGeometry(r1, r0, y1 - y0, 20, 1, true).translate(0, (y0 + y1) / 2, 0);
  const at = (y: number) => 0.165 - (y / 0.74) * 0.135;
  const O = '#d63a08', W = '#dcdcd6';
  return assemble([
    [new THREE.BoxGeometry(0.42, 0.045, 0.42).translate(0, 0.022, 0), '#141414'],
    [seg(at(0.04), at(0.26), 0.04, 0.26), O], [seg(at(0.26), at(0.4), 0.26, 0.4), W], [seg(at(0.4), at(0.5), 0.4, 0.5), O],
    [seg(at(0.5), at(0.58), 0.5, 0.58), W], [seg(at(0.58), at(0.74), 0.58, 0.74), O],
  ]).scale(1.35, 1.35, 1.35);
}

export function snowman(): THREE.BufferGeometry {
  const ball = (r: number, y: number, s: number) => {
    const g = new THREE.SphereGeometry(r, 36, 26), p = g.attributes.position;
    // Rolled by hand: lumpy, never quite round.
    for (let i = 0; i < p.count; i++) { const k = 1 + wave(p.getX(i) * 2, p.getY(i) * 2, p.getZ(i) * 2, s) * 0.05 + wave(p.getX(i) * 9, p.getY(i) * 9, p.getZ(i) * 9, s + 4) * 0.012; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.94 + y, p.getZ(i) * k); }
    g.computeVertexNormals();
    return g;
  };
  const S = '#dfe7f0', K = '#0b0b0c';
  const coal = (x: number, y: number, z: number, r = 0.045): [THREE.BufferGeometry, string] => [new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), K];
  const stick = (s: number): [THREE.BufferGeometry, string] => [new THREE.CylinderGeometry(0.018, 0.03, 1.1, 6).rotateZ(s * -1.05).translate(s * 1.0, 2.05, 0), '#3a2818'];
  return assemble([
    [ball(0.9, 0.72, 1), S], [ball(0.64, 1.86, 2), S], [ball(0.43, 2.7, 3), S],
    [new THREE.ConeGeometry(0.06, 0.42, 10).rotateX(Math.PI / 2).translate(0, 2.7, 0.6), '#d8560c'],
    coal(0.15, 2.83, 0.38), coal(-0.15, 2.83, 0.38), coal(0, 2.05, 0.63), coal(0, 1.82, 0.65), coal(0, 1.58, 0.6),
    ...[-0.18, -0.09, 0, 0.09, 0.18].map((x) => coal(x, 2.53 + Math.abs(x) * 0.35, 0.4, 0.028)),
    stick(1), stick(-1),
    [new THREE.TorusGeometry(0.42, 0.09, 10, 24).rotateX(Math.PI / 2).translate(0, 2.32, 0), '#8c1218'],
    [new THREE.BoxGeometry(0.17, 0.6, 0.06).rotateX(-0.25).translate(0.2, 2.05, 0.56), '#8c1218'],
  ]).scale(0.66, 0.66, 0.66);
}

export function rocket(): THREE.BufferGeometry {
  return assemble([
    [new THREE.CylinderGeometry(0.13, 0.13, 1.3, 16).rotateX(Math.PI / 2), '#c8cacc'],
    [new THREE.ConeGeometry(0.13, 0.4, 16).rotateX(Math.PI / 2).translate(0, 0, 0.85), '#b0140e'],
    [new THREE.CylinderGeometry(0.134, 0.134, 0.08, 16).rotateX(Math.PI / 2).translate(0, 0, 0.35), '#141414'],
    [new THREE.BoxGeometry(0.62, 0.02, 0.26).translate(0, 0, -0.5), '#26282b'], [new THREE.BoxGeometry(0.02, 0.62, 0.26).translate(0, 0, -0.5), '#26282b'],
    [new THREE.CylinderGeometry(0.09, 0.11, 0.14, 12).rotateX(Math.PI / 2).translate(0, 0, -0.7), '#0c0c0c'],
  ]);
}
