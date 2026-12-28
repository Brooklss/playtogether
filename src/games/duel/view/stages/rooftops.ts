/**
 * Halden Rooftops: a wet flat roof at night, forty metres up. Behind the
 * parapet: the roofs next door with a floodlit hoarding, the elevated line,
 * then rows of towers around the Spire, a patrol airship between them, and
 * low cloud lit from below by the city.
 *   calm    drizzle; trains and the airship go about their business
 *   tense   the wind gets up, the airship's searchlight finds the roof
 *   climax  a thunderstorm, and the power starts to fail
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, City, FACE, haze, markStrip, panels, wordAt, words, type Beacon } from '../scenery';
import { CELL, rng } from '../sprites';
import { SetKit, sky, type Bake, type Lamp } from '../stagekit';
import { letters } from './docksparts';
import { Base, BURST, C, FAR_SPARK, GLASS, JET, P, Parts, SIDES, STEAM, WALL, between, finish, step01, times } from './base';

const TRAIN = 0, SHIP = 1, DISH = 2, FAN0 = 3, FAN1 = 4, SIGN = 5, PARTS = 6;
const RAIL_Z = -24, RAIL_Y = 3.7, CAR = 9.4, CARS = 5;

export class Rooftops extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.95, -0.95, -0.45), keyColor: '#dce8fa', keyIntensity: 5.2,
    sky: '#8fa0b8', ground: '#4a4238', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(-0.85, -0.45, 0.7), rimColor: '#ffb06a', rimIntensity: 9,
    edge: '#cfd8e6', edgeStrength: 0.05, background: '#07090d',
    place: 'rooftop_night', grade: { turn: 0.06, sat: 0.3, sky: '#a8bce0', ground: '#2a2724', contrast: 1.25, max: 40 }, envK: 0.13,
    finish: finish({ warmth: -0.02, bloom: 0.22, shadows: [-0.014, 0.002, 0.026], highlights: [0.012, -0.004, 0.006] }), shaft: { p: [-5.2, 5.7, -6.7], c: '#cfe0ff', k: 0.8 }, exposure: 1.3, pool: 0.75, dust: '#6f7378', spark: '#ffe0b0',
    intro: { from: [-9, 7.2, 9], at: [8, 7, -40] },
  };
  private parts = new Parts(PARTS);
  private lampC = C('#ffb468'); private beamC = C('#d6e2f4'); private steamC = C('#6a727c'); private boltC = C('#dfe6ff'); private hot = C('#ffd9a0'); private red = C('#ff4030'); private white = C('#ffffff');
  private rain: ReturnType<Base['drift']>; private splash: ReturnType<Base['drift']>;
  private train = -200; private trainDir = 1; private trainGo = 3;
  private ship = -34; private shipDir = 1; private aim = 0; private aimZ = 0; private hunt = 0;
  private bolt = { next: 4, t: 0, x: 0, r: 0, far: 1, thunder: -1, power: 0 };
  private plane = { t: 6, x: 0, y: 30, v: 0 };
  private vent = { t: 2, i: 0 };
  /** Share of lit windows: the storm puts some out, a direct strike nearly all of them. */
  private power!: THREE.IUniform<number>; private dark = 0;
  private swing = 0; private swingV = 0;
  private poster = { value: new THREE.Vector4(1, 0, 0, 0) };

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this, place = this.daylight();
    this.fog('#23272f', 11, 0.0145, '#10151c'); u.uHot.value.set('#c4d2ea');
    this.shed = { y: 5.2, z: -4.5, sparks: 4, dust: C('#5c6066'), spark: C('#ffd9a0') };
    this.put(sky(bin, u, { top: '#0a0d13', mid: '#1b212b', low: '#40372e', cloud: '#363a40', cloudK: 0.9, drift: 0.003, hot: ['#030406', '#080b10', '#1a1c20', '#1c2126'], sun: { x: 52, y: 62, c: '#8f98a8', r: 3.4 } }));

    // ---- the city, three rows deep, with the Spire
    const r = rng(4), tones = ['#23242a', '#2b2926', '#1f2329', '#332d28', '#262a2c'], tone = () => tones[Math.floor(r() * tones.length)];
    const city = new City(bin, { windows: ['#e0a868', '#d8c8a0', '#b8c8d8'], lit: 0.2, street: '#a87848', streetH: 8, key: '#5c6a80', keyX: 0.7, mirror: ['#262522', '#0c1016'], cell: 1.25 }, 7);
    // Next door: an old brick house on the left, close enough to see people in, and lower roofs on the right.
    city.tower(-14.5, -14.5, 8.6, 13.5, 9, '#4a352c', { face: FACE.brick, top: 'tank', tiers: 1, lit: 1.4, escape: true });
    city.tower(7.5, -14.6, 15, 1.9, 7, '#3a3a3a', { face: FACE.concrete, top: 'none', tiers: 1, lit: 1.0 }, -6);
    city.tower(19, -17, 8, 8.5, 9, '#3a3430', { face: FACE.deco, top: 'flat', tiers: 1 });
    const row = (z: number, step: number, lo: number, hi: number, half: number, gapX = 999, gapW = 0) => { for (let x = -half; x < half; x += step * (0.85 + r() * 0.5)) { const w = step * (0.62 + r() * 0.3); if (Math.abs(x - gapX) < gapW) continue; const h = lo + (hi - lo) * Math.pow(r(), 1.3); city.tower(x, z - r() * 6, w, h, w * 0.9, tone(), { escape: z > -40 && r() < 0.4, lit: 0.6 + r() * 0.7 }, -20); } };
    // The far town is a photograph of one: the rows of towers behind the nearest stand only where it is missing.
    const town = this.far('skyline', { z: -150, w: 536, h: 80, y: -3, k: 0.85, sat: 0.6, tint: '#c4cfe6', top: 0.5, times: 2 });
    row(-37, 8.5, 4, 15, 36, -2, 7);
    if (!town) { row(-60, 10, 7, 27, 52, -13, 5); if (!low) row(-94, 12, 10, 42, 76, -14, 10); }
    // The Spire: stepped, slender, washed with light; the storm likes it.
    city.tower(-13, -88, 13, 21, 11, '#4a4640', { face: FACE.deco, top: 'none', tiers: 1, lit: 1.7 }, -20); city.tower(-13, -88.8, 9, 28, 8.5, '#565047', { face: FACE.deco, top: 'none', tiers: 1, lit: 1.7 }, 21); city.tower(-13, -89.8, 5.4, 33, 5.4, '#5e574c', { face: FACE.glass, top: 'spire', tiers: 1, lit: 1.9 }, 28);
    if (!town) row(-140, 17, 14, 52, 104);
    this.power = (this.put(city.build(u)).material as THREE.ShaderMaterial).uniforms.uLit;

    // ---- lights that belong to places
    const points: Beacon[] = city.tips.filter((_, i) => i % 2 === 0).map((p) => ({ p, c: '#ff3b30', s: p[2] < -80 ? 2.6 : 1.3, k: 1.1, mode: BLINK.beacon }));
    points.push({ p: [-13, 38.6, -89], c: '#dfe6f0', s: 6, k: 0.5 }, { p: [4.8, 2.35, -4.7], c: '#ffb468', s: 1.8, k: 0.45 }, { p: [12.1, 2.35, -4.8], c: '#e6f0ff', s: 1.1, k: 0.5 }, { p: [-5.2, 5.75, -6.7], c: '#eef4ff', s: 2.2, k: 0.6 });
    for (let x = -60; x < 62; x += 9) points.push({ p: [x, RAIL_Y + 1.6, RAIL_Z - 1.6], c: '#ffd09a', s: 1.1, k: 0.4 });
    for (const x of [4.6, 6.5, 8.5, 10.4]) points.push({ p: [x, 2.35, -14.0], c: '#fff0d8', s: 1.0, k: 0.5 });

    // ---- the roof we stand on
    const lamps: Lamp[] = [
      { p: [4.8, 2.5, -4.6], c: '#ffac58', r: 3.0, k: 2.2, size: 0.15, haze: 0.8 }, { p: [-5.2, 5.7, -6.7], to: [-1.2, 0, 0.2], cone: 27, c: '#dce8fa', r: 6, k: 2.6, size: 0.25, haze: 0.7 },
      { p: [12.1, 2.3, -4.6], c: '#dfeaff', r: 1.7, k: 1.1, size: 0.1 }, { p: [7.5, 3.4, -12.6], c: '#fff0d8', r: 3.2, k: 1.4, haze: 0.5 }, { p: [-13, 3, -9.5], c: '#ffbe80', r: 2.6, k: 0.7 },
      // what comes out of the brick house's windows, on the tank, the parapet and the plant below it
      { p: [-10.4, 5.2, -9.2], c: '#ffb878', r: 3.4, k: 0.8, size: 1.2, haze: 0 }, { p: [-6.4, 3.0, -3.0], c: '#a8bcd8', r: 3.4, k: 0.85, size: 1.2, haze: 0 },
    ];
    const bake: Bake = { place, amb: 0.022, dir: this.look.keyDir, key: '#dfe6f0', keyK: 0.07, lamps, haze: 0.3 };
    const k = new SetKit(bin, u, this.low), brick = P('#8a6f62', 'brick'), cap = P('#77756f', 'concrete'), galv = { ...P('#8f9599', 'metal'), rough: 0.5 }, steel = P('#4c5054', 'steel'), black = P('#1c1d1f', 'steel');
    k.box(brick, 0, 0, -7.4, 44, 0.86, 0.36); k.box(cap, 0, 0.86, -7.4, 44, 0.09, 0.52); k.box({ ...P('#2a2b2c', 'rubber') }, 0, 0, -7.18, 44, 0.24, 0.06);
    // Stair house, away to the right; a caged lamp over its steel door.
    k.box(brick, 12.4, 0, -6.1, 3.4, 2.9, 2.2); k.box(cap, 12.4, 2.9, -6.1, 3.7, 0.12, 2.5); k.box(P('#5d6a5e', 'steel'), 12.1, 0.08, -4.97, 0.95, 2.05, 0.06); k.box(steel, 12.1, 0.02, -4.98, 1.12, 2.2, 0.03); k.bar(galv, [12.42, 1.0, -4.9], [12.42, 1.16, -4.9], 0.015); k.box(steel, 12.1, 2.34, -4.92, 0.24, 0.12, 0.12); k.box(P('#eaf2ff', 'plain', 4), 12.1, 2.32, -4.86, 0.16, 0.05, 0.06); k.box(P('#c8c2b0', 'plain'), 13.1, 1.35, -4.98, 0.34, 0.46, 0.02);
    // Water tower: steel legs with tie rods, a tank of staves with hoops, a sheet-metal roof.
    k.at(-8.3, 0, -5.5, 0, 0.3, 0, () => {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { k.beam(steel, [x * 1.05, 0, z * 1.05], [x * 0.92, 2.7, z * 0.92], 0.16); k.box(cap, x * 1.05, 0, z * 1.05, 0.4, 0.14, 0.4); }
      for (const y of [1.25, 2.4]) for (const s of [-1, 1]) { k.bar(steel, [-0.98, y, s * 0.98], [0.98, y, s * 0.98], 0.04); k.bar(steel, [s * 0.98, y, -0.98], [s * 0.98, y, 0.98], 0.04); }
      for (const s of [-1, 1]) for (const [a, b] of [[0.1, 1.25], [1.25, 2.4]]) { k.bar(steel, [-1.0, a, s], [0.98, b, s * 0.98], 0.014, 4); k.bar(steel, [1.0, a, s], [-0.98, b, s * 0.98], 0.014, 4); }
      for (let i = -3; i <= 3; i++) k.box(P('#5a4a3c', 'plain'), i * 0.42, 2.7, 0, 0.16, 0.14, 2.7); k.cyl({ ...P('#6b5644', 'corr'), rough: 0.9, metal: 0 }, 0, 2.84, 0, 1.34, 1.28, 2.3, 32);
      for (const y of [2.95, 3.25, 3.6, 4.05, 4.6, 5.0]) k.add(new THREE.TorusGeometry(1.345 - (y - 2.84) * 0.026, 0.016, 5, 36).rotateX(Math.PI / 2), P('#3a3836', 'rust'), 0, y, 0);
      k.cyl({ ...P('#6c6e6e', 'metal'), rough: 0.55 }, 0, 5.14, 0, 1.5, 0.08, 0.85, 28); k.bar(galv, [0.2, 0, 1.45], [0.2, 5.1, 1.42], 0.022); k.bar(galv, [0.55, 0, 1.45], [0.55, 5.1, 1.42], 0.022); for (let i = 1; i < 17; i++) k.bar(galv, [0.2, i * 0.3, 1.44], [0.55, i * 0.3, 1.44], 0.012, 4); k.bar(galv, [-0.6, 0.0, 0.2], [-0.6, 2.8, 0.2], 0.07, 10);
    });
    // Air handlers with louvred sides on rubber feet, ducts, a skylight with somebody's workshop under it.
    const ac = (x: number, z: number, s = 1) => k.at(x, 0, z, 0, 0, 0, () => { const c = P('#8d9190', 'steel'); for (const X of [-0.7, 0.7]) k.box(P('#1a1a1a', 'rubber'), X, 0, 0, 0.14, 0.14, 1.1); k.box(c, 0, 0.14, 0, 1.6, 1.05, 1.2); k.box({ ...c, c: '#7a7e7e' }, 0, 1.19, 0, 1.66, 0.04, 1.26); k.cyl(black, 0, 1.23, 0, 0.47, 0.47, 0.14, 24); k.cyl(P('#0b0b0c', 'plain'), 0, 1.32, 0, 0.43, 0.43, 0.02, 20); for (let i = 0; i < 5; i++) k.bar(black, [-0.45, 1.39, -0.4 + i * 0.2], [0.45, 1.39, -0.4 + i * 0.2], 0.008, 4); k.box(P('#101112', 'plain'), -0.2, 0.28, 0.596, 0.96, 0.78, 0.01); for (let i = 0; i < 9; i++) k.box(c, -0.2, 0.29 + i * 0.086, 0.62, 0.98, 0.012, 0.06, 0.5, 0, 0); k.box(c, 0.56, 0.5, 0.605, 0.3, 0.42, 0.02); k.bar(galv, [0.85, 0.4, 0.3], [1.5, 0.4, 0.3], 0.03, 8); k.bar(galv, [0.85, 0.3, 0.42], [1.5, 0.3, 0.42], 0.018, 6); }, s);
    ac(-3.2, -6.2, 0.8); ac(8.6, -5.7, 1.1); ac(-12.6, -5, 1.2);
    k.at(0.6, 0, -6.2, 0, 0, 0, () => { k.box(cap, 0, 0, 0, 2.6, 0.36, 1.3); for (const s of [-1, 1]) { k.box({ ...P('#e8c890', 'plain', 0.22) }, 0, 0.5, s * 0.32, 2.4, 0.02, 0.72, s * 0.42, 0, 0); } for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) k.bar(black, [i * 0.6, 0.36, s * 0.65], [i * 0.6, 0.7, 0], 0.022, 4); k.bar(black, [-1.25, 0.7, 0], [1.25, 0.7, 0], 0.03, 5); });
    // A run of square duct on sleepers with flanged joints, and a riser.
    k.box(galv, 2.5, 0.22, -6.95, 17, 0.42, 0.42); for (let x = -5.8; x <= 11; x += 1.4) k.box({ ...galv, c: '#7d8387' }, x, 0.19, -6.95, 0.05, 0.48, 0.48); for (let x = -5; x <= 11; x += 2.8) k.box(P('#4a3c30', 'plain'), x, 0, -6.9, 0.14, 0.2, 0.9); k.box(galv, 3.2, 0.6, -6.95, 0.42, 1.0, 0.42); k.box(galv, 3.2, 1.45, -6.75, 0.46, 0.42, 0.8);
    for (const x of VENTS) { k.cyl(galv, x, 0, -4.9, 0.13, 0.13, 0.62, 14); k.cyl({ ...P('#2b2c2d', 'rubber') }, x, 0, -4.9, 0.24, 0.15, 0.1, 14); k.cyl(galv, x, 0.66, -4.9, 0.24, 0.05, 0.14, 14); for (let i = 0; i < 3; i++) k.bar(galv, [x + Math.cos(i * 2.1) * 0.12, 0.6, -4.9 + Math.sin(i * 2.1) * 0.12], [x + Math.cos(i * 2.1) * 0.14, 0.68, -4.9 + Math.sin(i * 2.1) * 0.14], 0.01, 4); }
    // Aerial masts with stays; the left one carries the floodlight that lights this end of the roof.
    for (const [x, z, h] of [[-5.2, -7, 7.6], [10.2, -7.1, 9]] as const) { k.bar(galv, [x, 0.5, z], [x, h, z], 0.04, 8); for (let i = 1; i < 6; i++) k.bar(galv, [x - 0.55 + i * 0.07, h - i * 0.28, z], [x + 0.55 - i * 0.07, h - i * 0.28, z], 0.01, 4); k.bar(galv, [x, h - 1.8, z - 0.2], [x, h - 0.1, z + 0.6], 0.012, 4); for (const e of [-1, 1]) k.bar(black, [x, h * 0.75, z], [x + e * 2.4, 0.9, z], 0.006, 3); points.push({ p: [x, h + 0.05, z], c: '#ff3b30', s: 0.6, k: 1.2, mode: BLINK.beacon }); }
    k.at(-5.2, 5.75, -6.75, 0.75, -0.5, 0, () => { k.box(black, 0, -0.16, 0, 0.44, 0.32, 0.12); k.box(P('#f2f6ff', 'plain', 5), 0, -0.13, 0.064, 0.38, 0.26, 0.01); });
    k.bar(steel, [4.8, 0, -5.4], [4.8, 3.3, -5.4], 0.05, 10); k.box(steel, 4.8, 0, -5.4, 0.26, 0.03, 0.26); k.bar(steel, [4.8, 3.2, -5.4], [4.8, 3.2, -4.4], 0.03, 8); k.cyl(black, 4.8, 2.5, -4.75, 0.2, 0.05, 0.16, 16); k.cyl(P('#ffb468', 'plain', 4.5), 4.8, 2.47, -4.75, 0.07, 0.07, 0.06, 10); k.bar(black, [4.8, 2.66, -4.75], [4.8, 3.2, -4.75], 0.012, 4);
    k.cable(P('#101112', 'rubber'), [-5.2, 7.2, -7], [10.2, 8.6, -7.1], 0.8, 0.013); k.cable(P('#101112', 'rubber'), [-8.3, 5.6, -5.5], [-5.2, 6.8, -7], 0.4, 0.013); k.cable(P('#101112', 'rubber'), [-5.1, 0.02, -6.4], [4.6, 0.02, -5.6], 0, 0.016);
    // The elevated line: plate girders on lattice legs, a walkway, posts for the wire.
    const iron = P('#262826', 'steel');
    k.box(iron, 0, RAIL_Y - 0.8, RAIL_Z + 1.2, 130, 0.7, 0.1); k.box(P('#33302c', 'steel'), 0, RAIL_Y - 0.2, RAIL_Z, 130, 0.12, 2.6); k.bar(steel, [-65, RAIL_Y + 0.9, RAIL_Z + 1.5], [65, RAIL_Y + 0.9, RAIL_Z + 1.5], 0.03, 4);
    for (let x = -60; x <= 60; x += 3) { k.box(iron, x, RAIL_Y - 0.8, RAIL_Z + 1.27, 0.1, 0.7, 0.06); k.bar(steel, [x, RAIL_Y - 0.1, RAIL_Z + 1.5], [x, RAIL_Y + 0.9, RAIL_Z + 1.5], 0.025, 4); }
    for (let x = -60; x <= 60; x += 9) { for (const s of [-1, 1]) k.bar(iron, [x + s * 1.1, -8, RAIL_Z], [x + s * 0.5, RAIL_Y - 0.5, RAIL_Z], 0.16, 5); k.bar(iron, [x - 0.9, 0.4, RAIL_Z], [x + 0.7, 2.6, RAIL_Z], 0.07, 4); k.bar(iron, [x + 0.9, 0.4, RAIL_Z], [x - 0.7, 2.6, RAIL_Z], 0.07, 4); k.bar(steel, [x, RAIL_Y, RAIL_Z - 1.6], [x, RAIL_Y + 3.4, RAIL_Z - 1.6], 0.07, 5); k.bar(steel, [x, RAIL_Y + 3.2, RAIL_Z - 1.6], [x, RAIL_Y + 3.2, RAIL_Z], 0.04, 4); }
    // The hoarding: a steel frame braced from behind, a catwalk, four lamps on arms.
    k.at(7.5, 1.9, -15, 0, 0, 0, () => { k.box(black, 0, 0.62, -0.1, 8.3, 4.1, 0.12); for (const s of [-3.6, -1.2, 1.2, 3.6]) { k.beam(steel, [s, 0, 0], [s, 4.7, -0.25], 0.18); k.bar(steel, [s, 0, -2], [s, 3.6, -0.3], 0.06, 5); } k.box(P('#55595a', 'plate'), 0, 0.38, 0.55, 8.6, 0.04, 0.7); k.bar(steel, [-4.3, 1.35, 0.9], [4.3, 1.35, 0.9], 0.02, 4); for (let i = 0; i <= 8; i++) k.bar(steel, [-4.3 + i * 1.075, 0.4, 0.9], [-4.3 + i * 1.075, 1.35, 0.9], 0.016, 4); for (const x of [-2.9, -1, 1, 2.9]) { k.bar(black, [x, 0.4, 0.8], [x, 0.44, 1.2], 0.02, 4); k.box(black, x, 0.36, 1.15, 0.3, 0.12, 0.16, -0.7); } });
    this.put(k.build(bake));

    // ---- real things left on the roof (scanned, see scans.ts)
    const H = Math.PI / 2;
    this.dress([
      { n: 'exterior_aircon_unit', p: [-3.4, 0.32, -5.5], ry: 0.08 }, { n: 'exterior_aircon_unit', p: [-1.3, 0.32, -5.62], ry: -0.05 },
      { n: 'metal_trash_can', p: [8.1, 0, -4.3], ry: 0.4 }, { n: 'cardboard_box_01', p: [10.4, 0, -4.2], ry: 0.3, s: 1.5 }, { n: 'cardboard_box_01', p: [11.0, 0, -3.9], ry: -0.7, s: 1.5 }, { n: 'cardboard_box_01', p: [10.55, 0.5, -4.15], ry: 0.9, s: 1.3 },
      { n: 'old_tyre', p: [-7.6, 0.09, -4.5], rx: H }, { n: 'old_tyre', p: [-7.5, 0.25, -4.55], rx: H, ry: 0.6 }, { n: 'old_tyre', p: [-6.7, 0.3, -5.6], rz: 0.25 },
      { n: 'barrel_03', p: [-9.2, 0, -5.3] }, { n: 'barrel_03', p: [-8.5, 0, -5.8], ry: 1.2 }, { n: 'old_military_crate', p: [5.4, 0, -5.3], ry: 0.2 }, { n: 'old_military_crate', p: [5.5, 0.3, -5.35], ry: -0.15, s: 0.9 },
    ], { k: 0.9, env: 1.0 });

    // ---- everything that moves
    const m = new SetKit(bin, u, this.low);
    m.now = TRAIN;
    for (let i = 0; i < CARS; i++) {
      const x = (i - (CARS - 1) / 2) * CAR, body = { ...P('#8c9092', 'metal'), rough: 0.42 };
      m.box(body, x, 0.15, 0, CAR - 0.5, 1.95, 2); m.box(P('#7a2a22', 'steel'), x, 0.52, 1.01, CAR - 0.5, 0.16, 0.02); m.box(P('#5a5d5e', 'steel'), x, 2.1, 0, CAR - 1.2, 0.18, 1.5); m.box(black, x, 2.28, 0, 1.8, 0.2, 1.2);
      for (let j = 0; j < 7; j++) { const X = x + (j - 3) * 1.2, door = j === 2 || j === 5; m.box(P(door ? '#cfc8b0' : '#e6dfc6', 'plain', door ? 0.55 : 0.95), X, door ? 0.35 : 0.98, 1.02, door ? 0.5 : 0.95, door ? 1.5 : 0.72, 0.02); if (!door) for (let q = 0; q < 2; q++) if (r() < 0.6) { const px = X + (q - 0.5) * 0.45; m.box(P('#1a1718', 'plain'), px, 0.98, 1.035, 0.24, 0.26 + r() * 0.12, 0.01); m.cyl(P('#1a1718', 'plain'), px, 1.26 + r() * 0.08, 1.035, 0.075, 0.075, 0.17, 7); } }
      for (const s of [-1, 1]) m.box(black, x + s * 3.1, -0.05, 0.5, 1.6, 0.25, 1);
    }
    for (const s of [-1, 1]) m.box(P('#fff2d8', 'plain', 4), s * (CARS * CAR / 2 - 0.22), 0.55, 0.6, 0.06, 0.16, 0.22);
    m.now = SHIP;
    const skin = { ...P('#777b7e', 'plain'), rough: 0.55 };
    m.add(new THREE.SphereGeometry(1, 36, 20), skin, 0, 0, 0, 0, 0, 0, 6.8, 1.75, 1.75);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; m.add(new THREE.TorusGeometry(1, 0.004, 3, 30, Math.PI), P('#4d5052', 'plain'), 0, 0, 0, a, 0, 0, 6.82, 1.77, 1.77); }
    for (const a of [0.785, 2.356, 3.927, 5.498]) m.at(-5.6, 0, 0, a, 0, 0, () => m.box(skin, -0.2, 0.7, 0, 1.6, 1.25, 0.07, 0, 0, 0.3));
    m.box(P('#44484a', 'steel'), 0.8, -2.25, 0, 2.6, 0.55, 0.8); for (let i = 0; i < 4; i++) m.box(P('#e8c890', 'plain', 1.1), 0.1 + i * 0.5, -2.02, 0.41, 0.32, 0.18, 0.02); m.cyl(P('#e6eeff', 'plain', 5), 2.4, -2.42, 0, 0.2, 0.26, 0.2, 12);
    for (const s of [-1, 1]) m.cyl(P('#44484a', 'steel'), -1.6, -1.8, s * 1.4, 0.24, 0.2, 0.9, 12, 0, 0, Math.PI / 2);
    m.now = DISH; m.add(new THREE.SphereGeometry(1, 20, 7, 0, 6.2832, 0, 0.9), P('#8e9292', 'steel'), 0, 0, 0, -1.9, 0, 0, 0.8, 0.64, 0.8); m.bar(galv, [0, 0, 0], [0, 0.35, 0.75], 0.02, 5); m.bar(galv, [0, -1.1, -0.1], [0, 0, -0.1], 0.05, 8);
    for (const i of [FAN0, FAN1]) { m.now = i; for (let j = 0; j < 4; j++) m.box(P('#2a2b2c', 'plain'), 0.2, 0, 0, 0.34, 0.012, 0.16, 0.5, j * 1.571, 0); }
    // An enamel sign on two hooks: it swings in the wind and when somebody is thrown about.
    m.now = SIGN; m.bar(black, [-0.35, 0, 0], [-0.35, -0.3, 0], 0.008, 4); m.bar(black, [0.35, 0, 0], [0.35, -0.3, 0], 0.008, 4); m.box({ ...P('#a83226', 'steel'), rough: 0.35 }, 0, -0.95, 0, 0.98, 0.64, 0.03); const enamel = P('#d8d2c2', 'plain'); letters(m, enamel, 'DANGER', 0, -0.52, 0.017, 0.165); letters(m, enamel, 'KEEP OUT', 0, -0.77, 0.017, 0.125); for (const x of [-0.45, 0.45]) for (const y of [-0.37, -0.89]) m.cyl(black, x, y, 0.016, 0.012, 0.012, 0.008, 6, Math.PI / 2);
    this.put(m.build({ ...bake, occ: undefined, lamps: [], free: true, amb: 0.2, key: '#aab6c8', keyK: 0.3 }, undefined, this.parts.m));
    this.parts.hide(TRAIN);

    // ---- the hoarding's poster, lit from below by its lamps
    const w = words(bin, ['CROWN CIRCUIT', 'SATURDAY NIGHT', 'HALDEN HALL', 'DOORS AT SEVEN']);
    this.put(panels(bin, u, [{ p: [7.5, 4.58, -14.95], w: 8, h: 3.9, mode: 0, seed: 0 }], POSTER, { uMarks: { value: markStrip(bin, cast.marks) }, uWords: { value: w.map }, uAt: { value: w.at }, uShow: this.poster }, false, `uniform sampler2D uMarks, uWords; uniform float uAt[4], uMain; uniform vec4 uShow; ${wordAt(4)}`));
    if (!low) this.put(haze(bin, u, [
      { y: 0.5, z: -120, w: 260, h: 26, c: '#2a2826', a: 0.75, v: 0.002 }, { y: 0.3, z: -72, w: 150, h: 13, c: '#23242a', a: 0.6, v: 0.004 }, { y: 0.3, z: -33, w: 90, h: 5.5, c: '#1a1e24', a: 0.5, v: 0.008 },
    ]));
    this.lights(points);

    // Both ends: the brick parapet with a safety rail bolted on.
    this.barriers(bake, (b) => {
      b.box(brick, 0, 0, -1, 0.36, 0.86, 12); b.box(cap, 0, 0.86, -1, 0.52, 0.09, 12.1);
      for (let i = 0; i < 6; i++) { b.bar(galv, [0, 0.9, -6 + i * 2], [0, 1.75, -6 + i * 2], 0.028, 8); b.box(galv, 0, 0.95, -6 + i * 2, 0.14, 0.02, 0.14); }
      for (const y of [1.35, 1.75]) b.bar(galv, [0, y, -6.6], [0, y, 4.6], 0.026, 8);
    });

    this.ground({ litter: { seed: 37, n: 1700, clump: 0.45, edges: 0.75, area: [-13, 13, -7.1, 3.0], bits: [{ surf: 'concrete_floor_worn_001', tint: '#77787a', size: [0.008, 0.035], flat: 0.3, share: 9 }, { surf: 'worn_asphalt', tint: '#3c3d40', size: [0.02, 0.1], flat: 0.75, share: 3 }, { surf: 'rusty_metal_02', tint: '#70503c', size: [0.015, 0.07], flat: 0.9, share: 2 }, { surf: 'metal_plate', tint: '#8c9092', size: [0.012, 0.05], flat: 0.1, long: 4, share: 1 }] }, surf: 'worn_asphalt', size: 2.4, tint: '#454648', rough: 0.9, sheen: 0.8, wet: 0.6, puddles: 0.8, joints: [1.0, 7.0, 0.012, 0.35], zFar: -7.3, open: true, mirrors: [
      { p: [4.8, 2.45, -4.7], c: '#ffb468', r: 0.12, k: 420 }, { p: [-5.2, 5.75, -6.7], c: '#e8f0ff', r: 0.2, k: 260 }, { p: [7.5, 4.4, -14.4], c: '#d8ccb0', r: 1.9, k: 1.3 }, { p: [12.1, 2.35, -4.8], c: '#e6f0ff', r: 0.1, k: 260 }, { p: [-13, 26, -88], c: '#c8b898', r: 6, k: 0.16 }, { p: [16, 20, -86], c: '#d8a878', r: 7, k: 0.1 },
    ] }, bake);
    this.rain = this.drift({ n: 1500, c: '#9fb0c4', k: 0.3, box: [-12, 0, -7, 12, 11, 5], v: [-1.6, -15, 0], swirl: 0, size: 0, rain: 0.62 });
    this.splash = this.drift({ n: 420, c: '#aebccc', k: 0.7, box: [-9, 0, -6, 9, 0.09, 3], v: [0, 0.5, 0], swirl: 0, size: 0.022 });
  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, P2 = this.parts, storm = step01(0.6, 2, mood.heat), gust = 0.7 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1);
    // Weather.
    this.rain.amount = 0.35 + 0.65 * step01(0.2, 1.8, mood.heat); this.splash.amount = this.rain.amount;
    this.rain.v.set(-2.2 - 9 * storm * gust, -15 - 5 * storm, 0);
    this.u.uPulse.value = Math.sin(t * 23) * Math.sin(t * 5.1) > -0.3 ? 1 : 0.35;
    // In the storm the supply sags: the lamps on the roof dip now and then, never for long.
    const sag = storm * Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 2.3) - 0.55) * 2; this.u.uMain.value += (1 - 0.5 * sag - 0.6 * Math.min(1, this.dark) - this.u.uMain.value) * Math.min(1, dt * 18); this.key = 0.55 + 0.45 * this.u.uMain.value;

    this.dark = Math.max(0, this.dark - dt * 0.45); this.power.value = 0.2 * (1 - 0.3 * storm) * (this.dark > 0 ? (Math.random() < 1.2 - this.dark ? 1 - this.dark * 0.6 : 0.05) : 1);
    // The train: at its own times, both ways. It rattles the roof a little, and throws sparks off the rail.
    const half = CARS * CAR / 2;
    if ((this.trainGo -= dt) <= 0 && this.train < -150) { this.trainDir = Math.random() < 0.5 ? 1 : -1; this.train = -(half + 48); this.trainGo = 999; }
    if (this.train > -150) {
      this.train += dt * 25; const x = this.train * this.trainDir;
      P2.set(TRAIN, x, RAIL_Y + 0.05 * Math.sin(t * 31) * 0.4, RAIL_Z);
      if (Math.abs(this.train) < half + 8) this.rumble = Math.max(this.rumble, 0.13);
      if (dim > 0.4 && Math.random() < dt * 5) glow.emit(FAR_SPARK, x + between(-half, half), RAIL_Y, RAIL_Z + 1.4, 4, this.hot, this.trainDir > 0 ? 2.4 : 0.7, 0.25);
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
    this.beams.add(bx, by, sz + 1, 0.35, tx, ty, tz, 1.9 + 0.6 * (1 - on), this.beamC, 0.16 * dim + 0.05, 0.7);
    glow.put(CELL.dot, bx, by, sz + 1.2, 3.2, 3.2, 0, this.beamC, 0.7 * (0.4 + 0.6 * dim), 2);
    this.beams.add(-5.2, 5.7, -6.7, 0.16, -1.2, 0, 0.2, 2.2, this.beamC, 0.11 * this.u.uMain.value * dim, 1.2); this.beams.add(4.8, 2.45, -4.7, 0.06, 4.8, 0, -4.4, 1.3, this.lampC, 0.16 * this.u.uMain.value * dim, 1);
    this.u.uBeam.value.set(this.aim, this.aimZ, 2.3, on * 0.9);
    this.gain = on * 0.45 * Math.max(0, 1 - Math.min(Math.abs(f.heroX[0] - this.aim), Math.abs(f.heroX[1] - this.aim)) / 2.4);
    for (const s of SIDES) if (Math.sin(t * 5 + s) > 0.5) glow.put(CELL.dot, this.ship + s * 6.7, sy, sz + 0.5, 0.9, 0.9, 0, s > 0 ? this.red : this.white, 0.9 * dim, 2);

    // Aircraft lights.
    const pl = this.plane; pl.t -= dt;
    if (pl.t < 0) { if (!pl.v) { pl.v = Math.random() < 0.5 ? 9 : -9; pl.x = -Math.sign(pl.v) * 95; pl.y = between(24, 34); } pl.x += pl.v * dt; const b = Math.sin(t * 7) > 0.6 ? 1 : 0.15; glow.put(CELL.dot, pl.x, pl.y, -160, 1.3, 1.3, 0, this.white, 0.9 * dim, 2); glow.put(CELL.dot, pl.x - 2.6, pl.y, -160, 1.5, 1.5, 0, this.red, b * dim, 3); if (Math.abs(pl.x) > 100) { pl.v = 0; pl.t = between(5, 14); } }

    // Vents breathe; one of them now and then lets go.
    if (!this.low || Math.random() < 0.5) for (const x of VENTS) soft.emit(STEAM, x, 0.85, -4.9, times(3 + 2 * storm, dt), this.steamC, 1.57 + storm);
    this.vent.t -= dt; if (this.vent.t < 0) { soft.emit(JET, VENTS[this.vent.i], 0.85, -4.9, times(40, dt), this.steamC, 1.57); if (this.vent.t < -0.9) { this.vent.t = between(2.5, 7); this.vent.i = Math.floor(Math.random() * VENTS.length); } }

    // Things that turn and swing.
    P2.set(DISH, 10.2, 3.2, -6.6, 0, 0.5 + 0.05 * Math.sin(t * 1.4) * storm, 0); P2.set(FAN0, -3.2, 1.06, -6.2, 0, t * 9, 0, 0.8); P2.set(FAN1, 8.6, 1.42, -5.7, 0, t * 7, 0, 1.1);
    this.swingV += (-this.swing * 22 - this.swingV * 1.1 - storm * gust * 7 + Math.sin(t * 1.3) * 0.6) * dt; this.swing += this.swingV * dt;
    P2.set(SIGN, 4.8, 3.18, -4.45, this.swing * 0.3, 0, Math.max(-1.2, Math.min(1.2, this.swing)));

    // One of the poster's lamps has a bad contact.
    this.poster.value.set(this.u.uPulse.value, 0.35 + 0.65 * this.u.uMain.value, 0, 0);

    this.storm(f, storm);
    for (const s of SIDES) if (this.went[s < 0 ? 0 : 1] < 0.8) this.short(f, s, this.went[s < 0 ? 0 : 1]);
  }

  /** The wiring of the floodlights has come down on the safety rail: it spits along its whole length, and jumps to whoever hangs on it. */
  private short(f: ArenaFrame, side: number, t: number) {
    const { glow, dt, dim } = f, k = 1 - t / 0.8, x = side * (WALL - 0.12), j = Math.floor(f.time * 24) % 4;
    for (let i = 0; i < 2; i++) { const z = -2.4 + ((j + i * 2) % 4) * 1.1; glow.put(CELL.glint, x, 1.75, z, 1.5 * k + 0.4, 1.5 * k + 0.4, 0, this.boltC, 0.8 * k, 3); if (Math.random() < dt * 22 * k) glow.emit(BURST, x, 1.75, z, this.low ? 4 : 9, this.hot, side < 0 ? 0.5 : Math.PI - 0.5, 0.7); }
    // From the top rail down to the roof, a little in from the wall: through whoever stands there.
    if (t < 0.55) { glow.put(CELL.bolt, side * (WALL - 0.55), 0.95, 0.12, 1.1, 2.0, side * 0.45 + (j - 1.5) * 0.09, this.boltC, 0.35 + 0.65 * k, 5); glow.put(CELL.dot, side * (WALL - 0.6), 1.1, 0.1, 3.2, 2.8, 0, this.boltC, 0.28 * k * dim, 1.4); }
  }

  private storm(f: ArenaFrame, storm: number) {
    const b = this.bolt, { glow, dim, dt, time: t } = f;
    if ((b.next -= dt) <= 0) this.strike(Math.random() < 0.15 + 0.35 * storm ? 0.25 : 1, storm);
    if (b.t > 0) {
      b.t -= dt; const on = b.t > 0.34 || (b.t < 0.24 && b.t > 0.12) ? 1 : 0.2, d = 0.35 + 0.65 * dim;
      if (b.far < 0.5) { glow.put(CELL.bolt, -13, 56, -89, 26, 36, 0, this.boltC, on * d, 7); glow.put(CELL.bolt, -10, 54, -89.5, 34, 42, 0.5, this.boltC, on * d * 0.5, 4); glow.put(CELL.dot, -13, 38.4, -88, 30, 24, 0, this.boltC, on * d, 2); }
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
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.swingV += side * 9; f.glow.emit(GLASS, side * (WALL - 0.2), Math.max(1, y), 0, this.low ? 3 : 7, this.beamC, side < 0 ? 0.8 : 2.3); f.glow.emit(BURST, 4.8, 2.5, -4.7, side > 0 ? 14 : 0, this.lampC, -1.57, 0.6); }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    // The lamps on the roof dip once and come back (`live` brings them up again).
    this.u.uMain.value = 0.4; this.swingV += side * 7;
    for (let i = 0; i < 4; i++) f.glow.emit(BURST, side * (WALL - 0.15), 1.75, -2.6 + i * 1.1, this.low ? 6 : 14, i % 2 ? this.boltC : this.hot, side < 0 ? 0.6 : Math.PI - 0.6, 1.1);
  }
  play(i: number) { if (i === 0) { this.train = -200; this.trainGo = 0; } else if (i === 1) { this.ship = 2; this.hunt = 1; } else if (i === 2) this.strike(1, 0); else if (i === 3) this.strike(0.1, 1); else if (i === 4) this.plane.t = 0; }
}
const VENTS = [-5.4, 2.2, 6.9];

