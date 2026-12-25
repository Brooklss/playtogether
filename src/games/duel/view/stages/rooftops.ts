/**
 * Halden Rooftops: a wet roof at night. Behind it, from near to far: the roofs
 * next door with a hologram over them, the elevated line, three rows of towers
 * around the Spire, a patrol airship between them, and the storm.
 *   calm    drizzle; trains and the airship go about their business
 *   tense   the wind gets up, the airship's light finds the roof
 *   climax  a full thunderstorm
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, City, along, FACE, haze, markStrip, panels, type Beacon } from '../scenery';
import { CELL, rng } from '../sprites';
import { SetKit, sky, tex, type Bake, type Lamp } from '../stagekit';
import { Base, BURST, C, FAR_SPARK, GLASS, JET, P, Parts, SIDES, STEAM, WALL, between, finish, step01, times } from './base';

const TRAIN = 0, SHIP = 1, DISH = 2, FAN0 = 3, FAN1 = 4, SIGN = 5, PARTS = 6;
const RAIL_Z = -24, RAIL_Y = 3.7, CAR = 9.4, CARS = 5;

export class Rooftops extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.45, -0.75, -0.65), keyColor: '#cfe0ff', keyIntensity: 2.5,
    sky: '#6f8fd8', ground: '#5a2c58', hemiIntensity: 1.0,
    rimDir: new THREE.Vector3(-0.7, -0.35, 0.8), rimColor: '#ff5fb0', rimIntensity: 3.2,
    edge: '#7fb4ff', edgeStrength: 0.7, background: '#0a1024',
    env: ['#22356e', '#8a4a86', '#141a2c'], finish: finish({ warmth: -0.05, bloom: 0.6 }), exposure: 1.05, dust: '#8d95aa', spark: '#cfe4ff',
    intro: { from: [-9, 7.2, 9], at: [8, 7, -40] },
  };
  private parts = new Parts(PARTS);
  private lampC = C('#ffb468'); private neon = C('#ff4fa0'); private beamC = C('#cfe2ff'); private steamC = C('#8fa3cc'); private boltC = C('#cfdcff'); private hot = C('#ffd9a0'); private red = C('#ff4030'); private white = C('#ffffff');
  private rain: ReturnType<Base['drift']>;
  private train = -200; private trainDir = 1; private trainGo = 3;
  private ship = -34; private shipDir = 1; private aim = 0; private aimZ = 0; private hunt = 0;
  private bolt = { next: 4, t: 0, x: 0, r: 0, far: 1, thunder: -1, power: 0 };
  private plane = { t: 6, x: 0, y: 30, v: 0 };
  private vent = { t: 2, i: 0 };
  /** Share of lit windows: the storm puts some out, a direct strike nearly all of them. */
  private power!: THREE.IUniform<number>; private dark = 0;
  private swing = 0; private swingV = 0;
  private holo = { value: new THREE.Vector4(0, 1, 0, 0) };

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this;
    this.fog('#22305e', 20, 0.0085, '#2c3a58'); u.uHot.value.set('#a8b8e8');
    this.shed = { y: 5.2, z: -4.5, sparks: 5, dust: C('#7f88a0'), spark: C('#ffd9a0') };
    this.put(sky(bin, u, { top: '#060a1c', mid: '#1c2a5c', low: '#7a3f7e', cloud: '#5a62a0', cloudK: 0.85, drift: 0.004, hot: ['#04060e', '#111a36', '#3c4a78', '#39456e'], sun: { x: 52, y: 62, c: '#a8b8e8', r: 5 } }));

    // ---- the city, three rows deep, with the Spire
    const r = rng(4), tones = ['#141d42', '#1a2450', '#20204a', '#122848', '#2a2250'], tone = () => tones[Math.floor(r() * tones.length)];
    const city = new City(bin, { windows: ['#ffcf8a', '#ffb060', '#8fc8ff'], lit: 0.34, street: '#a8467c', streetH: 9, key: '#5a74c8', keyX: 1, mirror: ['#4a3a78', '#16224e'], cell: 1.25 }, 7);
    // Next door: an old brick house on the left, close enough to see people in, and lower roofs on the right.
    city.tower(-14.5, -14.5, 8.6, 13.5, 9, '#4a3040', { face: FACE.brick, top: 'tank', tiers: 1, lit: 1.5, escape: true });
    city.tower(7.5, -14.6, 15, 1.9, 7, '#2c3050', { face: FACE.concrete, top: 'none', tiers: 1, lit: 1.3 }, -6);
    city.tower(19, -17, 8, 8.5, 9, '#33283f', { face: FACE.deco, top: 'wedge', tiers: 1, sign: '#40e8ea' });
    const row = (z: number, step: number, lo: number, hi: number, half: number, gapX = 999, gapW = 0) => { for (let x = -half; x < half; x += step * (0.85 + r() * 0.5)) { const w = step * (0.62 + r() * 0.3); if (Math.abs(x - gapX) < gapW) continue; const h = lo + (hi - lo) * Math.pow(r(), 1.3); city.tower(x, z - r() * 6, w, h, w * 0.9, tone(), { sign: r() < 0.3 ? ['#ff4fa0', '#40e8ea', '#ffb050'][Math.floor(r() * 3)] : undefined, escape: z > -40 && r() < 0.4, lit: 0.8 + r() * 0.6 }, -20); } };
    row(-37, 8.5, 4, 15, 36, -2, 7); row(-60, 10, 7, 27, 52, -13, 5);
    city.bridge(-30, -24, 11, -60, 1.6, '#1a2450'); city.bridge(14, 24, 9, -60.5, 1.6, '#1a2450');
    if (!low) row(-94, 12, 10, 42, 76, -14, 10);
    // The Spire: stepped, slender, lit from within; the storm likes it.
    city.tower(-13, -88, 13, 21, 11, '#2a3a86', { face: FACE.deco, top: 'none', tiers: 1, lit: 2.2 }, -20); city.tower(-13, -88.8, 9, 28, 8.5, '#30429a', { face: FACE.deco, top: 'none', tiers: 1, lit: 2.4 }, 21); city.tower(-13, -89.8, 5.4, 33, 5.4, '#3a4cae', { face: FACE.glass, top: 'spire', tiers: 1, lit: 2.6 }, 28);
    row(-140, 17, 14, 52, 104);
    this.power = (this.put(city.build(u)).material as THREE.ShaderMaterial).uniforms.uLit;

    // ---- lights that belong to places
    const points: Beacon[] = city.tips.filter((_, i) => i % 2 === 0).map((p) => ({ p, c: '#ff3b30', s: p[2] < -80 ? 5 : 2.6, k: 1.6, mode: BLINK.beacon }));
    points.push({ p: [-13, 38.6, -89], c: '#bcd0ff', s: 14, k: 1.4 }, { p: [4.8, 2.35, -4.7], c: '#ffb468', s: 3, k: 0.55 });
    for (let x = -60; x < 62; x += 9) points.push({ p: [x, RAIL_Y - 0.5, RAIL_Z + 1.4], c: '#ffcf8a', s: 1.8, k: 0.7 });
    for (const x of [1.2, 14.4]) points.push({ p: [x, 2.2, -14.5], c: '#ff4fa0', s: 2.6, k: 0.5 });

    // ---- the roof we stand on
    const lamps: Lamp[] = [
      { p: [6.6, 3.6, -8], c: '#ff4fa0', r: 4, k: 1.7 }, { p: [2.6, 4.2, -7], c: '#3fe0e8', r: 2.6, k: 1.1 }, { p: [4.8, 2.6, -4.6], c: '#ffb468', r: 1.8, k: 1.6 },
      { p: [-9, 1.0, -1.5], c: '#ff5a48', r: 1.8, k: 1.2 }, { p: [9, 1.0, -1.5], c: '#ff5a48', r: 1.8, k: 1.2 }, { p: [-7.5, 5.5, -2], c: '#6f9dff', r: 4, k: 0.8 },
    ];
    const bake: Bake = { sky: '#5a78c8', ground: '#5c2f5e', amb: 0.42, dir: new THREE.Vector3(0.5, -0.8, -0.5), key: '#9db8ff', keyK: 0.5, lamps };
    const k = new SetKit(bin, u, this.low);
    k.box(P('#4a5068', 'brick'), 0, 0, -7.4, 44, 0.72, 0.4); k.box(P('#6b7390'), 0, 0.72, -7.4, 44, 0.12, 0.6);
    // Stair house, away to the right; a lamp over its door.
    k.box(P('#565b73', 'brick'), 12.4, 0, -6.1, 3.4, 3.0, 2.2); k.box(P('#787f98'), 12.4, 3.0, -6.1, 3.8, 0.18, 2.6); k.box(P('#2a3042', 'panel'), 12.1, 0, -4.96, 1.05, 2.15, 0.08); k.box(P('#ffb468', 'plain', 5), 12.1, 2.42, -4.9, 0.5, 0.1, 0.14);
    // Water tower: legs, braces, a planked tank with hoops, a cone roof.
    k.at(-8.3, 0, -5.5, 0, 0.3, 0, () => {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.bar(P('#4a4650', 'panel'), [x * 1.05, 0, z * 1.05], [x * 0.85, 2.7, z * 0.85], 0.08);
      for (const y of [0.9, 1.9]) for (const s of [-1, 1]) { k.bar(P('#403c46'), [-0.98, y, s * 0.98], [0.98, y, s * 0.98], 0.04); k.bar(P('#403c46'), [-1.0, y - 0.8, s], [0.92, y + 0.8, s * 0.92], 0.025); k.bar(P('#403c46'), [1.0, y - 0.8, s], [-0.92, y + 0.8, s * 0.92], 0.025); }
      k.box(P('#51485a'), 0, 2.7, 0, 2.9, 0.14, 2.9); k.cyl(P('#7a5c4e', 'brick'), 0, 2.84, 0, 1.36, 1.3, 2.3, 22);
      for (const y of [3.05, 3.7, 4.35, 4.95]) k.cyl(P('#2f2b36'), 0, y, 0, 1.4, 1.4, 0.07, 22);
      k.cyl(P('#5a4a56', 'panel'), 0, 5.14, 0, 1.52, 0.06, 1.0, 22); k.bar(P('#4a4650'), [1.2, 0, 1.3], [1.2, 5.1, 1.3], 0.03);
    });
    // Machines, ducts, vents, a skylight with somebody's workshop under it.
    const ac = (x: number, z: number, s = 1) => k.at(x, 0, z, 0, 0, 0, () => { k.box(P('#8a92a8', 'panel'), 0, 0.15, 0, 1.6, 1.05, 1.2); k.cyl(P('#20242f'), 0, 1.2, 0, 0.45, 0.45, 0.08, 16); k.cyl(P('#5b6277'), 0, 1.24, 0, 0.5, 0.5, 0.05, 16); k.box(P('#1a1e29'), 0, 0.35, 0.605, 1.2, 0.55, 0.01); for (let i = 0; i < 5; i++) k.box(P('#6d7488'), 0, 0.38 + i * 0.11, 0.62, 1.2, 0.03, 0.03); }, s);
    ac(-3.2, -6.2, 0.8); ac(8.6, -5.7, 1.1); ac(-12.6, -5, 1.2);
    k.at(0.6, 0, -6.2, 0, 0, 0, () => { k.box(P('#4a5068', 'panel'), 0, 0, 0, 2.6, 0.4, 1.3); for (const s of [-1, 1]) k.box(P('#ffb868', 'plain', 0.9), 0, 0.42 + 0.14, s * 0.32, 2.4, 0.03, 0.72, s * 0.42, 0, 0); for (let i = -2; i <= 2; i++) k.bar(P('#20242f'), [i * 0.6, 0.42, 0.65], [i * 0.6, 0.74, 0], 0.03, 4); });
    k.bar(P('#79819a', 'panel'), [-6, 0.32, -6.95], [11, 0.32, -6.95], 0.2, 10); k.bar(P('#79819a', 'panel'), [3.2, 0.32, -6.95], [3.2, 1.3, -6.95], 0.2, 10);
    for (const x of VENTS) { k.cyl(P('#8a92a8', 'panel'), x, 0, -4.9, 0.16, 0.16, 0.65, 10); k.cyl(P('#59607a'), x, 0.65, -4.9, 0.28, 0.1, 0.18, 10); }
    // Masts, and the bracket the sign hangs from.
    for (const [x, z, h] of [[-5.2, -7, 7.6], [10.2, -7.1, 9]] as const) { k.bar(P('#596078'), [x, 0.5, z], [x, h, z], 0.045); for (let i = 1; i < 5; i++) k.bar(P('#596078'), [x - 0.6 + i * 0.09, h - i * 0.5, z], [x + 0.6 - i * 0.09, h - i * 0.5, z], 0.02, 4); points.push({ p: [x, h + 0.05, z], c: '#ff3b30', s: 1.1, k: 1.6, mode: BLINK.beacon }); }
    k.bar(P('#3a4056', 'panel'), [4.8, 0, -5.4], [4.8, 3.3, -5.4], 0.06, 8); k.bar(P('#3a4056', 'panel'), [4.8, 3.2, -5.4], [4.8, 3.2, -4.4], 0.04); k.box(P('#ffb468', 'plain', 4), 4.8, 2.5, -4.75, 0.3, 0.06, 0.3); k.bar(P('#3a4056'), [4.8, 2.56, -4.75], [4.8, 3.2, -4.75], 0.02, 4);
    k.cable(P('#15181f'), [-5.2, 7.2, -7], [10.2, 8.6, -7.1], 0.8, 0.02); k.cable(P('#15181f'), [-8.3, 5.6, -5.5], [-5.2, 6.8, -7], 0.4, 0.02);
    // The elevated line: a deck on lattice legs.
    const iron = P('#39436e', 'panel');
    k.box(iron, 0, RAIL_Y - 0.55, RAIL_Z, 130, 0.5, 2.6); k.box(P('#525e90', 'panel'), 0, RAIL_Y - 0.1, RAIL_Z + 1.35, 130, 0.1, 0.12);
    for (let x = -60; x <= 60; x += 9) { for (const s of [-1, 1]) k.bar(iron, [x + s * 1.1, -8, RAIL_Z], [x + s * 0.5, RAIL_Y - 0.5, RAIL_Z], 0.16, 5); k.bar(iron, [x - 0.9, 0.4, RAIL_Z], [x + 0.7, 2.6, RAIL_Z], 0.07, 4); k.bar(iron, [x + 0.9, 0.4, RAIL_Z], [x - 0.7, 2.6, RAIL_Z], 0.07, 4); k.bar(iron, [x - 3.6, RAIL_Y - 0.5, RAIL_Z + 1.2], [x, RAIL_Y - 1.5, RAIL_Z + 1.2], 0.08, 4); k.bar(iron, [x + 3.6, RAIL_Y - 0.5, RAIL_Z + 1.2], [x, RAIL_Y - 1.5, RAIL_Z + 1.2], 0.08, 4); }
    // The frame that throws the hologram.
    k.at(7.5, 1.9, -15, 0, 0, 0, () => { k.box(P('#2a3048', 'panel'), 0, 0, 0, 8.6, 0.22, 1.2); k.box(P('#5fe8ff', 'plain', 2.2), 0, 0.22, 0.2, 7.8, 0.05, 0.3); for (const s of [-1, 1]) { k.box(P('#2a3048', 'panel'), s * 4.1, 0.2, 0, 0.3, 0.9, 0.5); k.box(P('#ff4fa0', 'plain', 2.6), s * 4.1, 1.1, 0.1, 0.18, 0.1, 0.3); } });
    this.put(k.build(bake));

    // ---- everything that moves
    const m = new SetKit(bin, u, this.low);
    m.now = TRAIN;
    for (let i = 0; i < CARS; i++) {
      const x = (i - (CARS - 1) / 2) * CAR;
      m.box(P('#8a94b8', 'panel'), x, 0.15, 0, CAR - 0.5, 1.95, 2); m.box(P('#c03a6a', 'plain'), x, 0.5, 1.01, CAR - 0.5, 0.22, 0.02); m.box(P('#3a4060', 'panel'), x, 2.1, 0, CAR - 1.2, 0.2, 1.5);
      for (let j = 0; j < 7; j++) { const X = x + (j - 3) * 1.2, door = j === 2 || j === 5; m.box(P(door ? '#ffe2b0' : '#ffd08a', 'plain', door ? 1.3 : 2), X, door ? 0.35 : 0.95, 1.02, door ? 0.5 : 0.95, door ? 1.5 : 0.8, 0.02); if (!door) for (let q = 0; q < 2; q++) if (r() < 0.6) { const px = X + (q - 0.5) * 0.45; m.box(P('#241a22', 'plain'), px, 0.95, 1.035, 0.24, 0.3 + r() * 0.12, 0.01); m.cyl(P('#241a22', 'plain'), px, 1.28 + r() * 0.08, 1.035, 0.08, 0.08, 0.17, 6); } }
      for (const s of [-1, 1]) m.box(P('#1a1e30', 'panel'), x + s * 3.1, -0.05, 0.5, 1.6, 0.25, 1);
    }
    for (const s of [-1, 1]) m.box(P('#fff2d0', 'plain', 5), s * (CARS * CAR / 2 - 0.22), 0.55, 0.5, 0.06, 0.25, 0.5);
    m.now = SHIP;
    m.add(new THREE.SphereGeometry(1, 28, 16), P('#b4c0f0', 'panel'), 0, 0, 0, 0, 0, 0, 6.8, 1.9, 1.9);
    for (const x of [-3.6, 0, 3.6]) m.add(new THREE.TorusGeometry(1.93 * Math.sqrt(1 - (x / 6.8) ** 2), 0.05, 5, 24), P('#4a5890', 'panel'), x, 0, 0, 0, Math.PI / 2, 0);
    m.box(P('#ff4f8a', 'plain', 1.7), 0, -0.12, 1.87, 5, 0.22, 0.06);
    for (const a of [0, 1.571, 3.1416, 4.712]) m.at(-5.7, 0, 0, a + 0.4, 0, 0, () => m.box(P('#5a68a8', 'panel'), -0.2, 0.6, 0, 1.7, 1.6, 0.1, 0, 0, 0.35));
    m.box(P('#3a4470', 'panel'), 0.8, -2.45, 0, 3, 0.7, 0.9); for (let i = 0; i < 5; i++) m.box(P('#ffd9a0', 'plain', 2.4), -0.2 + i * 0.5, -2.15, 0.46, 0.34, 0.24, 0.02); m.cyl(P('#dfeaff', 'plain', 5), 2.6, -2.6, 0, 0.3, 0.42, 0.25, 12);
    for (const s of [-1, 1]) { m.cyl(P('#3a4470', 'panel'), -1.6, -1.9, s * 1.5, 0.3, 0.3, 0.9, 10, 0, 0, Math.PI / 2); }
    m.now = DISH; m.add(new THREE.SphereGeometry(1, 16, 6, 0, 6.2832, 0, 0.9), P('#9aa4c4', 'panel'), 0, 0, 0, -1.9, 0, 0, 1, 0.8, 1); m.bar(P('#5a6284'), [0, 0, 0], [0, 0.4, 0.9], 0.03, 4); m.bar(P('#5a6284'), [0, -1.1, -0.1], [0, 0, -0.1], 0.07);
    for (const i of [FAN0, FAN1]) { m.now = i; for (let j = 0; j < 4; j++) m.box(P('#9aa4c0', 'panel'), 0.2, 0, 0, 0.34, 0.02, 0.16, 0.5, j * 1.571, 0); }
    // A workshop's sign: it swings in the wind and when somebody is thrown about.
    m.now = SIGN; m.at(0, 0, 0, 0, 0, 0, () => { m.bar(P('#20242f'), [-0.35, 0, 0], [-0.35, -0.3, 0], 0.012, 4); m.bar(P('#20242f'), [0.35, 0, 0], [0.35, -0.3, 0], 0.012, 4); m.box(P('#141830', 'panel'), 0, -0.95, 0, 1.0, 0.66, 0.08); m.add(new THREE.TorusGeometry(0.2, 0.025, 5, 6), P('#40e8ea', 'plain', 3, 0.6), -0.18, -0.62, 0.06); m.box(P('#ff4fa0', 'plain', 3, 0.6), 0.24, -0.78, 0.05, 0.05, 0.32, 0.02); m.box(P('#ff4fa0', 'plain', 3, 0.6), 0.24, -0.64, 0.05, 0.28, 0.05, 0.02); });
    this.put(m.build({ ...bake, lamps: [], free: true, amb: 0.75 }, undefined, this.parts.m));
    this.parts.hide(TRAIN);

    // ---- the hologram: four pictures that take turns
    this.put(panels(bin, u, [{ p: [7.5, 4.55, -14.6], w: 8, h: 4, mode: 0, seed: 0 }], HOLO, { uMarks: { value: markStrip(bin, cast.marks) }, uShow: this.holo }, true, 'uniform sampler2D uMarks; uniform vec4 uShow;'));
    if (!low) this.put(haze(bin, u, [
      { y: 0.5, z: -120, w: 260, h: 26, c: '#6a4a90', a: 0.75, v: 0.002 }, { y: 0.3, z: -72, w: 150, h: 13, c: '#5a4a8c', a: 0.6, v: 0.004 }, { y: 0.3, z: -33, w: 90, h: 5.5, c: '#4c4a86', a: 0.5, v: 0.008 },
    ]));
    this.lights(points);

    this.barriers(bake, (b, side) => {
      b.box(P('#5a6180', 'brick'), 0, 0, -1, 0.5, 1.0, 12); b.box(P('#8089a8'), 0, 1.0, -1, 0.7, 0.12, 12.1);
      b.box(P('#ff5a48', 'plain', 4), -side * 0.28, 0.72, -1, 0.04, 0.07, 11.6);
      for (let i = 0; i < 6; i++) b.bar(P('#8f97b0', 'panel'), [0, 1.1, -6 + i * 2], [0, 1.75, -6 + i * 2], 0.035);
      for (const y of [1.42, 1.72]) b.bar(P('#8f97b0', 'panel'), [0, y, -6.6], [0, y, 4.6], 0.03);
    });

    const slab = tex(bin, 1024, 1024, (g, w, h) => {
      const q = rng(8); g.fillStyle = '#5a6070'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) { const s = w / 6, v = 72 + q() * 26; g.fillStyle = `rgb(${v},${v + 5},${v + 17})`; g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6); }
      for (let i = 0; i < 5000; i++) { g.fillStyle = q() < 0.5 ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.1)'; g.fillRect(q() * w, q() * h, 1 + q() * 3, 1 + q() * 3); }
      g.strokeStyle = '#1c202b'; g.lineWidth = 6; for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(i * w / 6, 0); g.lineTo(i * w / 6, h); g.moveTo(0, i * h / 6); g.lineTo(w, i * h / 6); g.stroke(); }
      // Tar seams, patches, and a painted landing mark, half worn away.
      for (let i = 0; i < 9; i++) { let x = q() * w, y = q() * h; g.strokeStyle = 'rgba(20,22,32,.7)'; g.lineWidth = 5; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 9; j++) { x += (q() - 0.5) * 90; y += (q() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
    });
    this.ground({ map: slab, tile: [9, 9], tint: '#aab4d0', gloss: 0.3, puddles: 0.65, rough: 0.09, sheen: '#33406f', zFar: -7.3, mirrors: [
      { p: [7.5, 4.4, -14.4], c: '#ff4f9a', r: 2.2, k: 1.3 }, { p: [4.8, 2.45, -4.7], c: '#ffb468', r: 0.35, k: 3 }, { p: [-13, 26, -88], c: '#8f9af0', r: 8, k: 0.6 },
      { p: [2, 5, -14.4], c: '#40e8ea', r: 1.4, k: 0.6 }, { p: [16, 20, -86], c: '#ff9a5c', r: 8, k: 0.35 }, { p: [-34, 14, -60], c: '#6fa8ff', r: 7, k: 0.35 },
    ] }, bake);
    this.rain = this.drift({ n: 1300, c: '#a8c0f0', k: 1, box: [-13, 0, -7, 13, 12, 4.5], v: [-2.2, -15, 0], swirl: 0, size: 0, rain: 0.55 });

    this.foreground([...along([
      { cell: 0, y: -1.05, w: 0.9, h: 2.2, rate: 1.6 }, { cell: 2, y: -1.05, w: 0.75, h: 2.1, rate: 1.6 },
    ], 1.9), ...along([{ cell: 1, y: -1.12, w: 1.5, h: 0.44, rate: 1.9, edge: 'low' }], 3.1), { cell: 3, x: -1.7, y: 0.3, w: 1.3, h: 0.85, rate: 1.4, edge: 'top', sway: 1 }, { cell: 3, x: 1.9, y: 0.3, w: 1.3, h: 0.85, rate: 1.4, edge: 'top', sway: 1, flip: true }], '#6a86d8', FORE);
  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, P2 = this.parts, storm = step01(0.6, 2, mood.heat), gust = 0.7 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1);
    // Weather.
    this.rain.amount = 0.22 + 0.78 * step01(0.2, 1.8, mood.heat);
    this.rain.v.set(-2.2 - 9 * storm * gust, -15 - 5 * storm, 0);
    this.u.uPulse.value = Math.sin(t * 23) * Math.sin(t * 5.1) > -0.3 ? 1 : 0.35;

    this.dark = Math.max(0, this.dark - dt * 0.45); this.power.value = 0.34 * (1 - 0.3 * storm) * (this.dark > 0 ? (Math.random() < 1.2 - this.dark ? 1 - this.dark * 0.6 : 0.05) : 1);
    // The train: at its own times, both ways. It rattles the roof a little, and throws sparks off the rail.
    const half = CARS * CAR / 2;
    if ((this.trainGo -= dt) <= 0 && this.train < -150) { this.trainDir = Math.random() < 0.5 ? 1 : -1; this.train = -(half + 48); this.trainGo = 999; }
    if (this.train > -150) {
      this.train += dt * 25; const x = this.train * this.trainDir;
      P2.set(TRAIN, x, RAIL_Y + 0.05 * Math.sin(t * 31) * 0.4, RAIL_Z);
      if (Math.abs(this.train) < half + 8) this.rumble = Math.max(this.rumble, 0.13);
      if (dim > 0.4 && Math.random() < dt * 5) glow.emit(FAR_SPARK, x + between(-half, half), RAIL_Y, RAIL_Z + 1.4, 5, this.hot, this.trainDir > 0 ? 2.4 : 0.7, 0.4);
      if (this.train > half + 52) { this.train = -200; this.trainGo = between(6, 15) - 3 * storm; P2.hide(TRAIN); }
    }

    // The airship drifts by; its light wanders over the roofs, and in the storm it comes looking for the fight.
    this.ship += dt * this.shipDir * (1.9 + storm);
    if (Math.abs(this.ship) > 40) this.shipDir = -Math.sign(this.ship);
    const sy = 12.4 + Math.sin(t * 0.31) * 0.6 - storm * 0.8, sz = -49;
    P2.set(SHIP, this.ship, sy, sz, 0, this.shipDir > 0 ? 0.16 : Math.PI - 0.16, Math.sin(t * 0.4) * 0.03 + storm * 0.03 * Math.sin(t * 1.3));
    this.hunt += ((Math.sin(t * 0.21 + 2) > 0.25 - 0.8 * storm || mood.crown > 0.3 ? 1 : 0) - this.hunt) * Math.min(1, dt * 0.8);
    const hx = (f.heroX[0] + f.heroX[1]) / 2, sweep = Math.sin(t * 0.47) * 8.5;
    this.aim += ((mood.crown > 0.3 ? mood.crownX : sweep * (1 - 0.6 * storm) + hx * 0.6 * storm) - this.aim) * Math.min(1, dt * 1.6); this.aimZ = -1.6 + 1.6 * Math.sin(t * 0.33);
    const bx = this.ship + 2.6 * this.shipDir * 0.98, by = sy - 2.6, on = this.hunt, tx = this.aim * on + (1 - on) * (this.ship * 0.7), ty = (1 - on) * 6, tz = this.aimZ * on - 27 * (1 - on);
    this.beams.add(bx, by, sz + 1, 0.35, tx, ty, tz, 1.9 + 0.6 * (1 - on), this.beamC, 0.5 * dim + 0.12, 0.55);
    glow.put(CELL.flare, bx, by, sz + 1.2, 9, 5, 0, this.beamC, 0.8 * (0.4 + 0.6 * dim), 2);
    this.u.uBeam.value.set(this.aim, this.aimZ, 2.3, on * 1.5);
    this.gain = on * 0.45 * Math.max(0, 1 - Math.min(Math.abs(f.heroX[0] - this.aim), Math.abs(f.heroX[1] - this.aim)) / 2.4);
    for (const s of SIDES) if (Math.sin(t * 5 + s) > 0.5) glow.put(CELL.dot, this.ship + s * 6.7, sy, sz + 0.5, 1.8, 1.8, 0, s > 0 ? this.red : this.white, 0.9 * dim, 2);

    // Far searchlights, crossing the clouds.
    for (let i = 0; i < 3; i++) { const a = Math.sin(t * (0.16 + i * 0.05) + i * 2.1) * 0.5 + (i - 1) * -0.15, x = -46 + i * 40; this.beams.add(x, 2, -118, 0.7, x + Math.sin(a) * 95, 80, -118, 7, this.beamC, 0.3 * dim, 1.2); }
    // Aircraft lights.
    const pl = this.plane; pl.t -= dt;
    if (pl.t < 0) { if (!pl.v) { pl.v = Math.random() < 0.5 ? 9 : -9; pl.x = -Math.sign(pl.v) * 95; pl.y = between(24, 34); } pl.x += pl.v * dt; const b = Math.sin(t * 7) > 0.6 ? 1 : 0.15; glow.put(CELL.dot, pl.x, pl.y, -160, 2.4, 2.4, 0, this.white, 0.9 * dim, 2); glow.put(CELL.dot, pl.x - 2.6, pl.y, -160, 3, 3, 0, this.red, b * dim, 3); if (Math.abs(pl.x) > 100) { pl.v = 0; pl.t = between(5, 14); } }

    // Vents breathe; one of them now and then lets go.
    if (!this.low || Math.random() < 0.5) for (const x of VENTS) soft.emit(STEAM, x, 0.85, -4.9, times(3 + 2 * storm, dt), this.steamC, 1.57 + storm);
    this.vent.t -= dt; if (this.vent.t < 0) { soft.emit(JET, VENTS[this.vent.i], 0.85, -4.9, times(40, dt), this.steamC, 1.57); if (this.vent.t < -0.9) { this.vent.t = between(2.5, 7); this.vent.i = Math.floor(Math.random() * VENTS.length); } }

    // Things that turn and swing.
    P2.set(DISH, 10.2, 3.2, -6.6, 0, Math.sin(t * 0.4) * 1.2 + t * 0.1, 0); P2.set(FAN0, -3.2, 1.06, -6.2, 0, t * 9, 0, 0.8); P2.set(FAN1, 8.6, 1.42, -5.7, 0, t * 7, 0, 1.1);
    this.swingV += (-this.swing * 22 - this.swingV * 1.1 - storm * gust * 7 + Math.sin(t * 1.3) * 0.6) * dt; this.swing += this.swingV * dt;
    P2.set(SIGN, 4.8, 3.18, -4.45, this.swing * 0.3, 0, Math.max(-1.2, Math.min(1.2, this.swing)));
    glow.put(CELL.dot, 4.8, 2.4, -4.6, 1.9, 1.5, 0, this.neon, 0.25 * dim);

    // Hologram: pictures change every seven seconds; the arts and the knockout take it over.
    const h = this.holo.value; h.x = (t / 7) % 4; h.y = 1; if (mood.crown > 0.2) h.set(4 + mood.crownWho * 0.99, 1, 0, 0); if (mood.koAge < 0.5) h.y = Math.random() < 0.5 ? 0.1 : 1;
    glow.put(CELL.dot, 7.5, 4.6, -14.8, 15, 10, 0, this.neon, 0.2 * dim);

    this.storm(f, storm);
  }

  private storm(f: ArenaFrame, storm: number) {
    const b = this.bolt, { glow, dim, dt, time: t } = f;
    if ((b.next -= dt) <= 0) this.strike(Math.random() < 0.15 + 0.35 * storm ? 0.25 : 1, storm);
    if (b.t > 0) {
      b.t -= dt; const on = b.t > 0.34 || (b.t < 0.24 && b.t > 0.12) ? 1 : 0.2, d = 0.35 + 0.65 * dim;
      if (b.far < 0.5) { glow.put(CELL.bolt, -13, 56, -89, 26, 36, 0, this.boltC, on * d, 7); glow.put(CELL.bolt, -10, 54, -89.5, 34, 42, 0.5, this.boltC, on * d * 0.5, 4); glow.put(CELL.flare, -13, 38.4, -88, 46, 26, 0, this.boltC, on * d, 4); }
      else glow.put(CELL.bolt, b.x, 48, -150, 50, 80, b.r, this.boltC, on * d, 5);
    }
    if (b.thunder > 0 && (b.thunder -= dt) <= 0) this.rumble = Math.max(this.rumble, b.power);
    const fl = this.flash * this.flash * (0.65 + 0.35 * Math.sin(t * 60)) * 0.3;
    this.u.uFlash.value.setRGB(fl * 0.8, fl * 0.92, fl * 1.25); this.gain += this.flash * this.flash * 0.9;
  }
  /** Lightning: `far` 1 = somewhere over the city, below 0.5 = into the Spire. Thunder follows at its own distance. */
  private strike(far: number, storm: number) {
    const b = this.bolt; b.far = far; b.t = 0.5; b.x = between(-62, 62); b.r = between(-0.25, 0.25); b.next = between(6, 13) * (1 - 0.68 * storm); this.flash = far < 0.5 ? 1.25 : 1; b.thunder = far < 0.5 ? 0.35 : between(0.7, 1.5); b.power = far < 0.5 ? 0.5 : 0.24 + 0.12 * storm;
  }

  cue(c: Cue, _x: number, f: ArenaFrame) {
    if (c === 'ko') { this.strike(0.1, 1); this.bolt.power = 0.6; this.dark = 1.5; for (let i = 0; i < 3; i++) f.glow.emit(FAR_SPARK, -13, 37, -88, 14, this.boltC, -1.57, 1.6); }
    if (c === 'crown') this.strike(1, 1);
    if (c === 'round' && this.train < -150) this.trainGo = 0.02;
  }
  shake(x: number, s: number, f: ArenaFrame) { super.shake(x, s, f); this.swingV += (x < 4.8 ? 1 : -1) * s * 5; }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.swingV += side * 9; f.glow.emit(GLASS, side * (WALL - 0.2), Math.max(1, y), 0, this.low ? 5 : 12, this.boltC, side < 0 ? 0.8 : 2.3); f.glow.emit(BURST, 4.8, 2.5, -4.7, side > 0 ? 14 : 0, this.lampC, -1.57, 0.6); }
  play(i: number) { if (i === 0) { this.train = -200; this.trainGo = 0; } else if (i === 1) { this.ship = 2; this.hunt = 1; } else if (i === 2) this.strike(1, 0); else if (i === 3) this.strike(0.1, 1); else if (i === 4) this.plane.t = 0; }
}
const VENTS = [-5.4, 2.2, 6.9];

