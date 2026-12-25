/**
 * The workshop the stages are built with. The whole set of a stage becomes one
 * mesh whose light is worked out once, per vertex, when the stage is built
 * (dozens of coloured lamps for free), and drawn unlit. On top of that, every
 * stage material shares a few live values:
 *   - three effect lights (beams, explosions) that really light set and floor
 *   - `dim` (Crown Arts darken the world, not the heroes), `flash` (lightning)
 *     and `pulse` (failing lamps, the reactor's heartbeat)
 *   - `heat` 0…2 (calm, tense, climax), and the Crown Art's wave of colour that
 *     runs outward from the hero through everything
 * Things that move (a train, a walking machine, rotating rings) are parts of
 * one more mesh: each part follows its own matrix, all in a single draw call.
 * The floor shader also draws the wet or polished reflections, the heroes'
 * soft mirror images and their contact shadows, without extra passes.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Bin } from './bin';
import { MEAN, Occ, SCALES, SURFACES, floorPair, type PlaceLight } from './realkit';
import { rng } from './sprites';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function tex(bin: Bin, w: number, h: number, draw: Draw, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = bin.add(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- shared live values

export const FX_LIGHTS = 3;

export interface StageUniforms {
  [k: string]: THREE.IUniform;
  uTime: { value: number };
  uDim: { value: number };
  uFlash: { value: THREE.Color };
  uPulse: { value: number };
  uFxPos: { value: THREE.Vector4[] };
  uFxCol: { value: THREE.Color[] };
  uNoise: { value: THREE.Texture };
  uFog: { value: THREE.Color };
  /** Fog start distance behind the fight line, and density. */
  uFogK: { value: THREE.Vector2 };
  uHero: { value: THREE.Vector4[] };
  uHeroCol: { value: THREE.Color[] };
  uFeet: { value: THREE.Vector4[] };
  /** How far the fight has escalated: 0 calm, 1 tense, 2 climax (moves smoothly). */
  uHeat: { value: number };
  /** Crown Art: colour × strength, and how far the wave has run (metres). */
  uCrown: { value: THREE.Vector4 };
  uCrownO: { value: THREE.Vector2 };
  /** A searchlight's pool on the ground: x, z, radius, strength. */
  uBeam: { value: THREE.Vector4 };
  /** The main light on the two fighters as it falls on the floor round them: middle x, half width, half depth, strength; and its colour. */
  uPool: { value: THREE.Vector4 }; uPoolC: { value: THREE.Color };
  /** What the whole set is tinted with when the fight reaches its climax. */
  uHot: { value: THREE.Color };
  /** 0 = that tint only multiplies, 1 = colours are replaced by it (an alarm that turns everything red). */
  uHotK: { value: number };
  /** The photographed surfaces, the light of the place (prefiltered) with its strength and number of blur steps. */
  uSurfA: { value: THREE.Texture | null }; uSurfB: { value: THREE.Texture | null }; uEnv: { value: THREE.Texture | null }; uEnvK: { value: THREE.Vector2 };
  /** How far the set's own lamps are up (1 = all on), and the colour of the second circuit (fires, alarms, show light). */
  uMain: { value: number }; uLampB: { value: THREE.Color };
  /** The heroes' shadow: the key light's depth picture, the way into it, and (strength, softness). */
  uShad: { value: THREE.Texture | null }; uShadM: { value: THREE.Matrix4 }; uShadK: { value: THREE.Vector2 };
}

/** GLSL: a colour of the set as the climax tints it. */
const HOT = /* glsl */ `uniform vec3 uHot; uniform float uHeat, uHotK;
vec3 hotter(vec3 c) { return mix(c, mix(c * uHot, uHot * dot(c, vec3(0.35, 0.45, 0.2)), uHotK), smoothstep(0.5, 2.0, uHeat)); }
`;

/** GLSL: how strongly the Crown Art's wave has reached a point of the world. */
export const CROWN = /* glsl */ `uniform vec4 uCrown; uniform vec2 uCrownO;
float crownWave(vec3 p) { float d = length(p - vec3(uCrownO.x, uCrownO.y, 0.0)), e = (d - uCrown.w) / (2.0 + d * 0.1); return smoothstep(0.0, -2.0, e) + 1.4 * exp(-e * e); }
`;