/** A printed poster: the emblem, three lines of type, paper that has been out in the rain, and pools of light from the lamps below. */
const POSTER = /* glsl */ `
  float flick = uShow.x; vec3 paper = vec3(0.52, 0.46, 0.36), ink = vec3(0.32, 0.035, 0.03), c = paper;
  vec2 e = (q - vec2(-vAsp + 1.0, 0.02)) / 0.78; if (abs(e.x) < 1.0 && abs(e.y) < 1.0) c = mix(c, ink, texture2D(uMarks, vec2((e.x * 0.5 + 0.5 + 2.0) * 0.25, e.y * 0.5 + 0.5)).a);
  float x0 = -vAsp + 2.05, H = 0.62; for (int i = 0; i < 3; i++) { float y = 0.42 - float(i) * 0.42, h = i == 0 ? 0.4 : 0.3; c = mix(c, i == 0 ? ink : vec3(0.04, 0.04, 0.045), wordAt(float(i), vec2((q.x - x0) / (8.0 * h), (q.y - y) / h + 0.5))); }
  c = mix(c, ink, step(q.y, -0.86));
  float wear = texture2D(uNoise, q * 0.21).r, run = texture2D(uNoise, vec2(q.x * 0.7, q.y * 0.04)).r; c *= 0.45 + 0.8 * wear; c *= 0.7 + 0.45 * run;
  vec2 sheet = abs(fract(vec2(q.x * 0.72, q.y * 0.5) + 0.5) - 0.5); c *= 1.0 - 0.3 * step(min(sheet.x, sheet.y), 0.004);
  float l = 0.05; for (int i = 0; i < 4; i++) { vec2 d = q - vec2((float(i) - 1.5) * 0.99, -1.25); l += (i == 2 ? flick : 1.0) * 1.15 * exp(-dot(d, d) * vec2(1.0, 0.55).y) / (1.0 + dot(d, d) * 1.4); }
  return c * l * vec3(1.0, 0.94, 0.82) * uShow.y + uFlash * c * 0.6;`;
