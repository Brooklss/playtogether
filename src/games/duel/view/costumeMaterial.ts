/**
 * The one material every worn or carried piece shares. Each vertex says which
 * palette colour it takes and what it is made of (garment.ts `Mat`), so cloth,
 * leather, rubber, brushed metal, stone and glowing panels of a costume are
 * drawn in a single call.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Bin } from './bin';
import { DAMAGE_DECL, DAMAGE_WORN, damageDefine, damageFinish, damageUniforms, type Damage } from './damage';
import { Slot } from './garment';
import { clothTexture } from './realkit';
import { HERO_DECL, bindRim, heroLight, type Rim } from './rim';

export interface CostumeLook {
  /** Colours by `Slot`. */
  palette: THREE.Color[];
  /** Colour of the glowing seams in stone and of glow panels. */
  glow: THREE.Color;
}

/** `material` is for what is worn, `carried` the same for what is held: skinned and rigid meshes need shaders of their own, and one material for both would change shader twice a frame. */
export interface CostumeMaterial { material: THREE.Material; carried: THREE.Material; power: { value: number } }

const VERT = /* glsl */ `
attribute vec4 aMat; attribute vec4 aFx;
uniform vec3 uPal[8];
varying vec3 vCol; varying vec4 vMat; varying vec4 vFx; varying vec3 vP; varying float vKind;
`;
const VERT_MAIN = /* glsl */ `#include <begin_vertex>
vCol = uPal[int(aMat.x + 0.5)]; vMat = aMat; vFx = aFx; vP = position; vKind = aMat.y;
`;
const FRAG = HERO_DECL + /* glsl */ `
varying vec3 vCol; varying vec4 vMat; varying vec4 vFx; varying vec3 vP; varying float vKind;
uniform vec3 uGlowC; uniform float uPower;
float cH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float cN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cH(i), cH(i + vec3(1,0,0)), f.x), mix(cH(i + vec3(0,1,0)), cH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(cH(i + vec3(0,0,1)), cH(i + vec3(1,0,1)), f.x), mix(cH(i + vec3(0,1,1)), cH(i + vec3(1,1,1)), f.x), f.y), f.z); }
// distance to the nearest crack between two rocks (3D cells)
float cCrack(vec3 p) { vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), c = i + g; vec3 o = vec3(cH(c), cH(c + 17.1), cH(c + 41.7)); vec3 r = g + 0.15 + 0.7 * o - f; float d = dot(r, r);
    if (d < a) { b = a; a = d; } else if (d < b) b = d; }
  return sqrt(b) - sqrt(a); }
uniform sampler2D uWear;
float cHeight; float cGlow; float cStitch; float cBare; float cDirt; float cBrush;
${DAMAGE_DECL}`;
const FRAG_COLOR = /* glsl */ `#include <color_fragment>
int kind = int(vKind + 0.5);
float px = max(length(fwidth(vP)), 1e-6);          // metres per pixel
float fine = 1.0 - smoothstep(0.0009, 0.0028, px);  // detail fades out with distance
cHeight = 0.0; cGlow = vFx.x * 0.5; cStitch = 0.0; cBare = 0.0; cBrush = 0.0;
vec3 col = vCol * vFx.y; { float cl = dot(col, vec3(0.3, 0.55, 0.15)); col = mix(vec3(cl), col, 0.86); }
vec2 wu = vP.xy * vec2(1.0, 1.1) + vP.z * vec2(0.83, 0.31);
vec4 wr = texture2D(uWear, wu * 3.4), wf = texture2D(uWear, wu.yx * 11.0 + 0.4);
float grime = wr.b * 0.65 + wf.b * 0.35, edgeW = 1.0 - smoothstep(0.0, 0.007 + px, vFx.w);
cDirt = smoothstep(0.42, 0.7, grime);
if (kind == 1 || kind == 8) {        // woven cloth: a fine twill (knit: coarse ribs)
  float s = kind == 8 ? 330.0 : 900.0;
  float w = kind == 8 ? sin(vFx.z * s) : sin((vP.x + vP.y) * s) * sin((vP.y - vP.x + vP.z) * s);
  float wfade = 1.0 - smoothstep(kind == 8 ? 0.0042 : 0.0005, kind == 8 ? 0.0080 : 0.0012, px);   // gone before it can shimmer (ribs are wide: they last to where a fight is watched from)
  // Canvas seen from a distance: a coarse cross weave, a thumb wide.
  vec2 cv = abs(fract(vec2(wu.x + wu.y, wu.x - wu.y) * 26.0) - 0.5);
  float coarse = kind == 8 ? 0.0 : (smoothstep(0.5, 0.32, max(cv.x, cv.y)) - 0.7) * (1.0 - smoothstep(0.0062, 0.0115, px));
  cHeight = w * (kind == 8 ? 0.0011 : 0.00018) * wfade + wr.r * 0.0042 + coarse * 0.0010;
  col *= (0.66 + 0.56 * grime) * (0.84 + 0.3 * wr.r) + (kind == 8 ? 0.08 : 0.05) * w * wfade + 0.10 * coarse;
} else if (kind == 2) {              // leather: soft creases and worn patches
  float g = wf.g;
  // (creases a hand wide, which can be seen from a distance, over the fine grain)
  float fold = texture2D(uWear, wu * 7.0 + 0.17).r;
  cHeight = g * 0.0006 + wr.r * 0.0030 + fold * 0.0016;
  col = col * mix(0.55, 1.2, grime) * (0.9 + 0.2 * fold) + vec3(0.05, 0.04, 0.03) * edgeW * 0.6; cBare = wr.a * 0.5;
} else if (kind == 3) {              // brushed metal
  float b = texture2D(uWear, vec2(wu.x * 2.0, vP.y * 42.0)).g;
  cHeight = b * 0.0001 * fine + wr.a * 0.0004; cBrush = b - 0.5;
  col *= (0.62 + 0.5 * grime) * (0.9 + 0.2 * b); col = mix(col, col * vec3(0.42, 0.36, 0.30), cDirt * 0.55 * (1.0 - edgeW)); cBare = edgeW * 0.7 + wr.a * 0.5;
  col = mix(col, col * 1.45 + 0.05, edgeW * (0.3 + 0.7 * wf.g));   // rubbed bright where it is touched
} else if (kind == 4) {              // moulded rubber: small raised dots
  vec2 d = fract(vec2(vP.x + vP.z, vP.y) * 150.0) - 0.5;
  cHeight = (1.0 - smoothstep(0.15, 0.35, length(d))) * 0.0006 * fine;
  col *= 0.95 + 0.1 * grime;
} else if (kind == 5) {              // cracked stone, light inside the cracks
  float n = cN(vP * 85.0), c = cCrack(vP * 17.0 + n * 0.35);
  cHeight = n * 0.0022 * (1.0 - smoothstep(0.002, 0.006, px));
  col *= 0.62 + 0.62 * n;
  float aa = px * 17.0;
  col *= mix(0.35, 1.0, smoothstep(0.03, 0.12 + aa, c));
  float open = smoothstep(0.52, 0.68, cN(vP * 11.0 + 3.7));
  cGlow += (1.0 - smoothstep(0.018, 0.05 + aa, c)) * open * 0.5 * step(0.01, vFx.x + 1.0);
} else if (kind == 6) {              // painted metal with chips along the edges
  // Sprayed on, used hard: bare metal along the edges, scratches, dust that has settled where nothing rubs.
  float chip = max(smoothstep(0.46, 0.62, wf.b + 0.2 * wf.g) * (1.0 - smoothstep(0.002, 0.010, vFx.w)), smoothstep(0.35, 0.75, wr.a + (wf.b - 0.5) * 0.5));
  chip *= 0.18; cBare = chip; cHeight = wf.g * 0.00022 - chip * 0.0005;
  col *= 0.84 + 0.24 * grime; col = mix(col, vec3(0.06, 0.05, 0.042), cDirt * 0.55 * (1.0 - edgeW)); col = mix(col, vec3(0.36, 0.35, 0.34), chip * 0.9);
}
if (vFx.w < 0.9 && kind != 6 && kind != 3) {      // a stitched seam just inside the edge
  float line = 1.0 - smoothstep(0.0008, 0.0008 + px, abs(vFx.w - 0.0055));
  float dash = smoothstep(0.25, 0.35, abs(fract(vFx.z * 130.0) - 0.5) * 2.0 );
  cStitch = line * dash * fine;
  col = mix(col, col * 1.7 + 0.06, cStitch * 0.8);
  float groove = 1.0 - smoothstep(0.0, 0.0022, abs(vFx.w - 0.0055));
  cHeight -= groove * 0.0005 * fine;
}
hSoft = kind == 1 || kind == 8 ? 1.0 : kind == 0 ? 0.5 : kind == 2 || kind == 4 ? 0.25 : 0.0;
diffuseColor.rgb = col;
// ---- battle damage (damage.ts) ----
${DAMAGE_WORN}`;
const FRAG_ROUGH = /* glsl */ `#include <roughnessmap_fragment>
// (brushed metal: the lines of the brush are in its shine, not only in its colour)
roughnessFactor = clamp(vMat.z * (0.70 + 0.45 * grime + 0.25 * wf.g) + cDirt * 0.16 - cBare * 0.14 - (kind == 2 ? 0.10 : 0.0) + cBrush * 0.3, 0.12, 1.0);
if (hSoft > 0.4) roughnessFactor = max(roughnessFactor, 0.62);
// Rain: a film that runs down in streaks.
{ float film = uHk.x * clamp(0.35 + 0.7 * smoothstep(0.35, 0.65, texture2D(uWear, vec2((vP.x + vP.z) * 5.0, vP.y * 0.7)).g), 0.0, 1.0); roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.24 + 0.12 * wf.g), film * 0.75); diffuseColor.rgb *= 1.0 - (hSoft > 0.0 ? 0.24 : 0.06) * film; }
`;
const FRAG_METAL = /* glsl */ `#include <metalnessmap_fragment>
metalnessFactor = kind == 6 ? mix(vMat.w, 0.9, cBare) : vMat.w * (1.0 - 0.45 * cDirt);
`;
const FRAG_NORMAL = /* glsl */ `#include <normal_fragment_maps>
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 dH = vec2(dFdx(cHeight), dFdy(cHeight));
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  vec3 g = sign(det) * (dH.x * r1 + dH.y * r2);
  normal = normalize(max(abs(det), 1e-12) * normal - g); }
// What faces down or lies close to the body sees little of the sky.
hAO = mix(1.0, 0.72 + 0.28 * smoothstep(0.0, 0.012, vFx.w), 0.6) * (0.75 + 0.25 * smoothstep(0.0, 0.9, vP.y));
`;
const FRAG_EMIT = /* glsl */ `#include <emissivemap_fragment>
if (abs(vMat.x - 3.0) > 0.5 && kind != 5) cGlow *= 0.3;   // one light to a fighter: trim that glows only just does
if (kind == 7) { float scan = 0.82 + 0.18 * sin(vP.y * 420.0); totalEmissiveRadiance += vCol * cGlow * (0.45 + uPower) * mix(1.0, scan, fine); }
else totalEmissiveRadiance += (kind == 5 ? uGlowC : vCol) * cGlow * (0.55 + uPower);
`;

