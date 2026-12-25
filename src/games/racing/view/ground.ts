/**
 * Materials for what you drive on and past: road, terrain, water, and the
 * rails and kerbs beside the road.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { MapDef } from '../sim/mapTypes';
import { Atmosphere } from './atmosphere';
import { NOISE, extend, swap, useLiveReflections, type Look, type PlanarReflection } from './shading';

type Tex = { c: THREE.Texture; n: THREE.Texture };

export interface Surfaces {
  asphalt: Tex;
  /** Main ground cover, a second one mixed in patches, bare soil/beach, rock. */
  a: Tex; b: Tex; soil: Tex; rock: Tex;
  tint: { a: THREE.Color; b: THREE.Color; soil: THREE.Color; rock: THREE.Color };
  /** 1 = horizontal rock layers. */
  strata: number;
  /** Ground cover blown onto the road edges 0..1. */
  drift: number;
  wet: number;
  /** Drops falling into the puddles 0..1. */
  rain: number;
  /** Fallen blossom on ground and road 0..1. */
  petals: number;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export async function loadSurfaces(assets: AssetLoader, def: MapDef, onProgress?: (f: number) => void): Promise<Surfaces> {
  const theme = def.theme === 'volcano' ? 'volcano' : def.sky.night ? 'city' : def.sky.weather === 'snow' ? 'snow' : def.theme === 'canyon' ? 'canyon' : 'green';
  const pick = {
    green: { a: 'grass', b: 'meadow', soil: 'sand', rock: 'rock' },
    canyon: { a: 'redsand', b: 'sand', soil: 'redsand', rock: 'rock' },
    snow: { a: 'snow', b: 'snow', soil: 'snow', rock: 'rock' },
    city: { a: 'grass', b: 'asphalt', soil: 'asphalt', rock: 'rock' },
    volcano: { a: 'sand', b: 'rock', soil: 'rock', rock: 'rock' },
  }[theme];
  const names = [...new Set(['asphalt', ...Object.values(pick)])];
  let done = 0;
  const got = new Map(await Promise.all(names.map(async (n): Promise<[string, Tex]> => {
    const [c, nn] = await Promise.all([assets.texture(`racing/tex/${n}_c.webp`), assets.texture(`racing/tex/${n}_n.webp`, { srgb: false })]);
    onProgress?.(++done / names.length);
    return [n, { c, n: nn }];
  })));
  const g = (n: string) => got.get(n)!;
  return {
    asphalt: g('asphalt'), a: g(pick.a), b: g(pick.b), soil: g(pick.soil), rock: g(pick.rock),
    tint: {
      green: { a: rgb(1.5, 1.45, 1.15), b: rgb(1.25, 1.2, 1), soil: rgb(1.5, 1.36, 1.1), rock: rgb(0.95, 0.9, 0.82) },
      canyon: { a: rgb(1.75, 1.25, 0.95), b: rgb(1.5, 0.95, 0.62), soil: rgb(1.6, 1.15, 0.85), rock: rgb(1.6, 0.86, 0.55) },
      snow: { a: rgb(0.95, 0.98, 1.02), b: rgb(0.88, 0.92, 0.98), soil: rgb(0.8, 0.83, 0.88), rock: rgb(0.62, 0.66, 0.74) },
      city: { a: rgb(0.7, 0.75, 0.6), b: rgb(1.5, 1.5, 1.55), soil: rgb(1.2, 1.2, 1.25), rock: rgb(0.5, 0.5, 0.55) },
      volcano: { a: rgb(0.17, 0.155, 0.16), b: rgb(0.27, 0.25, 0.26), soil: rgb(0.2, 0.15, 0.14), rock: rgb(0.27, 0.24, 0.25) },
    }[theme],
    strata: theme === 'canyon' ? 1 : 0,
    drift: { green: 0.12, canyon: 0.55, snow: 0.8, city: 0, volcano: 0.4 }[theme],
    wet: def.sky.night || def.sky.wet ? 1 : 0,
    rain: def.sky.weather === 'rain' ? 1 : 0,
    petals: def.theme === 'blossom' ? 1 : 0,
  };
}

/** GLSL: ground cover colour and normal at a world position (used by terrain and verge). */
const COVER = /* glsl */ `
  uniform sampler2D tAc, tAn; uniform vec3 uTa; uniform float uPetals;
  vec3 unpackN(vec2 p) { vec2 q = p * 2.0 - 1.0; return vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))); }
  // Slow variation in brightness and hue hides that textures repeat.
  vec3 macro(vec2 p) {
    float m = vnoise(p * 0.021) * 0.55 + vnoise(p * 0.093 + 7.0) * 0.45, h = vnoise(p * 0.009 + 31.0);
    return mix(vec3(0.72), vec3(1.26), m) * mix(vec3(1.08, 1.0, 0.86), vec3(0.93, 1.02, 1.04), h);
  }
  /** Fallen petals: small ovals, thicker in drifts. */
  void petals(vec2 p, float dist, float amount, inout vec3 col) {
    if (uPetals < 0.5) return;
    float drift = smoothstep(0.42, 0.72, vnoise(p * 0.17) * 0.6 + vnoise(p * 0.8 + 3.0) * 0.4) * amount;
    vec2 q = p * 9.0, id = floor(q), f = fract(q) - 0.5;
    float a = h21(id) * 6.283; vec2 o = (vec2(h21(id + 7.0), h21(id + 19.0)) - 0.5) * 0.5;
    f = mat2(cos(a), sin(a), -sin(a), cos(a)) * (f - o);
    float one = (1.0 - smoothstep(0.7, 1.0, length(f * vec2(3.2, 5.2)))) * step(1.0 - 0.2 - drift * 0.75, h21(id + 31.0));
    float near = 1.0 - smoothstep(14.0, 38.0, dist);
    vec3 pink = mix(vec3(0.72, 0.36, 0.44), vec3(0.8, 0.6, 0.64), h21(id + 3.0));
    col = mix(col, pink, mix(0.03 + drift * 0.34, one, near) * (0.35 + 0.65 * amount));
  }
  void cover(vec2 p, float dist, out vec3 col, out vec3 nrm, out float rough) {
    vec3 c1 = texture2D(tAc, p / 2.7).rgb;
    vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * p;
    vec3 c2 = texture2D(tAc, q / 9.7).rgb;
    vec3 n1 = texture2D(tAn, p / 2.7).rgb;
    float f = smoothstep(18.0, 120.0, dist) * 0.7 + 0.25;
    col = mix(c1, c2, f) * uTa * macro(p);
    nrm = unpackN(n1.xy); rough = n1.z;
  }`;

