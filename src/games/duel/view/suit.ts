/**
 * The stretch fabric of the suit, painted onto the body: a patch for the hero
 * body's standard material. It draws only what is skin-tight cloth in real
 * life (panels, seams, weave, a line of inlay); boots, gloves, belts, emblems,
 * masks and armour are solid pieces worn over it (costume.ts).
 *
 * Every region of the suit is decided from the vertex's REST position (the
 * T-pose, in metres), which the vertex shader hands over untouched by the
 * skinning, so the boots, gloves, belt, emblem and pattern lines stay glued
 * to the same spot of the body however it moves. Edges are anti-aliased with
 * fwidth so they stay crisp at any distance.
 */
import * as THREE from 'three';
import type { Costume } from '../config/fighters';

/** Body landmarks (rest pose, metres) the suit is laid out from. */
export interface Marks {
  ankleY: number; kneeY: number; thighY: number; pelvisY: number;
  chestY: number; neckY: number; headY: number;
  shoulderX: number; elbowX: number; wristX: number; armY: number;
  eyeY: number; eyeZ: number; chinY: number; noseY: number; faceZ: number;
  /** Front of the chest at emblem height, and the emblem's centre height. */
  chestFrontZ: number; emblemY: number;
  /** Half width of the body at the waist (belt). */
  waistX: number;
}

export interface SuitUniforms {
  [k: string]: THREE.IUniform;
}

const PATTERNS: Costume['pattern'][] = ['strata', 'streaks', 'rays', 'stars', 'hexes', 'plates', 'tattoos'];
const MASKS: Costume['mask'][] = ['none', 'domino', 'cowl', 'visor', 'helmet'];

export function suitDefines(c: Costume): Record<string, number> {
  return {
    SUIT_SLEEVES: c.sleeves ? 1 : 0,
    SUIT_CUT: PATTERNS.indexOf(c.pattern),
    SUIT_PATTERN: PATTERNS.indexOf(c.pattern),
    SUIT_MASK: MASKS.indexOf(c.mask),
  };
}

const VERT_DECL = /* glsl */ `
attribute vec3 restPos;
varying vec3 vRest;
varying vec3 vRestN;
`;

const FRAG_DECL = /* glsl */ `
uniform vec3 uCloth; uniform vec3 uCloth2; uniform vec3 uTrim; uniform vec3 uGlowC; uniform vec3 uSkinTint;
uniform float uGlowAmt; uniform float uTrimGlow; uniform float uSuitRough; uniform float uSuitMetal; uniform float uTime;
uniform vec4 uLeg;   // ankleY, kneeY, thighY, pelvisY
uniform vec4 uArm;   // shoulderX, elbowX, wristX, armY
uniform vec4 uTorso; // chestY, neckY, headY, waistX
uniform vec4 uFace;  // eyeY, eyeZ, chinY, noseY
uniform vec4 uEmb;   // emblemY, chestFrontZ, emblem size, faceZ
uniform vec3 rimColor; uniform float rimStrength;
varying vec3 vRest;
varying vec3 vRestN;

float sAA(float d) { float f = max(fwidth(d), 1e-5); return smoothstep(-f, f, d); }
float lAA(float d, float w) { float f = max(fwidth(d), 1e-5); return 1.0 - smoothstep(w - f, w + f, abs(d)); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p) { return vec2(h21(p), h21(p + 17.3)); }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdHex(vec2 p, float r) { const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

`;

