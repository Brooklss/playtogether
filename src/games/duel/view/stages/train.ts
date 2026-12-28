/**
 * The Night Line: the flat steel roof of a goods car that runs through the
 * city on a viaduct. Both ends are the doors of the double-stacked containers
 * on the next cars. The fight stays where it is and the world goes by: masts
 * and portals close enough to be a blur, warehouses, streets, towers. Now and
 * then a tunnel leaves nothing but the car's own lamps, and an express passes
 * on the next track with its upper windows at eye height.
 *   calm    a steady run in drizzle
 *   tense   faster, rain on the slant, amber warning lamps on the end cars
 *   climax  storm, the wires arc at every mast, the express runs alongside
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { wind } from '../cape';
import { City, FACE, beacons, haze, words, type Beacon, type TowerLook } from '../scenery';
import { CELL, rng, type Style } from '../sprites';
import { SetKit, sky, tex, type Bake, type Lamp } from '../stagekit';
import { BURST, Base, C, JET, P, Parts, SIDES, WALL, between, finish, step01, times } from './base';
import { LOOP, Whips, express, line, onlyInView, rolling, smear, stencils, tunnel, type Express, type Tunnel } from './trainline';

/** The masts stand this far apart; the contact wire hangs this high over the roof. */
const SPAN = 48, WIRE = 3.45, OWN = -1.9, NEXT = -5.9;
/** What comes off a wire: blown back along the train at once. */
const ARC: Style = { cell: CELL.streak, size: 0.026, life: 0.75, speed: 15, spread: 0.7, up: 0.5, grav: -9, drag: 0.4, streak: 0.035, hot: 5, floor: true, vz: 1.2, jitter: 0.1 };
const SPRAYED: Style = { cell: CELL.smoke, size: 0.35, grow: 4, life: 0.5, speed: 11, spread: 0.25, up: 0.6, drag: 0.6, alpha: 0.07, spin: 0.6, jitter: 0.25, fade: 0.9 };

