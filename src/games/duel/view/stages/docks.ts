/**
 * Greywater Docks: the wet edge of a container quay on a bad night. Boxes
 * stacked at both ends, two lamp masts with a string of caged lamps between
 * them; across the basin a moored coaster under her deck lights, the cranes of
 * the far quay, and to the right the open sea with the lighthouse.
 *   calm    drizzle, the cranes stand still, the ship hardly moves
 *   tense   rain on the wind, lamps swing, a crane starts to work, first spray
 *   climax  full storm: seas break over the wall, lightning far out, the ship
 *           heaves and her lines come out of the water, taut
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, haze, type Beacon } from '../scenery';
import { CELL, rng, type Style } from '../sprites';
import { SetKit, sky, tex, type Bake, type Lamp } from '../stagekit';
import { Base, C, FAR_DUST, MIST, P, Parts, SIDES, WALL, between, finish, step01, times } from './base';
import { BOOM, SEA, SHIP, SHIP_LAMPS, TOWER, bollard, can, coast, coil, crane, letters, mast, ship } from './docksparts';
import { seaWall, water, type Glow, type Wall, type Water } from './dockswater';

const HOIST = 0, LAMP = 1, LINE = 4, GULL = 6, HULL = 15, PARTS = 16;
/** The caged lamps: where they hang. */
const HANG = [[-3.1, 5.0], [0.5, 4.72], [4.0, 5.05]] as const;
const EDGE = -9.5, LAMP_Z = -7.2;
/** The mooring lines: fairlead on the ship, bollard on our side. */
const LINES = [{ from: new THREE.Vector3(3.4, 0.45, -8.6), to: new THREE.Vector3(10.6, 3.6, -46) }, { from: new THREE.Vector3(-4.4, 0.45, -8.6), to: new THREE.Vector3(-18.6, 2.4, -44.4) }];

const SHIP_LIT = [...SHIP_LAMPS.map((p) => [p[0], p[1], p[2] + 0.6, 3.6, C('#e6eef8')] as const), [-21.8, SHIP.deck + 15.6, SHIP.z - 5, 2, C('#ffffff')] as const, [7.8, 9.6, SHIP.z - 5, 1.8, C('#ffffff')] as const, [-18.2, SHIP.deck + 9.4, SHIP.z, 1.6, C('#40ff90')] as const];

/** A sea that hits the wall: thrown up, blown in, coming down. */
const SURGE: Style = { cell: CELL.smoke, size: 1.0, grow: 2.8, life: 1.25, speed: 2.4, spread: 1.5, up: 7.2, grav: -11.5, drag: 0.35, alpha: 0.16, spin: 1.4, jitter: 1.2, vz: 1.4, fade: 0.8 };
const DROPS: Style = { cell: CELL.streak, size: 0.035, life: 1.2, speed: 3.4, spread: 1.6, up: 7.6, grav: -13, drag: 0.15, alpha: 0.4, vz: 2, streak: 0.05, jitter: 0.8 };
const SPINDRIFT: Style = { cell: CELL.dot, size: 0.035, life: 1.3, speed: 11, spread: 0.5, grav: -1.2, drag: 0.2, alpha: 0.4, vz: 1.5 };
const DRIP: Style = { cell: CELL.streak, size: 0.022, life: 0.7, speed: 1.4, spread: 1.6, up: 0.4, grav: -13, drag: 0.1, alpha: 0.5, streak: 0.05, jitter: 0.5, vz: 1, floor: true };

