/**
 * Crown Hall: the arena of the Crown Circuit on a sold-out night. A dark
 * polished floor under a rig of white spots; behind the boards the stands go
 * up into the haze, full of people you can only just make out. Two screens
 * hang from the roof, and between them the crown, a tonne of brushed brass.
 *   calm    white light on the floor, the house dark
 *   tense   the moving lamps wake up, people get to their feet
 *   climax  the whites come down and the show takes over: coloured wash on the
 *           stands, sweeping lamps, fire from the pots along the boards
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, beacons, crackedCrown, crowd, haze, markStrip, panels, plumes, wordAt, words, type Beacon, type Beacons, type Crowd, type Panel, type Plumes, type Stand } from '../scenery';
import { CELL, rng } from '../sprites';
import { SetKit, tex, type Bake, type Lamp } from '../stagekit';
import { Base, BURST, C, EMBER, FAR_SPARK, FLAME, P, Parts, SIDES, WALL, finish, step01, times } from './base';

const CROWN_L = 0, CROWN_R = 1, HEADS = 2, NHEAD = 9, PARTS = HEADS + NHEAD;
const JETS = [-7.4, -2.6, 2.6, 7.4], HEAD_Y = 6.7, HEAD_Z = -5.2;

export class Hall extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.95, -1.0, -0.42), keyColor: '#ffe2ba', keyIntensity: 7.4,
    sky: '#c8d0e0', ground: '#3a3430', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(-0.85, -0.6, 0.7), rimColor: '#cfe0ff', rimIntensity: 10,
    edge: '#dbe6ff', edgeStrength: 0.05, background: '#030304',
    place: 'studio_small_08', grade: { turn: 0.3, sat: 0.4, sky: '#fff6ea', ground: '#14120f', contrast: 1.5, max: 30 }, envK: 0.13,
    finish: finish({ warmth: 0.015, bloom: 0.2, shadows: [-0.004, 0.0, 0.014], highlights: [0.022, 0.008, -0.016] }), shaft: { p: [0, 7.5, -8], c: '#ffe6c0', k: 0.7 }, exposure: 1.25, pool: 3.8, dust: '#8d8880', spark: '#ffe2b8',
    intro: { from: [-5, 7.0, 8], at: [1.5, 4.2, -16] },
  };
  private parts = new Parts(PARTS);
  private white = C('#fff1dc'); private cool = C('#cfe0ff'); private fire = C('#ff9a40'); private tint = C('#ffffff'); private wash = C('#000000'); private warmS = C('#ffd9a0');
  private spotX = new Float32Array([-2, 2]);
  private people: Crowd; private shots: Beacons; private flows: Plumes; private confetti: ReturnType<Base['drift']>;
  private show = { value: new THREE.Vector4(1, 1, 0, 0) }; private pose = { value: new THREE.Vector4() };
  private open = 0; private turn = 0; private jet = [0, 0, 0, 0]; private jetT = 6;
  private blues = [C('#2f5cff'), C('#ff9a3c'), C('#3a7cff'), C('#ff5a30')];

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this, place = this.daylight();
    this.fog('#12161e', 6.5, 0.07, '#151420'); u.uHot.value.set('#ffffff');
    this.shed = { y: 6, z: -3, sparks: 7, dust: C('#77726a'), spark: C('#ffd9a0') };
    const spot = (x: number, z: number, tx: number, tz: number, k: number, cone = 24, c = '#fff0dc'): Lamp => ({ p: [x, 7.2, z], to: [tx, 0, tz], cone, c, r: 7.5, k, size: 0.35, haze: 0.55 });
    const lamps: Lamp[] = [
      // The fight is lit from the front girder, a warm pool with nothing much beyond it.
      spot(-3.4, 3.6, -1.9, -0.2, 2.6, 17, '#ffe2b8'), spot(3.4, 3.6, 1.9, -0.2, 2.6, 17, '#ffe2b8'), spot(0, -4.8, 0, 0.4, 0.9, 24, '#d8e4ff'), spot(-8.4, 2.5, -6.4, 0, 0.7, 15, '#ffe2b8'), spot(8.4, 2.5, 6.4, 0, 0.7, 15, '#ffe2b8'),
      { p: [-5.7, 4.6, -10], c: '#8fa8d8', r: 2, k: 0.4, haze: 0.4 }, { p: [5.7, 4.6, -10], c: '#8fa8d8', r: 2, k: 0.4, haze: 0.4 },
      { p: [0, 7.5, -8], to: [0, 4.2, -10.2], cone: 40, c: '#ffe6c0', r: 5, k: 1.6, haze: 0.25 },
      // uplighters at the foot of the pillars
      ...[-15.4, -9.6, 9.6, 15.4].map((x): Lamp => ({ p: [x + (x < 0 ? 0.45 : -0.45), 1.25, -6.85], c: '#ffc890', r: 1.5, k: 1.3, size: 0.15, haze: 0.2 })),
      { p: [-12.5, 0.6, -7.4], c: '#ffb060', r: 1.0, k: 0.5 }, { p: [12.5, 0.6, -7.4], c: '#ffb060', r: 1.0, k: 0.5 },
      { p: [-9, 6, -9], c: '#fff', r: 7, k: 0.6, b: true }, { p: [9, 6, -9], c: '#fff', r: 7, k: 0.6, b: true }, { p: [0, 9, -17], c: '#fff', r: 9, k: 0.6, b: true },
    ];
    const bake: Bake = { place, amb: 0.010, dir: this.look.keyDir, key: '#fff0dc', keyK: 0.0, lamps, haze: 0.26 };
    const k = new SetKit(bin, u, this.low), stone = P('#262625', 'concrete'), black = P('#17181b', 'steel'), brass = { ...P('#b08d57', 'metal'), rough: 0.32 }, vinyl = { ...P('#111215', 'rubber'), rough: 0.42 }, alu = { ...P('#9a9ca0', 'metal'), rough: 0.4 };

    // ---- the boards round the floor: padded, with a low run of display panels on them
    k.box(vinyl, 0, 0, -6.5, 50, 0.98, 0.34); k.box({ ...P('#26272b', 'steel') }, 0, 0.98, -6.5, 50, 0.05, 0.42); k.box(black, 0, 0, -6.28, 50, 0.1, 0.14);
    for (let x = -24; x <= 24; x += 2.4) { k.box(black, x, 0.04, -6.31, 0.05, 0.94, 0.05); }
    // floor of the first rows, then steps of raw concrete with steel nosings
    for (let i = 0; i < 7; i++) { k.box(stone, 0, 0, -8.1 - i * 1.0, 54, 0.45 + i * 0.42, 1.0); k.box(P('#8a8d90', 'steel'), 0, 0.43 + i * 0.42, -7.62 - i, 54, 0.03, 0.05); }
    // the gallery: concrete front, handrail, and rows above it
    k.box(stone, 0, 2.7, -15, 54, 1.25, 0.5); k.box(black, 0, 2.62, -14.9, 54, 0.1, 0.8); k.sheer = true; k.bar(alu, [-27, 4.35, -14.75], [27, 4.35, -14.75], 0.03, 6); for (let x = -26; x <= 26; x += 2) k.bar(alu, [x, 3.9, -14.75], [x, 4.35, -14.75], 0.02, 5); k.sheer = false;
    for (let i = 0; i < 6; i++) k.box(stone, 0, 3.2, -15.9 - i * 1.0, 54, 0.8 + i * 0.6, 1.0);
    k.box(P('#26282c', 'corr'), 0, 0, -23.4, 64, 20, 0.6);
    // the roof: steel portal frames that meet over the middle, purlins, a cable tray
    for (let i = -4; i <= 4; i++) { k.beam(black, [i * 5.4, 0, -22.8], [i * 5.4, 11.6, -22.8], 0.6); k.beam(black, [i * 5.4, 11.4, -22.8], [i * 3.2, 13.6, -6], 0.55); }
    for (let j = 0; j < 5; j++) k.beam(black, [-24, 11.6 + j * 0.42, -21 + j * 3.2], [24, 11.6 + j * 0.42, -21 + j * 3.2], 0.24);
    // four pillars, cast in rings, with a steel collar where the frames land
    for (const x of [-15.4, -9.6, 9.6, 15.4]) { k.cyl(stone, x, 0, -7.8, 0.62, 0.62, 12.5, 24); for (const y of [2.4, 4.8, 7.2]) k.cyl(P('#4c4b49', 'concrete'), x, y, -7.8, 0.6, 0.6, 0.02, 24); k.cyl({ ...P('#c9a227', 'steel') }, x, 0, -7.8, 0.645, 0.645, 1.1, 24); k.cyl(black, x, 7.6, -7.8, 0.72, 0.72, 0.4, 24); const X = x + (x < 0 ? 0.45 : -0.45); k.box(black, X, 1.03, -6.62, 0.3, 0.1, 0.16); k.box(P('#ffd9a8', 'plain', 3), X, 1.13, -6.63, 0.22, 0.02, 0.1); }
    // the rig: two girders on chains, cables looped along them, lamps and hoists
    const tr = { ...P('#8d9095', 'metal'), rough: 0.45 };
    k.truss(tr, -17, 17, 7.25, HEAD_Z, 0.42); k.truss(tr, -17, 17, 8.7, -11, 0.42);
    for (const [y, z] of [[7.25, HEAD_Z], [8.7, -11]] as const) for (let x = -15; x <= 15; x += 6) { k.bar(black, [x, y, z], [x, 13, z], 0.018, 4); k.box(black, x, y + 0.5, z, 0.26, 0.5, 0.26); k.cable(P('#0d0d0f', 'rubber'), [x, y - 0.2, z], [x + 3, y - 0.18, z], 0.14, 0.022); }
    for (let i = 0; i < 12; i++) { const x = -14.3 + i * 2.6; k.at(x, 8.42, -10.9, 0.7, (i % 3 - 1) * 0.3, 0, () => { k.cyl(black, 0, -0.4, 0, 0.13, 0.11, 0.36, 12); k.cyl(P('#ffe9c8', 'plain', i % 4 === 1 ? 0.25 : 2.6), 0, -0.41, 0, 0.1, 0.1, 0.01, 12); }); }
    // the screens: thin cabinets hung in black frames, with their bracing
    for (const s of [-1, 1]) k.at(s * 5.7, 4.75, -11.1, 0, -s * 0.16, 0, () => { k.box(black, 0, -1.62, -0.22, 5.34, 3.24, 0.26); for (const x of [-2.2, 0, 2.2]) { k.bar(tr, [x, 1.6, -0.1], [x, 3.9, -0.1], 0.03, 5); k.box(black, x, 1.6, -0.1, 0.3, 0.12, 0.3); } });
    // speakers: two long curved hangs, and subs on the ground
    for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) { const a = i * 0.055; k.at(s * 11.9, 7.4 - i * 0.37, -6.6 + Math.sin(a) * i * 0.12, a, -s * 0.24, 0, () => { k.box({ ...P('#131417', 'plain'), rough: 0.8 }, 0, -0.17, 0, 1.15, 0.34, 0.6); k.box(P('#1d1f23', 'steel'), 0, -0.15, 0.305, 1.06, 0.28, 0.01); }); } k.bar(black, [s * 11.9, 7.5, -6.6], [s * 11.9, 13, -6.6], 0.03, 5); for (let i = 0; i < 2; i++) k.box({ ...P('#141518', 'plain'), rough: 0.8 }, s * 12.4, i * 0.72, -6.05 - 0.0, 1.3, 0.7, 0.8); }
    // fire pots, flight cases and cable ramps in the gangway
    for (const x of JETS) { k.box(black, x, 1.03, -6.5, 0.42, 0.16, 0.3); k.cyl({ ...P('#5a5048', 'metal'), rough: 0.5 }, x, 1.19, -6.5, 0.1, 0.13, 0.14, 12); }
    for (const [x, w, h, z, r] of [[-10.6, 1.2, 0.8, -5.7, 0.1], [-9.7, 0.6, 0.55, -5.55, -0.2], [10.4, 1.4, 0.7, -5.7, -0.08]] as const) k.at(x, 0, z, 0, r, 0, () => { k.box({ ...P('#1a1b1f', 'plain'), rough: 0.5 }, 0, 0.1, 0, w, h, 0.6); k.sheer = true; for (const y of [0.1, 0.1 + h]) for (const e of [-0.3, 0.3]) k.bar(alu, [-w / 2, y, e], [w / 2, y, e], 0.02, 4); for (const X of [-w / 2, w / 2]) for (const e of [-0.3, 0.3]) k.bar(alu, [X, 0.1, e], [X, 0.1 + h, e], 0.02, 4); k.sheer = false; });
    // Real things the crew left in the gangway (scanned, see scans.ts).
    this.dress([
      { n: 'old_military_crate', p: [-7.4, 0, -5.5], ry: 0.12 }, { n: 'old_military_crate', p: [-7.3, 0.3, -5.55], ry: -0.08, s: 0.92 },
      { n: 'metal_trash_can', p: [8.2, 0, -5.6], ry: 0.4 }, { n: 'cardboard_box_01', p: [6.4, 0, -5.7], ry: 0.5, s: 1.5 }, { n: 'cardboard_box_01', p: [5.8, 0, -5.5], ry: -0.4, s: 1.4 }, { n: 'cardboard_box_01', p: [6.2, 0.5, -5.65], ry: 0.9, s: 1.2 },
    ], { k: 0.5, tint: '#e8e2d8', env: 0.6 }); // (the house is dark: what stands in the gangway is too)
    k.cable(P('#0c0c0d', 'rubber'), [-9.4, 0.03, -5.4], [-3, 0.03, -5.7], -0.0, 0.025); k.cable(P('#0c0c0d', 'rubber'), [9.6, 0.03, -5.4], [4, 0.03, -5.9], -0.0, 0.025);
    for (const x of [-1.2, 1.2]) k.bar(tr, [x, 5.6, -10], [x * 0.5, 8.6, -11], 0.018, 4);
    // Steps up through the stands with a rail beside them, and the rods the banners hang from.
    for (const x of [-7.6, 7.6]) { for (let i = 0; i < 7; i++) { k.box(P('#4a4a48', 'concrete'), x, 0.45 + i * 0.42, -7.72 - i, 1.0, 0.21, 0.5); k.box(P('#b8963a', 'steel'), x, 0.655 + i * 0.42, -7.48 - i, 1.0, 0.012, 0.05); } k.bar(alu, [x, 1.35, -7.7], [x, 3.85, -13.7], 0.022, 6); for (let i = 0; i < 4; i++) k.bar(alu, [x, 0.45 + i * 0.84, -7.7 - i * 2], [x, 1.35 + i * 0.84, -7.7 - i * 2], 0.018, 5); }
    for (const x of [-9.6, 9.6, -15.4, 15.4]) for (const y of [4.0, 7.4]) k.bar(brass, [x - 0.72, y, -7.1], [x + 0.72, y, -7.1], 0.026, 7);
    this.put(k.build(bake));

    // ---- everything that moves: the crown in two halves, and the moving heads
    const m = new SetKit(bin, u, this.low), old = { ...P('#8a6b3e', 'metal'), rough: 0.42 };
    for (const [i, s] of [[CROWN_L, -1], [CROWN_R, 1]] as const) {
      m.now = i;
      const arc = (y: number, R: number, r: number, p = brass) => m.add(new THREE.TorusGeometry(R, r, 10, 28, Math.PI - 0.12), p, 0, y, 0, Math.PI / 2, 0, -s * Math.PI / 2 + 0.06);
      const band = (y: number, h: number, R: number, p = old) => m.add(new THREE.CylinderGeometry(R, R, h, 30, 1, true, s > 0 ? 0.06 : Math.PI + 0.06, Math.PI - 0.12), p, 0, y, 0);
      arc(-0.5, 1.16, 0.05); arc(-0.02, 1.16, 0.05); band(-0.26, 0.46, 1.14); m.add(new THREE.CylinderGeometry(1.1, 1.1, 0.46, 30, 1, true, s > 0 ? 0.06 : Math.PI + 0.06, Math.PI - 0.12).scale(-1, 1, 1).rotateY(0), P('#3a2f22', 'steel'), 0, -0.26, 0);
      for (let j = 0; j < 9; j++) { const a = -Math.PI / 2 + 0.2 + j * 0.34, x = Math.cos(a) * 1.16 * s, z = Math.sin(a) * 1.16; m.add(new THREE.SphereGeometry(0.035, 8, 6), brass, x, -0.26, z); }
      for (let j = 0; j < 4; j++) { const a = -Math.PI / 2 + 0.25 + j * 0.88, x = Math.cos(a) * 1.15 * s, z = Math.sin(a) * 1.15, h = j % 2 ? 0.75 : 1.15; m.at(x, 0, z, 0, -a * s, 0, () => { m.add(new THREE.ConeGeometry(0.3, h, 4), brass, s * 0.04, h / 2, 0, 0, 0, -s * 0.12, 0.28, 1, 1.0); m.add(new THREE.SphereGeometry(0.075, 12, 8), brass, s * (0.04 + h * 0.12), h + 0.03, 0); }); }
      for (const a of [-0.9, 0, 0.9]) m.bar(old, [0, -0.45, 0], [Math.cos(a) * 1.1 * s, -0.45, Math.sin(a) * 1.1], 0.03, 5);
    }
    for (let i = 0; i < NHEAD; i++) { m.now = HEADS + i; m.cyl({ ...P('#191a1e', 'plain'), rough: 0.5 }, 0, -0.62, 0, 0.19, 0.15, 0.6, 16); m.cyl(P('#26272c', 'metal'), 0, -0.64, 0, 0.205, 0.205, 0.06, 16); m.cyl(P('#ffffff', 'plain', 3.2, 0.999), 0, -0.655, 0, 0.16, 0.16, 0.02, 16); }
    this.put(m.build({ ...bake, occ: undefined, free: true, amb: 0.14, dir: new THREE.Vector3(0.3, -0.7, -0.6), key: '#ffeacc', keyK: 1.0, lamps: [] }, undefined, this.parts.m));

    // ---- the people
    const stands: Stand[] = [
      { x0: -17, x1: 17, y: 0.42, z: -7.5, rows: low ? 4 : 5, dy: 0.42, dz: 1.0, step: 0.6, size: 1.12, lum: 1 },
      { x0: -20, x1: 20, y: 3.75, z: -15.5, rows: low ? 2 : 3, dy: 0.6, dz: 1.0, step: 0.68, size: 1.15, lum: 0.8 },
    ];
    this.people = this.put(crowd(core, bin, u, stands)); this.people.colours.value = cast.colours.map((c) => c.clone().multiplyScalar(0.3));

    // A few phones held up, and lamps on the steps.
    const q = rng(61), points: Beacon[] = [];
    for (const s of stands) for (let i = 0; i < (low ? 12 : 26); i++) { const j = Math.floor(q() * s.rows), x = s.x0 + q() * (s.x1 - s.x0); points.push({ p: [x, s.y + j * s.dy + s.size * (0.86 + q() * 0.2), s.z - j * s.dz + 0.15], c: q() < 0.6 ? '#e8f0ff' : '#ffeedd', s: 0.17, k: 1.5, mode: BLINK.phone }); }
    for (let i = 0; i < 12; i++) if (i % 4 !== 1) points.push({ p: [-14.3 + i * 2.6, 8.2, -10.7], c: '#ffe9c8', s: 1.3, k: 0.25 });
    for (const y of [0, 1, 2, 3, 4, 5]) for (const x of [-7.6, 7.6]) points.push({ p: [x, 0.5 + y * 0.42, -7.56 - y], c: '#ffb46a', s: 0.22, k: 0.5 });
    this.lights(points);
    const flashes: Beacon[] = []; for (const s of stands) for (let i = 0; i < 70; i++) { const j = Math.floor(q() * s.rows); flashes.push({ p: [s.x0 + q() * (s.x1 - s.x0), s.y + j * s.dy + s.size * 0.85, s.z - j * s.dz + 0.2], c: '#eef4ff', s: 0.4, k: 2, mode: BLINK.phone }); }
    for (const f of flashes) f.mode = BLINK.camera;
    this.shots = this.put(beacons(bin, u, flashes));

    // ---- screens, the run of panels on the boards and along the gallery, banners
    const signs: Panel[] = [{ p: [-5.7, 4.75, -10.96], w: 5.12, h: 3.0, ry: 0.16, mode: 0, seed: 0 }, { p: [5.7, 4.75, -10.96], w: 5.12, h: 3.0, ry: -0.16, mode: 1, seed: 1 }];
    for (let i = -4; i <= 4; i++) signs.push({ p: [i * 4.8, 0.53, -6.3], w: 4.7, h: 0.62, mode: 2, seed: i });
    for (let i = -3; i <= 3; i++) signs.push({ p: [i * 7.6, 3.35, -14.72], w: 7.6, h: 0.5, mode: 3, seed: i });
    const w = words(bin, [cast.names[0].toUpperCase(), cast.names[1].toUpperCase(), 'CROWN CIRCUIT', 'HALDEN HALL', 'BREAK THE CROWN', 'HARROW & PELL IRONWORKS', 'VANTREE COLD BREW']);
    const own = { uMarks: { value: markStrip(bin, cast.marks) }, uWords: { value: w.map }, uAt: { value: w.at }, uShow: this.show, uPose: this.pose, uA: { value: cast.colours[0] }, uB: { value: cast.colours[1] } };
    this.put(panels(bin, u, signs, SCREEN, own, false, `uniform sampler2D uMarks, uWords; uniform float uAt[${w.n}]; uniform vec4 uShow, uPose; uniform vec3 uA, uB; ${wordAt(w.n)}`));
    this.banners();

    this.flows = this.put(plumes(bin, u, JETS.map((x) => ({ p: [x, 1.3, -6.5] as [number, number, number], w: 1.1, h: 4.2, foot: 0.14, lo: '#ffd27a', hi: '#e04a10', a: 1, v: 11, light: 1 })))); this.flows.on.fill(0);

    // Both ends: a steel crash barrier with a rope behind it.
    this.barriers(bake, (b, side) => {
      for (const z of [-5.2, -3.0, -0.8, 1.4]) { b.box(black, 0, 0, z, 0.5, 0.04, 2.1); for (const e of [-1.05, 1.05]) b.bar(alu, [0, 0, z + e], [0, 1.12, z + e], 0.024, 8); b.bar(alu, [0, 1.12, z - 1.05], [0, 1.12, z + 1.05], 0.026, 8); b.bar(alu, [0, 0.16, z - 1.05], [0, 0.16, z + 1.05], 0.02, 6); for (let i = 1; i < 12; i++) b.add(new THREE.BoxGeometry(0.014, 0.96, 0.014), alu, 0, 0.64, z - 1.05 + i * 0.175); b.box({ ...P('#1a1b1e', 'rubber') }, side * 0.02, 0.98, z, 0.09, 0.2, 2.0); }
    });

    const print = tex(bin, 2048, 1024, (g, W, H) => { // the canvas over the fight area: seams, tape, a plain ring in the middle, and what a season has done to it
      const r = rng(21), px = W / 16.4; g.fillStyle = '#3d4044'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 260; i++) { const x = r() * W, y = r() * H, R = 30 + r() * 190, v = r() < 0.55 ? '10,11,12' : '74,76,76', gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, `rgba(${v},${0.05 + r() * 0.12})`); gr.addColorStop(1, `rgba(${v},0)`); g.fillStyle = gr; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
      // laced seams between the strips
      for (let i = 1; i < 5; i++) { const y = i * H / 5; g.fillStyle = 'rgba(4,4,5,.85)'; g.fillRect(0, y - 2, W, 4); g.fillStyle = 'rgba(110,112,110,.35)'; g.fillRect(0, y + 3, W, 2); g.fillStyle = 'rgba(150,146,134,.5)'; for (let x = 6; x < W; x += 17) g.fillRect(x, y - 6, 3, 12); }
      // the ring, a line on each side to start from, and an edge band
      g.strokeStyle = 'rgba(170,164,148,.8)'; g.lineWidth = 9; g.beginPath(); g.ellipse(W / 2, H * 0.56, px * 1.15, px * 1.15, 0, 0, 7); g.stroke(); g.fillStyle = 'rgba(170,164,148,.8)'; for (const s of [-1, 1]) g.fillRect(W / 2 + s * px * 1.9 - 5, H * 0.56 - px * 0.5, 10, px); g.strokeStyle = 'rgba(128,30,26,.9)'; g.lineWidth = 34; g.strokeRect(17, 17, W - 34, H - 34);
      // gaffer tape: repairs, and marks for the cameras
      for (let i = 0; i < 13; i++) { g.save(); g.translate(r() * W, H * (0.1 + r() * 0.8)); g.rotate((r() - 0.5) * 0.7); g.fillStyle = i % 4 ? 'rgba(12,12,13,.9)' : 'rgba(158,154,140,.75)'; g.fillRect(0, 0, 40 + r() * 120, 11 + r() * 6); g.restore(); }
      // scuffs: black rubber, and canvas worn pale where the feet are
      g.lineCap = 'round'; for (let i = 0; i < 420; i++) { const x = W * (0.5 + (r() + r() - 1) * 0.8), y = H * (0.56 + (r() + r() - 1) * 0.4), a = (r() - 0.5) * 1.4, L = 10 + r() * 70; g.strokeStyle = r() < 0.5 ? `rgba(5,5,6,${0.15 + r() * 0.4})` : `rgba(150,150,144,${0.05 + r() * 0.16})`; g.lineWidth = 1 + r() * 5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + L * 0.5, y + a * L * 0.7, x + L, y + a * L * 0.4); g.stroke(); }
    }, false);
    this.ground({ litter: { seed: 29, n: 420, clump: 0.7, edges: 0.9, area: [-12.5, 12.5, -6.4, 3.0], bits: [{ surf: 'painted_concrete', tint: '#d8d2c4', size: [0.015, 0.06], flat: 0.98, share: 5 }, { surf: 'painted_concrete', tint: '#c84a3a', size: [0.012, 0.05], flat: 0.98, share: 2 }, { surf: 'dirty_carpet', tint: '#2a2a2c', size: [0.02, 0.09], flat: 0.95, long: 3, share: 2 }, { surf: 'concrete_floor_worn_001', tint: '#6c6a66', size: [0.006, 0.02], flat: 0.3, share: 3 }] }, surf: 'concrete_floor_worn_001', size: 2.6, tint: '#3c3a37', rough: 0.6, wet: 0.12, puddles: 0, sheen: 0.4, print: { map: print, w: 19.4, d: 7.4, x: 0, z: -0.9, rough: 1.7 }, zFar: -6.6, mirrors: [
      { p: [-5.7, 4.7, -10.9], c: '#a8b4cc', r: 1.5, k: 0.25 }, { p: [5.7, 4.7, -10.9], c: '#a8b4cc', r: 1.5, k: 0.25 }, { p: [2.1, 6.4, -5.2], c: '#fff0dc', r: 0.18, k: 30 }, { p: [-6.3, 6.4, -5.2], c: '#fff0dc', r: 0.18, k: 30 },
    ] }, bake);
    // Haze that hangs between the boards and the people: they are there, but far away.
    if (!low) this.put(haze(bin, u, [{ y: 0.6, z: -7.35, w: 44, h: 6.5, c: '#161b24', a: 0.4, v: 0.006 }]));
    this.drift({ n: 70, c: '#fff0d8', k: 0.35, box: [-8, 0, -5, 8, 6, 3], v: [0.06, -0.05, 0], swirl: 0.25, size: 0.016 });
    this.confetti = this.drift({ n: 420, c: '#fff', k: 0.6, box: [-11, 0, -8, 11, 8.5, 2.2], v: [0.15, -1.4, 0], swirl: 0.35, size: 0.085, flakes: ['#c8a050', '#d8d4cc', '#8a8c92'] }); this.confetti.amount = 0;
  }

  private banners() {
    const { bin, u } = this;
    const flag = tex(bin, 512, 512, (g, w, h) => {
      for (let i = 0; i < 2; i++) {
        const X = i * w / 2, W = w / 2; g.fillStyle = i ? '#1b2338' : '#4a1018'; g.fillRect(X, 0, W, h);
        for (let j = 0; j < 90; j++) { g.fillStyle = `rgba(${j % 2 ? 0 : 255},${j % 2 ? 0 : 240},${j % 2 ? 0 : 230},.03)`; g.fillRect(X + (j * 37) % W, 0, 3, h); }
        g.strokeStyle = '#8d7748'; g.lineWidth = 5; g.strokeRect(X + 16, -20, W - 32, h - 6);
        crackedCrown(g, X + W / 2, h * 0.36, 70, '#a88f5c');
        g.fillStyle = '#a88f5c'; g.font = '600 40px "Barlow Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.fillText(i ? 'EST. 1911' : 'HALDEN', X + W / 2, h * 0.68);
      }
    }, false);
    const bp: number[] = [], bu: number[] = [], bi: number[] = [];
    const banner = (x: number, y: number, z: number, w: number, h: number, v: number) => { const b = bp.length / 3, n = 8; for (let i = 0; i <= n; i++) for (let j = 0; j < 3; j++) { bp.push(x + (j / 2 - 0.5) * w, y - (i / n) * h, z); bu.push((v + j / 2) / 2, 1 - i / n); } for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const a = b + i * 3 + j; bi.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } };
    for (const [x, v] of [[-9.6, 0], [9.6, 1], [-15.4, 1], [15.4, 0]] as const) banner(x, 7.4, -7.1, 1.3, 3.4, v);
    for (const [x, v] of [[-12.5, 1], [12.5, 0], [-1.6, 1], [1.6, 0]] as const) banner(x, 10.6, -17.8, 1.9, 4.2, v);
    const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2)); geo.setIndex(bi);
    const flags = this.put(new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, map: { value: flag } }, side: THREE.DoubleSide,
      vertexShader: 'uniform float uTime; uniform vec2 uFogK; varying vec2 vUv; varying float vS, vF; void main() { vUv = uv; vec3 p = position; float k = 1.0 - uv.y, w = p.x * 1.3 + p.y * 0.9; p.z += sin(uTime * 0.7 + w) * 0.07 * k; vS = uTime * 0.7 + w; vF = 1.0 - exp(-max(0.0, -p.z - uFogK.x) * uFogK.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 uFog, uLampB; uniform float uDim, uMain; uniform sampler2D uNoise; varying vec2 vUv; varying float vS, vF; void main() { float k = 1.0 - vUv.y, x = vUv.x * 2.0, f = x * 21.0 + sin(vUv.y * 3.0 + vS) * 0.7; vec3 t = texture2D(map, vUv + vec2(cos(f) * 0.006 * (0.3 + k), 0.0), 1.0).rgb; float fold = 0.72 + (0.34 * sin(f) + 0.16 * sin(f * 2.3 + 1.0 + vS * 0.5)) * (0.35 + 0.65 * k); fold *= (0.75 + 0.5 * texture2D(uNoise, vec2(x * 0.7, vUv.y * 0.3)).r) * (0.55 + 0.45 * smoothstep(0.0, 0.03, vUv.y)); gl_FragColor = vec4(mix(t * fold * (vec3(0.62, 0.58, 0.52) * uMain * (0.25 + 0.75 * vUv.y) + uLampB * 0.4), uFog, vF) * uDim, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    }))));
    flags.frustumCulled = false;
  }

  protected live(f: ArenaFrame) {
    const { glow, dim, time: t, dt, mood } = f, P2 = this.parts, show = step01(0.5, 1.9, mood.heat), tense = step01(0.1, 1, mood.heat), ko = mood.koAge < 4 ? 1 - mood.koAge / 4 : 0, end = mood.endAge < 20, crown = mood.crown, party = Math.max(show, ko, end ? 1 : 0, crown, mood.fightAge < 1.5 ? 0.6 : 0);
    for (let i = 0; i < 2; i++) this.spotX[i] += (f.heroX[i] - this.spotX[i]) * Math.min(1, dt * 3);
    // The whites on the floor come down a little as the show goes up; nobody ever stands in the dark.
    this.u.uMain.value = 1 - 0.32 * show; this.key = 1 - 0.12 * show; this.u.uPulse.value = 0.35 + 0.65 * party;
    const slow = t * 0.22, i0 = Math.floor(slow) % 4, k0 = step01(0.7, 1, slow % 1);
    this.wash.copy(this.blues[i0]).lerp(this.blues[(i0 + 1) % 4], k0); if (crown > 0.05) this.wash.lerp(mood.crownC, crown); if (end && mood.winner >= 0) this.wash.lerp(this.cast.colours[mood.winner], 0.7);
    this.u.uLampB.value.copy(this.wash).multiplyScalar((0.1 * tense + 0.5 * show + 0.6 * Math.max(crown, ko)) * (1 - 0.9 * mood.hush));

    // The people.
    const mv = this.people.mood.value; mv.x += (Math.min(1, mood.loud) - mv.x) * Math.min(1, dt * 6); const up = ko > 0.15 || end ? 1 : show * 0.5 + crown * 0.4; mv.y += (up - mv.y) * Math.min(1, dt * 5); if (mv.w < 60) mv.w += dt * 13;
    this.shots.flash.value = 0.002 + 0.008 * tense + 0.02 * mood.loud * mood.loud + (ko > 0.4 || crown > 0.3 ? 0.06 : 0); this.shots.px.value = this.lamps!.px.value;
    this.show.value.set(mood.hp[0], mood.hp[1], mood.loud, crown > 0.2 ? 1 + mood.crownWho : 0);
    this.pose.value.set(party, end && mood.winner >= 0 ? 1 + mood.winner : 0, ko, mood.fightAge < 1.2 ? 1 - mood.fightAge / 1.2 : 0);

    // The crown turns on its chains; it comes apart as the fight does.
    this.turn += dt * (0.12 + 0.2 * tense + 0.5 * Math.max(crown, ko)); const goal = 0.04 + 0.12 * tense + 0.26 * show + 0.4 * Math.max(ko, crown * 0.8, end ? 0.7 : 0); this.open += (goal - this.open) * Math.min(1, dt * 3);
    const sway = Math.sin(t * 0.8) * 0.02, cy = 4.9 + Math.sin(t * 0.6) * 0.04, ang = Math.sin(this.turn) * 0.55, ca = Math.cos(ang), sa = Math.sin(ang), o = this.open;
    P2.set(CROWN_L, -o * ca, cy, -10 + o * sa, 0, ang, sway + o * 0.3); P2.set(CROWN_R, o * ca, cy, -10 - o * sa, 0, ang, sway - o * 0.3);
    if (o > 0.25) this.beams.add(0, 7.4, -10, 0.12, 0, 3.6, -9.6, 1.1, this.warmS, 0.22 * (o - 0.2) * dim, 0.9);

    // Two follow spots from the front of house, seen only as a breath of light in the haze.
    for (let i = 0; i < 2; i++) { const x = i ? 5.4 : -5.4; this.beams.add(x, 7.2, -3.4, 0.1, this.spotX[i], 0, 0, 0.9, this.white, 0.11 * (0.35 + 0.65 * dim), 1.0); }
    // Moving heads: they hang still, then search, then sweep; an art or a win turns them to one colour.
    const speed = 0.18 + 0.3 * tense + 0.6 * show;
    for (let i = 0; i < NHEAD; i++) {
      const x = (i - (NHEAD - 1) / 2) * 2.1, ph = i * 0.7 + (i % 2) * 1.4, focus = Math.max(crown, ko, end ? 0.4 : 0);
      let ax = Math.sin(t * speed + ph) * (0.12 + 0.4 * party) - x * 0.05, az = -0.35 + 0.9 * party + 0.4 * Math.sin(t * speed * 0.8 + ph * 1.7) * party;
      const tx = crown > 0.2 ? mood.crownX : this.spotX[mood.winner === 1 ? 1 : 0]; ax += (Math.atan2(tx - x, 7) - ax) * focus * 0.8;
      const L = 7.6, bx = x + Math.sin(ax) * L, by = HEAD_Y - Math.cos(ax) * Math.cos(az) * L, bz = HEAD_Z - Math.sin(az) * L;
      P2.set(HEADS + i, x, HEAD_Y + 0.3, HEAD_Z, az, 0, ax);
      this.tint.copy(i % 3 ? this.cool : this.white).lerp(this.wash, 0.75 * party);
      if (i % 3 === 1 || party > 0.3) this.beams.add(x, HEAD_Y - 0.3, HEAD_Z, 0.13, bx, by, bz, 0.72, this.tint, (0.17 + 0.12 * party) * (0.35 + 0.65 * dim) * (1 - 0.85 * mood.hush), 1.5);
      glow.put(CELL.dot, x, HEAD_Y - 0.35, HEAD_Z + 0.25, 0.9, 0.9, 0, this.tint, (0.3 + 0.2 * party) * dim, 2.4);
    }

    // Fire: on cue, and in the full show every few seconds.
    if (show > 0.6 && (this.jetT -= dt) < 0) { this.jetT = 5 + Math.random() * 5; const w = Math.floor(Math.random() * 3); for (let i = 0; i < 4; i++) if (w === 0 || i % 2 === w - 1) this.jet[i] = 0.6; }
    for (let i = 0; i < 4; i++) { this.jet[i] = Math.max(0, this.jet[i] - dt); const k = Math.min(1, this.jet[i] * 3); this.flows.on[i] = k; if (k > 0.02) { glow.put(CELL.dot, JETS[i], 2.4, -6.3, 5 * k, 5.5 * k, 0, this.fire, 0.3 * k * dim); glow.emit(EMBER, JETS[i], 2.4, -6.3, times(14 * k, dt), this.fire, 1.57, 1.5); } }
    // A barrier that has given way tears down the line to the nearest pot: that one burns out of turn, and low flames run along the floor to it.
    for (const s of SIDES) { const w = this.went[s < 0 ? 0 : 1]; if (w > 0.7) continue; const k = 1 - w / 0.7; glow.emit(FLAME, s * (9.3 - 1.7 * w), 0.25, -1.2 - 6 * w, times((this.low ? 24 : 54) * k, dt), this.fire, 0, 0.7); glow.emit(BURST, s * (WALL - 0.2), 1.0, 0.1, times(40 * k, dt), this.warmS, s < 0 ? 0.7 : Math.PI - 0.7, 0.8); glow.put(CELL.dot, s * 9.2, 0.9, 0, 3.6 * k + 0.6, 2.8 * k + 0.6, 0, this.fire, 0.35 * k * dim, 1.3); }
    this.confetti.amount += ((end ? 1 : 0) - this.confetti.amount) * Math.min(1, dt * 2.5); if (!end) this.confetti.amount = 0;
    if (end && Math.random() < dt * 1.4) this.fountain(f, Math.random() < 0.5 ? -1 : 1);
    if (this.flash > 0) { const q = this.flash * this.flash * 0.12; this.u.uFlash.value.setRGB(q * 1.1, q, q * 0.85); } else this.u.uFlash.value.setRGB(0, 0, 0);
    this.gain = this.flash * 0.25;
  }

  /** Sparks thrown up from behind the boards. */
  private fountain(f: ArenaFrame, side: number) { for (const x of [5, 10]) { f.glow.emit(FAR_SPARK, side * x, 1.2, -6.8, this.low ? 5 : 11, this.warmS, 1.57, 0.36); f.glow.emit(BURST, side * x, 1.4, -6.6, this.low ? 4 : 9, this.white, 1.57, 1.0); } }
  private ripple(x: number) { const m = this.people.mood.value; m.z = x; m.w = 0; }
  private fireAll(s: number) { this.jet.fill(s); }

  cue(c: Cue, x: number, f: ArenaFrame) {
    switch (c) {
      case 'fight': this.fireAll(0.7); this.ripple(0); this.flash = 0.4; break;
      case 'blow': this.ripple(x); break;
      case 'crown': this.ripple(x); this.fireAll(0.5); break;
      case 'ko': this.ripple(x); this.fireAll(1.3); this.flash = 1; this.fountain(f, -1); this.fountain(f, 1); this.rumble = 0.3; break;
      case 'match': this.ripple(x); this.fireAll(1.1); break;
      default: break;
    }
  }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.ripple(side * 9); }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    this.jet[side < 0 ? 0 : 3] = 1.1; this.ripple(side * 9); this.fountain(f, side); this.flash = Math.max(this.flash, 0.5);
    for (let i = 0; i < 3; i++) f.glow.emit(BURST, side * (WALL - 0.15), 0.3 + i * 0.4, 0.3 - i * 0.5, this.low ? 6 : 14, this.white, side < 0 ? 0.3 : Math.PI - 0.3, 1.2);
  }
  play(i: number) { if (i === 0) this.fireAll(1.4); else if (i === 1) this.ripple(0); }
}

