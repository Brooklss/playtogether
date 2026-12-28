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
  /** The grade: colour added to the darks and to the lights of the finished picture (r, g, b; about ±0.03). Without them, a mild cool/warm split. */
  shadows?: [number, number, number]; highlights?: [number, number, number];
  /** Soft shade where things meet or sit close: under a foot, in a corner, between an arm and a chest (0 = none, about 0.8). It is what makes a thing stand on the floor. Not on Low. */
  ao?: number;
  /** Black is lifted to this grey and tinted with `shadows`, like printed film (0 … 0.08). */
  fade?: number;
  /** Light from a lamp scattering in the air: streaks run from everything bright towards `x`, `y` (picture coordinates, 0…1; may lie outside). The owner moves it every frame; `k` 0 = off. */
  shafts?: { x: number; y: number; k: number; c: [number, number, number] };
  /** What stands behind the subject is out of focus. The owner moves it every frame; `k` 0 = off, and then it costs nothing. */
  dof?: DepthOfField;
}

/** The lens: how the background goes soft. Made with `depthOfField()`. */
export interface DepthOfField {
  /** How far open the lens is, 0…1. */
  k: number;
  /** Metres from the camera up to which everything is sharp. Behind that it softens as it does in a real lens. */
  focus: number;
  /** Lays the soft background into the picture. The owner puts it in its scene and leaves it hidden. */
  readonly sheet: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /**
   * Things without a depth of their own (sparks, light, smoke) would go soft with
   * whatever is behind them. So the scene is drawn in two parts, one over the other:
   * show the solid things only ('set'), those only ('front'), and at last everything again ('all').
   */
  part(which: 'set' | 'front' | 'all'): void;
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
  uniform sampler2D tDiffuse, tDepth, tBloom, tAo; uniform vec3 uAoK; // soft shade: how much, and one of its dots in the picture
  uniform mat4 uInv, uPrev, uBodyInv[${MAX_BODIES}], uBodyPrev[${MAX_BODIES}];
  uniform vec3 uBodyC[${MAX_BODIES}], uBodyH[${MAX_BODIES}];
  uniform int uBodies;
  uniform vec4 uGrade; // saturation, contrast, warmth, vignette
  uniform float uGrain, uShutter, uTime, uSpeed, uBloom, uPaint, uLens, uFade;
  uniform vec3 uLo, uHi, uShaftC; uniform vec4 uShaft; // shafts: x, y, strength, aspect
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
    // Soft shade where things meet: four reads between its dots average the pattern it was made with.
    if (uAoK.x > 0.0) col *= mix(1.0, 0.25 * (texture2D(tAo, vUv + uAoK.yz).r + texture2D(tAo, vUv - uAoK.yz).r + texture2D(tAo, vUv + uAoK.yz * vec2(1.0, -1.0)).r + texture2D(tAo, vUv + uAoK.yz * vec2(-1.0, 1.0)).r), uAoK.x);

    // Lens: colours separate slightly at the edges when going fast.
    float edge = dot(c, c);
    float ca = (0.0012 + uSpeed * 0.0035) * edge * 4.0;
    if (edge >= 0.12 && uLens > 0.5) {
      col.r = mix(col.r, texture2D(tDiffuse, vUv - c * ca).r, 0.5);
      col.b = mix(col.b, texture2D(tDiffuse, vUv + c * ca).b, 0.5);
    }

