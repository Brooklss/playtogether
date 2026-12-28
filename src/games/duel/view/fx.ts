/**
 * Power effects: everything that glows, breaks, smokes or flies. Built on three
 * sprite pools (glow, smoke, floor decals), a few instanced solid shapes (rock
 * chunks, boulders, spikes, daggers, rockets, drone tiles) and one ribbon
 * shader for beams and tethers. All sizes are fixed at the start; a frame only
 * writes into existing buffers.
 *
 * Per frame: begin(dt) → events, projectiles(), arena sprites → end().
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderCore } from '../../../platform/render/renderCore';
import { ROSTER as FIGHTERS, moveKey } from '../config/fighters';
import { MOVES } from '../sim/moves';
import type { DuelState, Projectile, ProjectileKind } from '../sim/types';
import type { AnchorName } from './anchors';
import type { FinaleFx, FinaleKey } from './finaleplan';
import { Arcs, StormCell } from './lightning';
import { Bin } from './bin';
import * as powers from './powers';
import { LOOKS, type Matter, type PowerKey } from './powers';
import { CELL, SpriteSheet, Sprites, rng, type Style } from './sprites';
import { FX_LIGHTS, REFLECT, type StageUniforms } from './stagekit';

export type AnchorFn = (who: number, name: AnchorName, out: THREE.Vector3) => THREE.Vector3;

const UP = Math.PI / 2, DOWN = -Math.PI / 2;

// ---------------------------------------------------------------- particle styles

const S = {
  streakHeavy: { cell: CELL.streak, size: 0.026, life: 0.32, speed: 17, spread: 1.15, grav: -8, drag: 3.6, streak: 0.03, hot: 5, vz: 2, jitter: 0.08 },
  streakLight: { cell: CELL.streak, size: 0.022, life: 0.22, speed: 10, spread: 1.0, grav: -6, drag: 3, streak: 0.032, hot: 4.5, vz: 1, jitter: 0.05 },
  streakBlock: { cell: CELL.streak, size: 0.02, life: 0.26, speed: 9, spread: 2.0, grav: -9, drag: 2.5, streak: 0.032, hot: 4.5, vz: 1, jitter: 0.1 },
  shower: { cell: CELL.streak, size: 0.02, life: 0.75, speed: 8, spread: 2.6, up: 2, grav: -15, drag: 0.7, streak: 0.028, hot: 7, vz: 2, jitter: 0.1, floor: true },
  star: { cell: CELL.star, size: 1, grow: 1.35, life: 0.14, exact: true, hot: 1.6, fade: 0.7, alpha: 0.5 },
  flash: { cell: CELL.dot, size: 1, grow: 1.5, life: 0.13, exact: true, hot: 1.6, alpha: 0.42 },
  ring: { cell: CELL.ring, size: 0.45, grow: 4.5, life: 0.26, exact: true, hot: 0.8, fade: 1.4, alpha: 0.35 },
  bigRing: { cell: CELL.ring, size: 0.8, grow: 6, life: 0.36, exact: true, hot: 0.7, alpha: 0.3, fade: 1.8 },
  floorRing: { cell: CELL.ring, size: 1, grow: 6, life: 0.45, exact: true, hot: 0.9, flat: true, fade: 1.2, alpha: 0.4 },
  shield: { cell: CELL.shield, size: 0.6, grow: 1.2, life: 0.24, exact: true, hot: 2.2, fade: 0.8 },
  flare: { cell: CELL.flare, size: 1.5, grow: 0.7, life: 0.2, exact: true, hot: 1.8, alpha: 0.6 },
  mote: { cell: CELL.dot, size: 0.05, grow: 0.3, life: 0.6, speed: 3, drag: 2, hot: 4, vz: 1.5, jitter: 0.15 },
  rise: { cell: CELL.dot, size: 0.045, grow: 0.3, life: 0.9, speed: 1.2, up: 3.2, drag: 0.8, hot: 4, vz: 0.8, jitter: 0.5 },
  dust: { cell: CELL.smoke, size: 0.5, grow: 3.0, life: 0.75, speed: 2.4, spread: 2.6, up: 0.45, drag: 3.2, alpha: 0.26, spin: 1.2, jitter: 0.12, vz: 1.0, fade: 0.9 },
  dustBig: { cell: CELL.smoke, size: 0.95, grow: 3.0, life: 1.25, speed: 5, spread: 2.9, up: 0.7, drag: 3.4, alpha: 0.32, spin: 1, jitter: 0.25, vz: 2, fade: 0.8 },
  trailDust: { cell: CELL.smoke, size: 0.55, grow: 2.2, life: 0.8, speed: 0.4, up: 0.8, drag: 1.5, alpha: 0.24, spin: 1.5, jitter: 0.25 },
  fire: { cell: CELL.fire, size: 0.9, grow: 1.7, life: 0.38, speed: 3.2, up: 1.2, drag: 3, alpha: 0.9, spin: 3, jitter: 0.25, hot: 3, vz: 1 },
  black: { cell: CELL.smoke, size: 0.9, grow: 2.9, life: 1.35, speed: 1.6, up: 1.7, drag: 1.3, alpha: 0.5, spin: 1, jitter: 0.3, vz: 0.8 },
  rocketSmoke: { cell: CELL.smoke, size: 0.24, grow: 3.0, life: 0.75, speed: 0.3, drag: 1, alpha: 0.4, spin: 1, jitter: 0.04 },
  exhaust: { cell: CELL.dot, size: 0.13, grow: 0.3, life: 0.3, speed: 3.5, spread: 0.6, hot: 3, jitter: 0.07, drag: 1 },
  spit: { cell: CELL.streak, size: 0.018, life: 0.4, speed: 8, spread: 2.4, grav: -14, drag: 0.8, streak: 0.032, hot: 7, vz: 2, jitter: 0.05, floor: true },
  crack: { cell: CELL.crack, size: 1, life: 6, exact: true, flat: true, alpha: 0.8, fade: 0.35 },
  hotCrack: { cell: CELL.crack, size: 1, grow: 1, life: 1.1, exact: true, flat: true, hot: 0.8, fade: 1.6, alpha: 0.22 },
  scorch: { cell: CELL.scorch, size: 1, life: 5, exact: true, flat: true, alpha: 0.75, fade: 0.4 },
  scorchHot: { cell: CELL.dot, size: 0.5, life: 0.9, exact: true, flat: true, hot: 1.5, fade: 1.4 },
  // Close combat. `aim` turns them along the blow.
  burst: { cell: CELL.burst, size: 1.1, grow: 1.6, life: 0.15, exact: true, hot: 2.4, aim: 0.7, fade: 0.7 },
  glint: { cell: CELL.glint, size: 0.8, grow: 0.55, life: 0.12, exact: true, hot: 2.2, aim: 1, fade: 0.5 },
  /** Dust beaten out of cloth, and sweat and water that catch the light. */
  cloth: { cell: CELL.smoke, size: 0.22, grow: 3.4, life: 0.55, speed: 2.6, spread: 1.3, up: 0.3, drag: 4, alpha: 0.3, spin: 1.5, jitter: 0.08, vz: 0.6, fade: 0.9 },
  spray: { cell: CELL.dot, size: 0.026, life: 0.42, speed: 5.5, spread: 1.5, up: 0.8, grav: -11, drag: 1.6, hot: 0.9, vz: 1.4, jitter: 0.06, floor: true },
  /** A shock ring seen from the side: narrow along the blow, tall across it. */
  shock: { cell: CELL.ring, size: 0.16, grow: 4.6, life: 0.2, exact: true, hot: 0.7, aim: 2.7, fade: 1.3, alpha: 0.35 },
  rim: { cell: CELL.rim, size: 0.55, grow: 4.2, life: 0.3, exact: true, hot: 0.8, fade: 1.3, alpha: 0.35 },
  jabStreak: { cell: CELL.streak, size: 0.02, life: 0.17, speed: 11, spread: 0.7, grav: -3, drag: 4, streak: 0.032, hot: 5, vz: 0.6, jitter: 0.04 },
  metal: { cell: CELL.streak, size: 0.018, life: 0.5, speed: 13, spread: 0.95, up: 1, grav: -13, drag: 1.4, streak: 0.034, hot: 8, vz: 2, jitter: 0.04, floor: true },
  shard: { cell: CELL.shard, size: 0.11, grow: 0.6, life: 0.62, speed: 6.5, spread: 1.9, up: 1.6, grav: -11, drag: 1.2, spin: 11, jitter: 0.42, hot: 0.9, vz: 2.4, fade: 0.6, floor: true, alpha: 0.7 },
  rain: { cell: CELL.streak, size: 0.026, life: 0.42, speed: 17, spread: 0.05, drag: 0, streak: 0.04, alpha: 0.6, hot: 1.3, fade: 0.4 },
  splash: { cell: CELL.ring, size: 0.1, grow: 3.2, life: 0.22, exact: true, flat: true, alpha: 0.35, hot: 1.1 },
  skid: { cell: CELL.smoke, size: 0.6, grow: 2.8, life: 0.8, speed: 6.5, spread: 0.35, up: 0.3, drag: 3.6, alpha: 0.26, spin: 1.2, jitter: 0.12, vz: 1.4, fade: 0.9 },
} satisfies Record<string, Style>;

/** What kind of blow landed; add them up. */
export const HIT = { heavy: 1, blocked: 2, big: 4, ender: 8, counter: 16, low: 32, /** What was struck, if not cloth and leather: steel, or stone. */ steel: 64, stone: 128 } as const;

// ---------------------------------------------------------------- shapes

function merge(list: THREE.BufferGeometry[], colours?: number[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], mask: number[] = [];
  list.forEach((g0, k) => {
    const g = g0.index ? g0.toNonIndexed() : g0, P = g.getAttribute('position');
    g.computeVertexNormals();
    const N = g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); mask.push(colours?.[k] ?? 0); }
    g.dispose(); g0.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('mask', new THREE.Float32BufferAttribute(mask, 1));
  return out;
}

/** A lumpy rock: a sphere pushed in and out by a few random planes, so it has real facets. */
function rock(detail: number, seed: number, rough = 0.32, jag = 0.12, squash = new THREE.Vector3(1, 1, 1)): THREE.BufferGeometry {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(1, detail), P = g.getAttribute('position'), v = new THREE.Vector3();
  const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.62 + r() * rough }));
  const h = (a: number) => { const s = Math.sin(a) * 43758.5; return s - Math.floor(s); };
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const q = Math.round(v.x * 50) * 1.7 + Math.round(v.y * 50) * 3.1 + Math.round(v.z * 50) * 5.3 + seed; v.x += (h(q) - 0.5) * jag; v.y += (h(q + 9) - 0.5) * jag; v.z += (h(q + 17) - 0.5) * jag; v.multiply(squash); for (const c of cuts) { const k = v.dot(c.n); if (k > c.d) v.addScaledVector(c.n, c.d - k); } P.setXYZ(i, v.x, v.y, v.z); }
  return weathered(merge([g]));
}
/** Corners take the mean of the faces round them, mostly. */
function weathered(out: THREE.BufferGeometry): THREE.BufferGeometry {
  const v = new THREE.Vector3();
  const Q = out.getAttribute('position'), M = out.getAttribute('normal'), sum = new Map<string, THREE.Vector3>(), key = (i: number) => `${Math.round(Q.getX(i) * 200)},${Math.round(Q.getY(i) * 200)},${Math.round(Q.getZ(i) * 200)}`;
  for (let i = 0; i < Q.count; i++) { const k = key(i), t = sum.get(k) ?? new THREE.Vector3(); sum.set(k, t.add(v.fromBufferAttribute(M, i))); }
  for (let i = 0; i < Q.count; i++) { const t = sum.get(key(i))!; v.fromBufferAttribute(M, i).lerp(t.clone().normalize(), 0.7).normalize(); M.setXYZ(i, v.x, v.y, v.z); }
  return out;
}

function spikeGeo(): THREE.BufferGeometry {
  const r = rng(14), list: THREE.BufferGeometry[] = [];
  const shard = (x: number, z: number, R: number, h: number, lean: number, turn: number) => {
    const g = new THREE.CylinderGeometry(0.015, R, h, 6, 4), P = g.getAttribute('position');
    for (let i = 0; i < P.count; i++) { const y = P.getY(i) / h + 0.5, a = Math.round(Math.atan2(P.getZ(i), P.getX(i)) * 3), j = Math.sin(a * 12.9 + Math.round(y * 4) * 7.7) * 0.16 * (1 - y) + 1; P.setX(i, P.getX(i) * j); P.setZ(i, P.getZ(i) * j); }
    list.push(g.translate(0, h / 2, 0).rotateZ(lean).rotateY(turn).translate(x, 0, z));
  };
  shard(0, 0, 0.3, 1, 0.05, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + r(); shard(Math.cos(a) * 0.2, Math.sin(a) * 0.16, 0.13 + r() * 0.07, 0.3 + r() * 0.38, -0.25 - r() * 0.3, -a); }
  return merge(list);
}

/** A crystal standing on the floor: a six-sided stem, wider towards its point. */
const prismGeo = (R: number, h: number, sides = 6) => { const g = [new THREE.CylinderGeometry(R, R * 0.62, h * 0.72, sides, 1).translate(0, h * 0.36, 0), new THREE.ConeGeometry(R, h * 0.28, sides, 1).translate(0, h * 0.86, 0)].map((q) => q.toNonIndexed()); const out = mergeGeometries(g)!; for (const q of g) q.dispose(); return out; };
/** Raze: a handful of crystals out of one root; round a middle (falling), or up from the floor. */
function crystalGeo(ball: boolean): THREE.BufferGeometry {
  const r = rng(ball ? 31 : 23), list: THREE.BufferGeometry[] = [], m: number[] = [], v = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  if (!ball) {
    list.push(prismGeo(0.17, 1).rotateZ(0.04)); m.push(0.14);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + r() * 0.7; list.push(prismGeo(0.075 + r() * 0.05, 0.36 + r() * 0.42).rotateZ(-0.22 - r() * 0.42).rotateY(-a).translate(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.11)); m.push(0.06 + r() * 0.24); }
  } else for (let i = 0; i < 15; i++) { const y = 1 - (2 * (i + 0.5)) / 15, k = Math.sqrt(1 - y * y), a = i * 2.39996; v.set(Math.cos(a) * k, y, Math.sin(a) * k); list.push(prismGeo(0.2 + r() * 0.12, 0.85 + r() * 0.38).applyQuaternion(q.setFromUnitVectors(up, v))); m.push(0.03 + r() * 0.2); }
  return merge(list, m);
}
/** Kiln: a curved piece of a great pot, its lower edge down and its upper one broken off. */
function potGeo(R: number, h: number, arc: number, thick: number, seed: number): THREE.BufferGeometry {
  const r = rng(seed), n = 7, top = Array.from({ length: n + 1 }, () => 0.55 + r() * 0.45), g = new THREE.BoxGeometry(1, 1, thick, n, 3, 1), P = g.getAttribute('position');
  for (let i = 0; i < P.count; i++) { const u = P.getX(i) + 0.5, y = P.getY(i) + 0.5, a = (u - 0.5) * arc, b = R * (1 + 0.22 * Math.sin(y * 2.6)) + P.getZ(i); P.setXYZ(i, Math.sin(a) * b, y * h * top[Math.round(u * n)], (Math.cos(a) - 1) * b); }
  return g;
}
function sherdSpikeGeo(): THREE.BufferGeometry {
  const r = rng(52), list = [potGeo(0.3, 1.04, 1.5, 0.05, 4).translate(0, 0, 0.12)];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + r() * 0.5; list.push(potGeo(0.2 + r() * 0.1, 0.4 + r() * 0.42, 1.2, 0.05, i + 9).rotateX(0.18 + r() * 0.3).rotateY(a).translate(Math.sin(a) * 0.2, 0, Math.cos(a) * 0.15)); }
  return merge(list);
}
/** …and the pot before it breaks. */
function urnGeo(): THREE.BufferGeometry {
  const line = [[0.02, -1], [0.4, -1], [0.46, -0.9], [0.78, -0.42], [0.98, 0.06], [0.93, 0.4], [0.62, 0.68], [0.46, 0.78], [0.45, 0.88], [0.6, 1], [0.52, 1], [0.38, 0.86], [0.02, 0.7]].map(([x, y]) => new THREE.Vector2(x, y));
  return weathered(merge([new THREE.LatheGeometry(line, 24), new THREE.TorusGeometry(0.17, 0.05, 5, 9).translate(0.72, 0.68, 0), new THREE.TorusGeometry(0.17, 0.05, 5, 9).translate(-0.72, 0.68, 0), new THREE.CylinderGeometry(0.4, 0.4, 0.02, 14).translate(0, 0.87, 0)], [0, 0, 0, 1.5]));
}