let surface: HTMLCanvasElement | null = null;
/** The picture every stage's surfaces share. Painting it takes a while: do it behind a loading screen; it is kept. */
export function paintSurface(): HTMLCanvasElement { return (surface ??= surfacePicture()); }
function surfaceTexture(bin: Bin): THREE.Texture {
  const t = bin.add(new THREE.CanvasTexture(paintSurface()));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** R = concrete, G = metal panels, B = brick, each centred on mid grey. 512 px = 4 m. */
function surfacePicture(): HTMLCanvasElement {
  const S = 512, r = rng(5);
  const layer = (draw: Draw) => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S); draw(g, S, S); return g.getImageData(0, 0, S, S).data; };
  // Blotches that wrap around the edges, so the picture tiles.
  const blot = (g: CanvasRenderingContext2D, n: number, R0: number, R1: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, R = R0 + r() * (R1 - R0), v = r() < 0.5 ? 0 : 255;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        if (x + dx + R < 0 || x + dx - R > S || y + dy + R < 0 || y + dy - R > S) continue;
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, R);
        gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr; g.fillRect(x + dx - R, y + dy - R, 2 * R, 2 * R);
      }
    }
  };
  const speck = (g: CanvasRenderingContext2D, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); } };
  const a = layer((g) => {
    blot(g, 60, 30, 130, 0.16); blot(g, 120, 6, 30, 0.12); speck(g, 9000, 0.3);
    g.strokeStyle = 'rgba(0,0,0,.55)';
    for (let i = 0; i < 9; i++) { let x = r() * S, y = r() * S, t = r() * 6.28; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { t += (r() - 0.5) * 0.9; x += Math.cos(t) * 11; y += Math.sin(t) * 11; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, h = 40 + r() * 120; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 7, h); }
  });
  const b = layer((g) => {
    blot(g, 40, 30, 110, 0.12); speck(g, 4000, 0.16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const q = S / 4, v = (r() - 0.5) * 0.24; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * q, y * q, q, q);
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(x * q, y * q, q, 3); g.fillRect(x * q, y * q, 3, q);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x * q + 3, y * q + 3, q - 3, 2); g.fillRect(x * q + 3, y * q + 3, 2, q - 3);
      for (const [u, w] of [[12, 12], [q - 12, 12], [12, q - 12], [q - 12, q - 12]]) { g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(x * q + u, y * q + w, 4, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x * q + u - 1, y * q + w - 1, 2, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + r() * 0.2})`; g.lineWidth = 1; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 70, y + (r() - 0.5) * 70); g.stroke(); }
  });
  const c = layer((g) => {
    const rows = 24, bh = S / rows, bw = S / 8;
    for (let y = 0; y < rows; y++) for (let x = -1; x < 9; x++) { const v = (r() - 0.45) * 0.55; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, bw, bh); }
    g.fillStyle = 'rgba(0,0,0,.6)';
    for (let y = 0; y < rows; y++) { g.fillRect(0, y * bh, S, 2.5); for (let x = 0; x < 9; x++) g.fillRect(x * bw + (y % 2 ? bw / 2 : 0), y * bh, 2.5, bh); }
    blot(g, 40, 30, 120, 0.2); speck(g, 5000, 0.2);
  });
  const out = document.createElement('canvas'); out.width = out.height = S;
  const g = out.getContext('2d')!, img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) { img.data[i * 4] = a[i * 4]; img.data[i * 4 + 1] = b[i * 4]; img.data[i * 4 + 2] = c[i * 4]; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return out;
}

export function stageUniforms(bin: Bin): StageUniforms {
  return {
    uTime: { value: 0 }, uDim: { value: 1 }, uFlash: { value: new THREE.Color(0, 0, 0) }, uPulse: { value: 1 },
    uFxPos: { value: Array.from({ length: FX_LIGHTS }, () => new THREE.Vector4(0, -50, 0, 1)) },
    uFxCol: { value: Array.from({ length: FX_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
    uNoise: { value: surfaceTexture(bin) },
    uFog: { value: new THREE.Color() }, uFogK: { value: new THREE.Vector2(10, 0.02) },
    uHero: { value: [new THREE.Vector4(-2, 0, 1.9, 0), new THREE.Vector4(2, 0, 1.9, 0)] },
    uHeroCol: { value: [new THREE.Color(), new THREE.Color()] },
    uFeet: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uHeat: { value: 0 }, uCrown: { value: new THREE.Vector4(0, 0, 0, -20) }, uCrownO: { value: new THREE.Vector2(0, 1) }, uBeam: { value: new THREE.Vector4(0, 0, 3, 0) }, uPool: { value: new THREE.Vector4(0, 3, 2, 0) }, uPoolC: { value: new THREE.Color(1, 1, 1) }, uHot: { value: new THREE.Color(1, 1, 1) }, uHotK: { value: 0 },
    uSurfA: { value: null }, uSurfB: { value: null }, uEnv: { value: null }, uEnvK: { value: new THREE.Vector2(0, 3) }, uMain: { value: 1 }, uLampB: { value: new THREE.Color(0, 0, 0) },
    uShad: { value: null }, uShadM: { value: new THREE.Matrix4() }, uShadK: { value: new THREE.Vector2(0, 0) },
  };
}

export const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/**
 * Put the triangles of a solid mesh in order, nearest to the fight's camera
 * first. What stands behind is then never painted, only to be painted over.
 */
export function nearFirst(idx: number[], pos: ArrayLike<number>): number[] {
  const n = idx.length / 3, far = new Float32Array(n), order = Array.from({ length: n }, (_, i) => i), out = new Array<number>(idx.length);
  for (let t = 0; t < n; t++) {
    let d = 1e9;
    for (let k = 0; k < 3; k++) { const o = idx[t * 3 + k] * 3; d = Math.min(d, (pos[o] * 0.4) ** 2 + (pos[o + 1] - 1.5) ** 2 * 0.2 + (pos[o + 2] - 8) ** 2); }
    far[t] = d;
  }
  order.sort((a, b) => far[a] - far[b]);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) out[t * 3 + k] = idx[order[t] * 3 + k];
  return out;
}

// ---------------------------------------------------------------- the set

/** A lamp of the set. It shines round about, or with `to` and `cone` (degrees to each side) like a spot. `b`: it belongs to the second circuit, whose colour and strength change with the fight (`uLampB`). */
export interface Lamp { p: [number, number, number]; c: string; r: number; k?: number; to?: [number, number, number]; cone?: number; b?: boolean; /** Metres across: how soft its shadows are. */ size?: number; /** How much it shows in the haze (1 = like the others). */ haze?: number }
export interface Bake {
  /** The captured light that fills the shadows, and how strong it is. */
  place: PlaceLight; amb: number;
  /** Direction the main light travels. */
  dir: THREE.Vector3; key: string; keyK: number;
  lamps: Lamp[];
  /** How thick the air is: the lamps' light hangs in it. */
  haze?: number;
  /** Leave out shadows and the darkness near the floor (for things that hang or fly). */
  free?: boolean;
  /** The solid copy of the set; the first thing that is built with this light makes it. */
  occ?: Occ;
}
/**
 * What something is made of. `steel` is painted and worn, `metal` bare,
 * `panel` an old name for steel; `plain` has no picture to speak of.
 */
export type Kind = 'concrete' | 'asphalt' | 'plate' | 'carpet' | 'paint' | 'rust' | 'corr' | 'brick' | 'steel' | 'panel' | 'metal' | 'plain' | 'rubber' | 'glass';
export interface Paint {
  /** The mean colour of the surface. */
  c: string;
  kind?: Kind;
  /** Glows by itself, in colour `c`, this strong. */
  glow?: number;
  /** 0…1: how much it follows the stage's `pulse`. */
  pulse?: number;
  /** Set to change what the kind says: roughness 0…1, metal 0…1. */
  rough?: number; metal?: number;
}
/** Picture, how much of it shows (0…1), roughness (above 0.99: as photographed), metal. */
const KINDS: Record<Kind, [number, number, number, number]> = {
  concrete: [0, 1, 1, 0], asphalt: [1, 1, 1, 0], plate: [2, 1, 1, 0.6], carpet: [3, 1, 1, 0], paint: [4, 1, 1, 0], rust: [5, 1, 0.62, 0.25], corr: [6, 1, 0.6, 0.2], brick: [7, 1, 1, 0],
  steel: [5, 0.42, 0.5, 0.15], panel: [5, 0.42, 0.5, 0.15], metal: [0, 0.5, 0.34, 0.95], plain: [0, 0.6, 0.75, 0], rubber: [0, 0.35, 0.82, 0], glass: [0, 0.1, 0.07, 0],
};
const GLOWS = 200;

const SET_VERT = /* glsl */ `
${CROWN}${HOT}
#ifdef PARTS
attribute float part; uniform mat4 uPart[PARTS];
#endif
attribute vec4 lit, alb, mat, dom; attribute vec3 air;
uniform float uPulse, uMain; uniform vec3 uFlash, uLampB; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; uniform vec2 uFogK; uniform float uKick, uTime;
varying vec3 vE, vT, vP, vLP, vN, vLN, vAir; varying vec4 vM, vL; varying float vF;
void main() {
  #ifdef PARTS
  mat4 M = uPart[int(part + 0.5)]; vec3 p = (M * vec4(position, 1.0)).xyz, nw = normalize(mat3(M) * normal);
  #else
  vec3 p = position, nw = normal;
  #endif
  p.x += uKick * 0.05 * sin(uTime * 70.0 + p.y * 3.0) * min(1.0, p.y);
  vLP = position; vLN = normal; vP = p; vN = nw; vM = vec4(mat.x, mat.yzw / 255.0); vL = dom; vT = alb.rgb;
  if (mat.x > 100.0) { vE = hotter(lit.rgb) * mix(uMain, uPulse, alb.a); vAir = vec3(0.0); }
  else {
    vec3 l = vec3(0.0);
    for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 d = uFxPos[i].xyz - p; float q = dot(d, d), r = uFxPos[i].w; l += uFxCol[i] * (0.25 + 0.75 * max(0.0, dot(nw, d * inversesqrt(q + 0.01)))) * r * r / (q + r * r * 0.35); }
    vE = hotter(lit.rgb) * uMain + uLampB * lit.a + l + uFlash * (0.4 + 0.6 * max(0.0, nw.y) + 0.3 * abs(nw.x)) + uCrown.rgb * crownWave(p) * 0.3;
    vAir = air * uMain;
  }
  vF = 1.0 - exp(-max(0.0, -p.z - uFogK.x) * uFogK.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
/** GLSL: light a place throws onto something shiny. `r` = roughness. */
export const REFLECT = /* glsl */ `uniform samplerCube uEnv; uniform vec2 uEnvK;
vec3 mirrorOf(vec3 R, float r) { return textureLod(uEnv, R, uEnvK.y * r * (2.0 - r)).rgb * uEnvK.x; }
`;
const SET_FRAG = /* glsl */ `precision highp sampler2DArray;
uniform sampler2DArray uSurfA, uSurfB; uniform sampler2D uNoise; uniform vec3 uFog, uFlash; uniform float uDim, uMain;
${SCALES}${REFLECT}
varying vec3 vE, vT, vP, vLP, vN, vLN, vAir; varying vec4 vM, vL; varying float vF;
void main() {
  vec3 c;
  if (vM.x > 100.0) c = vE;
  else {
    vec3 an = abs(vLN), T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 1.0, 0.0); vec2 g;
    if (an.y > max(an.x, an.z)) { g = vec2(vLP.x, -vLP.z); B = vec3(0.0, 0.0, -1.0); } else if (an.x > an.z) { g = vec2(vLP.z, vLP.y); T = vec3(0.0, 0.0, 1.0); } else g = vLP.xy;
    float layer = floor(vM.x + 0.5), show = vM.y; vec3 uv = vec3(g * SCALE[int(layer)], layer);
    vec4 A = texture(uSurfA, uv);
    float big = texture2D(uNoise, g * 0.071 + 0.37).r, dirt = 0.55 + 0.9 * big;
    vec3 a = vT * mix(vec3(1.0), A.rgb * ${(1 / MEAN).toFixed(3)}, show) * dirt;
    #ifdef LOW
    c = a * vE * (0.4 + 0.6 * A.a) * (1.0 - 0.6 * vM.w);
    c += a * vM.w * vE * 0.9;
    #else
    if (vP.z < -11.8) c = a * vE * A.a * (1.0 - 0.5 * vM.w); else {
    vec4 Q = texture(uSurfB, uv);
    vec2 bump = (Q.xy * 2.0 - 1.0) * show; vec3 Ng = normalize(vN), N = normalize(Ng + T * bump.x + B * bump.y), V = normalize(cameraPosition - vP);
    float rough = clamp((vM.z > 0.99 ? Q.z : mix(vM.z, vM.z * (0.55 + 0.75 * Q.z), show)) * (0.82 + 0.36 * big), 0.05, 1.0), metal = vM.w * mix(1.0, smoothstep(0.85, 0.35, Q.z), show * 0.5);
    // Baked light knows where it mostly comes from: bumps turn towards it or away.
    vec3 E = vE * max(0.12, 1.0 + 1.5 * dot(vL.xyz, N - Ng)), F0 = mix(vec3(0.04), a, metal), R = reflect(-V, N);
    float nv = clamp(dot(N, V), 0.0, 1.0), f5 = pow(1.0 - nv, 5.0); vec3 F = F0 + (max(vec3(1.0 - rough), F0) - F0) * f5;
    float p = clamp(2.0 / (rough * rough * rough * rough + 0.004), 2.0, 90.0), k = max(length(vL.xyz), 0.001), lum = dot(vE, vec3(0.3, 0.5, 0.2));
    vec3 spec = mirrorOf(R, rough) * F * min(1.0, vL.w * vL.w + lum * 0.6) * (0.35 + 0.65 * uMain) + vE * F * (p + 2.0) * 0.5 * pow(max(0.0, dot(R, vL.xyz / k)), p) * k;
    c = a * (1.0 - metal) * E * A.a + min(spec, vec3(6.0)) * A.a; }
    #endif
  }
  c = mix(c, uFog + uFlash * 0.2, vF) * uDim + vAir * (0.4 + 0.6 * uDim);
  gl_FragColor = vec4(c, 1.0);${TAIL}}`;

/** What the lamps, the main light and the place give a point: written into `out` as r, g, b, second circuit, direction x, y, z, openness. */
const LUM = (c: THREE.Color) => c.r * 0.3 + c.g * 0.5 + c.b * 0.2;
export function lightUp(b: Bake, x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float32Array, rays = 3) {
  const o = b.occ, free = !!b.free || !o, C = b.place.cube, open = free ? 1 : o.open(x, y, z, nx, ny, nz), ao = open * (0.35 + 0.65 * open), amb = b.amb * ao;
  const ax = nx * nx, ay = ny * ny, az = nz * nz, fx = nx > 0 ? 0 : 3, fy = ny > 0 ? 6 : 9, fz = nz > 0 ? 12 : 15;
  let r = (C[fx] * ax + C[fy] * ay + C[fz] * az) * amb, g = (C[fx + 1] * ax + C[fy + 1] * ay + C[fz + 1] * az) * amb, bl = (C[fx + 2] * ax + C[fy + 2] * ay + C[fz + 2] * az) * amb, second = 0;
  let dx = nx * 0.15 * amb, dy = ny * 0.15 * amb + 0.1 * amb, dz = nz * 0.15 * amb;
  const D = b.dir, dl = Math.hypot(D.x, D.y, D.z), kx = -D.x / dl, ky = -D.y / dl, kz = -D.z / dl, kd = nx * kx + ny * ky + nz * kz;
  if (kd > 0 && b.keyK > 0) {
    let q = 1; if (!free) { q = 0; for (let i = 0; i < rays; i++) { const u = (i / Math.max(1, rays - 1) - 0.5) * 1.4; if (o.clear(x + nx * 0.22, y + ny * 0.22, z + nz * 0.22, x + kx * 14 + u, y + ky * 14, z + kz * 14 - u * 0.7)) q += 1 / rays; } }
    const s = kd * b.keyK * q, c = COL.set(b.key); r += c.r * s; g += c.g * s; bl += c.b * s; const m = LUM(c) * s; dx += kx * m; dy += ky * m; dz += kz * m;
  }
  for (const l of b.lamps) {
    const px = l.p[0] - x, py = l.p[1] - y, pz = l.p[2] - z, q = px * px + py * py + pz * pz, s = 1 / Math.sqrt(q + 0.01), cos = (nx * px + ny * py + nz * pz) * s;
    let f = (cos > 0 ? cos * 0.94 + 0.06 : 0.06 * (1 + cos)) * (l.r * l.r) / (q + l.r * l.r * 0.12) * (l.k ?? 1);
    if (f < 0.006) continue;
    if (l.to) f *= cone(l, -px * s, -py * s, -pz * s);
    if (f < 0.006) continue;
    if (!free) { const e = l.size ?? 0.5; let v = 0; for (let i = 0; i < rays; i++) { const a = i * 2.4 + 0.7, t = e * Math.sqrt((i + 0.3) / rays); if (o.clear(x + nx * 0.22, y + ny * 0.22, z + nz * 0.22, l.p[0] + Math.cos(a) * t, l.p[1] + Math.sin(a * 1.7) * t * 0.5, l.p[2] + Math.sin(a) * t)) v++; } f *= 0.05 + 0.95 * v / rays; }
    const c = COL.set(l.c);
    if (l.b) second += f; else { r += c.r * f; g += c.g * f; bl += c.b * f; const m = LUM(c) * f; dx += px * s * m; dy += py * s * m; dz += pz * s * m; }
  }
  const total = r * 0.3 + g * 0.5 + bl * 0.2 + 1e-4;
  out[0] = r; out[1] = g; out[2] = bl; out[3] = second; out[4] = dx / total; out[5] = dy / total; out[6] = dz / total; out[7] = open;
}
const COL = new THREE.Color();
function cone(l: Lamp, dx: number, dy: number, dz: number) {
  const t = l.to!, ax = t[0] - l.p[0], ay = t[1] - l.p[1], az = t[2] - l.p[2], L = Math.hypot(ax, ay, az) || 1, c = (dx * ax + dy * ay + dz * az) / L, out = Math.cos((l.cone ?? 30) * Math.PI / 180), k = Math.max(0, Math.min(1, (c - out) / ((1 - out) * 0.6)));
  return k * k * (3 - 2 * k);
}
/** Light that hangs in the air between the viewer and a point. */
function airLight(b: Bake, x: number, y: number, z: number, out: Float32Array, at: number) {
  const cx = Math.max(-6, Math.min(6, x * 0.45)), cy = 1.3, cz = 9, dx = x - cx, dy = y - cy, dz = z - cz, L = Math.hypot(dx, dy, dz), n = 12, st = Math.min(40, L) / n, h = b.haze ?? 0;
  let r = 0, g = 0, bl = 0;
  if (h > 0) for (const l of b.lamps) {
    if (l.b || l.haze === 0) continue;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * st / L, X = l.p[0] - cx - dx * t, Y = l.p[1] - cy - dy * t, Z = l.p[2] - cz - dz * t, q = X * X + Y * Y + Z * Z; let f = 1 / (q + 0.6);
      if (l.to) { const s = 1 / Math.sqrt(q + 0.01); f *= cone(l, -X * s, -Y * s, -Z * s); }
      sum += f;
    }
    const c = COL.set(l.c), f = sum * st * h * l.r * l.r * (l.k ?? 1) * (l.haze ?? 1) * 0.02; r += c.r * f; g += c.g * f; bl += c.b * f;
  }
  out[at] = r; out[at + 1] = g; out[at + 2] = bl;
}

export class SetKit {
  private pos: number[] = []; private nor: number[] = []; private alb: number[] = []; private mat: number[] = []; private glow: number[] = []; private part: number[] = []; private thin: number[] = []; private idx: number[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private nm = new THREE.Matrix3(); private col = new THREE.Color();
  private parent: THREE.Matrix4 | null = null;
  /** Which moving part new pieces belong to (only matters when built with `parts`). */
  now = 0;
  /** While true, new pieces throw no shadow (wires, rails, glass). */
  sheer = false;

  /** `low`: a cheaper surface, for the Low preset. */
  constructor(private bin: Bin, private u: StageUniforms, private low = false) {}

  /** Everything added inside `fn` is moved by this transform (props built around their own origin). */
  at(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void, scale = 1) {
    const old = this.parent;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(scale, scale, scale));
    this.parent = old ? old.clone().multiply(m) : m;
    fn();
    this.parent = old;
  }

  add(geo: THREE.BufferGeometry, p: Paint, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    if (this.parent) this.m.premultiply(this.parent);
    this.nm.getNormalMatrix(this.m);
    const P = geo.getAttribute('position'), N = geo.getAttribute('normal'), base = this.pos.length / 3;
    this.col.set(p.c);
    const k = KINDS[p.kind ?? (p.glow ? 'plain' : 'concrete')], b = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255), thin = this.sheer || p.glow || p.kind === 'glass' ? 1 : 0;
    const mat = p.glow ? [GLOWS, 0, 0, 0] : [k[0], b(k[1]), b(p.rough ?? k[2]), b(p.metal ?? k[3])];
    for (let i = 0; i < P.count; i++) {
      this.v.fromBufferAttribute(P, i).applyMatrix4(this.m); this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(N, i).applyMatrix3(this.nm).normalize(); this.nor.push(this.v.x, this.v.y, this.v.z);
      this.alb.push(this.col.r, this.col.g, this.col.b, p.pulse ?? 0); this.mat.push(mat[0], mat[1], mat[2], mat[3]);
      this.glow.push(p.glow ?? 0); this.part.push(this.now); this.thin.push(thin);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    geo.dispose();
    return this;
  }

  /** A box standing on `y`, cut finely enough for lamps and shadows to show on it. */
  box(p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    const cut = this.parent || z > -9 ? 1.0 : 2.2, n = (v: number) => (p.glow ? 1 : Math.max(1, Math.min(36, Math.ceil(v / cut))));
    return this.add(new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d)), p, x, y + h / 2, z, rx, ry, rz);
  }
  cyl(p: Paint, x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 12, rx = 0, ry = 0, rz = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg, Math.max(1, Math.min(12, Math.ceil(h / 1.3)))), p, x, y + h / 2, z, rx, ry, rz);
  }
  /** A round bar between two points. */
  bar(p: Paint, a: [number, number, number], b: [number, number, number], r: number, seg = 6) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, L, seg, Math.max(1, Math.min(14, Math.ceil(L / 1.3))), true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    const mid = A.add(B).multiplyScalar(0.5), was = this.sheer; if (r < 0.055) this.sheer = true;
    this.add(g, p, mid.x, mid.y, mid.z); this.sheer = was;
    return this;
  }
  /** A steel beam with an I-shaped section between two points; `w` its width, `up` 0 = standing on edge. */
  beam(p: Paint, a: [number, number, number], b: [number, number, number], w: number) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), B.clone().sub(A).normalize()), mid = A.add(B).multiplyScalar(0.5), n = Math.max(1, Math.min(8, Math.ceil(L / 3)));
    for (const [y, h, d] of [[0, w, w * 0.14], [w * 0.47, w * 0.12, w * 0.7], [-w * 0.47, w * 0.12, w * 0.7]]) this.add(new THREE.BoxGeometry(L, h, d, n, 1, 1).translate(0, y, 0).applyQuaternion(q), p, mid.x, mid.y, mid.z);
    return this;
  }
  /** A square lattice girder from x0 to x1, like the ones stage lights hang from. */
  truss(p: Paint, x0: number, x1: number, y: number, z: number, s: number, bay = s * 1.5) {
    const h = s / 2, was = this.sheer; this.sheer = true;
    for (const [a, b] of [[-h, -h], [h, -h], [-h, h], [h, h]]) this.bar(p, [x0, y + a, z + b], [x1, y + a, z + b], s * 0.07, 5);
    let k = 0; for (let x = x0; x < x1 - 0.01; x += bay, k++) { const e = Math.min(x1, x + bay), u = k % 2 ? 1 : -1; this.bar(p, [x, y + h * u, z + h], [e, y - h * u, z + h], s * 0.04, 3); this.bar(p, [x, y + h * u, z - h], [e, y - h * u, z - h], s * 0.04, 3); this.bar(p, [x, y - h, z - h], [e, y - h, z + h], s * 0.035, 3); }
    this.sheer = was;
    return this;
  }
  /** A cable hanging between two points. */
  cable(p: Paint, a: [number, number, number], b: [number, number, number], sag: number, r = 0.03) {
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2), new THREE.Vector3(...b)), was = this.sheer;
    this.sheer = true; this.add(new THREE.TubeGeometry(c, 14, r, 5), p); this.sheer = was;
    return this;
  }

  get triangles() { return this.idx.length / 3; }

  /** `parts`: one matrix per moving part, changed freely every frame. */
  build(light: Bake, kick?: THREE.IUniform<number>, parts?: THREE.Matrix4[]): THREE.Mesh {
    const n = this.pos.length / 3, P = this.pos, N = this.nor;
    if (!light.occ && !light.free) (light.occ = new Occ()).mark(P, this.idx, (v) => this.thin[v] > 0);
    const lit = new Float32Array(n * 4), dom = new Int8Array(n * 4), air = new Uint8Array(n * 3), out = new Float32Array(8), ar = new Float32Array(3);
    for (let i = 0; i < n; i++) {
      const e = this.glow[i], x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      if (e > 0) { for (let c = 0; c < 3; c++) lit[i * 4 + c] = this.alb[i * 4 + c] * e; continue; }
      lightUp(light, x, y, z, N[i * 3], N[i * 3 + 1], N[i * 3 + 2], out, z < -13 ? 1 : 3);
      lit.set([out[0], out[1], out[2], out[3]], i * 4);
      dom[i * 4] = Math.max(-127, Math.min(127, out[4] * 127)); dom[i * 4 + 1] = Math.max(-127, Math.min(127, out[5] * 127)); dom[i * 4 + 2] = Math.max(-127, Math.min(127, out[6] * 127)); dom[i * 4 + 3] = out[7] * 127;
      if (light.haze && !this.low) { airLight(light, x, y, z, ar, 0); for (let c = 0; c < 3; c++) air[i * 3 + c] = Math.min(255, ar[c] * 255); }
    }
    const geo = this.bin.add(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N.map((v) => Math.round(v * 127))), 3, true));
    geo.setAttribute('lit', new THREE.BufferAttribute(lit, 4));
    geo.setAttribute('alb', new THREE.BufferAttribute(new Uint8Array(this.alb.map((v) => Math.min(255, Math.round(v * 255)))), 4, true));
    geo.setAttribute('mat', new THREE.BufferAttribute(new Uint8Array(this.mat), 4));
    geo.setAttribute('dom', new THREE.BufferAttribute(dom, 4, true));
    geo.setAttribute('air', new THREE.BufferAttribute(air, 3, true));
    if (parts) geo.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(this.part), 1));
    const idx = parts ? this.idx : nearFirst(this.idx, P);
    geo.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
    const mat = this.bin.add(new THREE.ShaderMaterial({ uniforms: { ...this.u, uKick: kick ?? { value: 0 }, ...(parts ? { uPart: { value: parts } } : {}) }, defines: { ...(parts ? { PARTS: parts.length } : {}), ...(this.low ? { LOW: 1 } : {}) }, vertexShader: SET_VERT, fragmentShader: SET_FRAG }));
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    return m;
  }
}