/** Lowers the coarse far landscape wherever the detailed one is loaded. */
export interface Sink { cam: { value: THREE.Vector3 }; radius: { value: number } }
const SINK = 'uniform vec3 uSinkCam; uniform float uSinkR; float sink(vec2 p) { return (1.0 - smoothstep(uSinkR * 0.86, uSinkR, distance(p, uSinkCam.xz))) * 400.0; }';

/** GLSL: colour of melted rock, 0 = just glowing … 1 = white hot. */
const MOLTEN = 'vec3 molten(float t) { t = clamp(t, 0.0, 1.0); return vec3(3.4, 0.62, 0.06) * t + vec3(3.0, 2.0, 0.55) * t * t * t; }';

export function terrainMaterial(core: RenderCore, sf: Surfaces, atmo: Atmosphere, water: number, far?: Sink, lava?: { volcano?: [number, number, number, number]; time: { value: number } }): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 });
  const u = {
    tAc: { value: sf.a.c }, tAn: { value: sf.a.n }, tBc: { value: sf.b.c }, tSc: { value: sf.soil.c }, tSn: { value: sf.soil.n }, tRc: { value: sf.rock.c }, tRn: { value: sf.rock.n },
    uTa: { value: sf.tint.a }, uTb: { value: sf.tint.b }, uTs: { value: sf.tint.soil }, uTr: { value: sf.tint.rock },
    uStrata: { value: sf.strata }, uWater: { value: water }, uPetals: { value: sf.petals },
    uVolcano: { value: new THREE.Vector4(...(lava?.volcano ?? [0, 0, 0, 0])) }, uTime: lava?.time ?? { value: 0 },
  };
  return extend(core, m, `terrain${far ? '-far' : ''}${lava ? '-lava' : ''}`, (s) => {
    Object.assign(s.uniforms, u, far ? { uSinkCam: far.cam, uSinkR: far.radius } : {});
    s.vertexShader = swap(s.vertexShader, '#include <common>', `#include <common>\n attribute vec3 lay; varying vec3 vLay; varying vec3 vW; varying vec3 vWN; ${far ? SINK : ''}`);
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>\n vLay = lay; vW = position; vWN = normal; ${far ? 'transformed.y -= sink(position.xz);' : ''}`);
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', /* glsl */ `
      #include <common>
      varying vec3 vLay; varying vec3 vW; varying vec3 vWN; ${NOISE} ${COVER}
      uniform sampler2D tBc, tSc, tSn, tRc, tRn; uniform vec3 uTb, uTs, uTr; uniform float uStrata, uWater;
      ${lava ? `uniform vec4 uVolcano; uniform float uTime; vec3 gGlow; ${MOLTEN}` : ''}
      vec3 gN; float gR, gAo;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      {
        float dist = length(vViewPosition);
        vec3 N = normalize(vWN), n; vec3 col; float rough;
        cover(vW.xz, dist, col, n, rough);
        float lumA = dot(col, vec3(0.33));
        // Blend by height so grass grows around stones instead of fading.
        float brk = vnoise(vW.xz * 0.9) * 0.5 + vnoise(vW.xz * 4.1) * 0.3 + lumA * 0.6;
        float wB = smoothstep(0.35, 0.65, vLay.x + (brk - 0.5) * 0.55);
        if (wB > 0.01) { vec3 b = texture2D(tBc, vW.xz / 5.3).rgb * uTb * macro(vW.xz + 90.0); col = mix(col, b, wB); n = mix(n, vec3(n.xy * 0.6, n.z), wB); rough = mix(rough, 0.94, wB); }
        float wS = smoothstep(0.35, 0.6, vLay.y + (brk - 0.5) * 0.35);
        if (wS > 0.01) {
          vec3 b = mix(texture2D(tSc, vW.xz / 3.1).rgb, texture2D(tSc, vW.zx / 13.0).rgb, 0.4) * uTs * mix(vec3(0.9), vec3(1.12), vnoise(vW.xz * 0.06));
          vec3 q = texture2D(tSn, vW.xz / 3.1).rgb;
          // Sand darkens and shines where the waves reach.
          float wetS = 1.0 - smoothstep(uWater + 0.25, uWater + 1.1, vW.y + (vnoise(vW.xz * 0.25) - 0.5) * 0.5);
          b *= mix(1.0, 0.45, wetS);
          col = mix(col, b, wS); n = mix(n, unpackN(q.xy), wS); rough = mix(rough, mix(q.z, 0.22, wetS), wS);
        }
        vec3 wn = normalize(N + vec3(n.x, 0.0, n.y) * mix(1.0, 0.35, smoothstep(20.0, 160.0, dist)));
        float slope = 1.0 - N.y;
        float wR = smoothstep(0.42, 0.62, vLay.z + slope * 1.1 + (brk - 0.5) * 0.4);
        if (wR > 0.01) {
          vec3 w = pow(abs(N), vec3(5.0)); w /= w.x + w.y + w.z;
          float S = 6.5;
          vec3 r = texture2D(tRc, vW.zy / S).rgb * w.x + texture2D(tRc, vW.xy / S).rgb * w.z + texture2D(tRc, vW.xz / S).rgb * w.y;
          r = mix(r, texture2D(tRc, (w.x > w.z ? vW.zy : vW.xy) / 31.0).rgb, 0.4);
          vec3 rn = texture2D(tRn, vW.zy / S).rgb * w.x + texture2D(tRn, vW.xy / S).rgb * w.z + texture2D(tRn, vW.xz / S).rgb * w.y;
          vec2 k = rn.xy * 2.0 - 1.0;
          vec3 bump = w.x > w.z ? vec3(0.0, k.y, k.x) : vec3(k.x, k.y, 0.0);
          if (w.y > 0.6) bump = vec3(k.x, 0.0, k.y);
          if (uStrata > 0.5) {
            float y = vW.y + (vnoise(vW.xz * 0.035) - 0.5) * 9.0 + (vnoise(vW.xz * 0.4) - 0.5) * 0.8;
            float band = vnoise(vec2(y * 0.42, 3.0)) * 0.6 + vnoise(vec2(y * 1.7, 9.0)) * 0.4;
            r *= mix(vec3(0.62, 0.5, 0.48), vec3(1.35, 1.25, 1.12), band);
            bump.y += (vnoise(vec2(y * 1.7 + 0.2, 9.0)) - vnoise(vec2(y * 1.7 - 0.2, 9.0))) * 2.2;
          }
          col = mix(col, r * uTr * mix(vec3(0.82), vec3(1.15), vnoise(vW.xz * 0.05)), wR);
          wn = normalize(mix(wn, N + bump * 1.1, wR)); rough = mix(rough, rn.z, wR);
        }
        petals(vW.xz, dist, 0.75, col);
        diffuseColor.rgb = col; gN = wn; gR = rough; gAo = mix(1.0, 0.6 + lumA * 1.6, 0.5);
        ${lava ? `
        // The shore glows, and lava runs down the flanks of the volcano.
        gGlow = molten(0.75) * pow(1.0 - smoothstep(uWater, uWater + 1.7, vW.y + (brk - 0.5) * 1.2), 2.0) * 0.5;
        vec2 dv = vW.xz - uVolcano.xy; float rv = length(dv) / max(uVolcano.z, 1.0);
        if (rv < 0.95) {
          float an = atan(dv.y, dv.x), bend = (vnoise(vec2(rv * 7.0, an * 1.5)) - 0.5) * 0.7 + (vnoise(vec2(rv * 26.0, an * 4.0)) - 0.5) * 0.16;
          float st = 0.0;
          for (float i = 0.0; i < 7.0; i++) {
            float a0 = i * 0.898 + sin(i * 5.1) * 0.35, reach = 0.35 + 0.5 * fract(i * 0.618 + 0.2);
            float da = abs(mod(an - a0 + bend + 3.14159, 6.28318) - 3.14159) * rv * uVolcano.z;
            st = max(st, (1.0 - smoothstep(2.0, 5.0 + rv * 16.0, da)) * (1.0 - smoothstep(reach * 0.7, reach, rv)));
          }
          float crater = 1.0 - smoothstep(0.085, 0.1, rv);
          float run = 0.55 + 0.45 * vnoise(vec2(an * 40.0, rv * 60.0 - uTime * 0.35));
          float hot = max(st * run * mix(1.0, 0.45, rv), crater);
          gGlow += molten(hot) * hot * 1.5;
          diffuseColor.rgb *= 1.0 - hot;
        }` : ''}
      }`);
    if (lava) s.fragmentShader = swap(s.fragmentShader, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;');
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.05, 1.0);');
    s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);');
    s.fragmentShader = swap(s.fragmentShader, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= min(gAo, 1.0); reflectedLight.indirectSpecular *= min(gAo, 1.0) * 0.6;');
    atmo.haze(s);
  });
}

export function roadMaterial(core: RenderCore, look: Look, sf: Surfaces, atmo: Atmosphere, planar: PlanarReflection | null, def: MapDef, lamp: { every: number; offset: number; color: THREE.Color } | null): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 });
  const line = new THREE.Color(def.colors.line).lerp(new THREE.Color('#ffffff'), 0.4).multiplyScalar(0.8);
  const u = {
    tAc: { value: sf.a.c }, tAn: { value: sf.a.n }, uTa: { value: sf.tint.a }, tRd: { value: sf.asphalt.c }, tRdN: { value: sf.asphalt.n }, uPetals: { value: sf.petals },
    uLine: { value: line }, uDrift: { value: sf.drift }, uWet: { value: sf.wet }, uRain: { value: sf.rain }, uTime: look.time,
    uRoad: { value: def.theme === 'canyon' ? rgb(1.35, 1.2, 1.08) : def.theme === 'volcano' ? rgb(0.72, 0.68, 0.68) : def.sky.night ? rgb(0.85, 0.88, 0.95) : rgb(1.12, 1.12, 1.14) },
    ...(planar ? { uPlanar: planar.texture, uPlanarM: planar.matrix } : {}),
    ...(lamp ? { uLamp: { value: new THREE.Vector4(lamp.color.r, lamp.color.g, lamp.color.b, lamp.every) }, uLampOff: { value: lamp.offset } } : {}),
  };
  return extend(core, m, `road-${planar ? 1 : 0}-${lamp ? 1 : 0}`, (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n attribute vec4 road; varying vec4 vRoad; varying vec3 vW;');
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\n vRoad = road; vW = position;');
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', /* glsl */ `
      #include <common>
      varying vec4 vRoad; varying vec3 vW; ${NOISE} ${COVER}
      uniform sampler2D tRd, tRdN; uniform vec3 uLine, uRoad; uniform float uDrift, uWet, uRain, uTime;
      /** Slope of the rings that raindrops leave in standing water. */
      vec2 rings(vec2 q, float t) {
        vec2 id = floor(q), sum = vec2(0.0);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 c = id + vec2(float(i), float(j)); float beat = t + h21(c) * 7.0, k = fract(beat), seed = floor(beat);
          vec2 d = q - c - vec2(h21(c + seed), h21(c + seed + 23.0)); float len = length(d);
          sum += d / max(len, 1e-3) * sin((len - k * 0.95) * 26.0) * exp(-pow((len - k * 0.95) * 9.0, 2.0)) * (1.0 - k);
        }
        return sum;
      }
      ${planar ? 'uniform sampler2D uPlanar; uniform mat4 uPlanarM;' : ''}
      ${lamp ? 'uniform vec4 uLamp; uniform float uLampOff;' : ''}
      vec3 gN; float gR; float gPud;`);
    // vRoad: x = metres right of centre, y = metres along, z = half width, w = corner sharpness (negative = dirt road)
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      {
        float dist = length(vViewPosition);
        float lat = vRoad.x, along = vRoad.y, hw = vRoad.z, a = abs(lat);
        float dirt = step(vRoad.w, -0.5);
        vec2 p = vW.xz;
        vec3 c1 = texture2D(tRd, p / 2.6).rgb, c2 = texture2D(tRd, mat2(0.8, 0.6, -0.6, 0.8) * p / 8.3).rgb;
        vec3 q = texture2D(tRdN, p / 2.6).rgb;
        vec3 col = mix(c1, c2, 0.35) * uRoad;
        float rough = q.z; vec3 n = unpackN(q.xy);
        float big = vnoise(vec2(along * 0.045, lat * 0.16)), mid = vnoise(p * 0.7);
        col *= mix(0.78, 1.16, big * 0.6 + mid * 0.4);
        // Repaired sections with a different age of asphalt, sealed with tar.
        float bay = floor(along / 46.0), bh = h21(vec2(bay, 4.0));
        vec2 bp = vec2(along - bay * 46.0, lat - (bh - 0.5) * hw);
        vec2 half2 = vec2(5.0 + bh * 13.0, 1.4 + h21(vec2(bay, 9.0)) * 1.6);
        vec2 e2 = abs(bp - vec2(23.0, 0.0)) - half2;
        float ins = max(e2.x, e2.y);
        if (bh > 0.45 && dirt < 0.5) {
          col *= mix(1.0, 0.72 + 0.2 * h21(vec2(bay, 2.0)), smoothstep(0.03, -0.03, ins));
          float tar = 1.0 - smoothstep(0.03, 0.06, abs(ins + (mid - 0.5) * 0.03));
          col = mix(col, vec3(0.012), tar * 0.85); rough = mix(rough, 0.45, tar);
        }
        // Hairline cracks filled with bitumen.
        float cr = abs(vnoise(p * 0.21 + vnoise(p * 1.1) * 0.45 + vec2(vnoise(p * 4.7), vnoise(p * 4.7 + 9.0)) * 0.13) - 0.5);
        float crack = (1.0 - smoothstep(0.001, 0.005, cr)) * smoothstep(0.58, 0.7, vnoise(p * 0.09 + 50.0)) * (1.0 - smoothstep(30.0, 90.0, dist));
        col = mix(col, vec3(0.014), crack * 0.8); rough = mix(rough, 0.5, crack);
        // Rubber laid down on the driving line, heavier through corners.
        float lane = exp(-pow((a - 2.6) / 1.15, 2.0)) * 0.55 + exp(-pow(lat / 2.4, 2.0)) * 0.3;
        float rub = saturate(lane * (0.35 + min(1.0, abs(vRoad.w) * 60.0)) * (0.6 + 0.7 * vnoise(vec2(lat * 5.0, along * 0.05))));
        if (dirt < 0.5) { col *= 1.0 - rub * 0.5; rough = mix(rough, 0.55, rub * 0.55); n.xy *= 1.0 - rub * 0.45; }
        // Painted lines, chipped where the stones poke through.
        if (dirt < 0.5) {
          float fw = max(fwidth(lat), 0.012);
          float edge = 1.0 - smoothstep(0.09, 0.09 + fw, abs(a - (hw - 0.55)));
          float dash = (1.0 - smoothstep(0.07, 0.07 + fw, a)) * smoothstep(0.0, 0.08, fract(along / 12.0)) * (1.0 - smoothstep(0.36, 0.38, fract(along / 12.0)));
          float chip = smoothstep(0.22, 0.5, c1.g * 2.2 + vnoise(p * 2.3) * 0.5 + vnoise(p * 13.0) * 0.25 - rub * 0.5);
          float ln = max(edge, dash) * mix(0.35, 0.92, chip) * min(1.0, 0.1 / fw * 1.6 + 0.35);
          col = mix(col, uLine * (0.8 + 0.3 * mid), ln); rough = mix(rough, 0.6, ln);
        }
        // Verge: gravel, then whatever grows here.
        vec3 gc, gn; float gr; cover(p, dist, gc, gn, gr);
        float wob = (vnoise(p * 0.8) - 0.5) * 0.7 + (vnoise(p * 3.7) - 0.5) * 0.4;
        float off = a - hw;
        float toGravel = smoothstep(0.0, 0.1, off + wob * 0.12 + dirt * (0.9 + wob));
        vec3 gravel = mix(c1, c2, 0.5) * mix(vec3(1.9, 1.75, 1.5), gc * 6.0 + 0.5, 0.35);
        col = mix(col, gravel, toGravel * (1.0 - dirt * 0.5)); rough = mix(rough, 0.95, toGravel);
        float grow = smoothstep(0.25, 1.15, off + wob * 1.3 + dirt * 1.4);
        // Snow, sand or grass creeping in from the sides.
        float blown = uDrift * smoothstep(-3.4, 0.2, off + wob * 2.6 + (mid - 0.5) * 2.0) + dirt * (0.55 + wob);
        if (uDrift > 0.7) blown = max(blown, uDrift * 0.55 * smoothstep(0.5, 0.72, vnoise(vec2(lat * 0.55, along * 0.03)) + wob * 0.25) * (1.0 - lane));
        float g = saturate(max(grow, blown));
        col = mix(col, gc, g); n = mix(n, gn, g); rough = mix(rough, gr, g);
        // Cars blow the petals off the driving line.
        petals(p, dist, saturate(0.12 + 0.9 * smoothstep(hw * 0.35, hw, a) - rub * 0.3), col);
        // Standing water after rain.
        gPud = 0.0;
        if (uWet > 0.5) {
          float pool = vnoise(p * 0.11) * 0.6 + vnoise(p * 0.43 + 5.0) * 0.4;
          gPud = smoothstep(0.5, 0.62, pool + smoothstep(hw - 2.5, hw, a) * 0.12) * (1.0 - g);
          float damp = 1.0 - g * 0.6;
          col *= mix(1.0, 0.5, damp); rough = mix(rough, mix(0.34, 0.03, gPud), damp);
          n = normalize(vec3(n.xy * mix(0.5, 0.02, gPud), n.z));
          float d = 1.0 - smoothstep(10.0, 45.0, dist);
          n.xy += (vec2(vnoise(p * 5.0 + uTime * 0.9), vnoise(p * 5.0 - uTime * 0.8 + 9.0)) - 0.5) * 0.03 * gPud * d;
          if (uRain > 0.5 && dist < 30.0) n.xy += (rings(p * 2.6, uTime * 1.5) + rings(p * 4.7 + 13.0, uTime * 1.9) * 0.7) * mix(0.03, 0.16, gPud) * (1.0 - g) * (1.0 - smoothstep(12.0, 30.0, dist));
        }
        float flat1 = smoothstep(25.0, 140.0, dist);
        gN = normalize(vec3(n.x * mix(0.9, 0.25, flat1), 1.0, n.y * mix(0.9, 0.25, flat1)));
        diffuseColor.rgb = col; gR = clamp(rough + flat1 * 0.08 * (1.0 - uWet), 0.03, 1.0);
      }`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = gR;');
    s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_maps>', /* glsl */ `
      { vec3 wn = transformNormalByInverseViewMatrix(normal, viewMatrix); normal = normalize((viewMatrix * vec4(normalize(wn + vec3(gN.x, 0.0, gN.z)), 0.0)).xyz); }`);
    if (lamp) {
      // Street lights stand at regular distances, so their light can be worked
      // out here for the whole road at once. Skip the few real ones.
      s.fragmentShader = swap(s.fragmentShader, '#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 )', '#if 0') + `
      {
        float k0 = floor(vRoad.y / uLamp.w - 0.5);
        for (float i = -1.0; i < 3.0; i++) {
          float k = k0 + i, side = mod(k, 2.0) < 0.5 ? -1.0 : 1.0;
          vec3 d = vec3(side * (vRoad.z + uLampOff - 2.65) - vRoad.x, 8.5, (k + 0.5) * uLamp.w - vRoad.y);
          float r2 = dot(d, d);
          // Lamp heads throw most of their light down and along the road.
          float beam = pow(8.5 / sqrt(r2), 1.4);
          reflectedLight.directDiffuse += uLamp.rgb * beam * 8.5 / (r2 * sqrt(r2)) * BRDF_Lambert(material.diffuseColor);
        }
      }`);
    }
    if (planar) {
      s.fragmentShader = swap(s.fragmentShader, '#include <envmap_physical_pars_fragment>', /* glsl */ `
        #include <envmap_physical_pars_fragment>
        vec3 mirrorRoad(const in vec3 viewDir, const in vec3 normal, const in float rough) {
          vec3 base = getIBLRadiance(viewDir, normal, rough);
          vec4 pc = uPlanarM * vec4(vW, 1.0);
          vec2 uv = pc.xy / pc.w;
          uv += gN.xz * vec2(0.09, 0.16);
          // Rough wet asphalt smears lights into long vertical streaks.
          float spread = rough * 0.34, lod = rough * 7.0;
          vec3 sum = vec3(0.0); float tot = 0.0;
          for (int i = -2; i <= 3; i++) {
            float o = float(i) + h21(gl_FragCoord.xy) - 0.5, w = exp(-o * o * 0.22);
            sum += min(textureLod(uPlanar, clamp(uv + vec2(0.0, o * spread * 0.3), 0.002, 0.998), lod).rgb, vec3(14.0)) * w; tot += w;
          }
          return mix(sum / tot, base, smoothstep(0.55, 0.85, rough));
        }`);
      s.fragmentShader = swap(s.fragmentShader, '#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('vec3 iblRadiance = getIBLRadiance(', 'vec3 iblRadiance = mirrorRoad('));
    }
    if (!planar && sf.wet) {
      // Without the exact mirror image, puddles show the same rough one as the cars.
      if (core.preset.envReflections) useLiveReflections(s, look);
      else s.fragmentShader = swap(s.fragmentShader, '#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n radiance *= 0.3;');
    }
    atmo.haze(s);
  });
}

/** Painted concrete kerbs, streaked with rubber. */
export function kerbMaterial(core: RenderCore, sf: Surfaces, atmo: Atmosphere, wet: number): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 });
  return extend(core, m, 'kerb', (s) => {
    s.uniforms.tRd = { value: sf.asphalt.c };
    s.uniforms.uWet = { value: wet };
    s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n attribute vec3 kerb; varying vec3 vK; varying vec3 vW;');
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\n vK = kerb; vW = position;');
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>\n varying vec3 vK; varying vec3 vW; uniform sampler2D tRd; uniform float uWet; ${NOISE}`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      float st = fract(vK.y / 2.4), fw = max(fwidth(vK.y) / 2.4, 0.002);
      float red = smoothstep(0.5 - fw, 0.5 + fw, st) * (1.0 - smoothstep(1.0 - fw, 1.0, st));
      vec3 grit = texture2D(tRd, vW.xz / 1.7).rgb * 3.4;
      vec3 paint = mix(vec3(0.62, 0.61, 0.58), vec3(0.42, 0.028, 0.022), red);
      float worn = smoothstep(0.5, 0.75, vnoise(vW.xz * 3.0) * 0.6 + vnoise(vW.xz * 11.0) * 0.4 + (1.0 - vK.x) * 0.12);
      diffuseColor.rgb = mix(paint, vec3(0.2, 0.19, 0.18), worn * 0.75) * (0.55 + grit * 0.45);
      float rub = smoothstep(0.35, 0.8, vnoise(vec2(vK.y * 0.35, vK.x * 9.0))) * (1.0 - vK.x * 0.7);
      diffuseColor.rgb *= 1.0 - rub * 0.72;
      if (uWet > 0.5) diffuseColor.rgb *= 0.6;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.72 - rub * 0.2, 0.2, uWet);');
    atmo.haze(s);
  });
}

