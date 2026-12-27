/**
 * What goes past the Night Line. The train stands still at the origin and the
 * world runs towards -x: `uRun` counts the metres, and every piece of scenery
 * comes round again after its own period, moved on the graphics chip. Near
 * things are smeared by as much as they move while a film camera's shutter is
 * open, so they pass as streaks instead of jumping from frame to frame.
 *   rolling   makes a City or a set of beacons run
 *   Whips     masts, portals, lamps, wires, the wall of the viaduct: one draw call
 *   Express   the passenger train on the next track: one draw call
 *   Tunnel    a bored tunnel with its portals: one draw call
 *   stencils  paint on the containers: one draw call
 */
import * as THREE from 'three';
import type { Bin } from '../bin';
import { wordAt, words } from '../scenery';
import { TAIL, type StageUniforms } from '../stagekit';

/** All periods divide this, so that the count may start over without a jump. */
export const LOOP = 576;
/** Seconds the shutter is open. */
const SHUTTER = 1 / 50;
export interface Line { uRun: { value: number }; /** Metres of smear on standing things. */ uSmear: { value: number }; /** How far the train is inside a tunnel, 0…1. */ uIn: { value: number } }
export const line = (): Line => ({ uRun: { value: 0 }, uSmear: { value: 0.4 }, uIn: { value: 0 } });
export const smear = (v: number) => Math.max(0.01, Math.abs(v) * SHUTTER);

/** Make a finished mesh run: `roll` has for every vertex where it starts and after how many metres it comes again (0 = it stays). */
export function rolling<T extends THREE.Mesh | THREE.Points>(m: T, roll: number[], l: Line): T {
  const mat = m.material as THREE.ShaderMaterial;
  (m.geometry as THREE.BufferGeometry).setAttribute('roll', new THREE.Float32BufferAttribute(roll, 2));
  mat.uniforms.uRun = l.uRun;
  mat.vertexShader = mat.vertexShader.replace(/\bposition\b/g, 'pp').replace('void main() {', 'attribute vec2 roll; uniform float uRun; void main() { vec3 pp = position; if (roll.y > 0.5) pp.x += mod(roll.x - uRun, roll.y) - roll.y * 0.5;');
  return m;
}

const FOG = /* glsl */ `uniform vec3 uFog, uFlash; uniform vec2 uFogK; uniform float uDim;
float fogAt(float z) { return 1.0 - exp(-max(0.0, -z - uFogK.x) * uFogK.y); }
`;
/** GLSL: how much of the open shutter a thing `w` wide, `d` metres away from its middle, covers a point. */
const COVER = /* glsl */ `float cover(float d, float w, float b) { return clamp((w * 0.5 + b * 0.5 - abs(d)) / min(w, b), 0.0, 1.0) * min(1.0, w / b); }
`;

type V3 = [number, number, number];
const SOLID = 0, GLOW = 1, WIRE = 2, WALL = 3;

