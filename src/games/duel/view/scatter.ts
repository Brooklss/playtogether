/**
 * What lies about on a floor: rubble, gravel, bolts, scraps. Thousands of small
 * pieces placed by rule from a seed (in clumps, thicker towards the edges, none
 * where the heroes tread), all of them one shape drawn once, each with its own
 * place, size, turn and surface (an instanced mesh: one draw call).
 *
 * They take the photographed surfaces of the set and the light worked out for
 * the floor under them, so they sit in the stage's light and show in its mirror.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { isMobile } from '../../../platform/render/quality';
import type { Bin } from './bin';
import { MEAN, SCALES, SURFACES } from './realkit';
import { rng } from './sprites';
import { TAIL, type StageUniforms } from './stagekit';

export interface Bit {
  surf: (typeof SURFACES)[number]; tint: string;
  /** Smallest and biggest, metres; most are small. */
  size: [number, number];
  /** 0 = a lump … 1 = a flat flake. */
  flat: number;
  /** How many of these among all (any scale). */
  share: number;
  /** Long thin pieces (rods, splinters): length over width. */
  long?: number;
}
export interface ScatterLook {
  seed: number;
  /** How many on the Medium preset's density of 0.7 … High's 1. */
  n: number;
  bits: Bit[];
  /** Where: x from, to; z from (far), to (near). */
  area: [number, number, number, number];
  /** 0 = evenly … 1 = in heaps with bare floor between. */
  clump: number;
  /** More of it towards the far edge and the two ends (0 … 1). */
  edges?: number;
  /** Nothing here: x, z, radius. */
  avoid?: [number, number, number][];
  /** Rows of bolt heads instead of chance: metres between rows along x and z (they follow the floor's seams). */
  rows?: [number, number];
}

/** The strip the heroes walk on stays clear (half its depth, metres). */
const LANE = 0.85;

/** One irregular stone, the same for every piece. */
function stone(bin: Bin): THREE.BufferGeometry {
  const g = bin.add(new THREE.IcosahedronGeometry(1, 0)), P = g.getAttribute('position');
  for (let i = 0; i < P.count; i++) {
    // (the same push for every copy of a corner, so the faces stay joined)
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), h = Math.sin(Math.round(x * 7) * 12.9898 + Math.round(y * 7) * 78.233 + Math.round(z * 7) * 37.719) * 43758.5453, k = 0.72 + 0.5 * (h - Math.floor(h));
    P.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}