export class Docks extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(-0.95, -1.0, -0.42), keyColor: '#ffd3a0', keyIntensity: 5.4,
    sky: '#7d8f9a', ground: '#3c3a34', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(0.82, -0.4, 0.74), rimColor: '#b8d4ea', rimIntensity: 10,
    edge: '#c6d8e4', edgeStrength: 0.05, background: '#07090b',
    place: 'hansaplatz', grade: { turn: 0.18, sat: 0.3, sky: '#9db4c4', ground: '#24282a', contrast: 1.2, max: 50 }, envK: 0.13,
    finish: finish({ warmth: -0.03, bloom: 0.22, shadows: [-0.012, 0.008, 0.016], highlights: [0.018, 0.006, -0.012] }), shaft: { p: [6.6, 7.4, -8.3], c: '#ffc27c', k: 0.8 }, exposure: 1.3, pool: 0.75, dust: '#6d7478', spark: '#ffdca8',
    intro: { from: [7, 8.5, 10], at: [-6, 6, -60] },
  };
  private parts = new Parts(PARTS); private sea: Water; private wall: Wall;
  private rain: ReturnType<Base['drift']>; private splash: ReturnType<Base['drift']>;
  private amber = C('#ffb869'); private cold = C('#dfeaf4'); private lens = C('#fff0cc'); private foam = C('#79848a'); private bright = C('#c4d2da'); private farFoam = C('#59636a'); private boltC = C('#dbe4ff');
  private swing = new Float32Array(3); private swingV = new Float32Array(3);
  private trolley = { x: -6, v: 0, to: 6, wait: 0, a: 0, av: 0 };
  private surge = [{ next: 3, t: 0, x: -7, k: 0, age: 9 }, { next: 5, t: 0, x: 7, k: 0, age: 9 }]; private reef = 2;
  private bolt = { next: 6, t: 0, x: 40, r: 0, thunder: -1 };
  private gulls = [0, 1, 2].map((i) => ({ x: -9 + i * 7, y: 4.4 + i * 0.9, z: -8.5 - i * 1.6, v: i % 2 ? 1.6 : -1.3, s: i * 2.1 }));
  private v = new THREE.Vector3(); private w = new THREE.Vector3(); private ax = new THREE.Vector3(); private ay = new THREE.Vector3();
  private fogK = 0.0085; private frames = 0;

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this, place = this.daylight(), q = rng(17);
    this.fog('#1b252b', 14, this.fogK, '#131a1e'); u.uHot.value.set('#c2d4e0'); u.uLampB.value.copy(this.amber);
    this.shed = { y: 5.4, z: -5, sparks: 3, dust: C('#59626a'), spark: C('#ffd2a0') };
    this.put(sky(bin, u, { top: '#080b0f', mid: '#141b21', low: '#2b3236', cloud: '#333b40', cloudK: 0.95, drift: 0.006, hot: ['#050709', '#0d1216', '#232b30', '#2f383e'] }));

    // ---- lamps
    const points: Beacon[] = [];
    const k = new SetKit(bin, u, low);
    const sodium = mast(k, 6.6, -8.3, 7.4, '#ffc27c', 1.6, 0.3, 2), led = mast(k, -5.9, -8.3, 6.9, '#eef5ff', -2.4, 0.2, 2);
    const lamps: Lamp[] = [
      { p: sodium, to: [1.6, 0, 0.2], cone: 36, c: '#ffbe78', r: 7.4, k: 1.9, size: 0.35, haze: 0.4 }, { p: led, to: [-2.6, 0, 0.2], cone: 34, c: '#dce9f6', r: 6.2, k: 1.0, size: 0.35, haze: 0.4 },
      { p: [-8.3, 2.7, -5.6], c: '#dce9f4', r: 1.5, k: 1.3, size: 0.1, haze: 0.1 }, { p: [9.0, 4.9, -2.6], c: '#ffc88c', r: 1.7, k: 0.8, size: 0.15, haze: 0 }, { p: [-9.0, 4.9, -1.2], c: '#e4edf6', r: 1.6, k: 0.55, size: 0.15, haze: 0 },
      // the far quay and its cranes, the lighthouse
      { p: [2, 12, -70], c: '#ffe2bc', r: 12, k: 0.6, haze: 0 }, { p: [24, 10, -73], c: '#e4eefa', r: 11, k: 0.7, haze: 0 }, { p: [-34, 12, -92], c: '#ffcf94', r: 14, k: 0.7, haze: 0 }, { p: [TOWER[0] - 5, 6, TOWER[2] + 9], c: '#ffe2b8', r: 8, k: 0.7, haze: 0 },
    ];
    for (const [x, y] of HANG) lamps.push({ p: [x, y - 0.75, LAMP_Z], c: '#fff', r: 2.3, k: 0.95, b: true, size: 0.15 });
    const bake: Bake = { place, amb: 0.022, dir: this.look.keyDir, key: '#d8e2ea', keyK: 0.035, lamps, haze: 0.3 };
    points.push({ p: [sodium[0], sodium[1], sodium[2] + 0.3], c: '#ffb869', s: 3.2, k: 0.6 }, { p: [led[0], led[1], led[2] + 0.3], c: '#e4eefa', s: 3.0, k: 0.6 }, { p: [-8.3, 2.66, -5.5], c: '#e4eefa', s: 0.9, k: 0.6 });

    // ---- the quay
    const conc = P('#7c7a73', 'concrete'), galv = { ...P('#858b8e', 'metal'), rough: 0.5 }, black = P('#191a1b', 'steel'), yellow = P('#a07a1e', 'steel');
    k.box(conc, 0, -3.4, EDGE - 0.35, 64, 3.4, 0.8); k.box(conc, 0, 0, EDGE + 0.12, 64, 0.17, 0.42);
    for (let x = -11; x <= 11; x += 2.2) k.box(yellow, x, 0.02, EDGE + 0.335, 1.1, 0.14, 0.015);
    for (const x of [-4.4, 3.4, 9.4]) bollard(k, x, -8.55);
    coil(k, 1.7, -7.7, 0.46, 9); coil(k, -6.9, -4.7, 0.36, 6);
    // stacks behind the two ends: doors to the viewer on the left, a long side on the right
    can(k, -8.35, 0, -8.35, -Math.PI / 2, { len: 6.06, c: '#2f4a58', name: 'OSTREL', no: 'OSTU 417 302', see: 'db' }, low); can(k, -8.2, 2.62, -8.5, -Math.PI / 2 + 0.02, { len: 6.06, c: '#74331f', name: 'BRINMOOR', no: 'BRMU 660 914', see: 'db' }, low);
    can(k, 11.4, 0, -7.6, 0.03, { len: 6.06, c: '#6e6a5c', name: 'QUILLMERE', ink: '#3a2620', no: 'QMLU 208 553', see: 'fl' }, low);
    k.box(black, -8.3, 2.62, -5.52, 0.3, 0.16, 0.14); k.box(P('#eef5ff', 'plain', 4.5), -8.3, 2.59, -5.46, 0.24, 0.05, 0.1);
    // drums on a pallet under a net, timber dunnage, a chain, a fire point, a sign with the berth
    k.at(-5.0, 0, -6.9, 0, 0.25, 0, () => { for (let i = 0; i < 5; i++) k.box(P('#5e4a34', 'plain'), 0, 0.1, -0.5 + i * 0.25, 1.25, 0.03, 0.16); for (const e of [-0.5, 0, 0.5]) k.box(P('#4c3b2a', 'plain'), e, 0, 0, 0.1, 0.1, 1.1); for (const [x, z, c] of [[-0.31, 0.24, '#33536a'], [0.31, 0.26, '#33536a'], [0.0, -0.3, '#6a3a22']] as const) { k.cyl(P(c, 'steel'), x, 0.13, z, 0.29, 0.29, 0.86, 22); for (const y of [0.14, 0.4, 0.68, 0.97]) k.add(new THREE.TorusGeometry(0.292, 0.014, 5, 24).rotateX(Math.PI / 2), P(c, 'steel'), x, y, z); k.cyl(black, x, 0.985, z, 0.26, 0.26, 0.01, 20); } });
    k.at(7.6, 0, -5.9, 0, -0.35, 0, () => { for (let i = 0; i < 9; i++) k.box(P(i % 2 ? '#6a553c' : '#5a4732', 'plain'), (i % 3 - 1) * 0.24 + (q() - 0.5) * 0.04, Math.floor(i / 3) * 0.2, 0, 0.2, 0.18, 2.1 + q() * 0.5); });
    k.at(-1.5, 0, -8.5, 0, 0, 0, () => { // safety post with a ring, a ladder head over the edge
      k.box(yellow, 0, 0, 0, 0.09, 1.7, 0.09); k.box(P('#8c2f1c', 'plain'), 0, 1.0, 0.05, 0.74, 0.74, 0.03); k.add(new THREE.TorusGeometry(0.27, 0.06, 8, 26), P('#c9c4b4', 'plain'), 0, 1.37, 0.12); for (let i = 0; i < 4; i++) k.at(0, 1.37, 0.12, 0, 0, i * 1.571 + 0.785, () => k.box(P('#a83018', 'plain'), 0.27, -0.06, 0, 0.13, 0.12, 0.13));
      for (const e of [0.9, 1.35]) { k.bar(galv, [e, 0.3, -0.9], [e, 1.05, -0.75], 0.022, 6); k.bar(galv, [e, 1.05, -0.75], [e, 0, -0.3], 0.022, 6); }
    });
    k.at(5.0, 0, -8.6, 0, -0.1, 0, () => { for (const e of [-0.8, 0.8]) k.bar(galv, [e, 0, 0], [e, 2.7, 0], 0.035, 7); k.box(P('#a5a398', 'steel'), 0, 1.5, 0.03, 2.1, 1.15, 0.03); const wh = P('#1c2f3c', 'plain'); letters(k, wh, 'GREYWATER', 0, 2.4, 0.055, 0.2); letters(k, wh, 'BERTH 7', 0, 2.02, 0.055, 0.29); letters(k, P('#8a2418', 'plain'), 'DANGER DEEP WATER', 0, 1.67, 0.055, 0.115); });
    // the string of lamps: a wire between the masts
    k.cable(P('#0d0e0f', 'rubber'), [-5.9, 5.6, LAMP_Z - 0.9], [HANG[0][0], HANG[0][1], LAMP_Z], 0.08, 0.014); k.cable(P('#0d0e0f', 'rubber'), [HANG[0][0], HANG[0][1], LAMP_Z], [HANG[1][0], HANG[1][1], LAMP_Z], 0.12, 0.014); k.cable(P('#0d0e0f', 'rubber'), [HANG[1][0], HANG[1][1], LAMP_Z], [HANG[2][0], HANG[2][1], LAMP_Z], 0.12, 0.014); k.cable(P('#0d0e0f', 'rubber'), [HANG[2][0], HANG[2][1], LAMP_Z], [6.6, 5.9, LAMP_Z - 0.9], 0.08, 0.014);

    // ---- across the water: the far quay with its cranes and stacks, buoys, the lighthouse, the coast
    const far = BOOM.z + 5; k.box(P('#4d4c48', 'concrete'), -34, -4, far - 22, 112, 4, 44); k.box(P('#2a2b2b', 'rubber'), -34, -1.2, far + 0.05, 112, 0.6, 0.2);
    crane(k, 12, BOOM.z, false, low); crane(k, -36, -100, true, true);
    const cs = ['#5e2c22', '#2b4150', '#6a5c42', '#3a4f44', '#7a7c76', '#6e4222'];
    for (let i = 0; i < (low ? 14 : 26); i++) { const x = -76 + i * (low ? 6.9 : 3.7), n = 1 + Math.floor(q() * 4); if (Math.abs(x - 12) < 9 || x > 20) continue; for (let l = 0; l < n; l++) k.box(P(cs[Math.floor(q() * 6)], 'corr'), x, l * 2.62, far - 24 - (i % 3) * 5, 6.05, 2.56, 2.4); }
    for (const x of [-58, -40, -20, 1.5, 21]) { const z = far - 14, c = x === -20 || x === 21 ? '#e8f0fa' : '#ffc88a'; k.bar(black, [x, 0, z], [x, 15, z], 0.16, 5); k.box(black, x, 15, z, 2.6, 0.3, 0.4); k.box(P(c, 'plain', 4), x, 14.9, z + 0.2, 2.2, 0.16, 0.2); points.push({ p: [x, 15, z + 0.6], c, s: 8, k: 0.55 }); }
    coast(k, q, low);
    for (let i = 0; i < (low ? 18 : 44); i++) points.push({ p: [-118 + q() * 118, 0.4 + q() * q() * 6, -202], c: q() < 0.7 ? '#ffc484' : '#dfe8f2', s: 0.8 + q() * 1.1, k: 0.45 + q() * 0.4 });
    for (const [x, z, c] of [[27, -62, '#40ff90'], [33, -92, '#ff4a38'], [58, -150, '#40ff90']] as const) { k.cyl(P('#3c2a22', 'steel'), x, SEA - 0.3, z, 0.9, 0.7, 1.1, 10); k.bar(black, [x, SEA + 0.6, z], [x, SEA + 3, z], 0.12, 4); points.push({ p: [x, SEA + 3.2, z], c, s: 3.4, k: 1.1, mode: BLINK.beacon }); }
    points.push({ p: [BOOM.x1 + 3, BOOM.y + 2.2, BOOM.z], c: '#ff3b30', s: 1.8, k: 1, mode: BLINK.beacon }, { p: [10.4, BOOM.y + 9.5, BOOM.z], c: '#ff3b30', s: 2.2, k: 1, mode: BLINK.beacon }, { p: [-45, 46, -100], c: '#ff3b30', s: 2.4, k: 1, mode: BLINK.beacon });
    this.put(k.build(bake));

    // ---- real things on the quay (scanned, see scans.ts), and the far bank from a photograph of one
    const H = Math.PI / 2;
    this.dress([
      { n: 'old_military_crate', p: [3.4, 0, -4.7], ry: 0.2 }, { n: 'old_military_crate', p: [3.5, 0.3, -4.75], ry: -0.1, s: 0.92 }, { n: 'old_military_crate', p: [5.2, 0, -5.4], ry: 1.3 },
      { n: 'barrel_03', p: [7.0, 0, -5.3] }, { n: 'barrel_03', p: [7.7, 0, -5.1], ry: 2 }, { n: 'barrel_03', p: [7.3, 0, -5.9], ry: 1 },
      { n: 'old_tyre', p: [-1.3, 0.09, -5.5], rx: H }, { n: 'old_tyre', p: [-1.25, 0.25, -5.45], rx: H, ry: 0.7 }, { n: 'old_tyre', p: [-1.3, 0.41, -5.5], rx: H, ry: 1.9 }, { n: 'old_tyre', p: [0.1, 0.3, -5.9], rz: 0.2, ry: 0.3 },
      { n: 'concrete_road_barrier', p: [10.4, 0, -4.6], ry: 0.3 }, { n: 'metal_trash_can', p: [1.6, 0, -6.2], ry: -0.3 }, { n: 'cardboard_box_01', p: [-3.6, 0, -5.8], ry: 0.5, s: 1.5 },
    ], { k: 0.85, tint: '#e6eef8' });
    this.far('harbour', { z: -210, w: 470, h: 120, y: -6, k: 0.2, sat: 0.6, tint: '#a8bcd8', top: 0.5, key: 0.8 });

    // ---- what moves
    const m = new SetKit(bin, u, low), rope = P('#6f6750', 'plain');
    m.now = HOIST; m.box(P('#50565a', 'steel'), 0, -0.9, -0.5, 3.4, 0.9, 3.2); m.box(P('#8f9088', 'steel'), 2.6, -2.6, 0.6, 1.5, 1.9, 1.5); m.box(P('#ffe6bc', 'plain', 1.2), 2.6, -1.9, 1.37, 1.2, 0.7, 0.03); for (const a of [-1.3, 1.3]) for (const b of [-1, 0.8]) m.bar(black, [a, -0.8, b], [a * 1.5, -5.6, b], 0.045, 3); m.box(yellow, 0, -6, 0, 6.1, 0.42, 2.3); m.box(P('#7a2f1e', 'corr'), 0, -8.7, 0, 6.05, 2.6, 2.44); letters(m, P('#b0ada0', 'plain'), 'BRINMOOR', 0, -7.35, 1.24, 0.8); for (const a of [-2.4, 2.4]) m.box(P('#fff0d0', 'plain', 5), a, -6.1, 1.2, 0.4, 0.14, 0.1);
    for (let i = 0; i < 3; i++) { m.now = LAMP + i; m.bar(black, [0, 0, 0], [0, -0.5, 0], 0.008, 4); m.cyl(black, 0, -0.62, 0, 0.2, 0.05, 0.16, 14); m.cyl(P('#ffc880', 'plain', 4.5), 0, -0.82, 0, 0.055, 0.065, 0.2, 10); for (let j = 0; j < 6; j++) { const a = j * 1.047; m.bar(black, [Math.cos(a) * 0.1, -0.6, Math.sin(a) * 0.1], [Math.cos(a) * 0.09, -0.88, Math.sin(a) * 0.09], 0.006, 3); } m.add(new THREE.TorusGeometry(0.1, 0.007, 3, 12).rotateX(1.571), black, 0, -0.74, 0); }
    for (let i = 0; i < 2; i++) { m.now = LINE + i; const c = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, j) => new THREE.Vector3(0, -4 * (j / 12) * (1 - j / 12), j / 12))); m.add(new THREE.TubeGeometry(c, 22, 0.05, 5), rope); }
    for (let i = 0; i < 3; i++) { m.now = GULL + i * 3; m.add(new THREE.SphereGeometry(1, 10, 7), P('#b4b6b2', 'plain'), 0, 0, 0, 0, 0, 0, 0.21, 0.065, 0.07); m.add(new THREE.ConeGeometry(0.02, 0.09, 5), P('#b08020', 'plain'), 0.24, 0, 0, 0, 0, -1.57); m.box(P('#a4a6a2', 'plain'), -0.23, -0.005, 0, 0.12, 0.01, 0.09); for (const e of [0, 1]) { m.now = GULL + i * 3 + 1 + e; const z = e ? -1 : 1; for (let j = 0; j < 4; j++) m.box(P(j < 3 ? '#8f9492' : '#2a2c2c', 'plain'), -0.02 * j - 0.02 * j * j * 0.5, 0.006 * j * (3 - j), z * (0.09 + j * 0.15), 0.15 - j * 0.026, 0.012, 0.16); } }
    // The ship is one piece that rides the swell. Far lamps do not reach what hangs near the middle, nor the other way round.
    m.now = HULL; ship(m, low, q);
    this.put(m.build({ ...bake, occ: undefined, free: true, haze: 0, amb: 0.03, lamps: [{ p: [0, -4, 7], c: '#ffe8c8', r: 5, k: 0.9 }, ...SHIP_LAMPS.map((p, i): Lamp => ({ p: [p[0], p[1] - 0.2, p[2] + 1.2], c: i === 1 || i === 4 ? '#ffd29a' : '#e6eef8', r: 4.6, k: 1.5 })), { p: [-22.4, 10, SHIP.z + 9], c: '#ffe0b4', r: 6, k: 0.6 }, ...[-27, -14, -2, 9].map((x, i): Lamp => ({ p: [x, 1.8, SHIP.z + 6], c: i % 2 ? '#d8e4ee' : '#ffd6a4', r: 5, k: 0.55 }))] }, undefined, this.parts.m));

    // ---- water, mist, points of light
    const glows: Glow[] = [{ p: [-17.4, 12, -45], c: '#e6eef8', k: 1.1 }, { p: [2.6, 11, -44], c: '#e6eef8', k: 1.0 }, { p: [21, 15, -91], c: '#e8f0fa', k: 1.1 }, { p: [8, 9, -46], c: '#e6eef8', k: 0.8 }, { p: [-9.4, 11, -44], c: '#ffcf96', k: 0.9 }, { p: [1.5, 15, -91], c: '#ffc88a', k: 0.9 }, { p: [TOWER[0], TOWER[1], TOWER[2]], c: '#ffe8bc', k: 0.8 }];
    this.sea = water(bin, u, SEA, EDGE - 0.7, new THREE.Vector3(...TOWER), glows, low); this.put(this.sea.mesh); this.wall = this.put(seaWall(bin, u, EDGE - 0.4, 7.5));
    if (!low) this.put(haze(bin, u, [{ y: SEA, z: -140, w: 300, h: 17, c: '#1c2529', a: 0.6, v: 0.006 }, { y: SEA, z: -58, w: 130, h: 9, c: '#1b2428', a: 0.45, v: 0.014 }, { y: SEA + 0.4, z: -22, w: 60, h: 4.2, c: '#1e272c', a: 0.4, v: 0.03 }]));
    this.lights(points);

    // Both ends: a long container on the ground, two short ones on top of it, a lamp bracket.
    this.barriers(bake, (b, side) => {
      const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2, x = side * 1.27, a = side < 0 ? ['#6d3322', 'BRINMOOR', '#3b5145', 'QUILLMERE', '#7a7768', 'OSTREL'] : ['#28414f', 'OSTREL', '#77501f', 'BRINMOOR', '#5a2a22', 'QUILLMERE'];
      can(b, x, 0, -2.75, ry, { len: 12.19, c: a[0], name: a[1], no: 'HGWU 731 046', see: 'f' }, low);
      can(b, x + side * 0.12, 2.61, -5.75, ry, { len: 6.06, c: a[2], name: a[3], no: 'GWDU 118 270', see: 'f' }, low); can(b, x + side * 0.02, 2.61, 0.35, ry, { len: 6.06, c: a[4], name: a[5], ink: side < 0 ? '#3a2620' : undefined, no: 'GWDU 552 903', see: 'fl' }, low);
      const z = side < 0 ? -1.2 : -2.6; b.bar(black, [0, 5.1, z], [-side * 0.55, 5.1, z], 0.025, 6); b.box(black, -side * 0.6, 4.98, z, 0.34, 0.14, 0.24); b.box(P(side < 0 ? '#eaf2fc' : '#ffca8c', 'plain', 4.5), -side * 0.6, 4.955, z, 0.28, 0.03, 0.19);
    });

    // ---- the ground: big slabs, crane rails, yellow lines, a berth number, oil and rust
    const lines = tex(bin, 1024, 640, (g, W, H) => {
      const r = rng(23), X = (x: number) => (x + 11) / 22 * W, Z = (z: number) => (z + 9.5) / 14 * H; g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(158,118,34,.85)'; g.fillRect(0, Z(-6.25), W, 9); g.fillRect(0, Z(1.95), W, 9);
      g.save(); g.translate(X(-3.4), Z(-3.4)); g.scale(1, 0.92); g.fillStyle = 'rgba(176,172,158,.75)'; g.font = '700 150px "Barlow Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('7', 0, 0); g.restore();
      g.fillStyle = 'rgba(176,172,158,.7)'; for (let i = 0; i < 7; i++) { g.save(); g.translate(X(3.2 + i * 0.62), Z(-3.4)); g.transform(1, 0, -0.6, 1, 0, 0); g.fillRect(0, -34, 13, 68); g.restore(); }
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.85})`; g.fillRect(r() * W, r() * H, 1 + r() * 10, 1 + r() * 5); } g.globalCompositeOperation = 'source-over';
      for (const z of [-7.35, 0.95]) { g.fillStyle = 'rgba(20,20,20,.9)'; g.fillRect(0, Z(z) - 7, W, 15); g.fillStyle = 'rgba(96,88,80,.95)'; g.fillRect(0, Z(z) - 2, W, 4); g.fillStyle = 'rgba(70,42,24,.35)'; g.fillRect(0, Z(z) + 8, W, 7); }
      for (let i = 0; i < 20; i++) { const x = r() * W, y = r() * H, R = 16 + r() * 60, gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, i % 3 ? 'rgba(9,9,9,.6)' : 'rgba(64,36,18,.5)'); gr.addColorStop(1, 'rgba(9,9,9,0)'); g.fillStyle = gr; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
      for (let k2 = 0; k2 < 4; k2++) { g.strokeStyle = 'rgba(8,8,8,.35)'; g.lineWidth = 15; g.beginPath(); g.moveTo(-10, Z(-5.2 + k2 * 0.62)); g.bezierCurveTo(W * 0.3, Z(-4.8 + k2 * 0.62), W * 0.6, Z(-1.6 + k2 * 0.62), W + 10, Z(-2.2 + k2 * 0.62)); g.stroke(); }
    }, false);
    this.ground({ litter: { seed: 83, n: 1400, clump: 0.55, edges: 0.7, area: [-15, 15, -7.5, 3.2], bits: [{ surf: 'concrete_floor_worn_001', tint: '#74767a', size: [0.008, 0.05], flat: 0.3, share: 7 }, { surf: 'rusty_metal_02', tint: '#50423a', size: [0.012, 0.07], flat: 0.92, share: 2 }, { surf: 'rusty_metal_02', tint: '#453a32', size: [0.012, 0.05], flat: 0.1, long: 6, share: 1 }, { surf: 'worn_asphalt', tint: '#4c5054', size: [0.015, 0.08], flat: 0.5, share: 3 }] }, surf: 'concrete_floor_worn_001', size: 3, tint: '#3b3c3b', rough: 0.85, sheen: 0.6, wet: 0.75, puddles: 0.45, joints: [5.2, 4.1, 0.014, 0.5], print: { map: lines, w: 22, d: 14, x: 0, z: -2.5, rough: 0.85 }, zFar: EDGE, open: true, mirrors: [
      { p: sodium, c: '#ffbe78', r: 0.24, k: 190 }, { p: led, c: '#e4eefa', r: 0.2, k: 15 }, { p: [HANG[1][0], HANG[1][1] - 0.72, LAMP_Z], c: '#ffffff', r: 0.09, k: 330, b: 1 }, { p: [HANG[2][0], HANG[2][1] - 0.72, LAMP_Z], c: '#ffffff', r: 0.09, k: 330, b: 1 },
      { p: [HANG[0][0], HANG[0][1] - 0.72, LAMP_Z], c: '#ffffff', r: 0.09, k: 330, b: 1 }, { p: [-14, 11, -44], c: '#dfe8f2', r: 3, k: 1.2 }, { p: [-8.3, 2.66, -5.5], c: '#e4eefa', r: 0.08, k: 260 }, { p: [21, 15, -91], c: '#e8f0fa', r: 2, k: 1.4 },
    ] }, bake);
    this.rain = this.drift({ n: 1500, c: '#a3b2be', k: 0.3, box: [-12, 0, -9, 12, 11, 5], v: [-2, -15, 0], swirl: 0, size: 0, rain: 0.6 });
    this.splash = this.drift({ n: 420, c: '#aebccc', k: 0.7, box: [-9, 0, -8, 9, 0.09, 3], v: [0, 0.5, 0], swirl: 0, size: 0.022 });
  }

  protected live(f: ArenaFrame) {
    const { glow, dim, time: t, dt, mood } = f, P2 = this.parts, U = this.u, tense = step01(0.15, 1.1, mood.heat), storm = step01(0.7, 2, mood.heat), gust = 0.65 + 0.35 * Math.sin(t * 0.73) * Math.sin(t * 0.29 + 1) + 0.12 * Math.sin(t * 2.1);
    // Weather: thicker air, rain that lies down in the wind, spindrift.
    this.rain.amount = 0.3 + 0.35 * tense + 0.35 * storm; this.splash.amount = this.rain.amount; if (tense > 0.1) glow.emit(SPINDRIFT, f.camX + between(-8, 11), between(0.3, 4.5), between(-8, 1.5), times((this.low ? 20 : 70) * (0.4 * tense + 0.6 * storm), dt), this.bright, Math.PI, 0.6 + 0.6 * storm * gust);
    this.rain.v.set(-1.6 - 3.5 * tense - 8 * storm * gust, -15 - 4 * storm, 0);
    U.uFogK.value.y = this.fogK * (1 + 0.25 * tense + 0.45 * storm * (0.8 + 0.4 * gust)); this.sea.swell.value = 0.16 + 0.34 * tense + 0.75 * storm;
    // Now and then the supply sags in the storm.
    const sag = storm * Math.max(0, Math.sin(t * 0.8) * Math.sin(t * 2.1) - 0.6) * 1.6; U.uMain.value += (1 - 0.45 * sag - U.uMain.value) * Math.min(1, dt * 16); this.key = 0.6 + 0.4 * U.uMain.value; this.gain = 0;

    // The string of lamps, each on its own hook.
    let lit = 0;
    for (let i = 0; i < 3; i++) {
      this.swingV[i] += (-this.swing[i] * (15 + i * 2) - this.swingV[i] * 0.8 - (1.2 * tense + 6.5 * storm) * gust + Math.sin(t * (1.6 + i * 0.3) + i * 2) * (0.35 + 2.2 * tense + 3 * storm)) * dt; this.swing[i] = Math.max(-1.1, Math.min(1.1, this.swing[i] + this.swingV[i] * dt));
      const a = this.swing[i], [x, y] = HANG[i], bob = 0.02 * Math.sin(t * 2 + i) * (1 + 2 * storm); P2.set(LAMP + i, x, y + bob, LAMP_Z, 0.25 * a, 0, a);
      const lx = x + Math.sin(a) * 0.75, ly = y - Math.cos(a) * 0.75; glow.put(CELL.dot, lx, ly, LAMP_Z + 0.2, 0.8, 0.8, 0, this.amber, 0.5 * (0.4 + 0.6 * dim), 1.4); lit += Math.cos(a * 2);
    }
    U.uLampB.value.copy(this.amber).multiplyScalar((0.2 + 0.27 * lit) * (0.5 + 0.5 * U.uMain.value));
    this.beams.add(6.6, 7.3, -8.1, 0.25, 1.8, 0, 0.2, 2.7, this.amber, 0.055 * U.uMain.value * dim, 1.1); this.beams.add(-5.9, 6.8, -8.1, 0.25, -2.6, 0, 0.2, 2.4, this.cold, 0.05 * U.uMain.value * dim, 1.1);

    this.vessel(f, tense, storm);
    this.hoist(f, tense, storm);
    this.birds(t, dt, storm, gust);
    this.lighthouse(f, storm);
    this.seas(f, tense, storm);
    this.lightning(f, storm);
    for (const s of SIDES) if (this.went[s < 0 ? 0 : 1] < 0.9) this.flood(f, s, this.went[s < 0 ? 0 : 1]);
  }

  /** The sea comes round the boxes: a wall of it at first, then a sheet that runs in along the quay. */
  private flood(f: ArenaFrame, side: number, t: number) {
    const { soft, glow, dt } = f, n = this.low ? 0.4 : 1, k = 1 - t / 0.9, dir = side < 0 ? 0.75 : Math.PI - 0.75, x = side * (WALL - 0.4 - 3.4 * t);
    soft.emit(SURGE, side * (WALL - 0.3), 0.3, -0.5, times(44 * k * n, dt), this.foam, dir, 0.75); glow.emit(DROPS, side * (WALL - 0.4), 0.5, 0.1, times(130 * k * n, dt), this.bright, dir, 0.85);
    soft.emit(MIST, x, 0.15, 0.1, times(26 * k * n, dt), this.foam, side < 0 ? 0.2 : Math.PI - 0.2, 1.1); glow.emit(DRIP, x, 0.25, 0.3, times(60 * k * n, dt), this.bright, dir, 1.6);
  }

  /** The ship on the swell, and the two lines that hold her. */
  private vessel(f: ArenaFrame, tense: number, storm: number) {
    const { time: t, glow, dim } = f;
    const k = 0.12 + 0.3 * tense + 0.75 * storm, heave = 0.42 * k * Math.sin(t * 0.8), pitch = 0.011 * k * Math.sin(t * 0.66 + 1), roll = 0.05 * k * Math.sin(t * 0.52), sway = 0.7 * k * Math.sin(t * 0.37), c = this.w.set(SHIP.x, SEA, SHIP.z - 5), m = this.parts.m[HULL];
    // Turned about her own middle.
    this.parts.set(HULL, 0, 0, 0, roll, 0, pitch); this.v.copy(c).applyMatrix4(m); m.setPosition(c.x - this.v.x + sway, c.y - this.v.y + heave, c.z - this.v.z);
    // Her lamps ride with her.
    for (let i = 0; i < SHIP_LIT.length; i++) { const [x, y, z, s, c2] = SHIP_LIT[i]; this.v.set(x, y, z).applyMatrix4(m); glow.put(CELL.dot, this.v.x, this.v.y, this.v.z, s, s, 0, c2, 0.5 * (0.35 + 0.65 * dim), 1.1); }
    for (let i = 0; i < 2; i++) {
      const l = LINES[i], to = this.v.copy(l.to).applyMatrix4(m), d = to.sub(l.from), L = d.length(), rest = i ? 38.6 : 38.4, slack = Math.max(0.12, 1.5 - (L - rest) * 1.1 - 0.95 * storm + 0.35 * k * Math.sin(t * 1.1 + i * 2)), M = this.parts.m[LINE + i];
      this.ax.set(-d.z, 0, d.x).normalize(); this.ay.set(0, slack, storm > 0.3 ? 0.04 * storm * Math.sin(t * 31 + i) : 0); M.makeBasis(this.ax, this.ay, d).setPosition(l.from);
    }
  }

  /** The crane that starts to work when the fight gets serious. */
  private hoist(f: ArenaFrame, tense: number, storm: number) {
    const h = this.trolley, { dt, time: t, glow, dim } = f, top = 3.4 * tense, near = Math.abs(h.to - h.x);
    if (h.wait > 0) h.wait -= dt; else if (near < 0.4 && Math.abs(h.v) < 0.5) { h.to = h.to > -4 ? between(-19, -13) : between(2, 7); h.wait = between(1, 3); }
    const want = h.wait > 0 ? 0 : Math.sign(h.to - h.x) * Math.min(top, near * 0.9 + 0.1), a = Math.max(-0.9, Math.min(0.9, (want - h.v) * 1.4)); h.v += a * dt; h.x += h.v * dt;
    h.av += (-h.a * 1.5 - h.av * 0.16 - a * 0.13 - 0.05 * storm + 0.09 * storm * Math.sin(t * 0.9)) * dt; h.a += h.av * dt;
    this.parts.set(HOIST, h.x, BOOM.y + 0.2, BOOM.z - 0.5, 0, 0, h.a);
    if (tense > 0.05 && Math.sin(t * 6) > 0) glow.put(CELL.dot, h.x - 1.6, BOOM.y - 0.9, BOOM.z + 2, 2.4, 2.4, 0, this.amber, 0.9 * tense * dim, 2);
    glow.put(CELL.dot, h.x + Math.sin(h.a) * 6, BOOM.y - 5.9, BOOM.z + 1.6, 5, 2.6, 0, this.lens, 0.25 * dim);
  }

  private birds(t: number, dt: number, storm: number, gust: number) {
    for (let i = 0; i < 3; i++) {
      const g = this.gulls[i], o = GULL + i * 3; if (i > 0 && storm > 0.6 && Math.abs(g.x) > 15) { for (let j = 0; j < 3; j++) this.parts.hide(o + j); continue; }
      g.x += (g.v - 1.4 * storm * gust) * dt * (0.8 + 0.4 * Math.sin(t * 0.5 + g.s)); if (Math.abs(g.x) > 17) { g.x = Math.sign(g.x) * 16.9; g.v = -Math.sign(g.x) * between(1.1, 2.1); }
      const y = g.y + 0.5 * Math.sin(t * 0.6 + g.s) + 0.25 * storm * Math.sin(t * 2.3 + g.s), dir = g.v > 0 ? 0 : Math.PI, flap = Math.sin(t * 0.37 + g.s) > 0.1 - 0.5 * storm ? Math.sin(t * 8.5 + g.s) * 0.55 : 0.12 + 0.05 * Math.sin(t * 3), bank = 0.12 + 0.3 * Math.sin(t * 0.7 + g.s);
      this.parts.set(o, g.x, y, g.z, bank, dir - (dir ? -1 : 1) * (0.85 + 0.25 * Math.sin(t * 0.3 + g.s)), 0.1 * Math.cos(t * 0.6 + g.s), 1.15); this.parts.on(o, o + 1, 0, 0.02, 0.03, -flap); this.parts.on(o, o + 2, 0, 0.02, -0.03, flap);
    }
  }

  /** One turn in nine seconds. When it looks our way the quay lights up for a moment. */
  private lighthouse(f: ArenaFrame, storm: number) {
    const { time: t, glow, dim } = f, [X, Y, Z] = TOWER, a = (t * 0.7) % 6.28319, dx = Math.cos(a), dz = Math.sin(a), ex = f.camX - X, ez = 9 - Z, el = Math.hypot(ex, ez), at = (dx * ex + dz * ez) / el, on = 0.45 + 0.55 * dim;
    this.sea.beam.value.set(a, 0.9 + 0.3 * storm);
    // Two lenses, back to back. A shaft that points at the lens of the camera has no side to show.
    for (const s of SIDES) this.beams.add(X + dx * s * 1.2, Y, Z + dz * s * 1.2, 0.7, X + dx * s * 150, Y - 5, Z + dz * s * 150, 7, this.lens, (0.07 + 0.05 * storm) * on * (1 - Math.pow(Math.abs(at), 24)), 1.5);
    const face = Math.pow(Math.max(0, at), 260), soft = Math.pow(Math.max(0, at), 18);
    glow.put(CELL.dot, X, Y, Z + 3, 4 + 5 * soft, 4 + 5 * soft, 0, this.lens, (0.4 + 0.4 * soft) * on, 1.2 + soft); if (face > 0.02) glow.put(CELL.flare, X, Y, Z + 4, 70 * face, 40 * face, 0, this.lens, 0.5 * face * on, 1.5);
    const hit = dz > 0.2 ? X - Z * dx / dz : 99; this.u.uBeam.value.set(Math.max(-40, Math.min(40, hit)), -2, 5.5, Math.abs(hit) < 24 ? 0.22 : 0); this.gain += 0.35 * Math.max(0, 1 - Math.abs(hit - (f.heroX[0] + f.heroX[1]) / 2) / 6);
  }

  /** Seas against the wall, left and right of the fight; over it once the storm is up. And on the breakwater, a long way off. */
  private seas(f: ArenaFrame, tense: number, storm: number) {
    const { dt, soft, glow } = f, n = this.low ? 0.4 : 1;
    this.surge.forEach((s, i) => {
      const A = this.wall.at[i]; s.age += dt / 1.7; A.set(s.x, 1.8 + 3.6 * s.k, s.age, s.age < 1 ? Math.min(1, 0.55 + 0.5 * s.k) : 0);
      if (s.t > 0) {
        s.t -= dt; const k = s.k, r = Math.max(0, s.t / 0.55);
        soft.emit(SURGE, s.x + between(-1.2, 1.2) * k, 0.1, EDGE - 0.5, times(30 * k * n * r, dt), this.foam, 1.57 + 0.12, 0.5 + 0.62 * k); glow.emit(DROPS, s.x + between(-1.4, 1.4) * k, 0.3, EDGE - 0.2, times(80 * k * n * r, dt), this.bright, 1.57 + 0.15, 0.55 + 0.5 * k);
      } else if ((s.next -= dt) < 0 && tense > 0.25) {
        const left = s === this.surge[0]; s.k = 0.35 + 0.25 * tense + 0.55 * storm * between(0.7, 1); s.t = 0.55; s.age = 0; s.x = (left ? -1 : 1) * between(3.4, 7.2); s.next = between(3.5, 7.5) - 3 * storm; if (storm > 0.5) this.rumble = Math.max(this.rumble, 0.16 * s.k);
      }
    });
    this.wall.visible = this.frames++ < 8 || this.surge.some((s) => s.age < 1); // drawn once at the start, so that nothing has to go to the chip in a fight
    if ((this.reef -= dt) < 0) { this.reef = between(2, 5) - 1.4 * storm; if (tense > 0.2) soft.emit(FAR_DUST, TOWER[0] + between(-8, 18), 0.5, TOWER[2] + 5, Math.ceil(6 * n), this.farFoam, 1.57, 0.5 + 0.7 * storm); }
    // Water runs off the edges of the top containers.
    if (storm > 0.2 && !this.low) glow.emit(DRIP, (Math.random() < 0.5 ? -1 : 1) * 9.7, 5.1, between(-7, 1), times(14 * storm, dt), this.bright, 1.57);
  }

  private lightning(f: ArenaFrame, storm: number) {
    const b = this.bolt, { glow, dim, dt, time: t } = f;
    if ((b.next -= dt) <= 0) { if (storm > 0.35) this.strike(); else b.next = 3; }
    if (b.t > 0) { b.t -= dt; const on = b.t > 0.3 || (b.t < 0.2 && b.t > 0.1) ? 1 : 0.2; glow.put(CELL.bolt, b.x, 27, -214, 30, 58, b.r, this.boltC, on * (0.35 + 0.65 * dim), 5); glow.put(CELL.dot, b.x, 40, -216, 130, 60, 0, this.boltC, 0.14 * on * dim, 1.5); }
    if (b.thunder > 0 && (b.thunder -= dt) <= 0) this.rumble = Math.max(this.rumble, 0.2);
    const fl = this.flash * this.flash * (0.65 + 0.35 * Math.sin(t * 60)) * 0.2; this.u.uFlash.value.setRGB(fl * 0.8, fl * 0.95, fl * 1.2); this.gain += this.flash * this.flash * 0.5;
  }
  private strike() { const b = this.bolt; b.t = 0.45; b.x = between(24, 104); b.r = between(-0.25, 0.25); b.next = between(3.5, 8); b.thunder = between(1.2, 2.4); this.flash = 1; }
  private crash(k: number) { for (const s of this.surge) { s.k = k; s.t = 0.6; s.age = 0; s.x = (s === this.surge[0] ? -1 : 1) * between(3.8, 6.8); s.next = between(3, 6); } }

  cue(c: Cue, _x: number, _f: ArenaFrame) {
    if (c === 'ko') { this.strike(); this.crash(1.25); this.rumble = 0.5; }
    if (c === 'crown') { this.strike(); this.crash(0.8); }
  }
  shake(x: number, s: number, f: ArenaFrame) { super.shake(x, s, f); for (let i = 0; i < 3; i++) this.swingV[i] += (x < HANG[i][0] ? 1 : -1) * s * 2.6; }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); for (let i = 0; i < 3; i++) this.swingV[i] += side * 3; for (let i = 0; i < 6; i++) f.glow.emit(DRIP, side * 9.6, 5.1 - (i % 2) * 2.5, -4 + i, this.low ? 2 : 5, this.bright, 1.57, 1.3); }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    // And the sea it comes from breaks over the edge behind.
    const s = this.surge[side < 0 ? 0 : 1]; s.k = 1; s.t = 0.6; s.age = 0; s.x = side * 6.8; s.next = Math.max(s.next, 3);
    f.soft.emit(SURGE, side * (WALL - 0.3), 0.4, -0.3, this.low ? 5 : 12, this.foam, side < 0 ? 0.9 : Math.PI - 0.9, 1); f.glow.emit(DROPS, side * (WALL - 0.4), 0.8, 0.1, this.low ? 14 : 40, this.bright, side < 0 ? 0.7 : Math.PI - 0.7, 1.1);
    for (let i = 0; i < 3; i++) this.swingV[i] += side * 4;
  }
  play(i: number) { if (i === 0) { this.trolley.x = -14; this.trolley.to = 6; this.trolley.wait = 0; } else if (i === 1) this.crash(1.1); else if (i === 2) this.strike(); else if (i === 3) for (const g of this.gulls) g.x = -4 + g.s * 2; }
}
