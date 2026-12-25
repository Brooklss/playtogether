/**
 * Reactor Core: the containment hall under Halden. A column of light in three
 * counter-turning rings; arms and a crane that go on working around the fight;
 * falls of coolant; a blast door with a second chamber behind it.
 *   calm    teal, humming, everything in its rhythm
 *   tense   amber warnings, rings faster, steam from the joints
 *   climax  red alarm: strobes, the blast door jams open, lightning over the ceiling
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, along, haze, markStrip, panels, plumes, type Beacon, type Panel, type Plumes } from '../scenery';
import { CELL, rng } from '../sprites';
import { SetKit, tex, type Bake, type Lamp, type Paint } from '../stagekit';
import { Base, BURST, C, FALL_SPARK, FAR_SPARK, GLASS, JET, P, Parts, SIDES, STEAM, WALL, between, finish, step01, times } from './base';

const RING = 0, DOOR_L = 3, DOOR_R = 4, ARM = 5, TROLLEY = 11, CAGE = 12, WHEEL = 13, HEART = 14, FANS = 15, PARTS = 17;
const COL_Z = -11, DOOR_X = 8.6, WALL_Z = -18;
const ARMS = [{ x: -5.1, z: -7.6, f: 1 }, { x: 5.0, z: -7.9, f: -1 }] as const;
const SPIN = [1, -0.7, 0.5], RING_Y = [3.7, 5.0, 6.4];
const PIPES: [number, number, number][] = [[-7.6, 1.1, -6.6], [7.7, 1.1, -6.6], [-3.4, 0.8, -8.6], [3.4, 0.8, -8.6]];

export class Reactor extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.4, -0.8, -0.6), keyColor: '#dffcff', keyIntensity: 2.3,
    sky: '#5fb8c8', ground: '#1f6a5a', hemiIntensity: 1.0,
    rimDir: new THREE.Vector3(0.1, -0.2, 1), rimColor: '#35ffd0', rimIntensity: 3.6,
    edge: '#5fffe0', edgeStrength: 0.8, background: '#041014',
    env: ['#1a3a44', '#2ce0c0', '#0c2420'], finish: finish({ warmth: -0.06, bloom: 0.6 }), exposure: 1.05, dust: '#7a9a98', spark: '#c8fff0', hot: { rim: '#ff4028', edge: '#ff7a5c' },
    intro: { from: [8, 8.5, 6], at: [-3, 3, -14] },
  };
  private parts = new Parts(PARTS);
  private teal = C('#38ffd2'); private red = C('#ff3018'); private amber = C('#ff9a20'); private core2 = C('#38ffd2'); private arc = C('#b0fff0'); private steam = C('#7fb8b4'); private weld = C('#ffd8a0');
  private colour = { value: C('#38ffd2') }; private surge = { value: 0 };
  private field: THREE.IUniform<number>[] = [{ value: 0 }, { value: 0 }];
  private arcs = [{ t: 0, r: 0 }, { t: 0, r: 0 }];
  private roof = { t: 2, on: 0, x: 0, w: 6, seed: 0 };
  private ringA = [0, 0, 0]; private pulseT = 0;
  private door = { open: 0, to: 0, t: 5 };
  private hands = [{ t: 0, a: 0.5, b: 1.2, c: 0.4, yaw: 0, ta: 0.5, tb: 1.2, tc: 0.4, ty: 0, weld: 0 }, { t: 1, a: 0.5, b: 1.2, c: 0.4, yaw: 0, ta: 0.5, tb: 1.2, tc: 0.4, ty: 0, weld: 0 }];
  private crane = { x: -9, to: 6, drop: 1.4, v: 0 };
  private vent = { t: 3, i: 0 };
  private flows: Plumes; private show = { value: new THREE.Vector4() };

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this;
    this.fog('#0f4a4c', 11, 0.026, '#4a0e10'); u.uHot.value.set('#ff4a30'); u.uHotK.value = 0.72;
    this.shed = { y: 5.6, z: -3.2, sparks: 14, dust: C('#6a8a88'), spark: C('#ffd890') };
    const lamps: Lamp[] = [
      { p: [0, 2, -7.4], c: '#38ffd2', r: 4.4, k: 1.5 }, { p: [0, 7, -8], c: '#38ffd2', r: 5, k: 1.4 }, { p: [-9.3, 4.7, -3.8], c: '#ffb060', r: 2.2, k: 1.4 }, { p: [9.3, 4.7, -3.8], c: '#ffb060', r: 2.2, k: 1.4 },
      { p: [-12, 6, -12], c: '#8fd8ff', r: 5, k: 1.2 }, { p: [13, 6, -12], c: '#8fd8ff', r: 4, k: 1 }, { p: [-4.4, 0.4, -3], c: '#2ce0c0', r: 1.6, k: 0.9 }, { p: [4.4, 0.4, -3], c: '#2ce0c0', r: 1.6, k: 0.9 }, { p: [DOOR_X, 3, -16], c: '#ffa040', r: 2.6, k: 1.2 }, { p: [DOOR_X, 4, -33], c: '#7a5cff', r: 9, k: 2.4 },
    ];
    const bake: Bake = { sky: '#4a8a98', ground: '#1c6a5c', amb: 0.4, dir: new THREE.Vector3(0.3, -0.8, -0.5), key: '#bfe8ff', keyK: 0.4, lamps };
    const k = new SetKit(bin, u, this.low), steel = P('#64727c', 'panel'), dark = P('#38444e', 'panel'), warn = P('#d8a020', 'panel'), glowT = (v = 2, p = 0.6): Paint => P('#5fffe0', 'plain', v, p), q = rng(14);

    // ---- the shell: a wall of ribs and machines, with a doorway on the right
    const x0 = DOOR_X - 3, x1 = DOOR_X + 3;
    k.box(dark, (-30 + x0) / 2, 0, WALL_Z, x0 + 30, 18, 0.6); k.box(dark, (30 + x1) / 2, 0, WALL_Z, 30 - x1, 18, 0.6); k.box(dark, DOOR_X, 6.4, WALL_Z, 6, 11.6, 0.6);
    for (let i = -7; i <= 7; i++) {
      const x = i * 3.6; if (Math.abs(i) < 1 || (x > x0 - 1.2 && x < x1 + 1.2)) continue;
      k.box(steel, x, 0, WALL_Z + 0.8, 0.8, 18, 1.2); k.box(steel, x, 6.6, WALL_Z + 1.2, 1.1, 0.8, 1.6); k.box(P('#25303a', 'panel'), x + 1.8, 0, WALL_Z + 0.8, 2.3, 1.7 + q() * 1.6, 0.9);
      k.box(P('#7fe8ff', 'plain', 1.6), x + 1.8, 4 + (i & 1) * 1.4, WALL_Z + 0.4, 1.7, 0.1, 0.05);
      for (let j = 0; j < 3; j++) k.bar(j ? steel : warn, [x + 1.1 + j * 0.45, 3.4, WALL_Z + 0.6], [x + 1.1 + j * 0.45, 16, WALL_Z + 0.6], 0.12, 6);
      for (let j = 0; j < 5; j++) k.box(P(j % 3 === 1 ? '#ff8030' : '#5fffe0', 'plain', 2.2, 0.4), x + 1.1 + j * 0.34, 1.2, WALL_Z + 1.28, 0.14, 0.14, 0.03);
    }
    // Door frame with hazard teeth, and the second chamber: ribs running back to a smaller, violet heart.
    for (const s of [-1, 1]) { k.box(steel, DOOR_X + s * 3.2, 0, WALL_Z + 0.7, 0.8, 7, 1.4); for (let i = 0; i < 10; i++) k.box(i % 2 ? warn : P('#14181c'), DOOR_X + s * 3.2, i * 0.64, WALL_Z + 1.42, 0.82, 0.34, 0.03); }
    k.box(steel, DOOR_X, 6.2, WALL_Z + 0.7, 7.2, 0.9, 1.4); k.box(P('#ff9a20', 'plain', 3, 1), DOOR_X, 6.5, WALL_Z + 1.42, 2.4, 0.22, 0.04);
    for (let i = 0; i < 5; i++) { const z = WALL_Z - 3 - i * 4; for (const s of [-1, 1]) k.box(P('#5a5878', 'panel'), DOOR_X + s * 4.2, 0, z, 1.2, 8, 0.9); k.box(P('#5a5878', 'panel'), DOOR_X, 6.6, z, 8.6, 0.9, 0.9); k.box(P('#a88cff', 'plain', 2.2), DOOR_X, 6.5, z + 0.3, 5, 0.08, 0.2); }
    k.box(P('#2c2a44', 'panel'), DOOR_X, 0, WALL_Z - 25, 26, 14, 0.5); k.box(P('#3a3858', 'panel'), DOOR_X, 0, WALL_Z - 12, 9, 0.06, 24); k.cyl(P('#c0a8ff', 'plain', 2.6, 0.5), DOOR_X, 0.8, WALL_Z - 20, 0.8, 0.8, 9, 16); for (const y of [0.4, 3.4, 6]) k.cyl(P('#5a5878', 'panel'), DOOR_X, y, WALL_Z - 20, 1.5, 1.3, 0.6, 16);

    // ---- the cradle of the column
    const ring = (y: number, R: number, h: number, p: Paint, z = COL_Z) => k.add(new THREE.CylinderGeometry(R, R, h, 40, 1), p, 0, y, z);
    ring(0.3, 4.3, 0.6, steel); ring(0.8, 3.6, 0.5, dark); ring(1.1, 3.2, 0.14, P('#38ffd2', 'plain', 2, 0.6)); ring(1.35, 3.0, 0.4, steel);
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; k.box(i % 2 ? warn : dark, Math.sin(a) * 4.32, 0.12, COL_Z + Math.cos(a) * 4.32, 0.5, 0.34, 0.06, 0, a, 0); }
    ring(9.2, 3.2, 0.8, steel); ring(8.7, 2.8, 0.14, P('#38ffd2', 'plain', 2.4, 0.6)); ring(10.4, 4.4, 1.6, dark);
    // Coils on both sides, with insulator rings.
    for (const s of [-1, 1]) {
      const X = s * 9.2, Z = -6.4;
      k.cyl(steel, X, 0, Z, 0.9, 0.75, 0.6, 18); k.cyl(dark, X, 0.6, Z, 0.32, 0.3, 2.9, 14);
      for (let i = 0; i < 8; i++) k.cyl(i % 2 ? P('#a8642c', 'panel') : P('#d08a40', 'panel'), X, 0.75 + i * 0.32, Z, 0.56 - i * 0.015, 0.56 - i * 0.015, 0.16, 18);
      k.add(new THREE.SphereGeometry(0.5, 18, 12), P('#cfe0e8', 'panel'), X, 3.7, Z);
      k.cable(P('#1a2228'), [X, 0.8, -6.8], [s * 3.6, 0.7, -9.4], 0.3, 0.1); k.cable(P('#1a2228'), [X, 0.6, -6.9], [s * 3.4, 1.0, -9.8], 0.4, 0.08);
      k.cable(P('#14191f'), [s * 14, 9.6, -9], [s * 3.4, 9.6, -10], 1.4, 0.1); k.cable(P('#14191f'), [s * 13, 11, -9], [s * 3.4, 10.6, -10], 1.9, 0.08);
      // Near pillars with a strobe; pipes with joints that leak.
      k.box(steel, s * 11.2, 0, -4.9, 0.8, 14, 0.8); for (let y = 0; y < 6; y++) k.box(warn, s * 11.2, 0.2 + y * 0.32, -4.48, 0.82, 0.16, 0.02); k.box(P('#ff3524', 'plain', 5, 1), s * 10.75, 4.6, -4.5, 0.22, 0.34, 0.22);
      k.bar(steel, [s * 6.6, 1.1, -6.9], [s * 10.6, 1.1, -6.9], 0.2, 10); k.bar(steel, [s * 6.6, 1.1, -6.9], [s * 6.6, 0, -6.9], 0.2, 10); k.cyl(warn, s * 7.7, 0.82, -6.9, 0.28, 0.28, 0.56, 10); k.bar(dark, [s * 6.4, 0.6, -7.2], [s * 11, 0.6, -7.2], 0.13, 8);
      // Control desks.
      k.box(dark, s * 13.6, 0, -6, 2.4, 1.1, 1.4); k.box(glowT(1.4, 0.3), s * 13.6, 1.12, -5.8, 2, 0.04, 0.8, 0.4);
    }
    // Basin and lip of the coolant falls on the left.
    k.box(steel, -9.6, 0, -15, 7.6, 0.7, 2.2); k.box(P('#48e0ff', 'plain', 1.5), -9.6, 0.62, -14.6, 7, 0.1, 1.2); for (let i = 0; i < 3; i++) { k.bar(steel, [-11.8 + i * 2.2, 8.2, -17.4], [-11.8 + i * 2.2, 8.2, -15.4], 0.55, 12); k.cyl(warn, -11.8 + i * 2.2, 7.6, -16.2, 0.62, 0.62, 1.2, 12); }
    // Catwalks across the hall, with rails, hangers, lights.
    const walk = (y: number, z: number, a: number, b: number) => {
      const w = b - a, c = (a + b) / 2; k.box(dark, c, y, z, w, 0.14, 1.3); k.box(warn, c, y, z + 0.66, w, 0.16, 0.03);
      for (const ry of [0.55, 1.05]) k.bar(steel, [a, y + ry, z + 0.62], [b, y + ry, z + 0.62], 0.03, 4); for (let x = a; x <= b + 0.01; x += w / Math.ceil(w / 1.8)) k.bar(steel, [x, y, z + 0.62], [x, y + 1.05, z + 0.62], 0.03, 4);
      for (let x = a + 1; x < b; x += 3.4) { k.bar(steel, [x, y, z], [x, 14, z], 0.035, 4); k.box(P('#c8f4ff', 'plain', 3), x + 1.2, y - 0.06, z, 0.8, 0.05, 0.16); }
    };
    walk(5.6, -14.2, -17, -4.6); walk(7.4, -14.2, 4.6, 17);
    // The crane's rails, and pedestals for the arms.
    for (const z of [-6.2, -7.2]) k.box(warn, 0, 7.2, z, 40, 0.28, 0.16); for (let x = -18; x <= 18; x += 4.5) k.bar(steel, [x, 7.4, -6.7], [x, 14, -6.7], 0.06, 4);
    for (const a of ARMS) { k.cyl(dark, a.x, 0, a.z, 0.85, 0.7, 0.5, 16); k.cyl(warn, a.x, 0.5, a.z, 0.62, 0.55, 0.35, 16); k.box(steel, a.x - a.f * 1.7, 0, a.z + 0.2, 0.9, 0.7, 0.9); k.box(glowT(1.8), a.x - a.f * 1.7, 0.7, a.z + 0.2, 0.6, 0.05, 0.6); }
    this.put(k.build(bake));

    // ---- everything that moves
    const m = new SetKit(bin, u, this.low);
    for (let i = 0; i < 3; i++) { // containment rings: segmented, each with its own clamps and lights
      const R = 2.75 + i * 0.5, w = 0.55 - i * 0.08, n = 5 + i; m.now = RING + i;
      for (let j = 0; j < n; j++) { const a0 = (j / n) * 6.283, len = (6.283 / n) * (i === 1 ? 0.94 : 0.8); m.add(new THREE.TorusGeometry(R, 0.2 - i * 0.02, 6, 9, len), i === 1 ? warn : steel, 0, 0, 0, Math.PI / 2, 0, a0, 1, 1, w * 5); const a = a0 + len * 0.5; m.at(Math.cos(a) * R, 0, Math.sin(a) * R, 0, -a, 0, () => { m.box(dark, 0.12, -w * 0.8, 0, 0.5, w * 1.6, 0.8); m.box(glowT(3, 0.5), 0.39, -w * 0.4, 0, 0.03, w * 0.8, 0.4); }); }
      m.add(new THREE.TorusGeometry(R - 0.16, 0.03, 4, 40), glowT(3, 0.5), 0, 0, 0, Math.PI / 2);
    }
    for (const [i, s] of [[DOOR_L, -1], [DOOR_R, 1]] as const) { m.now = i; m.box(P('#6a7480', 'panel'), s * 1.42, 0, 0, 2.84, 6.3, 0.5); for (let j = 0; j < 4; j++) m.box(steel, s * 1.42, 0.5 + j * 1.5, 0.3, 2.7, 0.22, 0.14); for (let j = 0; j < 8; j++) m.box(j % 2 ? warn : P('#14181c'), s * 0.16, j * 0.78, 0.27, 0.3, 0.4, 0.03); m.box(P('#ff9a20', 'plain', 2.6, 1), s * 1.6, 3.2, 0.28, 0.9, 0.12, 0.03); }
    const orange = P('#e07a28', 'panel');
    for (const s of [0, 1]) {
      const b = ARM + s * 3;
      m.now = b; m.cyl(orange, 0, 0, 0, 0.5, 0.42, 0.5, 14); m.box(orange, 0, 0.3, 0, 0.42, 2.1, 0.5); m.cyl(dark, 0, 2.1, 0, 0.36, 0.36, 0.7, 14, Math.PI / 2); m.bar(P('#c8d4dc', 'panel'), [-0.3, 0.4, 0], [-0.26, 1.9, 0], 0.07);
      m.now = b + 1; m.box(orange, 0, 0, 0, 0.34, 1.9, 0.4); m.cyl(dark, 0, 1.62, 0, 0.27, 0.27, 0.54, 12, Math.PI / 2); m.cable(P('#14191f'), [0.2, 0, 0.1], [0.2, 1.8, 0.1], -0.2, 0.035);
      m.now = b + 2; m.box(steel, 0, 0, 0, 0.2, 0.8, 0.24); m.box(dark, 0, 0.75, 0, 0.5, 0.2, 0.34); for (const e of [-1, 1]) m.bar(steel, [e * 0.2, 0.9, 0], [e * 0.1, 1.35, 0], 0.05, 5); m.cyl(P('#ffe0a0', 'plain', 4), 0, 0.95, 0, 0.05, 0.03, 0.2, 6);
    }
    m.now = TROLLEY; m.box(dark, 0, -0.35, 0, 1.6, 0.6, 1.5); m.box(warn, 0, -0.2, 0.77, 1.3, 0.24, 0.03); for (const s of [-1, 1]) m.cyl(steel, s * 0.55, -0.5, 0.5, 0.14, 0.14, 0.3, 8, Math.PI / 2);
    m.now = CAGE; for (const s of [-1, 1]) m.bar(P('#14191f'), [s * 0.3, 0, 0], [s * 0.3, 6, 0], 0.03, 4); m.box(steel, 0, -0.15, 0, 1.1, 0.2, 0.7); m.cyl(P('#8affea', 'plain', 2.4, 0.4), 0, -1.45, 0, 0.3, 0.3, 1.2, 14); for (const y of [-1.6, -0.95, -0.35]) m.cyl(dark, 0, y, 0, 0.4, 0.4, 0.16, 14); for (const e of [-1, 1]) m.bar(steel, [e * 0.4, -0.1, 0.1], [e * 0.4, -1.5, 0.1], 0.04, 4);
    m.now = WHEEL; m.add(new THREE.TorusGeometry(0.34, 0.045, 6, 18), P('#c03828', 'panel')); for (let i = 0; i < 3; i++) m.bar(P('#c03828', 'panel'), [Math.cos(i * 2.09) * 0.34, Math.sin(i * 2.09) * 0.34, 0], [0, 0, 0], 0.03, 4);
    m.now = HEART; m.add(new THREE.TorusGeometry(1.9, 0.14, 5, 24), P('#c0a8ff', 'plain', 2, 0.5), 0, 0, 0, 0.5);
    for (const i of [0, 1]) { m.now = FANS + i; for (let j = 0; j < 5; j++) m.at(0, 0, 0, 0, 0, j * 1.2566, () => m.box(steel, 0, 0.15, 0, 0.42, 1.05, 0.05, 0, 0.5, 0)); m.cyl(dark, 0, -0.2, 0, 0.2, 0.2, 0.4, 10, Math.PI / 2); m.add(new THREE.TorusGeometry(1.35, 0.1, 5, 22), dark); }
    this.put(m.build({ ...bake, free: true, amb: 0.9, lamps: [], dir: new THREE.Vector3(0.25, -0.5, -0.8), key: '#cfe8f0', keyK: 0.7 }, undefined, this.parts.m));

    // ---- the column itself
    const col = this.put(new THREE.Mesh(bin.add(new THREE.CylinderGeometry(1.85, 1.85, 15, 32, 1, true)), bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uC: this.colour, uSurge: this.surge },
      vertexShader: 'varying vec2 vUv; varying float vN; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC; uniform vec4 uCrown; uniform float uTime, uDim, uPulse, uSurge; varying vec2 vUv; varying float vN;
        void main() {
          vec2 q = vUv * vec2(3.0, 2.2); float sp = 1.0;
          float n = texture2D(uNoise, q * 0.35 + vec2(uTime * 0.03, -uTime * 0.22)).r, m = texture2D(uNoise, q * vec2(0.9, 0.3) + vec2(-uTime * 0.05 + n * 0.4, -uTime * 0.55)).r;
          float veins = smoothstep(0.1, 0.0, abs(m - 0.5)), band = smoothstep(0.9, 1.0, sin(vUv.y * 26.0 - uTime * 4.0)), core = pow(vN, 2.5);
          vec3 col = mix(uC, uCrown.rgb * 1.4, min(0.9, length(uCrown.rgb)));
          vec3 c = col * (0.05 + 0.3 * n + veins * 0.75 + band * 0.4) * (0.5 + 0.5 * uPulse) + mix(vec3(0.85, 1.0, 0.95), col, 0.25) * core * core * (1.3 + uSurge * 3.0) * uPulse * smoothstep(0.3, 0.75, n + veins * 0.2 + uSurge * 0.4);
          c += col * pow(1.0 - vN, 3.0) * 0.55;
          gl_FragColor = vec4(c * mix(0.35, 1.0, uDim) * sp, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })))); col.position.set(0, 8.6, COL_Z); col.frustumCulled = false;

    // ---- floating read-outs
    const signs: Panel[] = [{ p: [-2.9, 3.1, -6.4], w: 1.7, h: 1.15, ry: 0.25, mode: 0, seed: 1 }, { p: [2.9, 3.5, -6.6], w: 1.9, h: 1.25, ry: -0.25, mode: 1, seed: 2 }, { p: [-13.6, 2.6, -5.8], w: 2.2, h: 1.5, mode: 0, seed: 3 }, { p: [13.6, 2.6, -5.8], w: 2.2, h: 1.5, mode: 1, seed: 4 }, { p: [-6.2, 6.4, -12.2], w: 3.6, h: 1.1, mode: 2, seed: 5 }];
    this.put(panels(bin, u, signs, READOUT, { uMarks: { value: markStrip(bin, cast.marks) }, uShow: this.show }, true, 'uniform sampler2D uMarks; uniform vec4 uShow;'));

    this.flows = this.put(plumes(bin, u, [
      { p: [-11.8, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#e0fcff', hi: '#38b8e8', a: 0.85, v: -7, light: 0.55 }, { p: [-9.6, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#e0fcff', hi: '#38b8e8', a: 0.85, v: -8, light: 0.55 }, { p: [-7.4, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#e0fcff', hi: '#38b8e8', a: 0.85, v: -7.5, light: 0.55 },
      { p: [-9.6, 0.4, -14], w: 9, h: 2.8, foot: 0.9, lo: '#9fe8f0', hi: '#4a9aa0', a: 0.5, v: 0.8 }, { p: [DOOR_X, 0, -16.6], w: 8, h: 4.6, foot: 0.8, lo: '#a08fe0', hi: '#4a5a90', a: 0.5, v: 0.8 },
      { p: [-3.4, 0.9, -8.4], w: 1.6, h: 5, foot: 0.12, lo: '#d8f4f0', hi: '#5a8a88', a: 0.45, v: 6, lean: -0.6 }, { p: [3.4, 0.9, -8.4], w: 1.6, h: 5, foot: 0.12, lo: '#d8f4f0', hi: '#5a8a88', a: 0.45, v: 6, lean: 0.6 },
    ]));
    if (!low) this.put(haze(bin, u, [{ y: 0, z: -9.6, w: 40, h: 2.4, c: '#2a8a84', a: 0.4, v: 0.01 }, { y: 4, z: -16, w: 44, h: 9, c: '#1c6468', a: 0.45, v: 0.004 }]));
    const points: Beacon[] = [];
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) points.push({ p: [s * (6 + i * 3.4), s < 0 ? 5.45 : 7.25, -13.8], c: '#c8f4ff', s: 1.6, k: 0.6 });
    for (let i = 0; i < 26; i++) points.push({ p: [(q() - 0.5) * 34, 0.6 + q() * 5, -16.4], c: ['#5fffe0', '#ff8030', '#8fd8ff'][i % 3], s: 0.5, k: 1.2, mode: i % 3 ? BLINK.beacon : 0 });
    points.push({ p: [DOOR_X, 4.6, WALL_Z - 18], c: '#a080ff', s: 9, k: 0.9 });
    this.lights(points);

    this.barriers(bake, (b) => { for (const z of [-5, -1.7, 1.6]) { b.cyl(P('#64727c', 'panel'), 0, 0, z, 0.3, 0.2, 0.4, 12); b.cyl(P('#38444e', 'panel'), 0, 0.4, z, 0.12, 0.12, 2.9, 10); b.cyl(P('#5fffe0', 'plain', 3), 0, 1.0, z, 0.15, 0.15, 0.1, 10); b.cyl(P('#5fffe0', 'plain', 3), 0, 2.4, z, 0.15, 0.15, 0.1, 10); b.add(new THREE.SphereGeometry(0.2, 12, 8), P('#d8a020', 'panel'), 0, 3.4, z); } });
    // Energy fields between the posts.
    for (const i of [0, 1]) {
      const f = this.put(new THREE.Mesh(bin.add(new THREE.PlaneGeometry(6.6, 3.1)), bin.add(new THREE.ShaderMaterial({
        uniforms: { ...u, uHit: this.field[i], uC: this.colour }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uC; uniform float uTime, uDim, uHit; varying vec2 vP;
          float hexd(vec2 p) { p = abs(p); return max(dot(p, vec2(0.5, 0.866)), p.x); }
          void main() { vec2 r = vec2(1.0, 1.732), p = vP * 2.6, a = mod(p, r) - r * 0.5, b = mod(p - r * 0.5, r) - r * 0.5, g = dot(a, a) < dot(b, b) ? a : b;
            float e = smoothstep(0.4, 0.5, hexd(g)), s = 0.5 + 0.5 * sin(vP.y * 7.0 - uTime * 5.0), edge = smoothstep(1.35, 1.55, abs(vP.y));
            float k = e * (0.1 + 0.14 * s) + edge * 0.7 + 0.035 + uHit * (e * 0.8 + 0.1);
            gl_FragColor = vec4(uC * k * (1.0 + uHit * 0.8) * uDim, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }))));
      f.position.set((i ? 1 : -1) * WALL, 1.75, -1.7); f.rotation.y = Math.PI / 2; f.renderOrder = 4;
    }

    const grate = tex(bin, 1024, 1024, (g, w, h) => {
      const r = rng(3); g.fillStyle = '#626c74'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const s = w / 4, X = x * s, Y = y * s, v = 88 + r() * 20; g.fillStyle = `rgb(${v},${v + 9},${v + 14})`; g.fillRect(X + 4, Y + 4, s - 8, s - 8);
        if ((x + y) % 2) { g.fillStyle = '#000'; for (let i = 0; i < 9; i++) g.fillRect(X + 26, Y + 26 + i * 23, s - 52, 12); }
        else { g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 3; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const a = X + 24 + i * 28, b = Y + 24 + j * 28, d = (i + j) % 2 ? 7 : -7; g.beginPath(); g.moveTo(a - 7, b - d); g.lineTo(a + 7, b + d); g.stroke(); } }
        g.fillStyle = '#23292e'; for (const [a, b] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) { g.beginPath(); g.arc(X + a, Y + b, 5, 0, 7); g.fill(); }
      }
      for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(30,20,10,.18)' : 'rgba(255,255,255,.08)'; g.fillRect(r() * w, r() * h, 1 + r() * 6, 1 + r() * 2); }
    });
    this.ground({ map: grate, tile: [7, 7], tint: '#a8b8c0', gloss: 0.5, puddles: 0.2, rough: 0.05, sheen: '#123c40', under: '#25c8a6', zFar: WALL_Z, mirrors: [
      { p: [0, 4, -9], c: '#48ffd8', r: 1.6, k: 1 }, { p: [-9.6, 3.4, -15], c: '#58c8f0', r: 1.8, k: 0.8 }, { p: [DOOR_X, 3.4, -19], c: '#a080ff', r: 1.5, k: 0.7 }, { p: [-11, 4.8, -4.4], c: '#ff3524', r: 0.4, k: 1.4 }, { p: [11, 4.8, -4.4], c: '#ff3524', r: 0.4, k: 1.4 },
    ] }, bake);
    this.drift({ n: 110, c: '#5fffe0', k: 2.5, box: [-10, 0, -7, 10, 7, 2.5], v: [0.1, 0.5, 0], swirl: 0.15, size: 0.035 });
    this.foreground([...along([{ cell: 0, y: -1.05, w: 0.8, h: 2.1, rate: 1.6 }, { cell: 2, y: -1.05, w: 0.8, h: 2.1, rate: 1.6 }], 1.9), ...along([{ cell: 1, y: -1.12, w: 1.5, h: 0.44, rate: 1.9, edge: 'low' }], 3.1), { cell: 3, x: -1.8, y: 0.3, w: 1.3, h: 0.85, rate: 1.4, edge: 'top', sway: 0.6 }, { cell: 3, x: 2, y: 0.3, w: 1.3, h: 0.85, rate: 1.4, edge: 'top', sway: 0.6, flip: true }], '#58c8b8', FORE);
  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, P2 = this.parts, tense = step01(0.2, 1, mood.heat), alarm = step01(1.1, 1.9, mood.heat);
    // The heartbeat quickens; in the alarm it stutters.
    this.pulseT += dt * (2.4 + 2.2 * tense + 4 * alarm); const beat = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.sin(this.pulseT), 2), strobe = Math.max(0, Math.sin(t * (2.2 + 4 * alarm))) ** 4;
    const dead = mood.koAge < 0.9 ? (Math.random() < mood.koAge ? 0.8 : 0.08) : 1;
    this.u.uPulse.value = beat * dead;
    this.surge.value = Math.max(0, 1 - Math.abs(mood.koAge - 1.2) * 1.5) + mood.crown * 0.5;
    this.colour.value.copy(this.teal).lerp(this.amber, tense * 0.45 * (1 - alarm)).lerp(this.red, alarm); this.core2.copy(this.colour.value);
    for (let i = 0; i < 2; i++) this.field[i].value = this.kick[i].value;
    glow.put(CELL.dot, 0, 3.8, -8.4, 14, 17, 0, this.core2, 0.17 * beat * dim * dead);

    // Containment rings: each its own way, faster and more crooked as things get worse.
    const sp = 0.35 + 0.8 * tense + 1.6 * alarm + mood.crown * 3; for (let i = 0; i < 3; i++) { this.ringA[i] += dt * sp * SPIN[i]; const w = 0.05 + 0.1 * tense + 0.2 * alarm + 0.15 * mood.crown; P2.set(RING + i, 0, RING_Y[i] + Math.sin(t * 0.7 + i * 2) * 0.35, COL_Z, Math.sin(t * (0.6 + i * 0.13) + i) * w + 0.04, this.ringA[i], Math.cos(t * (0.5 + i * 0.17)) * w); }

    // Strobes.
    for (const s of SIDES) { const k = (0.1 + 0.5 * tense + 0.5 * alarm) * strobe; glow.put(CELL.dot, s * 10.75, 4.77, -4.2, 3.4, 3.4, 0, this.red, (0.12 + 0.8 * k) * dim, 1.8); glow.put(CELL.flare, s * 10.75, 4.77, -4.2, 5.5, 1.8, 0, this.red, k * dim, 2); if (alarm > 0.02) { const a = t * 3.2 + s; this.beams.add(s * 10.75, 4.77, -4.4, 0.1, s * 10.75 + Math.sin(a) * 9, 3.4, -4.4 + Math.cos(a) * 9, 1.5, this.red, 0.5 * alarm * dim, 0.8); } }
    this.gain = alarm * 0.15 * strobe + this.surge.value * 0.25;

    this.machines(f, tense, alarm);

    // Steam: the joints breathe, then blow; geysers beside the cradle in the alarm.
    const on = this.flows.on; on[3] = 1; on[4] = this.door.open; on[5] = alarm * (Math.sin(t * 1.3) > -0.3 ? 1 : 0.4); on[6] = alarm * (Math.sin(t * 1.1 + 2) > -0.3 ? 1 : 0.4); this.flows.tint.value.setRGB(1 + 1.2 * alarm, 1 - 0.45 * alarm, 1 - 0.65 * alarm);
    soft.emit(STEAM, 7.7, 1.2, -6.4, times(this.low ? 1 : 3, dt), this.steam, 1.9); soft.emit(STEAM, -7.7, 1.2, -6.4, times(this.low ? 1 : 3, dt), this.steam, 1.2);
    const v = this.vent; if ((v.t -= dt) < 0) { const p = PIPES[v.i]; soft.emit(JET, p[0], p[1], p[2] + 0.3, times(46, dt), this.steam, p[0] < 0 ? 0.7 : 2.4, 1.1); if (v.t < -0.8) { v.t = between(2, 6) * (1 - 0.65 * alarm); v.i = Math.floor(Math.random() * PIPES.length); } }

    // Lightning from the coils to the rings, and right across the ceiling.
    for (let i = 0; i < 2; i++) {
      const a = this.arcs[i], s = i ? 1 : -1; a.t -= dt;
      if (a.t < -0.6 - Math.random() * 4 * (1 - 0.7 * alarm)) { a.t = 0.22 + Math.random() * 0.25; a.r = Math.random() * 6; if (!this.low) glow.emit(BURST, s * 9.2, 3.7, -6.3, 6, this.arc, Math.PI / 2, 0.4); }
      if (a.t > 0) { const j = Math.floor(t * 28 + a.r) % 3; this.bolt(f, s * 9.2, 3.8, -6.6, s * 3.2, 5 + j * 0.6, -8.4, (j - 1 || 0.6) * 2.2); glow.put(CELL.dot, s * 9.2, 3.7, -6.2, 2.8, 2.8, 0, this.arc, 0.7 * dim); }
      else glow.put(CELL.dot, s * 9.2, 3.7, -6.2, 1.6, 1.6, 0, this.core2, 0.3 * dim);
    }
    const r = this.roof; if ((r.t -= dt) < 0) { r.on = 0.35 + 0.3 * alarm; r.t = between(4, 9) * (1 - 0.7 * alarm) + 0.5; r.x = between(-5, 5); r.w = between(5, 9); r.seed = Math.random() * 9; if (alarm > 0.3) this.rumble = Math.max(this.rumble, 0.2); }
    if (r.on > 0) { r.on -= dt; const j = Math.floor(t * 26 + r.seed) % 4; for (const s of SIDES) this.bolt(f, r.x, 6.9, -9, r.x + s * r.w, 6.1 + 0.3 * j, -9, (j % 2 ? 1 : -1) * 2.4); glow.put(CELL.dot, r.x, 6.8, -9, 14, 5, 0, this.core2, 0.35 * dim); }

    if (this.flash > 0) { const q = this.flash * this.flash * 0.14, c = this.core2; this.u.uFlash.value.setRGB(c.r * q + q * 0.3, c.g * q + q * 0.3, c.b * q + q * 0.3); } else this.u.uFlash.value.setRGB(0, 0, 0);
    this.show.value.set(mood.crown > 0.2 ? 2 + mood.crownWho : 0, tense, alarm, 0);
  }

  /** A jagged spark between two points at about the same depth. */
  private bolt(f: ArenaFrame, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number) { const dx = x1 - x0, dy = y1 - y0; f.glow.put(CELL.bolt, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, w, Math.hypot(dx, dy) * 1.05, Math.atan2(dy, dx) - Math.PI / 2, this.arc, 0.3 + 0.7 * f.dim, 5); }

  private machines(f: ArenaFrame, tense: number, alarm: number) {
    const { glow, dt, time: t, dim } = f, P2 = this.parts;
    // Blast door: opens for a while, then closes; in the alarm it jams half open and shudders.
    const d = this.door; if ((d.t -= dt) < 0) { d.to = d.to > 0.5 ? 0 : 1; d.t = d.to ? between(7, 11) : between(5, 10); this.rumble = Math.max(this.rumble, 0.22); }
    const to = alarm > 0.5 ? 0.72 + 0.03 * Math.sin(t * 31) * (Math.sin(t * 2.1) > 0.6 ? 1 : 0) : d.to; d.open += Math.max(-dt * 0.6, Math.min(dt * 0.6, to - d.open));
    P2.set(DOOR_L, DOOR_X - d.open * 2.7, 0, WALL_Z + 0.2); P2.set(DOOR_R, DOOR_X + d.open * 2.7, 0, WALL_Z + 0.2);
    P2.set(HEART, DOOR_X, 4.4 + Math.sin(t), WALL_Z - 20, t * 0.9, t * 0.7, 0); if (d.open > 0.05) for (let i = -1; i < 2; i++) this.beams.add(DOOR_X + i * 0.4, 3.6, WALL_Z - 4, 0.6 * d.open, DOOR_X + i * 2.6 - 2, 0, -8, 1.8 * d.open, VIOLET, 0.42 * d.open * dim, 0.8);

    // Arms: pick a pose, go there, work, pick another. In the alarm they thrash.
    for (let s = 0; s < 2; s++) {
      const h = this.hands[s], a = ARMS[s], b = ARM + s * 3, sp = 1 - Math.exp(-dt * (2.2 + 4 * alarm));
      if ((h.t -= dt) < 0) { h.weld = !h.weld && Math.random() < 0.6 ? 1 : 0; h.t = h.weld ? between(1, 2.2) : between(0.9, 2.2) * (1 - 0.6 * alarm); if (!h.weld) { h.ta = between(-0.15, 0.65); h.tb = between(0.6, 1.5); h.tc = between(0.1, 1.1); h.ty = between(-0.6, 0.6); } }
      h.a += (h.ta - h.a) * sp; h.b += (h.tb - h.b) * sp; h.c += (h.tc - h.c) * sp; h.yaw += (h.ty - h.yaw) * sp;
      P2.set(b, a.x, 0.75, a.z, 0, h.yaw + (a.f > 0 ? 0 : Math.PI), -h.a * 0.35); P2.on(b, b + 1, 0, 2.15, 0, 0, 0, -h.b); P2.on(b + 1, b + 2, 0, 1.65, 0, 0, 0, -h.c);
      if (h.weld && dim > 0.4) { V.set(0, 1.35, 0).applyMatrix4(P2.m[b + 2]); if (Math.random() < 0.7) { glow.put(CELL.flare, V.x, V.y, V.z, 2.4, 1.8, 0, this.weld, 0.9, 3); glow.put(CELL.dot, V.x, V.y, V.z - 0.2, 5, 4, 0, this.weld, 0.3); } glow.emit(FALL_SPARK, V.x, V.y, V.z, times(this.low ? 12 : 34, dt), this.weld, -1.57, 0.7); }
    }
    // The crane carries a cell from one end to the other.
    const c = this.crane, dx = c.to - c.x; c.v += (Math.sign(dx) * Math.min(2.4 + alarm * 1.5, Math.abs(dx)) - c.v) * Math.min(1, dt * 1.5); c.x += c.v * dt; if (Math.abs(dx) < 0.15) { c.to = between(-13, 13); }
    const low = 1.2 + 0.55 * Math.sin(t * 0.37), sw = c.v * 0.05 + 0.02 * Math.sin(t * 1.6); P2.set(TROLLEY, c.x, 7.4, -6.7); P2.set(CAGE, c.x - sw * low, 6.9 - low, -6.7, 0, t * 0.2, sw); glow.put(CELL.dot, c.x - sw * 3, 6 - low, -6.3, 2.6, 3, 0, this.core2, 0.4 * dim);
    P2.set(WHEEL, -7.7, 1.75, -6.75, 0, 0, t * (0.5 + 3 * tense)); P2.set(FANS, -15, 4.2, -16.4, 0, 0, t * 4); P2.set(FANS + 1, 14.6, 4.2, -16.4, 0, 0, -t * 3.4);
  }

  cue(c: Cue, _x: number, f: ArenaFrame) {
    if (c === 'ko') { this.flash = 1; this.rumble = 0.55; for (let i = 0; i < 4; i++) f.glow.emit(FAR_SPARK, 0, 2 + i * 2, -8, this.low ? 6 : 12, this.arc, 1.57, 0.55); this.roof.t = 0; }
    if (c === 'crown') { this.flash = 0.7; this.roof.t = 0; this.arcs[0].t = this.arcs[1].t = 0.6; }
    if (c === 'round') { this.door.to = 1; this.door.t = 9; }
    if (c === 'blow') this.arcs[Math.random() < 0.5 ? 0 : 1].t = 0.35;
  }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.arcs[side < 0 ? 0 : 1].t = 0.5; f.glow.emit(GLASS, side * (WALL - 0.1), Math.max(1, y), -0.5, this.low ? 6 : 16, this.arc, side < 0 ? 0.6 : 2.5); }
  play(i: number) { if (i === 0) { this.door.to = 1; this.door.t = 8; } else if (i === 1) this.roof.t = 0; else if (i === 2) { this.crane.x = -6; this.crane.to = 6; } else if (i === 3) for (const h of this.hands) { h.weld = 1; h.t = 2; } }
}
const V = new THREE.Vector3(), VIOLET = C('#9a7cff');