// ---------------------------------------------------------------- the sky

export interface SkyLook {
  top: string; mid: string; low: string; cloud: string; cloudK: number; drift: number;
  /** The same four colours when the fight reaches its climax. */
  hot: [string, string, string, string];
  sun?: { x: number; y: number; c: string; r: number };
}

/** A big painted sheet behind everything: gradient, two layers of moving clouds lit from below, an optional low sun or moon. */
export function sky(bin: Bin, u: StageUniforms, s: SkyLook): THREE.Mesh {
  const geo = bin.add(new THREE.PlaneGeometry(640, 300)), c = (v: string) => ({ value: new THREE.Color(v) });
  const mat = bin.add(new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: { ...u, uTop: c(s.top), uMid: c(s.mid), uLow: c(s.low), uCloud: c(s.cloud), uTop2: c(s.hot[0]), uMid2: c(s.hot[1]), uLow2: c(s.hot[2]), uCloud2: c(s.hot[3]), uK: { value: new THREE.Vector2(s.cloudK, s.drift) }, uSun: { value: new THREE.Vector3(s.sun?.x ?? 0, s.sun?.y ?? 0, s.sun?.r ?? 0) }, uSunC: c(s.sun?.c ?? '#000') },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uTop, uMid, uLow, uCloud, uTop2, uMid2, uLow2, uCloud2, uFlash, uSun, uSunC; uniform vec2 uK; uniform vec4 uCrown; uniform float uTime, uDim, uHeat; varying vec2 vP;
      void main() {
        float h = clamp(vP.y / 95.0, 0.0, 1.0), ht = smoothstep(0.4, 2.0, uHeat);
        vec3 lo = mix(uLow, uLow2, ht), c = mix(lo, mix(uMid, uMid2, ht), smoothstep(0.0, 0.3, h)); c = mix(c, mix(uTop, uTop2, ht), smoothstep(0.22, 1.0, h));
        ${s.sun ? 'float d = length(vP - uSun.xy); vec3 sun = uSunC * (smoothstep(uSun.z, uSun.z * 0.93, d) * 2.0 + exp(-d / (uSun.z * 3.0)) * 0.9); c += sun;' : ''}
        // Clouds get smaller towards the horizon, like a real ceiling.
        float per = 1.0 / (0.25 + h), t = uTime * uK.y;
        vec2 q = vec2(vP.x * 0.0011 * per + t, per * 0.16);
        float n = texture2D(uNoise, q).r * 0.55 + texture2D(uNoise, q * vec2(2.1, 2.6) + vec2(t * 1.7, 0.3)).r * 0.3 + texture2D(uNoise, q * 5.3 + vec2(t * 2.6, 0.7)).r * 0.15;
        float cover = 0.5 - 0.06 * ht, cl = smoothstep(cover, cover + 0.12, n) * uK.x * smoothstep(0.0, 0.1, h), edge = smoothstep(cover + 0.13, cover, n) * cl;
        c = mix(c, mix(uCloud, uCloud2, ht) * (0.35 + 1.1 * (1.0 - h) * (1.3 - n)), cl);
        c += edge * lo * 0.8;
        c += uFlash * (0.25 + cl * (0.6 + 2.2 * edge) + 0.5 * h);
        gl_FragColor = vec4(c * uDim + uCrown.rgb * (0.05 + 0.3 * cl * h) * step(0.0, uCrown.w), 1.0);${TAIL}}`,
  }));
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0, -230);
  m.renderOrder = 0.5; // after the solid set: only what is left uncovered gets painted
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- the floor

/** Something bright the floor mirrors: where, colour, size, strength. `b` 1: it is on the second circuit, 2: it follows the pulse. */
export interface Mirror { p: [number, number, number]; c: string; r: number; k?: number; b?: number }
export interface FloorLook {
  surf: (typeof SURFACES)[number];
  /** Metres one picture covers. */
  size: number;
  /** Mean colour. */
  tint: string;
  /** Roughness against the photographed one. */
  rough?: number;
  /** 0 dry … 1 a film of water everywhere; and how much of it stands in puddles. */
  wet: number; puddles: number;
  metal?: number;
  /** Seams between slabs or plates: metres along x and z, width, darkness. */
  joints?: [number, number, number, number];
  /** Paint and stains on this floor: a picture, what it covers (metres), its middle, and how shiny it is (roughness factor). */
  print?: { map: THREE.Texture; w: number; d: number; x: number; z: number; rough: number };
  mirrors: Mirror[];
  zFar: number;
  /** Under the open sky: the floor mirrors it everywhere, not only where lamps reach. */
  open?: boolean;
  /** How much of the place shows in it (1 = all). */
  sheen?: number;
}
const FW = 144, FD = 96;

export function floor(core: RenderCore, bin: Bin, u: StageUniforms, f: FloorLook, light: Bake): THREE.Mesh {
  const low = core.preset.name === 'low', max = low ? 2 : core.preset.name === 'medium' ? 4 : 8;
  const refl = f.mirrors.slice(0, max), n = refl.length, pair = low ? null : floorPair(f.surf), layer = SURFACES.indexOf(f.surf);
  // The light on the floor, worked out once: a picture of it, 25 cm to a point near the fight.
  const x0 = -18, x1 = 18, z1 = 8, z0 = Math.max(f.zFar, -16), data = new Uint16Array(FW * FD * 4), raw = new Float32Array(FW * FD * 4), out = new Float32Array(8);
  for (let j = 0; j < FD; j++) for (let i = 0; i < FW; i++) { lightUp(light, x0 + (i + 0.5) / FW * (x1 - x0), 0, z0 + (j + 0.5) / FD * (z1 - z0), 0, 1, 0, out, 3); raw.set([out[0], out[1], out[2], out[3]], (j * FW + i) * 4); }
  for (let j = 0; j < FD; j++) for (let i = 0; i < FW; i++) for (let c = 0; c < 4; c++) {
    let s = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= FW || J >= FD) continue; const k = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += raw[(J * FW + I) * 4 + c] * k; w += k; }
    data[(j * FW + i) * 4 + c] = THREE.DataUtils.toHalfFloat(s / w);
  }
  const lm = bin.add(new THREE.DataTexture(data, FW, FD, THREE.RGBAFormat, THREE.HalfFloatType)); lm.minFilter = lm.magFilter = THREE.LinearFilter; lm.needsUpdate = true;
  const geo = bin.add(new THREE.PlaneGeometry(160, 1, 24, 1)), P = geo.getAttribute('position'); // two strips: the far edge and the near one
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i), 0, P.getY(i) > 0 ? f.zFar : 40);
  const pr = f.print, j = f.joints;
  const mat = bin.add(new THREE.ShaderMaterial({
    defines: low ? { LOW: 1 } : {},
    uniforms: {
      ...u, uMapA: { value: pair?.a ?? null }, uMapB: { value: pair?.b ?? null }, uLit: { value: lm }, uTint: { value: new THREE.Color(f.tint).multiplyScalar(1 / MEAN) }, uG: { value: new THREE.Vector4(f.wet, f.puddles, f.rough ?? 1, f.metal ?? 0) }, uSize: { value: 1 / f.size },
      uRect: { value: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) }, uPrint: { value: pr?.map ?? null }, uPrintR: { value: new THREE.Vector4(pr?.x ?? 0, pr?.z ?? 0, 1 / (pr?.w ?? 1), 1 / (pr?.d ?? 1)) }, uJoint: { value: new THREE.Vector4(...(j ?? [1, 1, 0, 0])) }, uPrintK: { value: pr?.rough ?? 1 },
      uRefP: { value: refl.map((m) => new THREE.Vector4(...m.p, m.r)) }, uRefC: { value: refl.map((m) => { const c = new THREE.Color(m.c).multiplyScalar(m.k ?? 1); return new THREE.Vector4(c.r, c.g, c.b, m.b ?? 0); }) },
    },
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp sampler2DArray; precision highp sampler2DShadow;
      uniform sampler2D uMapA, uMapB, uNoise, uLit, uPrint; uniform sampler2DArray uSurfA; uniform vec2 uFogK; uniform vec3 uTint, uFog, uFlash, uLampB; uniform vec3 uPoolC; uniform vec4 uPool, uG, uBeam, uRect, uPrintR, uJoint; uniform float uTime, uDim, uPulse, uMain, uSize, uPrintK;
      uniform sampler2DShadow uShad; uniform mat4 uShadM; uniform vec2 uShadK;
      ${CROWN}${HOT}${REFLECT}
      uniform vec4 uRefP[${Math.max(1, n)}]; uniform vec4 uRefC[${Math.max(1, n)}]; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; uniform vec4 uHero[2]; uniform vec3 uHeroCol[2]; uniform vec4 uFeet[2];
      varying vec3 vP;
      // A bright thing seen in the floor: the rougher the floor and the farther it is, the wider and dimmer; drawn out towards the viewer.
      float glint(vec3 R, vec3 L, float r, float rough) { float along = max(0.0, dot(L, R)); vec3 d = L - R * along; d.y *= 0.11; float w = r + rough * rough * along * 0.42; return r * r / (w * w) * exp(-dot(d, d) / (w * w)); }
      void main() {
        vec2 uv = vec2(vP.x, -vP.z) * uSize; float big = texture2D(uNoise, vP.xz * 0.052 + 0.13).r;
        #ifdef LOW
        vec4 A = texture(uSurfA, vec3(uv, ${layer}.0)), Q = vec4(0.5, 0.5, 0.6, 0.0);
        #else
        vec4 A = texture2D(uMapA, uv), Q = texture2D(uMapB, uv);
        #endif
        vec4 E = texture2D(uLit, (vP.xz - uRect.xy) * uRect.zw);
        float pud = ${f.puddles ? 'smoothstep(0.47, 0.56, big + (A.a - 0.9) * 0.15) * uG.y' : '0.0'}, wet = clamp(uG.x + pud, 0.0, 1.0);
        vec3 a = A.rgb * uTint * (0.35 + 1.3 * big); float rough = clamp(Q.z * uG.z, 0.06, 1.0);
        ${pr ? 'vec2 pq = (vP.xz - uPrintR.xy) * uPrintR.zw + 0.5; if (pq.x > 0.0 && pq.x < 1.0 && pq.y > 0.0 && pq.y < 1.0) { vec4 t = texture2D(uPrint, vec2(pq.x, 1.0 - pq.y)); float k = t.a * (0.72 + 0.28 * smoothstep(0.25, 0.4, A.g)); a = mix(a, t.rgb, k); rough *= mix(1.0, uPrintK, k); }' : ''}
        ${j ? 'vec2 jq = abs(fract(vP.xz / uJoint.xy + 0.5) - 0.5) * uJoint.xy, jw = fwidth(vP.xz); float seam = max((1.0 - smoothstep(uJoint.z, uJoint.z + jw.x, jq.x)) * min(1.0, uJoint.z / jw.x), (1.0 - smoothstep(uJoint.z, uJoint.z + jw.y, jq.y)) * min(1.0, uJoint.z / jw.y)); a *= 1.0 - uJoint.w * seam; a *= 0.88 + 0.24 * fract(sin(dot(floor(vP.xz / uJoint.xy + 0.5), vec2(12.99, 78.23))) * 43758.5);' : ''}
        a *= 1.0 - 0.5 * wet; rough = mix(rough, 0.07, pud) * (1.0 - 0.45 * uG.x);
        vec3 V = normalize(cameraPosition - vP);
        // Water lies flat over the stones; a little wind moves it.
        vec2 bump = (Q.xy * 2.0 - 1.0) * (1.0 - 0.94 * pud) * (1.0 - 0.5 * uG.x); vec3 N = normalize(vec3(bump.x, 1.0, -bump.y)), R = reflect(-V, N); R.y = abs(R.y);
        vec2 bq = (vP.xz - uBeam.xy) / uBeam.z; float beam = uBeam.w * smoothstep(1.0, 0.6, length(bq));
        // The heroes stand in the main light: their shadow, sharp at the feet and soft farther off.
        float key = 1.0, near = 1.0;
        for (int i = 0; i < 2; i++) { vec4 h = uHero[i]; if (h.w < 0.5) continue;
          float up = exp(-max(0.0, h.y) * 1.3); vec2 b = (vP.xz - vec2(h.x, 0.0)) * vec2(1.15, 2.2) / (1.0 + h.y * 0.4); near *= 1.0 - LOOSE * up * exp(-dot(b, b) * 1.6);
          vec2 f0 = (vP.xz - uFeet[i].xy) * vec2(3.3, 6.2), f1 = (vP.xz - uFeet[i].zw) * vec2(3.3, 6.2); near *= 1.0 - 0.9 * up * min(1.0, exp(-dot(f0, f0)) + exp(-dot(f1, f1))); }
        #ifndef LOW
        if (uShadK.x > 0.0) { vec3 s = (uShadM * vec4(vP, 1.0)).xyz; float far = 9.0; for (int i = 0; i < 2; i++) { vec2 g0 = vP.xz - uFeet[i].xy, g1 = vP.xz - uFeet[i].zw; far = min(far, min(dot(g0, g0), dot(g1, g1))); }
          if (far < 14.0 && s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) { far = sqrt(far);
          float w = (1.1 + 4.2 * smoothstep(0.1, 2.2, far)) * uShadK.y, an = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283, q = 0.0;
          for (int i = 0; i < 5; i++) { float t = float(i) * 2.39996 + an, e = sqrt((float(i) + 0.5) / 5.0) * w; q += texture(uShad, vec3(s.xy + vec2(cos(t), sin(t)) * e, s.z - 0.002)); }
          key = mix(1.0, q / 5.0, uShadK.x); } }
        #endif
        vec2 pl = (vP.xz - vec2(uPool.x, 0.1)) / uPool.yz; float pool = uPool.w * exp(-dot(pl, pl) * 1.5);
        vec3 light = (hotter(E.rgb) * uMain + uPoolC * pool) * mix(0.14, 1.0, key) * near + uLampB * E.a * near + (uFlash * 1.1 + vec3(0.85, 0.92, 1.0) * beam) * (0.35 + 0.65 * key) * near;
        float fr = pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0), metal = uG.w * smoothstep(0.8, 0.4, Q.z); vec3 F0 = mix(vec3(mix(0.04, 0.025, wet)), a, metal), F = F0 + (max(vec3(1.0 - rough), F0) - F0) * fr;
        #ifdef LOW
        vec3 spec = uFog * 0.7 * wet;
        #else
        vec3 spec = mirrorOf(R, rough) * ${(f.sheen ?? 1).toFixed(2)} * (0.3 + 0.7 * uMain) * ${f.open ? '1.0' : 'min(1.0, 0.12 + dot(E.rgb, vec3(0.3)))'} * mix(0.55, 1.0, key);
        #endif
        ${n ? `for (int i = 0; i < ${n}; i++) { float g = uRefC[i].a; spec += hotter(uRefC[i].rgb) * (g > 1.5 ? uPulse : g > 0.5 ? 1.0 : uMain) * (g > 0.5 && g < 1.5 ? uLampB : vec3(1.0)) * min(glint(R, uRefP[i].xyz - vP, uRefP[i].w, rough), 14.0 / max(1.0, uRefC[i].r)); }` : ''}
        spec += uFlash * 0.4;
        for (int i = 0; i < ${FX_LIGHTS}; i++) if (uFxPos[i].y > -40.0) { vec3 L = uFxPos[i].xyz - vP; float r = uFxPos[i].w; light += uFxCol[i] * r * r / (dot(L, L) + r * r * 0.35) * near; spec += uFxCol[i] * glint(R, L, 0.4, rough) * 3.0; }
        ${low || f.wet + f.puddles < 0.1 ? '' : `for (int i = 0; i < 2; i++) { vec4 h = uHero[i]; if (h.w < 0.5) continue; // their soft image in a wet or polished floor
          if (R.z < -0.02 && vP.z > 0.0) { vec2 q = vP.xy - R.xy / R.z * vP.z - h.xy; float s = clamp(q.y, 0.25, h.z - 0.2); float body = smoothstep(0.42, 0.1, length(q - vec2(0.0, s)) * mix(1.25, 0.85, step(0.9, q.y) * step(q.y, 1.5))); spec = mix(spec, uHeroCol[i] * (0.08 + 0.3 * light), body * 0.75 * (1.0 - rough) * smoothstep(2.0, 0.1, vP.z)); } }`}
        vec3 c = a * (1.0 - metal) * light * A.a + spec * F * A.a * (0.25 + 0.75 * near);
        float fg = 1.0 - exp(-max(0.0, -vP.z - uFogK.x) * uFogK.y);
        c = mix(c, uFog + uFlash * 0.2, fg) * uDim + uCrown.rgb * crownWave(vP) * (a * 0.5 + 0.6 * F) * near;
        c *= 1.0 - 0.8 * smoothstep(1.4, 8.0, vP.z);
        gl_FragColor = vec4(c, 1.0);${TAIL}}`.replace('LOOSE', low ? '0.72' : '0.5'),
  }));
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 0.1; // the dearest shader of the set: only where nothing stands on it
  return m;
}

