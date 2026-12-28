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
import { MEAN, SCALES, SURFACES, floorPair, surfaceCanvas } from './realkit';
import { FD, FW, floorLight, floorRect, setLight, type Bake } from './stagelight';
import { rng } from './sprites';

export type { Bake, Lamp } from './stagelight';
import type { ScatterLook } from './scatter';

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
  /** The floor as a mirror (mirror.ts): the picture, the way from the world into it, and 1 while it may be looked into. */
  uPlanar: { value: THREE.Texture | null }; uPlanarM: { value: THREE.Matrix4 }; uPlanarK: { value: number };
}

/** GLSL: a colour of the set as the climax tints it. */
const HOT = /* glsl */ `uniform vec3 uHot; uniform float uHeat, uHotK;
vec3 hotter(vec3 c) { return mix(c, mix(c * uHot, uHot * dot(c, vec3(0.35, 0.45, 0.2)), uHotK), smoothstep(0.5, 2.0, uHeat)); }
`;

/** GLSL: how strongly the Crown Art's wave has reached a point of the world. */
export const CROWN = /* glsl */ `uniform vec4 uCrown; uniform vec2 uCrownO;
float crownWave(vec3 p) { float d = length(p - vec3(uCrownO.x, uCrownO.y, 0.0)), e = (d - uCrown.w) / (2.0 + d * 0.1); return smoothstep(0.0, -2.0, e) + 1.4 * exp(-e * e); }
`;