/** Read-outs: a trace, a dial, a scrolling band. They turn amber, then to a red warning. */
const READOUT = /* glsl */ `
  float t = uTime + seed * 7.0; vec3 base = mix(mix(vec3(0.2, 1.0, 0.82), vec3(1.0, 0.6, 0.12), uShow.y), vec3(1.0, 0.16, 0.08), uShow.z), c = vec3(0.0); float blink = 0.55 + 0.45 * sign(sin(uTime * 9.0));
  vec2 e = abs(q) - vec2(vAsp - 0.06, 0.94); float inside = step(max(e.x, e.y), 0.0), cor = step(-0.35, e.x) * step(-0.35, e.y); c += base * smoothstep(0.03, 0.01, abs(max(e.x, e.y))) * (0.35 + cor);
  if (uShow.x > 1.5 && mode < 1.5) { vec2 p = q * 0.5 + 0.5; c += uCrown.rgb * 2.2 * texture2D(uMarks, vec2((clamp((p.x - 0.5) * 1.05 + 0.5, 0.0, 1.0) + uShow.x - 2.0) * 0.25, clamp(p.y, 0.0, 1.0))).a; }
  else if (mode > 1.5) { float k = fract(q.x * 0.9 - uTime * (0.3 + uShow.z)); c += base * smoothstep(0.06, 0.0, abs(k - 0.5 + abs(q.y) * 0.25) - 0.09) * step(abs(q.y), 0.6) * (0.5 + 0.5 * uShow.y); }
  else if (uShow.z > 0.5) { float tr = ngon(q + vec2(0.0, 0.12), 3.0, 0.42); c += base * (ring(tr, 0.06) + fill(box2(q + vec2(0.0, 0.02), vec2(0.045, 0.2))) + fill(length(q + vec2(0.0, 0.34)) - 0.055)) * blink * 1.6; c += base * 0.2 * step(0.5, fract((q.x + q.y) * 2.5 - uTime)) * step(0.72, abs(q.y)); }
  else if (mode < 0.5) { float y = 0.12 * sin(q.x * 9.0 + t * 3.0) + (0.12 + 0.3 * uShow.y) * sin(q.x * 3.1 - t * 1.7) * sin(t * 0.9 + q.x * 7.0); c += base * smoothstep(0.05, 0.0, abs(q.y - 0.2 - y)); vec2 g = fract(q * 5.0); c += base * 0.12 * step(0.94, max(g.x, g.y)); for (int i = 0; i < 6; i++) { float f = float(i), h = 0.1 + 0.3 * hash1(f + floor(t * 2.0)); c += base * 0.6 * fill(box2(q - vec2(-0.9 + f * 0.36, -0.8 + h * 0.5), vec2(0.11, h * 0.5))); } }
  else { float d = length(q), a = atan(q.y, q.x); c += base * (ring(d - 0.7, 0.03) + ring(d - 0.45, 0.02) * step(0.0, sin(a * 3.0 + t)) + ring(d - 0.58, 0.09) * step(0.3, sin(a * 24.0)) * step(0.0, sin(a - t * 0.6))); c += base * fill(ngon(turn(t * 0.4) * q, 6.0, 0.2)) * (0.5 + 0.5 * sin(t * 3.0)); }
  return (c * (0.8 + 0.2 * sin(q.y * 90.0 + uTime * 8.0)) + base * 0.07) * inside * 1.5;`;