/** Runs right after the base colour texture has been read. Defines suitM, glowE, plateM. */
const FRAG_PAINT = /* glsl */ `
#include <map_fragment>
vec3 P = vRest;
vec3 RN = normalize(vRestN);
float ax = abs(P.x);
float y = P.y;
float ankleY = uLeg.x, kneeY = uLeg.y, thighY = uLeg.z, pelvisY = uLeg.w;
float chestY = uTorso.x, neckY = uTorso.y, headY = uTorso.z, waistX = uTorso.w;
float shX = uArm.x, elX = uArm.y, wrX = uArm.z, armY = uArm.w;

// --- where is this point?
float onArm = sAA(ax - (shX + 0.02)) * sAA(y - (chestY + 0.02));
float onHead = sAA(y - (neckY + 0.015));
float front = sAA(P.z - (uEmb.w - 0.06));
// collar line: under the jaw at the front, at the hairline behind
float backK = smoothstep(uEmb.w - 0.03, uEmb.w - 0.11, P.z);
float collar = mix(uFace.z + 0.004, headY + 0.02, backK);
#if SUIT_SLEEVES == 0
collar = mix(neckY + 0.005, neckY + 0.045, backK);
#endif
float skin = sAA(y - collar) * (1.0 - onArm);

// painted gloves reach under the gauntlet cuffs
float gloveX = wrX - 0.05;
float glove = onArm * sAA(ax - gloveX);
#if SUIT_CUT == 6
glove = 0.0; // bare hands
#endif
#if SUIT_SLEEVES == 0
float armhole = shX - 0.03;
float armZone = sAA(y - (chestY - 0.06));
float bare = sAA(ax - armhole) * armZone * (1.0 - glove);
skin = max(skin, bare);
float binding = armZone * lAA(ax - armhole + 0.007, 0.007);
#else
float binding = 0.0;
#endif
float boot = sAA(ankleY + 0.1 - y) * (1.0 - onArm);
float seam = 0.0;

// --- the cut: panels of the second cloth, each edged with a sewn seam
float cut = 1e3;   // signed distance to the panel (negative = inside)
float sideZ = P.z + 0.035;
#if SUIT_CUT == 0
  // vest: quilted flanks and inner legs
  cut = 0.085 - ax + 0.35 * abs(sideZ) + 0.25 * max(y - chestY, 0.0);
  cut = mix(cut, abs(sideZ + 0.01) - 0.028, step(y, thighY - 0.05));
#elif SUIT_CUT == 1
  // wind: a long panel sweeping from the armpit round to the knee
  cut = abs(sideZ - 0.045 * sin((y - thighY) * 5.0)) - 0.034;
#elif SUIT_CUT == 2
  // sun: tapering side panels
  cut = abs(sideZ) - 0.045 * smoothstep(kneeY - 0.1, chestY, y);
#elif SUIT_CUT == 3
  // fold: slanted facets
  cut = abs(fract((y + sideZ * 0.8) * 2.6) - 0.5) / 2.6 - 0.09 + 0.6 * max(0.06 - ax, 0.0);
#elif SUIT_CUT == 4
  // engineer: straight side panels
  cut = max(abs(sideZ) - 0.038, -(y - ankleY));
#elif SUIT_CUT == 6
  // herdsman: plain wool, one piece
  cut = 1.0;
#else
  cut = -1.0;
#endif
cut = mix(cut, abs(P.y - armY + 0.004) + (RN.y > 0.0 ? 1.0 : 0.0) - 0.022, onArm);
float panel = (1.0 - smoothstep(-fwidth(cut), fwidth(cut), cut)) * (1.0 - onHead);
seam = (1.0 - smoothstep(0.0008, 0.0008 + fwidth(cut), abs(cut))) * (1.0 - onHead);
#if SUIT_CUT == 5
seam = 0.0;
#endif
seam *= 1.0 - smoothstep(0.006, 0.02, fwidth(cut));
// centre-back and inseam
seam = max(seam, lAA(P.x, 0.0007) * step(P.z, -0.02) * (1.0 - onHead));

// --- pattern: a quiet line of trim, only where it reads
float pat = 0.0;
#if SUIT_PATTERN == 3
{ // stars: a thin constellation running down the outer leg and arm
  vec2 q = onArm > 0.5 ? vec2(ax * 5.0, P.z * 5.0) : vec2(y * 5.0, (P.z + 0.02) * 5.0);
  float c = floor(q.x), f = q.x - c;
  float y0 = (h21(vec2(c, 3.0)) - 0.5) * 0.24, y1 = (h21(vec2(c + 1.0, 3.0)) - 0.5) * 0.24;
  float d = sdSeg(vec2(f, q.y), vec2(0.0, y0), vec2(1.0, y1));
  float aa = fwidth(q.x) + 1e-4;
  float line = 1.0 - smoothstep(0.012, 0.012 + aa, d);
  float dot_ = 1.0 - smoothstep(0.04, 0.04 + aa, min(length(vec2(f, q.y - y0)), length(vec2(f - 1.0, q.y - y1))));
  pat = max(line * 0.55, dot_) * (onArm > 0.5 ? step(0.3, RN.y) : step(0.45, abs(RN.x)));
}
#elif SUIT_PATTERN == 4
{ // hexes: honeycomb inlay fading out of the side panels
  vec2 g = vec2(P.z + 0.035, y) * 22.0;
  vec2 r = vec2(1.0, 1.732), h = r * 0.5;
  vec2 a = mod(g, r) - h, b = mod(g - h, r) - h;
  vec2 q = dot(a, a) < dot(b, b) ? a : b;
  float d = sdHex(q.yx, 0.5);
  pat = (1.0 - smoothstep(0.035, 0.035 + fwidth(g.x) * 1.5, abs(d))) * panel * (1.0 - onArm) * 0.6;
}
#elif SUIT_PATTERN == 0
{ // strata: quilted rows, stitched, unlit
  float row = abs(fract(y * 26.0 + 0.12 * sin(P.x * 40.0)) - 0.5);
  seam = max(seam, (1.0 - smoothstep(0.02, 0.02 + fwidth(y) * 26.0, row)) * panel * (1.0 - onArm) * 0.7);
}
#elif SUIT_PATTERN == 1
  pat = (1.0 - smoothstep(0.0016, 0.0016 + fwidth(cut), abs(cut + 0.006))) * (1.0 - onHead);
#elif SUIT_PATTERN == 2
  pat = (1.0 - smoothstep(0.0022, 0.0022 + fwidth(cut), abs(cut - 0.004))) * (1.0 - onHead) * step(0.004, 0.045 * smoothstep(kneeY - 0.1, chestY, y));
#endif
pat *= (1.0 - skin) * (1.0 - boot);
float ink = 0.0;
#if SUIT_PATTERN == 6
{ // storm tattoos on the bare arms: a forked bolt down the outside, a thinner one behind it, rings at the joints
  float u = ax - shX, v = atan(RN.z, RN.y), R = mix(0.055, 0.034, smoothstep(shX, wrX, ax)), px = fwidth(u) + 1e-5;
  float z1 = abs(fract(u * 8.5) - 0.5) * 2.0, z2 = abs(fract(u * 8.5 + 0.23) - 0.5) * 2.0;
  float d1 = abs(v - 0.1 - (z1 - 0.5) * 1.15) * R / 1.35, d2 = abs(v - 1.35 + (z2 - 0.5) * 0.7) * R / 1.1, d3 = abs(v + 1.15 + (z2 - 0.5) * 0.7) * R / 1.1;
  float line = max(1.0 - smoothstep(0.0036, 0.0036 + px, d1), 0.8 * (1.0 - smoothstep(0.0018, 0.0018 + px, min(d2, d3))));
  float run = smoothstep(0.045, 0.06, u) * (1.0 - smoothstep(wrX - shX - 0.085, wrX - shX - 0.075, u)) * step(0.018, abs(ax - elX - 0.005));
  float r = min(min(abs(u - 0.052), abs(u - 0.062)), min(abs(ax - elX + 0.02), abs(ax - elX - 0.03)));
  r = min(r, min(abs(ax - wrX + 0.062), abs(ax - wrX + 0.072)));
  ink = max(line * run, 1.0 - smoothstep(0.0022, 0.0022 + px, r)) * onArm;
  // three short strokes under each eye
  vec2 f = vec2(abs(P.x) - 0.034, y - (uFace.x - 0.036));
  for (int i = 0; i < 3; i++) { vec2 q = f - vec2(float(i - 1) * 0.0105, -abs(float(i - 1)) * 0.002); ink = max(ink, (1.0 - smoothstep(0.0, px, sdBox(q, vec2(0.0018, 0.0075)))) * onHead * front * (1.0 - onArm) * 0.75); }
  ink *= skin;
}
#endif

// --- hood lining on the face: leaves the mouth and jaw free
#if SUIT_MASK == 2 || SUIT_MASK == 4
float lowerFace = sAA(uFace.w - y) * sAA(P.z - (uEmb.w - 0.06));
skin = skin * lowerFace;
#endif

float suitM = 1.0 - skin;

// --- colour
vec3 cloth = mix(uCloth, uCloth2, max(panel, max(glove, boot)));
#if SUIT_MASK == 2 || SUIT_MASK == 4
cloth = mix(cloth, uCloth * 1.5, onHead * (1.0 - onArm));
#endif
cloth = mix(cloth, uCloth2 * 0.55, binding);
// woven stretch fabric: a fine twill that fades with distance
float pxm = max(length(fwidth(P)), 1e-6), fineK = 1.0 - smoothstep(0.0004, 0.0010, pxm);
float weave = sin((P.x + P.y) * 1250.0) * sin((P.y - P.x + P.z) * 1250.0);
cloth *= 1.0 + 0.09 * weave * fineK;
cloth *= 1.0 - 0.5 * seam;
cloth = mix(cloth, uTrim, pat * 0.85);
// keep a little of the sculpt's shading so folds and muscles read
float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
cloth *= mix(1.0, clamp(lum * 2.2, 0.55, 1.25), 0.3);
diffuseColor.rgb = mix(diffuseColor.rgb * uSkinTint, cloth, suitM);
#if SUIT_PATTERN == 3 || SUIT_PATTERN == 4
float glowE = pat * uGlowAmt * suitM;
#elif SUIT_PATTERN == 6
float glowE = ink * uGlowAmt;
diffuseColor.rgb = mix(diffuseColor.rgb, uGlowC * 0.5, ink * 0.75);
#else
float glowE = 0.0;
#endif
float plateM = suitM;
`;

const FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, uSuitRough + 0.1 * panel + 0.12 * seam, suitM);
`;
const FRAG_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, uSuitMetal * plateM, suitM);
`;
const FRAG_EMIT = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += uGlowC * glowE;
{ float rimF = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance += rimColor * (rimStrength * rimF * rimF * rimF); }
`;

function swap(src: string, find: string, put: string): string {
  if (!src.includes(find)) {
    console.error(`[suit] shader snippet not found: ${find}`);
    return src;
  }
  return src.replace(find, () => put);
}

/** Uniforms for one fighter's suit. */
export function suitUniforms(m: Marks, emblemSize: number): SuitUniforms {
  return {
    uCloth: { value: new THREE.Color() }, uCloth2: { value: new THREE.Color() }, uTrim: { value: new THREE.Color() },
    uGlowC: { value: new THREE.Color() }, uSkinTint: { value: new THREE.Color(1, 1, 1) },
    uGlowAmt: { value: 0.6 }, uTrimGlow: { value: 0 }, uSuitRough: { value: 0.5 }, uSuitMetal: { value: 0 }, uTime: { value: 0 },
    uLeg: { value: new THREE.Vector4(m.ankleY, m.kneeY, m.thighY, m.pelvisY) },
    uArm: { value: new THREE.Vector4(m.shoulderX, m.elbowX, m.wristX, m.armY) },
    uTorso: { value: new THREE.Vector4(m.chestY, m.neckY, m.headY, m.waistX) },
    uFace: { value: new THREE.Vector4(m.eyeY, m.eyeZ, m.chinY, m.noseY) },
    uEmb: { value: new THREE.Vector4(m.emblemY, m.chestFrontZ, emblemSize, m.faceZ) },
  };
}

/** Turn a (cloned) body material into the suit. `rim` uniforms are shared with the stage. */
export function applySuit(mat: THREE.MeshStandardMaterial, u: SuitUniforms, defines: Record<string, number>, rim: { color: THREE.IUniform; strength: THREE.IUniform }, key: string) {
  mat.defines = { ...(mat.defines ?? {}), ...defines };
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    Object.assign(s.uniforms, u);
    s.uniforms.rimColor = rim.color;
    s.uniforms.rimStrength = rim.strength;
    s.vertexShader = VERT_DECL + swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = restPos;\nvRestN = normal;');
    let f = FRAG_DECL + s.fragmentShader;
    f = swap(f, '#include <map_fragment>', FRAG_PAINT);
    f = swap(f, '#include <roughnessmap_fragment>', FRAG_ROUGH);
    f = swap(f, '#include <metalnessmap_fragment>', FRAG_METAL);
    f = swap(f, '#include <emissivemap_fragment>', FRAG_EMIT);
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `duel-suit-${key}`;
  mat.needsUpdate = true;
}