function surfaceTexture(bin: Bin): THREE.Texture {
  const t = bin.add(new THREE.CanvasTexture(surfaceCanvas()));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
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
    uPlanar: { value: null }, uPlanarM: { value: new THREE.Matrix4() }, uPlanarK: { value: 0 },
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
attribute vec4 lit, alb, mat, dom, rim; attribute vec3 air;
uniform float uPulse, uMain; uniform vec3 uFlash, uLampB; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; uniform vec2 uFogK; uniform float uKick, uTime;
varying vec3 vE, vT, vP, vLP, vN, vLN, vAir; varying vec4 vM, vL, vR; varying float vF; uniform vec3 uFog;
void main() {
  vR = rim * 0.001;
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
    // (the last term is the light of the whole place, which reaches into every corner that is open to it)
    vE = hotter(lit.rgb) * uMain + uLampB * lit.a + uFog * 1.5 * (0.7 + 0.5 * nw.y) * dom.w * (0.3 + 0.7 * uMain) + l + uFlash * (0.4 + 0.6 * max(0.0, nw.y) + 0.3 * abs(nw.x)) + uCrown.rgb * crownWave(p) * 0.3;
    // (only a breath of it: the sky and the far city behind the set do not have it, and next to them a set full of haze looks cut out of card)
    vAir = air * uMain * 0.3;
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
varying vec3 vE, vT, vP, vLP, vN, vLN, vAir; varying vec4 vM, vL, vR; varying float vF;
/** Lines every s metres, w wide, fading out where they get thinner than a pixel. */
float seams(vec2 p, vec2 s, float w, float px) { vec2 q = abs(fract(p / s + 0.5) - 0.5) * s; return (1.0 - smoothstep(w, w + px, min(q.x, q.y))) * min(1.0, w / px); }
void main() {
  vec3 c;
  if (vM.x > 100.0) {
    c = vE; float least = min(vR.z, vR.w);
    if (least > 0.28 && dot(c, vec3(0.3, 0.5, 0.2)) < 1.6) { // a lit window, not a lamp: a room with a light in it, things standing about below, a dark frame
      vec2 q = vR.xy / vR.zw; float id = floor(vLP.x * 0.9 + vLP.z * 0.31) + floor(vLP.y * 0.7) * 7.0, h = fract(sin(id * 12.99) * 43758.5), k = floor(q.x * 5.0 + h * 9.0), t = 0.16 + 0.3 * fract(sin(k * 78.23 + id) * 9758.3);
      vec2 d = (q - vec2(0.25 + 0.5 * h, 0.86)) * vec2(1.1, 1.0); float room = 0.34 + 1.05 * exp(-dot(d, d) * 3.4);
      c *= room * (0.8 + 0.4 * texture2D(uNoise, vLP.xy * 0.6 + h).r) * (1.0 - 0.5 * smoothstep(t + 0.03, t - 0.03, q.y)) * smoothstep(0.0, 0.03, min(min(q.x, 1.0 - q.x) * vR.z, min(q.y, 1.0 - q.y) * vR.w));
    }
  } else {
    vec3 an = abs(vLN), T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 1.0, 0.0); vec2 g;
    if (an.y > max(an.x, an.z)) { g = vec2(vLP.x, -vLP.z); B = vec3(0.0, 0.0, -1.0); } else if (an.x > an.z) { g = vec2(vLP.z, vLP.y); T = vec3(0.0, 0.0, 1.0); } else g = vLP.xy;
    float layer = floor(vM.x + 0.5), show = vM.y; vec3 uv = vec3(g * SCALE[int(layer)], layer);
    vec4 A = texture(uSurfA, uv);
    // Nothing is one tone all over: broad patches, rain streaks down whatever stands upright, dirt where it meets the ground.
    float big = smoothstep(0.3, 0.7, texture2D(uNoise, g * 0.071 + 0.37).r), up = an.y > max(an.x, an.z) ? 0.0 : 1.0, old = smoothstep(0.12, 0.4, show);
    vec3 a = vT * mix(vec3(1.0), A.rgb * ${(1 / MEAN).toFixed(3)}, show) * (0.62 + 0.76 * big);
    // (rain only draws streaks down tall walls, and they die out on the way; on anything small the same picture would be the grain of a plank)
    float tall = up * smoothstep(1.6, 4.0, vR.w), px = max(fwidth(g.x), fwidth(g.y)) + 1e-4, raw = texture2D(uNoise, mix(g * 0.43, vec2(g.x * 1.1, g.y * 0.16), tall) + 0.11).r, run = smoothstep(0.36, 0.66, raw);
    if (layer < 0.5 && show > 0.9) a *= mix(clamp(pow(raw * 2.0, 1.9), 0.28, 1.5), 1.0, tall * 0.7); // bare concrete: stains, pitting, hairline cracks
    a *= 1.0 - old * (0.2 + 0.26 * tall * exp(-max(0.0, vR.w - vR.y) * 0.3)) * (1.0 - run);
    if (vR.z > 0.0) { // a flat piece that knows how far its edges are
      vec2 ed = min(vR.xy, vR.zw - vR.xy); float e = min(ed.x, ed.y), least = min(vR.z, vR.w), w = min(0.016, least * 0.09);
      if (layer < 0.5 && show > 0.9 && vR.z > 2.6 && vR.w > 1.6) { // cast concrete: the boards it was poured between, and the holes of their ties
        vec2 S = vec2(2.4, 1.25), id = floor(vR.xy / S), hole = (abs(fract(vR.xy / S) - 0.5) - vec2(0.33, 0.24)) * S;
        a *= (0.86 + 0.28 * fract(sin(dot(id, vec2(12.99, 78.23)) + vR.z) * 43758.5)) * (1.0 - 0.55 * seams(vR.xy, S, 0.011, px)) * (1.0 - 0.6 * smoothstep(0.03 + px, 0.03, length(hole)) * min(1.0, 0.03 / px));
      } else if (layer > 4.5 && layer < 5.5 && show < 0.9 && vR.z > 1.8 && vR.w > 0.6) { // sheet steel: plates with a row of rivets along each joint
        vec2 S = vec2(1.2, 1.5), q = abs(fract(vR.xy / S + 0.5) - 0.5) * S; float near = min(q.x, q.y); vec2 rv = vec2(near - 0.045, (fract((q.x < q.y ? vR.y : vR.x) / 0.15) - 0.5) * 0.15);
        a *= (0.88 + 0.24 * fract(sin(dot(floor(vR.xy / S), vec2(12.99, 78.23)) + vR.w) * 43758.5)) * (1.0 - 0.6 * seams(vR.xy, S, 0.007, px)); a *= 1.0 + 0.5 * smoothstep(0.013 + px, 0.013, length(rv)) * min(1.0, 0.013 / px);
      }
      // Edges: paint rubbed off and corners chipped pale, and a shade of dirt just inside them.
      a *= 1.0 - 0.3 * old * exp(-e * 11.0) * smoothstep(0.3, 1.2, least);
      a = mix(a, a * 1.9 + 0.012, old * (1.0 - smoothstep(w, w + px, e)) * min(1.0, w / px) * (0.25 + 0.75 * run));
    }
    float foot = up * exp(-max(0.0, vP.y) * 2.6) * step(-0.05, vP.y); a *= 1.0 - (0.35 + 0.4 * (1.0 - run)) * foot;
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

export class SetKit {
  private pos: number[] = []; private nor: number[] = []; private alb: number[] = []; private mat: number[] = []; private glow: number[] = []; private part: number[] = []; private thin: number[] = []; private idx: number[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private nm = new THREE.Matrix3(); private col = new THREE.Color();
  private parent: THREE.Matrix4 | null = null;
  /** Where a point is on its flat face, and how big the face is (millimetres; 0 = not a flat piece), for seams and worn edges. */
  private rim: number[] = []; private size: [number, number, number] | null = null;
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
    // (a stage has tens of thousands of these points: no detours)
    const A = P.array, B = N.array, m = this.m.elements, q = this.nm.elements, { pos, nor, alb, glow, part, idx } = this, mats = this.mat, thins = this.thin, { r, g, b: bl } = this.col, pulse = p.pulse ?? 0, shine = p.glow ?? 0, S = this.size, rim = this.rim, mm = (v: number) => Math.max(0, Math.min(65000, Math.round(v * 1000)));
    for (let i = 0, o = 0; i < P.count; i++, o += 3) {
      const X = A[o], Y = A[o + 1], Z = A[o + 2], n0 = B[o], n1 = B[o + 1], n2 = B[o + 2];
      pos.push(m[0] * X + m[4] * Y + m[8] * Z + m[12], m[1] * X + m[5] * Y + m[9] * Z + m[13], m[2] * X + m[6] * Y + m[10] * Z + m[14]);
      const a = q[0] * n0 + q[3] * n1 + q[6] * n2, b1 = q[1] * n0 + q[4] * n1 + q[7] * n2, c = q[2] * n0 + q[5] * n1 + q[8] * n2, l = 1 / (Math.sqrt(a * a + b1 * b1 + c * c) || 1);
      nor.push(a * l, b1 * l, c * l);
      alb.push(r, g, bl, pulse); mats.push(mat[0], mat[1], mat[2], mat[3]); glow.push(shine); part.push(this.now); thins.push(thin);
      if (!S) rim.push(0, 0, 0, 0);
      else if (Math.abs(n0) > 0.5) rim.push(mm(Z + S[2] / 2), mm(Y + S[1] / 2), mm(S[2]), mm(S[1]));
      else if (Math.abs(n1) > 0.5) rim.push(mm(X + S[0] / 2), mm(Z + S[2] / 2), mm(S[0]), mm(S[2]));
      else rim.push(mm(X + S[0] / 2), mm(Y + S[1] / 2), mm(S[0]), mm(S[1]));
    }
    if (geo.index) { const I = geo.index.array; for (let i = 0; i < I.length; i++) idx.push(base + I[i]); }
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
    geo.dispose();
    return this;
  }

  /** A box standing on `y`, cut finely enough for lamps and shadows to show on it. */
  box(p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    const cut = this.parent || z > -9 ? 1.0 : 2.2, n = (v: number) => (p.glow ? 1 : Math.max(1, Math.min(36, Math.ceil(v / cut))));
    this.size = [w, h, d]; this.add(new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d)), p, x, y + h / 2, z, rx, ry, rz); this.size = null;
    return this;
  }
  cyl(p: Paint, x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 12, rx = 0, ry = 0, rz = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg, Math.max(1, Math.min(12, Math.ceil(h / 1.3)))), p, x, y + h / 2, z, rx, ry, rz);
  }
  /** Thin things far away: never thinner than about a pixel and a half, or they break up into dots. */
  private thick(r: number, a: [number, number, number], b: [number, number, number]) {
    this.v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); if (this.parent) this.v.applyMatrix4(this.parent);
    return Math.max(r, Math.min(0.05, (8.5 - this.v.z) * 0.00072));
  }
  /** A round bar between two points. */
  bar(p: Paint, a: [number, number, number], b: [number, number, number], r: number, seg = 6) {
    r = this.thick(r, a, b);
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
    r = this.thick(r, a, b);
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2), new THREE.Vector3(...b)), was = this.sheer;
    const g = new THREE.TubeGeometry(c, 14, r, 5);
    // A wire a pixel or two thick has one tone: with a lit and a dark side it would flicker into dots.
    if (r < 0.05) { const N = g.getAttribute('normal'); for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 0.5, 0.866); }
    this.sheer = true; this.add(g, p); this.sheer = was;
    return this;
  }

  get triangles() { return this.idx.length / 3; }

  /** `parts`: one matrix per moving part, changed freely every frame. */
  build(light: Bake, kick?: THREE.IUniform<number>, parts?: THREE.Matrix4[]): THREE.Mesh {
    const n = this.pos.length / 3, P = this.pos, N = this.nor;
    const { lit, dom, air } = setLight(light, P, N, this.idx, this.alb, this.glow, this.thin, !!light.haze && !this.low);
    const geo = this.bin.add(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N.map((v) => Math.round(v * 127))), 3, true));
    geo.setAttribute('lit', new THREE.BufferAttribute(lit, 4));
    geo.setAttribute('alb', new THREE.BufferAttribute(new Uint8Array(this.alb.map((v) => Math.min(255, Math.round(v * 255)))), 4, true));
    geo.setAttribute('mat', new THREE.BufferAttribute(new Uint8Array(this.mat), 4));
    geo.setAttribute('dom', new THREE.BufferAttribute(dom, 4, true));
    geo.setAttribute('air', new THREE.BufferAttribute(air, 3, true));
    geo.setAttribute('rim', new THREE.BufferAttribute(new Uint16Array(this.rim), 4));
    if (parts) geo.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(this.part), 1));
    const idx = parts ? this.idx : nearFirst(this.idx, P);
    geo.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
    if (!light.free) stood.set(light, [...(stood.get(light) ?? []), { pos: P, idx: this.idx, thin: this.thin }]);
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
        // The lights of the town in the haze over the roofs.
        c *= 1.0 + 1.6 * exp(-h * 1.8); c += lo * 0.9 * exp(-h * 3.2) * (0.7 + 0.6 * n);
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
  /** What lies about on it (scatter.ts). */
  litter?: ScatterLook;
}

