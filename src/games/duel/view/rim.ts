/**
 * The light every fighter material shares, so that figures stand IN a stage and
 * still separate from what is behind them:
 *   - a rim of light along the edge that turns to the stage's back light
 *   - the light of the place round about them, from six sides (the set's lamps,
 *     fires, effect lights and flashes, summed up by herolight.ts every frame)
 *   - the shadow their own arms, head and weapon throw on them in the main light
 *   - how wet they are
 * Each fighter has a `Rim` of its own; where nobody fills in the six sides (the
 * turntable, fighter select) only the rim is left.
 */
import * as THREE from 'three';

export interface Rim {
  color: { value: THREE.Color }; strength: { value: number };
  /** Light from +x, +y, +z, -x, -y, -z, as the brightness of a white surface. */
  sides: { value: THREE.Vector3[] };
  /** Towards the back light (world), and how much rim the far side keeps (1: the same all round). */
  dir: { value: THREE.Vector4 };
  /** Wetness, strength of the shadow on them, softness of it; spare. */
  k: { value: THREE.Vector4 };
  /** The main light's depth picture, the way into it, and how far they have moved since it was drawn. */
  shad: { value: THREE.Texture | null }; shadM: { value: THREE.Matrix4 }; moved: { value: THREE.Vector3 };
}
export const makeRim = (): Rim => ({
  color: { value: new THREE.Color('#9fc4ff') }, strength: { value: 0.6 },
  sides: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, dir: { value: new THREE.Vector4(0, 0, 0, 1) }, k: { value: new THREE.Vector4() },
  shad: { value: null }, shadM: { value: new THREE.Matrix4() }, moved: { value: new THREE.Vector3() },
});

export function bindRim(to: Record<string, THREE.IUniform>, r: Rim) {
  to.rimColor = r.color; to.rimStrength = r.strength; to.uSides = r.sides; to.uRimDir = r.dir; to.uHk = r.k; to.uHShad = r.shad; to.uHShadM = r.shadM; to.uHMoved = r.moved;
}

/**
 * GLSL. A material may set, before its lights: `hAO` (how open a point is), `hSoft`
 * (1 = cloth: no shine of its own, a soft edge to the light), `hSkin` (1 = skin).
 */
export const HERO_DECL = /* glsl */ `
uniform vec3 rimColor; uniform float rimStrength; uniform vec3 uSides[6]; uniform vec4 uRimDir, uHk;
float hAO = 1.0, hSoft = 0.0, hSkin = 0.0, hKey = 1.0;
vec3 heroSides(vec3 n) { vec3 q = n * n; return (n.x > 0.0 ? uSides[0] : uSides[3]) * q.x + (n.y > 0.0 ? uSides[1] : uSides[4]) * q.y + (n.z > 0.0 ? uSides[2] : uSides[5]) * q.z; }
#ifdef USE_SHADOWMAP
uniform sampler2DShadow uHShad; uniform mat4 uHShadM; uniform vec3 uHMoved;
float heroShadow(vec3 at, vec3 nView) {
  if (uHk.y <= 0.0) return 1.0;
  vec3 p = cameraPosition + (at + nView * 0.022) * mat3(viewMatrix) + uHMoved, s = (uHShadM * vec4(p, 1.0)).xyz; float w = uHk.z;
  float q = texture(uHShad, vec3(s.xy + vec2(0.35, 0.94) * w, s.z)) + texture(uHShad, vec3(s.xy + vec2(-0.94, 0.35) * w, s.z)) + texture(uHShad, vec3(s.xy + vec2(-0.35, -0.94) * w, s.z)) + texture(uHShad, vec3(s.xy + vec2(0.94, -0.35) * w, s.z));
  return mix(1.0, q * 0.25, uHk.y);
}
#endif
`;

/** three's own lights, with the shadow on the first (the main one) and the openness on the second (the back light), and a soft edge on cloth. */
const LIGHTS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHTS > 0
hKey = heroShadow(-vViewPosition, normal);
#endif
` + THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= hKey;
		#else
		directLight.color *= 0.25 + 0.75 * hAO;
		#endif`);
/** Cloth hardly shines; when it is wet it does. */
const PHYSICAL = /* glsl */ `#include <lights_physical_fragment>
material.specularColor *= 1.0 - 0.7 * hSoft * (1.0 - uHk.x);
material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);
`;
/** After the lights: what the place throws on them, and light that goes a little way round an edge (far under skin). */
const FILL = /* glsl */ `
#ifdef STANDARD
vec3 hAlb = diffuseColor.rgb * (1.0 - metalnessFactor);
#else
vec3 hAlb = diffuseColor.rgb;
#endif
float hNV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), hF = 1.0 - hNV; hF *= hF * hF;
reflectedLight.indirectDiffuse *= hAO; reflectedLight.indirectSpecular *= hAO * hAO;
{ vec3 nW = normal * mat3(viewMatrix), e = heroSides(nW);
  reflectedLight.indirectDiffuse += e * hAlb * hAO * (1.0 + hF * (0.6 * hSoft + 0.4 * hSkin));
  #ifdef STANDARD
  float gl = 1.0 - material.roughness; vec3 F = material.specularColorBlended + max(vec3(gl) - material.specularColorBlended, vec3(0.0)) * hF * hNV;
  reflectedLight.indirectSpecular += heroSides(reflect(-normalize(vViewPosition), normal) * mat3(viewMatrix)) * F * hAO * hAO * (0.6 + 1.6 * gl);
  #endif
  #if NUM_DIR_LIGHTS > 0
  if (hSkin + hSoft > 0.0) { float d = dot(normal, directionalLights[0].direction), o = max(0.0, d), w = 0.32 * hSkin + 0.08 * hSoft, r = clamp((d + w) / (1.0 + w), 0.0, 1.0);
    reflectedLight.directDiffuse += hAlb * directionalLights[0].color * 0.318 * max(0.0, r - o) * mix(vec3(0.8), vec3(1.0, 0.34, 0.2), hSkin) * (0.5 + 0.5 * hKey); }
  #endif
}
{ vec3 nW = normal * mat3(viewMatrix); float side = mix(uRimDir.w, 1.0, smoothstep(-0.15, 0.7, dot(nW, uRimDir.xyz)));
  totalEmissiveRadiance += rimColor * (rimStrength * hF * (1.0 - 0.8 * hNV) * side * (0.3 + 0.7 * hAO)) * mix(vec3(1.0), diffuseColor.rgb * 1.1 + 0.75, 1.0 - step(1.0, uRimDir.w)); }
`;

/** Put the shared light into a fragment shader (`HERO_DECL` still has to go in front of it). */
export function heroLight(f: string): string {
  return f.replace('#include <lights_physical_fragment>', () => PHYSICAL).replace('#include <lights_fragment_begin>', () => LIGHTS)
    .replace('#include <aomap_fragment>', () => '#include <aomap_fragment>\n' + FILL);
}

/** Any other material on a fighter (hair, a cape): the same light, nothing else changed. `soft` as `hSoft`. */
export function withRim<M extends THREE.Material>(m: M, rim: Rim, key = 'duel-rim', soft = 0): M {
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    bindRim(shader.uniforms, rim);
    shader.fragmentShader = HERO_DECL + heroLight(shader.fragmentShader).replace('#include <emissivemap_fragment>', () => `#include <emissivemap_fragment>\nhSoft = ${soft.toFixed(2)}; hAO = ${(1 - 0.3 * soft).toFixed(2)};`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