export function scatter(core: RenderCore, bin: Bin, u: StageUniforms, floor: THREE.Mesh, o: ScatterLook): THREE.InstancedMesh {
  const r = rng(o.seed), low = core.preset.name === 'low', want = Math.max(8, Math.round(o.n * core.preset.sceneryDensity / 0.7 * (low ? 0.6 : 1) * (isMobile() ? 0.5 : 1)));
  const [x0, x1, z0, z1] = o.area, total = o.bits.reduce((s, b) => s + b.share, 0), edges = o.edges ?? 0;
  // Heaps: a few middles, each with its reach.
  const heaps = Array.from({ length: 5 + Math.floor(r() * 5) }, () => [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0), 0.8 + r() * 2.6]);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), c = new THREE.Color();
  const mats: number[] = [], tone: number[] = [];
  const put = (x: number, z: number, b: Bit, yaw: number) => {
    const size = (b.size[0] + (b.size[1] - b.size[0]) * Math.pow(r(), 3.2)) * (z > 0 ? 0.5 : 1), long = b.long ?? 1, sy = size * (1 - 0.86 * b.flat) * (0.6 + 0.6 * r());
    s.set(size * long, sy, size * (0.6 + 0.5 * r()));
    // Lumps lie as they fell; flakes and rods lie flat.
    const tilt = (1 - b.flat) * (long > 1.5 ? 0.12 : 0.7);
    q.setFromEuler(e.set((r() - 0.5) * tilt, yaw, (r() - 0.5) * tilt));
    m.compose(p.set(x, sy * 0.42, z), q, s);
    mats.push(...m.elements);
    c.set(b.tint).multiplyScalar(0.7 + 0.6 * r());
    tone.push(c.r, c.g, c.b, SURFACES.indexOf(b.surf));
  };
  const pick = () => { let k = r() * total; for (const b of o.bits) { k -= b.share; if (k <= 0) return b; } return o.bits[0]; };
  const free = (x: number, z: number) => Math.abs(z) > LANE && !o.avoid?.some(([ax, az, ar]) => (x - ax) * (x - ax) + (z - az) * (z - az) < ar * ar);

  if (o.rows) {
    const [dx, dz] = o.rows;
    for (let x = Math.ceil(x0 / dx) * dx; x <= x1; x += dx) for (let z = Math.ceil(z0 / dz) * dz; z <= z1; z += dz) {
      // Along every seam, a head each hand's width; a few are missing.
      for (let i = -3; i <= 3; i++) { if (r() < 0.06) continue; const X = x + i * dx / 7, Z = z + (r() - 0.5) * 0.004; if (free(X, Z)) put(X, Z, o.bits[0], r() * 6.28); }
    }
  }
  for (let tries = 0, made = 0; made < want && tries < want * 30 && !o.rows; tries++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
    if (!free(x, z)) continue;
    let near = 0; for (const [hx, hz, hr] of heaps) near = Math.max(near, Math.exp(-((x - hx) * (x - hx) + (z - hz) * (z - hz)) / (hr * hr)));
    const rim = Math.max(1 - (z - z0) / Math.max(0.5, (z1 - z0) * 0.35), 1 - (Math.min(x - x0, x1 - x) / Math.max(0.5, (x1 - x0) * 0.12)), 0);
    const chance = (1 - o.clump) + o.clump * near * 1.6 + edges * Math.max(0, Math.min(1, rim)) * 0.9;
    if (r() > chance * (z > 0 ? 0.55 : 1)) continue;
    put(x, z, pick(), r() * 6.28); made++;
  }

  const geo = stone(bin), n = mats.length / 16;
  geo.setAttribute('tone', bin.add(new THREE.InstancedBufferAttribute(new Float32Array(tone), 4)) as THREE.InstancedBufferAttribute);
  const fu = (floor.material as THREE.ShaderMaterial).uniforms;
  const mat = bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, uLit: fu.uLit, uRect: fu.uRect },
    vertexShader: /* glsl */ `attribute vec4 tone; uniform vec2 uFogK; varying vec3 vP; varying vec4 vT; varying float vF;
      void main() { vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vP = w.xyz; vT = tone; vF = 1.0 - exp(-max(0.0, -w.z - uFogK.x) * uFogK.y); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `precision highp sampler2DArray;
      uniform sampler2DArray uSurfA; uniform sampler2D uLit; uniform vec4 uRect, uHero[2]; uniform vec3 uFog, uFlash, uLampB, uHot; uniform float uDim, uMain, uHeat, uHotK;
      ${SCALES}
      varying vec3 vP; varying vec4 vT; varying float vF;
      vec3 hotter(vec3 c) { return mix(c, mix(c * uHot, uHot * dot(c, vec3(0.35, 0.45, 0.2)), uHotK), smoothstep(0.5, 2.0, uHeat)); }
      void main() {
        // Every face is flat: its slope tells which way it looks.
        vec3 N = normalize(cross(dFdx(vP), dFdy(vP))), an = abs(N); int layer = int(vT.a + 0.5);
        vec2 g = an.y > max(an.x, an.z) ? vP.xz : an.x > an.z ? vP.zy : vP.xy;
        vec4 A = texture(uSurfA, vec3(g * SCALE[layer], float(layer)));
        vec4 E = texture2D(uLit, (vP.xz - uRect.xy) * uRect.zw);
        // The light the floor gets there, mostly from above; and darker where a piece meets the ground and where a hero stands over it.
        float up = 0.32 + 0.68 * (N.y * 0.5 + 0.5), foot = 0.4 + 0.6 * smoothstep(0.0, 0.035, vP.y), near = 1.0;
        for (int i = 0; i < 2; i++) { vec4 h = uHero[i]; if (h.w < 0.5) continue; vec2 b = (vP.xz - vec2(h.x, 0.0)) * vec2(1.15, 2.2); near *= 1.0 - 0.5 * exp(-max(0.0, h.y) * 1.3) * exp(-dot(b, b) * 1.6); }
        vec3 c = vT.rgb * A.rgb * ${(1 / MEAN).toFixed(3)} * (hotter(E.rgb) * uMain + uLampB * E.a + uFlash * 0.8) * up * foot * near * A.a;
        c = mix(c, uFog + uFlash * 0.2, vF) * uDim * (1.0 - 0.8 * smoothstep(1.4, 8.0, vP.z));
        gl_FragColor = vec4(c, 1.0);${TAIL}}`,
  }));
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.instanceMatrix.array.set(mats); mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  mesh.userData.pieces = n;
  return mesh;
}
