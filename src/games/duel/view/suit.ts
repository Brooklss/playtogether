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
import { DAMAGE_BODY, DAMAGE_DECL, damageFinish } from './damage';
import { clothTexture } from './realkit';
import { HERO_DECL, bindRim, heroLight, type Rim } from './rim';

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

const PATTERNS: Costume['pattern'][] = ['strata', 'streaks', 'rays', 'stars', 'hexes', 'plates', 'tattoos', 'rigger'];
const MASKS: Costume['mask'][] = ['none', 'domino', 'cowl', 'visor', 'helmet'];

/** `variant`: who of those who share a costume's outline it is: some have bare hands, and Kiln is made of clay. */
export function suitDefines(c: Costume, variant?: string): Record<string, number> {
  return {
    SUIT_BARE: variant === 'strait' || variant === 'kiln' ? 1 : 0,
    SUIT_CLAY: variant === 'kiln' ? 1 : 0,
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

const FRAG_DECL = HERO_DECL + /* glsl */ `
uniform vec3 uCloth; uniform vec3 uCloth2; uniform vec3 uTrim; uniform vec3 uGlowC; uniform vec3 uSkinTint;
uniform float uGlowAmt; uniform float uTrimGlow; uniform float uSuitRough; uniform float uSuitMetal; uniform float uTime;
uniform vec4 uLeg;   // ankleY, kneeY, thighY, pelvisY
uniform vec4 uArm;   // shoulderX, elbowX, wristX, armY
uniform vec4 uTorso; // chestY, neckY, headY, waistX
uniform vec4 uFace;  // eyeY, eyeZ, chinY, noseY
uniform vec4 uEmb;   // emblemY, chestFrontZ, emblem size, faceZ
uniform sampler2D uWear;
varying vec3 vRest;
varying vec3 vRestN;
float suitH = 0.0; float suitAO = 1.0;

float sAA(float d) { float f = max(fwidth(d), 1e-5); return smoothstep(-f, f, d); }
float lAA(float d, float w) { float f = max(fwidth(d), 1e-5); return 1.0 - smoothstep(w - f, w + f, abs(d)); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p) { return vec2(h21(p), h21(p + 17.3)); }
${DAMAGE_DECL}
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
#if SUIT_CUT == 6 || SUIT_BARE == 1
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
#elif SUIT_CUT == 7
  // The side panel snakes from the shoulder to the outside of the shin.
  cut = abs(sideZ + 0.042 * sin((y - pelvisY) * 7.0)) - 0.045;
  cut = min(cut, y - (pelvisY + 0.19 - 1.25 * ax));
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
#elif SUIT_PATTERN == 7
  pat = (lAA(cut - 0.006, 0.004) + 0.5 * lAA(cut - 0.018, 0.0018)) * (1.0 - onHead);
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

// Full masks continue under the jaw and into the collar.
#if SUIT_MASK == 2 || SUIT_MASK == 4
skin = 0.0;
#endif

#if SUIT_CUT == 0
// Let the sculpted chest and back show above the waist.
skin = max(skin, sAA(y - pelvisY - 0.07) * (1.0 - onArm));
float crack = abs(fract((y - chestY) * 19.0) - 0.5) * 0.033;
float vein = ax - 0.09 + (y - chestY) * 0.61 + crack + 0.005 * sin(y * 125.0);
ink = max(lAA(vein, 0.0025), lAA(vein - (y - chestY) * 0.42, 0.0013))
    * smoothstep(chestY - 0.14, chestY, y) * (1.0 - onHead) * front * (1.0 - onArm) * skin;
#endif
float suitM = 1.0 - skin;

// --- colour
vec3 cloth = mix(uCloth, uCloth2, max(panel, max(glove, boot)));
#if SUIT_MASK == 2 || SUIT_MASK == 4
cloth = mix(cloth, uCloth2 * 0.75, onHead * (1.0 - onArm));
#endif
cloth = mix(cloth, uCloth2 * 0.55, binding);
// Worn fabric: creases where the body bends, pulled tight elsewhere; stains, faded where it rubs; a fine twill close up.
float pxm = max(length(fwidth(P)), 1e-6), fineK = 1.0 - smoothstep(0.0004, 0.0010, pxm);
vec2 cu = onArm > 0.5 ? vec2(P.x, abs(RN.y) > abs(RN.z) ? P.z : P.y) : (abs(RN.x) > abs(RN.z) ? P.zy : P.xy);
vec4 wr = texture2D(uWear, (onArm > 0.5 ? cu.yx : cu) * vec2(3.2, 3.6)), wf = texture2D(uWear, cu * 9.0 + 0.3);
float bend = exp(-pow((y - kneeY) * 9.0, 2.0)) + exp(-pow((y - thighY) * 8.0, 2.0)) + 0.9 * exp(-pow((y - pelvisY - 0.12) * 9.0, 2.0)) + 0.7 * exp(-pow((y - ankleY - 0.06) * 12.0, 2.0));
bend = mix(bend, exp(-pow((ax - elX) * 11.0, 2.0)) + exp(-pow((ax - shX - 0.03) * 12.0, 2.0)) + 0.6 * exp(-pow((ax - wrX + 0.05) * 14.0, 2.0)), onArm);
bend = min(1.0, bend) * (1.0 - onHead);
float weave = sin((P.x + P.y) * 1250.0) * sin((P.y - P.x + P.z) * 1250.0);
cloth *= 1.0 + 0.09 * weave * fineK;
// What can be seen from where a fight is watched (the twill is far too fine for that): the main cloth is pressed into
// diamonds a thumb wide, the panels are left smooth, and gloves and boots are leather. Three materials on one body.
float hide = max(glove, boot);
vec2 cq = vec2(cu.x + cu.y * 0.82, cu.x - cu.y * 0.82) * 30.0, cf = abs(fract(cq) - 0.5);
float emboss = smoothstep(0.5, 0.34, max(cf.x, cf.y));
float embK = (1.0 - smoothstep(0.0056, 0.0105, pxm)) * (1.0 - max(panel, hide)) * (1.0 - onHead) * (1.0 - 0.7 * uSuitMetal);
cloth *= 1.0 - 0.16 * (1.0 - emboss) * embK;
// Cloth gathers in rings where a joint bends.
float gather = sin((onArm > 0.5 ? ax : y) * 96.0 + wr.g * 9.0 + wr.r * 5.0) * bend * (1.0 - smoothstep(0.012, 0.024, pxm));
cloth *= 1.0 + 0.07 * gather;
cloth *= 1.0 - 0.6 * seam;
cloth *= (0.70 + 0.52 * wr.b) * (0.86 + 0.28 * wf.g) * (0.82 + 0.3 * mix(0.6, wr.r, 0.35 + 0.65 * bend));
{ float cl = dot(cloth, vec3(0.3, 0.55, 0.15)); cloth = mix(vec3(cl), cloth, 0.86) + 0.004; }
cloth = mix(cloth, uTrim, pat * 0.85);
// keep a little of the sculpt's shading so folds and muscles read
float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
cloth *= mix(1.0, clamp(lum * 2.2, 0.55, 1.25), 0.3);
vec3 skinC = diffuseColor.rgb * uSkinTint; skinC *= 0.9 + 0.2 * wf.b; skinC.r *= 1.0 + 0.10 * (wr.b - 0.5); skinC /= 1.0 + 0.9 * max(0.0, dot(skinC, vec3(0.3, 0.55, 0.15)) - 0.3);
#if SUIT_CLAY == 1
// Fired clay: only the light and dark of the sculpt is kept, no blood under it; chalky where it is worn, brown where dirt has settled.
{ float cl = clamp(lum * 2.4, 0.5, 1.15); skinC = vec3(0.58, 0.515, 0.44) * uSkinTint / 1.3 * mix(0.62, 1.0, cl) * (0.84 + 0.26 * wf.b); skinC = mix(skinC, skinC * vec3(0.70, 0.60, 0.50), 0.6 * smoothstep(0.5, 0.78, wr.b)); }
#endif
diffuseColor.rgb = mix(skinC, cloth, suitM);
suitH = (wr.r * (0.0022 + 0.0072 * bend) + wf.g * 0.00035) * suitM + wf.g * 0.00022 * (1.0 - suitM) + 0.0011 * (1.0 - seam) * suitM;
// (the relief itself stops sooner than its colour: smaller than a dot of the picture it would only glitter)
suitH += (emboss * 0.0011 * embK * (1.0 - smoothstep(0.0026, 0.0052, pxm)) + gather * 0.0021 * (1.0 - 0.5 * hide)) * suitM;
// Parts of the body that face each other see little of the sky.
{ float inner = smoothstep(0.25, -0.7, RN.x * sign(P.x)), legs = sAA(pelvisY + 0.02 - y) * (1.0 - onArm); suitAO = 1.0 - 0.55 * inner * legs - 0.45 * smoothstep(0.1, -0.9, RN.y) * (1.0 - legs * 0.6) - 0.35 * exp(-pow((y - collar) * 22.0, 2.0)) * (1.0 - onArm); suitAO *= 0.72 + 0.28 * smoothstep(0.0, 0.9, y); }
#if SUIT_PATTERN == 3 || SUIT_PATTERN == 4 || SUIT_PATTERN == 7
float glowE = pat * uGlowAmt * 0.12 * suitM; // (a line of inlay, not a lamp)
#elif SUIT_PATTERN == 6 || SUIT_PATTERN == 0
float glowE = ink * uGlowAmt * 0.3;
diffuseColor.rgb = mix(diffuseColor.rgb, uGlowC * 0.32, ink * 0.8);
#else
float glowE = 0.0;
#endif
float plateM = suitM;
// ---- battle damage (damage.ts) ----
${DAMAGE_BODY}`;

const FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(clamp(roughnessFactor * (0.92 + 0.35 * wf.g + 0.2 * wr.b) - 0.10 * smoothstep(0.35, 0.8, wr.g), 0.46, 0.9), mix(clamp((uSuitRough * 0.9 + 0.06 + 0.1 * panel + 0.12 * seam + 0.14 * (1.0 - emboss) * embK) * (0.74 + 0.42 * wr.b), 0.34, 1.0), 0.36 + 0.22 * wr.b + 0.1 * wf.g, hide), suitM);
// Rain: a film that runs down in streaks; it lies on what looks up.
{ float film = uHk.x * clamp(0.45 + 0.45 * RN.y + 0.7 * smoothstep(0.35, 0.65, texture2D(uWear, vec2((ax + P.z) * 5.0, y * 0.7)).g), 0.0, 1.0); roughnessFactor = mix(roughnessFactor, 0.24 + 0.12 * wf.g, film * 0.75); diffuseColor.rgb *= 1.0 - (0.10 + 0.16 * suitM) * film; }
`;
const FRAG_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, uSuitMetal * plateM, suitM);
`;
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 dH = vec2(dFdx(suitH), dFdy(suitH));
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  normal = normalize(max(abs(det), 1e-12) * normal - sign(det) * (dH.x * r1 + dH.y * r2)); }
// (what the shared light needs to know, see rim.ts)
hAO = suitAO; hSkin = (1.0 - suitM) * (SUIT_CLAY == 1 ? 0.12 : 1.0); hSoft = suitM * smoothstep(0.42, 0.7, uSuitRough) * (1.0 - 0.8 * hide);
`;
const FRAG_EMIT = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += uGlowC * glowE;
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
    uWear: { value: clothTexture() },
    uGlowAmt: { value: 0.6 }, uTrimGlow: { value: 0 }, uSuitRough: { value: 0.5 }, uSuitMetal: { value: 0 }, uTime: { value: 0 },
    uLeg: { value: new THREE.Vector4(m.ankleY, m.kneeY, m.thighY, m.pelvisY) },
    uArm: { value: new THREE.Vector4(m.shoulderX, m.elbowX, m.wristX, m.armY) },
    uTorso: { value: new THREE.Vector4(m.chestY, m.neckY, m.headY, m.waistX) },
    uFace: { value: new THREE.Vector4(m.eyeY, m.eyeZ, m.chinY, m.noseY) },
    uEmb: { value: new THREE.Vector4(m.emblemY, m.chestFrontZ, emblemSize, m.faceZ) },
  };
}

/** Turn a (cloned) body material into the suit. `rim` uniforms are shared with the stage. */
export function applySuit(mat: THREE.MeshStandardMaterial, u: SuitUniforms, defines: Record<string, number>, rim: Rim, key: string) {
  mat.defines = { ...(mat.defines ?? {}), ...defines };
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    Object.assign(s.uniforms, u);
    bindRim(s.uniforms, rim);
    s.vertexShader = VERT_DECL + swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = restPos;\nvRestN = normal;');
    let f = FRAG_DECL + s.fragmentShader;
    f = swap(f, '#include <map_fragment>', FRAG_PAINT);
    f = swap(f, '#include <roughnessmap_fragment>', FRAG_ROUGH);
    f = swap(f, '#include <metalnessmap_fragment>', FRAG_METAL);
    f = swap(f, '#include <normal_fragment_maps>', FRAG_NORMAL);
    f = swap(f, '#include <emissivemap_fragment>', FRAG_EMIT);
    s.fragmentShader = heroLight(damageFinish(f));
  };
  mat.customProgramCacheKey = () => `duel-suit-${key}`;
  mat.needsUpdate = true;
}