// ---------------------------------------------------------------- drifting bits (rain, embers, motes)

export interface DriftLook {
  n: number; c: string; k: number; box: [number, number, number, number, number, number]; v: [number, number, number]; swirl: number; size: number;
  /** Above 0: drawn as streaks that long. */
  rain?: number;
  /** Tumbling flakes (paper, ash, confetti) in these three colours instead of points of light. */
  flakes?: [string, string, string];
}
export type Drift = THREE.Object3D & {
  uniforms: Record<string, THREE.IUniform>;
  /** Metres per second; change it at any time (wind). */
  v: THREE.Vector3;
  /** 0…1: how many of the bits are shown. */
  amount: number;
  step(dt: number, camX: number, px: number): void;
};

/** Bits that fly through a box for ever, moved on the graphics chip. */
export function drift(bin: Bin, u: StageUniforms, o: DriftLook): Drift {
  const r = rng(o.n), lines = !!o.rain, fl = !!o.flakes, n = o.n, k = lines ? 2 : 1;
  const pos = new Float32Array(n * k * 3), ex = new Float32Array(n * k * 3);
  for (let i = 0; i < n; i++) { const a = r(), b = r(), c = r(), d = r(), e = r(); for (let j = 0; j < k; j++) { pos.set([a, b, c], (i * k + j) * 3); ex.set([d, j, e], (i * k + j) * 3); } }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('ex', new THREE.BufferAttribute(ex, 3));
  const v = new THREE.Vector3(...o.v), off = new THREE.Vector3(), amt = { value: 1 }, f = o.flakes ?? ['#fff', '#fff', '#fff'];
  const uniforms = { ...u, uMin: { value: new THREE.Vector3(o.box[0], o.box[1], o.box[2]) }, uSize: { value: new THREE.Vector3(o.box[3] - o.box[0], o.box[4] - o.box[1], o.box[5] - o.box[2]) }, uV: { value: v }, uOff: { value: off }, uAmt: amt, uC: { value: new THREE.Color(o.c).multiplyScalar(o.k) }, uP: { value: new THREE.Vector3(o.swirl, o.size, o.rain ?? 0) }, uPx: { value: 600 }, uCam: { value: 0 },
    uF: { value: f.map((c) => new THREE.Color(c).multiplyScalar(o.k)) } };
  const mat = bin.add(new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: fl ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `attribute vec3 ex; uniform vec3 uMin, uSize, uV, uP, uOff, uF[3]; uniform float uTime, uPx, uCam, uAmt; varying float vA; varying vec4 vR; varying vec3 vCol;
      void main() {
        vec3 q = position + uOff * (0.6 + 0.8 * ex.x) / uSize; q.x -= uCam / uSize.x;
        vec3 p = uMin + fract(q) * uSize; p.x += uCam;
        p.xy += uP.x * vec2(sin(uTime * 1.3 + ex.x * 40.0), cos(uTime * 1.1 + ex.x * 23.0));
        float fy = fract(q.y);
        vA = ${lines ? '0.5 * ex.y' : fl ? 'smoothstep(0.0, 0.08, fy) * smoothstep(1.0, 0.85, fy)' : '(0.35 + 0.65 * sin(uTime * (2.0 + ex.x * 5.0) + ex.x * 90.0) * sin(uTime * 1.7 + ex.x * 9.0)) * smoothstep(0.0, 0.1, fy) * smoothstep(1.0, 0.7, fy)'};
        ${lines ? 'p -= normalize(uV) * ex.y * uP.z;' : ''}
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = ex.z > uAmt ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        ${fl ? 'float a = uTime * (1.5 + ex.x * 3.0) + ex.x * 60.0; vR = vec4(cos(a), sin(a), 0.25 + 0.75 * abs(sin(a * 1.7 + ex.z * 9.0)), 0.55 + 0.45 * sin(a * 1.7)); vCol = ex.x < 0.45 ? uF[0] : ex.x < 0.75 ? uF[1] : uF[2];' : ''}
        ${lines ? '' : `gl_PointSize = clamp(uP.y * (0.5 + ex.x) * uPx / -mv.z, 1.0, ${fl ? '60.0' : '24.0'});`} }`,
    fragmentShader: `uniform vec3 uC, uFlash; uniform float uDim; varying float vA; varying vec4 vR; varying vec3 vCol;
      void main() { float a = vA; ${fl
        ? 'vec2 p = gl_PointCoord - 0.5; p = vec2(p.x * vR.x - p.y * vR.y, p.x * vR.y + p.y * vR.x); if (abs(p.x) > 0.34 || abs(p.y) > 0.24 * vR.z) discard; gl_FragColor = vec4(vCol * (vR.w + uFlash) * (0.35 + 0.65 * uDim), min(1.0, a));'
        : `${lines ? '' : 'float d = length(gl_PointCoord - 0.5) * 2.0; a *= smoothstep(1.0, 0.2, d);'} gl_FragColor = vec4(uC * (1.0 + uFlash * 2.0), max(0.0, a) * uDim);`}${TAIL}}`,
  }));
  const m = lines ? new THREE.LineSegments(geo, mat) : new THREE.Points(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 4;
  const out = Object.assign(m, { uniforms, v, amount: 1, step(dt: number, camX: number, px: number) { off.addScaledVector(v, dt); amt.value = out.amount; m.visible = out.amount > 0.01; uniforms.uCam.value = camX; uniforms.uPx.value = px; } }) as Drift;
  return out;
}