/** Pointing along +x. mask 1 = the glowing edge. */
function daggerGeo(): THREE.BufferGeometry {
  const blade = new THREE.ConeGeometry(0.065, 0.42, 4).scale(1, 1, 0.3).rotateZ(DOWN).translate(0.24, 0, 0);
  const edge = new THREE.ConeGeometry(0.095, 0.5, 4).scale(1, 1, 0.12).rotateZ(DOWN).translate(0.24, 0, 0);
  return merge([blade, edge, new THREE.BoxGeometry(0.04, 0.2, 0.05), new THREE.CylinderGeometry(0.022, 0.026, 0.2, 6).rotateZ(UP).translate(-0.11, 0, 0), new THREE.SphereGeometry(0.035, 6, 5).translate(-0.22, 0, 0)], [0.25, 1, 0, 0, 0.6]);
}
function rocketGeo(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.075, 0.075, 0.36, 10).rotateZ(DOWN), new THREE.ConeGeometry(0.075, 0.17, 10).rotateZ(DOWN).translate(0.265, 0, 0), new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10).rotateZ(DOWN).translate(0.1, 0, 0), new THREE.CylinderGeometry(0.075, 0.05, 0.06, 10).rotateZ(UP).translate(-0.2, 0, 0)], m = [0, 0.7, 1, 0.2];
  for (let i = 0; i < 4; i++) { list.push(new THREE.BoxGeometry(0.14, 0.13, 0.014).translate(-0.13, 0.11, 0).rotateX(i * UP + 0.4)); m.push(0.25); }
  return merge(list, m);
}
/** A drone tile: a dark hexagonal plate with a glowing rim, four little rotors and a lens. Faces +z. */
function tileGeo(): THREE.BufferGeometry {
  const hex = (R: number, h: number, z: number) => new THREE.CylinderGeometry(R, R, h, 6).rotateX(UP).translate(0, 0, z);
  return merge([hex(1, 0.16, -0.03), hex(0.84, 0.2, 0), new THREE.TorusGeometry(0.44, 0.05, 3, 6).translate(0, 0, 0.12), new THREE.SphereGeometry(0.2, 6, 4).translate(0, 0, 0.1),
    ...[0, 1, 2].map((i) => new THREE.BoxGeometry(0.3, 0.07, 0.05).translate(0.62, 0, 0.12).rotateZ(i * 2.094 + 0.52))], [1, 0, 0.55, 1.3, 0.35, 0.35, 0.35]);
}
/** The tether's tip: three hooked prongs of light around a hexagon. Points along +x. */
function hookGeo(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.09, 0.06, 0.1, 6).rotateZ(DOWN)];
  for (let i = 0; i < 3; i++) { const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(0.17, 0.24, 0), new THREE.Vector3(0.27, 0.05, 0)); list.push(new THREE.TubeGeometry(c, 6, 0.022, 4).rotateX(i * 2.094)); }
  return merge(list, [0.6, 1, 1, 1]);
}