/** What has been built in a light so far, for the marks it leaves on the floor. */
const stood = new WeakMap<Bake, { pos: ArrayLike<number>; idx: ArrayLike<number>; thin: ArrayLike<number> }[]>();
const CW = 576, CD = 384;
/**
 * Where the set meets the floor: a picture of the ground from above, dark under
 * and right around everything that stands on it or hangs close over it (wheels,
 * the belly of a car, the foot of a wall). Red = dark, green = the wider rim of
 * dirt and damp that gathers there.
 */
function contact(light: Bake, [x0, x1, z0, z1]: readonly [number, number, number, number]): Uint8Array<ArrayBuffer> {
  const g = new Float32Array(CW * CD), kx = CW / (x1 - x0), kz = CD / (z1 - z0), TOP = 0.5;
  for (const { pos: P, idx, thin } of stood.get(light) ?? []) for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3; if (thin[idx[t]]) continue;
    if (Math.min(P[a + 1], P[b + 1], P[c + 1]) > TOP || Math.max(P[a + 1], P[b + 1], P[c + 1]) < 0.012) continue;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const n = Math.max(1, Math.min(48, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) / 0.05)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, y = P[a + 1] + uy * u + vy * v, x = ((P[a] + ux * u + vx * v - x0) * kx) | 0, z = ((P[a + 2] + uz * u + vz * v - z0) * kz) | 0;
      if (y > TOP || y < -0.05 || x < 0 || z < 0 || x >= CW || z >= CD) continue;
      const k = 1 - Math.max(0, y) / TOP * 0.55; if (k > g[z * CW + x]) g[z * CW + x] = k;
    }
  }
  const soft = (from: Float32Array, r: number) => { let a = from; for (let pass = 0; pass < 2; pass++) for (const across of [true, false]) { const o = new Float32Array(CW * CD), w = 1 / (2 * r + 1), [n, m, sn, sm] = across ? [CD, CW, CW, 1] : [CW, CD, 1, CW]; for (let j = 0; j < n; j++) { let s = 0; for (let i = -r; i < m; i++) { if (i + r < m) s += a[j * sn + (i + r) * sm]; if (i - r - 1 >= 0) s -= a[j * sn + (i - r - 1) * sm]; if (i >= 0) o[j * sn + i * sm] = s * w; } } a = o; } return a; };
  const near = soft(g, 1), wide = soft(g, 5), out = new Uint8Array(CW * CD * 4);
  for (let i = 0; i < CW * CD; i++) { out[i * 4] = Math.min(1, Math.max(near[i], wide[i] * 1.5)) * 255; out[i * 4 + 1] = Math.min(1, wide[i] * 2.2) * 255; out[i * 4 + 3] = 255; }
  return out;
}

