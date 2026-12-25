/**
 * The film look some games ask for with `core.finish = {...}`: the scene is
 * drawn in high dynamic range, bright spots glow, movement blurs, and one last
 * pass does tone mapping, colour grading, vignette and grain.
 *
 * Built for modest graphics chips: the big multisampled image is written once
 * and read once, and the glow works on small copies of it.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export interface FinishLook {
  saturation: number;
  contrast: number;
  /** -1 cold … 1 warm. */
  warmth: number;
  vignette: number;
  grain: number;
  /** Shutter opening as a fraction of the frame (0 = off, 0.5 = film). */
  motionBlur: number;
  /** Glow strength. */
  bloom: number;
  /** The colours are painted by hand: show them as they are, without the film curve. */
  paint?: boolean;
  /** The glow is made from a quarter-size copy instead of a half-size one: cheaper, and right for a faint one. */
  smallGlow?: boolean;
  /** How light becomes picture: 'aces' (default, punchy) or 'soft', which keeps colours calm and lets lamps burn out to white, like a camera at night. */
  curve?: 'aces' | 'soft';
  /** Dynamic resolution shrinks only the image the scene is drawn into, not the canvas: quicker to change, and sharper. */
  steady?: boolean;
}

/** A solid box that moves by itself (a car), so it blurs by its own motion. */
export interface MovingBody {
  matrix: THREE.Matrix4;
  center: THREE.Vector3;
  half: THREE.Vector3;
}
/** How many of them the blur can follow (the nearest ones). */
export const MAX_BODIES = 4;

const list = <T>(make: () => T) => Array.from({ length: MAX_BODIES }, make);

const FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tDiffuse, tDepth, tBloom;
  uniform mat4 uInv, uPrev, uBodyInv[${MAX_BODIES}], uBodyPrev[${MAX_BODIES}];
  uniform vec3 uBodyC[${MAX_BODIES}], uBodyH[${MAX_BODIES}];
  uniform int uBodies;
  uniform vec4 uGrade; // saturation, contrast, warmth, vignette
  uniform float uGrain, uShutter, uTime, uSpeed, uBloom, uPaint, uLens;
  #include <tonemapping_pars_fragment>

  vec3 worldAt(vec2 uv) { vec4 w = uInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return w.xyz / w.w; }
  /** Which car this point belongs to (-1 = the world), and where it was a frame ago. */
  int bodyAt(vec3 wp, out vec3 before) {
    before = wp;
    #pragma unroll_loop_start
    for (int i = 0; i < ${MAX_BODIES}; i++) {
      if (UNROLLED_LOOP_INDEX < uBodies) {
        vec3 l = (uBodyInv[i] * vec4(wp, 1.0)).xyz, d = abs(l - uBodyC[i]) - uBodyH[i];
        if (max(d.x, max(d.y, d.z)) < 0.0) { before = (uBodyPrev[i] * vec4(l, 1.0)).xyz; return UNROLLED_LOOP_INDEX; }
      }
    }
    #pragma unroll_loop_end
    return -1;
  }

  void main() {
    vec3 col;
    vec2 c = vUv - 0.5;
    if (uShutter > 0.0) {
      vec3 before, ignore;
      int body = bodyAt(worldAt(vUv), before);
      vec4 pc = uPrev * vec4(before, 1.0);
      vec2 vel = (vUv - (pc.xy / max(pc.w, 1e-4) * 0.5 + 0.5)) * uShutter;
      float l = length(vel);
      vel *= min(1.0, 0.045 / max(l, 1e-5));
      if (l < 0.0006 || pc.w < 0.0) col = texture2D(tDiffuse, vUv).rgb;
      else {
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 sum = vec3(0.0); float n = 0.0;
        for (int i = 0; i < 8; i++) {
          vec2 uv = clamp(vUv + vel * ((float(i) + j) / 8.0 - 0.5), 0.0005, 0.9995);
          // A sharp car must not smear into the blurred road, or the reverse.
          if (bodyAt(worldAt(uv), ignore) != body) continue;
          sum += min(texture2D(tDiffuse, uv).rgb, vec3(24.0)); n++;
        }
        col = n > 0.0 ? sum / n : texture2D(tDiffuse, vUv).rgb;
      }
    } else col = texture2D(tDiffuse, vUv).rgb;

    // Lens: colours separate slightly at the edges when going fast.
    float edge = dot(c, c);
    float ca = (0.0012 + uSpeed * 0.0035) * edge * 4.0;
    if (edge >= 0.12 && uLens > 0.5) {
      col.r = mix(col.r, texture2D(tDiffuse, vUv - c * ca).r, 0.5);
      col.b = mix(col.b, texture2D(tDiffuse, vUv + c * ca).b, 0.5);
    }

    if (uBloom > 0.0) col += texture2D(tBloom, vUv).rgb * uBloom;
    col *= vec3(1.0 + uGrade.z * 0.6, 1.0 + uGrade.z * 0.12, 1.0 - uGrade.z * 0.6);
    if (uPaint > 0.5) { vec3 over = max(col - 0.8, 0.0); col = min(col, 0.8) + 0.2 * (1.0 - exp(-over * 4.0)); }
    else if (uPaint < -0.5) col = AgXToneMapping(clamp(col, 0.0, 80.0));
    else col = ACESFilmicToneMapping(clamp(col, 0.0, 80.0));
    col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
    // Contrast pivots on middle grey; shadows cool a touch, highlights warm.
    col = clamp((col - 0.46) * uGrade.y + 0.46, 0.0, 1.0);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, uGrade.x);
    col += (vec3(0.010, 0.002, -0.010) * smoothstep(0.4, 1.0, l) + vec3(-0.006, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.4, l)));
    col *= 1.0 - uGrade.w * smoothstep(0.12, 0.62, edge * (1.0 + uSpeed * 0.35));
    float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += g * (uGrain * (1.0 - l * 0.6) + 1.0 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }`;

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Shrinks the picture; the first step keeps only what is brighter than white. */
const DOWN = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst;
  vec3 take(vec2 o) {
    // The sun mirrored in chrome can exceed what the format holds: clamp it.
    vec3 c = clamp(texture2D(tSrc, vUv + o * uTexel).rgb, 0.0, 60.0);
    if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= max(0.0, l - 1.25) / max(l, 1e-4); c /= 1.0 + l * 0.12; }
    return c;
  }
  void main() {
    vec3 s = take(vec2(0.0)) * 4.0 + take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0));
    gl_FragColor = vec4(s / 8.0, 1.0);
  }`;