    if (uBloom > 0.0) col += texture2D(tBloom, vUv).rgb * uBloom;
    // Light scattering in the air: what glows is smeared away from the lamp, so anything dark in front of it cuts a shadow into the haze.
    if (uShaft.z > 0.0) {
      vec2 to = uShaft.xy - vUv; float far = length(to * vec2(uShaft.w, 1.0));
      float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)) + fract(uTime) * 7.0));
      vec3 sum = vec3(0.0); float w = 1.0, all = 0.0;
      for (int i = 0; i < 10; i++) {
        vec2 uv = vUv + to * ((float(i) + jit) / 10.0) * 0.82;
        sum += texture2D(tBloom, clamp(uv, 0.002, 0.998)).rgb * w; all += w; w *= 0.88;
      }
      col += sum / all * uShaftC * uShaft.z * (0.25 + 0.75 * smoothstep(1.5, 0.05, far));
    }
    col *= vec3(1.0 + uGrade.z * 0.6, 1.0 + uGrade.z * 0.12, 1.0 - uGrade.z * 0.6);
    if (uPaint > 0.5) { vec3 over = max(col - 0.8, 0.0); col = min(col, 0.8) + 0.2 * (1.0 - exp(-over * 4.0)); }
    else if (uPaint < -0.5) col = AgXToneMapping(clamp(col, 0.0, 80.0));
    else col = ACESFilmicToneMapping(clamp(col, 0.0, 80.0));
    col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
    // Contrast pivots on middle grey; shadows cool a touch, highlights warm.
    float l;
    if (uPaint < -0.5) {
      // The soft curve bends before black and white where a straight line would cut them off: the middle
      // gets its punch, and the dark corners and the lamps keep their detail.
      col = clamp(col, 0.0, 1.0);
      vec3 lo = 0.44 * pow(col / 0.44, vec3(uGrade.y)), hi = 1.0 - 0.56 * pow((1.0 - col) / 0.56, vec3(uGrade.y));
      col = mix(lo, hi, step(0.44, col));
      l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Colour is added where there is little of it: a suit that is already vivid is left alone, not pushed to neon.
      float vivid = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
      col = mix(vec3(l), col, 1.0 + (uGrade.x - 1.0) * (1.0 - smoothstep(0.3, 0.85, vivid)));
    } else {
      col = clamp((col - 0.46) * uGrade.y + 0.46, 0.0, 1.0);
      l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uGrade.x);
    }
    col += uHi * smoothstep(0.4, 1.0, l) + uLo * (1.0 - smoothstep(0.0, 0.4, l));
    col = mix(col, vec3(1.0), uFade * (1.0 - l) * (1.0 - l)) + uLo * uFade * 4.0 * (1.0 - l);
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

/** Metres from the camera of what is drawn at a point, from its depth; and how far out of focus that is (0…1). */
const FOCUS = /* glsl */ `
  uniform sampler2D tDepth; uniform vec3 uLensZ; // two numbers of the projection, metres in focus
  float softAt(float depth) { float d = uLensZ.y / (depth * 2.0 - 1.0 + uLensZ.x); return clamp((1.0 - uLensZ.z / d) * 2.2, 0.0, 1.0); }`;
/** The background by itself at a quarter of the size: what is in focus is left out, so that nobody's colours leak into it. */
const APART = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
  ${FOCUS}
  void main() {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 uv = vUv + vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0) * uTexel;
      // (the nearest of everything round this point: a bright edge must not count as background, not even half a pixel of it)
      float near = 1.0;
      for (int j = 0; j < 8; j++) { vec2 o = vec2(j % 2 == 0 ? -1.0 : 1.0, (j / 2) % 2 == 0 ? -1.0 : 1.0) * (j < 4 ? 0.5 : 1.5); near = min(near, texture2D(tDepth, uv + o * uTexel).r); }
      float w = smoothstep(0.0, 0.2, softAt(near));
      sum += vec4(min(texture2D(tSrc, uv).rgb, vec3(14.0)), 1.0) * w;
    }
    gl_FragColor = sum / 4.0;
  }`;
/** Spreads every point into a disc, as an open lens does with a lamp: a turned spiral, then a small second round that fills its gaps. */
const DISC = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uReach; uniform float uTaps;
  void main() {
    vec4 sum = texture2D(tSrc, vUv);
    for (int i = 0; i < 18; i++) {
      if (float(i) >= uTaps) break;
      float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / uTaps);
      sum += texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * r * uReach);
    }
    gl_FragColor = sum / (uTaps + 1.0);
  }`;