/** A pillar of pipes, a rail with a chain, a heavy valve, loops of cable. */
function FORE(g: CanvasRenderingContext2D, cell: number) {
  const dark = '#000', lit = '#b0b0b0';
  const pipe = (x: number, w: number, y0 = -1.2, y1 = 1.2) => { g.fillStyle = dark; g.fillRect(x - w / 2, y0, w, y1 - y0); g.fillStyle = lit; g.fillRect(x + w * 0.3, y0, w * 0.1, y1 - y0); };
  const cuff = (x: number, y: number, w: number) => { g.fillStyle = dark; g.fillRect(x - w / 2, y, w, 0.13); g.fillStyle = lit; g.fillRect(x - w / 2, y, w, 0.025); };
  switch (cell) {
    case 0: pipe(-0.35, 0.36); pipe(0.12, 0.2); pipe(0.4, 0.12); cuff(-0.35, -0.55, 0.5); cuff(-0.35, 0.3, 0.5); cuff(0.12, -0.1, 0.32); g.fillStyle = dark; g.fillRect(0.0, 0.3, 0.7, 0.5); g.fillStyle = '#fff'; g.fillRect(0.12, 0.4, 0.08, 0.06); g.fillRect(0.28, 0.4, 0.08, 0.06); break;
    case 1: for (const x of [-0.8, 0.1, 0.9]) pipe(x, 0.14, -0.6); g.strokeStyle = dark; g.lineWidth = 0.1; for (const [a, b] of [[-0.8, 0.1], [0.1, 0.9]]) { g.beginPath(); g.moveTo(a, -0.5); g.quadraticCurveTo((a + b) / 2, 0.15, b, -0.5); g.stroke(); g.beginPath(); g.moveTo(a, 0.15); g.quadraticCurveTo((a + b) / 2, 0.75, b, 0.15); g.stroke(); } break;
    case 2: pipe(0.1, 0.5); cuff(0.1, -0.45, 0.75); cuff(0.1, 0.4, 0.75); g.strokeStyle = dark; g.lineWidth = 0.1; g.beginPath(); g.ellipse(-0.45, 0, 0.3, 0.38, 0, 0, 7); g.stroke(); for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-0.45, 0); g.lineTo(-0.45 + Math.cos(i * 2.1) * 0.3, Math.sin(i * 2.1) * 0.38); g.stroke(); } g.fillStyle = dark; g.fillRect(-0.45, -0.06, 0.5, 0.12); g.strokeStyle = lit; g.lineWidth = 0.02; g.beginPath(); g.ellipse(-0.45, 0, 0.33, 0.41, 0, 3.4, 5.6); g.stroke(); break;
    case 3: for (let i = 0; i < 4; i++) { g.strokeStyle = dark; g.lineWidth = 0.13 - i * 0.02; g.beginPath(); g.moveTo(-1, -0.9 + i * 0.15); g.bezierCurveTo(-0.5, 0.2 + i * 0.2, 0.1, 0.3 + i * 0.1, 1, -1.05); g.stroke(); } g.fillStyle = dark; g.fillRect(-1.1, -1.1, 2.2, 0.16); break;
    default: break;
  }
}