export class NightLine extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.9, -0.92, -0.5), keyColor: '#ffe6c8', keyIntensity: 4.8,
    sky: '#8898b0', ground: '#3e3a36', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(-0.8, -0.4, 0.75), rimColor: '#a9c6f2', rimIntensity: 8.5,
    edge: '#cfdcee', edgeStrength: 0.05, background: '#06080c',
    hot: { rim: '#ff9a5c', edge: '#ffd9b8' },
    place: 'rooftop_night', grade: { turn: 0.32, sat: 0.32, sky: '#a6b8d8', ground: '#2a2826', contrast: 1.25, max: 40 }, envK: 0.13,
    finish: finish({ warmth: -0.01, bloom: 0.22, shadows: [-0.012, 0.0, 0.024], highlights: [0.02, 0.008, -0.014] }), shaft: { p: [-9.2, 2.45, -1.0], c: '#ffd2a0', k: 0.7 }, exposure: 1.3, pool: 0.7, dust: '#6a6f76', spark: '#ffe0b0',
    intro: { from: [-7, 3.6, 10], at: [12, 1.5, -34] },
  };
  private rail = line();
  /** Two leaves and the dark behind them for each end: only there while the doors beat (see `slam`). */
  private leaves = new Parts(6); private doors: THREE.Mesh;
  private speed = 23;
  private rain: ReturnType<Base['drift']>; private splash: ReturnType<Base['drift']>;
  /** The express: relative speed (0 = none about) and seconds to the next. */
  private ex: Express; private exV = 0; private exGo = 7; private along = 0;
  private tun: Tunnel; private tunGo = 26; private out = 0;
  private arcGap = 0; private mast = 0;
  private bolt = { next: 5, t: 0, x: 0, r: 0, thunder: -1 };
  private amber = C('#ff8a1e'); private cabin = C('#ffcf96'); private bore = C('#ffb06a'); private blue = C('#bcd4ff'); private steam = C('#7d8894'); private coolC = C('#dce8fa'); private mix = new THREE.Color(); private boltC = C('#dfe6ff');

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low, rail } = this, place = this.daylight();
    this.fog('#202732', 12, 0.0125, '#10141b'); u.uHot.value.set('#ccd6e8');
    this.shed = { y: 4.4, z: -1.8, sparks: 5, dust: C('#565c64'), spark: C('#cfe0ff') };
    this.put(sky(bin, u, { top: '#090c12', mid: '#1a1f28', low: '#46372b', cloud: '#363a40', cloudK: 0.9, drift: 0.012, hot: ['#030406', '#080a0f', '#1c1c1f', '#1d2126'] }));

    // ---- the city: every building is made at the middle and given its own place on the loop
    const r = rng(23), tones = ['#24252b', '#2c2a27', '#1f2329', '#352e28', '#272b2d', '#3a2f29'], tone = () => tones[Math.floor(r() * tones.length)];
    const city = new City(bin, { windows: ['#e4a868', '#d8cab0', '#b4c8da'], lit: 0.24, street: '#b07a46', streetH: 9, key: '#5c6a80', keyX: 0.6, mirror: ['#292420', '#0c1016'], cell: 1.25 }, 19), roll: number[] = [], tips: Beacon[] = [], tipRoll: number[] = [];
    const stand = (base: number, z: number, w: number, h: number, period: number, y0: number, o: TowerLook = {}) => {
      const t0 = city.tips.length; city.tower(0, z, Math.min(w, 26), h, w * 0.8, tone(), o, y0);
      while (roll.length < city['pos'].length / 3 * 2) roll.push(base, period);
      for (const p of city.tips.slice(t0)) if (z < -40) { tips.push({ p, c: '#ff3b30', s: z < -80 ? 2.4 : 1.4, k: 1.1, mode: 1 }); tipRoll.push(base, period); }
    };
    const row = (z: number, step: number, lo: number, hi: number, period: number, o: () => TowerLook) => { const n = Math.round(period / step); for (let i = 0; i < n; i++) { const w = step * (0.6 + r() * 0.36), h = lo + (hi - lo) * Math.pow(r(), 1.5); stand((i + (r() - 0.5) * 0.3) * period / n, z - r() * 5, w, h, period, -16, o()); } };
    // Backs of houses and workshops along the viaduct, streets behind them, then the towers.
    row(-19, 15, -1.2, 7, LOOP, () => ({ lit: 0.8 + r() * 0.7, escape: r() < 0.4, tiers: 1, top: r() < 0.4 ? 'tank' : 'flat', face: ([FACE.brick, FACE.brick, FACE.concrete, FACE.deco] as const)[Math.floor(r() * 4)] }));
    row(-46, 15, 2, 17, LOOP / 2, () => ({ lit: 0.7 + r() * 0.6 }));
    if (!low) row(-88, 18, 6, 34, LOOP / 2, () => ({ lit: 0.8 + r() * 0.5 }));
    row(-142, 22, 12, 50, LOOP / 2, () => ({ lit: 1 }));
    this.put(rolling(city.build(u), roll, rail));

    // ---- lights far enough away to be points: street lamps, windows left on, the masts' red lamps
    for (let i = 0; i < 40; i++) { tips.push({ p: [0, -1.6 - r() * 1.2, -34 - r() * 6], c: '#ffb45e', s: 1.5, k: 0.5 }); tipRoll.push(i * 14.4 + r() * 4, LOOP); }
    for (let i = 0; i < 26; i++) { tips.push({ p: [0, -4 - r() * 2, -72 - r() * 8], c: r() < 0.7 ? '#ffc27a' : '#dfe8ff', s: 2, k: 0.4 }); tipRoll.push(i * 11.08 + r() * 5, LOOP / 2); }
    const own: Beacon[] = [{ p: [-9.35, 2.5, -1.05], c: '#ffd9a8', s: 1.7, k: 0.55 }, { p: [9.35, 2.5, -1.05], c: '#e6f0ff', s: 1.5, k: 0.5 }];
    for (const x of LAMPS) own.push({ p: [x, 0.4, -2.0], c: '#ffb060', s: 0.7, k: 0.6 });
    for (const b of own) { tips.push(b); tipRoll.push(0, 0); }
    this.lamps = this.put(rolling(beacons(bin, u, tips), tipRoll, rail) as NonNullable<Base['lamps']>);

    // ---- the far town, which hardly moves at all: a photograph of one (see scans.ts)
    this.far('skyline', { z: -230, w: 800, h: 120, y: 2, k: 0.7, sat: 0.55, tint: '#c2cce4', top: 0.5, times: 2 });

    // ---- what goes by close to the car
    const w = new Whips(), iron = '#0c0e11', galvd = '#1b1f24';
    w.wall(-9.6, -8, -0.42, '#1c1d1f');
    for (let i = 0; i < 4; i++) w.bar([0, -0.5, -9.5], [0, 0.35, -9.5], 0.05, i * 3, 12, galvd); w.wall(-9.5, 0.31, 0.36, '#23272c');
    // Portals over both tracks: a lattice mast, the beam overhead, arms and insulators for both wires, a lamp on every other one.
    for (const e of [-0.32, 0.32]) w.bar([0, -4, -8.7], [0, 6.6, -8.7], 0.12, e, SPAN, iron); w.bar([0, -4, -8.75], [0, 6.6, -8.75], 0.5, 0, SPAN, '#07080a');
    for (const y of [6.05, 6.6]) w.bar([0, y, -8.7], [0, y, 3], 0.3, 0, SPAN, iron);
    for (const z of [OWN, NEXT]) { w.bar([0, 6.3, z], [0, WIRE + 0.25, z], 0.09, 0, SPAN, iron); w.bar([0, WIRE + 1.35, z - 0.02], [0, WIRE + 1.7, z - 0.02], 0.2, 0, SPAN, '#3a2620'); }
    w.lamp([0, 5.6, -8.5], 0.5, 0.4, SPAN / 2, SPAN * 2, '#ffd9a0', 3);
    // Signals and boxes between the tracks, a relay hut with a lamp, and lit platforms' worth of lamps on the viaduct wall.
    for (const [base, c] of [[130, '#46ff9a'], [418, '#ffb23a']] as const) { w.bar([0, -4, -3.4], [0, 2.5, -3.4], 0.14, base, LOOP, iron); w.bar([0, 1.75, -3.35], [0, 2.75, -3.35], 0.42, base, LOOP, '#050607'); w.lamp([0, 2.45, -3.3], 0.2, 0.26, base, LOOP, c, 5); }
    for (const base of [36, 228, 330, 520]) { w.bar([0, -4, -9.3], [0, 1.5, -9.3], 2.6, base, LOOP, '#17181a'); w.lamp([0, 1.15, -9.2], 0.4, 0.3, base + 0.6, LOOP, '#ffe2b8', 2.4); }
    for (let i = 0; i < 4; i++) w.lamp([0, 0.75, -9.4], 0.35, 0.26, i * 24 + 6, 96, '#ffc27c', 2.2);
    for (const z of [OWN, NEXT]) { w.wire(z, WIRE + 1.45, WIRE + 0.35, 0.022, 0, SPAN, '#101318'); w.wire(z, WIRE + 0.05, WIRE, 0.02, 0, SPAN, '#14181d'); }
    this.put(w.build(bin, u, rail));
    this.ex = this.put(express(bin, u, rail, -4.4)); this.tun = this.put(tunnel(bin, u, rail));
    for (const m of [this.ex, this.tun]) m.onAfterRender = () => { this.ready.add(m); };

    // ---- the car
    const lamps: Lamp[] = [
      { p: [-9.2, 2.45, -1.0], to: [-3.5, 0, 0.3], cone: 48, c: '#ffd2a0', r: 5.6, k: 2.3, size: 0.25, haze: 0.9 }, { p: [9.2, 2.45, -1.0], to: [3.5, 0, 0.3], cone: 48, c: '#dce9ff', r: 5.4, k: 2.1, size: 0.25, haze: 0.8 },
      ...LAMPS.map((x): Lamp => ({ p: [x, 0.42, -1.86], c: '#ff9c48', r: 0.8, k: 1.1, size: 0.08, haze: 0.5 })),
      // The second circuit: whatever shines in from the next track, tunnel lamps and the amber ones on the end cars.
      ...[-10, -5, 0, 5, 10].map((x): Lamp => ({ p: [x, 1.7, -4.2], c: '#fff', r: 2.6, k: 0.5, size: 0.8, b: true })), ...SIDES.map((s): Lamp => ({ p: [s * 9.3, 3.1, 0.3], c: '#fff', r: 2.2, k: 0.55, b: true })),
    ];
    const bake: Bake = { place, amb: 0.024, dir: this.look.keyDir, key: '#dfe6f0', keyK: 0.07, lamps, haze: 0.3 };
    const k = new SetKit(bin, u, low), rim = P('#5a6066', 'steel'), black = P('#1a1b1d', 'steel'), galv = { ...P('#8f9599', 'metal'), rough: 0.5 }, yellow = P('#b98a24', 'steel'), rubber = P('#1b1b1c', 'rubber');
    // The top rail with its corner castings and lashing rings; the side wall just below it.
    k.box(rim, 0, 0, -2.3, 19.4, 0.09, 0.16); k.box(P('#39434a', 'corr'), 0, -2.6, -2.4, 19.4, 2.62, 0.06);
    for (const x of [-9.4, -3.1, 3.1, 9.4]) { k.box(P('#3c4146', 'steel'), x, -0.02, -2.28, 0.36, 0.17, 0.3); k.box(P('#08090a', 'plain'), x, 0.151, -2.26, 0.16, 0.004, 0.08); }
    for (let x = -8.4; x < 9; x += 1.4) k.add(new THREE.TorusGeometry(0.05, 0.011, 5, 12), galv, x, 0.13, -2.27);
    // Cable duct along the edge with the marker lamps in their cages.
    k.box(black, 0, 0, -2.08, 18.6, 0.06, 0.1); for (const x of LAMPS) { k.box(black, x, 0.02, -2.06, 0.2, 0.2, 0.14); k.box(P('#ffb060', 'plain', 4), x, 0.25, -2.04, 0.13, 0.11, 0.08); for (const e of [-0.08, 0, 0.08]) k.bar(galv, [x + e, 0.22, -1.985], [x + e, 0.39, -1.985], 0.006, 4); k.box(black, x, 0.37, -2.05, 0.2, 0.025, 0.14); }
    // Raised hatches, a coil of cable, wedges and a tarpaulined stack that somebody lashed down.
    for (const x of [-5.4, 0.6]) { k.box(rim, x, 0, -1.72, 1.1, 0.07, 0.5); for (const e of [-0.42, 0.42]) k.box(galv, x + e, 0.07, -1.5, 0.12, 0.03, 0.07); }
    for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.24 - (i % 2) * 0.02, 0.026, 6, 22).rotateX(Math.PI / 2), rubber, -3.35, 0.03 + i * 0.045, -1.75);
    k.at(4.35, 0, -1.72, 0, 0.04, 0, () => { k.box(P('#4c5a50', 'rust'), 0, 0.06, 0, 1.5, 0.5, 0.6); for (const x of [-0.7, -0.24, 0.35, 0.7]) k.box(black, x, 0.06, 0.302, 0.03, 0.5, 0.012); k.box(P('#6a5436', 'rust'), -0.2, 0.56, 0, 0.9, 0.16, 0.56, 0, 0, 0.03); for (const x of [-0.45, 0.1, 0.6]) { k.box(P('#a8641c', 'plain'), x, 0.05, 0.306, 0.06, 0.52, 0.008); k.box(P('#a8641c', 'plain'), x, 0.72 - (x > 0.3 ? 0.155 : 0), 0, 0.06, 0.01, 0.6); } for (const x of [-0.6, 0.6]) k.box(P('#4a3c30', 'plain'), x, 0, 0, 0.14, 0.07, 0.62); });
    k.box(yellow, 7.5, 0, -1.85, 0.5, 0.13, 0.2); k.box(yellow, -7.4, 0, -1.85, 0.5, 0.13, 0.2);
    // Real things lashed to the roof (scanned, see scans.ts): a crate, two drums, a spare tyre.
    this.dress([
      { n: 'old_military_crate', p: [-7.2, 0, -1.45], ry: 0.06 }, { n: 'barrel_03', p: [6.3, 0, -1.6] }, { n: 'barrel_03', p: [6.95, 0, -1.55], ry: 1.7 },
      { n: 'old_tyre', p: [2.4, 0.09, -1.7], rx: Math.PI / 2 }, { n: 'old_tyre', p: [2.45, 0.25, -1.68], rx: Math.PI / 2, ry: 0.9 },
    ], { k: 0.85, tint: '#e4ecf8' });
    this.put(k.build(bake));

    // Both ends: the doors of the containers on the next cars, two high.
    this.barriers(bake, (b, side) => {
      const body = side < 0 ? '#6a2f22' : '#2f4d5c', top = side < 0 ? '#4d5a52' : '#7a5a2c', s = side, door = (y: number, c: string) => {
        const wall = P(c, 'corr'), frame = P(c, 'steel');
        b.box(wall, s * 6.1, y + 0.12, -0.45, 12, 2.34, 3.28); for (const [Y, H] of [[y, 0.16], [y + 2.42, 0.16]]) b.box(frame, s * 6.05, Y, -0.45, 12.1, H, 3.44);
        for (const z of [-2.12, 1.22]) { b.box(frame, s * 0.08, y, z, 0.18, 2.58, 0.16); for (const Y of [y - 0.01, y + 2.42]) b.box(P('#2c3033', 'steel'), s * 0.05, Y, z, 0.24, 0.18, 0.2); }
        for (const z of [-1.27, 0.37]) { b.box(frame, s * 0.06, y + 0.17, z, 0.07, 2.24, 1.58); for (const Y of [0.55, 1.15, 1.75]) b.box(frame, s * 0.02, y + Y, z, 0.02, 0.32, 1.36); }
        b.box(rubber, s * 0.03, y + 0.17, -0.45, 0.08, 2.24, 0.05);
        for (const z of [-1.72, -0.86, -0.04, 0.82]) { b.bar(galv, [-s * 0.03, y + 0.1, z], [-s * 0.03, y + 2.48, z], 0.021, 8); for (const Y of [0.2, 0.9, 1.7, 2.35]) b.box(galv, -s * 0.02, y + Y, z, 0.05, 0.05, 0.1); b.box(galv, -s * 0.055, y + 1.0, z + 0.16, 0.025, 0.035, 0.4); }
      };
      door(0, body); door(2.62, top);
      // A work lamp on a bracket, its cable, the amber lamp on top.
      b.bar(black, [0, 2.75, -1.05], [-s * 0.42, 2.62, -1.05], 0.02, 6); b.box(black, -s * 0.44, 2.42, -1.05, 0.12, 0.2, 0.34, 0, 0, -s * 0.5); b.box(P(s < 0 ? '#ffd8a6' : '#eaf2ff', 'plain', 5), -s * 0.5, 2.43, -1.05, 0.02, 0.15, 0.28, 0, 0, -s * 0.5); b.cable(rubber, [0, 2.7, -1.05], [0, 0.1, -1.98], 0.05, 0.011);
      b.cyl(black, -s * 0.12, 2.7, 0.55, 0.07, 0.07, 0.05, 12); b.cyl(P('#ff8a1e', 'plain', 3.2, 1), -s * 0.12, 2.75, 0.55, 0.055, 0.045, 0.12, 12);
      for (let i = 0; i < 5; i++) b.box(i % 2 ? black : yellow, -s * 0.045, 0.02, -1.9 + i * 0.7, 0.012, 0.14, 0.68);
    });
    for (const m of this.group.children.slice(-2)) onlyInView(m as THREE.Mesh);
    const text = words(bin, ['NIGHT LINE', 'NLX 447102', 'HALDEN GOODS', 'MAX 30480 KG']);
    for (const s of SIDES) { const x = s * (WALL - 0.02), ry = -s * Math.PI / 2; this.put(stencils(bin, u, text, [
      { p: [x, 1.98, s < 0 ? 0.4 : -1.3], ry, h: 0.24, text: 1, c: '#d8d4c6' }, { p: [x, 1.62, s < 0 ? -1.28 : 0.4], ry, h: 0.2, text: 2, c: '#d8d4c6' }, { p: [x, 1.7, s < 0 ? 0.4 : -1.3], ry, h: 0.13, text: 3, c: '#d8d4c6' }, { p: [x, 4.5, -0.45], ry, h: 0.42, text: 0, c: '#d8d4c6' }, { p: [s * 13.6, 1.5, 1.2], ry: 0, h: 0.75, text: 0, c: '#d8d4c6' },
    ], 0.3)); }

    if (!low) this.put(haze(bin, u, [
      { y: -3, z: -120, w: 280, h: 28, c: '#2a2725', a: 0.7, v: 0.02 }, { y: -4, z: -64, w: 150, h: 15, c: '#262529', a: 0.55, v: 0.05 }, { y: -3, z: -30, w: 90, h: 7, c: '#1e2126', a: 0.45, v: 0.16 },
    ]));

    this.ground({ litter: { seed: 61, n: 300, clump: 0, area: [-12, 12, -2.2, 2.6], rows: [3.1, 1.05], bits: [{ surf: 'metal_plate', tint: '#7e868d', size: [0.016, 0.022], flat: 0.5, share: 1 }] }, surf: 'metal_plate', size: 1.4, tint: '#4b5157', rough: 0.95, sheen: 0.75, wet: 0.5, puddles: 0.7, metal: 0.35, joints: [3.1, 40, 0.012, 0.6], zFar: -2.3, open: true, print: { map: tex(bin, 1024, 256, paint, false), w: 18, d: 4.5, x: 0, z: -0.05, rough: 1.1 }, mirrors: [
      { p: [-9.25, 2.5, -1.05], c: '#ffd2a0', r: 0.14, k: 380 }, { p: [9.25, 2.5, -1.05], c: '#e2eeff', r: 0.14, k: 340 }, { p: [0, 1.0, -4.5], c: '#ffd9a8', r: 2.4, k: 0.5, b: 1 }, { p: [-7, 1.0, -4.5], c: '#ffd9a8', r: 2.4, k: 0.5, b: 1 }, { p: [7, 1.0, -4.5], c: '#ffd9a8', r: 2.4, k: 0.5, b: 1 }, { p: [-6.75, 0.3, -2.04], c: '#ffb060', r: 0.07, k: 200 }, { p: [2.25, 0.3, -2.04], c: '#ffb060', r: 0.07, k: 200 }, { p: [-2.25, 0.3, -2.04], c: '#ffb060', r: 0.07, k: 200 },
    ] }, bake);
    this.rain = this.drift({ n: 1500, c: '#9fb0c4', k: 0.3, box: [-12, 0, -7, 12, 9, 5], v: [-12, -11, 0], swirl: 0, size: 0, rain: 0.62 });
    this.doors = this.gates(bake); this.splash = this.drift({ n: 460, c: '#aebccc', k: 0.7, box: [-9, 0, -2.2, 9, 0.09, 3], v: [-5, 0.5, 0], swirl: 0, size: 0.022 });
  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, { u, rail } = this, heat = mood.heat, tense = step01(0.4, 1, heat), storm = step01(1.1, 2, heat), ease = (r: number) => 1 - Math.exp(-r * dt);
    this.speed += ((this.core.reducedMotion ? 0.45 : 1) * (23 + 6 * tense + 5 * storm) - this.speed) * ease(0.6);
    const go = this.speed * dt, was = rail.uRun.value; rail.uRun.value = (was + go) % LOOP; rail.uSmear.value = smear(this.speed);

    // ---- the tunnel comes towards us, swallows the car, and lets it go again
    const e = this.tun.ends;
    if (e.y < -70 && (this.tunGo -= dt) <= 0) { e.set(75, 75 + this.speed * between(4, 5.4)); this.tunGo = between(24, 40); }
    if (e.y > -80) { e.x -= go; e.y -= go; if (e.y > -70 && e.x < 70) { const hit = (x: number) => x < 0 && x + go >= 0; if (hit(e.x)) this.rumble = Math.max(this.rumble, 0.3); if (hit(e.y)) { this.out = 1; this.rumble = Math.max(this.rumble, 0.24); } } }
    const inside = step01(-9, 9, f.camX - e.x) * step01(-9, 9, e.y - f.camX); rail.uIn.value = inside; this.out = Math.max(0, this.out - dt * 0.8);
    // Only the car's own lamps are left: no sky in the wet steel, none on the heroes.
    const air = 1 - 0.8 * inside; u.uEnvK.value.x = this.light.env ? this.look.envK * air : 0;
    const scene = this.group.parent as THREE.Scene | null; if (scene && this.light.env) scene.environmentIntensity = this.look.envK * (1 - 0.65 * inside);
    const flick = storm * Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 2.3) - 0.6) * 1.6; u.uMain.value += (1 - 0.32 * inside - 0.4 * flick + 0.2 * this.out - u.uMain.value) * Math.min(1, dt * 16);
    this.key = 1 - 0.62 * inside - 0.3 * flick; this.gain = 0.35 * this.out * this.out;
    u.uFog.value.lerp(this.mix.set('#0a0806'), inside);

    // ---- the express
    const at = this.ex.at;
    if (at.w < 0.5) { if ((this.exGo -= dt) <= 0) this.depart(storm > 0.5 || Math.random() < 0.25 * tense, f.camX); }
    else {
      at.x += this.exV * dt; at.z = Math.max(0.012, smear(this.exV) * 0.9);
      if (this.exV > 0 ? at.x > 48 : at.x + at.y < -48) { at.w = 0; this.exGo = between(9, 17) - 5 * storm; }
    }
    const over = at.w > 0.5 ? step01(-6, 6, f.camX - at.x) * step01(-6, 6, at.x + at.y - f.camX) : 0; this.along += (over - this.along) * ease(9);
    if (over > 0.4 && Math.abs(this.exV) > 30) this.rumble = Math.max(this.rumble, 0.17);

    // Away, they are not drawn at all (but once at the start, so that they are ready).
    this.ex.visible = at.w > 0.5 || !this.ready.has(this.ex); this.tun.visible = (e.x < 70 && e.y > -70) || !this.ready.has(this.tun);

    // ---- light from outside the car: windows of the express, lamps in the tunnel, amber on the end cars (about once a second)
    const beat = Math.pow(Math.max(0, Math.sin(t * 5.2)), 3) * tense, fast = Math.min(1, Math.abs(this.exV) / 40), windows = this.along * (0.92 + 0.08 * Math.sin((t * this.exV) / 2) * (1 - fast));
    u.uPulse.value = 0.06 + 1.1 * beat; const L = u.uLampB.value.setRGB(0, 0, 0), add = (c: THREE.Color, q: number) => { L.r += c.r * q; L.g += c.g * q; L.b += c.b * q; }; add(this.cabin, 0.95 * windows); add(this.bore, 0.26 * inside); add(this.amber, 0.5 * beat);
    if (beat > 0.02) for (const s of SIDES) glow.put(CELL.dot, s * 9.63, 2.82, 0.6, 1.3, 1.3, 0, this.amber, 0.65 * beat * dim, 2);
    for (const s of SIDES) this.beams.add(s * 9.25, 2.45, -1.05, 0.1, s * 4.6, 0, 0.1, 2.5, s < 0 ? this.cabin : this.coolC, 0.055 * u.uMain.value * dim, 1.6);

    // ---- the wires: at the masts the wet insulators spit, in the storm they arc
    const n = Math.floor((was + go + SPAN / 2) / SPAN); this.arcGap -= dt;
    for (const [i, z] of [OWN, NEXT].entries()) { const x = SPAN / 2 - ((was + go) % SPAN); // where the mast is now
      if (n !== this.mast && i === 0) { this.mast = n; if (inside < 0.5 && this.arcGap < 0 && Math.random() < 0.12 + 0.3 * tense + 0.45 * storm) { this.arcGap = 0.9; this.spit = 0.22; this.spitZ = Math.random() < 0.5 ? OWN : NEXT; } }
      if (this.spit > 0 && z === this.spitZ && Math.abs(x) < 16) this.arc(f, x, z, storm); }
    this.spit = Math.max(0, this.spit - dt);
    if (storm > 0.3 && inside < 0.3 && Math.random() < dt * 2.2 * storm) glow.emit(ARC, f.camX + between(-5, 6), WIRE, OWN, this.low ? 2 : 5, this.blue, Math.PI, 0.7);

    // ---- weather, all of it on the slant
    const open = 1 - inside, gust = 0.8 + 0.2 * Math.sin(t * 0.8) * Math.sin(t * 0.37 + 1);
    this.rain.amount = (0.3 + 0.7 * step01(0.2, 1.7, heat)) * step01(0.35, 0.9, open); this.splash.amount = this.rain.amount; this.rain.v.set(-(9 + 5 * tense + 7 * storm) * gust, -11 - 3 * storm, 0); this.splash.v.x = -4 - 4 * storm;
    wind.x = -(4.5 + 3 * tense + 3.5 * storm) * gust * (1 - 0.3 * inside);
    if (!this.low && inside < 0.4) soft.emit(SPRAYED, between(-9, 9), 0.08, between(-2, 0.5), times(5 + 14 * tense, dt), this.steam, Math.PI);

    this.slam();

    // ---- the storm behind it all
    const b = this.bolt; b.next -= dt * (0.25 + 0.75 * storm);
    if (b.next <= 0) { b.next = between(5, 10); b.x = between(-62, 62); b.r = between(-0.25, 0.25); if (inside < 0.2) { b.t = 0.45; this.flash = 1; b.thunder = between(0.7, 1.4); } }
    if (b.t > 0) { b.t -= dt; glow.put(CELL.bolt, b.x, 46, -150, 50, 80, b.r, this.boltC, (b.t > 0.3 || (b.t < 0.2 && b.t > 0.1) ? 1 : 0.2) * (0.35 + 0.65 * dim), 5); }
    if (b.thunder > 0 && (b.thunder -= dt) <= 0) this.rumble = Math.max(this.rumble, 0.26);
    const fl = this.flash * this.flash * 0.26 * open; u.uFlash.value.setRGB(fl * 0.8, fl * 0.92, fl * 1.25); this.gain += this.flash * this.flash * 0.7 * open;
  }
  private ready = new Set<THREE.Object3D>();

  /** The lower doors of both end containers once more, on hinges, with the empty inside behind them. The real ones are part of the barrier and cannot move. */
  private gates(bake: Bake) {
    const m = new SetKit(this.bin, this.u, this.low), galv = { ...P('#8f9599', 'metal'), rough: 0.5 };
    for (const s of SIDES) {
      const at = s < 0 ? 0 : 3, frame = P(s < 0 ? '#6a2f22' : '#2f4d5c', 'steel');
      m.now = at; m.box(P('#050506', 'plain'), 0, 0.14, 0, 0.02, 2.3, 3.2);
      // Each leaf hangs at its hinge and reaches towards the middle of the doorway.
      for (const e of [0, 1]) { const d = e ? -1 : 1; m.now = at + 1 + e; m.box(frame, 0, 0.17, d * 0.8, 0.06, 2.24, 1.58); for (const Y of [0.55, 1.15, 1.75]) m.box(frame, -s * 0.04, Y, d * 0.8, 0.02, 0.32, 1.36); for (const z of [0.4, 1.25]) m.bar(galv, [-s * 0.07, 0.1, d * z], [-s * 0.07, 2.48, d * z], 0.021, 8); }
    }
    const mesh = this.put(m.build({ ...bake, occ: undefined, free: true, haze: 0, amb: 0.12, lamps: [] }, undefined, this.leaves.m));
    for (let i = 0; i < 6; i++) this.leaves.hide(i);
    mesh.onAfterRender = () => { this.ready.add(mesh); };
    return mesh;
  }
  /** The slipstream gets in behind the doors: they burst open over whoever was thrown at them, beat once more, and fall shut. */
  private slam() {
    let any = false;
    for (const s of SIDES) {
      const i = s < 0 ? 0 : 1, at = i * 3, w = this.went[i], L = this.leaves;
      if (w > 1.05) { for (let j = 0; j < 3; j++) L.hide(at + j); continue; }
      any = true;
      const a = w < 0.09 ? 1.9 * w / 0.09 : w < 0.6 ? 1.9 - 0.45 * Math.sin((w - 0.09) * 18) * (0.7 - w) : 1.9 * (1 - step01(0.6, 1.05, w)), x = s * (WALL - 0.09);
      L.set(at, x + s * 0.03, 0, -0.45);
      L.set(at + 1, x, 0, -2.03, 0, -s * a); L.set(at + 2, x, 0, 1.13, 0, s * a);
    }
    this.doors.visible = any || !this.ready.has(this.doors); // (drawn once at the start, all folded away, so that it is ready)
  }
  private spit = 0; private spitZ = OWN;

  private arc(f: ArenaFrame, x: number, z: number, storm: number) {
    const k = (0.5 + 0.5 * Math.random()) * f.dim; f.glow.put(CELL.glint, x, WIRE + 0.1, z, 2.6, 2.6, 0, this.blue, 0.4 * k, 1.6); f.glow.put(CELL.dot, x, WIRE + 0.1, z, 0.5, 0.5, 0, this.boltC, k, 7); f.glow.put(CELL.flare, x, WIRE + 0.1, z, 2.6, 1.2, 0, this.blue, 0.5 * k, 2);
    f.glow.emit(ARC, x, WIRE + 0.1, z, times((this.low ? 60 : 150) * (0.6 + storm), f.dt), this.blue, Math.PI, 1); this.gain += 0.12 * k;
  }
  /** `beside`: it goes our way, a little faster, and keeps us company; otherwise it comes from ahead and is gone in two seconds. */
  private depart(beside: boolean, camX: number) {
    const at = this.ex.at; at.w = 1; at.y = beside ? 96 : 144; this.exV = beside ? 9 : -(this.speed + 28); at.x = beside ? camX - 18 - at.y : 50;
  }

  cue(c: Cue, _x: number, f: ArenaFrame) {
    if (c === 'ko') { this.flash = 1.2; this.spit = 0.4; this.spitZ = OWN; for (const x of [-4, 0, 4]) f.glow.emit(ARC, x, WIRE, OWN, this.low ? 8 : 20, this.blue, Math.PI, 1); }
    if (c === 'round') { if (this.ex.at.w < 0.5) this.exGo = Math.min(this.exGo, 0.4); this.tunGo = Math.max(this.tunGo, 9); }
  }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    const x = side * (WALL - 0.3), away = side < 0 ? 0 : Math.PI;
    for (const y of [0.5, 1.2, 1.9]) { f.soft.emit(JET, x, y, -0.4, this.low ? 3 : 7, this.steam, away, 1.2); f.glow.emit(BURST, x, y, 0.2, this.low ? 4 : 10, this.shed.spark, away, 1.1); }
    f.glow.emit(ARC, side * 9, 2.4, 0, this.low ? 6 : 14, this.blue, Math.PI, 0.8);
  }
  /** Development: 0 the express from ahead, 1 the express alongside, 2 a tunnel, 3 lightning, 4 the wires. */
  play(i: number) { if (i < 2) this.depart(i === 1, 0); else if (i === 2) this.tun.ends.set(40, 40 + this.speed * 5); else if (i === 3) this.bolt.next = 0; else { this.spit = 0.5; this.spitZ = OWN; } }
  dispose() { wind.x = 0; super.dispose(); }
}
const LAMPS = [-6.75, -2.25, 2.25, 6.75];

