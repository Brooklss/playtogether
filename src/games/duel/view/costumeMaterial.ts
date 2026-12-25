/**
 * The one material every worn or carried piece shares. Each vertex says which
 * palette colour it takes and what it is made of (garment.ts `Mat`), so cloth,
 * leather, rubber, brushed metal, stone and glowing panels of a costume are
 * drawn in a single call.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Bin } from './bin';
import { Slot } from './garment';
import type { Rim } from './rim';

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
const FRAG = /* glsl */ `
varying vec3 vCol; varying vec4 vMat; varying vec4 vFx; varying vec3 vP; varying float vKind;
uniform vec3 uGlowC; uniform float uPower; uniform vec3 rimColor; uniform float rimStrength;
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
float cHeight; float cGlow; float cStitch;
`;
const FRAG_COLOR = /* glsl */ `#include <color_fragment>
int kind = int(vKind + 0.5);
float px = max(length(fwidth(vP)), 1e-6);          // metres per pixel
float fine = 1.0 - smoothstep(0.0009, 0.0028, px);  // detail fades out with distance
cHeight = 0.0; cGlow = vFx.x; cStitch = 0.0;
vec3 col = vCol * vFx.y;
float grime = cN(vP * 23.0);
if (kind == 1 || kind == 8) {        // woven cloth: a fine twill (knit: coarse ribs)
  float s = kind == 8 ? 330.0 : 900.0;
  float w = kind == 8 ? sin(vFx.z * s) : sin((vP.x + vP.y) * s) * sin((vP.y - vP.x + vP.z) * s);
  float wf = 1.0 - smoothstep(0.0005, 0.0012, px);   // gone before it can shimmer
  cHeight = w * (kind == 8 ? 0.0009 : 0.00018) * wf;
  col *= 0.93 + 0.14 * grime + 0.05 * w * wf;
} else if (kind == 2) {              // leather: soft creases and worn patches
  float g = cN(vP * 260.0);
  cHeight = g * 0.0007 * fine;
  col *= mix(0.78, 1.16, grime) * (0.92 + 0.16 * g * fine);
} else if (kind == 3) {              // brushed metal
  float b = cN(vec3(vP.x * 70.0, vP.y * 1500.0, vP.z * 70.0));
  cHeight = b * 0.00008 * fine;
  col *= 0.93 + 0.1 * b * fine + 0.08 * grime;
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
  cGlow += (1.0 - smoothstep(0.018, 0.05 + aa, c)) * open * 1.25 * step(0.01, vFx.x + 1.0);
} else if (kind == 6) {              // painted metal with chips along the edges
  float chip = smoothstep(0.62, 0.72, cN(vP * 120.0)) * (1.0 - smoothstep(0.002, 0.009, vFx.w));
  col = mix(col * (0.95 + 0.1 * grime), vec3(0.42), chip * 0.8);
}
if (vFx.w < 0.9 && kind != 6) {      // a stitched seam just inside the edge
  float line = 1.0 - smoothstep(0.0008, 0.0008 + px, abs(vFx.w - 0.0055));
  float dash = smoothstep(0.25, 0.35, abs(fract(vFx.z * 130.0) - 0.5) * 2.0 );
  cStitch = line * dash * fine;
  col = mix(col, col * 1.7 + 0.06, cStitch * 0.8);
  float groove = 1.0 - smoothstep(0.0, 0.0022, abs(vFx.w - 0.0055));
  cHeight -= groove * 0.0005 * fine;
}
diffuseColor.rgb = col;
`;
const FRAG_ROUGH = /* glsl */ `#include <roughnessmap_fragment>
roughnessFactor = clamp(vMat.z * (0.88 + 0.24 * grime), 0.05, 1.0);
`;
const FRAG_METAL = /* glsl */ `#include <metalnessmap_fragment>
metalnessFactor = vMat.w;
`;
const FRAG_NORMAL = /* glsl */ `#include <normal_fragment_maps>
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 dH = vec2(dFdx(cHeight), dFdy(cHeight));
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  vec3 g = sign(det) * (dH.x * r1 + dH.y * r2);
  normal = normalize(max(abs(det), 1e-12) * normal - g); }
`;
const FRAG_EMIT = /* glsl */ `#include <emissivemap_fragment>
if (kind == 7) { float scan = 0.82 + 0.18 * sin(vP.y * 420.0); totalEmissiveRadiance += vCol * cGlow * (0.55 + uPower) * mix(1.0, scan, fine); }
else totalEmissiveRadiance += (kind == 5 ? uGlowC : vCol) * cGlow * (0.55 + uPower);
{ float rimF = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance += rimColor * (rimStrength * rimF * rimF * rimF * 0.8 * min(1.0, vFx.y * vFx.y)); }
`;

export function costumeMaterial(core: RenderCore, look: CostumeLook, rim: Rim, bin: Bin): CostumeMaterial {
  const power = { value: 0.45 };
  const pal = { value: Array.from({ length: 8 }, (_, i) => look.palette[i] ?? look.palette[Slot.Cloth]) };
  const glow = { value: look.glow };
  const make = () => {
    const m = bin.add(core.material({ flat: false, color: '#ffffff', roughness: 0.6 }));
    const prev = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (s, r) => {
      prev(s, r);
      Object.assign(s.uniforms, { uPal: pal, uGlowC: glow, uPower: power, rimColor: rim.color, rimStrength: rim.strength });
      s.vertexShader = VERT + s.vertexShader.replace('#include <begin_vertex>', VERT_MAIN);
      s.fragmentShader = FRAG + s.fragmentShader
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
        .replace('#include <metalnessmap_fragment>', FRAG_METAL)
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
        .replace('#include <emissivemap_fragment>', FRAG_EMIT);
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|duel-costume';
    return m;
  };
  return { material: make(), carried: make(), power };
}
