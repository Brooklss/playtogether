/**
 * Shared shader plumbing for the racing visuals.
 *
 *  - `Look`: uniforms shared by many materials (time, wind, live reflections)
 *  - `extend()`: add code to a built-in three.js material without breaking the
 *    cascaded shadow maps, which also patch materials
 *  - `LiveReflections`: a small cube map around your car that is redrawn a
 *    face at a time, so paint and glass mirror the road, trees and lights that
 *    are really there
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';

/** Objects on this layer show up in the live reflections. */
export const REFLECT_LAYER = 3;
/** Objects on this layer only exist in reflections (cheap stand-ins). */
export const REFLECT_ONLY_LAYER = 4;

export type Shader = THREE.WebGLProgramParametersWithUniforms;

export class Look {
  readonly time = { value: 0 };
  /** Wind direction × strength, gusting. */
  readonly wind = { value: new THREE.Vector2(1, 0.4) };
  readonly live: { value: THREE.Texture | null } = { value: null };
  readonly liveOn = { value: 0 };
  readonly camPos = { value: new THREE.Vector3() };
  /** Position and speed of the car being watched (bends grass, moves leaves). */
  readonly carPos = { value: new THREE.Vector4() };

  update(dt: number, cam: THREE.Vector3, strength: number) {
    this.time.value += dt;
    const t = this.time.value;
    const gust = 0.65 + 0.35 * Math.sin(t * 0.37) + 0.22 * Math.sin(t * 0.91 + 1.3);
    this.wind.value.set(0.92, 0.39).multiplyScalar(gust * strength);
    this.camPos.value.copy(cam);
  }
}

/** Add shader code to a material on top of whatever already patches it. */
export function extend<T extends THREE.Material>(core: RenderCore, m: T, key: string, patch: (s: Shader) => void): T {
  core.patchMaterial(m);
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    patch(s);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** Replace a shader snippet and complain loudly if three.js renamed it. */
export function swap(src: string, find: string, put: string): string {
  if (!src.includes(find)) {
    console.error(`[shading] snippet not found: ${find.slice(0, 60)}`);
    return src;
  }
  return src.replace(find, () => put);
}

/** GLSL value noise used by several materials. */
export const NOISE = /* glsl */ `
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float h31(vec3 p){ p = fract(p * vec3(127.1, 311.7, 74.7)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Lets a physical/standard material mirror the live cube map where it is smooth. */
export function useLiveReflections(s: Shader, look: Look) {
  s.uniforms.uLive = look.live;
  s.uniforms.uLiveOn = look.liveOn;
  s.fragmentShader = swap(s.fragmentShader, '#include <envmap_physical_pars_fragment>', /* glsl */ `
    #include <envmap_physical_pars_fragment>
    uniform samplerCube uLive;
    uniform float uLiveOn;
    #ifdef USE_ENVMAP
    vec3 mirror( const in vec3 viewDir, const in vec3 normal, const in float rough ) {
      vec3 base = getIBLRadiance( viewDir, normal, rough );
      if ( uLiveOn < 0.5 ) return base;
      vec3 r = transformDirectionByInverseViewMatrix( reflect( - viewDir, normal ), viewMatrix );
      vec3 live = textureLod( uLive, r, rough * 7.0 ).rgb;
      return mix( live, base, smoothstep( 0.35, 0.6, rough ) );
    }
    #endif`);
  const maps = THREE.ShaderChunk.lights_fragment_maps
    .replace('vec3 iblRadiance = getIBLRadiance(', 'vec3 iblRadiance = mirror(')
    .replace('clearcoatRadiance += getIBLRadiance(', 'clearcoatRadiance += mirror(');
  s.fragmentShader = swap(s.fragmentShader, '#include <lights_fragment_maps>', maps);
}

export class LiveReflections {
  private rt: THREE.WebGLCubeRenderTarget;
  private cube: THREE.CubeCamera;
  private face = 0;
  private filled = 0;
  private tick = 0;

