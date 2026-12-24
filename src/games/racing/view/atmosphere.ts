/**
 * Sky, light and air. Each map has a time of day; from that come the sun, the
 * colour of the haze, the clouds and the reflections, so everything agrees.
 *
 * The clouds are real 3D clouds traced with a few hundred million light
 * samples, but only once while the map loads. The result is a panorama that
 * costs nothing to draw while you race.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { MapDef } from '../sim/mapTypes';
import { NOISE, REFLECT_LAYER, swap, type Shader } from './shading';

export interface Air {
  /** Direction towards the sun or moon. */
  sun: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  /** Extra warm light around the sun. */
  glow: THREE.Color;
  /** Haze: distance in metres where it hides 63 %. */
  haze: number;
  cover: number;
  cloudLit: THREE.Color;
  cloudShade: THREE.Color;
  /** Light bounced up from the ground. */
  ground: THREE.Color;
  exposure: number;
  /** Look of the final image. */
  grade: { saturation: number; contrast: number; warmth: number; vignette: number; grain: number };
  bloom: number;
  wind: number;
  night: boolean;
}

const c = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const sunAt = (azimuth: number, elevation: number) => {
  const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};
/** Compass direction of the sun in the map file. */
const azimuthOf = (d: MapDef) => THREE.MathUtils.radToDeg(Math.atan2(-d.sky.sunDir[0], -d.sky.sunDir[2]));

