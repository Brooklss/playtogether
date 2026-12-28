/**
 * Reactor Core: the containment hall under Halden, on the night shift. Behind
 * a railing stands the column, blue light in thick glass, and three steel
 * rings that turn round it; arms and a crane go on working around the fight;
 * coolant falls into its basin; a blast door has a second chamber behind it.
 *   calm    work lights, a hum, everything in its rhythm
 *   tense   amber warnings, rings faster, steam from the joints
 *   climax  the lights fail and the red alarm takes over; the door jams open
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { haze, markStrip, panels, plumes, type Beacon, type Panel, type Plumes } from '../scenery';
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
    keyDir: new THREE.Vector3(0.95, -1.0, -0.42), keyColor: '#ffeccc', keyIntensity: 5.4,
    sky: '#9aa8b0', ground: '#3a3a38', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(-0.8, -0.35, 0.75), rimColor: '#7cc0ff', rimIntensity: 10,
    edge: '#cfe4f0', edgeStrength: 0.05, background: '#050607',
    place: 'autoshop_01', grade: { turn: 0.1, sat: 0.8, sky: '#f4f8ff', ground: '#24262a', contrast: 1.5, max: 30 }, envK: 0.13,
    finish: finish({ warmth: -0.01, bloom: 0.2, shadows: [-0.012, 0.012, 0.012], highlights: [0.014, 0.008, -0.012] }), shaft: { p: [0, 6.3, -3.6], c: '#fff0d8', k: 0.7 }, exposure: 1.3, pool: 0.75, dust: '#74787a', spark: '#ffe0b0', hot: { rim: '#ff5a40', edge: '#ff9a80' },
    intro: { from: [8, 8.5, 6], at: [-3, 3, -14] },
  };
  private parts = new Parts(PARTS);
  private teal = C('#4aa8ff'); private red = C('#ff3a20'); private amber = C('#ffa040'); private core2 = C('#4aa8ff'); private arc = C('#cfe4ff'); private steam = C('#6c7478'); private lampB = new THREE.Color(); private weld = C('#ffd8a0');
  private colour = { value: C('#4aa8ff') }; private surge = { value: 0 };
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
    const { bin, u, low } = this, place = this.daylight();
    this.fog('#131a22', 7, 0.05, '#180a08'); u.uHot.value.set('#ffe0d8');
    this.shed = { y: 5.6, z: -3.2, sparks: 10, dust: C('#63686a'), spark: C('#ffd890') };
    const pend = (x: number, y: number, z: number, k: number, c = '#fff0d8'): Lamp => ({ p: [x, y, z], to: [x, 0, z + 0.6], cone: 36, c, r: 5, k: k * 1.25, size: 0.35, haze: 0.8 });
    const lamps: Lamp[] = [
      pend(-6.2, 6.3, -3.6, 1.5), pend(0, 6.3, -3.6, 1.6), pend(6.2, 6.3, -3.6, 1.5), pend(-2, 7.4, 2.4, 0.8),
      { p: [0, 3.2, -8.4], c: '#5ab0ff', r: 3.4, k: 1.0, size: 1.2 }, { p: [0, 7.5, -8.4], c: '#5ab0ff', r: 3.6, k: 0.8, size: 1.2 },
      { p: [-12, 5.6, -11.5], c: '#dcecff', r: 3, k: 0.45 }, { p: [12, 6.8, -11.5], c: '#dcecff', r: 3, k: 0.4 }, { p: [DOOR_X, 4.4, -22], c: '#d8c8a0', r: 4, k: 1.2 }, { p: [DOOR_X, 4, -34], c: '#8fc0ff', r: 6, k: 1.4 },
      // floodlights on the ground at the foot of the cradle, and wall lights over the machines behind
      ...FLOODS.map(([x, z]): Lamp => ({ p: [x, 0.62, z - 0.25], c: '#ffdcb0', r: 1.9, k: 0.85, size: 0.2, haze: 0 })), { p: [-10.5, 3.4, -13.4], c: '#cfe0f4', r: 4.2, k: 0.8, haze: 0 }, { p: [14.5, 3.6, -13.6], c: '#cfe0f4', r: 4, k: 0.8, haze: 0 }, { p: [3.6, 8.6, -14.4], c: '#cfe0f4', r: 3.6, k: 0.5, haze: 0 }, { p: [-9.6, 1.6, -5.2], c: '#ffdcb0', r: 1.5, k: 0.6, haze: 0 }, { p: [9.9, 1.6, -5.2], c: '#ffdcb0', r: 1.5, k: 0.6, haze: 0 },
      // the strip lights between the ribs, on the wall round them
      ...[-4, -3, -2, 1, 5].map((i): Lamp => ({ p: [i * 3.6 + 1.8, 4.5 + (i & 1) * 0.6, WALL_Z + 1.1], c: '#dcebff', r: 1.7, k: 0.9, size: 0.6, haze: 0 })),
      { p: [-10.75, 4.7, -4.2], c: '#fff', r: 4.4, k: 1.2, b: true }, { p: [10.75, 4.7, -4.2], c: '#fff', r: 4.4, k: 1.2, b: true }, { p: [DOOR_X, 6.6, -15.6], c: '#fff', r: 3.6, k: 0.9, b: true }, { p: [-3.5, 6.4, -13], c: '#fff', r: 3.6, k: 0.7, b: true },
    ];
    const bake: Bake = { place, amb: 0.022, dir: this.look.keyDir, key: '#fff2de', keyK: 0.0, lamps, haze: 0.1 };
    const k = new SetKit(bin, u, this.low), conc = P('#4a4845', 'concrete'), steel = P('#5f6669', 'steel'), dark = P('#2a2e31', 'steel'), warn = { ...P('#b88a24', 'steel'), rough: 0.55 }, galv = { ...P('#8a9094', 'metal'), rough: 0.45 }, black = P('#151617', 'rubber'), q = rng(14);

    // ---- the shell: a wall of ribs and machines, with a doorway on the right
    const x0 = DOOR_X - 3, x1 = DOOR_X + 3;
    k.box(conc, (-30 + x0) / 2, 0, WALL_Z, x0 + 30, 18, 0.6); k.box(conc, (30 + x1) / 2, 0, WALL_Z, 30 - x1, 18, 0.6); k.box(conc, DOOR_X, 6.4, WALL_Z, 6, 11.6, 0.6);
    for (let i = -7; i <= 7; i++) {
      const x = i * 3.6; if (Math.abs(i) < 1 || (x > x0 - 1.2 && x < x1 + 1.2)) continue;
      k.box(conc, x, 0, WALL_Z + 0.7, 0.8, 18, 1.0); k.box(P('#4c4a47', 'concrete'), x, 6.6, WALL_Z + 1.0, 1.0, 0.7, 1.5); k.box({ ...P(i % 2 ? '#5a6a66' : '#6a6e70', 'steel') }, x + 1.8, 0.1, WALL_Z + 0.8, 2.1, 1.7 + q() * 0.7, 0.8); for (const e of [-0.52, 0.52]) { k.box(dark, x + 1.8 + e, 0.2, WALL_Z + 1.21, 0.96, 1.5, 0.02); k.box(galv, x + 1.8 + e + 0.36, 0.9, WALL_Z + 1.24, 0.03, 0.2, 0.03); }
      k.box(P('#eaf4ff', 'plain', 1.7), x + 1.8, 4.6 + (i & 1) * 0.6, WALL_Z + 0.5, 1.3, 0.05, 0.08); k.box(dark, x + 1.8, 4.66 + (i & 1) * 0.6, WALL_Z + 0.45, 1.4, 0.08, 0.2);
      for (let j = 0; j < 4; j++) { const c = [galv, steel, warn, P('#7a2f26', 'steel')][j], X = x + 1.0 + j * 0.36, R = [0.12, 0.08, 0.06, 0.09][j]; k.bar(c, [X, 2.7, WALL_Z + 0.55], [X, 14, WALL_Z + 0.55], R, 7); for (let y = 3.4; y < 12; y += 2.6) k.cyl(dark, X, y, WALL_Z + 0.55, R + 0.03, R + 0.03, 0.07, 8); }
      k.box(P('#5cff9a', 'plain', 1.2, 0), x + 1.5, 1.35, WALL_Z + 1.23, 0.03, 0.03, 0.02); k.box(P('#ffb040', 'plain', 1.2, 0), x + 1.62, 1.35, WALL_Z + 1.23, 0.03, 0.03, 0.02);
    }
    // cable trays along the wall
    for (const y of [3.2, 7.9]) { k.box(galv, -6.5, y, WALL_Z + 1.3, 24, 0.06, 0.5); for (let i = 0; i < 4; i++) k.bar(black, [-18, y + 0.1, WALL_Z + 1.15 + i * 0.1], [5, y + 0.1, WALL_Z + 1.15 + i * 0.1], 0.035, 5); }
    // Door frame with hazard teeth, and the second chamber: ribs running back to a smaller, violet heart.
    for (const s of [-1, 1]) { k.box(steel, DOOR_X + s * 3.2, 0, WALL_Z + 0.7, 0.8, 7, 1.4); for (let i = 0; i < 10; i++) k.box(i % 2 ? warn : P('#141618', 'steel'), DOOR_X + s * 3.2, i * 0.64, WALL_Z + 1.42, 0.82, 0.34, 0.03); }
    k.box(steel, DOOR_X, 6.2, WALL_Z + 0.7, 7.2, 0.9, 1.4); k.box(P('#ffb050', 'plain', 1.8, 0.3), DOOR_X, 6.55, WALL_Z + 1.42, 1.6, 0.12, 0.04);
    for (let i = 0; i < 5; i++) { const z = WALL_Z - 3 - i * 4; for (const s of [-1, 1]) k.box(conc, DOOR_X + s * 4.2, 0, z, 1.2, 8, 0.9); k.box(conc, DOOR_X, 6.6, z, 8.6, 0.9, 0.9); k.box(P('#eaf2ff', 'plain', 1.4), DOOR_X, 6.5, z + 0.3, 3, 0.05, 0.14); }
    k.box(P('#4a4845', 'concrete'), DOOR_X, 0, WALL_Z - 25, 26, 14, 0.5); k.box(P('#565450', 'concrete'), DOOR_X, 0, WALL_Z - 12, 9, 0.06, 24); k.cyl(P('#8cc4ff', 'plain', 1.8, 0.5), DOOR_X, 0.8, WALL_Z - 20, 0.8, 0.8, 9, 16); for (const y of [0.4, 3.4, 6]) k.cyl(conc, DOOR_X, y, WALL_Z - 20, 1.5, 1.3, 0.6, 16);

    // ---- the cradle of the column
    const ring = (y: number, R: number, h: number, p: Paint, z = COL_Z) => k.add(new THREE.CylinderGeometry(R, R, h, 40, 1), p, 0, y, z);
    ring(0.3, 4.3, 0.6, conc); ring(0.8, 3.6, 0.5, steel); ring(1.1, 3.2, 0.14, dark); ring(1.35, 3.0, 0.4, galv); k.add(new THREE.TorusGeometry(4.15, 0.025, 5, 48).rotateX(Math.PI / 2), galv, 0, 1.6, COL_Z); k.add(new THREE.TorusGeometry(4.15, 0.02, 5, 48).rotateX(Math.PI / 2), galv, 0, 1.15, COL_Z); for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; k.bar(galv, [Math.sin(a) * 4.15, 0.6, COL_Z + Math.cos(a) * 4.15], [Math.sin(a) * 4.15, 1.6, COL_Z + Math.cos(a) * 4.15], 0.018, 5); }
    for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283; k.cyl(galv, Math.sin(a) * 3.35, 1.05, COL_Z + Math.cos(a) * 3.35, 0.07, 0.07, 0.14, 6); }
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; k.box(i % 2 ? warn : dark, Math.sin(a) * 4.32, 0.12, COL_Z + Math.cos(a) * 4.32, 0.5, 0.34, 0.06, 0, a, 0); }
    ring(9.2, 3.2, 0.8, steel); ring(8.7, 2.8, 0.14, galv); ring(10.4, 4.4, 1.6, dark); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + 0.35; k.beam(steel, [Math.sin(a) * 2.45, 1.4, COL_Z + Math.cos(a) * 2.45], [Math.sin(a) * 2.45, 8.7, COL_Z + Math.cos(a) * 2.45], 0.22); }
    // Coils on both sides, with insulator rings.
    for (const s of [-1, 1]) {
      const X = s * 9.2, Z = -6.4;
      k.cyl(steel, X, 0, Z, 0.9, 0.75, 0.6, 18); k.cyl(dark, X, 0.6, Z, 0.32, 0.3, 2.9, 14);
      for (let i = 0; i < 8; i++) { k.cyl({ ...P('#9a5c34', 'metal'), rough: 0.4 }, X, 0.75 + i * 0.32, Z, 0.5 - i * 0.012, 0.5 - i * 0.012, 0.2, 26); k.cyl({ ...P('#5a3a2c', 'plain'), rough: 0.25 }, X, 0.96 + i * 0.32, Z, 0.6 - i * 0.015, 0.5 - i * 0.015, 0.07, 26); }
      k.add(new THREE.TorusGeometry(0.42, 0.13, 12, 30).rotateX(Math.PI / 2), { ...P('#b0b4b6', 'metal'), rough: 0.3 }, X, 3.62, Z); k.cyl(galv, X, 3.4, Z, 0.2, 0.2, 0.3, 14);
      k.cable(black, [X, 0.8, -6.8], [s * 3.6, 0.7, -9.4], 0.3, 0.1); k.cable(black, [X, 0.6, -6.9], [s * 3.4, 1.0, -9.8], 0.4, 0.08);
      k.cable(black, [s * 14, 9.6, -9], [s * 3.4, 9.6, -10], 1.4, 0.1); k.cable(black, [s * 13, 11, -9], [s * 3.4, 10.6, -10], 1.9, 0.08);
      // Near pillars with a strobe; pipes with joints that leak.
      k.box(conc, s * 11.2, 0, -4.9, 0.8, 14, 0.8); for (let y = 0; y < 6; y++) k.box(warn, s * 11.2, 0.2 + y * 0.32, -4.48, 0.82, 0.16, 0.02); k.cyl(dark, s * 10.72, 4.55, -4.42, 0.12, 0.12, 0.06, 14); k.cyl(P('#ff3524', 'plain', 2.4, 1), s * 10.72, 4.61, -4.42, 0.085, 0.07, 0.17, 14);
      k.bar(steel, [s * 6.6, 1.1, -6.9], [s * 10.6, 1.1, -6.9], 0.2, 10); k.bar(steel, [s * 6.6, 1.1, -6.9], [s * 6.6, 0, -6.9], 0.2, 10); k.cyl(warn, s * 7.7, 0.82, -6.9, 0.28, 0.28, 0.56, 10); k.bar(dark, [s * 6.4, 0.6, -7.2], [s * 11, 0.6, -7.2], 0.13, 8);
      // (their lamps hang over the floor: enamel shades on long rods)
      for (const X of s < 0 ? [-6.2, 0] : [6.2]) { k.bar(dark, [X, 6.55, -3.6], [X, 14, -3.6], 0.018, 4); k.cyl(P('#3c4a44', 'steel'), X, 6.32, -3.6, 0.42, 0.09, 0.26, 24); k.cyl(P('#fff0d4', 'plain', 5), X, 6.33, -3.6, 0.13, 0.13, 0.03, 12); }
      // Control desks.
      k.box(dark, s * 13.6, 0, -6, 2.4, 1.1, 1.4); k.box(P('#7a8488', 'steel'), s * 13.6, 1.12, -5.8, 2, 0.04, 0.8, 0.4); for (let i = 0; i < 14; i++) k.box(P(['#5cff9a', '#ffb040', '#e8eef0'][i % 3], 'plain', 1), s * 13.6 - 0.85 + (i % 7) * 0.28, 1.16 + (i > 6 ? 0.08 : 0), -5.95 + (i > 6 ? -0.2 : 0.2), 0.05, 0.03, 0.05);
    }
    // Basin and lip of the coolant falls on the left.
    k.box(conc, -9.6, 0, -15, 7.6, 0.7, 2.2); k.box(P('#0e1a20', 'glass'), -9.6, 0.62, -14.6, 7, 0.1, 1.2); for (let i = 0; i < 3; i++) { k.bar(steel, [-11.8 + i * 2.2, 8.2, -17.4], [-11.8 + i * 2.2, 8.2, -15.4], 0.55, 12); k.cyl(warn, -11.8 + i * 2.2, 7.6, -16.2, 0.62, 0.62, 1.2, 12); }
    // Catwalks across the hall, with rails, hangers, lights.
    const walk = (y: number, z: number, a: number, b: number) => {
      const w = b - a, c = (a + b) / 2; k.box(P('#5a5e60', 'plate'), c, y, z, w, 0.08, 1.3); k.beam(steel, [a, y - 0.08, z + 0.6], [b, y - 0.08, z + 0.6], 0.24); k.box(warn, c, y + 0.04, z + 0.66, w, 0.12, 0.02);
      for (const ry of [0.55, 1.05]) k.bar(steel, [a, y + ry, z + 0.62], [b, y + ry, z + 0.62], 0.03, 4); for (let x = a; x <= b + 0.01; x += w / Math.ceil(w / 1.8)) k.bar(steel, [x, y, z + 0.62], [x, y + 1.05, z + 0.62], 0.03, 4);
      for (let x = a + 1; x < b; x += 3.4) { k.bar(steel, [x, y, z], [x, 14, z], 0.035, 4); k.box(P('#eaf4ff', 'plain', 2.4), x + 1.2, y - 0.08, z, 0.8, 0.03, 0.1); k.box(dark, x + 1.2, y - 0.05, z, 0.9, 0.05, 0.16); }
    };
    walk(5.6, -14.2, -17, -4.6); walk(7.4, -14.2, 4.6, 17);
    // The crane's rails, and pedestals for the arms.
    for (const z of [-6.2, -7.2]) k.beam(warn, [-20, 7.3, z], [20, 7.3, z], 0.32); for (let x = -18; x <= 18; x += 4.5) k.bar(steel, [x, 7.4, -6.7], [x, 14, -6.7], 0.06, 4);
    for (const a of ARMS) { k.cyl(dark, a.x, 0, a.z, 0.85, 0.7, 0.5, 16); k.cyl(warn, a.x, 0.5, a.z, 0.62, 0.55, 0.35, 16); k.box(steel, a.x - a.f * 1.7, 0, a.z + 0.2, 0.9, 0.7, 0.9); k.cyl(galv, a.x - a.f * 1.7, 0.7, a.z + 0.2, 0.12, 0.1, 0.28, 12); }
    for (const [x, z, t] of [[-2.9, -6.45, 0.25], [2.9, -6.65, -0.25]] as const) k.at(x, 0, z, 0, t, 0, () => { k.box(dark, 0, 1.62, -0.05, 1.05, 0.68, 0.08); k.bar(galv, [0, 0, -0.08], [0, 1.7, -0.08], 0.03, 8); k.box(dark, 0, 0, -0.08, 0.5, 0.04, 0.4); });
    for (const s of [-1, 1]) k.box(dark, s * 13.6, 1.44, -6.4, 1.6, 0.95, 0.08);
    k.box(dark, -6.2, 4.62, -13.48, 2.7, 0.58, 0.1);
    for (const [x, z] of FLOODS) k.at(x, 0, z, -0.45, 0, 0, () => { k.box(dark, 0, 0.36, 0, 0.42, 0.28, 0.12); k.box(P('#ffe6c4', 'plain', 3), 0, 0.39, -0.066, 0.36, 0.22, 0.01); for (const e of [-0.24, 0.24]) k.bar(galv, [e, 0.0, 0.2], [e, 0.52, 0], 0.014, 5); k.cable(black, [0, 0.4, 0.07], [Math.sign(x) * 1.4, 0.02, 0.5], 0.1, 0.012); });
    this.put(k.build(bake));

    // ---- real things on the floor of the hall (scanned, see scans.ts)
    this.dress([
      { n: 'old_military_crate', p: [-8.6, 0, -4.4], ry: 0.25 }, { n: 'old_military_crate', p: [-8.5, 0.3, -4.45], ry: -0.1, s: 0.92 },
      { n: 'barrel_03', p: [9.0, 0, -4.6] }, { n: 'barrel_03', p: [9.7, 0, -4.2], ry: 1.4 }, { n: 'cardboard_box_01', p: [-10.2, 0, -3.5], ry: 0.6, s: 1.5 }, { n: 'metal_trash_can', p: [6.6, 0, -5.2], ry: 0.5 },
    ], { k: 0.85 });

    // ---- everything that moves
    const m = new SetKit(bin, u, this.low);
    for (let i = 0; i < 3; i++) { // containment rings: segmented, each with its own clamps and lights
      const R = 2.75 + i * 0.5, w = 0.55 - i * 0.08, n = 5 + i; m.now = RING + i;
      for (let j = 0; j < n; j++) { const a0 = (j / n) * 6.283, len = (6.283 / n) * (i === 1 ? 0.94 : 0.8); m.add(new THREE.TorusGeometry(R, 0.2 - i * 0.02, 6, 9, len), i === 1 ? P('#7a5a28', 'rust') : i ? steel : galv, 0, 0, 0, Math.PI / 2, 0, a0, 1, 1, w * 5); const a = a0 + len * 0.5; m.at(Math.cos(a) * R, 0, Math.sin(a) * R, 0, -a, 0, () => { m.box(dark, 0.12, -w * 0.8, 0, 0.5, w * 1.6, 0.8); m.box(P('#ffb050', 'plain', 1.6, 0.5), 0.39, -0.03, 0, 0.02, 0.06, 0.06); for (const e of [-0.26, 0.26]) m.cyl(galv, 0.3, w * 0.8, e, 0.05, 0.05, 0.06, 6); }); }
      m.add(new THREE.TorusGeometry(R - 0.16, 0.03, 6, 48), { ...P('#9a5c34', 'metal'), rough: 0.35 }, 0, 0, 0, Math.PI / 2);
    }
    for (const [i, s] of [[DOOR_L, -1], [DOOR_R, 1]] as const) { m.now = i; m.box(P('#5a6062', 'steel'), s * 1.42, 0, 0, 2.84, 6.3, 0.5); for (let j = 0; j < 4; j++) m.box(steel, s * 1.42, 0.5 + j * 1.5, 0.3, 2.7, 0.22, 0.14); for (let j = 0; j < 8; j++) m.box(j % 2 ? warn : P('#141618', 'steel'), s * 0.16, j * 0.78, 0.27, 0.3, 0.4, 0.03); m.box(P('#c8c2b0', 'plain'), s * 1.6, 3.2, 0.28, 0.5, 0.34, 0.01); }
    const orange = { ...P('#b8642a', 'steel'), rough: 0.45 };
    for (const s of [0, 1]) {
      const b = ARM + s * 3;
      m.now = b; m.cyl(orange, 0, 0, 0, 0.5, 0.42, 0.5, 14); m.box(orange, 0, 0.3, 0, 0.42, 2.1, 0.5); m.cyl(dark, 0, 2.1, 0, 0.36, 0.36, 0.7, 14, Math.PI / 2); m.bar(galv, [-0.3, 0.4, 0], [-0.26, 1.9, 0], 0.07);
      m.now = b + 1; m.box(orange, 0, 0, 0, 0.34, 1.9, 0.4); m.cyl(dark, 0, 1.62, 0, 0.27, 0.27, 0.54, 12, Math.PI / 2); m.cable(black, [0.2, 0, 0.1], [0.2, 1.8, 0.1], -0.2, 0.035);
      m.now = b + 2; m.box(steel, 0, 0, 0, 0.2, 0.8, 0.24); m.box(dark, 0, 0.75, 0, 0.5, 0.2, 0.34); for (const e of [-1, 1]) m.bar(steel, [e * 0.2, 0.9, 0], [e * 0.1, 1.35, 0], 0.05, 5); m.cyl(P('#ffe0a0', 'plain', 4), 0, 0.95, 0, 0.05, 0.03, 0.2, 6);
    }
    m.now = TROLLEY; m.box(dark, 0, -0.35, 0, 1.6, 0.6, 1.5); m.box(warn, 0, -0.2, 0.77, 1.3, 0.24, 0.03); for (const s of [-1, 1]) m.cyl(steel, s * 0.55, -0.5, 0.5, 0.14, 0.14, 0.3, 8, Math.PI / 2);
    m.now = CAGE; for (const s of [-1, 1]) m.bar(black, [s * 0.3, 0, 0], [s * 0.3, 6, 0], 0.03, 4); m.box(steel, 0, -0.15, 0, 1.1, 0.2, 0.7); m.cyl(P('#8cc4ff', 'plain', 1.2, 0.4), 0, -1.45, 0, 0.26, 0.26, 1.2, 18); for (const y of [-1.6, -0.95, -0.35]) m.cyl(dark, 0, y, 0, 0.4, 0.4, 0.16, 14); for (const e of [-1, 1]) m.bar(steel, [e * 0.4, -0.1, 0.1], [e * 0.4, -1.5, 0.1], 0.04, 4);
    m.now = WHEEL; m.add(new THREE.TorusGeometry(0.34, 0.045, 6, 18), P('#8a2c20', 'steel')); for (let i = 0; i < 3; i++) m.bar(P('#8a2c20', 'steel'), [Math.cos(i * 2.09) * 0.34, Math.sin(i * 2.09) * 0.34, 0], [0, 0, 0], 0.03, 4);
    m.now = HEART; m.add(new THREE.TorusGeometry(1.9, 0.14, 5, 24), P('#8cc4ff', 'plain', 1.6, 0.5), 0, 0, 0, 0.5);
    for (const i of [0, 1]) { m.now = FANS + i; for (let j = 0; j < 5; j++) m.at(0, 0, 0, 0, 0, j * 1.2566, () => m.box(steel, 0, 0.15, 0, 0.42, 1.05, 0.05, 0, 0.5, 0)); m.cyl(dark, 0, -0.2, 0, 0.2, 0.2, 0.4, 10, Math.PI / 2); m.add(new THREE.TorusGeometry(1.35, 0.1, 5, 22), dark); }
    this.put(m.build({ ...bake, occ: undefined, free: true, amb: 0.1, lamps: [{ p: [0, 6.3, -3.6], c: '#fff0d8', r: 4, k: 0.9 }], dir: new THREE.Vector3(0.25, -0.8, -0.5), key: '#e8eef0', keyK: 0.3 }, undefined, this.parts.m));

    // ---- the column itself
    const col = this.put(new THREE.Mesh(bin.add(new THREE.CylinderGeometry(1.85, 1.85, 15, 32, 1, true)), bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uC: this.colour, uSurge: this.surge },
      vertexShader: 'varying vec2 vUv; varying float vN; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC; uniform vec4 uCrown; uniform float uTime, uDim, uPulse, uSurge; varying vec2 vUv; varying float vN;
        void main() {
          // Thick glass, and behind it water that glows: brightest in the middle, clouded by what drifts through.
          vec2 q = vUv * vec2(3.0, 2.2);
          float n = texture2D(uNoise, q * 0.35 + vec2(uTime * 0.012, -uTime * 0.07)).r, m = texture2D(uNoise, q * vec2(0.9, 0.3) + vec2(-uTime * 0.02 + n * 0.3, -uTime * 0.16)).r, core = pow(vN, 2.2);
          vec3 col = mix(uC, uCrown.rgb * 1.2, min(0.8, length(uCrown.rgb))), pale = mix(col, vec3(0.8, 0.92, 1.0), 0.55);
          vec3 c = col * (0.10 + 0.30 * smoothstep(0.35, 0.65, n)) * (0.35 + 0.65 * vN) + pale * core * core * (1.9 + uSurge * 3.0) * (0.55 + 0.9 * smoothstep(0.4, 0.62, m)) * uPulse;
          // the glass itself: a dark edge, two long reflections, seams between its panes
          c *= smoothstep(0.0, 0.28, vN); c += vec3(0.16, 0.18, 0.2) * (smoothstep(0.02, 0.0, abs(vUv.x - 0.93)) + 0.6 * smoothstep(0.012, 0.0, abs(vUv.x - 0.08)));
          c *= 1.0 - 0.75 * smoothstep(0.012, 0.004, abs(fract(vUv.y * 5.0) - 0.5) / 5.0);
          gl_FragColor = vec4(c * mix(0.35, 1.0, uDim), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })))); col.position.set(0, 8.6, COL_Z); col.frustumCulled = false;

    // ---- monitors: on the desks, on a stand by the cradle, under the catwalk
    const signs: Panel[] = [{ p: [-2.9, 1.95, -6.4], w: 0.95, h: 0.6, ry: 0.25, mode: 0, seed: 1 }, { p: [2.9, 1.95, -6.6], w: 0.95, h: 0.6, ry: -0.25, mode: 1, seed: 2 }, { p: [-13.6, 1.9, -6.3], w: 1.5, h: 0.85, mode: 0, seed: 3 }, { p: [13.6, 1.9, -6.3], w: 1.5, h: 0.85, mode: 1, seed: 4 }, { p: [-6.2, 4.9, -13.4], w: 2.6, h: 0.5, mode: 2, seed: 5 }];
    this.put(panels(bin, u, signs, READOUT, { uMarks: { value: markStrip(bin, cast.marks) }, uShow: this.show }, false, 'uniform sampler2D uMarks; uniform vec4 uShow;'));

    this.flows = this.put(plumes(bin, u, [
      { p: [-11.8, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#8a9aa4', hi: '#5a6c78', a: 0.75, v: -7, light: 0.12 }, { p: [-9.6, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#8a9aa4', hi: '#5a6c78', a: 0.75, v: -8, light: 0.12 }, { p: [-7.4, 0.6, -15.3], w: 1.9, h: 7.4, foot: 1.2, lo: '#8a9aa4', hi: '#5a6c78', a: 0.75, v: -7.5, light: 0.12 },
      { p: [-9.6, 0.4, -14], w: 9, h: 2.8, foot: 0.9, lo: '#5a666c', hi: '#3a4348', a: 0.45, v: 0.8 }, { p: [DOOR_X, 0, -16.6], w: 8, h: 4.6, foot: 0.8, lo: '#6a7078', hi: '#3a4048', a: 0.45, v: 0.8 },
      { p: [-3.4, 0.9, -8.4], w: 1.6, h: 5, foot: 0.12, lo: '#8a9092', hi: '#4a5052', a: 0.42, v: 6, lean: -0.6 }, { p: [3.4, 0.9, -8.4], w: 1.6, h: 5, foot: 0.12, lo: '#8a9092', hi: '#4a5052', a: 0.42, v: 6, lean: 0.6 },
    ]));
    if (!low) this.put(haze(bin, u, [{ y: 0, z: -9.6, w: 40, h: 2.4, c: '#1c262c', a: 0.4, v: 0.01 }, { y: 4, z: -16, w: 44, h: 9, c: '#141c22', a: 0.45, v: 0.004 }]));
    const points: Beacon[] = [];
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) points.push({ p: [s * (6 + i * 3.4), s < 0 ? 5.45 : 7.25, -13.8], c: '#e0f0ff', s: 0.9, k: 0.5 });
    for (const x of [-6.2, 0, 6.2]) points.push({ p: [x, 6.3, -3.55], c: '#ffeed0', s: 1.7, k: 0.55 });
    points.push({ p: [DOOR_X, 4.6, WALL_Z - 18], c: '#8cc0ff', s: 5, k: 0.5 });
    this.lights(points);

    // Both ends: a guard of steel posts and wire mesh, with a lamp on each post that lights when it is struck.
    this.barriers(bake, (b, side) => {
      for (const z of [-5, -1.7, 1.6]) { b.box(warn, 0, 0, z, 0.3, 0.05, 0.3); b.box({ ...P('#a8802a', 'steel') }, 0, 0, z, 0.12, 3.2, 0.12); b.cyl(P('#ff5030', 'plain', 1.6, 1), -side * 0.02, 3.2, z, 0.06, 0.05, 0.12, 12); }
      for (const y of [0.25, 1.65, 3.1]) b.bar(steel, [0, y, -5], [0, y, 1.6], 0.03, 6); for (const [z0, z1] of [[-5, -1.7], [-1.7, 1.6]] as const) b.box(P('#c8c2b0', 'plain'), -side * 0.03, 1.9, (z0 + z1) / 2, 0.01, 0.34, 0.5);
    });
    for (const i of [0, 1]) {
      const f = this.put(new THREE.Mesh(bin.add(new THREE.PlaneGeometry(6.6, 2.85)), bin.add(new THREE.ShaderMaterial({
        uniforms: { ...u, uHit: this.field[i] }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vP; uniform float uHit, uTime; void main() { vP = position.xy; vec3 p = position; p.z += uHit * 0.05 * sin(uTime * 60.0 + p.x * 4.0) * cos(p.x * 0.47) ; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
        fragmentShader: `uniform vec3 uLampB; uniform float uDim, uHit, uMain; varying vec2 vP;
          void main() { vec2 g = vec2(vP.x + vP.y, vP.x - vP.y) * 11.0, w = fwidth(g), l = abs(fract(g) - 0.5) - 0.42; float wire = max(smoothstep(-w.x, w.x, l.x), smoothstep(-w.y, w.y, l.y)), a = mix(wire, 0.17, smoothstep(0.25, 0.7, max(w.x, w.y)));
            gl_FragColor = vec4((vec3(0.20, 0.21, 0.22) * uMain + uLampB * 0.25 + vec3(0.5, 0.4, 0.3) * uHit) * uDim, a * 0.9);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }))));
      f.position.set((i ? 1 : -1) * WALL, 1.68, -1.7); f.rotation.y = Math.PI / 2; f.renderOrder = 4;
    }

    const marks = tex(bin, 1024, 512, (g, W, H) => { // yellow lines, stencils, oil
      const r = rng(3); g.clearRect(0, 0, W, H); g.strokeStyle = 'rgba(150,108,24,.85)'; g.lineWidth = 9; g.strokeRect(24, 60, W - 48, H - 130); g.setLineDash([26, 26]); g.lineWidth = 16; g.beginPath(); g.moveTo(0, 26); g.lineTo(W, 26); g.stroke(); g.setLineDash([]);
      g.fillStyle = 'rgba(150,146,132,.6)'; g.font = '700 44px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillText('BAY 04', 60, 118); g.fillText('KEEP CLEAR', W - 260, 118);
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.7})`; g.fillRect(r() * W, r() * H, 1 + r() * 16, 1 + r() * 4); } g.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 18; i++) { const x = r() * W, y = r() * H, R = 14 + r() * 60, gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, 'rgba(6,6,7,.7)'); gr.addColorStop(1, 'rgba(6,6,7,0)'); g.fillStyle = gr; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
    }, false);
    this.ground({ litter: { seed: 53, n: 520, clump: 0.3, edges: 0.2, area: [-12, 12, -5.6, 3.0], rows: [2.4, 1.6], bits: [{ surf: 'metal_plate', tint: '#8d9193', size: [0.014, 0.019], flat: 0.55, share: 1 }] }, surf: 'metal_plate', size: 1.4, tint: '#5c5f61', rough: 0.72, sheen: 0.6, wet: 0.2, puddles: 0.45, metal: 0.75, joints: [2.4, 1.6, 0.008, 0.75], print: { map: marks, w: 19, d: 9, x: 0, z: -1.2, rough: 1 }, zFar: WALL_Z, mirrors: [
      { p: [0, 3.6, -9], c: '#5ab0ff', r: 1.5, k: 1.1 }, { p: [0, 6.3, -3.6], c: '#fff0d8', r: 0.14, k: 160 }, { p: [-6.2, 6.3, -3.6], c: '#fff0d8', r: 0.14, k: 160 }, { p: [6.2, 6.3, -3.6], c: '#fff0d8', r: 0.14, k: 160 }, { p: [-10.7, 4.7, -4.4], c: '#ffffff', r: 0.3, k: 5, b: 1 },
    ] }, bake);
    this.drift({ n: 70, c: '#dfe8f0', k: 0.4, box: [-9, 0, -6, 9, 6, 2.5], v: [0.08, 0.12, 0], swirl: 0.2, size: 0.016 });
  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, P2 = this.parts, tense = step01(0.2, 1, mood.heat), alarm = step01(1.1, 1.9, mood.heat);
    // The heartbeat quickens; in the alarm it stutters.
    this.pulseT += dt * (2.4 + 2.2 * tense + 4 * alarm); const beat = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.sin(this.pulseT), 2), strobe = Math.max(0, Math.sin(t * (2.2 + 4 * alarm))) ** 4;
    const dead = mood.koAge < 0.9 ? (Math.random() < mood.koAge ? 0.8 : 0.08) : 1;
    this.u.uPulse.value = beat * dead;
    // The work lights fail as it gets worse (never all of them), and the beacons turn over amber into red.
    const sick = alarm > 0.05 && Math.sin(t * 17) * Math.sin(t * 3.7) > 0.72 ? 0.55 : 1; this.u.uMain.value = (1 - 0.55 * alarm) * sick * (dead < 0.5 ? 0.3 : 1); this.key = (1 - 0.25 * alarm) * (sick < 1 ? 0.8 : 1);
    this.u.uLampB.value.copy(this.lampB.copy(this.amber).lerp(this.red, alarm)).multiplyScalar((0.05 + 0.4 * tense + 1.5 * alarm) * (0.35 + 0.65 * strobe) * (1 - 0.8 * mood.hush));
    this.surge.value = Math.max(0, 1 - Math.abs(mood.koAge - 1.2) * 1.5) + mood.crown * 0.5;
    this.colour.value.copy(this.teal).lerp(this.amber, tense * 0.45 * (1 - alarm)).lerp(this.red, alarm); this.core2.copy(this.colour.value);
    for (let i = 0; i < 2; i++) this.field[i].value = this.kick[i].value;
    glow.put(CELL.dot, 0, 3.8, -8.4, 9, 12, 0, this.core2, 0.16 * beat * dim * dead);

    // Containment rings: each its own way, faster and more crooked as things get worse.
    const sp = 0.35 + 0.8 * tense + 1.6 * alarm + mood.crown * 3; for (let i = 0; i < 3; i++) { this.ringA[i] += dt * sp * SPIN[i]; const w = 0.05 + 0.1 * tense + 0.2 * alarm + 0.15 * mood.crown; P2.set(RING + i, 0, RING_Y[i] + Math.sin(t * 0.7 + i * 2) * 0.35, COL_Z, Math.sin(t * (0.6 + i * 0.13) + i) * w + 0.04, this.ringA[i], Math.cos(t * (0.5 + i * 0.17)) * w); }

    // Strobes.
    for (const s of SIDES) { const k = (0.1 + 0.5 * tense + 0.5 * alarm) * strobe; glow.put(CELL.dot, s * 10.72, 4.7, -4.2, 1.6, 1.6, 0, this.lampB, (0.06 + 0.7 * k) * dim, 1.6); if (alarm > 0.02) { const a = t * 3.2 + s; this.beams.add(s * 10.75, 4.77, -4.4, 0.1, s * 10.75 + Math.sin(a) * 9, 3.4, -4.4 + Math.cos(a) * 9, 1.3, this.red, 0.2 * alarm * dim, 1); } }
    this.gain = alarm * 0.15 * strobe + this.surge.value * 0.25;

    for (const x of LAMPS) this.beams.add(x, 6.3, -3.6, 0.3, x, 0, -3.1, 2.4, this.weld, 0.09 * this.u.uMain.value * dim, 1.3);
    this.machines(f, tense, alarm);

    // Steam: the joints breathe, then blow; geysers beside the cradle in the alarm.
    const on = this.flows.on; on[3] = 1; on[4] = this.door.open; on[5] = alarm * (Math.sin(t * 1.3) > -0.3 ? 1 : 0.4); on[6] = alarm * (Math.sin(t * 1.1 + 2) > -0.3 ? 1 : 0.4); this.flows.tint.value.setRGB(1 + 1.2 * alarm, 1 - 0.45 * alarm, 1 - 0.65 * alarm);
    soft.emit(STEAM, 7.7, 1.2, -6.4, times(this.low ? 1 : 3, dt), this.steam, 1.9); soft.emit(STEAM, -7.7, 1.2, -6.4, times(this.low ? 1 : 3, dt), this.steam, 1.2);
    const v = this.vent; if ((v.t -= dt) < 0) { const p = PIPES[v.i]; soft.emit(JET, p[0], p[1], p[2] + 0.3, times(46, dt), this.steam, p[0] < 0 ? 0.7 : 2.4, 1.1); if (v.t < -0.8) { v.t = between(2, 6) * (1 - 0.65 * alarm); v.i = Math.floor(Math.random() * PIPES.length); } }

    // Lightning from the coils to the rings, and right across the ceiling.
    for (let i = 0; i < 2; i++) {
      const a = this.arcs[i], s = i ? 1 : -1; a.t -= dt;
      if (a.t < -0.6 - Math.random() * 4 * (1 - 0.7 * alarm)) { a.t = 0.22 + Math.random() * 0.25; a.r = Math.random() * 6; if (!this.low) glow.emit(BURST, s * 9.2, 3.7, -6.3, 6, this.arc, Math.PI / 2, 0.4); }
      if (a.t > 0) { const j = Math.floor(t * 28 + a.r) % 3; this.bolt(f, s * 9.2, 3.8, -6.6, s * 3.2, 5 + j * 0.6, -8.4, (j - 1 || 0.6) * 2.2); glow.put(CELL.dot, s * 9.2, 3.7, -6.2, 2.0, 2.0, 0, this.arc, 0.6 * dim); }
    }
    for (const s of SIDES) {
      const w = this.went[s < 0 ? 0 : 1]; if (w > 0.6) continue;
      // The coil has found the mesh: down the post, and out of it into whoever was thrown there.
      const k = 1 - w / 0.6, j = Math.floor(t * 24) % 3;
      this.bolt(f, s * 9.2, 3.7, -6.2, s * 9.7, 2.9, -1.6, (j - 1 || 0.7) * 1.8); this.bolt(f, s * 9.68, 3.1, -0.6, s * 8.9, 0.5 + 0.35 * j, 0.15, (j % 2 ? 1 : -1) * 1.5);
      glow.put(CELL.dot, s * 9.1, 1.2, 0.2, 3.4 * k + 0.8, 3.4 * k + 0.8, 0, this.arc, 0.45 * k * dim, 1.6); if (Math.random() < dt * 26 * k) glow.emit(BURST, s * 9.6, between(0.4, 3), between(-1.4, 0.6), this.low ? 3 : 7, this.arc, s < 0 ? 0 : Math.PI, 0.9);
    }
    const r = this.roof; if ((r.t -= dt) < 0) { r.on = 0.35 + 0.3 * alarm; r.t = between(4, 9) * (1 - 0.7 * alarm) + 0.5; r.x = between(-5, 5); r.w = between(5, 9); r.seed = Math.random() * 9; if (alarm > 0.3) this.rumble = Math.max(this.rumble, 0.2); }
    if (r.on > 0) { r.on -= dt; const j = Math.floor(t * 26 + r.seed) % 4; for (const s of SIDES) this.bolt(f, r.x, 6.9, -9, r.x + s * r.w, 6.1 + 0.3 * j, -9, (j % 2 ? 1 : -1) * 2.4); glow.put(CELL.dot, r.x, 6.8, -9, 9, 4, 0, this.arc, 0.16 * dim); }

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
    P2.set(HEART, DOOR_X, 4.4 + Math.sin(t), WALL_Z - 20, t * 0.9, t * 0.7, 0); if (d.open > 0.05) for (let i = -1; i < 2; i++) this.beams.add(DOOR_X + i * 0.4, 3.6, WALL_Z - 4, 0.6 * d.open, DOOR_X + i * 2.6 - 2, 0, -8, 1.8 * d.open, HAZE, 0.16 * d.open * dim, 0.9);

    // Arms: pick a pose, go there, work, pick another. In the alarm they thrash.
    for (let s = 0; s < 2; s++) {
      const h = this.hands[s], a = ARMS[s], b = ARM + s * 3, sp = 1 - Math.exp(-dt * (2.2 + 4 * alarm));
      if ((h.t -= dt) < 0) { h.weld = !h.weld && Math.random() < 0.6 ? 1 : 0; h.t = h.weld ? between(1, 2.2) : between(0.9, 2.2) * (1 - 0.6 * alarm); if (!h.weld) { h.ta = between(-0.15, 0.65); h.tb = between(0.6, 1.5); h.tc = between(0.1, 1.1); h.ty = between(-0.6, 0.6); } }
      h.a += (h.ta - h.a) * sp; h.b += (h.tb - h.b) * sp; h.c += (h.tc - h.c) * sp; h.yaw += (h.ty - h.yaw) * sp;
      P2.set(b, a.x, 0.75, a.z, 0, h.yaw + (a.f > 0 ? 0 : Math.PI), -h.a * 0.35); P2.on(b, b + 1, 0, 2.15, 0, 0, 0, -h.b); P2.on(b + 1, b + 2, 0, 1.65, 0, 0, 0, -h.c);
      if (h.weld && dim > 0.4) { V.set(0, 1.35, 0).applyMatrix4(P2.m[b + 2]); if (Math.random() < 0.7) { glow.put(CELL.dot, V.x, V.y, V.z, 0.5, 0.5, 0, this.weld, 1, 5); glow.put(CELL.dot, V.x, V.y, V.z - 0.2, 2.6, 2.2, 0, this.weld, 0.2); } glow.emit(FALL_SPARK, V.x, V.y, V.z, times(this.low ? 12 : 34, dt), this.weld, -1.57, 0.7); }
    }
    // The crane carries a cell from one end to the other.
    const c = this.crane, dx = c.to - c.x; c.v += (Math.sign(dx) * Math.min(2.4 + alarm * 1.5, Math.abs(dx)) - c.v) * Math.min(1, dt * 1.5); c.x += c.v * dt; if (Math.abs(dx) < 0.15) { c.to = between(-13, 13); }
    const low = 1.2 + 0.55 * Math.sin(t * 0.37), sw = c.v * 0.05 + 0.02 * Math.sin(t * 1.6); P2.set(TROLLEY, c.x, 7.4, -6.7); P2.set(CAGE, c.x - sw * low, 6.9 - low, -6.7, 0, t * 0.2, sw); glow.put(CELL.dot, c.x - sw * 3, 6 - low, -6.3, 1.5, 1.8, 0, this.core2, 0.12 * dim);
    P2.set(WHEEL, -7.7, 1.75, -6.75, 0, 0, t * (0.5 + 3 * tense)); P2.set(FANS, -15, 4.2, -16.4, 0, 0, t * 4); P2.set(FANS + 1, 14.6, 4.2, -16.4, 0, 0, -t * 3.4);
  }

  cue(c: Cue, _x: number, f: ArenaFrame) {
    if (c === 'ko') { this.flash = 1; this.rumble = 0.55; for (let i = 0; i < 4; i++) f.glow.emit(FAR_SPARK, 0, 2 + i * 2, -8, this.low ? 6 : 12, this.arc, 1.57, 0.55); this.roof.t = 0; }
    if (c === 'crown') { this.flash = 0.7; this.roof.t = 0; this.arcs[0].t = this.arcs[1].t = 0.6; }
    if (c === 'round') { this.door.to = 1; this.door.t = 9; }
    if (c === 'blow') this.arcs[Math.random() < 0.5 ? 0 : 1].t = 0.35;
  }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.arcs[side < 0 ? 0 : 1].t = 0.5; f.glow.emit(GLASS, side * (WALL - 0.1), Math.max(1, y), -0.5, this.low ? 6 : 16, this.arc, side < 0 ? 0.6 : 2.5); }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    this.arcs[side < 0 ? 0 : 1].t = 0.7; this.flash = Math.max(this.flash, 0.75);
    f.glow.emit(BURST, side * (WALL - 0.2), 1.3, 0.1, this.low ? 14 : 34, this.arc, side < 0 ? 0.2 : Math.PI - 0.2, 1.4); f.glow.emit(FALL_SPARK, side * (WALL - 0.2), 3.1, -1, this.low ? 8 : 20, this.weld, -1.57);
  }
  play(i: number) { if (i === 0) { this.door.to = 1; this.door.t = 8; } else if (i === 1) this.roof.t = 0; else if (i === 2) { this.crane.x = -6; this.crane.to = 6; } else if (i === 3) for (const h of this.hands) { h.weld = 1; h.t = 2; } }
}
const FLOODS: [number, number][] = [[-1.9, -6.0], [1.7, -6.1]];
const LAMPS = [-6.2, 0, 6.2], V = new THREE.Vector3(), HAZE = C('#dce6f0');

/** Monitors: a trace, a dial, a row of bars. They turn amber, then to a red warning. */
const READOUT = /* glsl */ `
  float t = uTime + seed * 7.0; vec3 base = mix(mix(vec3(0.45, 0.72, 0.66), vec3(0.95, 0.6, 0.2), uShow.y), vec3(0.95, 0.16, 0.1), uShow.z), c = vec3(0.012, 0.016, 0.018); float blink = 0.55 + 0.45 * sign(sin(uTime * 7.0));
  if (uShow.x > 1.5 && mode < 1.5) { vec2 p = q * 0.5 + 0.5; c += uCrown.rgb * 1.2 * texture2D(uMarks, vec2((clamp((p.x - 0.5) * 1.05 + 0.5, 0.0, 1.0) + uShow.x - 2.0) * 0.25, clamp(p.y, 0.0, 1.0))).a; }
  else if (mode > 1.5) { float i = floor(q.x * 3.0), h = hash1(i + floor(t * 1.5)); c += base * 0.5 * step(abs(fract(q.x * 3.0) - 0.5), 0.36) * step(q.y, -0.6 + 1.3 * h * (0.5 + 0.5 * uShow.y)) * step(-0.75, q.y); }
  else if (uShow.z > 0.5) { float tr = ngon(q + vec2(0.0, 0.12), 3.0, 0.42); c += base * 0.8 * (ring(tr, 0.05) + fill(box2(q + vec2(0.0, 0.02), vec2(0.045, 0.2))) + fill(length(q + vec2(0.0, 0.34)) - 0.055)) * blink; }
  else if (mode < 0.5) { float y = 0.1 * sin(q.x * 9.0 + t * 3.0) + (0.1 + 0.25 * uShow.y) * sin(q.x * 3.1 - t * 1.7) * sin(t * 0.9 + q.x * 7.0); c += base * 0.8 * smoothstep(0.04, 0.0, abs(q.y - 0.2 - y)); vec2 g = fract(q * 5.0); c += base * 0.04 * step(0.95, max(g.x, g.y)); for (int i = 0; i < 6; i++) { float f = float(i), h = 0.1 + 0.3 * hash1(f + floor(t * 2.0)); c += base * 0.35 * fill(box2(q - vec2(-0.9 + f * 0.36, -0.8 + h * 0.5), vec2(0.11, h * 0.5))); } }
  else { float d = length(q), a = atan(q.y, q.x); c += base * 0.6 * (ring(d - 0.7, 0.02) + ring(d - 0.58, 0.08) * step(0.5, sin(a * 24.0)) * step(0.0, sin(a - t * 0.4))); c += base * 0.8 * fill(box2(turn(0.8 * sin(t * 0.7)) * q - vec2(0.0, 0.25), vec2(0.015, 0.28))); }
  return c;`;