/** Instanced solids lit by a simple built-in light, so they sit in the dark stages; `mask` parts glow in the owner's colour. */
class Solids {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private c = new THREE.Color();
  constructor(bin: Bin, u: StageUniforms, geo: THREE.BufferGeometry, readonly cap: number, body: string, glow: number, seams = 0) {
    const mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uBody: { value: new THREE.Color(body) }, uGlow: { value: glow } },
      vertexShader: `attribute float mask; varying vec3 vN, vP, vC; varying float vM; varying vec3 vW;
        void main() { vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; vP = position; vM = mask; vC = instanceColor; vN = normalize(mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uBody; uniform float uGlow, uMain; ${REFLECT} uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; varying vec3 vN, vP, vC, vW; varying float vM;
        void main() {
          vec2 sq = vP.xy + vP.z * vec2(0.6, 0.8); vec4 t4 = texture2D(uNoise, sq * 0.4); float t = t4.r; vec3 N = normalize(vN + (vec3(texture2D(uNoise, sq * 1.3).r, texture2D(uNoise, sq.yx * 1.3 + 0.3).r, t) - 0.5) * 1.1);
          vec3 V = normalize(cameraPosition - vW), l = vec3(0.10) + mirrorOf(N, 1.0) + vec3(1.0, 0.95, 0.87) * max(0.0, dot(N, normalize(vec3(-0.35, 0.8, 0.5)))) * 0.95 * uMain; vec3 sh = mirrorOf(reflect(-V, N), 0.35) * (0.06 + 0.5 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0));
          for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 d = uFxPos[i].xyz - vW; l += uFxCol[i] * max(0.0, dot(N, normalize(d))) * 0.8 / (dot(d, d) + 0.8); }
          vec3 c = uBody * l * (0.3 + 1.2 * t) + sh;
          c = mix(c, vC * uGlow, min(1.0, vM) * 0.8) + vC * uGlow * max(0.0, vM - 1.0);
          ${seams ? 'vec2 w = vP.xy * 0.33 + vP.z * 0.21; float s = abs(texture2D(uNoise, w * 0.5 + t * 0.01).r - 0.585); c += vC * smoothstep(' + seams.toFixed(3) + ', 0.0, s) * uGlow * smoothstep(1.1, 0.0, vP.y);' : ''}
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.InstancedMesh(bin.add(geo), mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.set('#fff'));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  put(m: THREE.Matrix4, col: THREE.Color, k = 1) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n++, this.c.copy(col).multiplyScalar(k));
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
    this.n = 0;
  }
}

// ---------------------------------------------------------------- ribbons (beam, tether)

/** A straight band of light between two points, painted by a shader. style 0 = beam, 1 = tether. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(bin: Bin, u: StageUniforms, geo: THREE.BufferGeometry, col: THREE.Color) {
    this.mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uC: { value: col.clone() }, uL: { value: 1 }, uW: { value: 0.5 }, uA: { value: 1 }, uStyle: { value: 0 }, uShake: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'uniform float uL, uW; varying vec2 vQ; void main() { vQ = vec2(mix(-uW, uL + uW, position.x + 0.5), position.y * 2.0 * uW); gl_Position = projectionMatrix * modelViewMatrix * vec4(vQ, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC; uniform float uL, uW, uA, uStyle, uShake, uTime; varying vec2 vQ;
        void main() {
          vec2 q = vQ; vec3 c;
          float along = max(0.0, max(-q.x, q.x - uL));
          if (uStyle < 0.5) {
            float n = texture2D(uNoise, vec2(q.x * 0.22 - uTime * 5.0, q.y * 0.45)).r, m = texture2D(uNoise, vec2(q.x * 0.55 - uTime * 8.5, q.y * 0.9 + 0.37)).r;
            float open = 0.24 + 0.76 * smoothstep(0.0, 1.1, q.x), r = length(vec2(along, q.y / open)) / uW;
            float fl = 0.9 + 0.1 * sin(uTime * 83.0) * sin(uTime * 37.0);
            r += (n - 0.5) * 0.16 * smoothstep(0.05, 0.4, r);
            float core = smoothstep(0.17, 0.05, r + (m - 0.5) * 0.05), sheath = smoothstep(0.4, 0.2, r) * (0.35 + 1.0 * m), glow = exp(-r * r * 6.5) * (1.0 - smoothstep(0.7, 1.0, r));
            float wisps = smoothstep(0.62, 0.8, m + n * 0.35) * smoothstep(0.7, 0.3, r);
            c = (vec3(1.0, 0.93, 0.8) * core * 5.0 + uC * uC * sheath * 1.5 + uC * uC * glow * 0.45 + uC * uC * wisps * 1.0) * fl;
          } else {
            q.y -= sin(q.x * 5.0 - uTime * 60.0) * uShake * smoothstep(0.0, 0.5, q.x) * smoothstep(uL, uL - 0.5, q.x);
            float r = length(vec2(along, q.y)) / uW, k = fract(q.x * 2.6 + uTime * 7.0), hx = fract(q.x * 6.0 + uTime * 2.0) - 0.5;
            float w = 0.075 + 0.03 * smoothstep(0.3, 0.0, abs(k - 0.5));
            float line = smoothstep(w, w * 0.4, r), braid = smoothstep(0.05, 0.02, abs(abs(q.y / uW) - 0.17 * (0.6 + 0.4 * cos(hx * 6.283)))), pulse = exp(-pow((k - 0.5) * 7.0, 2.0)) * smoothstep(0.3, 0.05, r);
            c = vec3(1.0, 0.92, 0.98) * line * 3.6 + uC * (braid * 2.6 + pulse * 3.5 + exp(-r * r * 9.0) * 0.55 * (1.0 - smoothstep(0.8, 1.0, r)));
          }
          gl_FragColor = vec4(c * uA, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }
  set(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, alpha: number, style: number, shake = 0) {
    const u = this.mat.uniforms, L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 0.02 || alpha < 0.01) return;
    u.uL.value = L; u.uW.value = width; u.uA.value = alpha; u.uStyle.value = style; u.uShake.value = shake;
    this.mesh.position.set(x0, y0, (z0 + z1) / 2);
    this.mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    this.mesh.visible = true;
  }
}

// ---------------------------------------------------------------- swing trails

/** How each hero's swing hangs in the air, by `trail` in powers.ts. u: 0 at the limb now, 1 where it was; v: 0 inner edge, 1 the tip's own path. Gives how much of the glow (x), of the second colour (y) and of white (z). */
const TRAILS = `
  float h1(float n) { return fract(sin(n * 91.7) * 43758.5); }
  float line(float v, float at, float w) { return exp(-pow((v - at) / w, 2.0)); }
  vec3 look(float s, float u, float v) {
    if (s < 0.5) { float g = step(0.42 + u * 0.4, h1(floor(u * 26.0) + floor(v * 6.0) * 7.3)); return vec3(g * v * 1.6, g * v * v * 0.8, 0.0); }                  // grit
    if (s < 1.5) return vec3(line(v, 0.93, 0.05) + 0.8 * line(v, 0.7 - u * 0.12, 0.035), line(v, 0.45 - u * 0.2, 0.03) * 0.9, line(v, 0.95, 0.025) * 0.6);          // three breaths of wind
    if (s < 2.5) return vec3(v * v * 1.3, v * u * 1.1, 0.5 * v * v * v);                                                                                               // a broad glow, rosier as it cools
    if (s < 3.5) { float k = step(0.3, fract(u * 7.0)); return vec3(line(v, 0.95, 0.03) * 1.6 * k, (line(v, 0.6, 0.03) * 1.5 + 0.25 * v) * (1.0 - k), 0.5 * k * line(v, 0.95, 0.03)); } // there, not there
    if (s < 4.5) { vec2 q = vec2(u * 15.0, v * 3.0); q.x += 0.5 * mod(floor(q.y), 2.0); vec2 e = abs(fract(q) - 0.5); float d = max(e.x, e.y), on = step(0.3 + u * 0.5, h1(floor(q.x) + floor(q.y) * 5.1)); return vec3(smoothstep(0.34, 0.42, d) * v * 1.4, on * 0.7 * v, 0.0); } // tiles
    if (s < 5.5) { float d = abs(fract(u * 7.0) - 0.5) + abs(v - 0.72) * 1.7; return vec3(smoothstep(0.5, 0.3, d) * 1.5, 0.35 * v + smoothstep(0.25, 0.1, d) * 0.6, smoothstep(0.22, 0.05, d) * 0.8); } // shock diamonds
    if (s < 6.5) { float q = u * 16.0, k = floor(q), o = 0.78 + (mix(h1(k), h1(k + 1.0), fract(q)) - 0.5) * 0.5; return vec3(line(v, o, 0.1) * 1.3, line(v, 0.97, 0.03) * 0.6, line(v, o, 0.035) * 1.5); } // a stray arc
    if (s < 7.5) { float w = 0.045 * sin(u * 70.0); return vec3(line(v, 0.93 + w, 0.025) * 1.8, line(v, 0.93 - w, 0.025) * 1.5, 0.0); }                              // two strands, laid together
    if (s < 8.5) return vec3(0.35 * v * v * (0.6 + 0.4 * cos(u * 44.0)), v * v * v * (0.55 + 0.45 * cos(u * 44.0)), 0.0);                                             // ripples of air
    if (s < 9.5) return vec3(line(v, 0.78, 0.03) * 2.0, line(v, 0.95, 0.03) * 2.0, line(v, 0.95, 0.015) * 0.5);                                                       // two clean lines
    if (s < 10.5) { float q = u * 9.0, k = floor(q), e = fract(q), up = step(e, v); return vec3(v * (0.3 + 1.3 * h1(k * 2.0 + up)), 0.0, line(e, v, 0.06) * v * 0.7); } // facets
    float x = v + 0.09 * sin(u * 19.0); return vec3(x * x * 1.1, line(x, 0.7, 0.07) * 0.8 + line(x, 0.95, 0.05), 0.0);                                                // heat that wavers
  }`;

/** A ribbon between two moving points (hand and blade tip, knee and toe) over the last frames. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private n = 14;
  private pts = new Float32Array(this.n * 6);
  private on = new Float32Array(this.n);
  private wide = new Float32Array(this.n);
  private pos = new THREE.BufferAttribute(new Float32Array(this.n * 6), 3);
  /** Strength of each sample, on both edges. */
  private power = new THREE.BufferAttribute(new Float32Array(this.n * 2), 1);
  private live = false;

  constructor(bin: Bin, color: THREE.Color, key: PowerKey = 'helia') {
    const n = this.n, geo = bin.add(new THREE.BufferGeometry()), uv = new Float32Array(n * 4);
    this.pos.setUsage(THREE.DynamicDrawUsage); this.power.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) uv.set([i / (n - 1), 0, i / (n - 1), 1], i * 4);
    geo.setAttribute('position', this.pos); geo.setAttribute('aK', this.power); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { uC: { value: color }, uC2: { value: new THREE.Color(LOOKS[key].second) }, uS: { value: LOOKS[key].trail } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aK; varying float vK; varying vec2 vQ; void main() { vK = aK; vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uC, uC2; uniform float uS; varying float vK; varying vec2 vQ;
        ${TRAILS}
        void main() {
          vec3 k = look(uS, vQ.x, vQ.y);
          gl_FragColor = vec4((uC * k.x * 0.11 + uC2 * k.y * 0.09 + vec3(k.z * 0.08 + vK * vQ.y * 0.02)) * vK, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }

  /** Push this frame's ends. `strength` 0 lets the trail fade out; `width` is how much of the limb it covers, from the tip. */
  push(base: THREE.Vector3, tip: THREE.Vector3, strength: number, width = 1) {
    const n = this.n, p = this.pts;
    if (!this.live && strength <= 0) return;
    p.copyWithin(6, 0, (n - 1) * 6); this.on.copyWithin(1, 0, n - 1); this.wide.copyWithin(1, 0, n - 1);
    p[0] = base.x; p[1] = base.y; p[2] = base.z + 0.05; p[3] = tip.x; p[4] = tip.y; p[5] = tip.z + 0.05;
    this.on[0] = strength; this.wide[0] = width;
    // Start collapsed at the current position rather than from old samples.
    if (!this.live) for (let i = 1; i < n; i++) { p.copyWithin(i * 6, 0, 6); this.on[i] = 0; }
    let any = false;
    const pa = this.pos.array as Float32Array, ka = this.power.array as Float32Array;
    pa.set(p);
    for (let i = 0; i < n; i++) {
      const q = 1 - i / (n - 1), k = this.on[i] * q * q;
      // Tapers to a point: the inner edge closes in on the tip's path with age.
      const cut = 1 - this.wide[i] * Math.sqrt(q), j = i * 6;
      pa[j] += (p[j + 3] - p[j]) * cut; pa[j + 1] += (p[j + 4] - p[j + 1]) * cut; pa[j + 2] += (p[j + 5] - p[j + 2]) * cut;
      if (this.on[i] > 0) any = true;
      ka[i * 2] = ka[i * 2 + 1] = k;
    }
    this.live = any; this.mesh.visible = any;
    this.pos.needsUpdate = true; this.power.needsUpdate = true;
  }
  clear() { this.on.fill(0); this.live = false; this.mesh.visible = false; }
}

// ---------------------------------------------------------------- the lot

/** What we remember about a projectile between frames. Slots are reused. */
interface Slot { id: number; kind: ProjectileKind; owner: number; x: number; y: number; vx: number; vy: number; size: number; age: number; seen: boolean; grav: number; done: boolean; seed: number; /** Made by a Crown Art. */ big: boolean }
interface Glow { x: number; y: number; z: number; r: number; k: number; life: number; max: number; c: THREE.Color }
interface Chunk { life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; s: number; rx: number; ry: number; w: number; c: THREE.Color; of: Matter }

/** An arc that lasts a moment: jumps about while it does, brightest at the start. `again` = when its second stroke comes (0 = never). */
interface Zap { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; w: number; jag: number; forks: number; seed: number; age: number; life: number; again: number; k: number; c: THREE.Color }

const TILES = 46;

export class Fx {
  readonly glow: Sprites;
  readonly soft: Sprites;
  readonly decals: Sprites;
  readonly group = new THREE.Group();
  /** The strongest effect light this frame, for the one real lamp that lights the heroes. */
  readonly best = { x: 0, y: 0, z: 0, k: 0, c: new THREE.Color() };
  private bin = new Bin();
  readonly low: boolean;
  readonly many: number;
  readonly calm: boolean;
  /** The second colour of each side's power, and the colour of what breaks off it. */
  readonly second: [THREE.Color, THREE.Color]; private body: [THREE.Color, THREE.Color];
  private slots: Slot[] = [];
  private lights: Glow[] = [];
  private chunks: Chunk[] = [];
  private nextChunk = 0;
  private rocks: Solids; private boulders: Solids; private spikes: Solids;
  /** Only made when somebody in this match throws them: pieces, falling lump, what comes out of the floor. */
  private odd: Partial<Record<Matter, { bits: Solids; ball: Solids; spike: Solids }>> = {};
  private knives: Solids; private rockets: Solids; private tiles: Solids; private hooks: Solids;
  private solids: Solids[];
  private ribbons: Ribbon[] = [];
  private beamT = [0, 0]; private beam = [new Float32Array(5), new Float32Array(5)];
  private seeds = new Float32Array(TILES * 4);
  // Crown Art backdrop and the white K.O. flash.
  private back: THREE.Mesh; private backU: Record<string, THREE.IUniform>; private backK = 0; private crownT = 0; private crownWho = 0;
  private white: THREE.Mesh; private whiteK = 0;
  /** A heavy blow makes the lamps dip for a frame or two: how far, set by the stage each frame. */
  dip = 0;
  time = 0;
  // Lightning, and the storm that sends it: who called it, and until when (seconds) it still gathers.
  private arcs: Arcs; private zaps: Zap[] = []; readonly cell: StormCell; private cellT = 0; private cellWho = 0;
  // scratch
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); readonly a = new THREE.Vector3(); readonly b = new THREE.Vector3(); private c = new THREE.Color();
  readonly W = new THREE.Color(1, 1, 1); readonly dark = new THREE.Color('#0a080a'); readonly stone = new THREE.Color('#57524b'); readonly metal = new THREE.Color('#3a4048'); private readonly smoke = new THREE.Color('#2a2628'); private readonly guard = new THREE.Color('#8fdcff'); readonly flame = new THREE.Color('#ff8a30');

  constructor(private core: RenderCore, scene: THREE.Scene, camera: THREE.PerspectiveCamera, private u: StageUniforms, readonly glowC: [THREE.Color, THREE.Color], readonly dust: THREE.Color, readonly at: AnchorFn, private outdoors = false, readonly keys: readonly [PowerKey, PowerKey] = ['helia', 'helia']) {
    const b = this.bin, name = core.preset.name;
    this.low = name === 'low'; this.calm = core.reducedMotion;
    this.second = [new THREE.Color(LOOKS[keys[0]].second), new THREE.Color(LOOKS[keys[1]].second)]; this.body = [new THREE.Color(LOOKS[keys[0]].body), new THREE.Color(LOOKS[keys[1]].body)];
    this.many = this.low ? 0.5 : name === 'medium' ? 0.8 : 1.15;
    const sheet = new SpriteSheet(b, this.low), n = this.low ? 260 : name === 'medium' ? 560 : 1000;
    this.glow = new Sprites(b, sheet, n, 190, true, 8);
    this.soft = new Sprites(b, sheet, Math.round(n * 0.4), 4, false, 6);
    this.decals = new Sprites(b, sheet, 36, 28, false, 1, true);
    const g = this.group;
    g.add(this.glow.mesh, this.soft.mesh, this.decals.mesh);
    this.rocks = new Solids(b, u, rock(1, 3, 0.25, 0.5, new THREE.Vector3(1.25, 0.7, 0.9)), this.low ? 40 : 90, '#ffffff', 0);
    // Chunks take their own colour as the body colour: a glow of 1 on a mask of 0 does nothing, so tint in the shader.
    const tinted = (s: Solids) => { const m = s.mesh.material as THREE.ShaderMaterial; m.fragmentShader = m.fragmentShader.replace('uBody * l', 'vC * l'); return s; };
    tinted(this.rocks);
    this.boulders = new Solids(b, u, rock(6, 7, 0.26), 5, '#57504a', 1.1, 0.02);
    this.spikes = new Solids(b, u, spikeGeo(), 14, '#4e453e', 1.5, 0.02);
    this.knives = new Solids(b, u, daggerGeo(), 8, '#b8c4cc', 2.4);
    this.rockets = new Solids(b, u, rocketGeo(), 10, '#5a626c', 2);
    this.tiles = new Solids(b, u, tileGeo(), TILES * 2 + 20, '#2b2e38', 2.6);
    this.hooks = new Solids(b, u, hookGeo(), 2, '#ffffff', 3.4);
    this.solids = [this.rocks, this.boulders, this.spikes, this.knives, this.rockets, this.tiles, this.hooks];
    if (keys.includes('raze')) this.odd.crystal = { bits: tinted(new Solids(b, u, merge([prismGeo(0.34, 1.5, 5).translate(0, -0.75, 0)], [0.4]), 40, '#ffffff', 0.9)), ball: new Solids(b, u, crystalGeo(true), 3, '#3f93ad', 1.5), spike: new Solids(b, u, crystalGeo(false), 14, '#3f93ad', 1.6) };
    if (keys.includes('kiln')) this.odd.sherd = { bits: tinted(new Solids(b, u, merge([potGeo(0.9, 1.2, 1.3, 0.2, 3).translate(0, -0.5, 0)]), 40, '#ffffff', 0)), ball: new Solids(b, u, urnGeo(), 3, '#cdbfa6', 2.6, 0.05), spike: new Solids(b, u, sherdSpikeGeo(), 14, '#cdbfa6', 2.6, 0.05) };
    for (const o of Object.values(this.odd)) this.solids.push(o.bits, o.ball, o.spike);
    for (const s of this.solids) g.add(s.mesh);
    const plane = b.add(new THREE.PlaneGeometry(1, 1));
    for (const c of glowC) { const r = new Ribbon(b, u, plane, c); this.ribbons.push(r); g.add(r.mesh); }
    for (let i = 0; i < 40; i++) this.slots.push({ id: -1, kind: 'knife', owner: 0, x: 0, y: 0, vx: 0, vy: 0, size: 0, age: 0, seen: false, grav: 0, done: false, seed: 0, big: false });
    for (let i = 0; i < 8; i++) this.lights.push({ x: 0, y: 0, z: 0, r: 1, k: 0, life: 0, max: 1, c: new THREE.Color() });
    for (let i = 0; i < this.rocks.cap; i++) this.chunks.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, rx: 0, ry: 0, w: 0, c: new THREE.Color(), of: 'rock' });
    this.arcs = new Arcs(b, this.low ? 420 : 900); this.cell = new StormCell(b, u, this.low);
    g.add(this.arcs.mesh, this.cell.mesh);
    for (let i = 0; i < 14; i++) this.zaps.push({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, w: 0, jag: 0, forks: 0, seed: 0, age: 9, life: 0, again: 0, k: 0, c: new THREE.Color() });
    const r = rng(40); for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = r();

    // During a Crown Art the hero's own light hangs in the haze behind them.
    this.backU = { ...u, uC: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uH: { value: new THREE.Vector4() }, uK: { value: 0 }, uO: { value: new THREE.Vector2() } };
    this.back = new THREE.Mesh(b.add(new THREE.PlaneGeometry(60, 34)), b.add(new THREE.ShaderMaterial({
      uniforms: this.backU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC, uC2; uniform vec4 uH; uniform float uK, uTime; uniform vec2 uO; varying vec2 vP;
        void main() {
          vec2 d = vP - uO; float r = length(d);
          float n = texture2D(uNoise, d * 0.05 + vec2(uTime * 0.03, -uTime * 0.05)).r;
          vec3 c = uC * (exp(-r * 0.9) * 0.13 + exp(-r * 0.3) * 0.018) * (0.3 + 1.3 * n) * smoothstep(-0.1, 1.6, vP.y);
          // rays round them, rings outward, or both: 'haze' in powers.ts
          float w = smoothstep(-0.35, 0.95, cos(atan(d.y, d.x) * uH.x + r * uH.y - uTime * uH.z)), k = uH.w * smoothstep(0.5, 1.6, r);
          c = mix(c, c * w * 2.0 + uC2 * (1.0 - w) * exp(-r * 0.55) * 0.03 * smoothstep(-0.1, 1.6, vP.y), k);
          gl_FragColor = vec4(c * uK, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.back.position.set(0, 6, -2.4); this.back.renderOrder = 3; this.back.frustumCulled = false; this.back.visible = false;
    g.add(this.back);
    this.white = new THREE.Mesh(plane, b.add(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    this.white.position.z = -0.3; this.white.scale.set(3, 3, 1); this.white.renderOrder = 999; this.white.frustumCulled = false; this.white.visible = false;
    camera.add(this.white);
    scene.add(g);
  }

  count(n: number) { return Math.max(1, Math.round(n * this.many)); }

  // ---------------------------------------------------------- building blocks

  /** A light that shines on set, floor and heroes for a moment. */
  light(x: number, y: number, z: number, c: THREE.Color, k: number, r: number, life: number) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.life <= 0) { best = l; break; } else if (l.life < best.life) best = l;
    best.x = x; best.y = y; best.z = z; best.k = k; best.r = r; best.life = best.max = life; best.c.copy(c);
  }
  rubble(x: number, y: number, z: number, n: number, c: THREE.Color, speed: number, size: number, dir = UP, spread = 2.2, of: Matter = 'rock', exact = false) {
    if (n <= 0) return;
    if (!exact) n = this.count(n);
    for (let i = 0; i < n; i++) {
      const k = this.chunks[this.nextChunk]; this.nextChunk = (this.nextChunk + 1) % this.chunks.length;
      const a = dir + (Math.random() - 0.5) * spread, v = speed * (0.35 + Math.random() * 0.8);
      k.x = x + (Math.random() - 0.5) * 0.5; k.y = Math.max(0.05, y + (Math.random() - 0.5) * 0.4); k.z = z + (Math.random() - 0.5) * 0.4;
      k.vx = Math.cos(a) * v; k.vy = Math.sin(a) * v; k.vz = (Math.random() - 0.62) * speed * 0.5;
      k.s = size * (0.25 + Math.random() * Math.random() * 1.2); k.life = 1.1 + Math.random() * 1.1; k.w = (Math.random() - 0.5) * 22; k.c.copy(c).multiplyScalar(0.7 + Math.random() * 0.6); k.of = of;
    }
  }
  /** Pieces of what a hero's power is made of: rock, crystal, fired clay. */
  debris(who: number, x: number, y: number, z: number, n: number, speed: number, size: number, dir = UP, spread = 2.2, exact = false) { this.rubble(x, y, z, n, this.body[who], speed, size, dir, spread, LOOKS[this.keys[who]].matter, exact); }
  /** An arc that leaves a point at angle `a` and ends in the air (or on the floor). */
  arcFrom(x: number, y: number, z: number, a: number, len: number, w: number, c: THREE.Color) { this.zap(x, y, z, x + Math.cos(a) * len, Math.max(0.05, y + Math.sin(a) * len), z, w, 0.22, 1, 0.24, 0.85, c); }
  /** What a power adds where it lands, behind the blow that `hit` draws. */
  mark(who: number, x: number, y: number, dir: number, k = 1) { powers.impactMark(this, who, x, y, dir > 0 ? 0.1 : Math.PI - 0.1, k); }
  crack(x: number, size: number, glow?: THREE.Color) {
    x = Math.max(-9.3, Math.min(9.3, x));
    this.decals.emit(S.crack, x, 0.012, 0.05, 1, this.dark, 0, size);
    if (glow) this.glow.emit(S.hotCrack, x, 0.02, 0.05, 1, glow, 0, size * 0.95);
  }
  dustPuff(x: number, n: number, k = 1, dir = UP) { this.soft.emit(dir === UP ? S.dust : S.trailDust, x, 0.12, 0.05, this.count(n), this.dust, dir, k); }
  whiteFlash() { this.whiteK = 0.32; }

  // ---------------------------------------------------------- blows

  /**
   * A blow lands at x, y. `dir` is the side it drives towards, `tilt` how far
   * its path rises (or falls) from level, `how` a sum of HIT flags.
   *
   *   light    a short flash on both bodies, and a little of what was struck:
   *            dust and spray from cloth, sparks from steel, chips from stone
   *   heavy    more of it, driven along the blow, and dust off the floor
   *   ender    all that along the floor too
   *   counter  a hard white flash
   *   blocked  a small cold flash, sparks thrown back
   */
  hit(x: number, y: number, dir: number, tilt: number, how: number, col: THREE.Color) {
    const g = this.glow, a = dir > 0 ? tilt : Math.PI - tilt, heavy = !!(how & HIT.heavy), big = !!(how & HIT.big), ender = !!(how & HIT.ender);
    if (how & HIT.blocked) {
      g.emit(S.shield, x - dir * 0.1, y, 0.45, 1, this.guard, 0, heavy ? 1.35 : 1);
      g.emit(S.streakBlock, x, y, 0.4, this.count(heavy ? 16 : 8), this.guard, a + Math.PI, heavy ? 1.2 : 0.9);
      g.emit(S.flash, x, y, 0.4, 1, this.guard, 0, heavy ? 0.8 : 0.5);
      if (heavy) { g.emit(S.shock, x, y, 0.42, 1, this.guard, a, 0.8); this.soft.emit(S.skid, x + dir * 0.4, 0.1, 0.05, this.count(4), this.dust, dir > 0 ? 0 : Math.PI, 0.7); }
      this.light(x, y, 0.9, this.guard, 1.1, 1.6, 0.18);
      return;
    }
    const k = big ? 1.4 : ender ? 1.2 : heavy ? 1 : 0.7, hot = this.c.copy(col).lerp(this.W, 0.35), steel = !!(how & HIT.steel), rocky = !!(how & HIT.stone), hard = steel || rocky || big;
    // Light on both bodies and the floor first; then what the blow knocks loose.
    this.light(x, y, 0.85, hot, (big ? 2.8 : ender ? 2.2 : heavy ? 1.7 : 1.0) * (hard ? 1 : 0.75), heavy || ender ? 2.6 : 1.7, big ? 0.3 : heavy || ender ? 0.2 : 0.13);
    g.emit(S.flash, x, y, 0.45, 1, hot, 0, k * (hard ? 0.55 : 0.4)); g.emit(S.glint, x, y, 0.5, 1, hot, 0, k * (hard ? 0.7 : 0.4));
    if (steel || big) { g.emit(S.metal, x, y, 0.45, this.count(heavy || ender ? 26 : 9), this.c.copy(this.flame).lerp(this.W, 0.5), a, k * 0.85); if (heavy || ender) g.emit(S.shower, x, y, 0.4, this.count(12), this.flame, a + 0.5 * dir, k * 0.8); }
    if (rocky) { this.rubble(x, y, 0.2, heavy || ender ? 9 : 4, this.stone, heavy ? 5 : 3.4, 0.06, a, 1.3); this.soft.emit(S.skid, x, y, 0.2, this.count(heavy ? 6 : 3), this.dust, a, 0.7); }
    if (!steel && !rocky) { // cloth and leather give up dust, and a fine spray that catches the lamps
      this.soft.emit(S.cloth, x, y, 0.25, this.count(heavy || ender ? 7 : 3), this.dust, a, k); g.emit(S.spray, x, y, 0.35, this.count(heavy || ender ? 16 : 7), this.pale, a, k);
      if (big) g.emit(S.streakHeavy, x, y, 0.45, this.count(12), hot, a, k);
    }
    if (heavy || ender) {
      if (hard) g.emit(S.burst, x, y, 0.48, 1, hot, a, k * 0.8);
      if (ender || big) { this.soft.emit(S.skid, x, 0.1, 0.05, this.count(8), this.dust, dir > 0 ? 0 : Math.PI, 1); if (big) g.emit(S.bigRing, x, y, 0.35, 1, col, 0, 0.8); } else this.dustPuff(x, 4, 0.8);
    }
    if (how & HIT.counter) { g.emit(S.flash, x, y, 0.56, 1, this.W, 0, 0.9); g.emit(S.metal, x, y, 0.5, this.count(12), this.W, a, 0.8); this.light(x, y, 0.9, this.W, 2, 2.4, 0.18); }
    // Low blows scrape the floor.
    if (how & HIT.low) { this.soft.emit(S.skid, x, 0.08, 0.1, this.count(heavy ? 9 : 4), this.dust, dir > 0 ? 0 : Math.PI, heavy ? 1 : 0.7); this.rubble(x, 0.1, 0.15, heavy ? 8 : 3, this.stone, heavy ? 4.5 : 3, 0.07, dir > 0 ? 0.7 : Math.PI - 0.7, 0.9); }
  }

  /** Turned aside: a sharp ring of steel-white light, and the sparks fly back at the attacker (`dir`). */
  parry(x: number, y: number, dir: number, col: THREE.Color) {
    const g = this.glow, a = dir > 0 ? 0 : Math.PI;
    g.emit(S.rim, x, y, 0.55, 1, this.W, 0, 1.25); g.emit(S.rim, x, y, 0.5, 1, col, 0, 0.75);
    g.emit(S.glint, x, y, 0.6, 1, this.W, 0, 1.55); g.emit(S.flash, x, y, 0.5, 1, col, 0, 0.6);
    g.emit(S.metal, x, y, 0.5, this.count(30), this.c.copy(this.flame).lerp(this.W, 0.55), a + 0.25 * dir, 1);
    g.emit(S.metal, x, y, 0.5, this.count(8), col, a + Math.PI, 0.5);
    this.light(x, y, 1, this.W, 2.8, 2.6, 0.22);
  }
  /** The guard gives way: a hard flash, sparks and dust driven along the blow (`dir`). */
  shatter(x: number, y: number, dir: number, col: THREE.Color) {
    const g = this.glow, a = dir > 0 ? 0 : Math.PI;
    g.emit(S.shield, x, y, 0.45, 1, this.guard, 0, 1.25);
    g.emit(S.metal, x, y, 0.5, this.count(34), this.c.copy(this.flame).lerp(this.W, 0.6), a + 0.25 * dir, 1.1); this.soft.emit(S.cloth, x, y, 0.3, this.count(9), this.dust, a, 1.4);
    g.emit(S.burst, x, y, 0.48, 1, col, a, 1.2);
    g.emit(S.shock, x, y, 0.42, 1, col, a, 1.4);
    this.soft.emit(S.skid, x, 0.1, 0.05, this.count(8), this.dust, a, 1);
    this.light(x, y, 1, this.guard, 3, 2.6, 0.28);
  }
  /** Feet slide away from under an attack; the afterimages are the stage's (ghosts.ts). */
  slip(who: number, x: number, dir: number) {
    const p = this.at(who, 'chest', this.a);
    this.soft.emit(S.skid, x, 0.08, 0.05, this.count(5), this.dust, dir > 0 ? 0 : Math.PI, 0.6);
    this.glow.emit(S.jabStreak, p.x, p.y, 0, this.count(6), this.glowC[who], dir > 0 ? 0 : Math.PI, 0.7);
  }
  /** Off balance: a few glints circling the head, dust under searching feet. */
  dizzy(who: number, age: number, dt: number) {
    const p = this.at(who, 'head', this.a), k = Math.min(1, age * 8) * 0.8;
    for (let i = 0; i < 3; i++) { const t = this.time * 6 + i * 2.094, z = Math.sin(t); this.glow.put(CELL.glint, p.x + Math.cos(t) * 0.27, p.y + 0.2 + z * 0.035, p.z + z * 0.22, 0.25 + z * 0.04, 0.25 + z * 0.04, t, this.c.copy(this.flame).lerp(this.W, 0.6), k * (0.75 + 0.25 * z), 2); }
    this.soft.emit(S.dust, p.x, 0.08, 0.05, this.rate(7, dt), this.dust, UP, 0.5);
  }
  /** A grip closes on the rival. */
  grab(x: number, y: number, z: number, col: THREE.Color) {
    const g = this.glow;
    g.emit(S.glint, x, y, z + 0.25, 1, this.c.copy(col).lerp(this.W, 0.5), 0.5, 1.3); g.emit(S.rim, x, y, z + 0.2, 1, col, 0, 0.42);
    g.emit(S.jabStreak, x, y, z + 0.2, this.count(6), col, UP, 0.6); this.light(x, y, 0.8, col, 1.5, 1.6, 0.18);
  }
  /** The rival is driven into the floor by a throw. */
  throwLand(x: number, col: THREE.Color, k: number) {
    this.floorSlam(x, col, k);
    this.soft.emit(S.skid, x, 0.1, 0.1, this.count(9), this.dust, 0, k); this.soft.emit(S.skid, x, 0.1, 0.1, this.count(9), this.dust, Math.PI, k);
    this.glow.emit(S.flash, x, 0.25, 0.4, 1, this.W, 0, 1.3 * k); this.glow.emit(S.shower, x, 0.2, 0.3, this.count(16), col, UP, 1.1 * k);
    this.light(x, 0.7, 0.9, this.W, 3, 2.8, 0.25);
  }
  /** …or let go in full swing. */
  throwAway(x: number, y: number, dir: number, col: THREE.Color) {
    const a = dir > 0 ? 0.35 : Math.PI - 0.35, hot = this.c.copy(col).lerp(this.W, 0.35);
    this.glow.emit(S.burst, x, y, 0.4, 1, hot, a, 1.5); this.glow.emit(S.shock, x, y, 0.35, 1, col, a, 1.2); this.glow.emit(S.streakHeavy, x, y, 0.3, this.count(18), hot, a, 1);
    this.soft.emit(S.skid, x, 0.1, 0.1, this.count(10), this.dust, dir > 0 ? 0 : Math.PI, 1); this.light(x, y, 0.8, col, 2.2, 2.2, 0.2);
  }

  /** Slammed against the end of the stage. */
  wallSlam(x: number, y: number, side: number, col: THREE.Color) {
    const Y = Math.max(0.5, y + 0.9), g = this.glow, away = side > 0 ? Math.PI : 0;
    this.soft.emit(S.dustBig, x, Y, 0.2, this.count(12), this.dust, away, 1);
    this.rubble(x, Y, 0, 14, this.stone, 7, 0.13, away - side * -0.3, 2);
    g.emit(S.bigRing, x, Y, 0.3, 1, this.W, 0, 1); g.emit(S.star, x, Y, 0.4, 1, this.W, 0, 1.6);
    g.emit(S.shower, x, Y, 0.3, this.count(20), col, away, 1.1);
    this.light(x - side * 0.6, Y, 1, this.W, 1.8, 2.4, 0.25);
    this.crack(x - side * 0.4, 1.8);
  }
  /** Driven into the floor. */
  floorSlam(x: number, col: THREE.Color, k = 1) {
    this.crack(x, 2.7 * k, col);
    this.soft.emit(S.dustBig, x, 0.15, 0.1, this.count(14 * k), this.dust, UP, 0.9 * k);
    this.rubble(x, 0.1, 0.1, 13 * k, this.stone, 6.5, 0.13, UP, 1.7);
    this.glow.emit(S.floorRing, x, 0.03, 0, 1, this.c.copy(this.dust).lerp(this.W, 0.15).multiplyScalar(0.5), 0, k);
    this.light(x, 0.5, 0.6, col, 1.8 * k, 2.4, 0.25);
  }

  // ---------------------------------------------------------- lightning

  private zap(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, jag: number, forks: number, life: number, k: number, c: THREE.Color, again = 0) {
    let best = this.zaps[0];
    for (const z of this.zaps) if (z.age >= z.life) { best = z; break; } else if (z.age / z.life > best.age / best.life) best = z;
    best.x0 = x0; best.y0 = y0; best.z0 = z0; best.x1 = x1; best.y1 = y1; best.z1 = z1; best.w = w; best.jag = jag; best.forks = this.low ? Math.ceil(forks / 2) : forks; best.life = life; best.k = k; best.again = again; best.age = 0; best.seed = Math.random() * 900; best.c.copy(c);
  }
  private drawZaps(dt: number) {
    const calm = this.core.reducedMotion;
    for (const z of this.zaps) {
      if (z.age >= z.life) continue;
      const u = z.age / z.life, second = z.again > 0 && !calm && z.age > z.again ? 0.6 * Math.exp(-(z.age - z.again) * 16) : 0;
      const a = z.k * Math.min(1, Math.max(Math.exp(-Math.max(0, z.age - 0.05) * 11), second) + 0.12 * (1 - u)) * (1 - u * u);
      // It holds its path for a few frames, then jumps to another: quick enough to live, too slow to flicker.
      this.arcs.arc(z.x0, z.y0, z.z0, z.x1, z.y1, z.z1, z.w * (0.6 + 0.4 * (1 - u)), z.jag, z.forks, z.seed + (calm ? 0 : Math.floor(z.age * 15) * 31), a, z.c);
      z.age += dt;
    }
  }

  /** Lightning strikes the floor at `x`. `k` = 1 for Call Down, less for one of the herd. */
  strike(x: number, who: number, k = 1) {
    const g = this.glow, c = this.glowC[who], hot = this.c.copy(c).lerp(this.W, 0.55), calm = this.core.reducedMotion, n = (v: number) => this.count(v * k);
    const lean = (Math.random() - 0.5) * 2.4;
    this.zap(x + lean, 9.6, -0.5, x, 0.02, 0.06, 0.62 * k, 0.075, 7, 0.42, 1.25, c, 0.13);
    this.zap(x + lean * 1.3, 9.6, -0.6, x + (Math.random() - 0.5) * 0.3, 0.02, -0.1, 0.26 * k, 0.11, 3, 0.26, 0.7, c);
    for (const s of [-1, 1]) this.zap(x, 0.05, 0.1, x + s * (0.7 + Math.random() * 0.7) * k, 0.06, 0.2, 0.17, 0.2, 1, 0.3, 0.8, c);
    g.emit(S.flash, x, 0.35, 0.35, 1, c, 0, (calm ? 1.1 : 1.6) * k); g.emit(S.star, x, 0.2, 0.4, 1, hot, 0, (calm ? 0.7 : 1.05) * k);
    g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.2 * k); g.emit(S.metal, x, 0.12, 0.25, n(26), hot, UP, 1.05); g.emit(S.shower, x, 0.15, 0.25, n(14), c, UP, 1); g.emit(S.mote, x, 0.4, 0.1, n(12), c, UP, 1);
    this.decals.emit(S.scorch, x, 0.014, 0.02, 1, this.dark, 0, 2.3 * k); g.emit(S.scorchHot, x, 0.02, 0.02, 3, c, 0, 2.1 * k); this.crack(x, 1.7 * k, c);
    this.rubble(x, 0.1, 0.1, 9 * k, this.stone, 6, 0.09, UP, 1.8); this.soft.emit(S.trailDust, x, 0.25, 0, n(7), this.smoke, UP, 1.2);
    // The flash: one hard light low on the mark for the heroes, one high up for the set.
    this.light(x, 1.7, 0.9, hot, (calm ? 2.2 : 8) * k, 4.2, calm ? 0.5 : 0.3); this.light(x, 5.5, -0.5, c, (calm ? 1.2 : 5) * k, 6.5, calm ? 0.5 : 0.34);
    this.cell.flash(x + lean, calm ? 0.5 : 2.2 * k);
  }

  /** The charge along the vane: `k` 0…1, from an idle tick of light to the full crackle of a swing. */
  vane(who: number, k: number, dt: number) {
    if (dt <= 0) return;
    const c = this.glowC[who], beat = Math.floor(this.time * 14), r = Math.sin(beat * 91.7 + who * 7) * 0.5 + 0.5;
    if (k < 0.35 && r > 0.1 + k) return; // at rest it only spits now and then
    const t = this.at(who, 'weaponTip', this.a), b = this.at(who, 'weaponButt', this.b), sx = t.x - b.x, sy = t.y - b.y, sz = t.z - b.z, L = Math.hypot(sx, sy, sz) || 1, z = 0.05;
    const n = k > 0.7 ? 3 : k > 0.35 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const q = Math.sin(beat * 37.1 + i * 17 + who * 5) * 0.5 + 0.5, u0 = 1 - (0.02 + 0.1 * q), u1 = 1 - (0.16 + 0.2 * k + 0.14 * q) - i * 0.05, s = ((beat + i) % 2 ? 1 : -1) * 0.07;
      this.arcs.arc(b.x + sx * u0 - (sy / L) * s, b.y + sy * u0 + (sx / L) * s, b.z + sz * u0 + z, b.x + sx * u1 + (sy / L) * s, b.y + sy * u1 - (sx / L) * s, b.z + sz * u1 + z, 0.07 + 0.07 * k, 0.3, k > 0.6 ? 1 : 0, beat * 3.3 + i * 40, 0.35 + 0.6 * k, c);
    }
    this.glow.put(CELL.dot, b.x + sx * 0.9, b.y + sy * 0.9, b.z + sz * 0.9 + z, 0.5 + 0.7 * k, 0.5 + 0.7 * k, 0, c, 0.16 + 0.3 * k, 1.3);
    if (k > 0.35) { this.glow.emit(S.spit, t.x, t.y, t.z, this.rate(26 * k * this.many, dt), c, UP, 0.5); this.steady(t.x, t.y, 0.6, c, 1.2 * k, 1.5); }
  }

  /** The charge jumps from the vane to whoever it has just touched, and runs over them. */
  shock(who: number, x: number, y: number, k = 1) {
    const c = this.glowC[who], t = this.at(who, 'weaponTip', this.a), r = this.at(1 - who, 'chest', this.b);
    this.zap(t.x, t.y, t.z + 0.1, x, y, 0.35, 0.3 * k, 0.16, 2, 0.24, 1, c);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + Math.random(), q = a + 2 + Math.random(); this.zap(r.x + Math.cos(a) * 0.32, r.y + Math.sin(a) * 0.6, 0.3, r.x + Math.cos(q) * 0.32, r.y + Math.sin(q) * 0.65, 0.35, 0.18 * k, 0.24, 1, 0.3 + i * 0.05, 0.85, c); }
    this.glow.emit(S.metal, x, y, 0.4, this.count(12 * k), this.c.copy(c).lerp(this.W, 0.5), UP, 0.9); this.glow.emit(S.flash, x, y, 0.4, 1, c, 0, 0.9 * k);
    this.light(x, y, 0.9, c, 2.6 * k, 2.4, 0.22);
  }
  /** Storm Leap comes down: the charge runs out along the floor. */
  ground(who: number, x: number, dir: number) {
    const c = this.glowC[who], X = x + dir * 1.15;
    this.floorSlam(X, c, 0.75);
    for (const s of [-1, 1, -0.5, 0.6]) this.zap(X, 0.06, 0.15, X + s * (1.1 + Math.random() * 0.5), 0.07, 0.25, 0.2, 0.17, 1, 0.32, 0.95, c);
    this.glow.emit(S.metal, X, 0.15, 0.3, this.count(18), c, UP, 1); this.light(X, 0.8, 0.9, c, 3.2, 2.8, 0.26);
  }
  /** The vane answers the sky: an arc straight up from its head. */
  hail(who: number, k = 1) {
    const c = this.glowC[who], t = this.at(who, 'weaponTip', this.a);
    this.zap(t.x, t.y, t.z, t.x + (Math.random() - 0.5) * 1.6, 9.6, -0.5, 0.34 * k, 0.09, 4, 0.34, 0.95, c);
    this.glow.emit(S.star, t.x, t.y, 0.3, 1, c, 0, 0.9 * k); this.glow.emit(S.ring, t.x, t.y, 0.25, 1, c, 0, 0.9 * k); this.glow.emit(S.metal, t.x, t.y, 0.3, this.count(14 * k), c, UP, 0.8);
    this.light(t.x, t.y, 0.8, c, (this.core.reducedMotion ? 1.4 : 3.6) * k, 3, 0.26); this.cell.flash(t.x, this.core.reducedMotion ? 0.3 : 1.2 * k);
  }

  /** A mark on the floor, building from nothing to the strike. */
  private drawMark(v: Slot, dt: number) {
    const k = v.size, c = this.glowC[v.owner], g = this.glow, x = v.x, herd = this.cellT > 0 && this.cellWho === v.owner, R = herd ? 1.45 : 1.3;
    if (k >= 1) return;
    const e = Math.min(1, v.age * 8);
    this.decals.put(CELL.blob, x, 0.016, 0, R * 1.35, R * 0.95, 0, this.dark, 0.55 * e, 1, true);
    g.put(CELL.ring, x, 0.022, 0, R * 1.15, R * 0.82, 0, c, (0.35 + 0.5 * k) * e, 1.5, true);
    // a second ring closes in on the first: when they meet, it strikes
    const far = R * (1.15 + 2.1 * (1 - k)); g.put(CELL.rim, x, 0.024, 0, far, far * 0.72, 0, c, (0.25 + 0.75 * k) * e, 2.4, true);
    g.put(CELL.dot, x, 0.1, 0.05, 0.6 + 1.4 * k, 0.35 + 0.7 * k, 0, c, 0.15 + 0.5 * k * k, 1.5);
    const beat = Math.floor(v.age * 13);
    for (let i = 0; i < (this.low ? 1 : 2) + (k > 0.6 ? 1 : 0); i++) {
      const p = Math.sin(beat * 51.3 + i * 23 + v.seed), q = Math.cos(beat * 17.9 + i * 11 + v.seed), h = 0.08 + 0.5 * k * Math.abs(p);
      this.arcs.arc(x + p * R * 0.5, 0.04, q * 0.2, x + q * R * 0.45, 0.04 + h, -p * 0.2, 0.1 + 0.08 * k, 0.28, 0, beat * 7 + i * 29, 0.3 + 0.6 * k, c);
    }
    // near the end a pale leader feels its way down
    if (k > 0.5) { const d = (k - 0.5) / 0.5; this.arcs.arc(x + Math.sin(v.seed) * 1.1, 9.6, -0.5, x + Math.sin(v.seed) * 1.1 * (1 - d), 9.6 - 9 * d * d, 0, 0.12, 0.08, 2, v.seed * 40 + Math.floor(v.age * 9) * 13, 0.22 + 0.2 * d, c); }
    g.emit(S.rise, x, 0.1, 0.05, this.rate((14 + 40 * k) * this.many, dt), c, UP, 0.75);
    this.steady(x, 0.5, 0.6, c, 0.4 + 1.5 * k * k, 1.8);
  }

  // ---------------------------------------------------------- specials

  /** A hero starts a special: their own opening flourish. */
  special(who: number, _id: string, x: number, y: number, facing: number, slot = 'special1') { powers.opening(this, who, x, y, facing, slot === 'special2'); }

  crownArt(who: number, x: number, y: number) { this.crownT = 1.3; this.crownWho = who; powers.crownOpening(this, who, x, y); }
  /** Keep the stage dark while the art is still going on. */
  holdCrown() { this.crownT = Math.max(this.crownT, 0.3); }

  /** Projectile created. */
  launch(owner: number, kind: ProjectileKind, x: number, y: number, facing: number) {
    const c = this.glowC[owner], g = this.glow, a = facing > 0 ? 0 : Math.PI;
    if (powers.launched(this, owner, kind, x, y, a)) return;
    switch (kind) {
      case 'rocket': { const h = this.at(owner, 'back', this.a); g.emit(S.flash, h.x, h.y, h.z, 1, this.flame, 0, 1); g.emit(S.exhaust, h.x, h.y, h.z, this.count(8), this.flame, DOWN); this.soft.emit(S.rocketSmoke, h.x, h.y, h.z, this.count(8), this.W, UP, 1.6); this.light(h.x, h.y, 0.4, this.flame, 2.5, 2, 0.2); break; }
      case 'tether': { const h = this.at(owner, 'handR', this.a); g.emit(S.flash, h.x, h.y, h.z + 0.2, 1, c, 0, 0.9); g.emit(S.streakLight, h.x, h.y, h.z + 0.2, this.count(8), c, a, 0.8); break; }
      case 'hook': { const h = this.at(owner, 'handR', this.a); g.emit(S.metal, h.x, h.y, h.z + 0.1, this.count(5), c, a, 0.5); this.dustPuff(h.x, 3, 0.7); break; }
      case 'bolt': g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 0.5); if (this.cellT <= 0) this.hail(owner, 0.8); break;
      case 'storm': this.hail(owner, 1.3); this.crack(x + facing * 0.45, 2, c); this.glow.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.5); break;
      default: break;
    }
  }

  /** A projectile broke on the floor or the wall. Returns how hard the camera should shake. */
  impact(kind: ProjectileKind, x: number, y: number): number {
    // The nearest live one of that kind is the one that broke; no second burst when it goes.
    let s: Slot | null = null, best = 9;
    for (const v of this.slots) if (v.id >= 0 && v.kind === kind && !v.done) { const d = Math.abs(v.x - x) + Math.abs(v.y - y) * 0.3; if (d < best) { best = d; s = v; } }
    if (s) s.done = true;
    const c = this.glowC[s?.owner ?? 0];
    if (kind === 'bolt') { const o = s?.owner ?? 0, herd = this.cellT > 0 && this.cellWho === o; this.strike(x, o, herd ? 0.85 : 1); return herd ? 0.45 : 0.62; }
    return this.burst(kind, x, y, c, s?.vx ?? 0, s?.owner ?? 0);
  }

  private burst(kind: ProjectileKind, x: number, y: number, c: THREE.Color, vx: number, who: number): number {
    const g = this.glow, n = (v: number) => this.count(v), own = powers.broken(this, who, kind, x, y, vx);
    if (own >= 0) return own;
    switch (kind) {
      case 'boulder':
        this.rubble(x, 0.35, 0.1, 30, this.stone, 8, 0.2, UP, 2.4); this.soft.emit(S.dustBig, x, 0.2, 0.1, n(20), this.dust, UP, 1.35);
        this.crack(x, 3.6, c); g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.5); g.emit(S.flash, x, 0.4, 0.3, 1, c, 0, 2.4); g.emit(S.shower, x, 0.3, 0.3, n(16), c, UP, 1.2);
        this.light(x, 0.8, 0.8, c, 5, 3.2, 0.35); return 0.75;
      case 'rocket':
        g.emit(S.star, x, y + 0.2, 0.4, 1, this.W, 0, 1.9); g.emit(S.flash, x, y + 0.2, 0.3, 1, this.flame, 0, 2.4); g.emit(S.fire, x, y + 0.2, -0.1, n(9), this.flame, UP, 0.95); g.emit(S.fire, x, y + 0.3, -0.05, n(4), c, UP, 0.7);
        g.emit(S.ring, x, y + 0.2, 0.3, 1, c, 0, 1.5); g.emit(S.shower, x, y + 0.2, 0.3, n(20), this.flame, UP, 1.2); this.soft.emit(S.black, x, y + 0.4, -0.1, n(9), this.smoke, UP, 1); this.soft.emit(S.dustBig, x, 0.2, 0.1, n(7), this.dust, UP, 1);
        this.rubble(x, 0.2, 0.1, 10, this.metal, 8, 0.11, UP, 2.2); if (y < 0.8) { this.decals.emit(S.scorch, x, 0.014, 0, 1, this.dark, 0, 2.5); this.crack(x, 2); }
        this.light(x, y + 0.6, 0.8, this.flame, 6, 3.2, 0.35); return 0.5;
      case 'hook': g.emit(S.metal, x, y, 0.2, n(4), c, UP, 0.5); return 0;
      default: return 0;
    }
  }

  // ---------------------------------------------------------- projectiles

  projectiles(list: readonly Projectile[], state: DuelState, dt: number) {
    for (const v of this.slots) v.seen = false;
    this.tend(state, dt);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let v: Slot | null = null, free: Slot | null = null;
      for (const s of this.slots) { if (s.id === p.id && s.kind === p.kind) { v = s; break; } if (s.id < 0 && !free) free = s; }
      if (!v) {
        if (!free) continue;
        v = free; v.id = p.id; v.kind = p.kind; v.owner = p.owner; v.age = 0; v.grav = 0; v.done = false; v.vy = p.vy; v.seed = (p.id * 7.31) % 6.28; v.big = state.fighters[p.owner].move === 'crownArt';
      } else if (dt > 0 && p.vy !== v.vy) v.grav = v.grav * 0.6 + Math.max(0, (v.vy - p.vy) / dt) * 0.4;
      v.seen = true; v.age += dt; v.x = p.x; v.y = p.y; v.vx = p.vx; v.vy = p.vy; v.size = p.size;
      this.draw(v, state, dt);
    }
    for (const v of this.slots) if (v.id >= 0 && !v.seen) {
      if (!v.done && v.kind !== 'beam' && v.kind !== 'bolt' && v.kind !== 'storm') this.burst(v.kind, v.x, Math.max(0.05, v.y), this.glowC[v.owner], v.vx, v.owner);
      v.id = -1;
    }
    // A beam that ended fades in a blink instead of vanishing.
    for (const o of [0, 1]) if (this.beamT[o] > 0) { this.beamT[o] -= dt; const b = this.beam[o]; if (!this.ribbons[o].mesh.visible) this.ribbons[o].set(b[0], b[1], 0.15, b[2], b[3], 0.15, b[4] * Math.max(0.2, this.beamT[o] / 0.12), Math.max(0, this.beamT[o] / 0.12), 0); }
    // A rival being hauled in stays on the line even after the tip is gone.
    for (const o of [0, 1]) { const r = state.fighters[1 - o]; if (r.state === 'pulled' && FIGHTERS[state.fighters[o].fighter]?.id !== 'highwire' && // (her cable is drawn by cables.ts)
      !this.ribbons[o].mesh.visible) this.line(o, true, r.x, r.y + 1.2, dt); }
  }

  private wasX = [0, 0]; private wasY = [0, 0];
  /** What a special keeps doing while it lasts, beyond its shots. */
  private tend(state: DuelState, dt: number) {
    for (const i of [0, 1]) {
      const f = state.fighters[i], id = this.keys[i], hop = Math.abs(f.x - this.wasX[i]) > 0.9;
      if (f.state === 'attack' && f.move) {
        if (id === 'foldwalker' && hop && (f.move === 'special2' || f.move === 'crownArt')) powers.stepThrough(this, i, this.wasX[i], this.wasY[i], f.x, f.y);
        if ((f.move === 'special1' || f.move === 'special2' || f.move === 'crownArt')) { // (also while the blow hangs in hitstop: dt is 0 then and only what stands still is drawn)
          const m = MOVES[moveKey(FIGHTERS[f.fighter])][f.move], u = f.stateTicks - m.startup;
          powers.during(this, i, f.move, f.stateTicks, u >= 0 && u < m.active, f.x, f.y, f.facing, dt);
        }
      }
      this.wasX[i] = f.x; this.wasY[i] = f.y;
    }
  }

  private place(x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx) {
    return this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
  }

  private draw(v: Slot, state: DuelState, dt: number) {
    const c = this.glowC[v.owner], g = this.glow, t = v.age, dir = v.vx < 0 ? -1 : 1, x = v.x, y = v.y;
    switch (v.kind) {
      case 'boulder': {
        const R = v.big ? 0.95 : 0.62, near = Math.max(0, 1 - y / 9);
        this.decals.put(CELL.blob, x, 0.016, 0, 0.7 + 1.9 * near, (0.7 + 1.9 * near) * 0.7, 0, this.dark, 0.3 + 0.55 * near, 1, true);
        g.put(CELL.marker, x, 0.02, 0, 2.6 - near * 0.9, 1.9 - near * 0.7, this.time * 1.5, c, 0.35 + 0.4 * near, 1.1, true);
        { const o = this.odd[LOOKS[this.keys[v.owner]].matter]; if (o) o.ball.put(this.place(x, Math.max(R * 0.6, y), 0, 0.25 + Math.sin(t * 5) * 0.12, t * 2.4 + v.seed, Math.sin(t * 4 + v.seed) * 0.3, R), c); else this.boulders.put(this.place(x, Math.max(R * 0.6, y), 0, t * 3 + v.seed, v.seed, t * 2.2, R), c); }
        if (y < 14 && !powers.fallAir(this, v.owner, x, y, R, dt)) { this.soft.emit(S.trailDust, x, y + R, -0.05, this.rate(34, dt), this.dust, UP, 1); g.put(CELL.streak, x, y + 1.6, -0.1, 3.4, 1.3, DOWN, c, 0.32); if (Math.random() < dt * 16) this.rubble(x, y + 0.4, 0, 1, this.stone, 1.5, 0.07); }
        break;
      }
      case 'spike': {
        const h = Math.max(0.05, v.size), w = Math.min(1.25, 0.55 + h * 0.42);
        (this.odd[LOOKS[this.keys[v.owner]].matter]?.spike ?? this.spikes).put(this.place(x, -0.04, 0, 0, v.seed, 0, w, h, w), c, Math.max(0.15, 1.3 - t * 3));
        if (t < 0.18) { this.debris(v.owner, x, h * 0.7, 0.1, this.rate(60, dt), 5, 0.1, UP, 1.6); g.put(CELL.dot, x, 0.15, 0.2, 2.2, 1.2, 0, c, 0.7 * (1 - t / 0.18), 2); }
        break;
      }
      case 'knife': {
        const a = Math.atan2(v.vy, v.vx || dir), sp = -dir * t * 32;
        this.knives.put(this.place(x, y, 0.05, 0, 0, a + sp, 1.35), c);
        powers.bladeAir(this, v.owner, x, y, a, t, dt);
        break;
      }
      case 'beam': this.drawBeam(v, state, dt); break;
      case 'bolt': this.drawMark(v, dt); break;
      // The cell itself is drawn in `end`; here it is only kept alive (it starts to break up a little before it is over).
      case 'storm': this.cellWho = v.owner; if (v.age < 4.6) this.cellT = 0.25; break;
      case 'tether': this.line(v.owner, false, x, y, dt); break;
      case 'swarm': case 'hive': {
        const wall = v.kind === 'hive', n = this.low ? (wall ? 30 : 14) : wall ? TILES : 28, sd = this.seeds, open = Math.min(1, t * 4);
        for (let i = 0; i < n; i++) {
          const a = sd[i * 4] * 6.28, b = sd[i * 4 + 1], q = sd[i * 4 + 2], r = sd[i * 4 + 3];
          let px, py, pz, sz, tilt;
          if (wall) {
            const cols = this.low ? 5 : 6, ci = i % cols, ri = Math.floor(i / cols), rows = Math.ceil(n / cols);
            px = (ci - (cols - 1) / 2) * 0.33 + (ri % 2) * 0.165 + Math.sin(this.time * 6 + a) * 0.035; py = (ri - (rows - 1) / 2) * 0.33 + Math.sin(this.time * 5 + i) * 0.03; pz = Math.sin(this.time * 3 + ci + ri) * 0.12; sz = 0.165 * (0.92 + 0.12 * Math.sin(this.time * 9 + a)); tilt = Math.sin(this.time * 2.5 + ri * 0.7) * 0.35;
          } else {
            const w = this.time * (1.8 + b * 2.2) + a, R = 0.18 + r * 0.42; px = Math.cos(w) * R; py = Math.sin(w * 1.27 + q * 6) * R * 0.75; pz = Math.sin(w + q * 6) * 0.35; sz = 0.085 + b * 0.05; tilt = Math.sin(w * 1.4) * 0.7;
          }
          this.tiles.put(this.place(x + px * open, y + py * open, pz, tilt * 0.6, tilt, wall ? 0.5236 : a + this.time, sz), c, 0.65 + 0.5 * Math.sin(this.time * 11 + a * 3));
          if (!wall && i < 9) g.put(CELL.cell, x + px * open, y + py * open, pz + 0.05, 0.3, 0.3, 0, i % 3 ? c : this.second[v.owner], 0.8, 1.7);
        }
        g.put(CELL.dot, x, y, -0.1, wall ? 4 : 1.8, wall ? 4.6 : 1.8, 0, c, wall ? 0.34 : 0.28);
        if (wall) { for (let k = this.rate(22, dt); k > 0; k--) powers.tileLeft(this, v.owner, x - dir * 1.15, y + (Math.random() - 0.5) * 2.4); }
        this.steady(x, y, 0.7, c, wall ? 2.4 : 1, wall ? 2.4 : 1.4);
        break;
      }
      case 'blast': {
        powers.shotAir(this, v.owner, x, y, Math.atan2(v.vy, v.vx || dir), dt);
        break;
      }
      case 'rocket': {
        // For the first moments it slides out of the pack instead of popping up beside it.
        const k = Math.max(0, 1 - t * 9), air = this.keys[v.owner] === 'strait', b = this.at(v.owner, air ? 'handR' : 'back', this.a), X = x + (b.x - x) * k, Y = y + (b.y - y) * k, a = Math.atan2(v.vy, v.vx || 0.01 * dir), cx = Math.cos(a), sy = Math.sin(a);
        if (air) powers.airFist(this, v.owner, X, Y, a, dt); else {
        this.rockets.put(this.place(X, Y, 0, t * 6, 0, a, 1.15), c);
        g.put(CELL.streak, X - cx * 0.62, Y - sy * 0.62, 0, 1.0 + 0.25 * Math.sin(this.time * 80), 0.36, a + Math.PI, this.flame, 1, 3.4); g.put(CELL.dot, X - cx * 0.3, Y - sy * 0.3, 0.02, 0.85, 0.85, 0, this.flame, 0.7, 1.8);
        this.soft.emit(S.rocketSmoke, X - cx * 0.4, Y - sy * 0.4, -0.05, this.rate(this.low ? 16 : 30, dt), this.c.copy(this.dust).lerp(this.W, 0.35), a + Math.PI, 1); }
        // Where it will come down, once it has tipped over (or nearly).
        if (v.grav > 1 || v.vy < -0.5) {
          const G = Math.max(0.01, v.grav), T = v.grav > 1 ? (v.vy + Math.sqrt(Math.max(0, v.vy * v.vy + 2 * G * y))) / G : y / -v.vy, tx = Math.max(-9.4, Math.min(9.4, x + v.vx * T)), s = 1.25 + Math.min(1.6, T) * 0.7;
          if (T < 1.6) g.put(air ? CELL.rim : CELL.marker, tx, 0.025, 0.05, s, s * 0.8, this.time * 3, c, 0.9 * (1 - T / 1.7), 2, true);
        }
        this.steady(X, Y, 0.4, air ? this.second[v.owner] : this.flame, air ? 0.4 : 0.8, 1.4);
        break;
      }
    }
  }

  /** The showpiece: from her eyes to `size` metres out, or to the rival or the floor, whichever is nearer. */
  private drawBeam(v: Slot, state: DuelState, dt: number) {
    const o = v.owner, c = this.glowC[o], g = this.glow, n = Math.hypot(v.vx, v.vy) || 1, ux = v.vx || v.vy ? v.vx / n : state.fighters[o].facing, uy = v.vy / n, L = Math.max(0.3, v.size);
    const e = this.at(o, 'eyes', this.a);
    // The model can be a frame off or missing: never let the start drift away from where the simulation has it.
    const sx = Math.abs(e.x - v.x) < 0.9 ? e.x : v.x, sy = Math.abs(e.y - v.y) < 0.9 ? e.y : v.y;
    let ex = v.x + ux * L, ey = v.y + uy * L, struck = 0;
    if (ey < 0.03) { const k = (v.y - 0.03) / Math.max(0.01, v.y - ey); ex = v.x + (ex - v.x) * k; ey = 0.03; struck = 2; }
    const r = state.fighters[1 - o], k = Math.abs(ux) > 0.05 ? (r.x - ux * 0.25 - v.x) / (ex - v.x || 1) : -1;
    if (k > 0 && k < 1 && r.state !== 'down') { const yy = v.y + (ey - v.y) * k, tall = r.state === 'crouch' || r.state === 'crouchBlock' ? 1.15 : 1.95; if (yy > r.y - 0.1 && yy < r.y + tall) { ex = r.x - ux * 0.25; ey = yy; struck = 1; } }
    const wide = state.fighters[o].move === 'crownArt' ? 1.75 : 1, w = 0.52 * wide * Math.min(1, 0.35 + v.age * 9) * (1 + 0.05 * Math.sin(this.time * 90)), z = e.z + 0.12;
    this.ribbons[o].set(sx, sy, z, ex, ey, z, w, 1, 0);
    const b = this.beam[o]; b[0] = sx; b[1] = sy; b[2] = ex; b[3] = ey; b[4] = w; this.beamT[o] = 0.12;
    // Both eyes burn.
    g.put(CELL.dot, sx, sy, z + 0.1, 0.5 * wide, 0.5 * wide, 0, c, 0.45, 1.3); g.put(CELL.dot, sx, sy, z + 0.12, 0.2, 0.13, 0, this.W, 1, 4); g.put(CELL.flare, sx, sy, z + 0.12, 1.6 * wide, 0.5 * wide, Math.sin(this.time * 31) * 0.08, c, 0.45, 1.5);
    const fl = 0.85 + 0.15 * Math.sin(this.time * 71);
    if (struck || Math.abs(ex) > 9) {
      const back = Math.atan2(-uy, -ux);
      powers.sunSpot(this, o, ex, ey, z + 0.2, wide * fl); g.put(CELL.dot, ex, ey, z + 0.18, 1.9 * wide, 1.9 * wide, 0, c, 0.45, 1.3); g.put(CELL.dot, ex, ey, z + 0.22, 0.5 * wide, 0.5 * wide, 0, this.W, 1, 3.5);
      g.emit(S.spit, ex, Math.max(0.05, ey), z + 0.1, this.rate(110 * this.many, dt), this.c.copy(c).lerp(this.W, 0.3), back, 1.15); g.emit(S.mote, ex, ey, z, this.rate(40 * this.many, dt), c, back, 0.8);
      this.soft.emit(S.trailDust, ex, Math.max(0.1, ey), 0, this.rate(16, dt), this.smoke, UP, 0.9);
      if (struck === 2) { this.decals.emit(S.scorch, ex, 0.013, 0.02, this.rate(26, dt), this.dark, 0, 0.75 * wide); g.emit(S.scorchHot, ex, 0.02, 0.02, this.rate(40, dt), c, 0, 1.1 * wide); if (Math.random() < dt * 14) this.rubble(ex, 0.05, 0.1, 2, this.stone, 4.5, 0.06, UP, 1.6); }
    } else g.put(CELL.dot, ex, ey, z, 1.3 * wide, 1.3 * wide, 0, c, 0.6);
    // Sparks shed along the way.
    const q = Math.random(); g.emit(S.mote, sx + (ex - sx) * q, sy + (ey - sy) * q, z, this.rate(36 * this.many, dt), c, UP, 0.55);
    this.steady(ex, Math.max(0.5, ey), 0.9, c, 2.6 * fl, 2.4); this.steady((sx + ex) / 2, (sy + ey) / 2, 0.9, c, 1.7 * fl, 2.8); this.steady(sx + ux * 0.6, sy, 0.8, c, 1.5 * fl, 1.5);
  }

  /** Tessel's line, from her wrist to the hook, or to the rival's chest while she hauls them in. */
  private line(o: number, pulling: boolean, x: number, y: number, dt: number) {
    const c = this.glowC[o], g = this.glow, h = this.at(o, 'handR', this.a);
    pulling ||= this.rivalPulled[o];
    if (pulling) { const r = this.at(1 - o, 'chest', this.b); x = r.x; y = r.y; }
    const a = Math.atan2(y - h.y, x - h.x), z = h.z + 0.08;
    this.ribbons[o].set(h.x, h.y, z, x, y, z, 0.3, 1, 1, pulling ? 0.035 : 0.012);
    this.hooks.put(this.place(x - Math.cos(a) * 0.12, y - Math.sin(a) * 0.12, z, this.time * (pulling ? 0 : 14), 0, a, pulling ? 1.5 : 1.25), c);
    g.put(CELL.hex, h.x, h.y, z + 0.05, 0.42, 0.42, this.time * 5, c, 0.9, 1.8); g.put(CELL.dot, h.x, h.y, z, 0.9, 0.9, 0, c, 0.6, 1.5);
    g.put(CELL.dot, x, y, z + 0.05, 1.0, 1.0, 0, c, 0.5, 1.3);
    if (pulling) { g.put(CELL.hex, x, y, z + 0.25, 0.72, 0.72, -this.time * 3, c, 0.5, 1.2); g.put(CELL.ring, x, y, z + 0.1, 1.3, 1.3, 0, c, 0.3); g.emit(S.streakLight, x, y, z, this.rate(40, dt), c, a, 0.7); this.dustPuffRate(x, a, dt); }
    this.steady(x, y, 0.6, c, 1.1, 1.6);
  }
  private rivalPulled = [false, false];
  private dustPuffRate(x: number, a: number, dt: number) { this.soft.emit(S.dust, x, 0.1, 0, this.rate(18, dt), this.dust, a, 0.7); }

  /** Exhaust and glow under a hero who hangs in the air. */
  hover(who: number, dt: number) {
    const c = this.glowC[who], g = this.glow;
    for (const n of ['footL', 'footR'] as const) { const f = this.at(who, n, this.a); powers.lift(this, who, f.x, f.y, f.z, dt); }
    const f = this.at(who, 'footL', this.a);
    g.put(CELL.dot, f.x, Math.max(0.1, f.y - 0.1), 0, 2.4, 1.1, 0, c, 0.4); powers.liftFloor(this, who, f.x, f.y);
    this.steady(f.x, f.y - 0.3, 0.4, c, 1.1, 1.9);
  }
  /** Fast travel (dash, charge, dive): a rush of streaks behind the hero. */
  rush(who: number, vx: number, dt: number) {
    const p = this.at(who, 'chest', this.a);
    powers.wake(this, who, p.x, p.y, p.z, vx > 0 ? Math.PI : 0, dt);
    if (p.y < 2) this.soft.emit(S.dust, p.x - Math.sign(vx) * 0.3, 0.1, 0, this.rate(14 * this.many, dt), this.dust, vx > 0 ? Math.PI : 0, 0.75);
  }

  // ---------------------------------------------------------- stage objects

  private readonly amber = new THREE.Color('#ffb03a'); private readonly cyan = new THREE.Color('#8fc4ff'); private readonly pale = new THREE.Color('#dfe8f0');

  /** Contact shadow of an object. */
  blob(x: number, w: number, a: number) { this.decals.put(CELL.blob, x, 0.013, -0.02, w, w * 0.6, 0, this.dark, a, 1, true); }
  /** An object is back in its place. */
  appear(x: number, y: number) { this.glow.emit(S.rim, x, y, 0.3, 1, this.amber, 0, 0.8); this.glow.emit(S.mote, x, y, 0.2, this.count(12), this.amber, UP, 1); this.dustPuff(x, 5, 0.8); }
  /** Picked up: a small flash in the hero's colour. */
  pickUp(who: number, x: number, y: number) { const c = this.glowC[who]; this.glow.emit(S.rim, x, y, 0.4, 1, c, 0, 0.9); this.glow.emit(S.glint, x, y, 0.45, 1, this.W, 0.4, 0.9); this.dustPuff(x, 6, 0.8); }
  /** Let fly. */
  hurl(who: number, x: number, y: number, dir: number) { const c = this.glowC[who], a = dir > 0 ? 0.1 : Math.PI - 0.1; this.glow.emit(S.shock, x, y, 0.35, 1, c, a, 1.2); this.glow.emit(S.streakHeavy, x, y, 0.3, this.count(12), c, a, 0.8); this.soft.emit(S.skid, x, 0.1, 0.1, this.count(6), this.dust, a, 0.8); this.light(x, y, 0.8, c, 1.8, 2, 0.18); }
  /** The wake of a thrown object. */
  propTrail(x: number, y: number, vx: number, vy: number, owner: number, dt: number) {
    const a = Math.atan2(vy, vx || 0.01), c = owner >= 0 ? this.glowC[owner] : this.amber, ux = Math.cos(a), uy = Math.sin(a);
    this.glow.put(CELL.streak, x - ux * 0.85, y - uy * 0.85, -0.15, 2.3, 1.15, a, c, 0.5, 1.6); this.glow.put(CELL.dot, x, y, -0.2, 1.7, 1.7, 0, c, 0.28);
    for (const s of [-1, 1]) this.glow.put(CELL.streak, x - ux * 0.7 - uy * s * 0.36, y - uy * 0.7 + ux * s * 0.36, 0.1, 1.7, 0.09, a, this.W, 0.6, 1.4);
    this.soft.emit(S.trailDust, x, y, -0.1, this.rate(26, dt), this.dust, a + Math.PI, 0.7); this.steady(x, y, 0.7, c, 0.9, 1.5);
  }
  /** A struck barrel slides: sparks where it scrapes, a fuse that spits faster and faster. */
  fuse(x: number, top: number, foot: number, vx: number, u: number, dt: number) {
    const dir = Math.sign(vx) || 1, g = this.glow, v = Math.min(1, Math.abs(vx) / 5);
    if (foot < 0.1) { g.emit(S.metal, x - dir * 0.2, 0.05, 0.25, this.rate(90 * v * this.many, dt), this.flame, dir > 0 ? Math.PI - 0.3 : 0.3, 0.6); this.soft.emit(S.skid, x, 0.08, 0, this.rate(16 * v, dt), this.dust, dir > 0 ? Math.PI : 0, 0.5); }
    g.emit(S.spit, x + 0.12, top + 0.06, 0.1, this.rate((30 + 70 * u) * this.many, dt), this.flame, UP, 0.45 + 0.3 * u); g.put(CELL.dot, x + 0.12, top + 0.05, 0.12, 0.5 + 0.5 * u, 0.5 + 0.5 * u, 0, this.flame, 0.9, 1.8); g.put(CELL.glint, x + 0.12, top + 0.05, 0.16, 0.6 + 0.5 * u, 0.6 + 0.5 * u, this.time * 9, this.W, 0.9, 2.5);
    this.soft.emit(S.rocketSmoke, x + 0.1, top + 0.1, -0.05, this.rate(16, dt), this.smoke, UP, 1); this.steady(x, top, 0.7, this.flame, 1 + 1.6 * u, 1.8);
  }
  /** Struck into motion. */
  knockLoose(x: number, y: number, dir: number, who: number) { const a = dir > 0 ? 0.1 : Math.PI - 0.1; this.glow.emit(S.burst, x, y, 0.4, 1, this.flame, a, 1.1); this.glow.emit(S.metal, x, y, 0.35, this.count(18), this.c.copy(this.flame).lerp(this.W, 0.4), a, 0.9); this.glow.emit(S.shock, x, y, 0.36, 1, this.glowC[who], a, 1); this.light(x, y, 0.9, this.flame, 2.2, 2.2, 0.2); }
  /** A thrown object goes to pieces. */
  smash(x: number, y: number, skin: string) {
    const col = skin === 'lifering' ? this.c.set('#a8401f') : skin === 'cardoor' ? this.c.set('#3f5058') : skin === 'speaker' ? this.c.set('#26262a') : skin === 'strapbox' ? this.c.set('#6e5a40') : this.c.set('#8d9192');
    this.rubble(x, y, 0.1, 20, col, 6.5, 0.17, UP, 3.4); this.rubble(x, y, 0.1, 8, this.metal, 7, 0.1, UP, 3); this.glow.emit(S.star, x, y, 0.45, 1, this.W, 0, 0.8); this.glow.emit(S.metal, x, y, 0.4, this.count(24), this.amber, UP, 1); this.glow.emit(S.ring, x, y, 0.35, 1, this.amber, 0, 0.9);
    if (skin === 'speaker') this.glow.emit(S.spit, x, y, 0.3, this.count(18), this.flame, UP, 0.8); if (skin === 'cardoor') this.glow.emit(S.shard, x, y, 0.4, this.count(14), this.pale, UP, 0.7);
    this.soft.emit(S.dustBig, x, Math.max(0.3, y), 0, this.count(9), this.dust, UP, 0.8); this.light(x, y, 0.9, this.amber, 2.2, 2.4, 0.2);
  }
  /** A barrel (fire) or a canister (freezing coolant) goes up. */
  explode(x: number, y: number, cold: boolean) {
    const g = this.glow, n = (v: number) => this.count(v), hot = cold ? this.cyan : this.flame, Y = Math.max(0.5, y), calm = this.core.reducedMotion;
    g.emit(S.flash, x, Y, 0.45, 1, hot, 0, calm ? 2.6 : 4.4); g.emit(S.star, x, Y, 0.5, 1, this.W, 0, 2.7); g.emit(S.bigRing, x, Y, 0.35, 1, hot, 0, 1.4); g.emit(S.rim, x, Y, 0.42, 1, this.W, 0, 2.2); g.emit(S.floorRing, x, 0.03, 0, 1, hot, 0, 1.7);
    if (cold) { g.emit(S.shard, x, Y, 0.4, n(38), this.c.copy(this.cyan).lerp(this.W, 0.5), UP, 1.4); g.emit(S.mote, x, Y, 0.3, n(40), hot, UP, 2.2); this.soft.emit(S.dustBig, x, 0.4, 0.1, n(14), this.c.copy(this.pale).multiplyScalar(0.55), UP, 1.5); this.soft.emit(S.trailDust, x, 0.6, -0.1, n(8), this.c, UP, 2); }
    else { g.emit(S.fire, x, Y, 0.25, n(26), this.flame, UP, 1.7); g.emit(S.fire, x, Y + 0.3, 0.35, n(10), this.amber, UP, 1.1); this.soft.emit(S.black, x, Y + 0.5, -0.1, n(18), this.smoke, UP, 1.5); this.soft.emit(S.dustBig, x, 0.2, 0.15, n(14), this.dust, UP, 1.2); }
    g.emit(S.shower, x, Y, 0.35, n(34), hot, UP, 1.6); g.emit(S.metal, x, Y, 0.35, n(26), this.c.copy(hot).lerp(this.W, 0.4), UP, 1.2);
    this.rubble(x, Y, 0.1, 22, cold ? this.pale : this.c.set('#a03020'), 9.5, 0.17, UP, 3); this.rubble(x, 0.2, 0.1, 10, this.stone, 7, 0.12, UP, 2);
    this.decals.emit(S.scorch, x, 0.014, 0, 1, cold ? this.c.copy(this.pale).multiplyScalar(0.7) : this.dark, 0, 3.3); g.emit(S.scorchHot, x, 0.02, 0.02, 3, hot, 0, 3.4); this.crack(x, 3, hot);
    this.light(x, Y + 0.4, 0.9, hot, calm ? 3.5 : 8, 4.4, 0.55); this.light(x, 3, -1.5, hot, calm ? 1.5 : 4, 6, 0.6);
  }
  /** A hazard is about to go: what leaks out first. */
  hazardWarn(skin: string, x: number, R: number, u: number, dt: number) {
    const g = this.glow, X = x + (Math.random() - 0.5) * 2 * R;
    if (skin === 'steamvent') { this.soft.emit(S.rocketSmoke, X, 0.1, 0.1, this.rate(12 + 50 * u, dt), this.pale, UP, 1.2 + 2 * u); this.steady(x, 0.3, 0.6, this.amber, 0.3 + 0.9 * u, 1.6); }
    else if (skin === 'sparkjet') { g.emit(S.spit, x + Math.round(Math.random() * 2 - 1) * 0.62 * R, 0.12, 0.1, this.rate((14 + 70 * u) * this.many, dt), this.amber, UP, 0.5 + 0.4 * u); this.steady(x, 0.3, 0.6, this.amber, 0.4 + 1.2 * u, 1.6); }
    else if (skin === 'breaker') { this.soft.emit(S.rocketSmoke, X, 0.12, -0.5, this.rate(10 + 55 * u, dt), this.pale, UP, 0.9 + 1.9 * u); g.emit(S.streakLight, X, 0.05, -0.3, this.rate((10 + 60 * u) * this.many, dt), this.pale, UP, 0.25 + 0.5 * u); this.steady(x, 0.9, -0.4, this.amber, 0.3 + 0.9 * u, 1.6); }
    else if (skin === 'livewire') { this.wire(x, R, 0.2 + 0.4 * u, 1); this.steady(x, 0.4, 0.4, this.cyan, 0.3 + 1.1 * u, 1.7); }
    else { this.coil(x, R, 0.25 + 0.45 * u, 1); this.steady(x, 0.4, 0.6, this.cyan, 0.3 + 1.2 * u, 1.7); }
  }
  /** It fires. */
  hazardOn(skin: string, x: number, R: number, dt: number) {
    const g = this.glow, X = x + (Math.random() - 0.5) * 1.7 * R;
    if (skin === 'steamvent') { this.soft.emit(S.dustBig, X, 0.5, 0.2, this.rate(26 * this.many, dt), this.pale, UP, 0.8); g.emit(S.streakLight, X, 0.2, 0.2, this.rate(50 * this.many, dt), this.pale, UP, 0.9); this.steady(x, 1.2, 0.8, this.pale, 1.5, 2.2); }
    else if (skin === 'sparkjet') { for (let i = -1; i <= 1; i++) { g.emit(S.metal, x + i * 0.62 * R, 0.15, 0.15, this.rate(60 * this.many, dt), this.amber, UP, 1.15); g.put(CELL.dot, x + i * 0.62 * R, 0.25, 0.2, 1.1, 1.1, 0, this.amber, 0.7, 1.8); } g.emit(S.mote, X, 1.6, 0.1, this.rate(30 * this.many, dt), this.amber, UP, 1); this.steady(x, 1.3, 0.9, this.amber, 3, 2.6); }
    else if (skin === 'breaker') { this.soft.emit(S.dustBig, X, 0.5, 0.3, this.rate(20 * this.many, dt), this.pale, UP, 1.0); this.soft.emit(S.rocketSmoke, X, 1.6, 0.2, this.rate(18 * this.many, dt), this.pale, UP, 1.6); g.emit(S.streakLight, X, 0.7, 0.4, this.rate(170 * this.many, dt), this.pale, UP, 1.0); }
    else if (skin === 'livewire') { this.wire(x, R, 1, this.low ? 2 : 4); g.emit(S.metal, X, 0.1, 0.2, this.rate(80 * this.many, dt), this.c.copy(this.cyan).lerp(this.W, 0.5), UP, 0.8); this.steady(x, 1.4, 0.7, this.cyan, 2.4, 2.6); }
    else { this.coil(x, R, 0.8, this.low ? 3 : 4); g.emit(S.metal, X, 0.1, 0.2, this.rate(60 * this.many, dt), this.cyan, UP, 0.7); this.steady(x, 0.9, 0.8, this.cyan, 2.1, 2.4); }
  }
  /** The Night Line's contact wire strikes through to the plate on the roof. While it only builds up (`k` below 1) short arcs feel their way down from it. */
  private wire(x: number, R: number, k: number, n: number) {
    const beat = this.core.reducedMotion ? 1 : Math.floor(this.time * 11), top = 3.45, tz = -1.9;
    for (let i = 0; i < n; i++) {
      const h = Math.sin(beat * 31.7 + i * 17.3) * 0.5 + 0.5, q = Math.sin(beat * 13.1 + i * 7.7) * 0.5 + 0.5, s = beat * 5 + i * 37 + x, X = x + (h - 0.5) * 1.5 * R;
      if (k > 0.99) this.arcs.arc(X, top, tz, x + (q - 0.5) * 1.8 * R, 0.08, 0.1, i ? 0.14 : 0.24, 0.16, i ? 1 : 3, s, i ? 0.6 : 1, this.cyan);
      else { this.arcs.arc(X, top, tz, X + (q - 0.5) * 0.5, top - 0.5 - 1.6 * k, tz + 0.3, 0.16, 0.2, 1, s, k, this.cyan); this.arcs.arc(x + (q - 0.5) * 1.5 * R, 0.08, -0.4, x + (h - 0.5) * 1.6 * R, 0.1 + 0.6 * k, -0.3, 0.12, 0.16, 0, s + 5, k, this.cyan); }
    }
  }
  /** Arcs between the ends of the floor coil. They hold for a few frames, so they live without flickering. */
  private coil(x: number, R: number, k: number, n: number) {
    const beat = this.core.reducedMotion ? 1 : Math.floor(this.time * 11);
    for (let i = 0; i < n; i++) {
      const h = Math.sin(beat * 31.7 + i * 17.3) * 0.5 + 0.5, q = Math.sin(beat * 13.1 + i * 7.7) * 0.5 + 0.5, s = beat * 5 + i * 37 + x;
      if (i % 2 === 0) this.arcs.arc(x - R * 0.86, 0.62, -0.5, x + R * 0.86, 0.62, -0.5, 0.12 + 0.2 * k, 0.16 + 0.1 * h, k > 0.6 ? 3 : 0, s, k, this.cyan);
      else this.arcs.arc(x + (h - 0.5) * 1.6 * R, 0.08, 0.1, x + (q - 0.5) * 1.8 * R, 0.4 + 1.7 * k * q, 0.15, 0.22 * k, 0.24, 2, s, k, this.cyan);
    }
  }

  // ---------------------------------------------------------- clash, burst, taunt, finale

  /** Two powers lean on each other: `k` 0…1 grows with the time it goes on. */
  clashHold(x: number, y: number, shift: number, k: number, dt: number) {
    const g = this.glow, [a, b] = this.glowC, beat = Math.floor(this.time * 12), n = this.low ? 2 : 4;
    for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, an = Math.sin(beat * 9.1 + i * 13) * 1.3, R = 0.7 + 0.8 * k + 0.3 * Math.sin(beat * 3.3 + i); if (this.keys[s < 0 ? 0 : 1] === 'thunderhead') this.arcs.arc(x + shift * 0.2, y, 0.25, x + s * Math.cos(an) * R, y + Math.sin(an) * R, 0.2, 0.14 + 0.14 * k, 0.22, 1, beat * 7 + i * 31, 0.45 + 0.5 * k, s < 0 ? a : b); }
    g.emit(S.metal, x, y, 0.35, this.rate((40 + 90 * k) * this.many, dt), this.c.copy(this.flame).lerp(this.W, 0.5), UP, 0.7 + 0.4 * k);
    for (const [s, c] of [[-1, a], [1, b]] as const) { powers.wake(this, s < 0 ? 0 : 1, x + s * 0.3, y, 0.1, s > 0 ? 0 : Math.PI, dt * (0.7 + 0.8 * k)); g.put(CELL.dot, x + s * 0.4, y, 0, 0.9, 1.3, 0, c, 0.15 + 0.15 * k); this.soft.emit(S.skid, x + s * 0.8, 0.08, 0.05, this.rate(5 + 12 * k, dt), this.dust, s > 0 ? 0 : Math.PI, 0.55); }
    g.put(CELL.glint, x + shift * 0.2, y, 0.42, 0.8 + 0.5 * k, 0.8 + 0.5 * k, 0.2 * Math.sin(this.time * 5), this.W, 0.7, 1.6); g.put(CELL.dot, x, y, 0.3, 1.1 + 0.5 * k, 1.1 + 0.5 * k, 0, this.c.copy(a).lerp(b, 0.5), 0.22);
    if (Math.random() < dt * (3 + 9 * k)) this.rubble(x + (Math.random() - 0.5) * 2, 0.08, 0.1, 2, this.stone, 3 + 2 * k, 0.07, UP, 0.8);
    this.steady(x - 0.4, y, 0.9, a, 0.7 + 0.6 * k, 1.8); this.steady(x + 0.4, y, 0.9, b, 0.7 + 0.6 * k, 1.8);
  }
  clashStart(x: number, y: number) { const g = this.glow; g.emit(S.star, x, y, 0.5, 1, this.W, 0, 1.5); g.emit(S.rim, x, y, 0.5, 1, this.W, 0, 1.7); g.emit(S.metal, x, y, 0.45, this.count(34), this.c.copy(this.flame).lerp(this.W, 0.5), UP, 1.2); g.emit(S.floorRing, x, 0.03, 0, 1, this.flame, 0, 1); this.dustPuff(x, 10, 1.3); this.light(x, y, 1, this.W, 4, 3, 0.25); }
  /** One good shove by `who`, towards `dir`. */
  clashShove(x: number, y: number, dir: number, who: number) { const c = this.glowC[who], a = dir > 0 ? 0 : Math.PI; this.glow.emit(S.shock, x + dir * 0.25, y, 0.4, 1, c, a, 1.25); this.glow.emit(S.jabStreak, x, y, 0.4, this.count(8), c, a, 1); }
  /** Somebody gives way: everything that was held back goes over them. */
  clashBreak(x: number, y: number, dir: number, who: number) {
    const g = this.glow, c = who > 1 ? this.flame : this.glowC[who], a = dir > 0 ? 0 : Math.PI, both = who > 1;
    g.emit(S.flash, x, y, 0.45, 1, c, 0, 1.5); g.emit(S.star, x, y, 0.5, 1, this.W, 0, 1.1); g.emit(S.bigRing, x, y, 0.35, 1, c, 0, 1.5);
    for (const d of both ? [0, Math.PI] : [a]) { g.emit(S.burst, x, y, 0.5, 1, c, d, 2.6); g.emit(S.shock, x, y, 0.45, 1, c, d, 2.4); g.emit(S.streakHeavy, x, y, 0.4, this.count(34), c, d, 1.5); this.soft.emit(S.skid, x, 0.12, 0.1, this.count(16), this.dust, d, 1.6); this.rubble(x, 0.15, 0.1, 10, this.stone, 8, 0.1, d === 0 ? 0.5 : Math.PI - 0.5, 0.9); }
    this.crack(x, 2.6, c); this.light(x, y, 1, c, 3, 3.2, 0.3);
  }
  /** Out of a combo with a shockwave (the dome is the stage's: forces.ts). */
  breakFree(who: number, x: number, y: number) {
    const g = this.glow, c = this.glowC[who]; g.emit(S.flash, x, y + 1, 0.4, 1, c, 0, 2.6); g.emit(S.star, x, y + 1, 0.45, 1, this.W, 0, 1.3); g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 1.8);
    for (const d of [0, Math.PI]) { this.soft.emit(S.skid, x, 0.12, 0.1, this.count(16), this.dust, d, 1.7); g.emit(S.streakHeavy, x, y + 0.9, 0.3, this.count(16), c, d, 1.2); this.rubble(x, 0.12, 0.1, 7, this.stone, 7, 0.09, d === 0 ? 0.6 : Math.PI - 0.6, 0.9); }
    for (const d of [0, Math.PI]) powers.impactMark(this, who, x + Math.cos(d) * 0.6, y + 1.05, d, 1.2);
    this.crack(x, 2.4, c); this.light(x, y + 1, 1, c, 4.5, 3.4, 0.35);
  }
  /** Showing off: a ring of light at the feet, then a flourish when it pays. */
  taunt(who: number, done: boolean) {
    const c = this.glowC[who], p = this.at(who, 'chest', this.a), g = this.glow;
    if (!done) { g.emit(S.floorRing, p.x, 0.03, 0, 1, c, 0, 0.7); g.emit(S.rise, p.x, 0.2, 0, this.count(12), c, UP, 0.9); this.light(p.x, 0.8, 0.8, c, 1.2, 2, 0.4); return; }
    g.emit(S.rim, p.x, p.y, 0.3, 1, c, 0, 1.4); g.emit(S.glint, p.x, p.y + 0.8, 0.4, 1, this.W, 0, 1.3); powers.opening(this, who, p.x, Math.max(0, p.y - 1.2), 1, false); powers.impactMark(this, who, p.x, p.y + 0.55, UP, 1.1); this.light(p.x, p.y, 0.9, c, 2.6, 2.6, 0.4);
  }
  /** Pressed too early: a cough of smoke and a few dull sparks at the hand. */
  fizzle(who: number) { const h = this.at(who, 'handR', this.a); this.soft.emit(S.rocketSmoke, h.x, h.y, h.z + 0.1, this.count(5), this.pale, UP, 1.4); this.glow.emit(S.spit, h.x, h.y, h.z + 0.15, this.count(6), this.c.copy(this.glowC[who]).multiplyScalar(0.5), UP, 0.45); this.glow.emit(S.shield, h.x, h.y, h.z + 0.2, 1, this.c.copy(this.pale).multiplyScalar(0.35), 0, 0.35); }

  /** How far the stage has fallen silent for the finale (set by the stage each frame): lights down, one spotlight left. */
  hush = 0;
  private spotlight(k: number, xs: ArrayLike<number>) {
    const m = (xs[0] + xs[1]) / 2, w = Math.max(3.4, Math.abs(xs[0] - xs[1]) + 2.6), beat = this.core.reducedMotion ? 0 : Math.pow(Math.max(0, Math.sin(this.time * 6.3)), 6);
    this.glow.put(CELL.shaft, m, 3.4, -0.9, w * 1.25, 7.2, Math.PI, this.W, 0.34 * k, 1); this.glow.put(CELL.dot, m, 0.02, 0, w * 1.7, w * 0.75, 0, this.W, (0.3 + 0.06 * beat) * k, 1, true);
    this.glow.put(CELL.rim, m, 0.025, 0, w * (1 + 0.06 * beat), w * 0.42 * (1 + 0.06 * beat), 0, this.amber, (0.25 + 0.45 * beat) * k, 1.4, true);
    this.steady(m, 3.2, 1.6, this.W, 1.5 * k, 3);
  }
  /** Drawn from both heroes' places while the finale lasts. */
  finaleLight(xs: ArrayLike<number>) { if (this.hush > 0.02) this.spotlight(this.hush, xs); }
  /** One of the blows before the last: harder than anything in the round. */
  finisherHit(x: number, y: number, dir: number, who: number, k = 1, kind?: FinaleFx) {
    const c = this.glowC[who]; this.hit(x, y, dir, 0.15, k > 0.7 ? HIT.heavy | HIT.ender : HIT.heavy, c);
    if (k > 0.7) this.glow.emit(S.rim, x, y, 0.5, 1, this.W, 0, 1.2 * k);
    this.finaleBurst(kind, x, y, dir, who, k);
  }
  /** What a hero's own power adds to a blow of the finishing sequence. */
  finaleBurst(kind: FinaleFx | undefined, x: number, y: number, dir: number, who: number, k: number) {
    const g = this.glow, c = this.glowC[who], a = dir > 0 ? 0.15 : Math.PI - 0.15, n = (v: number) => this.count(v * k), Y = Math.max(0.3, y), own = this.keys[who];
    if (kind) powers.impactMark(this, who, x, Y, a, 0.8 + 0.4 * k);
    // (a borrowed set of moves, not a borrowed power)
    if ((own === 'raze' && kind === 'stone') || (own === 'strait' && kind === 'cannon') || (own === 'quip' && kind === 'wind')) return;
    switch (kind) {
      case 'stone': this.rubble(x, Y, 0.2, 14 * k, this.stone, 5.5, 0.09, a, 1.8); this.soft.emit(S.skid, x, Y, 0.2, n(8), this.dust, a, 1); g.emit(S.shower, x, Y, 0.4, n(10), c, UP, 0.9); break;
      case 'ground': this.floorSlam(x, c, 1.15 * k); g.emit(S.rise, x, 0.2, 0.1, n(24), c, UP, 1.2); break;
      case 'strike': this.strike(x, who, 0.85 * k); this.shock(who, x, Y, k); break;
      case 'bolt': this.shock(who, x, Y, k); break;
      case 'cannon': g.emit(S.star, x - dir * 0.3, Y, 0.45, 1, c, 0, 1.5 * k); g.emit(S.shock, x, Y, 0.42, 1, c, a, 1.7 * k); g.emit(S.streakHeavy, x, Y, 0.4, n(26), c, a, 1.5); this.soft.emit(S.trailDust, x, Y, 0, n(8), this.smoke, a, 1.3); this.light(x, Y, 0.9, c, 4 * k, 3, 0.25); break;
      case 'light': g.emit(S.star, x, Y, 0.45, 1, c, 0, 1.2 * k); g.emit(S.ring, x, Y, 0.4, 1, c, 0, 1.2 * k); g.emit(S.shower, x, Y, 0.4, n(18), c, UP, 1.1); this.light(x, Y, 0.9, c, 3 * k, 3, 0.25); break;
      case 'ember': g.emit(S.fire, x, Y, 0.25, n(7), this.flame, UP, 0.75 * k); g.emit(S.shower, x, Y, 0.35, n(24), c, UP, 1.2); g.emit(S.rise, x, Y, 0.2, n(18), c, UP, 1.1); this.rubble(x - dir * 0.3, Y, 0.25, 5, this.pale, 3.5, 0.05, UP, 2.4); this.light(x, Y, 0.9, this.flame, 3 * k, 2.6, 0.3); break;
      case 'tile': g.emit(S.mote, x, Y, 0.3, n(26), c, a, 1.4); this.rubble(x, Y, 0.2, 9 * k, this.metal, 5, 0.05, a, 2); g.emit(S.ring, x, Y, 0.4, 1, c, 0, 1 * k); break;
      case 'fold': g.emit(S.ring, x, Y, 0.2, 1, c, 0, 1.4 * k); g.emit(S.flash, x, Y, 0.1, 1, c, 0, 1.3 * k); g.emit(S.mote, x, Y, 0.1, n(22), c, 0, 1.2); break;
      case 'wind': for (const s of [0.5, -0.4]) g.emit(S.streakLight, x, Y, 0.4, n(10), c, a + s, 1.2); g.emit(S.flare, x, Y, 0.45, 1, c, a + 0.6, 1 * k); break;
      case 'line': g.emit(S.metal, x, Y, 0.35, n(14), this.c.copy(this.flame).lerp(this.W, 0.4), UP, 0.8); break;
    }
  }
  /** A thing that is not a projectile of the simulation, drawn like one for the finishing sequence. */
  private readonly prop: Slot = { id: 1, kind: 'beam', owner: 0, age: 0, x: 0, y: 0, vx: 0, vy: 0, grav: 0, size: 1, seed: 1.7, done: false, seen: true, big: false } as Slot;
  /** What goes on between the blows: `t` ticks into the sequence; `x`, `y` the rival's chest as drawn. */
  finaleAir(who: number, key: FinaleKey, t: number, hits: readonly number[], x: number, y: number, state: DuelState, dt: number) {
    const last = hits[hits.length - 1], c = this.glowC[who], g = this.glow, v = this.prop, near = Math.max(0, Math.min(1, (t - hits[hits.length - 2]) / (last - 6 - hits[hits.length - 2])));
    v.owner = who; v.done = false;
    switch (key) {
      // The floor stands up where he stamped, and goes back down.
      case 'ironroot': { const q = t - hits[3]; if (q > 0 && q < 22) { v.kind = 'spike'; v.age = q / 60; v.y = 0; for (const [o, h] of [[0, 1], [-0.34, 0.6], [0.36, 0.7]]) { v.x = x + o; v.seed = 1.7 + o * 9; v.size = 0.95 * h * Math.min(1, q / 3) * (1 - Math.max(0, (q - 13) / 9)); this.draw(v, state, dt); } } break; }
      case 'kiln': if (t > hits[3] && t < last) { const p = this.at(who, 'chest', this.a); g.emit(S.rise, p.x, p.y, 0.2, this.rate((20 + 90 * near) * this.many, dt), this.flame, UP, 0.8 + 0.5 * near); g.put(CELL.dot, p.x, p.y, 0.1, 1.6 + near, 1.8 + near, 0, c, 0.12 + 0.35 * near, 1.2); this.steady(p.x, p.y, 0.8, this.flame, 0.6 + 2 * near, 2.4); } break;
      case 'zephyra': if (t > hits[4] + 6 && t < last) { g.emit(S.streakLight, x + (Math.random() - 0.5) * 1.2, y + (Math.random() - 0.5) * 1.4, 0.2, this.rate(16 * this.many, dt), c, Math.random() * 6.28, 0.6); g.emit(S.mote, x, y, 0.3, this.rate(26 * this.many, dt), c, UP, 0.7); } break;
      case 'helia': {
        const p = this.at(who, 'chest', this.a);
        if (t > hits[3] + 10 && t < last) { const R = 2.6 * (1 - near) + 0.3; for (let i = 0; i < 3; i++) { const q = this.time * 2.2 + i * 2.09; g.put(CELL.streak, p.x + Math.cos(q) * R, p.y + Math.sin(q) * R * 0.7, -0.1, 1.1, 0.22, q, c, 0.35 + 0.4 * near, 1.8); } g.put(CELL.dot, p.x, p.y, -0.15, 1.2 + 2.6 * near, 1.2 + 2.6 * near, 0, c, 0.15 + 0.4 * near, 1.5); this.steady(p.x, p.y, 1, c, 0.8 + 2.4 * near, 3); }
        if (t > last && t < last + 9) { const e = this.at(who, 'eyes', this.b), L = Math.hypot(x - e.x, y - e.y) + 0.4; v.kind = 'beam'; v.age = 1; v.x = e.x; v.y = e.y; v.vx = (x - e.x) / L; v.vy = (y - 0.25 - e.y) / L; v.size = L + 1.2; this.drawBeam(v, state, dt); }
        break;
      }
      case 'foldwalker': for (const at of [31, 50, 72, 98]) if (t >= at - 2 && t < at + 10) { const u = (t - at + 2) / 12, p = this.at(who, 'chest', this.a); g.put(CELL.slit, p.x, p.y, -0.1, 1.1 * (1 - u), 2.7 * (1 - u * 0.5), 0, c, 0.9 * (1 - u), 2.2); g.put(CELL.dot, p.x, p.y, -0.12, 1.2, 2.4, 0, c, 0.4 * (1 - u)); } break;
      case 'tessel': if (t > 103 && t <= last + 1) this.line(who, t > 105, x, y, dt); if (t > hits[3] + 8 && t <= last + 1) { v.kind = 'swarm'; v.age = (t - hits[3] - 8) / 60; v.x = x; v.y = y; v.vx = 0.01; this.draw(v, state, dt); } break;
      case 'ramjack': if (t > hits[4] + 27 && t < last + 6) { const b = this.at(who, 'back', this.a); g.emit(S.exhaust, b.x, b.y - 0.2, b.z, this.rate(70 * this.many * (0.4 + near), dt), c, state.fighters[who].facing > 0 ? Math.PI + 0.35 : -0.35); g.emit(S.spit, b.x, b.y, b.z, this.rate(40 * near, dt), this.flame, UP, 0.7); this.soft.emit(S.rocketSmoke, b.x, b.y - 0.3, b.z - 0.1, this.rate(16, dt), this.dust, UP, 0.9); this.steady(b.x, b.y, 0.5, c, 0.8 + 1.6 * near, 2); } break;
      case 'thunderhead': if (t > hits[3] + 12 && t < last - 14 && Math.random() < dt * 7) this.hail(who, 0.7); break;
      default: break;
    }
  }
  /** The last blow of the match. */
  lastBlow(x: number, y: number, dir: number, who: number) {
    const g = this.glow, c = this.glowC[who], n = (v: number) => this.count(v), a = dir > 0 ? 0.15 : Math.PI - 0.15, Y = Math.max(0.8, y);
    g.emit(S.flash, x, Y, -0.4, 1, c, 0, 2.6); g.emit(S.star, x, Y, -0.3, 1, c, 0, 1.6); g.emit(S.burst, x, Y, -0.35, 1, c, a, 4.2); g.emit(S.shock, x, Y, 0.45, 1, c, a, 3.2);
    g.emit(S.rim, x, Y, 0.5, 1, this.W, 0, 3); g.emit(S.bigRing, x, Y, 0.35, 1, c, 0, 2.6); g.emit(S.ring, x, Y, 0.4, 1, c, 0, 2.4);
    g.emit(S.streakHeavy, x, Y, 0.4, n(36), c, a, 1.8); g.emit(S.metal, x, Y, 0.4, n(50), this.c.copy(c).lerp(this.W, 0.5), a, 1.4); g.emit(S.shower, x, Y, 0.4, n(40), c, UP, 1.9); g.emit(S.floorRing, x, 0.03, 0, 1, c, 0, 2.4); g.emit(S.rise, x, 0.3, 0, n(40), c, UP, 1.8);
    this.crack(x, 4.6, c); this.rubble(x, 0.2, 0.1, 30, this.stone, 9, 0.16, UP, 2.4); this.soft.emit(S.dustBig, x, 0.2, 0.1, n(22), this.dust, UP, 1.5); for (const d of [0, Math.PI]) this.soft.emit(S.skid, x, 0.12, 0.1, n(14), this.dust, d, 1.9);
    this.light(x, Y, 1, c, this.core.reducedMotion ? 1.8 : 2.8, 4, 0.5); this.light(x, 5, -2, c, this.core.reducedMotion ? 1.2 : 2.5, 7, 0.7);
  }

  /** So many this frame, for something that happens `n` times a second. */
  rate(n: number, dt: number) { const v = n * dt, k = Math.floor(v); return k + (Math.random() < v - k ? 1 : 0); }
  /** A light for this frame only. */
  steady(x: number, y: number, z: number, c: THREE.Color, k: number, r: number) { this.light(x, y, z, c, k, r, 1e-3); }

  // ---------------------------------------------------------- frame

  begin(dt: number, state: DuelState) {
    this.time += dt;
    this.glow.begin(dt); this.soft.begin(dt); this.decals.begin(dt); this.arcs.begin();
    for (const r of this.ribbons) r.mesh.visible = false;
    for (const o of [0, 1]) this.rivalPulled[o] = state.fighters[1 - o].state === 'pulled';
    for (const l of this.lights) if (l.life > 0) l.life -= dt;
    for (const k of this.chunks) {
      if (k.life <= 0) continue;
      k.life -= dt; k.vy -= 20 * dt; k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.rx += k.w * dt; k.ry += k.w * 0.7 * dt;
      const f = k.s * 0.5; if (k.y < f) { k.y = f; if (k.vy < -1.5) { k.vy *= -0.32; k.w *= 0.5; } else { k.vy = 0; k.w = 0; } k.vx *= 0.6; k.vz *= 0.6; }
      (this.odd[k.of]?.bits ?? this.rocks).put(this.place(k.x, k.y, k.z, k.rx, k.ry, 0, k.s * Math.min(1, k.life * 3)), k.c);
    }
  }

  /** Crown Art darkness, then hand everything to the graphics chip. Returns the stage brightness (1 = normal). */
  end(dt: number, camX: number): void {
    this.crownT = Math.max(0, this.crownT - dt);
    const on = this.crownT > 0.6 ? 1 : this.crownT > 0 ? 0.62 : 0;
    this.backK += (on - this.backK) * Math.min(1, dt * (on > this.backK ? 14 : 5));
    this.cellT = Math.max(0, this.cellT - dt);
    const cell = this.cell, sky = this.glowC[this.cellWho]; cell.step(dt, this.cellT > 0, sky, camX);
    if (cell.k > 0.3 && this.outdoors && dt > 0) {
      for (let i = this.rate(230 * cell.k * this.many, dt); i > 0; i--) this.glow.emit(S.rain, camX + (Math.random() - 0.5) * 11, 1.6 + Math.random() * 3.6, (Math.random() - 0.4) * 1.6, 1, this.c.copy(sky).lerp(this.W, 0.3), DOWN - 0.16, 1);
      for (let i = this.rate(40 * cell.k * this.many, dt); i > 0; i--) this.glow.emit(S.splash, camX + (Math.random() - 0.5) * 9, 0.02, (Math.random() - 0.4) * 1.8, 1, sky);
    }
    this.drawZaps(dt);
    this.u.uDim.value = (1 - 0.6 * this.backK) * (1 - 0.3 * this.dip) * (1 - 0.5 * cell.k) * (1 - 0.8 * this.hush);
    this.back.visible = this.backK > 0.02;
    if (this.back.visible) {
      const p = this.at(this.crownWho, 'chest', this.a), c = this.glowC[this.crownWho];
      this.back.position.x = camX; (this.backU.uC.value as THREE.Color).copy(c); (this.backU.uC2.value as THREE.Color).copy(this.second[this.crownWho]); const hz = LOOKS[this.keys[this.crownWho]].haze; (this.backU.uH.value as THREE.Vector4).set(hz[0], hz[1], this.calm ? 0 : hz[2], hz[3]); this.backU.uK.value = this.backK; (this.backU.uO.value as THREE.Vector2).set(p.x, p.y);
      this.glow.put(CELL.dot, p.x, p.y, -0.6, 3.4, 3.8, 0, c, 0.12 * this.backK, 1.1); powers.aura(this, this.crownWho, p.x, p.y, on, dt);
      this.steady(p.x, p.y + 0.3, 1.5, c, 1.7 * this.backK, 2.2);
    }
    this.whiteK = Math.max(0, this.whiteK - dt * 6);
    this.white.visible = this.whiteK > 0.01;
    ((this.white.material) as THREE.MeshBasicMaterial).opacity = this.whiteK * this.whiteK;

    // The three strongest lights go to the stage; the strongest also lights the heroes.
    const P = this.u.uFxPos.value, C = this.u.uFxCol.value, b = this.best;
    b.k = 0;
    for (let i = 0; i < FX_LIGHTS; i++) {
      let top: Glow | null = null, tk = 0.02;
      for (const l of this.lights) if (l.life > 0 && l.k > 0) { const k = l.k * (l.max < 0.01 ? 1 : l.life / l.max); if (k > tk) { tk = k; top = l; } }
      if (!top) { C[i].setRGB(0, 0, 0); P[i].set(0, -50, 0, 1); continue; }
      P[i].set(top.x, top.y, top.z, top.r); C[i].copy(top.c).multiplyScalar(tk * 0.75);
      if (!i) { b.x = top.x; b.y = top.y; b.z = top.z; b.k = tk; b.c.copy(top.c); }
      top.k = -top.k; // taken; put back below
    }
    for (const l of this.lights) { l.k = Math.abs(l.k); if (l.max < 0.01) l.life = 0; }
    for (const s of this.solids) s.end();
    this.glow.end(); this.soft.end(); this.decals.end(); this.arcs.end();
  }

  /** Forget everything in flight (new round, rematch). */
  clear() {
    for (const s of this.slots) s.id = -1;
    for (const l of this.lights) l.life = 0;
    for (const c of this.chunks) c.life = 0;
    this.glow.clear(); this.soft.clear(); this.decals.clear();
    for (const z of this.zaps) z.age = z.life = 0;
    this.cell.clear(); this.cellT = 0;
    this.beamT[0] = this.beamT[1] = 0; this.crownT = 0; this.whiteK = 0; this.dip = 0; this.hush = 0;
  }

  dispose() {
    this.white.removeFromParent();
    this.group.removeFromParent();
    for (const s of this.solids) s.mesh.dispose();
    this.bin.dispose();
  }
}