/** Four original pictures, a hero's mark while their Crown Art lasts, and the flaws of a cheap projector. */
const HOLO = /* glsl */ `
  float t = uTime, n = floor(uShow.x), k = fract(uShow.x), cut = smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.95, k);
  float line = floor(q.y * 45.0), slip = (hash1(line + floor(t * 13.0)) - 0.5) * (0.02 + 0.5 * (1.0 - cut)); q.x += slip * step(0.94 - 0.8 * (1.0 - cut), hash1(line * 1.7 + floor(t * 9.0)));
  vec3 A = vec3(1.0, 0.2, 0.55), B = vec3(0.15, 0.9, 1.0), G = vec3(1.0, 0.72, 0.25), c = vec3(0.0);
  if (n > 3.5) { float s = step(0.5, k); vec2 p = q * (0.55 - 0.05 * sin(t * 9.0)); float m = texture2D(uMarks, vec2((clamp(p.x * 0.78 + 0.5, 0.0, 1.0) + s) * 0.25, clamp(p.y * 0.78 + 0.5, 0.0, 1.0))).a; c = uCrown.rgb * 1.6 * m + uCrown.rgb * ring(fract(length(q) * 1.2 - t * 1.4) - 0.5, 0.12) * 0.7; cut = 1.0; }
  else if (n < 0.5) { // a sun breaking up into rings over folded hills
    vec2 p = q - vec2(0.0, -0.35); float d = length(p); for (int i = 0; i < 6; i++) { float r = fract(float(i) / 6.0 + t * 0.06); c += mix(G, A, r) * ring(d - r * 2.2, 0.02 + r * 0.05) * (1.0 - r) * step(0.0, p.y); }
    c += G * fill(d - 0.3) * step(0.0, p.y); for (int i = 0; i < 3; i++) { float f = float(i), h = -0.45 - f * 0.17 + 0.22 * abs(fract(q.x * (0.5 + f * 0.23) + f * 0.37 + t * 0.03 * (f + 1.0)) - 0.5) * 2.0; c = mix(c, mix(B, A, f * 0.4) * (0.35 + 0.65 * smoothstep(0.05, 0.0, abs(q.y - h))), step(q.y, h) * 0.85); }
  } else if (n < 1.5) { // a ribbon that never ends
    for (int i = 0; i < 5; i++) { float f = float(i), y = 0.5 * sin(q.x * 1.6 + t * 1.3 + f * 0.35) * cos(q.x * 0.7 - t * 0.6 + f * 0.2), w = 0.05 + 0.05 * cos(q.x * 1.6 + t * 1.3 + f * 0.35); c += mix(B, A, f / 4.0) * smoothstep(w, w * 0.2, abs(q.y - y - (f - 2.0) * 0.1)) * 0.8; }
  } else if (n < 2.5) { // the crown, turning, coming apart and closing again
    float a = t * 1.1, sx = cos(a), gap = 0.12 + 0.1 * sin(t * 2.0); vec2 p = vec2(q.x / (abs(sx) * 0.9 + 0.12), q.y); p.x -= sign(p.x) * gap * 0.6; vec2 e = p * 0.42; float m = texture2D(uMarks, vec2((clamp(e.x + 0.5, 0.0, 1.0) + 2.0) * 0.25, clamp(e.y + 0.5, 0.0, 1.0))).a * step(abs(e.x), 0.49) * step(abs(e.y), 0.49);
    c = G * m * (0.6 + 0.6 * smoothstep(0.2, 0.0, abs(fract(p.x * 0.3 - t * 0.4) - 0.5))); c += A * ring(ngon(q, 6.0, 0.86), 0.02) * 0.7; for (int i = 0; i < 5; i++) c += B * smoothstep(0.03, 0.0, length(q - 0.95 * vec2(cos(t + float(i) * 1.2566) * 1.5, sin(t + float(i) * 1.2566) * 0.86)));
  } else { // shapes within shapes
    float s = 0.0; for (int i = 0; i < 6; i++) { float r = fract(float(i) / 6.0 + t * 0.09); vec2 p = turn(r * 2.6 + t * 0.2) * q; c += mix(A, B, fract(r * 2.0 + 0.2)) * ring(ngon(p, 4.0, r * 1.7), 0.03) * sin(r * 3.14); } c += G * fill(ngon(turn(-t * 0.8) * q, 3.0, 0.14)); }
  vec2 e = abs(q) - vec2(vAsp - 0.03, 0.97); float edge = smoothstep(0.03, 0.0, abs(max(e.x, e.y))), inside = step(max(e.x, e.y), 0.0);
  c = c * inside + (n > 3.5 ? uCrown.rgb : B) * edge * 0.6 + vec3(0.05, 0.1, 0.17) * inside * 0.7;
  c *= 0.72 + 0.28 * sin(q.y * 150.0 + t * 7.0); c *= 0.9 + 0.1 * sin(t * 41.0) * sin(t * 3.7);
  return c * 1.9 * uShow.y * (0.3 + 0.7 * cut);`;