/** Collects everything thin that flies past. */
export class Whips {
  private pos: number[] = []; private a: number[] = []; private b: number[] = []; private col: number[] = []; private idx: number[] = []; private c = new THREE.Color();
  private quad(p: V3[], side: number[], v: number[], par: number[], kind: number, c: string, k: number) {
    const o = this.pos.length / 3; this.c.set(c).multiplyScalar(k);
    p.forEach((q, i) => { this.pos.push(...q); this.a.push(side[i], v[i], kind, 0); this.b.push(par[0], par[1], par[2], par[3] ?? 0); this.col.push(this.c.r, this.c.g, this.c.b); });
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); return this;
  }
  /** A bar from A to B, `w` wide along the line; it starts at `base` and comes again every `period` metres. */
  bar(A: V3, B: V3, w: number, base: number, period: number, c: string) { return this.quad([A, A, B, B], [-1, 1, 1, -1], [0, 0, 1, 1], [w, base, period], SOLID, c, 1); }
  /** Something that shines: middle, width and height. */
  lamp(p: V3, w: number, h: number, base: number, period: number, c: string, k: number) { return this.quad([[p[0], p[1] - h / 2, p[2]], [p[0], p[1] - h / 2, p[2]], [p[0], p[1] + h / 2, p[2]], [p[0], p[1] + h / 2, p[2]]], [-1, 1, 1, -1], [-1, -1, 1, 1], [w, base, period], GLOW, c, k); }
  /** A wire along the line that sags between supports `period` metres apart: height at the support and half way. */
  wire(z: number, hi: number, lo: number, thick: number, base: number, period: number, c: string) {
    for (let i = 0; i < 48; i++) { const x0 = -36 + i * 1.5, x1 = x0 + 1.5; this.quad([[x0, hi, z], [x1, hi, z], [x1, hi, z], [x0, hi, z]], [-1, -1, 1, 1], [-1, -1, 1, 1], [thick, base, period, lo - hi], WIRE, c, 1); }
    return this;
  }
  /** A wall along the line, from y0 to y1. */
  wall(z: number, y0: number, y1: number, c: string) { return this.quad([[-60, y0, z], [60, y0, z], [60, y1, z], [-60, y1, z]], [0, 0, 0, 0], [0, 0, 1, 1], [1, 0, 1], WALL, c, 1); }

  build(bin: Bin, u: StageUniforms, l: Line): THREE.Mesh {
    const geo = bin.add(new THREE.BufferGeometry()), f = (n: string, a: number[], k: number) => geo.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    f('position', this.pos, 3); f('a', this.a, 4); f('b', this.b, 4); f('col', this.col, 3); geo.setIndex(this.idx);
    const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, ...l }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: `attribute vec4 a, b; attribute vec3 col; uniform float uRun, uSmear, uTime; varying vec4 vA; varying vec3 vC, vP; varying float vD, vW;
        void main() {
          vec3 p = position; vA = a; vC = col; vW = b.x; vD = 0.0;
          if (a.z < 1.5) { vD = a.x * (b.x + uSmear) * 0.5; p.x += mod(b.y - uRun, b.z) - b.z * 0.5 + vD; }
          else if (a.z < 2.5) { float s = abs(fract((p.x + uRun - b.y) / b.z) - 0.5) * 2.0; p.y += b.w * (1.0 - s * s) + 0.012 * sin(uTime * 23.0 + p.x * 0.7); p.y += a.x * b.x * 0.5; }
          vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform sampler2D uNoise; uniform float uRun, uSmear, uIn; uniform vec3 uLampB; ${FOG}${COVER}varying vec4 vA; varying vec3 vC, vP; varying float vD, vW;
        void main() {
          vec3 c = vC; float a = 1.0, shine = 0.0, sky = 1.0 - 0.75 * uIn;
          if (vA.z < 0.5) { a = cover(vD, vW, uSmear); c *= (0.7 + 0.3 * sin(vD / vW * 3.0)) * sky; }
          else if (vA.z < 1.5) { float y = vA.y * vA.y; a = cover(vD, vW, uSmear) * (1.0 - y) * (1.0 - y); shine = 1.0; }
          else if (vA.z < 2.5) { a = 1.0 - vA.y * vA.y * vA.y * vA.y; c *= (1.2 - 0.6 * vA.y * -1.0) * sky; }
          else { // concrete, drawn out along the line; a dark joint now and then, light on the coping
            float x = vP.x + uRun, n = texture2D(uNoise, vec2(x * 0.0035, vP.y * 0.31)).r * 0.65 + texture2D(uNoise, vec2(x * 0.011, vP.y * 1.3)).r * 0.35;
            float j = cover(mod(x, 6.0) - 3.0, 0.1, uSmear); c *= (0.35 + 1.3 * n) * (1.0 - 0.6 * j) * (0.55 + 1.6 * smoothstep(0.93, 0.98, vA.y)); c += uLampB * 0.03; }
          c = mix(c + uFlash * 0.06 * (1.0 - shine), uFog + uFlash * 0.2, fogAt(vP.z) * (1.0 - 0.6 * shine)) * mix(uDim, 0.4 + 0.6 * uDim, shine);
          gl_FragColor = vec4(c, 1.0);${TAIL}
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - shine));
        }`,
    })));
    m.frustumCulled = false; m.renderOrder = 2.5;
    return m;
  }
}