export function costumeMaterial(core: RenderCore, look: CostumeLook, rim: Rim, bin: Bin, damage?: Damage): CostumeMaterial {
  const power = { value: 0.45 };
  const pal = { value: Array.from({ length: 8 }, (_, i) => look.palette[i] ?? look.palette[Slot.Cloth]) };
  const glow = { value: look.glow };
  const make = (hurt?: Damage) => { // (only what is worn takes damage)
    const m = bin.add(core.material({ flat: false, color: '#ffffff', roughness: 0.6 })); damageDefine(m, core.preset.name === 'low');
    const prev = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (s, r) => {
      prev(s, r);
      Object.assign(s.uniforms, { uPal: pal, uGlowC: glow, uPower: power, uWear: { value: clothTexture() } }, damageUniforms(hurt)); bindRim(s.uniforms, rim);
      s.vertexShader = VERT + s.vertexShader.replace('#include <begin_vertex>', VERT_MAIN);
      s.fragmentShader = FRAG + heroLight(damageFinish(s.fragmentShader
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
        .replace('#include <metalnessmap_fragment>', FRAG_METAL)
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
        .replace('#include <emissivemap_fragment>', FRAG_EMIT)));
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|duel-costume';
    return m;
  };
  return { material: make(damage), carried: make(), power };
}