/** Dark shapes near the lens: a lamp mast, railing, pipes with a valve, cables with a drip loop. Each is drawn in −1…1. */
function FORE(g: CanvasRenderingContext2D, cell: number) {
  const dark = '#000', lit = '#b0b0b0'; g.fillStyle = dark; g.strokeStyle = dark; g.lineCap = 'round';
  const bar = (x0: number, y0: number, x1: number, y1: number, w: number) => { g.strokeStyle = dark; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = lit; g.lineWidth = w * 0.14; const n = w * 0.36 / Math.max(0.01, Math.hypot(x1 - x0, y1 - y0)); g.beginPath(); g.moveTo(x0 + (y1 - y0) * n, y0 - (x1 - x0) * n); g.lineTo(x1 + (y1 - y0) * n, y1 - (x1 - x0) * n); g.stroke(); };
  switch (cell) {
    case 0: bar(-0.3, 1.1, -0.3, -0.72, 0.2); bar(-0.3, -0.72, 0.45, -0.8, 0.14); g.fillStyle = dark; g.beginPath(); g.moveTo(0.2, -0.86); g.lineTo(0.82, -0.8); g.lineTo(0.72, -0.6); g.lineTo(0.24, -0.66); g.fill(); g.fillStyle = '#fff'; g.fillRect(0.3, -0.655, 0.38, 0.045); bar(-0.62, 1.1, -0.62, 0.1, 0.12); bar(-0.62, 0.1, -0.3, -0.06, 0.1); g.fillStyle = dark; g.fillRect(-0.52, 0.15, 0.42, 0.42); g.fillStyle = lit; g.fillRect(-0.5, 0.17, 0.38, 0.03); break;
    case 1: for (const x of [-0.8, 0, 0.8]) bar(x, 1.1, x, -0.5, 0.13); bar(-1, -0.5, 1, -0.5, 0.17); bar(-1, 0.15, 1, 0.15, 0.1); break;
    case 2: bar(0.2, 1.1, 0.2, -1, 0.34); bar(-0.32, 1.1, -0.32, -0.25, 0.2); bar(-0.32, -0.25, 0.2, -0.42, 0.18); for (const y of [-0.6, 0.35]) { g.fillStyle = dark; g.fillRect(-0.04, y, 0.48, 0.12); g.fillStyle = lit; g.fillRect(-0.04, y, 0.48, 0.02); } g.strokeStyle = dark; g.lineWidth = 0.09; g.beginPath(); g.ellipse(-0.5, 0.35, 0.2, 0.26, 0, 0, 7); g.stroke(); bar(-0.7, 0.35, -0.3, 0.35, 0.06); break;
    case 3: for (let i = 0; i < 4; i++) { g.strokeStyle = dark; g.lineWidth = 0.07 - i * 0.008; g.beginPath(); g.moveTo(-1, -0.95 + i * 0.12); g.bezierCurveTo(-0.4, 0.1 + i * 0.22, 0.2, 0.2 + i * 0.12, 1, -1.05); g.stroke(); } g.fillStyle = dark; g.beginPath(); g.ellipse(-0.1, 0.32, 0.09, 0.2, 0.2, 0, 7); g.fill(); g.fillStyle = lit; g.fillRect(-0.15, 0.2, 0.025, 0.18); break;
    default: break;
  }
}