/** Drawn into the scene's own image, against its own depth: edges stay as clean as they were drawn. */
const SHEET_V = 'varying vec2 vUv; uniform float uAt; void main() { vUv = uv; gl_Position = vec4(position.xy, uAt, 1.0); }';
const SHEET_F = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSoft; uniform vec2 uTexel; uniform float uK;
  ${FOCUS}
  void main() {
    // (the farthest of the neighbours: on somebody's edge this is asked for the background beside it)
    float d = max(texture2D(tDepth, vUv).r, max(max(texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).r, texture2D(tDepth, vUv - vec2(uTexel.x, 0.0)).r), max(texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).r, texture2D(tDepth, vUv - vec2(0.0, uTexel.y)).r)));
    vec4 c = texture2D(tSoft, vUv);
    gl_FragColor = vec4(c.rgb / max(c.a, 1e-3), smoothstep(0.0, 0.4, softAt(d)) * smoothstep(0.0, 0.3, uK) * smoothstep(0.0, 0.02, c.a));
  }`;
/** What the sheet is called: a scene that has one needs the shaders of the lens. */
export const LENS_SHEET = 'depth of field';
/** Reach of the blur at `k` 1, as a part of the picture's height. */
const REACH = 0.017;

/** Depth of field for a look; `part` as in `DepthOfField`. Put its `sheet` in the scene, and dispose of the sheet's geometry and material with it. */
export function depthOfField(part: DepthOfField['part']): DepthOfField {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHEET_V, fragmentShader: SHEET_F, transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { tSoft: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uLensZ: { value: new THREE.Vector3(-1, -1, 1) }, uK: { value: 0 }, uAt: { value: 0 } },
  });
  const sheet = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2), mat);
  sheet.name = LENS_SHEET; sheet.frustumCulled = false; sheet.visible = false; sheet.renderOrder = -1000; // before everything else that can be seen through
  return { k: 0, focus: 8, sheet, part };
}

/**
 * Soft shade where things meet, from the depth alone and at half size: eight looks around every point, turned
 * differently in each cell of a 4 x 4 pattern, which the picture then averages away.
 */
const SHADE = /* glsl */ `
  precision highp float;
  uniform sampler2D tDepth; uniform mat4 uProjInv; uniform vec2 uTexel;
  uniform vec4 uAo; // reach in metres, picture heights per metre at one metre, width / height, metres where it ends
  varying vec2 vUv;
  vec3 at(vec2 uv) { vec4 v = uProjInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  void main() {
    gl_FragColor = vec4(1.0);
    if (texture2D(tDepth, vUv).r > 0.99999) return;
    vec3 p = at(vUv);
    float far = -p.z;
    if (far > uAo.w) return;
    // Which way the surface faces, from its neighbours: of each pair the one on the same surface, not the one across an edge.
    vec3 l = at(vUv - vec2(uTexel.x, 0.0)), r = at(vUv + vec2(uTexel.x, 0.0)), d = at(vUv - vec2(0.0, uTexel.y)), t = at(vUv + vec2(0.0, uTexel.y));
    vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(d.z - p.z) < abs(t.z - p.z) ? p - d : t - p;
    vec3 n = normalize(cross(dx, dy));
    float reach = min(uAo.x * uAo.y / far, 0.09);
    vec2 cell = floor(mod(gl_FragCoord.xy, 4.0));
    float turn = 6.2831853 * fract((cell.x + cell.y * 4.0) * 0.4375), sum = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = turn + float(i) * 2.3999632, k = sqrt((float(i) + 0.5) / 8.0);
      vec3 q = at(vUv + vec2(cos(a) / uAo.z, sin(a)) * (reach * k)) - p;
      float dd = dot(q, q);
      sum += max(dot(n, q) - 0.01 - 0.004 * far, 0.0) / (dd + 0.0004) * (1.0 - smoothstep(0.5, 1.0, dd / (uAo.x * uAo.x)));
    }
    float ao = clamp(1.0 - sum * uAo.x * 0.25, 0.0, 1.0);
    gl_FragColor = vec4(vec3(mix(ao, 1.0, smoothstep(uAo.w * 0.5, uAo.w, far))), 1.0);
  }