/** What is painted on the roof: walkway edges, the car's number, a warning about the wires. 1024 × 256 = 18 × 4.5 m. */
function paint(g: CanvasRenderingContext2D, W: number, H: number) {
  const r = rng(8); g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(150,140,60,.7)'; for (const y of [22, 176]) g.fillRect(0, y, W, 5);
  for (const x0 of [0, W - 46]) for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? 'rgba(16,16,17,.85)' : 'rgba(176,132,36,.8)'; g.beginPath(); g.moveTo(x0 + i * 9 - 4, 36); g.lineTo(x0 + i * 9 + 5, 36); g.lineTo(x0 + i * 9 + 5, 166); g.lineTo(x0 + i * 9 - 4, 166); g.fill(); }
  g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = 'rgba(190,186,172,.72)';
  // Tall letters: they are read from low down.
  const say = (t: string, x: number, y: number, s: number, tall: number) => { g.save(); g.translate(x, y); g.scale(1, tall); g.font = `700 ${s}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.fillText(t, 0, 0); g.restore(); };
  say('NLX 447102', W / 2, 100, 46, 2.4); g.fillStyle = 'rgba(186,140,40,.75)'; say('LIVE WIRES OVERHEAD', W * 0.2, 104, 24, 2.4); say('LIVE WIRES OVERHEAD', W * 0.8, 104, 24, 2.4);
  // Walked on, dragged over, rained on.
  g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.5})`; g.fillRect(r() * W, r() * H, 1 + r() * 9, 1 + r() * 2.5); }
  g.globalCompositeOperation = 'source-over'; for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, R = 6 + r() * 26, a = g.createRadialGradient(x, y, 0, x, y, R); a.addColorStop(0, `rgba(48,26,15,${0.2 + r() * 0.35})`); a.addColorStop(1, 'rgba(48,26,15,0)'); g.fillStyle = a; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
}