export function airFor(def: MapDef): Air {
  const az = azimuthOf(def);
  const base = { night: false, wind: 1, bloom: 0.22 };
  if (def.sky.night) {
    return {
      ...base, night: true, sun: sunAt(az, 38), sunColor: c(0.55, 0.68, 1), sunIntensity: 0.35,
      zenith: c(0.006, 0.009, 0.022), horizon: c(0.05, 0.034, 0.07), glow: c(0.03, 0.04, 0.08), haze: 1500, cover: 0.5,
      cloudLit: c(0.11, 0.06, 0.12), cloudShade: c(0.02, 0.016, 0.034), ground: c(0.02, 0.018, 0.026), exposure: 1.25,
      grade: { saturation: 1.12, contrast: 1.06, warmth: 0, vignette: 0.32, grain: 0.02 }, bloom: 0.5, wind: 0.8,
    };
  }
  if (def.theme === 'volcano') {
    // Dusk under a lid of ash, lit from below by the lava.
    return {
      ...base, sun: sunAt(az, 9), sunColor: c(1, 0.6, 0.36), sunIntensity: 4.2,
      zenith: c(0.05, 0.062, 0.115), horizon: c(0.27, 0.165, 0.17), glow: c(0.85, 0.36, 0.14), haze: 2000, cover: 0.5,
      cloudLit: c(0.8, 0.36, 0.22), cloudShade: c(0.085, 0.08, 0.11), ground: c(0.24, 0.1, 0.05), exposure: 1.4,
      grade: { saturation: 1.08, contrast: 1.05, warmth: 0, vignette: 0.26, grain: 0.016 }, bloom: 0.36, wind: 1.1,
    };
  }
  if (def.theme === 'circuit') {
    // Steady rain: a bright grey sky without a visible sun.
    return {
      ...base, sun: sunAt(az, 48), sunColor: c(0.95, 0.97, 1), sunIntensity: 1.7,
      zenith: c(0.24, 0.3, 0.38), horizon: c(0.5, 0.55, 0.6), glow: c(0.14, 0.13, 0.12), haze: 1350, cover: 0.78,
      cloudLit: c(0.95, 0.99, 1.04), cloudShade: c(0.21, 0.24, 0.29), ground: c(0.1, 0.12, 0.09), exposure: 1.12,
      grade: { saturation: 1.04, contrast: 1.08, warmth: -0.02, vignette: 0.26, grain: 0.016 }, bloom: 0.34, wind: 1.3,
    };
  }
  if (def.theme === 'blossom') {
    return {
      ...base, sun: sunAt(az, 27), sunColor: c(1, 0.88, 0.76), sunIntensity: 5.6,
      zenith: c(0.11, 0.23, 0.5), horizon: c(0.7, 0.62, 0.67), glow: c(0.95, 0.62, 0.5), haze: 1700, cover: 0.27,
      cloudLit: c(1.7, 1.5, 1.42), cloudShade: c(0.5, 0.48, 0.6), ground: c(0.2, 0.16, 0.13), exposure: 1.0,
      grade: { saturation: 1.1, contrast: 1.06, warmth: 0.02, vignette: 0.2, grain: 0.012 }, wind: 1.05,
    };
  }
  if (def.theme === 'canyon' || def.id === 'canyon') {
    return {
      ...base, sun: sunAt(az, 34), sunColor: c(1, 0.88, 0.7), sunIntensity: 6.4,
      zenith: c(0.09, 0.2, 0.46), horizon: c(0.62, 0.62, 0.62), glow: c(0.7, 0.5, 0.3), haze: 2600, cover: 0.2,
      cloudLit: c(1.5, 1.42, 1.3), cloudShade: c(0.42, 0.45, 0.54), ground: c(0.3, 0.17, 0.1), exposure: 0.98,
      grade: { saturation: 1.1, contrast: 1.07, warmth: 0.05, vignette: 0.22, grain: 0.012 }, wind: 0.9,
    };
  }
  if (def.sky.weather === 'snow') {
    return {
      ...base, sun: sunAt(az, 17), sunColor: c(1, 0.86, 0.7), sunIntensity: 4.6,
      zenith: c(0.1, 0.22, 0.5), horizon: c(0.62, 0.7, 0.82), glow: c(0.9, 0.62, 0.4), haze: 1500, cover: 0.27,
      cloudLit: c(1.6, 1.42, 1.25), cloudShade: c(0.46, 0.52, 0.66), ground: c(0.5, 0.56, 0.66), exposure: 0.92,
      grade: { saturation: 1.02, contrast: 1.06, warmth: 0.01, vignette: 0.22, grain: 0.012 }, wind: 1.25,
    };
  }
  if (def.theme === 'coastal' || def.id === 'coastal') {
    return {
      ...base, sun: sunAt(az, 19), sunColor: c(1, 0.77, 0.52), sunIntensity: 6.2,
      zenith: c(0.075, 0.19, 0.47), horizon: c(0.62, 0.62, 0.62), glow: c(1.0, 0.6, 0.3), haze: 2300, cover: 0.24,
      cloudLit: c(1.75, 1.45, 1.16), cloudShade: c(0.42, 0.44, 0.55), ground: c(0.13, 0.13, 0.08), exposure: 1.1,
      grade: { saturation: 1.1, contrast: 1.08, warmth: 0.04, vignette: 0.24, grain: 0.012 }, wind: 1.1,
    };
  }
  return {
    ...base, sun: sunAt(az, 42), sunColor: c(1, 0.93, 0.82), sunIntensity: 6,
    zenith: c(0.09, 0.2, 0.46), horizon: c(0.55, 0.64, 0.74), glow: c(0.6, 0.55, 0.45), haze: 2100, cover: 0.38,
    cloudLit: c(1.6, 1.56, 1.5), cloudShade: c(0.42, 0.47, 0.57), ground: c(0.12, 0.14, 0.07), exposure: 0.95,
    grade: { saturation: 1.08, contrast: 1.06, warmth: 0.01, vignette: 0.2, grain: 0.012 }, wind: 1,
  };
}

/** Colour of clear air in a direction; also what far things fade into. */
const AIR = /* glsl */ `
  uniform vec3 aZenith, aHorizon, aSun, aGlow;
  vec3 airColor(vec3 d) {
    float h = max(d.y, 0.0);
    float s = max(dot(d, aSun), 0.0);
    float low = exp(-h * 5.0);
    vec3 col = mix(aZenith, aHorizon, exp(-h * 4.2) * 0.86 + 0.14 * exp(-h * 14.0));
    col += aGlow * (pow(s, 4.0) * 0.24 * (0.3 + low) + pow(s, 24.0) * 0.4 + pow(s, 220.0) * 0.9);
    return col;
  }`;

