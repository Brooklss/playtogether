/**
 * Drawing tools shared by everything in Rootlight.
 *
 * The world is a drawing: flat colours, one step of shadow, thick ink lines.
 * A small "light map" holds how much lamp light arrives at every spot on screen
 * (see light.ts) and every material reads it. Machines are drawn by formulas in
 * the shader (signed distances); put() gives them the same ink and paint that
 * ink.ts gives to the heroes and the scenery.
 */
import * as THREE from 'three';

/** Colour for a shader text, already in linear light. */
export function col(hex: string, k = 1): string {
  const c = new THREE.Color(hex);
  return `vec3(${(c.r * k).toFixed(4)},${(c.g * k).toFixed(4)},${(c.b * k).toFixed(4)})`;
}

export interface Shared {
  uTime: { value: number };
  /** Light map and the part of the world it covers (x, y, width, height). */
  uLight: { value: THREE.Texture | null };
  uView: { value: THREE.Vector4 };
  uNoise: { value: THREE.Texture };
  /** Light that is everywhere. */
  uAmb: { value: THREE.Color };
  /** Colour of far-away and deep things. */
  uDeep: { value: THREE.Color };
  /** Distance to walls, 8 dots per tile. */
  uSdf: { value: THREE.Texture | null };
  uTiles: { value: THREE.Texture | null };
  uLevel: { value: THREE.Vector2 };
  /** Heroes: x, y, vx, how strong. */
  uHeroes: { value: [THREE.Vector4, THREE.Vector4] };
  uWind: { value: number };
  /** How much lamps add here: little by day, a lot in the dark. */
  uLamp: { value: number };
  uInk: { value: THREE.Color };
}

/** Soft, repeating noise in four channels. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let s = 1234567;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let ch = 0; ch < 4; ch++) {
    const out = new Float32Array(size * size);
    let amp = 1, sum = 0;
    for (let cells = 8 << (ch % 2); cells <= size / 2; cells *= 2) {
      const g = new Float32Array(cells * cells).map(rnd);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
        const u = smooth(fx - ix), v = smooth(fy - iy), at = (a: number, b: number) => g[(b % cells) * cells + (a % cells)];
        out[y * size + x] += amp * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v);
      }
      sum += amp; amp *= 0.55;
    }
    for (let i = 0; i < out.length; i++) data[i * 4 + ch] = Math.max(0, Math.min(255, ((out[i] / sum - 0.5) * 1.9 + 0.5) * 255));
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
const smooth = (t: number) => t * t * (3 - 2 * t);

export function makeShared(): Shared {
  return {
    uTime: { value: 0 }, uLight: { value: null }, uView: { value: new THREE.Vector4(0, 0, 1, 1) }, uNoise: { value: noiseTexture() },
    uAmb: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
    uSdf: { value: null }, uTiles: { value: null }, uLevel: { value: new THREE.Vector2(1, 1) },
    uHeroes: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uWind: { value: 1 }, uLamp: { value: 0.3 }, uInk: { value: new THREE.Color('#2b1722') },
  };
}

export const COMMON = /* glsl */ `
uniform float uTime; uniform sampler2D uLight; uniform vec4 uView; uniform sampler2D uNoise;
uniform vec3 uAmb, uDeep, uInk; uniform float uLamp;
const vec3 LUM = vec3(.3,.59,.11);
vec3 lightAt(vec2 p){ return texture2D(uLight, clamp((p-uView.xy)/uView.zw, .002, .998)).rgb; }
/** Painted light: falls off in a few soft steps, like washes of colour. */
vec3 bands(vec3 l){ float m = max(l.r, max(l.g, l.b)), k = m*2.6; k = (floor(k)+smoothstep(.32,.68,fract(k)))/2.6; return l*(k/max(m,1e-3)); }
/** What a colour is multiplied with at a place. */
vec3 shine(vec2 p){ return min(vec3(1.28,1.22,1.12), uAmb + bands(lightAt(p))*uLamp); }
vec3 lit(vec3 alb, vec2 p, vec3 n){ return alb*shine(p); }
`;

/** Tools for shapes: put() paints a shape over what is there, glow() adds light. */
export const SHAPES = /* glsl */ `
float AA; vec4 C; vec3 N; vec3 E;
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float circ(vec2 p, float r){ return length(p)-r; }
float box(vec2 p, vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float rbox(vec2 p, vec2 b, float r){ return box(p,b-r)-r; }
float seg(vec2 p, vec2 a, vec2 b, float r){ vec2 q=p-a, d=b-a; return length(q-d*clamp(dot(q,d)/(dot(d,d)+1e-5),0.,1.))-r; }
/** Capsule that gets thinner from ra to rb. */
float cone(vec2 p, vec2 a, vec2 b, float ra, float rb){ vec2 q=p-a, d=b-a; float h=clamp(dot(q,d)/(dot(d,d)+1e-5),0.,1.); return length(q-d*h)-mix(ra,rb,h); }
float ell(vec2 p, vec2 r){ float k=length(p/r); return k<1e-4 ? -min(r.x,r.y) : (k-1.)*k/length(p/(r*r))*1.; }
float sub(float a, float b){ return max(a,-b); }
float smin(float a, float b, float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
void put(float d, vec3 c, float bev){
  float w = bev > 0. ? clamp(bev*.42, .013, .042) : 0.;
  float e = d + (texture2D(uNoise, vP*.9).r-.5)*w*1.1;
  float o = 1.-smoothstep(-AA, AA, e-w), a = 1.-smoothstep(-AA, AA, e+w*.35);
  if (w > 0.) { C.rgb = mix(C.rgb, uInk, o); C.a = o + C.a*(1.-o); E *= 1.-o; }
  if (bev > .025) {
    // Shadow side: where the shape turns away from the upper left.
    vec2 g = vec2(dFdx(d), dFdy(d)); g /= length(g)+1e-6;
    float b = smoothstep(-bev*1.5, -bev*.2, d)*dot(g, normalize(vec2(.55,-.85)));
    c = mix(c, c*vec3(.62,.56,.62), smoothstep(.28,.36,b));
    float sp = texture2D(uNoise, vP*1.7+c.rg).b; c = mix(c, uInk, smoothstep(.86,.9,sp)*.8);
  }
  C.rgb = mix(C.rgb, c, a); C.a = a + C.a*(1.-a); E *= 1.-a;
}
/** Paints only where something is already. */
void tint(float a, vec3 c){ C.rgb = mix(C.rgb, c, a); }
void glow(float a, vec3 c){ E += c*max(a,0.); }
float halo(float d, float r){ float k = clamp(1.-d/r, 0., 1.); return k*k*k; }
`;