`;

const quad = (frag: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, blending, toneMapped: false, depthTest: false, depthWrite: false });

export interface FilmOptions { samples: number; bloom: boolean }

/** The film's own shaders. They are made once and shared by every pipeline, so that a new picture never waits for them. */
export class FilmKit {
  readonly down = quad(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  readonly up = quad(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, THREE.AdditiveBlending);
  /** (only for looks with depth of field) */
  readonly apart = quad(APART, { tSrc: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uLensZ: { value: new THREE.Vector3() } });
  /** (only for looks with soft shade) */
  readonly shade = quad(SHADE, { tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uAo: { value: new THREE.Vector4() } });
  readonly disc = quad(DISC, { tSrc: { value: null }, uReach: { value: new THREE.Vector2() }, uTaps: { value: 18 } });
  readonly mat = quad(FRAG, {
    tDiffuse: { value: null }, tDepth: { value: null }, tBloom: { value: null }, tAo: { value: null }, uAoK: { value: new THREE.Vector3() }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() },
    uBodies: { value: 0 }, uBodyInv: { value: list(() => new THREE.Matrix4()) }, uBodyPrev: { value: list(() => new THREE.Matrix4()) }, uBodyC: { value: list(() => new THREE.Vector3()) }, uBodyH: { value: list(() => new THREE.Vector3()) },
    uGrade: { value: new THREE.Vector4() }, uLo: { value: new THREE.Vector3() }, uHi: { value: new THREE.Vector3() }, uFade: { value: 0 }, uShaft: { value: new THREE.Vector4() }, uShaftC: { value: new THREE.Vector3(1, 1, 1) }, uGrain: { value: 0 }, uShutter: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uBloom: { value: 0 }, uPaint: { value: 0 }, uLens: { value: 1 }, toneMappingExposure: { value: 1 },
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
  /** The soft background, and the image it is made through. */
  private soft: THREE.WebGLRenderTarget[] = [];
  /** The soft shade where things meet, at half size (null: none). */
  private shade: THREE.WebGLRenderTarget | null = null;
  private screen = new FullScreenQuad();
  private prev = new THREE.Matrix4();
  private prevBody = new WeakMap<MovingBody, THREE.Matrix4>();
  private prevPos = new THREE.Vector3();
  private primed = false;
  private time = 0;

  constructor(public look: FinishLook, private readonly o: FilmOptions, private readonly kit: FilmKit) {
    // Packed float colour needs half the memory traffic of the usual format.
    const packed = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const;
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...packed, samples: o.samples });
    // Only motion blur reads the depth. Otherwise it need not be copied out of
    // the multisampled image, which costs more than copying the picture itself.
    this.target.resolveDepthBuffer = !!look.motionBlur;
    if (look.motionBlur) this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    // Depth of field reads it too, but only while there is any: see `render`. (Without samples the depth cannot be read while it is drawn against.)
    if (look.dof && o.samples > 0) {
      this.target.depthTexture ??= new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      for (let i = 0; i < 2; i++) this.soft.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    // Soft shade reads the depth in every frame.
    if (look.ao && o.samples > 0) {
      this.target.depthTexture ??= new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      this.target.resolveDepthBuffer = true;
      this.shade = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    }
    if (o.bloom) for (let i = 0; i < (look.smallGlow ? 5 : 6); i++) this.glow.push(new THREE.WebGLRenderTarget(4, 4, { ...packed, depthBuffer: false }));
    this.down = kit.down; this.up = kit.up; this.mat = kit.mat;
  }

  /** Can this pipeline show another look, or does that need other images? */
  fits(look: FinishLook, o: FilmOptions) { return !!look.smallGlow === !!this.look.smallGlow && !!look.motionBlur === !!this.look.motionBlur && !!look.steady === !!this.look.steady && !!look.dof === !!this.look.dof && !!look.ao === !!this.look.ao && o.samples === this.o.samples && o.bloom === this.o.bloom; }

  /** Have the shaders of the passes made in the background (`lens`: those of depth of field too). Resolves when they are ready. */
  async compile(r: THREE.WebGLRenderer, lens = false) {
    // (a mesh without normals, like the quad the passes are drawn with: normals would make them other shaders)
    const cam = new THREE.PerspectiveCamera(), geo = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal'), before = r.getRenderTarget(), jobs: Promise<unknown>[] = [];
    for (const [m, to] of [[this.down, this.glow[0]], [this.up, this.glow[0]], [this.mat, null], [this.kit.apart, lens ? this.target : undefined], [this.kit.disc, lens ? this.target : undefined], [this.kit.shade, this.shade ?? undefined]] as const) {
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
    for (const g of this.soft) g.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.shade?.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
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
    const lens = this.soft.length && this.look.dof && this.look.dof.k > 0.01 ? this.look.dof : null;
    if (lens) this.focused(r, scene, cam, lens); else r.render(scene, cam);
    const auto = r.autoClear;
    r.autoClear = false;

    const shade = this.shade, ak = this.look.ao ?? 0;
    if (shade && ak > 0) {
      const s = this.kit.shade.uniforms;
      s.tDepth.value = this.target.depthTexture; s.uProjInv.value.copy(cam.projectionMatrixInverse); s.uTexel.value.set(1 / shade.width, 1 / shade.height);
      s.uAo.value.set(0.55, cam.projectionMatrix.elements[5] * 0.5, cam.aspect, 28);
      this.pass(r, this.kit.shade, shade);
    }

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
    u.tAo.value = shade?.texture ?? null; u.uAoK.value.set(shade ? ak : 0, shade ? 1 / shade.width : 0, shade ? 1 / shade.height : 0);
    u.uBloom.value = this.glow.length ? k.bloom : 0;
    u.uGrade.value.set(k.saturation, k.contrast, k.warmth, k.vignette);
    u.uGrain.value = k.grain;
    u.uLo.value.fromArray(k.shadows ?? LO); u.uHi.value.fromArray(k.highlights ?? HI); u.uFade.value = k.fade ?? 0;
    const sh = this.glow.length ? k.shafts : undefined;
    u.uShaft.value.set(sh?.x ?? 0, sh?.y ?? 0, sh?.k ?? 0, cam.aspect);
    if (sh) u.uShaftC.value.fromArray(sh.c);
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

  /**
   * The scene through an open lens. The solid things first; from their picture and
   * depth a small, soft copy of the background; and that is laid behind the subject
   * in the very same image, before sparks and light are drawn over it.
   */
  private focused(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, lens: DepthOfField) {
    const t = this.target, [a, b] = this.soft, { apart, disc } = this.kit, p = cam.projectionMatrix.elements, always = t.resolveDepthBuffer, auto = r.autoClear, back = scene.background;
    const z = Z.set(p[10], p[14], lens.focus), h = lens.k * REACH;
    try {
      lens.part('set');
      t.resolveDepthBuffer = true;
      r.render(scene, cam);
      t.resolveDepthBuffer = always;
      r.autoClear = false;
      apart.uniforms.tSrc.value = t.texture; apart.uniforms.tDepth.value = t.depthTexture; apart.uniforms.uTexel.value.set(1 / t.width, 1 / t.height); apart.uniforms.uLensZ.value.copy(z);
      this.pass(r, apart, a);
      disc.uniforms.tSrc.value = a.texture; disc.uniforms.uTaps.value = 18; disc.uniforms.uReach.value.set(h * t.height / t.width, h);
      this.pass(r, disc, b);
      disc.uniforms.tSrc.value = b.texture; disc.uniforms.uTaps.value = 6; disc.uniforms.uReach.value.multiplyScalar(0.36);
      this.pass(r, disc, a);
      const u = lens.sheet.material.uniforms;
      u.tSoft.value = a.texture; u.tDepth.value = t.depthTexture; u.uTexel.value.set(1 / t.width, 1 / t.height); u.uLensZ.value.copy(z); u.uK.value = lens.k;
      u.uAt.value = -p[10] + p[14] / lens.focus;
      lens.part('front');
      lens.sheet.visible = true;
      scene.background = null; // (a colour behind the scene would wipe the image)
      r.setRenderTarget(t);
      r.render(scene, cam);
    } finally {
      t.resolveDepthBuffer = always; r.autoClear = auto; scene.background = back; lens.sheet.visible = false;
      lens.part('all');
    }
  }

  dispose() {
    for (const g of this.soft) g.dispose();
    this.shade?.dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
    for (const g of this.glow) g.dispose();
    this.screen.dispose();
  }
}
/** The grade of a look that names none: lights a little warm, darks a little cool. */
const LO = [-0.006, 0, 0.012], HI = [0.010, 0.002, -0.010];
const VP = new THREE.Matrix4();
const P = new THREE.Vector3();
const Z = new THREE.Vector3();
