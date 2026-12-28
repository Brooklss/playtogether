/**
 * Broken Avenue: a downtown crossing on the night after the last fight went
 * through it. One street lamp still burns over the crossing, a car is on fire;
 * behind them a footbridge torn in two, a street of damaged fronts, the blue
 * lights of the crews far down the road, and beyond the roofs the Strider, a
 * harbour crane that got up and walked.
 *   calm    smoke and drizzled asphalt; the Strider passes far away
 *   tense   fires take hold, more ash in the air, a tower starts to go
 *   climax  the street burns and the Strider comes close, its lamp on the fight
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, City, haze, markStrip, panels, plumes, type Beacon, type Plumes } from '../scenery';
import { CELL, rng, type Style } from '../sprites';
import { SetKit, sky, tex, type Bake, type Lamp, type Paint } from '../stagekit';
import { Base, BURST, C, EMBER, FAR_DUST, FAR_FIRE, FAR_SPARK, FLAME, GLASS, MIST, P, Parts, SIDES, SMOKE, SPRAY, WALL, between, finish, step01, times } from './base';

const BODY = 0, LEG = 1, BOOM = 9, HOOK = 10, SLAB = 11, VAN = 12, SIGN = 13, PARTS = 14;
/** The Strider: half the distance between its legs, hip height, length of thigh and shin, step, seconds per step. */
const HIP_X = 5.2, HIP_Y = 15.5, BONE = 8.4, STEP = 8, BEAT = 5.2;
/** When in the cycle each leg lifts. */
const GAIT = [0, 0.5, 0.75, 0.25];
/** Gas that has caught under the road blocks: straight up, and gone. */
const GUST: Style = { ...FLAME, size: 1.15, grow: 1.3, life: 0.5, up: 6.2, drag: 1.1, jitter: 0.3 };

