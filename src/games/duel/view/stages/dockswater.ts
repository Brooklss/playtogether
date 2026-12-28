/**
 * Harbour water at night, one mesh: swell that grows with the storm, wind
 * ripples, whitecaps with streaks of foam, the lamps of the ship and the far
 * quay broken up in it, and the lighthouse beam as it passes.
 */
import * as THREE from 'three';
import type { Bin } from '../bin';
import { REFLECT, TAIL, type StageUniforms } from '../stagekit';

export interface Glow { p: [number, number, number]; c: string; k: number }
export interface Water { mesh: THREE.Mesh; /** Height of the swell in metres. */ swell: THREE.IUniform<number>; /** Where the lighthouse looks: angle, strength. */ beam: THREE.IUniform<THREE.Vector2> }

export function water(bin: Bin, u: StageUniforms, y: number, z0: number, tower: THREE.Vector3, glows: Glow[], low: boolean): Water {
  const nx = low ? 40 : 72, nz = low ? 36 : 72, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const z = z0 - Math.pow(j / nz, 2.1) * (218 + z0), w = 16 - z * 0.95; pos.push((i / nx * 2 - 1) * w, y, z); }
  // The rows nearest to the camera first, so that crests hide what is behind them.
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const swell = { value: 0.2 }, beam = { value: new THREE.Vector2() }, list = glows.slice(0, low ? 3 : 7), n = list.length;
  const mat = bin.add(new THREE.ShaderMaterial({
    defines: low ? { LOW: 1 } : {}, side: THREE.DoubleSide,
    uniforms: { ...u, uSwell: swell, uBeamA: beam, uTower: { value: tower }, uGp: { value: list.map((g) => new THREE.Vector3(...g.p)) }, uGc: { value: list.map((g) => new THREE.Color(g.c).multiplyScalar(g.k)) } },
    vertexShader: /* glsl */ `uniform float uTime, uSwell; varying vec3 vP; varying vec2 vS;
      void main() { vec3 p = position; float t = uTime, a = p.x * 0.11 + p.z * 0.23 + t * 0.95, b = -p.x * 0.08 + p.z * 0.37 - t * 1.25, c = p.x * 0.31 + p.z * 0.16 + t * 1.7, near = smoothstep(-90.0, -30.0, p.z);
        float h = 0.55 * sin(a) + 0.32 * sin(b) + 0.2 * sin(c) * near; p.y += h * uSwell;
        vS = vec2(0.55 * 0.23 * cos(a) + 0.32 * 0.37 * cos(b), 0.0605 * cos(a) - 0.0256 * cos(b) + 0.062 * cos(c) * near) * uSwell; vP = vec3(p.x, p.y, p.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uTime, uSwell, uDim, uHeat, uMain; uniform vec3 uFog, uFlash, uTower, uGp[${n}], uGc[${n}], uFxCol[3]; uniform vec4 uCrown; uniform vec2 uFogK, uBeamA; varying vec3 vP; varying vec2 vS;
      ${REFLECT}
      float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
      // Value noise with its slope.
      vec3 nd(vec2 p) { vec2 i = floor(p), f = fract(p), w = f * f * (3.0 - 2.0 * f), dw = 6.0 * f * (1.0 - f); float a = h2(i), b = h2(i + vec2(1.0, 0.0)), c = h2(i + vec2(0.0, 1.0)), d = h2(i + 1.0), k = a - b - c + d; return vec3(a + (b - a) * w.x + (c - a) * w.y + k * w.x * w.y, dw * (vec2(b - a, c - a) + k * w.yx)); }
      void main() {
        float far = length(vP - cameraPosition), t = uTime, storm = smoothstep(0.3, 2.0, uHeat); vec2 p = vP.xz;
        vec3 a = nd(p * vec2(0.42, 0.75) + vec2(t * 0.5, t * 0.35)), b = nd(p * vec2(1.3, 2.1) + vec2(-t * 0.9, t * 0.7));
        vec2 s = vec2(vS.y, vS.x) + (a.yz * vec2(0.42, 0.75) * 0.30 + b.yz * vec2(1.3, 2.1) * 0.075 * smoothstep(120.0, 30.0, far)) * (0.55 + 0.6 * storm);
        #ifndef LOW
        vec3 e = nd(p * vec2(3.7, 5.2) + vec2(t * 1.7, -t * 1.2)); s += e.yz * vec2(3.7, 5.2) * 0.018 * smoothstep(70.0, 20.0, far) * (0.6 + storm);
        #endif
        vec3 N = normalize(vec3(-s.x, 1.0, -s.y)), V = normalize(cameraPosition - vP), R = reflect(-V, N); R.y = abs(R.y);
        float nv = max(dot(N, V), 0.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) * 0.72;
        vec3 sky = uFog * (0.4 + 0.6 * R.y) + uFlash * (0.3 + R.y) + mirrorOf(R, 0.55) * 0.3, c = vec3(0.004, 0.009, 0.010) * (1.0 + 2.0 * a.x) + sky * F, lit = vec3(0.010, 0.012, 0.0135) + uFlash * 0.35;
        for (int i = 0; i < ${n}; i++) { vec3 d = uGp[i] - vP; float L = length(d); vec3 l = d / L; vec3 q = l - R * max(0.0, dot(l, R)); q.y *= 0.16; float w = 0.055 + 0.03 * storm; c += uGc[i] * uMain * exp(-dot(q, q) / (w * w)) * (0.25 + 0.75 * F) * 0.55; lit += uGc[i] * uMain * 0.5 / (1.0 + L * L * 0.02) * max(0.1, dot(N, l)); }
        // Foam where the crests break, drawn out by the wind into streaks.
        float crest = a.x * 0.62 + b.x * 0.22 + vS.x * -1.2 + 0.16 * nd(p * vec2(0.13, 0.24) + vec2(t * 0.22, 0.0)).x, cut = mix(0.9, 0.56, storm), foam = smoothstep(cut, cut + 0.12, crest), lace = nd(p * vec2(2.2, 5.4) + vec2(t * 0.6, 0.0)).x;
        foam *= 0.45 + 0.75 * lace; foam += storm * 0.22 * smoothstep(0.62, 0.85, nd(p * vec2(0.5, 3.1) + vec2(t * 0.8, 3.0)).x * 0.7 + lace * 0.3);
        // The lighthouse sweeps over it.
        vec2 bd = vP.xz - uTower.xz; float ba = atan(bd.y, bd.x) - uBeamA.x; ba = abs(mod(ba + 3.14159, 6.28318) - 3.14159); lit += vec3(1.0, 0.95, 0.82) * uBeamA.y * exp(-ba * ba * 130.0) * 0.35; c += vec3(1.0, 0.95, 0.82) * uBeamA.y * exp(-ba * ba * 130.0) * 0.02;
        c = mix(c, vec3(0.62, 0.68, 0.7) * lit * 2.2, clamp(foam, 0.0, 1.0) * 0.85);
        float fg = 1.0 - exp(-max(0.0, -vP.z - uFogK.x) * uFogK.y); c = mix(c, uFog + uFlash * 0.2, fg);
        gl_FragColor = vec4(c * uDim + uCrown.rgb * (0.05 + 0.4 * F) * 0.25, 1.0);${TAIL}}`,
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 0.3;
  return { mesh, swell, beam };
}

export type Wall = THREE.Mesh & { /** For each of the four places: x, height in metres, how far the sea has got (0 … 1), strength. */ at: THREE.Vector4[] };
/** Seas that hit the quay wall and stand up behind it: sheets of broken water in one draw call. */
export function seaWall(bin: Bin, u: StageUniforms, z: number, w: number): Wall {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], at = [0, 1, 2, 3].map(() => new THREE.Vector4());
  for (let i = 0; i < 4; i++) { for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x * w / 2, y, z - (i % 2) * 0.5); uv.push(x, i); } idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); }
  const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
    uniforms: { ...u, uAt: { value: at } }, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `uniform vec4 uAt[4]; varying vec2 vQ, vM; varying vec4 vA; void main() { vec4 a = uAt[int(uv.y + 0.5)]; vQ = vec2(uv.x, position.y); vM = vec2(position.x * (0.6 + 0.4 * a.w), position.y * a.y); vA = a; vec3 p = vec3(a.x + vM.x, vM.y - 0.35, position.z); gl_Position = a.w < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `uniform sampler2D uNoise; uniform float uDim, uTime; uniform vec3 uFlash, uLampB; uniform vec4 uCrown; varying vec2 vQ, vM; varying vec4 vA;
      void main() {
        float t = vA.z, up = smoothstep(0.0, 0.3, t) * (1.0 - 0.55 * smoothstep(0.4, 1.0, t)), y = vQ.y, s = vA.x * 0.37, rise = 0.55 * t - 0.5 * t * t;
        // It opens like a fan: what is thrown up spreads out as it climbs.
        vec2 q = vec2(vM.x / (0.55 + 0.75 * y * (0.4 + t)), vM.y - 7.0 * rise); float a1 = texture2D(uNoise, q * vec2(0.11, 0.045) + s).r, a2 = texture2D(uNoise, q * vec2(0.31, 0.12) + s * 1.7 + a1 * 0.1).r, a3 = texture2D(uNoise, q * vec2(0.93, 0.36) - s).r;
        float n = a1 * 0.45 + a2 * 0.35 + a3 * 0.2, side = 1.0 - vQ.x * vQ.x, top = up * (0.25 + 0.75 * pow(max(0.0, side), 1.3)) * (0.55 + 0.9 * a1), e = (top - y) / 0.5;
        float a = smoothstep(0.0, 0.55, e + (n - 0.5) * 1.6) * smoothstep(0.30 + 0.22 * t + 0.12 * y, 0.62 + 0.1 * t, n + 0.16 * (1.0 - y)) * smoothstep(1.0, 0.8, abs(vQ.x)) * (1.0 - smoothstep(0.72, 1.0, t));
        vec3 c = mix(vec3(0.05, 0.065, 0.07), vec3(0.42, 0.47, 0.49), smoothstep(0.42, 0.64, n)) * (0.55 + 0.45 * (1.0 - y)) + uLampB * 0.10 * smoothstep(0.45, 0.65, n);
        gl_FragColor = vec4((c + uFlash * 0.5) * uDim + uCrown.rgb * 0.15, min(0.92, a * vA.w));${TAIL}}`,
  }))) as unknown as Wall;
  mesh.frustumCulled = false; mesh.renderOrder = 2.5; mesh.at = at;
  return mesh;
}