  /** `every`: redraw a face only each n-th frame (weaker graphics chips). */
  constructor(private core: RenderCore, private look: Look, size: number, private facesPerFrame: number, far: number, private every = 1) {
    this.rt = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.cube = new THREE.CubeCamera(0.4, far, this.rt);
    this.cube.coordinateSystem = core.renderer.coordinateSystem;
    this.cube.updateCoordinateSystem();
    for (const c of this.cube.children) {
      c.layers.set(REFLECT_LAYER);
      c.layers.enable(REFLECT_ONLY_LAYER);
    }
  }

  /** Redraw the next face(s) as seen from `x, y, z`. */
  update(scene: THREE.Scene, x: number, y: number, z: number) {
    // Once every face has been drawn, a slower beat is invisible in the paint.
    if (this.filled >= 6 && ++this.tick % this.every !== 0) return;
    const r = this.core.renderer;
    this.cube.position.set(x, y, z);
    this.cube.updateMatrixWorld(true);
    const target = r.getRenderTarget();
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    // The materials sample this cube map, so it can't be in use while drawing.
    this.look.live.value = null;
    this.look.liveOn.value = 0;
    const n = this.filled < 6 ? 6 : this.facesPerFrame;
    for (let k = 0; k < n; k++) {
      r.setRenderTarget(this.rt, this.face);
      r.clear();
      r.render(scene, this.cube.children[this.face] as THREE.PerspectiveCamera);
      this.face = (this.face + 1) % 6;
      this.filled++;
    }
    r.shadowMap.autoUpdate = shadows;
    r.setRenderTarget(target);
    this.look.live.value = this.rt.texture;
    this.look.liveOn.value = 1;
  }

  /** Redraw everything at once next time (after a jump to another place). */
  invalidate() {
    this.filled = 0;
  }

  dispose() {
    this.look.live.value = null;
    this.look.liveOn.value = 0;
    this.rt.dispose();
  }
}

/**
 * Mirror image of the scene in the wet road, drawn from below the surface.
 * Sampled by the road shader, blurred by how rough the wet asphalt is.
 */
export class PlanarReflection {
  readonly rt: THREE.WebGLRenderTarget;
  readonly matrix = { value: new THREE.Matrix4() };
  readonly texture: { value: THREE.Texture };
  private cam = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();

  constructor(private core: RenderCore, private scale: number) {
    this.rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.texture = { value: this.rt.texture };
  }

  update(scene: THREE.Scene, main: THREE.PerspectiveCamera, y: number) {
    const r = this.core.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(16, Math.round(size.x * this.scale)), h = Math.max(16, Math.round(size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    main.updateMatrixWorld();
    const p = new THREE.Vector3().setFromMatrixPosition(main.matrixWorld);
    if (p.y < y + 0.05) return;
    const look = new THREE.Vector3(0, 0, -1).transformDirection(main.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(main.matrixWorld);
    const c = this.cam;
    c.position.set(p.x, 2 * y - p.y, p.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(p.x + look.x, 2 * y - p.y - look.y, p.z + look.z);
    c.near = main.near;
    c.far = 900;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(main.projectionMatrix);
    c.layers.set(REFLECT_LAYER);
    c.layers.enable(REFLECT_ONLY_LAYER);
    this.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // Cut away everything under the road (Lengyel's oblique near plane).
    this.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, y - 0.05, 0)).applyMatrix4(c.matrixWorldInverse);
    const cl = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = c.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(cl.x) + e[8]) / e[0], (Math.sign(cl.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cl.multiplyScalar(2 / cl.dot(q));
    e[2] = cl.x; e[6] = cl.y; e[10] = cl.z + 1; e[14] = cl.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const target = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, c);
    r.setRenderTarget(target);
    r.shadowMap.autoUpdate = shadows;
  }

  dispose() {
    this.rt.dispose();
  }
}