/** Display panels seen from the floor: names and marks on the two screens, advertising on the boards, a clock-like run along the gallery. */
const SCREEN = /* glsl */ `
  float t = uTime, party = uPose.x; vec3 c = vec3(0.0), paper = vec3(0.62, 0.6, 0.57);
  if (mode > 2.5) {
    float x = q.x + seed * vAsp * 2.0 + t * 0.35, L = uAt[2] * 8.0 * 2.0 + 1.6; float k = mod(x, L) / 2.0; c = paper * 0.22 * wordAt(2.0, vec2(k / 8.0, (q.y / 0.8) * 0.5 + 0.5)); if (uShow.w > 0.5) c = c * 0.3 + uCrown.rgb * 0.5; c += 0.006;
  } else if (mode > 1.5) {
    float id = mod(seed + 12.0, 4.0), line = id < 0.5 ? 2.0 : id < 1.5 ? 5.0 : id < 2.5 ? 3.0 : 6.0; int li = int(line + 0.5);
    float w = uAt[li] * 8.0; vec2 p = vec2((q.x + w) / 2.0 / 8.0, q.y * 0.62 + 0.5); float ink = wordAt(line, p);
    vec3 back = id < 0.5 ? vec3(0.055, 0.006, 0.009) : id < 1.5 ? vec3(0.010, 0.012, 0.014) : id < 2.5 ? vec3(0.007, 0.010, 0.024) : vec3(0.008, 0.012, 0.010);
    c = mix(back, paper * 0.34, ink); if (uShow.w > 0.5) c = mix(c * 0.4, uCrown.rgb * 0.7, ink);
  } else {
    float me = mode; if (uPose.y > 0.5) me = uPose.y - 1.0; if (uShow.w > 0.5) me = uShow.w - 1.0; vec3 k = me < 0.5 ? uA : uB; float hp = mode < 0.5 ? uShow.x : uShow.y;
    c = mix(vec3(0.012, 0.014, 0.02), k * 0.05, smoothstep(1.6, -0.8, q.y + 0.25 * sin(q.x * 1.4 + t * 0.2))) ;
    vec2 p = (q - vec2(0.0, 0.3)) / 0.56; if (abs(p.x) < 1.0 && abs(p.y) < 1.0) { vec2 e = p * 0.5 + 0.5; float m = texture2D(uMarks, vec2((e.x + me) * 0.25, e.y)).a; c = mix(c, paper * 0.75, m * 0.92); }
    int li = int(me + 0.5); float w = uAt[li] * 4.6 * 0.42; c = mix(c, paper * 0.8, wordAt(me, vec2((q.x + w) / (2.0 * 4.6 * 0.42), (q.y + 0.52) / 0.42 + 0.5)));
    float bw = vAsp - 0.3, x = (mode < 0.5 ? q.x : -q.x) / bw * 0.5 + 0.5; float bar = box2(q + vec2(0.0, 0.84), vec2(bw, 0.045)); c = mix(c, mix(vec3(0.05), mix(vec3(0.8, 0.75, 0.62), vec3(0.8, 0.12, 0.06), smoothstep(0.42, 0.3, hp)), step(1.0 - hp, x)), fill(bar) * step(0.0, x) * step(x, 1.0));
  }
  // cabinets of light points: seams between them, and the points themselves close up
  vec2 g = fract(q * 64.0) - 0.5; float px = fwidth(q.y) * 64.0; c *= mix(1.0, 0.7 + 0.6 * smoothstep(0.5, 0.15, max(abs(g.x), abs(g.y))), smoothstep(0.7, 0.25, px)); vec2 cab = abs(fract(q * 1.5 + 0.5) - 0.5); c *= 1.0 - 0.12 * step(min(cab.x, cab.y), 0.006);
  return c * (0.62 + 0.3 * party);`;