export function floor(core: RenderCore, bin: Bin, u: StageUniforms, f: FloorLook, light: Bake): THREE.Mesh {
  const low = core.preset.name === 'low', max = low ? 2 : core.preset.name === 'medium' ? 4 : 8;
  const refl = f.mirrors.slice(0, max), n = refl.length, pair = low ? null : floorPair(f.surf), layer = SURFACES.indexOf(f.surf);
  // The light on the floor, worked out once: a picture of it, 25 cm to a point near the fight.
  const [x0, x1, z0, z1] = floorRect(f.zFar), data = floorLight(light, f.zFar);
  const lm = bin.add(new THREE.DataTexture(data, FW, FD, THREE.RGBAFormat, THREE.HalfFloatType)); lm.minFilter = lm.magFilter = THREE.LinearFilter; lm.needsUpdate = true;
  const cm = bin.add(new THREE.DataTexture(contact(light, [x0, x1, z0, z1]), CW, CD)); cm.minFilter = THREE.LinearMipmapLinearFilter; cm.magFilter = THREE.LinearFilter; cm.generateMipmaps = true; cm.needsUpdate = true;
  const geo = bin.add(new THREE.PlaneGeometry(160, 1, 24, 1)), P = geo.getAttribute('position'); // two strips: the far edge and the near one
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i), 0, P.getY(i) > 0 ? f.zFar : 40);
  const pr = f.print, j = f.joints;
  const mat = bin.add(new THREE.ShaderMaterial({
    defines: low ? { LOW: 1 } : {},
    uniforms: {
      ...u, uMapA: { value: pair?.a ?? null }, uMapB: { value: pair?.b ?? null }, uLit: { value: lm }, uTouch: { value: cm }, uTint: { value: new THREE.Color(f.tint).multiplyScalar(1 / MEAN) }, uG: { value: new THREE.Vector4(f.wet, f.puddles, f.rough ?? 1, f.metal ?? 0) }, uSize: { value: 1 / f.size },
      uRect: { value: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) }, uPrint: { value: pr?.map ?? null }, uPrintR: { value: new THREE.Vector4(pr?.x ?? 0, pr?.z ?? 0, 1 / (pr?.w ?? 1), 1 / (pr?.d ?? 1)) }, uJoint: { value: new THREE.Vector4(...(j ?? [1, 1, 0, 0])) }, uPrintK: { value: pr?.rough ?? 1 },
      uRefP: { value: refl.map((m) => new THREE.Vector4(...m.p, m.r)) }, uRefC: { value: refl.map((m) => { const c = new THREE.Color(m.c).multiplyScalar(m.k ?? 1); return new THREE.Vector4(c.r, c.g, c.b, m.b ?? 0); }) },
    },
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp sampler2DArray; precision highp sampler2DShadow;
      uniform sampler2D uMapA, uMapB, uNoise, uLit, uPrint, uTouch; uniform sampler2DArray uSurfA; uniform vec2 uFogK; uniform vec3 uTint, uFog, uFlash, uLampB; uniform vec3 uPoolC; uniform vec4 uPool, uG, uBeam, uRect, uPrintR, uJoint; uniform float uTime, uDim, uPulse, uMain, uSize, uPrintK;
      uniform sampler2DShadow uShad; uniform mat4 uShadM; uniform vec2 uShadK;
      uniform sampler2D uPlanar; uniform mat4 uPlanarM; uniform float uPlanarK;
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
        vec2 lq = (vP.xz - uRect.xy) * uRect.zw; vec4 E = texture2D(uLit, lq); vec2 touch = texture2D(uTouch, lq).rg;
        float pud = ${f.puddles ? 'smoothstep(0.47, 0.56, big + (A.a - 0.9) * 0.15) * uG.y' : '0.0'}, wet = clamp(uG.x + pud, 0.0, 1.0);
        vec3 a = A.rgb * uTint * (0.35 + 1.3 * big); float rough = clamp(Q.z * uG.z, 0.06, 1.0);
        ${pr ? 'vec2 pq = (vP.xz - uPrintR.xy) * uPrintR.zw + 0.5; if (pq.x > 0.0 && pq.x < 1.0 && pq.y > 0.0 && pq.y < 1.0) { vec4 t = texture2D(uPrint, vec2(pq.x, 1.0 - pq.y)); float k = t.a * (0.72 + 0.28 * smoothstep(0.25, 0.4, A.g)); a = mix(a, t.rgb, k); rough *= mix(1.0, uPrintK, k); }' : ''}
        ${j ? 'vec2 jq = abs(fract(vP.xz / uJoint.xy + 0.5) - 0.5) * uJoint.xy, jw = fwidth(vP.xz); float seam = max((1.0 - smoothstep(uJoint.z, uJoint.z + jw.x, jq.x)) * min(1.0, uJoint.z / jw.x), (1.0 - smoothstep(uJoint.z, uJoint.z + jw.y, jq.y)) * min(1.0, uJoint.z / jw.y)); a *= 1.0 - uJoint.w * seam; a *= 0.88 + 0.24 * fract(sin(dot(floor(vP.xz / uJoint.xy + 0.5), vec2(12.99, 78.23))) * 43758.5);' : ''}
        // Dirt gathers where things stand.
        a *= 1.0 - 0.45 * touch.g * (0.5 + 0.7 * big);
        a *= 1.0 - 0.5 * wet; rough = mix(rough, 0.07, pud) * (1.0 - 0.45 * uG.x);
        vec3 V = normalize(cameraPosition - vP);
        // Water lies flat over the stones; a little wind moves it.
        // The grain of the real surface, twice: as photographed, and again finer, the way stone looks from standing height.
        // It is what breaks a lamp's image in the wet into a long ragged streak; a smooth floor mirrors it like glass.
        vec2 grain = Q.xy * 2.0 - 1.0;
        #ifndef LOW
        vec4 fine = texture2D(uMapB, uv * 3.3 + 0.37); grain = grain * 1.5 + (fine.xy * 2.0 - 1.0) * 0.8; rough = clamp(rough * (0.82 + 0.36 * fine.z), 0.05, 1.0);
        a *= 0.86 + 0.28 * texture2D(uMapA, uv * 3.3 + 0.37).g / max(0.08, dot(A.rgb, vec3(0.3333)) + 0.25);
        #endif
        vec2 bump = grain * (1.0 - 0.94 * pud) * (1.0 - 0.35 * uG.x); vec3 N = normalize(vec3(bump.x, 1.0, -bump.y)), R = reflect(-V, N); R.y = abs(R.y);
        vec2 bq = (vP.xz - uBeam.xy) / uBeam.z; float beam = uBeam.w * smoothstep(1.0, 0.6, length(bq));
        // The heroes stand in the main light: their shadow, sharp at the feet and soft farther off.
        float key = 1.0, near = 1.0 - 0.88 * touch.r;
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
        // The stage itself in the floor: sharp in standing water, blurred and broken up by the grain of dry stone.
        vec3 coat = vec3(0.0);
        if (uPlanarK > 0.5) { vec4 pc = uPlanarM * vec4(vP, 1.0); vec2 pq = pc.xy / pc.w;
          float seen = smoothstep(1.0, 0.5, rough) * ${(f.sheen ?? 1).toFixed(2)};
          spec = mix(spec, min(textureLod(uPlanar, clamp(pq + bump * (0.012 + 0.05 * rough), 0.002, 0.998), rough * rough * 7.0).rgb, vec3(24.0)), seen);
          // The film of water on the stone between the puddles is smooth: it mirrors sharply, but only seen at a flat angle.
          coat = min(textureLod(uPlanar, clamp(pq + bump * 0.02, 0.002, 0.998), 1.2).rgb, vec3(24.0)) * uG.x * (1.0 - pud) * ${(f.sheen ?? 1).toFixed(2)} * (0.02 + 0.98 * fr); }
        #endif
        ${n ? `for (int i = 0; i < ${n}; i++) { float g = uRefC[i].a; spec += hotter(uRefC[i].rgb) * (g > 1.5 ? uPulse : g > 0.5 ? 1.0 : uMain) * (g > 0.5 && g < 1.5 ? uLampB : vec3(1.0)) * min(glint(R, uRefP[i].xyz - vP, uRefP[i].w, rough), 14.0 / max(1.0, uRefC[i].r)); }` : ''}
        spec += uFlash * 0.4;
        for (int i = 0; i < ${FX_LIGHTS}; i++) if (uFxPos[i].y > -40.0) { vec3 L = uFxPos[i].xyz - vP; float r = uFxPos[i].w; light += uFxCol[i] * r * r / (dot(L, L) + r * r * 0.35) * near; spec += uFxCol[i] * glint(R, L, 0.4, rough) * 3.0; }
        ${low || f.wet + f.puddles < 0.1 ? '' : `if (uPlanarK < 0.5) for (int i = 0; i < 2; i++) { vec4 h = uHero[i]; if (h.w < 0.5) continue; // their soft image in a wet or polished floor (the mirror shows the real one)
          if (R.z < -0.02 && vP.z > 0.0) { vec2 q = vP.xy - R.xy / R.z * vP.z - h.xy; float s = clamp(q.y, 0.25, h.z - 0.2); float body = smoothstep(0.42, 0.1, length(q - vec2(0.0, s)) * mix(1.25, 0.85, step(0.9, q.y) * step(q.y, 1.5))); spec = mix(spec, uHeroCol[i] * (0.08 + 0.3 * light), body * 0.75 * (1.0 - rough) * smoothstep(2.0, 0.1, vP.z)); } }`}
        vec3 c = a * (1.0 - metal) * light * A.a + spec * F * A.a * (0.25 + 0.75 * near);
        #ifndef LOW
        c += coat * A.a;
        #endif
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
