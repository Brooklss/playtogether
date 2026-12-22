/**
 * The painted superhero suit: a patch for the hero body's standard material.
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

const EMBLEMS: Costume['emblem'][] = ['peaks', 'gust', 'sun', 'fold', 'hex', 'piston'];
const PATTERNS: Costume['pattern'][] = ['strata', 'streaks', 'rays', 'stars', 'hexes', 'plates'];
const MASKS: Costume['mask'][] = ['none', 'domino', 'cowl', 'visor', 'helmet'];

export function suitDefines(c: Costume, trunks: boolean): Record<string, number> {
  return {
    SUIT_SLEEVES: c.sleeves ? 1 : 0,
    SUIT_EMBLEM: EMBLEMS.indexOf(c.emblem),
    SUIT_PATTERN: PATTERNS.indexOf(c.pattern),
    SUIT_MASK: MASKS.indexOf(c.mask),
    SUIT_TRUNKS: trunks ? 1 : 0,
    SUIT_ARMOR: c.armor === 'heavy' ? 2 : c.armor === 'light' ? 1 : 0,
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

// Signed distance to the chest emblem (negative = paint), u in emblem units (about -1..1).
float emblemSD(vec2 u) {
  float th = 0.075;
#if SUIT_EMBLEM == 0
  // peaks: three stacked chevrons
  float d = 1e3;
  for (int k = 0; k < 3; k++) {
    float fk = float(k), w = 0.85 - fk * 0.17, y0 = -0.62 + fk * 0.42;
    float c = abs((u.y - y0) - (w - abs(u.x)) * 0.75) * 0.8 - th;
    d = min(d, max(c, abs(u.x) - w));
  }
  return d;
#elif SUIT_EMBLEM == 1
  // gust: three curved streaks, tapering
  float d = 1e3;
  for (int k = 0; k < 3; k++) {
    float fk = float(k), x0 = -0.8 + fk * 0.22;
    float y = -0.42 + fk * 0.42 + 0.22 * sin(u.x * 2.6 + fk * 0.9);
    float t = clamp((u.x - x0) / (0.85 - x0), 0.0, 1.0);
    float c = abs(u.y - y) * 0.85 - th * (1.3 - t);
    d = min(d, max(c, max(x0 - u.x, u.x - 0.85)));
  }
  return d;
#elif SUIT_EMBLEM == 2
  // sun: a half disc rising over a horizon bar, with five short rays above it
  vec2 p = u - vec2(0.0, -0.28);
  float r = length(p);
  float disc = max(r - 0.44, -p.y);
  float bar = sdBox(u - vec2(0.0, -0.44), vec2(0.86, 0.06));
  float a = clamp(atan(p.y, p.x), 0.3, 2.84);
  float sec = mod(a - 0.3 + 0.3175, 0.635) - 0.3175;
  vec2 q = r * vec2(cos(sec), sin(sec));
  float ray = max(sdBox(q - vec2(0.78, 0.0), vec2(0.15, 0.05)), -p.y + 0.05);
  return min(min(disc, bar), ray);
#elif SUIT_EMBLEM == 3
  // fold: two overlapping angled squares (outlines)
  float a = abs(sdBox(rot2(0.785) * (u - vec2(-0.2, 0.05)), vec2(0.44))) - th;
  float b = abs(sdBox(rot2(0.26) * (u - vec2(0.24, -0.08)), vec2(0.38))) - th;
  return min(a, b);
#elif SUIT_EMBLEM == 4
  // hex: hexagon outline with a dot
  return min(abs(sdHex(u, 0.72)) - th, length(u) - 0.17);
#else
  // piston: a ring with a vertical bar
  return min(abs(length(u) - 0.6) - th * 1.2, sdBox(u, vec2(0.11, 0.9)));
#endif
}

// Pattern lines on a 2D projection of the suit; returns 0..1 (line coverage).
float patternAt(vec2 p, vec2 e) {
#if SUIT_PATTERN == 0
  // strata: wavering horizontal rock seams with breaks
  float y = p.y * 7.0 + 0.18 * sin(p.x * 23.0 + floor(p.y * 7.0) * 2.1) + 0.08 * sin(p.x * 61.0);
  float cell = floor(y);
  float gap = step(0.45, fract(p.x * 2.3 + h21(vec2(cell, 3.0)))) * step(0.3, h21(vec2(cell, 11.0)));
  return lAA(fract(y) - 0.5, 0.035) * gap;
#elif SUIT_PATTERN == 1
  // streaks: long diagonal wind streaks
  float s = (p.y - p.x * 0.55) * 9.0;
  float row = floor(s);
  float dash = smoothstep(0.0, 0.25, fract(p.x * 1.6 + h21(vec2(row, 1.0)))) * step(fract(p.x * 1.6 + h21(vec2(row, 1.0))), 0.62);
  return lAA(fract(s) - 0.5, 0.05) * dash * step(0.35, h21(vec2(row, 7.0)));
#elif SUIT_PATTERN == 2
  // rays: lines radiating from the emblem
  vec2 d = p - e;
  float a = atan(d.y, d.x) * 12.0 / 6.2832;
  float r = length(d);
  return lAA(fract(a) - 0.5, 0.035 + 0.006 / max(r, 0.05)) * smoothstep(0.14, 0.22, r) * (1.0 - smoothstep(0.35, 0.7, r));
#elif SUIT_PATTERN == 3
  // stars: thin constellation lines with small dots
  vec2 g = p * 4.2;
  vec2 c = floor(g);
  float line = 0.0, dot = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 n = c + vec2(i, j);
    vec2 a = n + 0.2 + 0.6 * h22(n);
    vec2 b1 = n + vec2(1.0, 0.0); b1 += 0.2 + 0.6 * h22(b1);
    vec2 b2 = n + vec2(0.0, 1.0); b2 += 0.2 + 0.6 * h22(b2);
    float on1 = step(0.72, h21(n + 5.1)), on2 = step(0.78, h21(n + 9.7));
    float f = fwidth(g.x) * 1.2;
    line = max(line, on1 * (1.0 - smoothstep(0.012, 0.012 + f, sdSeg(g, a, b1))));
    line = max(line, on2 * (1.0 - smoothstep(0.012, 0.012 + f, sdSeg(g, a, b2))));
    float rr = 0.025 + 0.035 * h21(n + 2.3);
    dot = max(dot, 1.0 - smoothstep(rr, rr + f, length(g - a)));
  }
  return max(line * 0.7, dot);
#elif SUIT_PATTERN == 4
  // hexes: a honeycomb of thin glowing lines
  vec2 g = p * 6.0;
  vec2 r = vec2(1.0, 1.732);
  vec2 h = r * 0.5;
  vec2 a = mod(g, r) - h, b = mod(g - h, r) - h;
  vec2 q = dot(a, a) < dot(b, b) ? a : b;
  float d = sdHex(q.yx, 0.5);
  return lAA(d, 0.022);
#else
  // plates: armour panel lines, staggered
  float row = floor(p.y * 4.0);
  float x = p.x * 3.0 + (mod(row, 2.0) * 0.5);
  return max(lAA(fract(p.y * 4.0) - 0.5, 0.025), lAA(fract(x) - 0.5, 0.018));
#endif
}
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

// gloves from mid-forearm, a cuff line where they start
float gloveX = elX + 0.42 * (wrX - elX);
float glove = onArm * sAA(ax - gloveX);
float cuff = onArm * lAA(ax - gloveX - 0.016, 0.009);
#if SUIT_SLEEVES == 0
// bare arms from the shoulder seam to the glove
float armhole = shX - 0.035;
float bare = sAA(ax - armhole) * sAA(y - (chestY - 0.06)) * (1.0 - glove);
skin = max(skin, bare);
cuff = max(cuff, sAA(ax - armhole) * sAA(y - (chestY - 0.06)) * lAA(ax - armhole - 0.006, 0.006) * (1.0 - onArm * 0.0));
#endif
// boots below mid-shin, cuff above
float bootTop = ankleY + 0.55 * (kneeY - ankleY);
float boot = sAA(bootTop - y) * (1.0 - onArm);
float bootCuff = lAA(y - bootTop - 0.014, 0.012) * (1.0 - onArm);
// belt at the waist
float beltY = pelvisY + 0.065;
float belt = lAA(y - beltY, 0.024) * (1.0 - onArm);
float beltEdge = lAA(abs(y - beltY) - 0.024, 0.004) * (1.0 - onArm);
// trunks: from the belt down, cut high on the hip
float trunks = 0.0;
#if SUIT_TRUNKS == 1
float cut = thighY - 0.07 + 0.55 * max(ax - 0.05, 0.0);
trunks = sAA(beltY - y) * sAA(y - cut) * (1.0 - onArm);
#endif
// side panels down the flanks and legs, a stripe along the inner arm
float side = 0.0;
float seam = 0.0;
float armStripe = onArm * sAA(-RN.y - 0.55) * (1.0 - glove);
// shoulder yoke: a second-colour panel over the shoulders and upper chest
float yoke = sAA(y - (chestY + 0.14 - 0.55 * max(0.13 - ax, 0.0))) * (1.0 - onHead) * (1.0 - onArm);
seam = lAA(y - (chestY + 0.14 - 0.55 * max(0.13 - ax, 0.0)), 0.003) * (1.0 - onHead) * (1.0 - onArm);

// --- chest emblem
vec2 eu = vec2(P.x, y - uEmb.x) / uEmb.z;
float embZone = front * sAA(P.z - (uEmb.y - 0.07)) * (1.0 - onArm);
float eSD = emblemSD(eu) * uEmb.z;
float emb = embZone * (1.0 - smoothstep(-fwidth(eSD), fwidth(eSD), eSD));
float embHalo = embZone * (1.0 - smoothstep(0.0, 0.012, abs(eSD + 0.004))) * 0.0;

// --- pattern, projected front/back on (x, y) and on the sides on (z, y)
vec2 pp = mix(vec2(P.x, y), vec2(P.z * sign(P.x) + 0.37, y), smoothstep(0.55, 0.85, abs(RN.x)));
#if SUIT_PATTERN == 2
float pat = patternAt(vec2(P.x, y), vec2(0.0, uEmb.x)) * front;
#else
float pat = patternAt(pp + (onArm > 0.5 ? vec2(0.0, 0.31) : vec2(0.0)), vec2(0.0, uEmb.x));
#endif
pat *= (1.0 - glove) * (1.0 - boot) * (1.0 - belt) * (1.0 - skin) * (1.0 - emb) * sAA(eSD - 0.012);

// --- masks painted on the face
float domino = 0.0;
#if SUIT_MASK == 1
float dy = y - uFace.x - 0.006 + 0.08 * max(ax - 0.035, 0.0);
domino = sAA(0.021 + 0.22 * max(ax - 0.02, 0.0) - abs(dy)) * sAA(0.078 - ax) * sAA(P.z - (uFace.y - 0.07)) * onHead;
#endif
#if SUIT_MASK == 2 || SUIT_MASK == 4
// cowl: the hood leaves the mouth and jaw free
float lowerFace = sAA(uFace.w - y) * sAA(P.z - (uEmb.w - 0.045)) * sAA(0.07 - ax + 0.6 * max(uFace.w - y, 0.0) * 0.0);
skin = skin * lowerFace;
#endif
domino *= skin;

float suitM = 1.0 - skin;

// --- colour
vec3 cloth = uCloth;
cloth = mix(cloth, uCloth2, yoke * 0.85);
cloth = mix(cloth, uCloth2, max(side, armStripe));
cloth = mix(cloth, uCloth2, max(glove, max(boot, trunks)));
cloth = mix(cloth, uTrim, max(max(belt, cuff), bootCuff));
cloth *= 1.0 - 0.45 * max(seam, beltEdge);
#if SUIT_PATTERN == 5
cloth = mix(cloth, uCloth2 * 0.6, pat * 0.85);
#else
cloth = mix(cloth, uTrim, pat * 0.9);
#endif
cloth = mix(cloth, uTrim, emb);
// keep a little of the sculpt's shading so folds and muscles read
float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
cloth *= mix(1.0, clamp(lum * 2.2, 0.55, 1.25), 0.35);
vec3 skinC = diffuseColor.rgb * uSkinTint;
skinC = mix(skinC, uCloth2 * 0.9, domino);
diffuseColor.rgb = mix(skinC, cloth, suitM);
#if SUIT_PATTERN == 5
float glowE = emb * (0.25 + uTrimGlow) * suitM;
#else
float glowE = (pat * uGlowAmt + emb * (0.25 + uTrimGlow)) * suitM;
#endif
#if SUIT_EMBLEM == 2
glowE += glove * (0.25 + 0.6 * uGlowAmt) * smoothstep(gloveX + 0.05, wrX + 0.06, ax);
#endif
float plateM = suitM * (1.0 - max(glove, boot) * 0.5);
`;

const FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, uSuitRough - 0.12 * emb - 0.1 * max(belt, max(cuff, bootCuff)), suitM);
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.92, domino);
`;
const FRAG_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, uSuitMetal * plateM + 0.55 * max(belt, emb) * suitM, suitM);
`;
const FRAG_EMIT = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += uGlowC * glowE + uTrim * (uTrimGlow * max(max(belt, cuff), bootCuff)) * suitM;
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