export class Avenue extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.95, -1.0, -0.42), keyColor: '#ffdcae', keyIntensity: 5.6,
    sky: '#8a92a0', ground: '#4c3a2a', hemiIntensity: 0.08,
    rimDir: new THREE.Vector3(-0.8, -0.35, 0.75), rimColor: '#ff9450', rimIntensity: 10,
    edge: '#ffd0a0', edgeStrength: 0.05, background: '#0a0908',
    place: 'hansaplatz', grade: { turn: 0.5, sat: 0.35, sky: '#b8c6dc', ground: '#26221e', contrast: 1.15, max: 60 }, envK: 0.13,
    finish: finish({ warmth: 0.02, bloom: 0.22, shadows: [-0.016, 0.004, 0.02], highlights: [0.024, 0.006, -0.02] }), shaft: { p: [-8.93, 6.5, -5.7], c: '#ffd09a', k: 0.85 }, exposure: 1.3, pool: 0.8, dust: '#6f665c', spark: '#ffd09a',
    intro: { from: [7, 9, 10], at: [-7, 9, -60] },
  };
  private parts = new Parts(PARTS);
  private fire = C('#ff7a22'); private fireHot = C('#ffc45c'); private lampC = C('#ffd9a0'); private red = C('#ff3b2a'); private blue = C('#5a90ff'); private water = C('#8f9aa8'); private dustC = C('#3a3430'); private glass = C('#cfe4ff'); private amber = C('#ffd9a0');
  private flows: Plumes; private paper: ReturnType<Base['drift']>; private embers: ReturnType<Base['drift']>;
  private walk = { x: -26, z: -92, dir: 1, t: 0, look: 0, feet: new Float32Array(16) };
  private slab = { t: 5, y: -1, x: 0, v: 0, r: 0 };
  private van = { t: 4, x: 99, dir: 1 };
  private boom = 0; private swing = 0; private swingV = 0;
  private screen = { value: new THREE.Vector4() };

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this, place = this.daylight();
    this.fog('#2a221d', 10, 0.017, '#3a2114'); u.uHot.value.set('#ffd8b8');
    this.shed = { y: 5.5, z: -3.5, sparks: 5, dust: C('#6a6258'), spark: C('#ffb050') };
    this.put(sky(bin, u, { top: '#0a090a', mid: '#1c1613', low: '#4a3022', cloud: '#3a2f29', cloudK: 0.95, drift: 0.002, hot: ['#080505', '#1a0f0b', '#6a2c12', '#3a1f14'] }));

    // ---- the street, and what is left of the city around it
    const r = rng(12), tones = ['#39332f', '#403732', '#32312f', '#453a32', '#2f3032'], tone = () => tones[Math.floor(r() * tones.length)];
    const city = new City(bin, { windows: ['#e8b070', '#d89050', '#d8c8a8'], lit: 0.07, street: '#b06a34', streetH: 7, key: '#7a5a44', keyX: 0, mirror: ['#3a2c22', '#14110f'], cell: 1.35, ruins: true }, 21);
    // Left side stands, mostly; the right side was hit hard, so the sky opens there.
    for (let z = -15, i = 0; z > -62; i++) { const d = 8 + r() * 4, h = 15 + r() * 9 - i; city.tower(-17 - r() * 1.4, z, 12, h, d - 0.5, tone(), { face: (i % 4) as 0, ruin: i % 2 ? 3.5 : 0, tiers: 1, top: i % 2 ? 'none' : 'tank', escape: i % 2 === 0 }); z -= d; }
    for (let z = -15, i = 0; z > -62; i++) { const d = 8 + r() * 4, h = [9, 5.5, 11, 7, 6][i % 5] + r() * 2; city.tower(17.5 + r() * 1.4, z, 12, h, d - 0.5, tone(), { face: ((i + 2) % 4) as 0, ruin: 3 + r() * 2, tiers: 1 }); z -= d; }
    // Farther out: towers with small windows, so the thing that walks between them looks its size.
    const far = new City(bin, { windows: ['#e8b070', '#d89050', '#d8c8a8'], lit: 0.06, street: '#8a4a20', streetH: 9, key: '#5a463a', keyX: 0, mirror: ['#33261c', '#14110f'], cell: 0.7, ruins: true }, 33);
    const field = (z: number, half: number, step: number, lo: number, hi: number, gap: number) => { for (let x = -half; x < half; x += step * (0.8 + r() * 0.6)) { if (Math.abs(x - 3) < gap) continue; const w = step * (0.5 + r() * 0.35), h = lo + (hi - lo) * Math.pow(r(), 1.6); far.tower(x, z - r() * 8, w, h, w, tone(), { ruin: r() < 0.55 ? 2 + r() * 5 : 0, lit: 0.8 }); } };
    field(-72, 48, 8, 4, 14, 9); if (!low) field(-122, 80, 11, 8, 34, 10); field(-165, 105, 15, 14, 48, 9);
    this.put(city.build(u)); this.put(far.build(u));

    const points: Beacon[] = [{ p: [4.05, 0.55, -2.5], c: '#ffd9a0', s: 1.4, k: 0.6, mode: BLINK.bad }, { p: [0.75, 4.65, -6.2], c: '#ff3b2a', s: 0.8, k: 0.9, mode: BLINK.bad }, { p: [-9.0, 6.55, -5.7], c: '#ffd2a0', s: 2.6, k: 0.6 }];
    for (const s of [-1, 1]) for (const z of [-14, -26, -40, -56]) if (!(s > 0 && z === -26)) points.push({ p: [s * 7.3, 6.35, z], c: '#ffc890', s: 1.6, k: 0.6, mode: z === -14 ? BLINK.bad : 0 });
    // Emergency crews, far down the street.
    for (const [x, z] of [[-5.4, -46], [-1.2, -52], [5.6, -48], [2.4, -60], [-3.4, -62]]) points.push({ p: [x - 0.5, 1.9, z], c: '#4a80ff', s: 2.6, k: 1.1, mode: BLINK.siren }, { p: [x + 0.6, 1.9, z], c: '#ff3420', s: 2.2, k: 0.8, mode: BLINK.siren }, { p: [x, 0.8, z + 1], c: '#ffe8c0', s: 1.1, k: 0.7 });

    const lamps: Lamp[] = [
      { p: [-8.9, 6.4, -5.6], to: [-1.6, 0, 0.4], cone: 34, c: '#ffd09a', r: 7, k: 2.3, size: 0.3, haze: 0.7 }, { p: [5.2, 0.6, -2.6], c: '#ffd9a0', r: 1.3, k: 0.9, size: 0.1 },
      { p: [9.4, 5.6, -3.0], to: [3.6, 0, 0.4], cone: 34, c: '#dfe8f4', r: 5.4, k: 1.5, size: 0.3, haze: 0.5 }, { p: [-11.5, 2.2, -5.8], c: '#e8b878', r: 2.6, k: 1.1 }, { p: [12.4, 2.6, -5.6], c: '#c8d4e8', r: 2.6, k: 0.9, haze: 0.2 },
      // what the wet street and the fires throw back at the cars and up at the broken bridge
      { p: [-3.4, 1.5, -2.6], c: '#ffb070', r: 1.9, k: 0.8, haze: 0, size: 1 }, { p: [4.4, 1.8, -6.9], c: '#c0cfe4', r: 2.4, k: 0.8, haze: 0, size: 1 }, { p: [6.8, 2.6, -11.0], c: '#ffb078', r: 3.6, k: 1.0, haze: 0, size: 1 }, { p: [-5.6, 3.0, -11.0], c: '#ff9a58', r: 3.6, k: 0.9, haze: 0, size: 1 },
      { p: [-4.6, 1.7, -4.4], c: '#fff', r: 3.6, k: 2.2, b: true, size: 0.8 }, { p: [7, 1.4, -13], c: '#fff', r: 4.2, k: 0.9, b: true }, { p: [-7, 3, -24], c: '#fff', r: 9, k: 0.9, b: true }, { p: [9, 3, -21], c: '#fff', r: 7, k: 0.7, b: true },
    ];
    const bake: Bake = { place, amb: 0.022, dir: this.look.keyDir, key: '#ffd9ac', keyK: 0.03, lamps, haze: 0.25 };
    const k = new SetKit(bin, u, this.low), q = rng(31), brick = P('#8a6c5c', 'brick'), stone = P('#7d766c', 'concrete'), steel = P('#565a5c', 'steel'), black = P('#191a1b', 'steel'), galv = { ...P('#8c9092', 'metal'), rough: 0.5 }, glassP = P('#0e1112', 'glass'), rust = P('#6a4c3a', 'rust');
    // Corner blocks with boarded and broken shop windows, facing the crossing.
    for (const s of [-1, 1]) {
      const x = s * 15.2;
      k.box(brick, x, 3.6, -9.3, 10.4, s < 0 ? 9 : 5.2, 5); k.box(stone, x, 3.2, -9.2, 10.7, 0.42, 5.3); k.box(stone, x, 3.62, -6.62, 10.7, 0.08, 0.3); if (s < 0) k.box(stone, x, 12.5, -9.2, 10.9, 0.5, 5.4);
      else for (let i = 0; i < 12; i++) k.box(brick, x - 4.9 + i * 0.9, 8.7, -9.3 + (q() - 0.5) * 1.4, 0.95, q() * 1.7, 2.8, 0, 0, (q() - 0.5) * 0.12);
      for (let i = 0; i < 4; i++) { k.box(stone, x - 5 + i * 3.33, 0, -7.0, 0.55, 3.3, 0.6); k.box(P('#4a4641', 'concrete'), x - 5 + i * 3.33, 0, -6.72, 0.65, 0.42, 0.2); }
      k.box(P('#0a0a0a', 'plain'), x, 0, -9.4, 10, 3.3, 0.1); k.box(P('#3a3632', 'concrete'), x, 0, -8.4, 10, 0.1, 2.2);
      for (let b = 0; b < 3; b++) { // one bay lit from the back room, one boarded up, one open to the street
        const X = x - 3.33 + b * 3.33, kind = (b + (s < 0 ? 0 : 1)) % 3; k.box(black, X, 0.42, -7.12, 2.8, 0.1, 0.12); k.box(black, X, 2.9, -7.12, 2.8, 0.1, 0.12); for (const e of [-1.38, 0, 1.38]) k.box(black, X + e, 0.42, -7.12, 0.07, 2.5, 0.12); k.box(stone, X, 0, -7.1, 2.9, 0.42, 0.24);
        if (kind === 0) { k.box(P('#e8b070', 'plain', 0.34, 0.6), X, 0.5, -9.3, 2.6, 2.2, 0.02); for (let i = 0; i < 4; i++) k.box(P('#1a1614', 'plain'), X - 1.1 + i * 0.7, 0.42, -8.6 + q() * 0.6, 0.4 + q() * 0.3, 0.6 + q() * 1.0, 0.3); k.box(glassP, X - 0.7, 0.52, -7.12, 1.32, 2.36, 0.02); }
        else if (kind === 1) for (let i = 0; i < 5; i++) k.box(P(i % 2 ? '#7a6248' : '#8a6f50', 'plain'), X + (q() - 0.5) * 0.1, 0.5 + i * 0.48, -7.02, 2.75, 0.4, 0.03, 0, 0, (q() - 0.5) * 0.05);
        else for (let i = 0; i < 9; i++) k.add(new THREE.ConeGeometry(0.1 + q() * 0.16, 0.3 + q() * 0.8, 3), glassP, X - 1.3 + q() * 2.6, q() < 0.6 ? 0.7 : 2.75, -7.12, q() < 0.6 ? 0 : Math.PI, q() * 3, (q() - 0.5) * 0.4, 1, 1, 0.12);
      }
      for (let j = 0; j < (s < 0 ? 2 : 1); j++) for (let i = 0; i < 4; i++) { const X = x - 3.9 + i * 2.6, Y = 4.55 + j * 3.6, lit = q() < 0.25; k.box(stone, X, Y - 0.1, -6.72, 1.7, 0.14, 0.34); k.box(stone, X, Y + 2.15, -6.76, 1.8, 0.24, 0.16); k.box(lit ? P('#e8b070', 'plain', 0.5) : glassP, X, Y + 0.04, -6.79, 1.3, 2.1, 0.03); for (const e of [-0.66, 0, 0.66]) k.box(P('#5c5a54', 'steel'), X + e, Y + 0.04, -6.76, 0.07, 2.1, 0.06); for (const e of [0.04, 1.05, 2.1]) k.box(P('#5c5a54', 'steel'), X, Y + e, -6.76, 1.38, 0.06, 0.06); }
      k.bar(galv, [s * 10.3, 0.2, -6.72], [s * 10.3, 12, -6.72], 0.055, 8); // a downpipe
      k.box(P('#6d2b26', 'plain'), x - s * 1.2, 2.86, -6.2, 5, 0.03, 1.5, 0.42, 0, s * 0.05); for (const e of [-2.3, 0, 2.3]) k.bar(black, [x - s * 1.2 + e, 2.6, -6.9], [x - s * 1.2 + e, 2.55, -5.6], 0.015, 4);
      k.box(P('#77726a', 'concrete'), s * 13, 0, -5.4, 8, 0.15, 7); k.box(P('#8d877d', 'concrete'), s * 9.05, 0, -5.4, 0.18, 0.16, 7); // pavement and kerb
    }
    // The lamp over the crossing that still works, on the left; a tripod work light the crews left, on the right.
    k.cyl(black, -10.4, 0, -6.0, 0.17, 0.12, 0.9, 12); k.bar(black, [-10.4, 0.8, -6], [-10.4, 6.4, -6], 0.065, 10); k.cable(black, [-10.4, 6.35, -6], [-9.0, 6.7, -5.75], -0.12, 0.045); k.box(black, -8.95, 6.58, -5.7, 0.7, 0.12, 0.3); k.box(P('#ffd9a8', 'plain', 5), -8.93, 6.55, -5.7, 0.5, 0.03, 0.2);
    k.at(9.7, 0, -3.6, 0, 0, 0, () => { for (let i = 0; i < 3; i++) k.bar(galv, [Math.cos(i * 2.1) * 0.7, 0, Math.sin(i * 2.1) * 0.7], [0, 1.5, 0], 0.022, 6); k.bar(galv, [0, 0.8, 0], [0, 5.4, 0], 0.035, 8); k.box(black, 0, 5.4, 0, 0.9, 0.05, 0.05); for (const e of [-0.32, 0.32]) k.at(e, 5.55, 0.08, 0.7, -0.7, 0, () => { k.box(P('#c08a2a', 'steel'), 0, -0.14, 0, 0.4, 0.28, 0.14); k.box(P('#eef4ff', 'plain', 5), 0, -0.11, 0.075, 0.34, 0.22, 0.01); }); });
    // The footbridge that used to cross the avenue: one end hangs, the other stands.
    const deck = P('#76706a', 'concrete');
    k.at(-9.4, 6.4, -14, 0, 0, -0.16, () => { k.box(deck, 2.2, 0, 0, 8, 0.3, 2.6); for (const z of [-1.2, 1.2]) k.beam(rust, [-1.8, -0.2, z], [6.1, -0.2, z], 0.5); for (let i = 0; i < 12; i++) k.bar(galv, [-1.6 + i * 0.66, 0.3, 1.25], [-1.6 + i * 0.66, 1.4, 1.25], 0.02, 4); for (const y of [0.85, 1.4]) k.bar(galv, [-1.8, y, 1.25], [6.0, y, 1.25], 0.028, 5); for (let i = 0; i < 14; i++) k.cable(rust, [6.1, 0.05 + q() * 0.25, -1.2 + i * 0.18], [6.7 + q() * 1.0, -0.3 - q() * 1.2, -1.2 + i * 0.18], 0.15, 0.012); });
    k.at(9.2, 5.9, -14, 0, 0, 0.06, () => { k.box(deck, -0.4, 0, 0, 3.4, 0.3, 2.6); for (const z of [-1.2, 1.2]) k.beam(rust, [-2.0, -0.2, z], [1.3, -0.2, z], 0.5); for (let i = 0; i < 10; i++) k.cable(rust, [-2.0, 0.05 + q() * 0.25, -1.2 + i * 0.26], [-2.7 - q(), -0.2 - q() * 0.9, -1.2 + i * 0.26], 0.15, 0.012); });
    // Its piers: a plinth, bands of worn hazard paint where trucks have scraped them, a cap with bearing pads; what is left of the side panels hangs from the deck.
    const pale = P('#8a8378', 'concrete'), dull = P('#6e685f', 'concrete');
    for (const x of [-8.6, 9.6]) {
      k.box(stone, x, 0, -14, 0.8, 5.9, 1.6); k.box(dull, x, 0, -14, 1.25, 0.55, 2.0); k.box(dull, x, 5.05, -14, 1.5, 0.42, 2.5); for (const e of [-0.45, 0.45]) k.box(black, x + e, 5.47, -13.1, 0.3, 0.3, 0.36);
      for (let i = 0; i < 6; i++) k.box(P(i % 2 ? '#1a1918' : '#a8842c', 'steel'), x, 0.6 + i * 0.2, -13.19, 0.82, 0.2, 0.02); k.bar(galv, [x + 0.3, 0.5, -13.14], [x + 0.3, 5.0, -13.14], 0.045, 7);
    }
    k.at(-9.4, 6.4, -14, 0, 0, -0.16, () => { for (const [i, p] of [pale, dull, stone, null, dull].entries()) if (p) k.box(p, -1.1 + i * 1.5, i === 4 ? -0.32 : -0.12, 1.36, 1.42, 0.62, 0.08, 0, 0, i === 4 ? -0.12 : 0); k.box(stone, 2.2, 0.3, 1.24, 7.9, 0.12, 0.2); });
    k.at(9.2, 5.9, -14, 0, 0, 0.06, () => { for (const [i, p] of [pale, dull].entries()) k.box(p, -1.1 + i * 1.5, -0.12, 1.36, 1.42, 0.62, 0.08); k.box(stone, -0.4, 0.3, 1.24, 3.3, 0.12, 0.2); });
    k.box(deck, 1.4, -0.6, -15.4, 7, 0.4, 2.6, 0.1, 0.35, -0.24); k.box(deck, -2.8, 0, -16, 3.4, 0.35, 2.4, 0.3, -0.5, 0.35);
    // Cars: a floorpan, bonnet, cabin and boot with real slopes, wheels in arches.
    const saloon = (paint: string, burnt: boolean) => {
      const body: Paint = { ...P(paint, burnt ? 'rust' : 'steel'), rough: burnt ? 0.85 : 0.28 }, trim = P('#121213', 'rubber'), gl = burnt ? P('#050505', 'plain') : glassP;
      const slab = (pts: [number, number][], z: number, w: number, p: Paint) => { const sh = new THREE.Shape(); pts.forEach(([a, b2], i) => (i ? sh.lineTo(a, b2) : sh.moveTo(a, b2))); const g = new THREE.ExtrudeGeometry(sh, { depth: w - 0.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 2, steps: 1, curveSegments: 4 }); k.add(g, p, 0, 0, z - w / 2 + 0.06); };
      const arch = (x: number): [number, number][] => Array.from({ length: 7 }, (_, i) => { const a2 = Math.PI - i / 6 * Math.PI; return [x + Math.cos(a2) * 0.4, 0.3 + Math.sin(a2) * 0.4]; });
      slab([[-2.15, 0.3], [-2.2, 0.62], [-2.05, 0.86], [-1.3, 0.93], [0.85, 0.93], [1.95, 0.78], [2.18, 0.6], [2.2, 0.3], ...arch(1.35).reverse(), ...arch(-1.35).reverse()], 0, 1.74, body);
      slab([[-1.45, 0.9], [-0.95, 1.36], [0.25, 1.38], [0.98, 0.9]], 0, 1.46, body); slab([[-1.3, 0.93], [-0.88, 1.3], [0.2, 1.32], [0.82, 0.93]], 0, 1.56, gl);
      k.box(body, -0.35, 0.92, 0, 0.09, 0.42, 1.6); k.box(trim, 2.2, 0.36, 0, 0.1, 0.2, 1.6); k.box(trim, -2.2, 0.36, 0, 0.1, 0.2, 1.6); k.box(P('#c8c8c0', 'glass'), 2.1, 0.6, 0.58, 0.14, 0.14, 0.32); k.box(P('#c8c8c0', 'glass'), 2.1, 0.6, -0.58, 0.14, 0.14, 0.32); for (const z of [-0.6, 0.6]) k.box(P('#6a1410', 'glass'), -2.17, 0.66, z, 0.08, 0.12, 0.3);
      // What tells a car from a box: door seams, handles, a rubbing strip, sills, lips round the arches, mirrors, plates, a grille.
      const seam = P('#070707', 'plain'), chrome = { ...P(burnt ? '#4a3a30' : '#a8acae', 'metal'), rough: 0.35 };
      for (const s of [-1, 1]) {
        const z = s * 0.872; for (const [x, h] of [[-0.95, 0.5], [-0.33, 0.56], [0.72, 0.56]] as const) k.box(seam, x, 0.92 - h, z, 0.014, h, 0.008);
        k.box(trim, 0, 0.3, z, 1.86, 0.075, 0.03); k.box(trim, -0.05, 0.56, z + s * 0.006, 1.74, 0.05, 0.022); for (const x of [-0.78, 0.2]) k.box(chrome, x, 0.77, z + s * 0.012, 0.17, 0.028, 0.03);
        for (const x of [-1.35, 1.35]) { k.add(new THREE.TorusGeometry(0.405, 0.022, 4, 12, Math.PI), trim, x, 0.3, z); k.box(P('#030303', 'plain'), x, 0.3, s * 0.62, 0.78, 0.36, 0.03); }
        k.box(body, 0.78, 0.94, s * 0.93, 0.1, 0.11, 0.17); for (const [a, b2] of [[[-1.42, 0.92], [-0.93, 1.35]], [[0.95, 0.92], [0.24, 1.37]]] as const) k.bar(body, [a[0], a[1], s * 0.785], [b2[0], b2[1], s * 0.785], 0.035, 5);
      }
      k.box(seam, 2.19, 0.58, 0, 0.03, 0.14, 0.78); for (const x of [-2.26, 2.26]) k.box(P('#b8b4a4', 'plain'), x, 0.4, 0, 0.012, 0.11, 0.44);
      for (const x of [-1.35, 1.35]) for (const z of [-0.76, 0.76]) { k.cyl(P('#141414', 'rubber'), x, 0.21, z, 0.32, 0.32, 0.2, 20, Math.PI / 2); k.cyl(P(burnt ? '#5a4a40' : '#8a8c8e', 'metal'), x, 0.21, z + Math.sign(z) * 0.012, 0.19, 0.19, 0.2, 10, Math.PI / 2); }
    };
    k.at(-4.7, 0, -4.9, 0, 0.35, 0.03, () => { saloon('#3e3029', true); k.box(P('#ff7a28', 'plain', 1.6, 0.4), -0.2, 0.86, 0, 1.4, 0.12, 1.1); });
    k.at(5.6, 0, -9.6, 0, -0.5, 0, () => saloon('#4e6470', false));
    // ---- real things in the street (scanned, see scans.ts): a car somebody covered before all this, road blocks, what was left on the pavement
    const H = Math.PI / 2, real = this.dress([
      { n: 'covered_car', p: [-8.0, 0, -11.5], ry: 1.3 + H },
      { n: 'concrete_road_barrier', p: [-3.5, 0, -7.7], ry: 0.16 }, { n: 'concrete_road_barrier', p: [2.3, 0, -8.5], ry: -0.1 }, { n: 'concrete_road_barrier', p: [8.9, 0.05, -6.9], ry: 0.55, rz: 0.12 },
      { n: 'old_tyre', p: [-2.8, 0.09, -3.8], rx: H }, { n: 'old_tyre', p: [-6.2, 0.3, -3.5], rz: 0.22, ry: 0.5 }, { n: 'old_tyre', p: [-2.6, 0.25, -3.9], rx: H, ry: 0.8 },
      { n: 'metal_trash_can', p: [-10.2, 0, -3.7], ry: 0.9 }, { n: 'cardboard_box_01', p: [9.4, 0, -3.5], ry: 0.4, s: 1.5 }, { n: 'cardboard_box_01', p: [10.0, 0, -3.2], ry: -0.5, s: 1.4 },
      { n: 'barrel_03', p: [10.3, 0, -5.4] }, { n: 'barrel_03', p: [10.9, 0, -4.8], ry: 1 }, { n: 'old_military_crate', p: [-10.6, 0, -5.0], ry: 0.3 },
    ], { k: 0.82, tint: '#ffe9d6' });
    // (the third car is built by hand only where the covered one is missing)
    if (!real.children.length) k.at(-8.0, 0, -11.5, 0, 1.3, 0, () => saloon('#59262a', false));
    // The toppled street lamp, still trying; the leaning signal; the hydrant.
    k.at(5.2, 0, -3.3, 0, 0.25, 0, () => { k.cyl(stone, 4.2, 0, 0, 0.3, 0.24, 0.5, 14); k.bar(black, [4.1, 0.55, 0], [-0.2, 0.42, 0.5], 0.075, 12); k.bar(black, [-0.2, 0.42, 0.5], [-0.9, 0.62, 0.62], 0.05, 10); k.box(black, -1.15, 0.5, 0.66, 0.62, 0.14, 0.3); k.box(P('#ffe0b0', 'plain', 5, 1), -1.18, 0.48, 0.7, 0.46, 0.03, 0.2); });
    k.at(2.6, 0, -6.6, 0, 0, 0.2, () => { k.cyl(steel, 0, 0, 0, 0.1, 0.07, 4.6, 14); k.cyl(steel, 0, 0, 0, 0.17, 0.15, 0.5, 14); k.bar(steel, [0, 4.4, 0], [-1.7, 4.5, 0.2], 0.04, 8); });
    k.at(-7.6, 0, -2.9, 0, 0.4, 0.08, () => { const red: Paint = { ...P('#8e2a20', 'steel'), rough: 0.45 }; k.cyl(red, 0, 0, 0, 0.15, 0.135, 0.56, 18); k.cyl(red, 0, 0.03, 0, 0.2, 0.2, 0.05, 18); k.cyl(red, 0, 0.54, 0, 0.17, 0.17, 0.04, 18); k.add(new THREE.SphereGeometry(0.15, 16, 8, 0, 6.3, 0, 1.57), red, 0, 0.58, 0); k.cyl(red, 0, 0.7, 0, 0.035, 0.035, 0.07, 6); k.bar(red, [-0.24, 0.4, 0], [0.24, 0.4, 0], 0.06, 12); k.bar(red, [0, 0.36, 0], [0, 0.36, 0.22], 0.075, 12); });
    // The crater where the main broke, slabs of road pushed up around it, rubble in heaps with bent rods.
    const tar = P('#3c3a38', 'asphalt'), chunk = (sz: number, p: Paint, x: number, y: number, z: number) => { const g = new THREE.IcosahedronGeometry(sz, 1), A = g.getAttribute('position'), h = q() * 99; for (let i = 0; i < A.count; i++) { const n = Math.sin(Math.round(A.getX(i) / sz * 9) * 1.7 + Math.round(A.getY(i) / sz * 9) * 3.1 + Math.round(A.getZ(i) / sz * 9) * 5.3 + h) * 0.22 + 0.9; A.setXYZ(i, A.getX(i) * n, A.getY(i) * n, A.getZ(i) * n); } g.computeVertexNormals(); k.add(g, p, x, y, z, q() * 3, q() * 3, q() * 3, 1.25, 0.65, 1); };
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28; k.box(tar, 7.4 + Math.cos(a) * 1.3, -0.1, -5.2 + Math.sin(a) * 0.8, 0.9, 0.18, 0.7, Math.sin(a) * 0.6, a, -Math.cos(a) * 0.6); }
    for (let i = 0; i < (low ? 40 : 110); i++) { const heap = i % 3, a = q() * 6.28, d = 2.2 + q() * 1.6, x = heap ? (q() - 0.5) * 24 : Math.cos(a) * d + 0.4, z = heap ? -5.6 - q() * 5 : -5.2 + Math.sin(a) * 0.6, sz = 0.06 + q() * q() * (heap ? 0.5 : 0.4); chunk(sz, q() < 0.35 ? brick : stone, x, sz * 0.3, z); }
    for (let i = 0; i < 12; i++) { const x = (q() - 0.5) * 14, z = -7 - q() * 5; k.cable(rust, [x, 0, z], [x + (q() - 0.5) * 1.4, 0.5 + q() * 0.9, z + q() * 0.4], -0.12, 0.014); }
    // Traffic cones, a police barrier, cars and a truck down the road, the crews beyond them, lamps, wires.
    for (const [x, z] of [[-1.6, -6.2], [0.4, -7.0], [6.3, -4.4]] as const) { k.box(P('#1c1c1c', 'rubber'), x, 0, z, 0.36, 0.04, 0.36); k.cyl(P('#c2501c', 'plain'), x, 0.03, z, 0.13, 0.03, 0.62, 16); k.cyl(P('#c8c4b8', 'plain'), x, 0.3, z, 0.088, 0.066, 0.13, 16); }
    k.at(-1.2, 0, -8.2, 0, 0.12, 0, () => { for (const e of [-1.1, 1.1]) { k.bar(steel, [e, 0, -0.3], [e, 1.0, 0], 0.025, 5); k.bar(steel, [e, 0, 0.3], [e, 1.0, 0], 0.025, 5); } for (let i = 0; i < 8; i++) k.box(P(i % 2 ? '#c8c4b8' : '#a03020', 'plain'), -1.05 + i * 0.3, 0.76, 0.04, 0.3, 0.24, 0.03); });
    const car = (x: number, z: number, ry: number, c: string, tall = 0, rz = 0) => k.at(x, 0, z, 0, ry, rz, () => { k.box(P(c, 'steel'), 0, 0.3, 0, 4, 0.55 + tall, 1.7); k.box(glassP, tall ? 1.5 : -0.2, 0.85, 0, tall ? 1 : 2.0, 0.5 + tall * 0.4, 1.62); for (const s of [-1, 1]) k.cyl(P('#141414', 'rubber'), s * 1.25, 0, 0.75, 0.33, 0.33, 0.24, 12, Math.PI / 2); });
    car(4.9, -20, 0.5, '#6a6864', 0.8, 0.06); car(-5.2, -24, -0.5, '#4a3230', 0, 0.04); car(6.4, -31, 0.2, '#3a4048'); car(-6.3, -36, 1.2, '#4a4844');
    for (const [x, z] of [[-5.4, -46], [-1.2, -52], [5.6, -48], [2.4, -60], [-3.4, -62]]) car(x, z, 0.3, '#8a8a88', 0.9);
    for (const s of [-1, 1]) for (const z of [-14, -26, -40, -56]) { const lean = s > 0 && z === -26 ? 0.5 : 0; k.bar(black, [s * 9.2, 0, z], [s * (9.2 - lean * 5), 6.2 - lean * 3, z], 0.07); k.bar(black, [s * (9.2 - lean * 5), 6.2 - lean * 3, z], [s * (7.4 - lean * 6), 6.5 - lean * 5, z], 0.045); }
    k.cable(P('#0e0e0f', 'rubber'), [-10, 8.2, -8], [10, 7.4, -8], 1.0, 0.018); k.cable(P('#0e0e0f', 'rubber'), [-10, 9.4, -20], [10, 9.6, -20], 1.2, 0.02);
    this.put(k.build(bake));

    // ---- everything that moves
    const m = new SetKit(bin, u, this.low), hull = P('#5c5a54', 'rust'), iron = P('#2c2b29', 'steel');
    m.now = BODY; // a gantry on its feet: a long beam, a slung cab, stacks, a counterweight, three lamps on one side
    m.box(hull, 0, HIP_Y - 0.4, 0, 15, 1.8, 3.4); m.box(rust, 0, HIP_Y + 1.4, 0, 13, 0.5, 2.2); m.box(iron, -8.4, HIP_Y - 1.6, 0, 3, 3.4, 3.8);
    m.box(rust, 3.6, HIP_Y - 3.0, 0, 4.2, 2.6, 2.8); m.box(hull, 5.9, HIP_Y - 2.7, 0, 1, 1.7, 2.2); for (let i = 0; i < 3; i++) m.box(P('#ffe2b0', 'plain', 4.5), 6.45, HIP_Y - 2.5 + i * 0.5, 0.6 - i * 0.5, 0.12, 0.36, 0.5);
    for (let i = 0; i < 4; i++) m.box(P('#ffd098', 'plain', 1.0), 2.2 + i * 0.75, HIP_Y - 1.6, 1.42, 0.45, 0.5, 0.04);
    for (let i = 0; i < 3; i++) m.cyl(iron, -4.6 + i * 1.5, HIP_Y + 1.8, 0, 0.42, 0.34, 2.2 + i * 0.5, 8);
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) m.bar(iron, [-7 + i * 2, HIP_Y - 0.4, s * 1.75], [-6 + i * 2, HIP_Y + 1.4, s * 1.75], 0.12, 4);
    m.bar(iron, [2, HIP_Y + 1.6, 0], [2.6, HIP_Y + 6.2, 0], 0.3, 5); m.cyl(rust, -1.5, HIP_Y + 1.9, 0, 1.3, 1.1, 0.8, 10);
    for (let l = 0; l < 4; l++) {
      m.now = LEG + l * 2; m.box(l % 2 ? hull : rust, 0, -BONE, 0, 0.95, BONE, 1.1); m.cyl(iron, 0, -0.9, 0, 1.05, 1.05, 1.5, 12, Math.PI / 2); m.bar(P('#8a8a86', 'metal'), [0.75, -1, 0], [0.6, -BONE + 1, 0], 0.17, 6); m.box(iron, 0, -BONE * 0.62, 0, 1.3, 0.8, 1.35);
      m.now = LEG + l * 2 + 1; m.box(l % 2 ? rust : hull, 0, -BONE + 0.6, 0, 0.7, BONE - 0.6, 0.8); m.cyl(iron, 0, -0.75, 0, 0.85, 0.85, 1.4, 12, Math.PI / 2); m.cyl(iron, 0, -BONE, 0, 1.6, 0.9, 0.9, 10); m.bar(P('#8a8a86', 'metal'), [-0.6, -0.6, 0], [-0.7, -BONE + 1.4, 0], 0.13, 6);
    }
    m.now = BOOM; for (const [a, b] of [[0.5, 0.5], [0.5, -0.5], [-0.5, 0]]) m.bar(rust, [0, a, b], [13, a * 0.3, b * 0.3], 0.16, 4); for (let i = 0; i < 9; i++) { const w = 0.5 * (1 - i / 9 * 0.7), v = 0.5 * (1 - (i + 1) / 9 * 0.7); m.bar(iron, [i * 1.44, w, w], [(i + 1) * 1.44, -v, 0], 0.08, 3); m.bar(iron, [i * 1.44, -w, 0], [(i + 1) * 1.44, v, v], 0.08, 3); } m.cyl(iron, 0, -0.8, 0, 0.9, 0.9, 1.6, 10);
    m.now = HOOK; m.bar(iron, [0, 0, 0], [0, -5.4, 0], 0.07, 4); m.box(rust, 0, -6.4, 0, 1.3, 1, 1); for (const s of [-1, 1]) { m.bar(iron, [s * 0.5, -6.2, 0], [s * 1.3, -7.4, 0], 0.22, 5); m.bar(iron, [s * 1.3, -7.4, 0], [s * 0.3, -8.5, 0], 0.18, 5); }
    m.now = SLAB; m.box(P('#5c564e', 'concrete'), 0, -1, 0, 3.4, 2.2, 0.7); m.box(P('#141210'), -0.7, -0.6, 0.36, 0.8, 1, 0.04); m.box(P('#141210'), 0.8, -0.6, 0.36, 0.8, 1, 0.04);
    m.now = VAN; m.box(P('#a8a8a4', 'steel'), 0, 0.5, 0, 5, 2, 2); m.box(P('#8a2a20', 'plain'), 0, 1.1, 1.01, 5, 0.3, 0.02); m.box(P('#0e1112', 'glass'), 1.9, 1.5, 0, 1.22, 0.8, 2.03); for (const s of [-1, 1]) m.cyl(P('#120e14'), s * 1.6, 0.06, 0.9, 0.42, 0.42, 0.3, 12, Math.PI / 2); m.box(P('#ffe8c0', 'plain', 5), 2.52, 0.8, 0.5, 0.06, 0.25, 0.4);
    m.now = SIGN; m.box(P('#8a6a24', 'steel'), 0, -1.12, 0, 0.36, 1.1, 0.24); for (const [y, c, g] of [[-0.24, '#ff3b2a', 4], [-0.57, '#1c1408', 0], [-0.9, '#0a140e', 0]] as const) { m.cyl(P(c, 'plain', g, g ? 1 : 0), 0, y - 0.01, 0.12, 0.105, 0.105, 0.02, 18, Math.PI / 2); m.add(new THREE.CylinderGeometry(0.13, 0.13, 0.17, 14, 1, true, 1.57, 3.14).rotateX(Math.PI / 2), P('#141414', 'steel'), 0, y, 0.2, 0, 0, 1.57); }
    this.put(m.build({ ...bake, occ: undefined, lamps: [{ p: [6, HIP_Y - 3, 3], c: '#ffd9a0', r: 3, k: 0.8 }], free: true, amb: 0.16, key: '#c89468', keyK: 0.35, dir: new THREE.Vector3(-0.3, 0.6, -0.4) }, undefined, this.parts.m));

    // ---- a cracked advertising screen that will not die
    this.put(panels(bin, u, [{ p: [11.4, 6.5, -6.72], w: 3.6, h: 2.5, mode: 0, seed: 0 }], BROKEN, { uMarks: { value: markStrip(bin, cast.marks) }, uShow: this.screen }, false, 'uniform sampler2D uMarks; uniform vec4 uShow;'));

    // Smoke columns between the ruins, fires that grow, water from the broken main.
    const soot = '#0c0a09', warm = '#2c1c14';
    this.flows = this.put(plumes(bin, u, [
      { p: [-26, 5, -76], w: 20, h: 42, foot: 0.22, lo: '#33201a', hi: '#14110f', a: 0.85, v: 3.2, lean: 9 }, { p: [24, 5, -70], w: 15, h: 34, foot: 0.2, lo: '#3c2016', hi: '#15110f', a: 0.85, v: 3, lean: 8 },
      { p: [-4.8, 1.2, -5.4], w: 3.4, h: 6.5, foot: 0.3, lo: warm, hi: soot, a: 0.6, v: 2.2, lean: 1.2 }, { p: [9.5, 4.5, -29], w: 6, h: 13, foot: 0.3, lo: warm, hi: '#14100e', a: 0.8, v: 2.4, lean: 3 },
      { p: [-11.5, 0, -26], w: 5, h: 7, foot: 0.5, lo: '#ffa030', hi: '#c02808', a: 0.9, v: 5, light: 1 }, { p: [11, 0, -21], w: 6, h: 6.5, foot: 0.5, lo: '#ffa030', hi: '#c02808', a: 0.9, v: 5, light: 1 },
      { p: [-3, 0, -34], w: 8, h: 5, foot: 0.6, lo: '#ff9828', hi: '#b02408', a: 0.9, v: 4, light: 1 }, { p: [6.5, 0, -12.5], w: 4, h: 3.6, foot: 0.6, lo: '#ffb040', hi: '#d03008', a: 0.9, v: 4, light: 1 },
      { p: [7.4, 0, -5.2], w: 1.5, h: 4.6, foot: 0.25, lo: '#6a7078', hi: '#4a4e54', a: 0.4, v: 7, light: 0.1 },
    ]));
    if (!low) this.put(haze(bin, u, [{ y: 0, z: -130, w: 270, h: 24, c: '#4a2e1c', a: 0.6, v: 0.002 }, { y: 0, z: -66, w: 140, h: 9, c: '#33241a', a: 0.55, v: 0.004 }, { y: 0, z: -22, w: 60, h: 3.4, c: '#2a211b', a: 0.45, v: 0.008 }]));
    this.lights(points);

    // Both ends: concrete road blocks, one behind the other, with a wrecked bus shelter and lamps on them.
    this.barriers(bake, (b, side) => {
      const jersey = (p: Paint, z: number, t: number) => { const sh = new THREE.Shape(); ([[-0.3, 0], [-0.3, 0.12], [-0.18, 0.34], [-0.1, 0.84], [0.1, 0.84], [0.18, 0.34], [0.3, 0.12], [0.3, 0]] as const).forEach(([a, h], i) => (i ? sh.lineTo(a, h) : sh.moveTo(a, h))); b.add(new THREE.ExtrudeGeometry(sh, { depth: 2, bevelEnabled: false, steps: 3 }), p, 0, 0, z - 1, 0, t, 0); };
      for (let i = 0; i < 5; i++) { jersey(P('#8f8a80', 'concrete'), -5.2 + i * 2.1, i % 2 ? 0.05 : -0.04); b.box(P(i % 2 ? '#a8501e' : '#b8b2a4', 'plain'), -side * 0.135, 0.5, -5.2 + i * 2.1, 0.012, 0.2, 1.9, 0, 0, side * -0.16); }
      for (const z of [-3.1, 1.1]) { b.box(black, 0, 0.84, z, 0.16, 0.12, 0.16); b.cyl(P('#ff9a2c', 'plain', 3, 0.8), 0, 0.96, z, 0.07, 0.07, 0.12, 12); }
    });

    const lines = tex(bin, 1024, 512, (g, W, H) => { // what is painted on the road, and what has been spilled on it
      const q2 = rng(9); g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(176,172,160,.8)'; for (let i = 0; i < 13; i++) g.fillRect(i * W / 13 + 14, H * 0.1, 44, H * 0.4); g.fillRect(0, H * 0.62, W, 16);
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 3600; i++) { g.fillStyle = `rgba(0,0,0,${q2() * 0.8})`; g.fillRect(q2() * W, H * 0.08 + q2() * H * 0.6, 1 + q2() * 11, 1 + q2() * 6); }
      g.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 16; i++) { const x = q2() * W, y = q2() * H, R = 20 + q2() * 70, gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, 'rgba(8,7,6,.7)'); gr.addColorStop(1, 'rgba(8,7,6,0)'); g.fillStyle = gr; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
      g.lineCap = 'round'; for (const [x, y, a] of [[300, 300, 0.2], [420, 330, 0.25], [700, 200, -0.3]] as const) for (let k2 = 0; k2 < 2; k2++) { g.strokeStyle = 'rgba(6,6,6,.5)'; g.lineWidth = 9; g.beginPath(); g.moveTo(x, y + k2 * 52); g.quadraticCurveTo(x + 160, y + k2 * 52 + a * 200, x + 330, y + k2 * 52 + a * 520); g.stroke(); }
      for (let i = 0; i < 16; i++) { let x = q2() * W, y = q2() * H, a = q2() * 6.28; for (let j2 = 0; j2 < 26; j2++) { a += (q2() - 0.5) * 1.1; const nx = x + Math.cos(a) * 14, ny = y + Math.sin(a) * 10; g.strokeStyle = 'rgba(5,5,5,.85)'; g.lineWidth = 3.4 - j2 * 0.1; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny; } }
    }, false);
    this.ground({ litter: { seed: 71, n: 1500, clump: 0.62, edges: 0.5, area: [-16, 16, -6.4, 3.2], avoid: [[-4.7, -4.9, 2.4], [5.6, -9.6, 2.4]], bits: [{ surf: 'worn_asphalt', tint: '#4a4846', size: [0.015, 0.15], flat: 0.35, share: 7 }, { surf: 'concrete_floor_worn_001', tint: '#64605a', size: [0.012, 0.11], flat: 0.25, share: 6 }, { surf: 'red_brick_03', tint: '#5a443c', size: [0.02, 0.09], flat: 0.35, share: 2 }, { surf: 'rusty_metal_02', tint: '#4c3c32', size: [0.012, 0.05], flat: 0.1, long: 5, share: 1 }, { surf: 'painted_concrete', tint: '#8c887e', size: [0.02, 0.08], flat: 0.97, share: 2 }] }, surf: 'worn_asphalt', size: 2.2, tint: '#3e3e3f', rough: 0.9, sheen: 0.8, wet: 0.5, puddles: 0.8, print: { map: lines, w: 22, d: 11, x: 0, z: -1.6, rough: 0.8 }, zFar: -130, open: true, mirrors: [
      { p: [-8.93, 6.5, -5.7], c: '#ffcf98', r: 0.24, k: 260 }, { p: [-4.7, 1.2, -4.6], c: '#ff8a3c', r: 0.7, k: 7 }, { p: [9.7, 5.55, -3.5], c: '#e4ecf8', r: 0.2, k: 260 }, { p: [4.0, 0.55, -2.6], c: '#ffe0b0', r: 0.12, k: 120, b: 2 }, { p: [1.0, 4.2, -6.4], c: '#ff3b2a', r: 0.1, k: 160, b: 2 }, { p: [3, 9, -120], c: '#a85a28', r: 9, k: 0.3 },
    ] }, bake);
    this.embers = this.drift({ n: 150, c: '#ff8a30', k: 4, box: [-11, 0, -7, 11, 7, 3], v: [0.7, 0.9, 0.1], swirl: 0.3, size: 0.022 });
    this.paper = this.drift({ n: 90, c: '#fff', k: 0.4, box: [-13, 0, -9, 13, 7, 2], v: [1.8, -0.25, 0.1], swirl: 0.5, size: 0.09, flakes: ['#1c1a18', '#5a544c', '#8a8070'] });

  }

  protected live(f: ArenaFrame) {
    const { glow, soft, dim, time: t, dt, mood } = f, worse = step01(0.3, 1.9, mood.heat), P2 = this.parts, m = this.low ? 0.45 : 1;
    const fl = 0.8 + 0.2 * Math.sin(t * 13) * Math.sin(t * 7.3), bad = Math.sin(t * 23) * Math.sin(t * 5.1) > -0.25 && Math.sin(t * 1.3) > -0.7 ? 1 : 0.08;
    this.u.uPulse.value = bad;
    // Everything that burns lights the street: it grows with the fight, and never holds still.
    this.u.uLampB.value.copy(this.fire).lerp(this.fireHot, 0.25).multiplyScalar(fl * (0.16 + 0.42 * worse) * (1 - 0.6 * mood.hush)); this.u.uMain.value = 1 - 0.25 * worse; this.key = 1 - 0.1 * worse;
    const on = this.flows.on, gust = 0.8 + 0.2 * Math.sin(t * 0.9);
    on[4] = 0.35 + 0.65 * worse; on[5] = 0.12 + 0.88 * worse; on[6] = worse * gust; on[7] = step01(0.8, 1.9, mood.heat) * gust; on[8] = 0.75 + 0.25 * Math.sin(t * 2.7) * Math.sin(t * 1.1);
    this.embers.amount = 0.35 + 0.65 * worse; this.paper.amount = 0.45 + 0.55 * worse; this.paper.v.x = 1.8 + 3 * worse; this.embers.v.x = 0.7 + 1.6 * worse;
    // Fire on the wreck.
    if (dim > 0.5) { glow.emit(FLAME, -4.9, 1.1, -4.8, times((22 + 14 * worse) * m, dt), this.fire, 0); glow.emit(FLAME, -4.7, 1.3, -4.7, times(12 * m, dt), this.fireHot, 0, 0.6); glow.emit(EMBER, -4.8, 1.8, -4.7, times(9 * m, dt), this.fire); }
    // The hydrant arcs over the pavement; the main throws a fountain.
    glow.emit(SPRAY, -7.5, 0.7, -2.9, times(60 * m, dt), this.water, 0.35); glow.emit(SPRAY, 7.4, 0.3, -5, times(46 * m, dt), this.water, 1.9); soft.emit(MIST, -5.2, 0.2, -2.9, times(4 * m, dt), this.water); soft.emit(MIST, 7.4, 0.4, -4.6, times(5 * m, dt), this.water);
    glow.put(CELL.dot, -4.8, 1.5, -4.4, 4.5 * fl, 3.6 * fl, 0, this.fire, 0.2 * dim); if (worse > 0.02) { glow.put(CELL.dot, 9, 2, -20, 14, 9, 0, this.fire, 0.12 * worse * fl * dim); glow.put(CELL.dot, -9, 3, -25, 16, 11, 0, this.fire, 0.14 * worse * fl * dim); }
    if (bad < 0.5 && Math.random() < dt * 9) glow.emit(BURST, 4.05, 0.5, -2.5, 7, this.lampC, Math.PI / 2, 0.45);
    // The signal hangs from one wire.
    this.swingV += (-this.swing * 18 - this.swingV * 0.9 + Math.sin(t * 1.1) * 0.7 * (1 + worse)) * dt; this.swing += this.swingV * dt;
    P2.set(SIGN, 0.75, 4.95, -6.2, 0, 0, this.swing - 0.1);
    this.screen.value.set(mood.crown > 0.2 ? 1 + mood.crownWho : 0, bad, worse, 0);

    this.beams.add(-8.93, 6.5, -5.7, 0.2, -1.6, 0, 0.4, 2.6, this.amber, 0.11 * dim, 1.1); this.beams.add(9.6, 5.5, -3.5, 0.2, 3.6, 0, 0.4, 2.0, this.glass, 0.08 * dim, 1.1);
    this.falling(f, worse);
    this.crews(f);
    this.stride(f, worse);
    for (const s of SIDES) if (this.went[s < 0 ? 0 : 1] < 0.9) this.gas(f, s, this.went[s < 0 ? 0 : 1]);
    if (this.flash > 0) { const q = this.flash * this.flash * 0.16; this.u.uFlash.value.setRGB(q * 1.5, q * 0.8, q * 0.35); this.gain = this.flash * 0.4; } else { this.u.uFlash.value.setRGB(0, 0, 0); this.gain = 0; }
  }

  /** The leak at the end of the crossing burns off in one breath, between the road blocks and in front of them. */
  private gas(f: ArenaFrame, side: number, t: number) {
    const { glow, soft, dt, dim } = f, n = this.low ? 0.45 : 1, k = Math.max(0, 1 - t / 0.5), x = side * (WALL - 0.45);
    if (k > 0) {
      glow.emit(GUST, x, 0.35, 0.05, times(70 * k * n, dt), this.fire, 0, 1.1); glow.emit(GUST, x + side * 0.2, 0.3, -0.5, times(40 * k * n, dt), this.fireHot, 0, 0.8); glow.emit(EMBER, x, 0.8, 0, times(60 * k * n, dt), this.fireHot, 1.57, 1.6);
      glow.put(CELL.dot, x, 1.4, 0.2, 5.2 * k + 1, 5.6 * k + 1, 0, this.fire, 0.45 * k * dim, 1.3);
    }
    if (t > 0.15) soft.emit(SMOKE, x, 1.6, -0.6, times(7 * n, dt), SOOT, 1.57, 0.5);
  }

  /** A tower on the left loses a piece now and then. */
  private falling(f: ArenaFrame, worse: number) {
    const s = this.slab, { glow, soft, dt } = f;
    if (s.y < 0) { this.parts.hide(SLAB); if ((s.t -= dt) < 0) { s.y = 13 + Math.random() * 3; s.x = between(-10.6, -9.2); s.v = 0; s.r = Math.random() * 3; soft.emit(FAR_DUST, s.x - 1, s.y, -27, 5, this.dustC, 0, 0.5); glow.emit(FAR_SPARK, s.x, s.y, -26, 6, this.fire, 0, 0.35); } return; }
    s.v += 11 * dt; s.y -= s.v * dt; s.x += dt * 1.1; s.r += dt * 1.7;
    this.parts.set(SLAB, s.x, Math.max(0, s.y), -25.5, s.r * 0.5, s.r * 0.3, s.r);
    if (Math.random() < dt * 14) soft.emit(FAR_DUST, s.x, s.y + 1, -25.6, 1, this.dustC, 1.57, 0.25);
    if (s.y < 0) { soft.emit(FAR_DUST, s.x, 0.5, -25, this.low ? 6 : 13, this.dustC, 1.57, 0.75); glow.emit(FAR_SPARK, s.x, 0.6, -25, 10, this.fire, 1.57, 0.5); this.rumble = Math.max(this.rumble, 0.3); s.t = between(5, 12) - 4 * worse; }
  }

  /** An ambulance crosses at the next corner now and then. */
  private crews(f: ArenaFrame) {
    const v = this.van, { glow, dt, dim, time: t } = f;
    if (Math.abs(v.x) > 30) { this.parts.hide(VAN); if ((v.t -= dt) < 0) { v.dir = Math.random() < 0.5 ? 1 : -1; v.x = -v.dir * 29; v.t = between(9, 18); } return; }
    v.x += v.dir * dt * 13; this.parts.set(VAN, v.x, 0.04 * Math.abs(Math.sin(t * 9)), -29.5, 0, v.dir > 0 ? 0 : Math.PI, 0);
    const s = Math.sin(t * 16) > 0; glow.put(CELL.dot, v.x + (s ? -0.7 : 0.7), 2.75, -28.8, 2.6, 2.6, 0, s ? this.blue : this.red, 0.5 + 0.5 * dim, 2.4); glow.put(CELL.dot, v.x, 1.6, -29, 9, 5, 0, s ? this.blue : this.red, 0.12 * dim); this.beams.add(v.x + v.dir * 2.6, 1, -28.6, 0.2, v.x + v.dir * 12, 0.4, -27, 1.6, this.lampC, 0.14 * dim, 1);
  }

  /** The Strider walks: feet stay where they are planted, knees follow, every footfall is felt. */
  private stride(f: ArenaFrame, worse: number) {
    const w = this.walk, { glow, soft, dt, dim, time: t, mood } = f, P2 = this.parts, slow = mood.crown > 0.4 ? 0.25 : 1;
    const v = STEP / (BEAT * 0.66); w.t += dt * slow; w.x += w.dir * v * dt * slow;
    if (Math.abs(w.x - 6) > 34) w.dir = -Math.sign(w.x - 6);
    w.z += ((-94 + 34 * worse) - w.z) * Math.min(1, dt * 0.25);
    const bob = 0.35 * Math.sin((w.t / BEAT) * 12.566), y = bob - 0.6, roll = 0.015 * Math.sin((w.t / BEAT) * 6.283), face = w.dir > 0 ? 0 : Math.PI;
    P2.set(BODY, w.x, y, w.z, 0, face * 0.999, roll);
    const cs = w.dir;
    for (let l = 0; l < 4; l++) {
      const front = l < 2 ? 1 : -1, near = l % 2 ? 1 : -1, ph = (w.t / BEAT + GAIT[l]) % 1;
      let fx: number, lift = 0;
      if (ph < 0.66) fx = STEP * (0.5 - ph / 0.66); else { const s = (ph - 0.66) / 0.34, e = s * s * (3 - 2 * s); fx = STEP * (e - 0.5); lift = Math.sin(s * Math.PI) * 3.4; }
      const hx = front * HIP_X, hy = HIP_Y + y, dx = fx * 0.9 + front * 1.4, dy = lift - hy + 0.2, D = Math.min(BONE * 2 - 0.05, Math.hypot(dx, dy)), a = Math.atan2(dx, -dy), bend = Math.acos(D / (2 * BONE)) * front;
      // Thigh and shin as angles from straight down, in the plane it walks in.
      const th = a + bend, kx = hx + Math.sin(th) * BONE, ky = hy - Math.cos(th) * BONE, sh = a - bend;
      P2.set(LEG + l * 2, w.x + hx * cs, hy, w.z + near * 2.4, 0, 0, th * cs); P2.set(LEG + l * 2 + 1, w.x + kx * cs, ky, w.z + near * 2.4, 0, 0, sh * cs);
      const was = w.feet[l]; w.feet[l] = ph;
      if (was > 0.9 && ph < 0.2) { const X = w.x + (hx + dx) * cs; soft.emit(FAR_DUST, X, 0.6, w.z + 3, this.low ? 5 : 11, this.dustC, 1.57, 1); if (near > 0) this.rumble = Math.max(this.rumble, 0.24 + 0.2 * worse); }
    }
    this.boom += ((0.5 + 0.35 * Math.sin(t * 0.17) - 0.4 * worse) - this.boom) * Math.min(1, dt); const ba = this.boom, bx = 2.4, by = HIP_Y + 2.2;
    P2.on(BODY, BOOM, bx, by, 0, 0, 0, ba); P2.on(BODY, HOOK, bx + Math.cos(ba) * 13, by + Math.sin(ba) * 13, 0, 0, 0, 0.12 * Math.sin(t * 0.9) - roll);
    // Its lamps: they turn to the fight when it gets close, or when somebody calls down a Crown Art.
    w.look += ((worse > 0.7 || mood.crown > 0.3 || Math.sin(t * 0.13) > 0.75 ? 1 : 0) - w.look) * Math.min(1, dt * 0.9);
    const ex = w.x + 6.6 * cs, ey = HIP_Y - 2 + y, L = w.look;
    this.beams.add(ex, ey, w.z + 1, 0.5, ex + (cs * 34) * (1 - L) + (mood.crownX * mood.crown * 2 - ex) * L, 4 * (1 - L), (w.z + 10) * (1 - L) - 12 * L, 4, this.amber, 0.15 * (0.4 + 0.6 * dim), 0.9);
    glow.put(CELL.dot, ex, ey, w.z + 2.4, 5 + 5 * L, 4.4 + 4.5 * L, 0, this.amber, 0.6, 2); if (Math.sin(t * 3) > 0.7) glow.put(CELL.dot, w.x + 2.6 * cs, HIP_Y + 6.4 + y, w.z, 1.6, 1.6, 0, this.red, 1, 2.5);
    if (!this.low) for (let i = 0; i < 3; i++) soft.emit(FAR_DUST, w.x + (-4.6 + i * 1.5) * cs, HIP_Y + 4.4 + y, w.z, times(0.8, dt), SOOT, 1.57, 0.45);
  }

  cue(c: Cue, x: number, f: ArenaFrame) {
    if (c === 'ko') { this.flash = 1.1; const X = x < 0 ? 13 : -13; for (const [dx, y, z] of [[0, 5, -40], [X * 0.8, 8, -70], [-X, 4, -34]]) { f.glow.emit(FAR_FIRE, X + dx, y, z, this.low ? 7 : 16, this.fire, 1.57, 1.1); f.glow.emit(FAR_FIRE, X + dx, y, z + 1, 6, this.fireHot, 1.57, 0.8); f.glow.emit(FAR_SPARK, X + dx, y, z, 16, this.fireHot, 1.57, 1.2); f.soft.emit(FAR_DUST, X + dx, y - 2, z + 2, 9, this.dustC, 1.57, 1.3); } this.rumble = 0.6; this.slab.t = Math.min(this.slab.t, 0.2); }
    if (c === 'crown') { this.slab.t = Math.min(this.slab.t, 0.3); f.glow.emit(EMBER, -4.8, 1.4, -4.6, 26, this.fireHot, 1.57, 2); }
    if (c === 'round') { this.van.t = 0; this.van.x = 99; }
  }
  shake(x: number, s: number, f: ArenaFrame) { super.shake(x, s, f); this.swingV += (x < 1 ? 1 : -1) * s * 4; }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.swingV += side * 8; f.glow.emit(GLASS, side * 10.5, 2.6, -5.6, this.low ? 12 : 30, this.glass, side < 0 ? 0.4 : 2.7, 1.1); }
  hazard(side: number, f: ArenaFrame) {
    super.hazard(side, f);
    this.flash = Math.max(this.flash, 0.7);
    const x = side * (WALL - 0.4), away = side < 0 ? 0.9 : Math.PI - 0.9;
    f.glow.emit(GUST, x, 0.4, 0, this.low ? 6 : 14, this.fireHot, 0, 1.2); f.glow.emit(GLASS, x, 1.2, 0.1, this.low ? 8 : 20, this.glass, away, 1.1); f.glow.emit(BURST, x, 0.6, 0.1, this.low ? 8 : 20, this.fireHot, away, 1.2);
  }
  play(i: number) { if (i === 0) { this.walk.x = -6; this.walk.dir = 1; } else if (i === 1) this.slab.t = 0; else if (i === 2) { this.van.x = 99; this.van.t = 0; } }
}
const SOOT = C('#171412');

