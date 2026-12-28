/** What every stage is put together from: shared materials, particle styles, and the plumbing between mood, wind and set. */
import * as THREE from 'three';
import { dress, farView, type DressLook, type Placed, type View, type ViewLook } from '../scans';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { FinishLook } from '../../../../platform/render/film';
import { STAGE_HALF } from '../../sim/types';
import type { Arena, ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { Bin } from '../bin';
import { Beams, beacons, type Beacon, type Beacons } from '../scenery';
import { envLod, placeLight, surfaceArrays, type PlaceLight } from '../realkit';
import { scatter } from '../scatter';
import { CELL, type Style } from '../sprites';
import { SetKit, drift, floor, stageUniforms, type Bake, type Drift, type DriftLook, type FloorLook, type Kind, type Paint, type StageUniforms } from '../stagekit';

export const C = (s: string) => new THREE.Color(s);
export const P = (c: string, kind: Kind = 'concrete', glow = 0, pulse = 0): Paint => ({ c, kind: glow ? 'plain' : kind, glow, pulse });
export const WALL = STAGE_HALF + 0.75;
/** Half the picture's height over distance (the camera's lens). */
const LENS = Math.tan(18 * Math.PI / 180);

export const STEAM: Style = { cell: CELL.smoke, size: 0.7, grow: 4, life: 2.6, speed: 0.5, spread: 0.7, up: 1.1, drag: 0.4, alpha: 0.16, spin: 0.5, jitter: 0.1, fade: 0.8 };
export const JET: Style = { cell: CELL.smoke, size: 0.35, grow: 6, life: 1.1, speed: 5, spread: 0.35, up: 0, drag: 2, alpha: 0.3, spin: 1, jitter: 0.08, fade: 0.9 };
export const SMOKE: Style = { cell: CELL.smoke, size: 1.3, grow: 4.0, life: 4.2, speed: 0.5, spread: 0.6, up: 1.5, drag: 0.15, alpha: 0.85, spin: 0.4, jitter: 0.25, fade: 0.8 };
export const FLAME: Style = { cell: CELL.fire, size: 0.95, grow: 0.7, life: 0.55, speed: 0.3, spread: 1, up: 2.2, drag: 0.4, alpha: 0.34, aim: 1, jitter: 0.42, hot: 2.6 };
export const EMBER: Style = { cell: CELL.dot, size: 0.03, grow: 0.5, life: 1.8, speed: 0.9, spread: 1.4, up: 2, drag: 0.3, vz: 0.6, jitter: 0.4, hot: 5 };
export const SPRAY: Style = { cell: CELL.streak, size: 0.045, life: 1.1, speed: 2.4, spread: 0.35, up: 7.6, grav: -13, drag: 0.1, alpha: 0.5, vz: 0.6, streak: 0.07, jitter: 0.05 };
export const MIST: Style = { cell: CELL.smoke, size: 0.8, grow: 2, life: 0.9, speed: 0.8, up: 0.8, grav: -2, alpha: 0.2, spin: 0.5, jitter: 0.3 };
export const FALL: Style = { cell: CELL.smoke, size: 0.35, grow: 3.4, life: 1.5, speed: 0.4, up: -0.6, grav: -3, drag: 0.8, alpha: 0.4, spin: 1, jitter: 1.5, vz: 0.5 };
export const FALL_SPARK: Style = { cell: CELL.streak, size: 0.02, life: 0.9, speed: 1.8, up: -0.5, grav: -10, drag: 0.2, streak: 0.05, jitter: 0.7, hot: 5, floor: true };
export const BURST: Style = { cell: CELL.streak, size: 0.024, life: 0.5, speed: 8, spread: 2.2, grav: -10, drag: 1, streak: 0.045, hot: 5, floor: true, vz: 1.5 };
/** Broken glass: bright splinters that bounce. */
export const GLASS: Style = { cell: CELL.shard, size: 0.07, life: 1.1, speed: 6, spread: 2.4, up: 1.5, grav: -13, drag: 0.4, spin: 12, hot: 1.6, floor: true, vz: 2, jitter: 0.6 };
/** Far, big versions, for things that happen between the towers. */
export const FAR_DUST: Style = { cell: CELL.smoke, size: 3, grow: 3.6, life: 3.4, speed: 5, spread: 2.6, up: 1.6, drag: 1.4, alpha: 0.55, spin: 0.3, jitter: 1, fade: 0.8 };
export const FAR_FIRE: Style = { cell: CELL.fire, size: 3.6, grow: 2.4, life: 1.2, speed: 13, spread: 3, up: 6, drag: 1.6, alpha: 0.42, spin: 1.5, jitter: 2.4, hot: 1.3 };
export const FAR_SPARK: Style = { cell: CELL.streak, size: 0.35, life: 1.1, speed: 24, spread: 3, up: 8, grav: -22, drag: 0.6, streak: 0.07, hot: 5, jitter: 0.8 };

export const SIDES = [-1, 1] as const;
/** How many times something that happens `rate` times a second happens now (random, no memory needed). */
export const times = (rate: number, dt: number) => { const v = rate * dt, n = Math.floor(v); return n + (Math.random() < v - n ? 1 : 0); };
export const between = (a: number, b: number) => a + Math.random() * (b - a);
export const step01 = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
export const finish = (o: Partial<FinishLook> = {}): FinishLook => ({ saturation: 1.16, contrast: 1.24, warmth: 0, vignette: 0.34, grain: 0.03, motionBlur: 0, bloom: 0.2, steady: true, curve: 'soft', smallGlow: true, ...o });

/** Matrices of the moving parts of a set, and a cheap way to write them. */
export class Parts {
  readonly m: THREE.Matrix4[];
  private p = new THREE.Vector3(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private s = new THREE.Vector3();
  constructor(n: number) { this.m = Array.from({ length: n }, () => new THREE.Matrix4()); }
  set(i: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) { this.m[i].compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(s, s, s)); }
  /** Place part `i` relative to part `of`. */
  on(of: number, i: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) { this.set(i, x, y, z, rx, ry, rz, s); this.m[i].premultiply(this.m[of]); }
  hide(i: number) { this.m[i].makeScale(0, 0, 0); }
}

export abstract class Base implements Arena {
  readonly group = new THREE.Group();
  readonly bin = new Bin();
  readonly u: StageUniforms = stageUniforms(this.bin);
  readonly low: boolean;
  readonly rich: boolean;
  abstract look: ArenaLook;
  rumble = 0;
  gain = 0;
  key = 1;
  light!: PlaceLight;
  protected kick = [{ value: 0 }, { value: 0 }];
  protected bits: Drift[] = [];
  protected flash = 0;
  /** Seconds since what stands at the left and at the right end went off; 99 = not lately. A stage draws the second after it in `live`. */
  protected went = [99, 99];
  protected beams: Beams;
  protected lamps: Beacons | null = null;
  /** Things that fall when the place shakes: from how high, how far back, and whether sparks come with it. */
  protected shed = { y: 5.5, z: -3, sparks: 6, dust: C('#8b8078'), spark: C('#ffc27a') };

  constructor(protected core: RenderCore, protected cast: Cast) {
    this.low = core.preset.name === 'low';
    this.rich = core.preset.name === 'high' || core.preset.name === 'ultra';
    this.beams = new Beams(this.bin, this.u, this.low ? 0 : 28); // no shafts of light on Low
    this.group.add(this.beams.mesh);
  }
  /** First thing a stage does: photographed surfaces and the light of its place. */
  protected daylight() {
    const { u, look } = this, s = surfaceArrays(); this.light = placeLight(this.core, look.place, look.grade);
    u.uSurfA.value = s.a; u.uSurfB.value = s.b; u.uEnv.value = this.light.env; u.uEnvK.value.set(this.light.env ? look.envK : 0, envLod(this.light.env));
    return this.light;
  }
  protected put<T extends THREE.Object3D>(o: T): T { this.group.add(o); return o; }
  /** Real things: props scanned from real objects, lit like the fighters (`scans.ts`). */
  protected dress(list: Placed[], look: DressLook = {}) { return this.put(dress(this.bin, list, look)); }
  /** The far end of the place, from a photograph. */
  protected far(name: View, o: ViewLook) { const v = farView(this.bin, this.u, name, o); if (v) this.put(v); return v; }
  private fogs = [new THREE.Color(), new THREE.Color()];
  /** `hot`: the colour of the haze at the climax. */
  protected fog(c: string, start: number, k: number, hot = c) { this.fogs[0].set(c); this.fogs[1].set(hot); this.u.uFog.value.set(c); this.u.uFogK.value.set(start, k); }
  /** The ground, once it is laid: the mirror in it must not show itself. */
  floor: THREE.Mesh | null = null;
  protected ground(f: FloorLook, b: Bake) { this.floor = this.put(floor(this.core, this.bin, this.u, f, b)); this.floor.userData.shine = f.wet + f.puddles + (f.metal ?? 0) * 0.5; this.floor.userData.bake = b; this.floor.userData.wet = f.open ? Math.min(1, f.wet + f.puddles * 0.6) : 0; /* (for the light on the heroes) */ if (f.litter) this.put(scatter(this.core, this.bin, this.u, this.floor, f.litter)); }
  protected drift(o: DriftLook) { const d = drift(this.bin, this.u, { ...o, n: Math.round(o.n * (this.low ? 0.35 : this.rich ? 1.4 : 1)) }); this.bits.push(d); return this.put(d); }
  protected lights(list: Beacon[]) { this.lamps = this.put(beacons(this.bin, this.u, list)); return this.lamps; }
  /** Both ends: `make` builds the left barrier around x = 0; the right one is its mirror image. */
  protected barriers(b: Bake, make: (k: SetKit, side: number) => void) {
    for (const side of [-1, 1]) { const k = new SetKit(this.bin, this.u, this.low); k.at(side * WALL, 0, 0, 0, 0, 0, () => make(k, side)); this.put(k.build(b, this.kick[side < 0 ? 0 : 1])); }
  }

  update(f: ArenaFrame) {
    const u = this.u, m = f.mood, h = this.core.pixelHeight / (2 * LENS);
    u.uTime.value = f.time % 3600;
    u.uHeat.value = m.heat; u.uFog.value.copy(this.fogs[0]).lerp(this.fogs[1], step01(0.5, 2, m.heat));
    const k = m.crown * 0.3; u.uCrown.value.set(m.crownC.r * k, m.crownC.g * k, m.crownC.b * k, m.crownR); u.uCrownO.value.set(m.crownX, 1);
    for (const q of this.kick) q.value = Math.max(0, q.value - f.dt * 2.2);
    this.flash = Math.max(0, this.flash - f.dt * 3.2);
    for (let i = 0; i < 2; i++) if (this.went[i] < 99) this.went[i] = this.went[i] > 3 ? 99 : this.went[i] + f.dt;
    for (const b of this.bits) b.step(f.dt, f.camX, h);
    if (this.lamps) this.lamps.px.value = h;
    this.beams.begin();
    this.live(f);
    this.beams.end();
  }
  protected abstract live(f: ArenaFrame): void;
  cue(_c: Cue, _x: number, _f: ArenaFrame) { /* most stages answer to some of them */ }
  play(_piece: number) { /* nothing to start */ }

  shake(x: number, strength: number, f: ArenaFrame) {
    const s = this.shed, n = Math.ceil((this.low ? 3 : 7) * strength);
    f.soft.emit(FALL, x, s.y, s.z, n, s.dust, -Math.PI / 2, 1.2);
    if (s.sparks) f.glow.emit(FALL_SPARK, x + (Math.random() - 0.5) * 4, s.y, s.z, Math.ceil(s.sparks * strength), s.spark, -Math.PI / 2);
  }
  bump(side: number, y: number, f: ArenaFrame) {
    this.kick[side < 0 ? 0 : 1].value = 1;
    f.glow.emit(BURST, side * (WALL - 0.3), Math.max(0.6, y), 0.2, this.low ? 14 : 30, this.shed.spark, side < 0 ? 0.3 : Math.PI - 0.3);
    f.soft.emit(FALL, side * (WALL - 0.4), Math.max(0.8, y), 0.3, this.low ? 5 : 11, this.shed.dust, Math.PI / 2, 1.7);
  }
  /** What all of them share: the end shudders, dust comes off it, and the ground is felt. */
  hazard(side: number, f: ArenaFrame) {
    const i = side < 0 ? 0 : 1;
    this.went[i] = 0; this.kick[i].value = 1; this.rumble = Math.max(this.rumble, 0.4);
    f.soft.emit(FALL, side * (WALL - 0.5), 1.4, 0.2, this.low ? 4 : 9, this.shed.dust, Math.PI / 2, 1.5);
  }
  dispose() { this.group.removeFromParent(); this.group.clear(); this.bin.dispose(); }
}