const VERT = /* glsl */ `
varying vec2 q; varying vec2 vP;
void main(){ q = position.xy; vec4 w = modelMatrix*vec4(position,1.); vP = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }
`;

/** A flat thing whose picture is a formula. `body` fills in: void draw(vec2 q). */
export function propMaterial(shared: Shared, body: string, uniforms: Record<string, { value: unknown }> = {}, o: { glowOnly?: boolean } = {}): THREE.ShaderMaterial {
  const decl = Object.entries(uniforms).map(([k, u]) => `uniform ${glslType(u.value)} ${k}${Array.isArray(u.value) ? `[${u.value.length}]` : ''};`).join('\n');
  return new THREE.ShaderMaterial({
    uniforms: { ...(shared as unknown as Record<string, { value: unknown }>), ...uniforms } as Record<string, THREE.IUniform>,
    vertexShader: VERT,
    fragmentShader: `${COMMON}varying vec2 q; varying vec2 vP;\n${SHAPES}${decl}\nvoid draw(vec2 q);
void main(){
  AA = fwidth(q.x)*.8; C = vec4(0.); N = vec3(0.,0.,1.); E = vec3(0.);
  draw(q);
  gl_FragColor = vec4(${o.glowOnly ? 'E' : 'lit(C.rgb, vP, N)*C.a + E'}, ${o.glowOnly ? '0.' : 'C.a'});
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
${body}`,
    transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    side: THREE.DoubleSide,
  });
}

function glslType(v: unknown): string {
  if (typeof v === 'number') return 'float';
  if (v instanceof THREE.Vector2) return 'vec2';
  if (v instanceof THREE.Vector3 || v instanceof THREE.Color) return 'vec3';
  if (v instanceof THREE.Vector4) return 'vec4';
  if (v instanceof THREE.Texture) return 'sampler2D';
  if (Array.isArray(v)) return glslType(v[0]);
  throw new Error('unknown uniform');
}

/** Order of drawing, back to front (everything is flat and see-through at the edges). */
export const LAYER = { sky: 0, wall: 10, decoBack: 14, nerve: 16, machineBack: 20, plantBack: 22, creature: 30, heroBack: 34, hero: 36, water: 44, machine: 26, terrain: 50, grass: 52, thorn: 51, front: 60, light: 64, fore: 70 } as const;

const PLANES = new Map<string, THREE.PlaneGeometry>();
export function plane(w: number, h: number): THREE.PlaneGeometry {
  const k = `${w.toFixed(3)}x${h.toFixed(3)}`;
  let g = PLANES.get(k);
  if (!g) { g = new THREE.PlaneGeometry(w, h); PLANES.set(k, g); }
  return g;
}
export function dropPlanes() { for (const g of PLANES.values()) g.dispose(); PLANES.clear(); }

/** A band along a list of points (vines, cables, scarf…). u runs along it, v across. */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private uv: Float32Array;
  length = 0;
  constructor(readonly n: number, mat: THREE.Material, order: number, z = 0) {
    this.pos = new Float32Array(n * 2 * 3); this.uv = new Float32Array(n * 2 * 2);
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.position.z = z;
  }
  /** `at(i)` gives x, y and half the width of point i. */
  set(at: (i: number, out: { x: number; y: number; w: number }) => void) {
    const o = { x: 0, y: 0, w: 0 }, xs: number[] = [], ys: number[] = [], ws: number[] = [];
    for (let i = 0; i < this.n; i++) { at(i, o); xs.push(o.x); ys.push(o.y); ws.push(o.w); }
    let len = 0;
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(this.n - 1, i + 1), dx = xs[b] - xs[a], dy = ys[b] - ys[a], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      if (i) len += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      this.pos.set([xs[i] + nx * ws[i], ys[i] + ny * ws[i], 0, xs[i] - nx * ws[i], ys[i] - ny * ws[i], 0], i * 6);
      this.uv.set([len, 1, len, -1], i * 4);
    }
    this.length = len;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); }
}

/** Material for ribbons: `body` gets q = (along, across −1..1) and fills C, N, E like a prop. */
export function ribbonMaterial(shared: Shared, body: string, uniforms: Record<string, { value: unknown }> = {}): THREE.ShaderMaterial {
  const m = propMaterial(shared, body, uniforms);
  m.vertexShader = VERT.replace('q = position.xy', 'q = uv');
  m.fragmentShader = m.fragmentShader.replace('AA = fwidth(q.x)*.8', 'AA = fwidth(q.y)*.8');
  return m;
}