/** An advertising panel with half its rows gone: a washed-out picture, dead cells, somebody's mark during an art. */
const BROKEN = /* glsl */ `
  float t = uTime, row = floor(q.y * 14.0), dead = step(0.6, hash1(row * 3.1 + floor(t * 0.5))); q.x += (hash1(row + floor(t * 9.0)) - 0.5) * 0.2 * step(0.86, hash1(row * 1.3 + floor(t * 5.0)));
  vec3 c = mix(vec3(0.05, 0.07, 0.09), vec3(0.32, 0.28, 0.22), smoothstep(-1.0, 1.0, q.y)); float d = length(q * vec2(0.8, 1.0)); c = mix(c, vec3(0.5, 0.42, 0.3), fill(d - 0.42)); c = mix(c, vec3(0.08, 0.1, 0.1), fill(abs(q.y + 0.6) - 0.12));
  if (uShow.x > 0.5) { vec2 p = q * 0.5 + 0.5; float m = texture2D(uMarks, vec2((clamp(p.x, 0.0, 1.0) + uShow.x - 1.0) * 0.25, p.y)).a; c = vec3(0.02) + uCrown.rgb * m * 1.4; }
  vec2 g = fract(q * vec2(36.0, 36.0)); c *= 0.45 + 0.55 * step(0.15, g.x) * step(0.15, g.y); c *= mix(1.0, 0.03, dead) * (0.25 + 0.75 * uShow.y);
  float cr = abs(texture2D(uNoise, q * 0.11 + 0.2).r - 0.5); c *= smoothstep(0.0, 0.012, cr); return c * 1.1;`;