const CLOUDS = /* glsl */ `
  uniform float uCover; uniform vec3 uLit, uShade; uniform float uNight; uniform float uSteps;
  float fbm3(vec3 p, int oct) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * vnoise3(p); p = p * 2.07 + vec3(3.1, 7.7, 1.9); a *= 0.5; } return s; }
  // Layer between 1.5 and 3.1 km. Heaped shapes: flat bottoms, billowing tops.
  float cloud(vec3 p, int oct) {
    float h = (p.y - 1.5) / 1.6;
    if (h < 0.0 || h > 1.0) return 0.0;
    float big = fbm3(vec3(p.x, 0.0, p.z) * 0.24 + 11.0, 3);
    float shape = fbm3(p * vec3(0.85, 1.15, 0.85), oct);
    float cover = smoothstep(1.02 - uCover * 0.92, 1.24 - uCover * 0.7, big * 0.95 + shape * 0.62);
    float profile = smoothstep(0.0, 0.09, h) * (1.0 - smoothstep(0.35 + big * 0.55, 1.0, h));
    float d = cover * profile;
    if (oct > 4) d -= (1.0 - d) * fbm3(p * 5.5, 3) * 0.32;
    return clamp(d, 0.0, 1.0);
  }
  vec4 clouds(vec3 dir) {
    if (dir.y < 0.015) return vec4(0.0, 0.0, 0.0, 1.0);
    // A curved Earth keeps the horizon from filling up with cloud.
    float R = 640.0, b = R * dir.y;
    float t0 = -b + sqrt(b * b + 2.0 * R * 1.5 + 2.25), t1 = -b + sqrt(b * b + 2.0 * R * 3.1 + 9.61);
    float dt = min(t1 - t0, 14.0) / uSteps;
    float t = t0 + dt * h21(gl_FragCoord.xy);
    float T = 1.0; vec3 L = vec3(0.0);
    float mu = dot(dir, aSun);
    float phase = 0.55 + 0.9 * pow(max(mu, 0.0), 5.0) + 2.4 * pow(max(mu, 0.0), 40.0);
    for (float i = 0.0; i < 72.0; i++) {
      if (i >= uSteps || T < 0.02) break;
      vec3 p = dir * t; p.y += t * t * (1.0 - dir.y * dir.y) / (2.0 * R);
      float d = cloud(p, 6);
      if (d > 0.005) {
        float sh = 0.0;
        for (float k = 1.0; k < 6.0; k++) sh += cloud(p + aSun * k * k * 0.035 + vec3(0.0, 0.02, 0.0), 4) * (0.05 + k * 0.03);
        float lit = exp(-sh * 7.5) * 0.85 + exp(-sh * 1.9) * 0.15;
        float powder = 1.0 - exp(-d * 5.0);
        float h = clamp((p.y - 1.5) / 1.6, 0.0, 1.0);
        vec3 col = uLit * lit * phase * (0.45 + 0.55 * powder) + uShade * (0.55 + 0.6 * h);
        float a = 1.0 - exp(-d * dt * 11.0);
        // Distant clouds sink into the haze.
        col = mix(airColor(normalize(vec3(dir.x, 0.02, dir.z))), col, exp(-t * 0.028));
        L += col * a * T; T *= 1.0 - a;
      }
      t += dt;
    }
    return vec4(L, T);
  }`;

const FULLSCREEN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Panorama layout: u = compass, v = √elevation (more detail near the horizon). */
const PANO = /* glsl */ `
  vec3 panoDir(vec2 uv) { float a = (uv.x - 0.5) * 6.2831853, e = uv.y * uv.y * 1.5707963; return vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e)); }
  vec2 panoUv(vec3 d) { return vec2(atan(d.x, d.z) / 6.2831853 + 0.5, sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963)); }`;