const UP = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGain;
  void main() {
    vec2 t = uTexel;
    vec3 s = texture2D(tSrc, vUv + vec2(-2.0, 0.0) * t).rgb + texture2D(tSrc, vUv + vec2(2.0, 0.0) * t).rgb + texture2D(tSrc, vUv + vec2(0.0, -2.0) * t).rgb + texture2D(tSrc, vUv + vec2(0.0, 2.0) * t).rgb;
    s += 2.0 * (texture2D(tSrc, vUv + t).rgb + texture2D(tSrc, vUv - t).rgb + texture2D(tSrc, vUv + vec2(t.x, -t.y)).rgb + texture2D(tSrc, vUv + vec2(-t.x, t.y)).rgb);
    gl_FragColor = vec4(s / 12.0 * uGain, 1.0);
  }`;

const quad = (frag: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, blending, toneMapped: false, depthTest: false, depthWrite: false });

export interface FilmOptions { samples: number; bloom: boolean }

/** The film's own shaders. They are made once and shared by every pipeline, so that a new picture never waits for them. */
export class FilmKit {
  readonly down = quad(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  readonly up = quad(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, THREE.AdditiveBlending);
  readonly mat = quad(FRAG, {
    tDiffuse: { value: null }, tDepth: { value: null }, tBloom: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() },
    uBodies: { value: 0 }, uBodyInv: { value: list(() => new THREE.Matrix4()) }, uBodyPrev: { value: list(() => new THREE.Matrix4()) }, uBodyC: { value: list(() => new THREE.Vector3()) }, uBodyH: { value: list(() => new THREE.Vector3()) },
    uGrade: { value: new THREE.Vector4() }, uGrain: { value: 0 }, uShutter: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uBloom: { value: 0 }, uPaint: { value: 0 }, uLens: { value: 1 }, toneMappingExposure: { value: 1 },
  });
}

export class FilmPipeline {
  speed = 0;
  bodies: MovingBody[] = [];
  readonly target: THREE.WebGLRenderTarget;
  private glow: THREE.WebGLRenderTarget[] = [];
  private readonly mat: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private screen = new FullScreenQuad();
  private prev = new THREE.Matrix4();
  private prevBody = new WeakMap<MovingBody, THREE.Matrix4>();
  private prevPos = new THREE.Vector3();
  private primed = false;
  private time = 0;

  constructor(public look: FinishLook, private readonly o: FilmOptions, kit: FilmKit) {
    // Packed float colour needs half the memory traffic of the usual format.
    const packed = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const;
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...packed, samples: o.samples });
    // Only motion blur reads the depth. Otherwise it need not be copied out of
    // the multisampled image, which costs more than copying the picture itself.
    this.target.resolveDepthBuffer = !!look.motionBlur;
    if (look.motionBlur) this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    if (o.bloom) for (let i = 0; i < (look.smallGlow ? 5 : 6); i++) this.glow.push(new THREE.WebGLRenderTarget(4, 4, { ...packed, depthBuffer: false }));
    this.down = kit.down; this.up = kit.up; this.mat = kit.mat;
  }

  /** Can this pipeline show another look, or does that need other images? */
  fits(look: FinishLook, o: FilmOptions) { return !!look.smallGlow === !!this.look.smallGlow && !!look.motionBlur === !!this.look.motionBlur && !!look.steady === !!this.look.steady && o.samples === this.o.samples && o.bloom === this.o.bloom; }

  /** Have the shaders of the passes made in the background. Resolves when they are ready. */
  async compile(r: THREE.WebGLRenderer) {
    // (a mesh without normals, like the quad the passes are drawn with: normals would make them other shaders)
    const cam = new THREE.PerspectiveCamera(), geo = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal'), before = r.getRenderTarget(), jobs: Promise<unknown>[] = [];
    for (const [m, to] of [[this.down, this.glow[0]], [this.up, this.glow[0]], [this.mat, null]] as const) {
      if (to === undefined) continue;
      r.setRenderTarget(to);
      jobs.push(r.compileAsync(new THREE.Scene().add(new THREE.Mesh(geo, m)), cam));
    }
    r.setRenderTarget(before);
    await Promise.all(jobs);
    geo.dispose();
  }

  /** The camera jumps this frame: don't blur from the old view to the new one. */
  cut() {
    this.primed = false;
  }

  setSize(w: number, h: number) {
    this.target.setSize(Math.max(1, w), Math.max(1, h));
    const s = this.look.smallGlow ? 2 : 1;
    this.glow.forEach((g, i) => g.setSize(Math.max(2, w >> (i + s)), Math.max(2, h >> (i + s))));
  }

  private pass(r: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.screen.material = mat;
    r.setRenderTarget(to);
    this.screen.render(r);
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number) {
    r.setRenderTarget(this.target);
    // (drawing a scene clears the image by itself; twice is a waste of a big multisampled one)
    if (!r.autoClear) r.clear();
    r.render(scene, cam);
    const auto = r.autoClear;
    r.autoClear = false;

    if (this.glow.length) {
      let src = this.target;
      for (let i = 0; i < this.glow.length; i++) {
        const g = this.glow[i];
        this.down.uniforms.tSrc.value = src.texture;
        this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this.down.uniforms.uFirst.value = i ? 0 : 1;
        this.pass(r, this.down, g);
        src = g;
      }
      for (let i = this.glow.length - 1; i > 0; i--) {
        const g = this.glow[i];
        this.up.uniforms.tSrc.value = g.texture;
        this.up.uniforms.uTexel.value.set(0.5 / g.width, 0.5 / g.height);
        this.up.uniforms.uGain.value = 0.85;
        this.pass(r, this.up, this.glow[i - 1]);
      }
    }

    const u = this.mat.uniforms, k = this.look;
    u.tDiffuse.value = this.target.texture;
    u.tDepth.value = this.target.depthTexture;
    u.tBloom.value = this.glow[0]?.texture ?? null;
    u.uBloom.value = this.glow.length ? k.bloom : 0;
    u.uGrade.value.set(k.saturation, k.contrast, k.warmth, k.vignette);
    u.uGrain.value = k.grain;
    u.uPaint.value = k.paint ? 1 : k.curve === 'soft' ? -1 : 0;
    // (a still, calm picture can do without the lens error at its edges: two reads of a big image less)
    u.uLens.value = k.curve === 'soft' && this.speed < 0.02 ? 0 : 1;
    u.uTime.value = this.time += dt;
    u.uSpeed.value = this.speed;
    u.toneMappingExposure.value = r.toneMappingExposure;
    const vp = VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const pos = P.setFromMatrixPosition(cam.matrixWorld);
    // No blur across camera cuts.
    const cut = !this.primed || pos.distanceTo(this.prevPos) > 9;
    u.uShutter.value = cut || !this.target.depthTexture ? 0 : k.motionBlur;
    u.uInv.value.copy(vp).invert();
    u.uPrev.value.copy(this.prev);
    const n = (u.uBodies.value = Math.min(MAX_BODIES, this.bodies.length));
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      let was = this.prevBody.get(b);
      if (!was) this.prevBody.set(b, (was = b.matrix.clone()));
      u.uBodyInv.value[i].copy(b.matrix).invert();
      u.uBodyPrev.value[i].copy(was);
      u.uBodyC.value[i].copy(b.center);
      u.uBodyH.value[i].copy(b.half);
    }
    for (const b of this.bodies) this.prevBody.get(b)?.copy(b.matrix);
    this.prev.copy(vp);
    this.prevPos.copy(pos);
    this.primed = true;
    this.pass(r, this.mat, null);
    r.autoClear = auto;
  }

  dispose() {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    for (const g of this.glow) g.dispose();
    this.screen.dispose();
  }
}
const VP = new THREE.Matrix4();
const P = new THREE.Vector3();