/** Galvanised steel of guard rails and lamp posts, or cast concrete. */
export function metalMaterial(core: RenderCore, atmo: Atmosphere, kind: 'steel' | 'concrete' | 'dark'): THREE.Material {
  const o = { steel: { color: '#a9adb0', roughness: 0.42, metalness: 0.85 }, concrete: { color: '#9a968e', roughness: 0.85, metalness: 0 }, dark: { color: '#22252a', roughness: 0.4, metalness: 0.6 } }[kind];
  const m = new THREE.MeshStandardMaterial({ ...o, side: kind === 'steel' ? THREE.DoubleSide : THREE.FrontSide });
  return extend(core, m, `metal-${kind}`, (s) => {
    s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n varying vec3 vW;');
    s.vertexShader = swap(s.vertexShader, '#include <project_vertex>', /* glsl */ `
      #include <project_vertex>
      vec4 wp0 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp0 = instanceMatrix * wp0;
      #endif
      vW = (modelMatrix * wp0).xyz;`);
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>\n varying vec3 vW; ${NOISE}`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', /* glsl */ `
      float blot = vnoise3(vW * vec3(1.3, 3.0, 1.3)) * 0.6 + vnoise3(vW * 9.0) * 0.4;
      float streak = vnoise(vec2((vW.x + vW.z) * 6.0, vW.y * 0.7));
      ${kind === 'steel' ? 'diffuseColor.rgb *= 0.72 + blot * 0.4; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.1, 0.05), smoothstep(0.68, 0.85, blot * 0.6 + streak * 0.4) * 0.6);'
      : kind === 'concrete' ? 'diffuseColor.rgb *= 0.62 + blot * 0.42 + streak * 0.14; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), smoothstep(0.62, 0.9, vnoise(vec2((vW.x + vW.z) * 0.35, vW.y * 7.0))) * 0.45);'
      : 'diffuseColor.rgb *= 0.8 + blot * 0.4;'}`);
    s.fragmentShader = swap(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + (blot - 0.5) * 0.3, 0.05, 1.0);');
    atmo.haze(s);
  });
}

/** Painted, slightly dirty things with a colour per vertex: stands, tyre walls, gates. */
export function propMaterial(core: RenderCore, atmo: Atmosphere): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
  return extend(core, m, 'prop', (s) => {
    s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\n varying vec3 vL;');
    s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\n vL = position;');
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', `#include <common>\n varying vec3 vL; ${NOISE}`);
    s.fragmentShader = swap(s.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.72 + 0.36 * vnoise3(vL * 1.7) + 0.12 * vnoise3(vL * 11.0);');
    atmo.haze(s);
  });
}

/** Tiling wave normals: a sum of many small wave trains. */
export function waveTexture(): THREE.DataTexture {
  const N = 256, d = new Uint8Array(N * N * 4);
  const waves = Array.from({ length: 46 }, (_, i) => {
    const k = 2 + Math.floor((i / 46) ** 1.6 * 26), a = i * 2.399 * 0.5 + (i % 3);
    return { x: Math.round(Math.cos(a) * k), y: Math.round(Math.sin(a) * k), p: i * 1.7, a: 1 / (k + 1.5) };
  });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0, h = 0;
    for (const w of waves) {
      const ph = ((x * w.x + y * w.y) / N) * Math.PI * 2 + w.p;
      dx += Math.cos(ph) * w.x * w.a; dy += Math.cos(ph) * w.y * w.a; h += Math.sin(ph) * w.a;
    }
    const i = (y * N + x) * 4, l = Math.hypot(dx * 0.05, dy * 0.05, 1);
    d[i] = 127.5 - (dx * 0.05 / l) * 127.5; d[i + 1] = 127.5 - (dy * 0.05 / l) * 127.5; d[i + 2] = 127.5 + h * 60; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** A sea of molten rock: dark plates of crust drifting apart over the glow. */
export function lavaMaterial(look: Look, atmo: Atmosphere, far?: Sink): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...atmo.uniforms, uTime: look.time, uAmb: { value: atmo.air.horizon.clone().lerp(atmo.air.zenith, 0.5) }, ...(far ? { uSinkCam: far.cam, uSinkR: far.radius } : {}) },
    vertexShader: /* glsl */ `
      attribute float depth; varying float vDepth; varying vec3 vW; ${far ? SINK : ''}
      void main() { vDepth = depth; vW = position; vec3 p = position; ${far ? 'p.y -= sink(position.xz);' : ''} gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying float vDepth; varying vec3 vW; uniform float uTime, aHaze; uniform vec3 uAmb, aZenith, aHorizon, aSun, aGlow; ${NOISE} ${MOLTEN}
      vec3 airC(vec3 d) { float h = max(d.y, 0.0), s = max(dot(d, aSun), 0.0); return mix(aZenith, aHorizon, exp(-h * 4.2) * 0.86 + 0.14) + aGlow * (pow(s, 4.0) * 0.3 + pow(s, 24.0) * 0.4); }
      /** Distance to the nearest crack between plates (Voronoi cells), and which plate. */
      vec3 plates(vec2 p) {
        vec2 n = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j)), o = vec2(h21(n + g), h21(n + g + 51.0));
          o = 0.5 + 0.38 * sin(uTime * 0.11 + 6.283 * o);
          float d = length(g + o - f);
          if (d < a) { b = a; a = d; id = h21(n + g + 17.0); } else b = min(b, d);
        }
        return vec3(b - a, id, a);
      }
      void main() {
        vec3 V = vW - cameraPosition; float dist = length(V); V /= dist;
        vec2 p = vW.xz + uTime * vec2(0.22, 0.13);
        vec2 warp = vec2(vnoise(p * 0.06), vnoise(p * 0.06 + 40.0)) * 9.0;
        vec3 big = plates((p + warp) * 0.085), small = plates((p + warp * 0.4) * 0.34 + 9.0);
        float heat = vnoise(p * 0.018 + uTime * 0.012) * 0.65 + vnoise(p * 0.07 - uTime * 0.02) * 0.35;
        float crack = 1.0 - smoothstep(0.0, 0.1 + heat * 0.2, big.x);
        crack = max(crack, (1.0 - smoothstep(0.0, 0.12, small.x)) * smoothstep(0.42, 0.7, heat) * 0.8);
        float open = smoothstep(0.62, 0.78, heat + (big.y - 0.5) * 0.12);
        float skin = vnoise(p * 1.6) * 0.6 + vnoise(p * 6.3) * 0.4;
        float t = max(crack * (0.55 + 0.45 * heat), open * (0.55 + 0.45 * skin));
        // Hotter where it washes against the shore.
        t = max(t, (1.0 - smoothstep(0.0, 1.4, vDepth)) * (0.45 + 0.4 * skin));
        vec3 crust = vec3(0.022, 0.018, 0.018) * (0.5 + skin) * (0.7 + big.y * 0.6);
        vec3 N = normalize(vec3((skin - 0.5) * 0.8, 1.0, (vnoise(p * 1.6 + 8.0) - 0.5) * 0.8));
        vec3 col = crust * (uAmb * 3.0) + uAmb * 0.12 * pow(1.0 - max(dot(-V, N), 0.0), 4.0) * (1.0 - t);
        col += molten(t * (0.86 + 0.14 * sin(uTime * 0.7 + big.y * 20.0))) * smoothstep(0.02, 0.3, t);
        float f = 1.0 - exp(-pow(dist * aHaze, 1.25));
        col = mix(col, airC(normalize(vec3(V.x, 0.012, V.z))) + vec3(0.12, 0.025, 0.0), f);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Sea: swell, ripples, sky reflection, sun glitter, clear shallows and foam. */
export function waterMaterial(look: Look, atmo: Atmosphere, def: MapDef, waves: THREE.Texture, far?: Sink): THREE.ShaderMaterial {
  const deep = new THREE.Color(def.colors.water).multiplyScalar(def.sky.night ? 0.05 : 0.13);
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: true,
    uniforms: {
      ...atmo.uniforms, uPano: { value: atmo.panorama }, uWave: { value: waves }, uTime: look.time,
      uDeep: { value: deep }, uShallow: { value: def.sky.night ? new THREE.Color(0.01, 0.03, 0.04) : new THREE.Color(0.05, 0.3, 0.29) },
      uSunC: { value: atmo.air.sunColor.clone().multiplyScalar(atmo.air.sunIntensity) }, uAmb: { value: atmo.air.horizon.clone().lerp(atmo.air.zenith, 0.5) },
      ...(far ? { uSinkCam: far.cam, uSinkR: far.radius } : {}),
    },
    vertexShader: /* glsl */ `
      attribute float depth; varying float vDepth; varying vec3 vW; uniform float uTime; ${far ? SINK : ''}
      void main() {
        vDepth = depth; vec3 p = position;
        float k = min(1.0, depth * 0.3);
        p.y += (sin(p.x * 0.09 + uTime * 0.8) + sin(p.z * 0.07 + p.x * 0.03 + uTime * 0.63)) * 0.09 * k;
        vW = p; ${far ? 'p.y -= sink(position.xz);' : ''} gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vDepth; varying vec3 vW; uniform sampler2D uWave; uniform float uTime, aHaze; uniform vec3 uDeep, uShallow, uSunC, uAmb;
      uniform vec3 aZenith, aHorizon, aSun, aGlow; ${NOISE} ${Atmosphere.SAMPLE}
      vec3 airC(vec3 d) { float h = max(d.y, 0.0), s = max(dot(d, aSun), 0.0); return mix(aZenith, aHorizon, exp(-h * 4.2) * 0.86 + 0.14) + aGlow * (pow(s, 4.0) * 0.3 + pow(s, 24.0) * 0.4); }
      void main() {
        vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
        vec2 p = vW.xz;
        vec3 a = texture2D(uWave, p * 0.021 + uTime * vec2(0.012, 0.007)).xyz, b = texture2D(uWave, p.yx * 0.067 - uTime * vec2(0.017, 0.022)).xyz, c = texture2D(uWave, p * 0.29 + uTime * vec2(-0.05, 0.04)).xyz;
        float calm = mix(1.0, 0.35, smoothstep(60.0, 700.0, dist));
        vec2 n2 = ((a.xy - 0.5) * 1.1 + (b.xy - 0.5) * 0.9 + (c.xy - 0.5) * 0.55 * (1.0 - smoothstep(20.0, 120.0, dist))) * calm;
        vec3 N = normalize(vec3(n2.x, 1.0, n2.y));
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 sky = skyAt(R);
        float dep = max(vDepth, 0.0);
        vec3 body = mix(uShallow, uDeep, 1.0 - exp(-dep * 0.32)) * (uAmb * 0.9 + uSunC * 0.16 * max(aSun.y, 0.0));
        body += uShallow * uSunC * 0.12 * pow(max(dot(-V, aSun) * 0.5 + 0.5, 0.0), 3.0) * max(0.0, a.z - 0.4);
        vec3 H = normalize(V + aSun); float nh = max(dot(N, H), 0.0);
        float rough = mix(0.006, 0.02, smoothstep(50.0, 600.0, dist));
        float D = rough / (3.14159 * pow(nh * nh * (rough - 1.0) + 1.0, 2.0));
        vec3 col = mix(body, sky, F) + uSunC * min(D * F * 0.25, 30.0);
        // Foam rolls in where it gets shallow.
        float wave = sin(dep * 3.2 + uTime * 0.9 + vnoise(p * 0.12) * 5.0) * 0.5 + 0.5;
        float lace = vnoise(p * 1.7 + uTime * 0.12) * 0.6 + vnoise(p * 5.3 - uTime * 0.2) * 0.4;
        float foam = smoothstep(0.5, 0.75, lace * (0.55 + wave * 0.6) + (1.0 - smoothstep(0.0, 1.3, dep)) * 0.32) * (1.0 - smoothstep(0.6, 2.4, dep));
        col = mix(col, (uAmb + uSunC * 0.28) * 0.9, foam * 0.85);
        float alpha = saturate(max(1.0 - exp(-dep * 1.5), foam) * smoothstep(0.0, 0.12, dep) + F * 0.4);
        float f = 1.0 - exp(-pow(dist * aHaze, 1.25));
        col = mix(col, airC(normalize(vec3(-V.x, 0.012, -V.z))), f);
        gl_FragColor = vec4(col, max(alpha, f));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`.replace('void main', '#ifndef saturate\n#define saturate(a) clamp(a,0.0,1.0)\n#endif\n      void main'),
  });
}
