/**
 * The rim light every fighter material shares, so figures separate from the
 * background: a view-angle term added to the emissive light, its colour and
 * strength set by the stage.
 */
import * as THREE from 'three';

export interface Rim { color: { value: THREE.Color }; strength: { value: number } }
export const makeRim = (): Rim => ({ color: { value: new THREE.Color('#9fc4ff') }, strength: { value: 0.6 } });

const RIM_GLSL = `#include <emissivemap_fragment>
{ float rimF = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance += rimColor * (rimStrength * rimF * rimF * rimF); }`;

export function withRim<M extends THREE.Material>(m: M, rim: Rim, key = 'duel-rim'): M {
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.rimColor = rim.color;
    shader.uniforms.rimStrength = rim.strength;
    shader.fragmentShader = 'uniform vec3 rimColor;\nuniform float rimStrength;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', RIM_GLSL);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