export class Atmosphere {
  readonly uniforms: Record<string, THREE.IUniform>;
  private pano: THREE.WebGLRenderTarget;
  private dome: THREE.Mesh;
  private pmremRT: THREE.WebGLRenderTarget | null = null;
  /** Prefiltered sky light for materials. */
  env: THREE.Texture | null = null;

  constructor(private core: RenderCore, readonly air: Air) {
    const a = air;
    this.uniforms = {
      aZenith: { value: a.zenith }, aHorizon: { value: a.horizon }, aSun: { value: a.sun }, aGlow: { value: a.glow },
      aHaze: { value: 1 / a.haze },
    };
    const q = { low: [1024, 256], medium: [1536, 384], high: [3072, 768], ultra: [4096, 1024] }[core.preset.name];
    this.pano = new THREE.WebGLRenderTarget(q[0], q[1], { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { ...this.uniforms, uPano: { value: this.pano.texture }, uDisc: { value: a.sunColor.clone().multiplyScalar(a.night ? 5 : 90) }, uDiscSize: { value: a.night ? 0.99994 : 0.99996 }, uGround: { value: a.ground }, uNight: { value: a.night ? 1 : 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform sampler2D uPano; uniform vec3 uDisc, uGround; uniform float uDiscSize, uNight; ${AIR} ${NOISE} ${PANO}
        void main() {
          vec3 d = normalize(vDir);
          vec4 p = texture2D(uPano, panoUv(d));
          vec3 col = p.rgb;
          float mu = dot(d, aSun);
          col += uDisc * smoothstep(uDiscSize, uDiscSize + 0.00002, mu) * p.a;
          if (uNight > 0.5 && d.y > 0.02) {
            vec3 g = floor(d * 320.0); float s = h31(g);
            vec3 f = fract(d * 320.0) - 0.5;
            col += vec3(0.8, 0.9, 1.0) * step(0.9975, s) * smoothstep(0.35, 0.0, length(f)) * p.a * smoothstep(0.05, 0.4, d.y) * (0.3 + h31(g + 3.0));
          }
          // Below the horizon only reflections see it.
          col = mix(col, uGround, smoothstep(0.0, -0.12, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.dome.layers.enable(REFLECT_LAYER);
  }

  /** Preliminary sky light: materials can already be built with it. */
  begin() {
    this.light();
  }

  private light() {
    const r = this.core.renderer, a = this.air;
    const pm = new THREE.PMREMGenerator(r);
    const es = new THREE.Scene();
    const dome = this.dome.clone();
    const m = (this.dome.material as THREE.ShaderMaterial).clone();
    // The sun itself is a real light; leaving it in here would count it twice.
    m.uniforms = { ...(this.dome.material as THREE.ShaderMaterial).uniforms, uDisc: { value: new THREE.Color(0, 0, 0) } };
    dome.material = m;
    dome.position.set(0, 0, 0);
    dome.scale.setScalar(0.01);
    es.add(dome);
    if (a.night) for (const l of cityLights()) es.add(l);
    this.pmremRT?.dispose();
    this.pmremRT = pm.fromScene(es, 0, 0.1, 200);
    this.env = this.pmremRT.texture;
    pm.dispose();
    m.dispose();
  }

  /**
   * Paint the panorama tile by tile so the browser stays responsive. Its
   * shader takes long to build, so start this first and do other work meanwhile.
   */
  async prepare(onProgress?: (f: number) => void) {
    const r = this.core.renderer;
    const a = this.air;
    const low = this.core.preset.name === 'low';
    const mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: FULLSCREEN,
      uniforms: { ...this.uniforms, uCover: { value: a.cover }, uLit: { value: a.cloudLit }, uShade: { value: a.cloudShade }, uNight: { value: a.night ? 1 : 0 }, uSteps: { value: low ? 22 : 56 } },
      fragmentShader: /* glsl */ `varying vec2 vUv; ${AIR} ${NOISE} ${PANO} ${CLOUDS}
        void main() { vec3 d = panoDir(vUv); vec4 cl = clouds(d); vec3 col = airColor(d) * cl.a + cl.rgb; gl_FragColor = vec4(col, cl.a); }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(quad);
    const cam = new THREE.Camera();
    // Built for the picture it draws into, or it would be built twice.
    const screen = r.getRenderTarget();
    r.setRenderTarget(this.pano);
    const built = r.compileAsync(scene, cam);
    r.setRenderTarget(screen);
    await built;
    const tiles = 24;
    const w = this.pano.width, h = this.pano.height;
    const auto = r.autoClear;
    for (let i = 0; i < tiles; i++) {
      const old = r.getRenderTarget();
      this.pano.scissorTest = true;
      this.pano.scissor.set(Math.floor((i * w) / tiles), 0, Math.ceil(w / tiles) + 1, h);
      this.pano.viewport.set(0, 0, w, h);
      r.autoClear = false;
      r.setRenderTarget(this.pano);
      r.render(scene, cam);
      r.setRenderTarget(old);
      r.autoClear = auto;
      if (i % 3 === 2) {
        onProgress?.((i + 1) / tiles);
        await new Promise((ok) => setTimeout(ok, 0));
      }
    }
    this.pano.scissorTest = false;
    mat.dispose();
    quad.geometry.dispose();

    // Sky light for everything glossy or in shadow.
    this.light();
  }

  addTo(scene: THREE.Scene) {
    scene.add(this.dome);
    scene.background = null;
  }

  follow(cam: THREE.Vector3) {
    this.dome.position.copy(cam);
  }

  /** Make a material fade into the air with distance. */
  haze(s: Shader) {
    s.uniforms.aZenith = this.uniforms.aZenith;
    s.uniforms.aHorizon = this.uniforms.aHorizon;
    s.uniforms.aSun = this.uniforms.aSun;
    s.uniforms.aGlow = this.uniforms.aGlow;
    s.uniforms.aHaze = this.uniforms.aHaze;
    s.fragmentShader = swap(s.fragmentShader, '#include <fog_pars_fragment>', `${AIR}\nuniform float aHaze;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <opaque_fragment>', /* glsl */ `
      {
        float dist = length(vViewPosition);
        float f = 1.0 - exp(-pow(dist * aHaze, 1.25));
        vec3 wd = transformDirectionByInverseViewMatrix(-vViewPosition / max(dist, 1e-3), viewMatrix);
        vec3 airC = airColor(normalize(vec3(wd.x, max(wd.y, 0.012), wd.z)));
        outgoingLight = mix(outgoingLight, airC, f);
      }
      #include <opaque_fragment>`);
  }

  /** GLSL to sample the sky panorama (water, puddles). */
  static readonly SAMPLE = `uniform sampler2D uPano; ${PANO}\n vec3 skyAt(vec3 d) { return texture2D(uPano, panoUv(normalize(vec3(d.x, max(d.y, 0.0), d.z)))).rgb; }`;
  get panorama() { return this.pano.texture; }

  dispose() {
    this.dome.removeFromParent();
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
    this.pano.dispose();
    this.pmremRT?.dispose();
  }
}

/** Soft coloured light sources all around, for reflections in the night city. */
function cityLights() {
  const cols = [[1, 0.62, 0.3], [0.25, 0.75, 1], [1, 0.25, 0.55], [1, 0.8, 0.55], [0.5, 0.35, 1]];
  return Array.from({ length: 26 }, (_, i) => {
    const a = i * 2.4, col = cols[i % 5];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3 + (i % 3) * 2, 2 + (i % 4) * 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(col[0], col[1], col[2]).multiplyScalar(1.6 + (i % 3)), side: THREE.DoubleSide }));
    m.position.set(Math.cos(a) * 30, 1 + (i % 5) * 2.4, Math.sin(a) * 30);
    m.lookAt(0, m.position.y, 0);
    return m;
  });
}