export type Express = THREE.Mesh & { /** Rear end (x), length, metres of smear, and whether it is there at all. */ at: THREE.Vector4 };
/** A double-decked express: from the roof of a goods car one looks into its upper windows. `z`: its near side. */
export function express(bin: Bin, u: StageUniforms, l: Line, z: number): Express {
  const prof: [number, number][] = [[-2.6, 0], [1.38, 0.03], [1.62, -0.1], [1.82, -0.36], [1.94, -0.8], [1.98, -1.5]], pos: number[] = [], nor: number[] = [], idx: number[] = [];
  prof.forEach(([y, d], i) => { const p = prof[Math.max(0, i - 1)], q = prof[Math.min(prof.length - 1, i + 1)], ny = p[1] - q[1], nz = q[0] - p[0], L = Math.hypot(ny, nz) || 1; for (const x of [-48, 48]) { pos.push(x, y, z + d); nor.push(0, ny / L, nz / L); } });
  for (let i = 0; i < prof.length - 1; i++) { const b = i * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
  const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  const at = new THREE.Vector4(0, 100, 0.4, 0);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, ...l, uAt: { value: at } }, side: THREE.DoubleSide,
    vertexShader: 'uniform vec4 uAt; varying vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = uAt.w < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec4 uAt; uniform float uIn, uTime; ${FOG}${COVER}varying vec3 vP, vN;
      float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
      // A row of openings, p apart and w wide, as an open shutter sees them.
      float row(float s, float p, float w, float b) { float d = mod(s, p) - p * 0.5; return mix(cover(d, w, b), w / p, smoothstep(0.5 * p, 1.1 * p, b)); }
      void main() {
        float s = vP.x - uAt.x, y = vP.y, e = min(s, uAt.y - s), b = max(uAt.z, fwidth(vP.x) * 1.5);
        if (e < 0.0) discard;
        float nose = pow(1.0 - clamp(e / 5.5, 0.0, 1.0), 2.2); if (y > 1.99 - 3.1 * nose) discard;
        float car = mod(s, 24.0), ends = smoothstep(0.35 + b, 0.35, min(car, 24.0 - car)) * smoothstep(3.0, 1.2, b), far = smoothstep(6.0, 9.0, e);
        float grime = texture2D(uNoise, vec2(s * 0.05 / (1.0 + b * 6.0), y * 0.35)).r;
        // Painted steel in the wet: dark, brighter where the roof turns to the sky; a broad band under the windows.
        float up = max(0.0, vN.y); vec3 c = mix(vec3(0.022, 0.026, 0.032), vec3(0.055, 0.062, 0.075), grime) * (0.7 + 1.6 * up * (1.0 - 0.8 * uIn));
        float band = smoothstep(0.02, 0.05, y - 0.06) * smoothstep(0.36, 0.33, y); c = mix(c, vec3(0.075, 0.017, 0.012) * (0.6 + 0.8 * grime), band);
        c += vec3(0.10, 0.12, 0.15) * smoothstep(0.03, 0.0, abs(y - 1.44)) * 0.5; c *= 1.0 - 0.8 * ends;
        // Upper and lower windows: a lit ceiling, seat backs, somebody here and there.
        for (int k = 0; k < 2; k++) {
          float y0 = k == 0 ? 0.52 : -1.32, q = (y - y0) / 0.74, id = floor(s / 2.0) + (k == 0 ? 0.0 : 71.0), in1 = smoothstep(0.0, 0.05, q) * smoothstep(1.0, 0.95, q) * far;
          if (in1 <= 0.0) continue;
          float w = row(s, 2.0, 1.52, b), lone = smoothstep(0.7, 0.15, b), x = mod(s, 2.0) - 1.0, on = mix(0.86, 0.12 + 0.88 * step(0.1, h1(id)), lone);
          vec3 warm = mix(vec3(1.0, 0.80, 0.55), vec3(0.95, 0.93, 0.86), mix(0.4, h1(floor(s / 24.0) + 3.0), lone));
          float drawn = 0.34 + 0.30 * smoothstep(0.35, 0.55, q) + 0.35 * smoothstep(0.80, 0.86, q) * smoothstep(0.95, 0.90, q); vec3 g = warm * drawn;
          if (lone > 0.01) { // slow enough to look inside: far wall with its own windows, two rows of seats seen from the side, people in some of them
            vec3 d = vP - cameraPosition; d /= max(0.001, -d.z); float carN = floor(s / 24.0);
            vec2 f = vec2(s, q * 0.74) + d.xy * 2.7; float fx = abs(mod(f.x, 2.0) - 1.0);
            vec3 r = vec3(0.42, 0.39, 0.34) * (0.55 + 0.45 * smoothstep(-0.1, 0.7, f.y)); r = mix(r, vec3(0.018, 0.02, 0.028), smoothstep(0.76, 0.74, fx) * smoothstep(0.02, 0.05, f.y) * smoothstep(0.70, 0.67, f.y)); r += vec3(0.9, 0.85, 0.75) * smoothstep(0.03, 0.01, abs(f.y - 0.83)) + vec3(0.12) * smoothstep(0.02, 0.01, abs(f.y - 0.73));
            for (int j = 0; j < 2; j++) {
              float dep = j == 0 ? 2.0 : 0.55; vec2 p = vec2(s, q * 0.74) + d.xy * dep; float n = floor(p.x / 0.98), h = h1(n + float(j) * 31.0 + carN * 7.0 + float(k) * 91.0), px = mod(p.x, 0.98) - 0.49 + (p.y - 0.2) * 0.14;
              float shade = (j == 0 ? 0.7 : 0.5) * (0.35 + 0.65 * smoothstep(-0.1, 0.5, p.y));
              float back = smoothstep(0.075, 0.06, abs(px + 0.26)) * smoothstep(0.43, 0.41, p.y); r = mix(r, mix(vec3(0.05, 0.075, 0.13), vec3(0.32, 0.30, 0.27), smoothstep(0.26, 0.28, p.y)) * shade, back);
              if (h > 0.42) { float t = 0.03 * sin(h * 80.0); vec2 e1 = p - vec2(0.0, 0.0); e1.x = px + 0.07 + t; vec3 wear = mix(vec3(0.05, 0.05, 0.06), h1(h * 7.0) > 0.6 ? vec3(0.26, 0.10, 0.08) : vec3(0.13, 0.17, 0.20), h1(h * 3.0)), skin = mix(vec3(0.16, 0.09, 0.055), vec3(0.42, 0.27, 0.19), h1(h * 5.0));
                float body = smoothstep(0.0, 0.02, 0.15 - abs(e1.x + 0.04) - max(0.0, e1.y - 0.12) * 0.55) * smoothstep(0.25, 0.22, e1.y); r = mix(r, wear * shade * 1.3, body);
                float hy = 0.345 + 0.05 * h1(h * 11.0); vec2 hd = (e1 - vec2(0.0, hy)) * vec2(1.18, 0.95); r = mix(r, skin * shade * 1.6, smoothstep(0.098, 0.086, length(hd))); r = mix(r, skin * shade, smoothstep(0.045, 0.035, abs(e1.x + 0.01)) * smoothstep(0.02, 0.0, abs(e1.y - 0.24) - 0.04));
                r = mix(r, vec3(0.03, 0.02, 0.016) * (0.6 + h), smoothstep(0.106, 0.095, length(hd - vec2(-0.018, 0.016))) * smoothstep(0.02, -0.02, e1.x - 0.035 - (e1.y - hy) * 0.9)); }
            }
            g = mix(g, r * warm * 1.05, lone);
          }
          // The pane itself: beads of rain drawn back by the wind, a little of the night in it, the rubber round it.
          float wet = texture2D(uNoise, vec2(s * 0.35, y * 2.6 + s * 0.05)).r; g = g * on * (0.72 + 0.5 * mix(0.55, wet, lone)) + vec3(0.012, 0.016, 0.022);
          float gum = smoothstep(0.0, 0.05, q) * smoothstep(1.0, 0.95, q); c *= mix(1.0, 0.35, lone * smoothstep(0.86, 0.80, abs(x)) * smoothstep(-0.10, -0.02, q) * smoothstep(1.10, 1.02, q));
          g *= gum;
          c = mix(c, g, w * in1 * (1.0 - ends));
        }
        c += vec3(0.9, 0.16, 0.08) * 2.0 * smoothstep(0.16, 0.05, length(vec2(e - 1.6, (y + 0.2) * 1.2))) * step(s, uAt.y * 0.5); // tail lamps
        c += vec3(1.0, 0.95, 0.85) * 4.0 * smoothstep(0.2, 0.05, length(vec2(e - 1.6, (y + 0.2) * 1.2))) * step(uAt.y * 0.5, s);
        c = mix(c + uFlash * 0.12 * (0.3 + up), uFog + uFlash * 0.2, fogAt(vP.z)) * uDim;
        gl_FragColor = vec4(c, 1.0);${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 0.05;
  return Object.assign(m, { at });
}

export type Tunnel = THREE.Mesh & { /** Where it begins and ends (x). */ ends: THREE.Vector2 };
/** Two tracks wide, cut open towards the viewer. */
export function tunnel(bin: Bin, u: StageUniforms, l: Line): Tunnel {
  const prof: [number, number][] = [[-4, -8.35], [2.6, -8.35], [3.9, -7.9], [4.9, -6.9], [5.6, -5.3], [6.0, -3.2], [6.1, 0], [6.1, 9]], pos: number[] = [], par: number[] = [], idx: number[] = [];
  let run = 0; prof.forEach(([y, z], i) => { if (i) run += Math.hypot(y - prof[i - 1][0], z - prof[i - 1][1]); for (const x of [-60, 60]) { pos.push(x, y, z); par.push(0, run); } });
  for (let i = 0; i < prof.length - 1; i++) { const b = i * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
  // The two portals: a wall across the line with the arch cut out of it, running back into the hill.
  for (const end of [1, 2]) {
    const f = (pts: [number, number][]) => { const b = pos.length / 3; for (const [y, z] of pts) { pos.push(0, y, z); par.push(end, 0); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    f([[-14, -110], [-14, -8.35], [15, -8.35], [15, -110]]);
    for (let i = 1; i < prof.length - 1; i++) f([[prof[i][0], prof[i][1]], [prof[i + 1][0], prof[i + 1][1]], [15, prof[i + 1][1]], [15, prof[i][1]]]);
  }
  const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('par', new THREE.Float32BufferAttribute(par, 2)); geo.setIndex(idx);
  const ends = new THREE.Vector2(500, 600);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, ...l, uEnds: { value: ends } }, side: THREE.DoubleSide,
    vertexShader: 'attribute vec2 par; uniform vec2 uEnds; varying vec3 vP; varying vec2 vQ; void main() { vP = position; vQ = par; if (par.x > 0.5) vP.x = par.x < 1.5 ? uEnds.x : uEnds.y; gl_Position = uEnds.x > 70.0 || uEnds.y < -70.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec2 uEnds; uniform float uRun, uSmear, uMain; uniform vec3 uLampB; ${FOG}${COVER}varying vec3 vP; varying vec2 vQ;
      void main() {
        vec3 c;
        if (vQ.x < 0.5) {
          if (vP.x < uEnds.x || vP.x > uEnds.y) discard;
          // Concrete rings, soot and streaks of water, all drawn out by the speed.
          float x = vP.x + uRun, v = vQ.y, n = texture2D(uNoise, vec2(x * 0.004, v * 0.17)).r * 0.6 + texture2D(uNoise, vec2(x * 0.013, v * 0.9)).r * 0.4;
          float ring = cover(mod(x, 1.5) - 0.75, 0.05, uSmear); c = vec3(0.17, 0.165, 0.155) * (0.25 + 1.5 * n) * (1.0 - 0.7 * ring) * mix(1.0, 0.45, smoothstep(6.0, 9.0, v));
          for (int i = 0; i < 4; i++) { float y = 4.55 + float(i) * 0.24; c *= 1.0 - 0.75 * smoothstep(0.05, 0.02, abs(v - y)); } // cables on brackets
          // Its own lamps, one every twelve metres, and what the goods train throws on it.
          float d = mod(x, 12.0) - 6.0, soft = 1.0 + uSmear; vec3 lamp = vec3(1.0, 0.72, 0.42); float dy = v - 6.35;
          vec3 l = lamp * (0.05 + 1.5 * exp(-(d * d) / (3.2 * soft) - dy * dy * 0.42)) + vec3(0.9, 0.82, 0.7) * 0.10 * uMain * exp(-dot(vP.xy - vec2(0.0, 1.2), vP.xy - vec2(0.0, 1.2)) * 0.012) + uLampB * 0.12;
          c *= l; float on = cover(d, 0.7, uSmear) * smoothstep(0.075, 0.04, abs(dy)); c += lamp * 3.2 * on;
        } else {
          vec2 q = vec2(vP.z, vP.y); float n = texture2D(uNoise, q * 0.09).r * 0.6 + texture2D(uNoise, q * vec2(0.5, 0.07)).r * 0.4; vec2 k = abs(fract(q / vec2(1.6, 0.8) + vec2(step(0.5, fract(q.y / 1.6)) * 0.5, 0.0)) - 0.5);
          c = vec3(0.085, 0.082, 0.08) * (0.3 + 1.4 * n) * (1.0 - 0.45 * step(0.475, max(k.x, k.y))) * (0.4 + 0.9 * exp(-max(0.0, vP.y - 5.0) * 0.12)); c += uLampB * 0.02;
          c = mix(c, uFog, fogAt(vP.z)); }
        gl_FragColor = vec4((c + uFlash * 0.03) * uDim, 1.0);${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 0.06;
  return Object.assign(m, { ends });
}

/** Leave a mesh out while the camera does not see it; it is drawn once first, so that nothing has to be made ready in the middle of a fight. */
export function onlyInView(m: THREE.Mesh) { m.geometry.computeBoundingSphere(); m.onAfterRender = () => { m.frustumCulled = true; }; return m; }

export interface Stencil { /** Middle. */ p: V3; ry: number; h: number; text: number; c: string }
/** Lettering painted on steel: it is lit like the wall it is on (`lum`), and has worn with it. */
export function stencils(bin: Bin, u: StageUniforms, w: ReturnType<typeof words>, list: Stencil[], lum: number): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], par: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color();
  for (const s of list) { const b = pos.length / 3, W = s.h * 8 * w.at[s.text], cs = Math.cos(s.ry), sn = Math.sin(s.ry); c.set(s.c).multiplyScalar(lum); for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(s.p[0] + (x - 0.5) * W * cs, s.p[1] + (y - 0.5) * s.h, s.p[2] - (x - 0.5) * W * sn); uv.push(x * w.at[s.text], y); par.push(s.text); col.push(c.r, c.g, c.b); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const geo = bin.add(new THREE.BufferGeometry()), f = (n: string, a: number[], k: number) => geo.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); f('position', pos, 3); f('uv', uv, 2); f('par', par, 1); f('col', col, 3); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, uWords: { value: w.map } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: 'attribute float par; attribute vec3 col; varying vec2 vUv; varying float vI; varying vec3 vC, vP; void main() { vUv = uv; vI = par; vC = col; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uWords, uNoise; uniform float uDim, uMain; uniform vec3 uFlash, uLampB; varying vec2 vUv; varying float vI; varying vec3 vC, vP; ${wordAt(w.n)}
      void main() { float a = wordAt(floor(vI + 0.5), vUv), n = texture2D(uNoise, vP.zy * 0.7 + vP.x * 0.31).r, s = texture2D(uNoise, vP.zy * vec2(2.3, 0.2) + vP.x * 0.17).r; a *= smoothstep(0.30, 0.48, n * 0.6 + s * 0.4) * 0.85; gl_FragColor = vec4(vC * (0.5 + n) * (uMain + uLampB * 0.3 + uFlash) * uDim, a);${TAIL}}`,
  })));
  m.frustumCulled = false; m.renderOrder = 1.5;
  return onlyInView(m);
}
