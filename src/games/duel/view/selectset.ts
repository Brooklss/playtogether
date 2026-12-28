/**
 * The set behind the fighter select and the versus introduction: every hero of
 * the roster in a line-up on the polished concrete of the tunnel under Crown
 * Hall, in front of its painted wall and the lamps along it. The chosen ones
 * step forward into a follow spot; for the versus shots the two of them are
 * stood face to face.
 *
 * Made for modest graphics chips:
 *  - heroes are built once, one per frame (`addHero`), and stay for the session;
 *  - the number and kind of lights never changes, so no shader is ever built
 *    again while cursors move;
 *  - heroes nobody has picked are posed at a third of the frame rate;
 *  - no shadow maps: soft contact shadows are one instanced draw, and the floor
 *    mirrors only the heroes in the light (all of them on High and Ultra).
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { ROSTER as FIGHTERS, moveKey, type FighterId, type MoveKey } from '../config/fighters';
import { MOVES } from '../sim/moves';
import type { FighterState, MoveDef, MoveSlot } from '../sim/types';
import { Bin } from './bin';
import { MEAN, floorPair, placeLight } from './realkit';
import { FighterModel, makeRim, outfitColours, type Colours, type Rim } from './fighters';

const FOV = 27, TAN = Math.tan((FOV / 2) * Math.PI / 180);
/** Metres between neighbours; every other hero stands this far behind the front row. */
const GAP = 0.94, ROW = 0.85;
/** How far the chosen ones come out of the line. */
const STEP = 1.35, WALK = 2.3;
/** How far a hero in the line is turned towards the camera (0 = side on). */
const TURN_IDLE = 0.95, TURN_OUT = 0.78;
const WALL_Z = -5.2;
const TAUNT_TICKS = 52;
const GREY = new THREE.Color('#7f93ad');

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const moveOf = (id: MoveKey, slot: MoveSlot) => (MOVES as Record<string, Record<string, MoveDef> | undefined>)[id]?.[slot];

type Act = { state: 'taunt' | 'win'; ticks: number } | { state: 'attack'; slot: MoveSlot; chain: boolean };

const blank = (fighter: number, facing: 1 | -1): FighterState => ({
  fighter, x: 0, y: 0, vx: 0, vy: 0, facing, health: 1, maxHealth: 1, meter: 0,
  state: 'idle', move: null, stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0,
});

/**
 * Change a finished hero's clothes without building them again. The costume's
 * shader reads the model's own colour objects; the suit and the cape keep
 * copies, which are written here.
 */
function repaint(m: FighterModel, c: Colours) {
  const mine = m.colours;
  mine.cloth.copy(c.cloth); mine.cloth2.copy(c.cloth2); mine.trim.copy(c.trim); mine.skin.copy(c.skin); mine.glow.copy(c.glow); mine.trimGlow = c.trimGlow;
  const hero = (m as unknown as { hero: null | { paint?(c: Colours): void; cape?: { spec?: { kind: string; outer: THREE.Color; lining: THREE.Color } } | null } }).hero;
  hero?.paint?.(mine);
  const s = hero?.cape?.spec;
  if (!s) return;
  if (s.kind === 'scarf') s.lining.copy(c.trim).multiplyScalar(0.75);
  else if (s.kind === 'half') { s.outer.copy(c.cloth).multiplyScalar(1.5); s.lining.copy(c.cloth2).multiplyScalar(1.8); }
  else s.outer.copy(c.cloth).multiplyScalar(0.9);
}

/** A hero's mirror image in the floor: the same bodies, drawn upside down below it. */
class Mirror {
  readonly group = new THREE.Group();
  private readonly pairs: { of: THREE.Mesh; it: THREE.Mesh; skinned: boolean }[] = [];
  private static readonly FLIP = new THREE.Matrix4().makeScale(1, -1, 1);

  constructor(model: FighterModel) {
    this.group.matrixAutoUpdate = false;
    for (const of of model.meshes) {
      const s = of as THREE.SkinnedMesh, skinned = !!s.isSkinnedMesh;
      let it: THREE.Mesh;
      if (skinned) {
        // Bones already hold world positions, so the mirror is all that is left to apply.
        const k = new THREE.SkinnedMesh(s.geometry, s.material);
        k.boundingSphere = s.boundingSphere?.clone() ?? null;
        k.bind(s.skeleton, s.bindMatrix);
        k.bindMode = THREE.DetachedBindMode;
        k.updateMatrixWorld = function () { this.bindMatrixInverse.identity(); };
        k.matrixWorld.copy(Mirror.FLIP);
        it = k;
      } else {
        it = new THREE.Mesh(of.geometry, of.material);
        it.updateMatrixWorld = () => {};
      }
      it.matrixAutoUpdate = false; it.matrixWorldAutoUpdate = false; it.frustumCulled = false;
      this.group.add(it);
      this.pairs.push({ of, it, skinned });
    }
  }

  sync(on: boolean) {
    this.group.visible = on;
    if (!on) return;
    for (const p of this.pairs) {
      let v = true;
      for (let o: THREE.Object3D | null = p.of; o; o = o.parent) if (!o.visible) { v = false; break; }
      p.it.visible = v;
      if (v && !p.skinned) p.it.matrixWorld.multiplyMatrices(Mirror.FLIP, p.of.matrixWorld);
    }
  }
}

class Hero {
  readonly pivot = new THREE.Group();
  readonly model: FighterModel;
  readonly mirror: Mirror;
  readonly rim: Rim;
  readonly fs: FighterState;
  readonly id: FighterId;
  /** Place in the line. */
  hx = 0; hz = 0;
  face: 1 | -1 = 1;
  /** 0 in the line … 1 stepped out; and where it is going. */
  out = 0; want = 0;
  /** How much light is on them. */
  lit = 0;
  def: MoveDef | undefined;
  acts: Act[] = [];
  outfit = -1; colour = '';
  private ticks = 0; private owed = 0; private rest = 0; private round = 0;

  constructor(core: RenderCore, readonly fighter: number, outfit: number, colour: string, alt: boolean, facing: 1 | -1) {
    this.rim = makeRim();
    this.rim.color.value.set('#dfe8f6'); this.rim.strength.value = 0.04;
    this.model = new FighterModel(core, fighter, outfit, colour, alt, this.rim, false);
    this.id = this.model.id;
    this.outfit = outfit; this.colour = colour;
    this.face = facing;
    this.fs = blank(fighter, facing);
    this.pivot.add(this.model.root);
    this.mirror = new Mirror(this.model);
  }

  dress(outfit: number, colour: string, alt = false) {
    const c = outfit === 3 ? colour : '';
    if (outfit === this.outfit && c === this.colour && !alt) return false;
    this.outfit = outfit; this.colour = c;
    repaint(this.model, outfitColours(this.model.info, outfit, colour, alt));
    return true;
  }

  /** Drop what they are doing and do these instead. */
  play(...acts: Act[]) { this.acts = acts; this.calm(); }
  private calm() { this.fs.state = 'idle'; this.fs.move = null; this.fs.stateTicks = 0; this.def = undefined; this.ticks = 0; }
  get idle() { return this.fs.state === 'idle' && !this.acts.length; }

  /** Put them straight where they are going. */
  settle() { this.out = this.want; this.acts = []; this.calm(); this.model.snap(); }

  /** Now and then the one in the light shows something. */
  showOff(dt: number) {
    if (!this.idle) { this.rest = 0; return; }
    if ((this.rest += dt) < 4.2) return;
    this.rest = 0;
    const n = this.round++ % 3;
    if (n === 1) this.play({ state: 'taunt', ticks: TAUNT_TICKS });
    else { this.play({ state: 'attack', slot: n ? 'special1' : 'heavy', chain: false }); if (n) this.model.flare(1); }
  }

  /** `every` = draw a new pose only this often (in frames), `turn` = whose go it is. */
  update(dt: number, time: number, every: number, turn: number) {
    this.owed += dt;
    if (every > 1 && (turn + this.fighter) % every) return false;
    const step = Math.min(0.1, this.owed); this.owed = 0;
    const fs = this.fs;
    const moving = Math.abs(this.want - this.out) > 0.002;
    if (moving) {
      const d = Math.sign(this.want - this.out) * Math.min(Math.abs(this.want - this.out), (step * WALK) / STEP);
      this.out += d;
      if (fs.state !== 'walk') { fs.state = 'walk'; fs.move = null; fs.stateTicks = 0; this.def = undefined; }
      fs.vx = WALK * Math.sign(d) * fs.facing;
      fs.stateTicks++;
    } else {
      this.out = this.want; fs.vx = 0;
      if (fs.state === 'walk') this.calm();
      this.act(step);
    }
    this.model.update(fs, this.def, 0, 0, 0, step, time + this.fighter * 1.7, false);
    return true;
  }

  private act(dt: number) {
    const fs = this.fs;
    if (fs.state === 'idle') {
      fs.stateTicks += dt * 60;
      const a = this.acts[0];
      if (!a) return;
      this.ticks = 0; fs.stateTicks = 0;
      if (a.state === 'attack') {
        this.def = moveOf(moveKey(this.model.info), a.slot);
        if (!this.def) { this.acts.shift(); return; }
        fs.state = 'attack'; fs.move = a.slot;
      } else fs.state = a.state as FighterState['state'];
      return;
    }
    this.ticks += dt * 60; fs.stateTicks = Math.floor(this.ticks);
    const a = this.acts[0], def = this.def;
    if (!a) { this.calm(); return; }
    if (a.state !== 'attack') { if (this.ticks >= a.ticks) { this.acts.shift(); this.calm(); } return; }
    if (!def) { this.acts.shift(); this.calm(); return; }
    const next = this.acts[1];
    if (a.chain && next?.state === 'attack' && this.ticks >= (def.hitTicks?.[def.hitTicks.length - 1] ?? def.startup) + 5) {
      this.acts.shift(); this.ticks = 0; fs.stateTicks = 0; fs.move = next.slot; this.def = moveOf(moveKey(this.model.info), next.slot);
    } else if (this.ticks > def.startup + def.active + def.recovery + 6) { this.acts.shift(); this.calm(); }
  }

  dispose() { this.mirror.group.removeFromParent(); this.pivot.removeFromParent(); this.model.dispose(); }
}

/** Who a seat is pointing at. */
export interface Spot { fighter: number; outfit: number; colour: string; locked: boolean; light: string }

export type Shot = 'line' | 'faceA' | 'faceB' | 'both';

export class SelectSet {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, innerWidth / Math.max(1, innerHeight), 0.1, 60);
  private readonly bin = new Bin();
  readonly heroes: Hero[] = [];
  /** The second body when both picked the same hero (built for the versus shots). */
  private twin: Hero | null = null;
  private pair: [Hero, Hero] | null = null;
  private readonly spots: [THREE.SpotLight, THREE.SpotLight];
  private readonly cones: THREE.Mesh[] = [];
  private readonly blobs: THREE.InstancedMesh;
  private readonly wall: THREE.ShaderMaterial;
  private readonly floor: THREE.ShaderMaterial;
  private readonly hemi: THREE.HemisphereLight;
  private readonly key: THREE.DirectionalLight;
  private readonly back: THREE.DirectionalLight;
  private seats: (Spot | null)[] = [null, null];
  private time = 0; private turn = 0;
  private shot: Shot = 'line'; private shotT = 0; private apart = 0.56;
  /** The seat that moved last: the one to follow when both do not fit in the picture (a phone held upright). */
  private eye = 0;
  private cam = { x: 0, dist: 9, y: 1.05, fresh: true };
  /** Share of the picture covered by graphics: from the bottom, and from the top. */
  cover = { bottom: 0.3, top: 0.08 };
  /** Lights down while cards are over the picture (0…1). */
  dim = 0; private dimNow = 0;
  readonly finish = { saturation: 1.12, contrast: 1.32, warmth: 0.02, vignette: 0.5, grain: 0.03, motionBlur: 0, bloom: 0.16, steady: true, curve: 'soft' as const, smallGlow: true };
  private v = new THREE.Vector3(); private m4 = new THREE.Matrix4(); private c = new THREE.Color();

  constructor(private core: RenderCore) {
    const { scene } = this;
    scene.background = new THREE.Color('#05070b');
    // Light captured in a real studio, as in the hall itself.
    const env = placeLight(core, 'studio_small_08', { turn: 0.3, sat: 0.4, sky: '#fff6ea', ground: '#14120f', contrast: 1.5, max: 30 }).env;
    scene.environment = env;
    if (env) scene.environmentIntensity = 0.2;
    const boost = env ? 1 : 1.3;
    this.hemi = new THREE.HemisphereLight(0xd6e4ff, 0x48234e, 0.16 * boost);
    // From the front, soft: enough to know everybody by. The spots do the rest.
    this.key = new THREE.DirectionalLight(0xfff0dc, 1.15 * boost); this.key.position.set(-5, 6, 6);
    this.back = new THREE.DirectionalLight(0x75caff, 3.0 * boost); this.back.position.set(-3, 5, -7);
    scene.add(this.hemi, this.key, this.back);
    this.spots = [this.lamp(-1), this.lamp(1)];

    const tiles = (n: Parameters<typeof floorPair>[0]) => { const t = floorPair(n); return { uMapA: { value: t.a }, uMapB: { value: t.b } }; };
    this.wall = this.bin.add(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uA: { value: new THREE.Vector4(0, 0, 0, 0) }, uB: { value: new THREE.Vector4(0, 0, 0, 0) }, uCa: { value: new THREE.Color() }, uCb: { value: new THREE.Color() }, uDim: { value: 1 }, uWide: { value: 1.25 }, ...tiles('painted_concrete') },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: WALL,
    }));
    const wall = new THREE.Mesh(this.bin.add(new THREE.PlaneGeometry(60, 26)), this.wall);
    wall.position.z = WALL_Z;
    this.floor = this.bin.add(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, uCa: { value: new THREE.Color() }, uCb: { value: new THREE.Color() }, uDim: { value: 1 }, ...tiles('concrete_floor_worn_001') },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: FLOOR,
    }));
    const floor = new THREE.Mesh(this.bin.add(new THREE.PlaneGeometry(60, 24).rotateX(-Math.PI / 2)), this.floor);
    floor.position.z = 12 + WALL_Z; floor.renderOrder = 1;
    scene.add(wall, floor, this.truss());

    const n = FIGHTERS.length + 1;
    this.blobs = new THREE.InstancedMesh(this.bin.add(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), this.bin.add(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.0, 0.0, 0.0, 0.78 * pow(max(0.0, 1.0 - d), 1.6)); }',
    })), n);
    this.blobs.frustumCulled = false; this.blobs.renderOrder = 2; this.blobs.position.y = 0.004;
    scene.add(this.blobs);
  }

  /** A follow spot: the light, and the beam you can see in the haze. */
  private lamp(side: number): THREE.SpotLight {
    const l = new THREE.SpotLight(0xfff2de, 0, 14, 0.17, 0.7, 2);
    l.position.set(side * 1.4, 5.2, 6.4);
    this.scene.add(l, l.target);
    const geo = this.bin.add(new THREE.ConeGeometry(1, 1, 28, 1, true).translate(0, -0.5, 0));
    const mat = this.bin.add(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uC: { value: new THREE.Color() } },
      vertexShader: 'varying float vD; varying vec3 vN, vE; void main() { vD = -position.y; vec4 p = modelViewMatrix * vec4(position, 1.0); vE = -p.xyz; vN = normalMatrix * vec3(position.x, 0.0, position.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 uC; varying float vD; varying vec3 vN, vE; void main() { float f = abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(uC * pow(f, 2.2) * (1.0 - smoothstep(0.2, 0.97, vD)) * smoothstep(0.0, 0.1, vD), 1.0); }',
    }));
    const cone = new THREE.Mesh(geo, mat);
    cone.frustumCulled = false; cone.renderOrder = 5;
    this.scene.add(cone); this.cones.push(cone);
    return l;
  }

  /** The lighting rig over the back of the line. */
  private truss(): THREE.Object3D {
    const parts: THREE.Matrix4[] = [], m = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rz = 0) => parts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(sx, sy, sz)));
    const y = 3.55, z = -2.6, w = 24;
    m(0, y, z, w, 0.05, 0.05); m(0, y + 0.42, z, w, 0.05, 0.05);
    const bays = 48, b = w / bays;
    for (let i = 0; i < bays; i++) m(-w / 2 + (i + 0.5) * b, y + 0.21, z, 0.028, Math.hypot(b, 0.42), 0.028, (i % 2 ? 1 : -1) * Math.atan2(b, 0.42));
    for (let i = -5; i <= 5; i++) { m(i * 1.9, y - 0.2, z + 0.04, 0.22, 0.3, 0.26); m(i * 1.9, y - 0.02, z, 0.05, 0.16, 0.05); }
    const mesh = new THREE.InstancedMesh(this.bin.add(new THREE.BoxGeometry(1, 1, 1)), this.bin.add(new THREE.MeshBasicMaterial({ color: 0x0b0e14 })), parts.length);
    parts.forEach((p, i) => mesh.setMatrixAt(i, p));
    mesh.frustumCulled = false;
    this.bin.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- building

  /** Build the next hero of the roster (slow the first time in a session: the costume is cut to fit). True when all are there. */
  addHero(outfit = 0, colour = ''): boolean {
    const i = this.heroes.length, n = FIGHTERS.length;
    if (i >= n) return true;
    const x = (i - (n - 1) / 2) * GAP;
    const h = new Hero(this.core, i, outfit, colour, false, x > 0.01 ? -1 : 1);
    h.hx = x; h.hz = (i % 2 ? -ROW : 0) - 0.02 * x * x;
    this.place(h);
    this.scene.add(h.pivot, h.model.world, h.mirror.group);
    h.model.update(h.fs, undefined, 0, 0, 0, 0, 0, false);
    this.heroes.push(h);
    return i + 1 >= n;
  }

  private place(h: Hero) {
    const k = ease(h.out);
    h.pivot.position.set(h.hx, 0, h.hz + (STEP - h.hz * 0.8) * k);
    h.pivot.rotation.y = -h.face * (TURN_IDLE + (TURN_OUT - TURN_IDLE) * k);
  }

  /** Hand the scene to the renderer. */
  show() {
    this.core.finish = this.finish;
    this.core.renderer.toneMappingExposure = 1.05;
    this.core.setView(this.scene, this.camera);
    this.cam.fresh = true;
  }

  // ---------------------------------------------------------------- the line-up

  /** Point a seat at a hero (null = nobody there yet). `quiet` = no show, just stand there. */
  point(seat: number, s: Spot | null, quiet = false) {
    const was = this.seats[seat], other = this.seats[1 - seat];
    this.seats[seat] = s ? { ...s } : null;
    if (was && was.fighter !== s?.fighter && other?.fighter !== was.fighter) { const h = this.heroes[was.fighter]; if (h) { h.want = 0; h.acts = []; } }
    if (!s) return;
    const h = this.heroes[s.fighter];
    if (!h) return;
    const fresh = !was || was.fighter !== s.fighter;
    if (fresh) this.eye = seat;
    if (h.dress(s.outfit, s.colour) && !fresh) h.model.flare(0.6);
    if (fresh && h.want === 0) { h.want = 1; if (!quiet) h.play({ state: 'taunt', ticks: TAUNT_TICKS }); }
    if (s.locked && (fresh || !was?.locked) && !quiet) {
      h.play({ state: 'attack', slot: 'light', chain: true }, { state: 'attack', slot: 'light2', chain: true }, { state: 'attack', slot: 'light3', chain: false });
      h.model.flare(2);
    }
  }

  /** Which hero is under this point of the screen (CSS pixels), or -1. */
  pick(px: number, py: number): number {
    let best = -1, bd = 1e9;
    for (const h of this.heroes) {
      const p = this.project(h, 1.0), w = Math.abs(this.project(h, 1.9).y - this.project(h, 0).y);
      if (Math.abs(py - p.y) > w * 0.75) continue;
      const d = Math.abs(px - p.x) - h.out * w * 0.12;
      if (d < w * 0.33 && d < bd) { bd = d; best = h.fighter; }
    }
    return best;
  }

  /** Screen position (CSS pixels) of a height above a hero's feet. */
  private at = { x: 0, y: 0 };
  project(h: Hero, y: number) {
    this.v.set(h.pivot.position.x, y, h.pivot.position.z).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * innerWidth, y: (0.5 - this.v.y * 0.5) * innerHeight };
  }
  /** Just above the head of a hero, for the tags. */
  above(fighter: number) {
    const h = this.heroes[fighter];
    if (!h) return null;
    const p = this.project(h, 2.02 * h.model.info.costume.height);
    this.at.x = p.x; this.at.y = p.y;
    return this.at;
  }

  // ---------------------------------------------------------------- versus

  /** Stand the two face to face, everybody else gone. */
  faceOff(a: Spot, b: Spot, alt: boolean) {
    const A = this.heroes[a.fighter]; let B = this.heroes[b.fighter];
    if (!A || !B) return;
    if (a.fighter === b.fighter) {
      this.twin?.dispose();
      this.twin = B = new Hero(this.core, b.fighter, b.outfit, b.colour, alt, -1);
      this.scene.add(B.pivot, B.model.world, B.mirror.group);
    } else B.dress(b.outfit, b.colour);
    A.dress(a.outfit, a.colour);
    this.pair = [A, B];
    this.seats = [a, b];
    for (const h of [...this.heroes, ...(this.twin ? [this.twin] : [])]) {
      const on = h === A || h === B;
      h.pivot.visible = on; h.model.world.visible = on;
      if (!on) h.mirror.sync(false);
    }
    this.pair.forEach((h, i) => { h.face = i ? -1 : 1; h.fs.facing = h.face; h.want = h.out = 0; h.pivot.rotation.y = i ? 0.18 : -0.18; h.settle(); });
    this.setShot('faceA');
  }

  setShot(s: Shot) {
    this.shot = s; this.shotT = 0; this.cam.fresh = true;
    this.core.cut();
    const p = this.pair;
    if (!p || s === 'line') return;
    // Long weapons need more room between the two, or they end up in the other one's face.
    const long = p.some((h) => h.model.info.costume.weapon === 'spear' || h.model.info.costume.weapon === 'hammer');
    this.apart = long ? 0.78 : 0.56;
    const x = s === 'both' ? this.apart : 1.5;
    p.forEach((h, i) => { h.pivot.position.set(i ? x : -x, 0, 0); h.model.snap(); });
    const who = s === 'faceA' ? p[0] : s === 'faceB' ? p[1] : null;
    if (who) who.model.flare(1.6);
    else for (const h of p) h.model.flare(1);
  }

  /** Everybody back in the line. */
  lineUp() {
    this.twin?.dispose(); this.twin = null; this.pair = null;
    this.seats = [null, null];
    const n = FIGHTERS.length;
    for (const h of this.heroes) {
      h.face = (h.fighter - (n - 1) / 2) > 0.01 ? -1 : 1; h.fs.facing = h.face;
      h.pivot.visible = true; h.model.world.visible = true; h.want = 0; h.settle(); this.place(h);
    }
    this.setShot('line');
  }

  // ---------------------------------------------------------------- frame

  update(dt: number) {
    dt = clamp(dt, 0, 0.1);
    this.time += dt; this.turn++; this.shotT += dt;
    const line = this.shot === 'line', rich = this.core.preset.shadows === 'csm';
    this.dimNow += (this.dim - this.dimNow) * Math.min(1, dt * 6);
    const list = this.pair ?? this.heroes, still = this.dimNow > 0.5;
    for (const h of list) {
      const seat = line ? this.seats.findIndex((s) => s?.fighter === h.fighter) : 0, on = seat >= 0;
      if (on && line && !still) h.showOff(dt);
      if (line) this.place(h);
      h.pivot.updateMatrixWorld();
      h.update(dt, this.time, !on && h.out === 0 ? 3 : 1, this.turn);
      const lit = on ? 1 : 0;
      h.lit += (lit - h.lit) * Math.min(1, dt * 7);
      const s = on && line ? this.seats[seat] : null;
      h.rim.strength.value = (0.09 + h.lit * 0.32) * (1 - 0.6 * this.dimNow);
      this.c.copy(h.model.colours.glow).lerp(GREY, s ? 0.08 : 0.5);
      if (!line) this.c.copy(h.model.colours.glow).lerp(GREY, 0.3);
      h.rim.color.value.lerp(this.c, Math.min(1, dt * 7));
      h.mirror.sync(rich || h.lit > 0.05);
    }
    this.lights(dt, line);
    this.shadows();
    this.shoot(dt);
  }

  private lights(dt: number, line: boolean) {
    const k = 1 - 0.72 * this.dimNow, fast = Math.min(1, dt * 9);
    this.wall.uniforms.uTime.value = this.time;
    this.wall.uniforms.uWide.value = line ? 1.03 : this.shot === 'both' ? 2.2 : 4.5;
    this.wall.uniforms.uDim.value = this.floor.uniforms.uDim.value = k;
    this.scene.environmentIntensity = (line ? 0.32 : 0.42) * k;
    this.hemi.intensity = (line ? 0.89 : 0.74) * k; this.key.intensity = (line ? 1.44 : 1.7) * k; this.back.intensity = (line ? 2.95 : 3.2) * k;
    this.spots.forEach((l, i) => {
      const s = this.seats[i], twin = i === 1 && line && this.seats[0]?.fighter === s?.fighter;
      const h = this.pair ? this.pair[i] : s ? this.heroes[s.fighter] : null, on = !!h && !twin;
      const x = h ? h.pivot.position.x : l.target.position.x, z = h ? h.pivot.position.z : l.target.position.z;
      const jump = l.intensity < 1 || !line;
      const f = jump ? 1 : fast;
      l.target.position.x += (x - l.target.position.x) * f; l.target.position.z += (z - l.target.position.z) * f; l.target.position.y = 0.95;
      const lead = line ? (i ? 1.5 : -1.5) * (s && this.seats[1 - i] ? 1 : -1) : (i ? 1 : -1) * 0.4;
      l.position.set(l.target.position.x + lead, 5.1, l.target.position.z + 5.0);
      l.intensity += ((on ? (line ? 118 : 100) * k : 0) - l.intensity) * f;
      // The beam as you see it in the haze, a little of the hero's own light in it.
      const cone = this.cones[i], amt = l.intensity / 118;
      const mat = cone.material as THREE.ShaderMaterial;
      cone.visible = amt > 0.02 && line;
      (mat.uniforms.uC.value as THREE.Color).set('#ffeeda').multiplyScalar(0.028 * amt);
      const len = 6.6; cone.position.copy(l.position);
      this.v.copy(l.target.position); this.v.y = 0; cone.quaternion.setFromUnitVectors(DOWN, this.v.sub(l.position).normalize()); cone.scale.set(1.05, len * 1.06, 1.05);
      const u = i ? 'uB' : 'uA', cu = i ? 'uCb' : 'uCa';
      const glow = h ? this.c.copy(h.model.colours.glow).lerp(WHITE, 0.15) : null;
      for (const m of [this.wall, this.floor]) {
        (m.uniforms[u].value as THREE.Vector4).set(l.target.position.x, l.target.position.z, amt, 0);
        if (glow) (m.uniforms[cu].value as THREE.Color).lerp(glow, f);
      }
    });
  }

  private shadows() {
    const list: Hero[] = this.pair ?? this.heroes;
    let n = 0;
    for (const h of list) {
      const p = h.pivot.position, s = h.model.info.costume.height;
      this.blobs.setMatrixAt(n++, this.m4.makeScale(1.5 * s, 1, 1.0 * s).setPosition(p.x, 0, p.z));
    }
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
  }

  /** Where the camera stands: fit the line (or as much of it as is legible) into the free part of the picture. */
  private shoot(dt: number) {
    const cam = this.camera, W = Math.max(1, innerWidth), H = Math.max(1, innerHeight), aspect = W / H, calm = this.core.reducedMotion;
    cam.aspect = aspect;
    let shift = 0;
    if (this.shot === 'line') {
      const n = FIGHTERS.length, all = (n - 1) * GAP + 1.5;
      const free = Math.max(0.3, 1 - this.cover.bottom - this.cover.top);
      // Tall enough for the ones in front, wide enough for the line if that leaves them big enough to see.
      const byHeight = 2.45 / free, byWidth = all / aspect;
      const view = Math.min(Math.max(byHeight, byWidth), byHeight * 1.45), fits = view * aspect >= all * 0.98;
      const dist = view / 2 / TAN;
      let sum = 0, c = 0;
      for (const s of this.seats) { const h = s && this.heroes[s.fighter]; if (h) { sum += h.hx; c++; } }
      const spread = this.seats[0] && this.seats[1] ? Math.abs((this.heroes[this.seats[0].fighter]?.hx ?? 0) - (this.heroes[this.seats[1].fighter]?.hx ?? 0)) : 0;
      const mid = c ? sum / c : 0, room = Math.max(0, all / 2 - (view * aspect) / 2);
      const apart = spread > 0 && (spread + 1.3) / aspect > view * 1.6, near = this.seats[this.eye];
      // A solo pick has a portrait button for every fighter, so the camera can
      // follow that fighter while the rest of the line stays in the background.
      const solo = c === 1;
      const tx = solo ? mid : apart && near ? this.heroes[near.fighter]?.hx ?? mid : fits || spread > view * aspect * 0.5 ? mid * (spread ? 0.6 : 0.16) : clamp(mid, -room - 0.35, room + 0.35);
      // Two of them far apart, both a step closer to the camera: far enough back for both to be in the picture.
      const td = solo ? Math.max(2.38 / free, 1.65 / aspect) / 2 / TAN + STEP - 0.35 : Math.max(dist, spread && !apart ? Math.min((spread + 1.9) / aspect, view * 1.6) / 2 / TAN + STEP : 0);
      const k = this.cam.fresh || calm ? 1 : 1 - Math.exp(-dt * (solo ? 7 : 4.5));
      this.cam.x += (tx - this.cam.x) * k; this.cam.dist += (td - this.cam.dist) * k; this.cam.fresh = false;
      const sway = calm ? 0 : Math.sin(this.time * 0.23) * 0.12;
      cam.position.set(this.cam.x * (solo ? 1.04 : 1.25) + sway, 1.42, this.cam.dist + 0.35);
      cam.lookAt(this.cam.x, 1.02, 0);
      shift = this.cover.bottom - this.cover.top;
    } else {
      const p = this.pair, t = calm ? 0 : this.shotT, tall = aspect < 0.8;
      if (p) {
        const eyes = p.map((h) => 1.62 * h.model.info.costume.height);
        if (this.shot === 'both') {
          const y = (eyes[0] + eyes[1]) / 2 - (tall ? 0.42 : 0.26), view = Math.max(1.5, ((tall ? 0.63 : 0.88) + this.apart * 2) / aspect) * (1 - 0.035 * t), d = view / 2 / TAN;
          cam.position.set(Math.sin(0.12 - t * 0.05) * d, y - 0.05, Math.cos(0.12 - t * 0.05) * d); cam.lookAt(0, y, 0);
          shift = tall ? 0.1 : 0.16;
        } else {
          // Over the rival's shoulder line, a little below the eyes, creeping in.
          const i = this.shot === 'faceA' ? 0 : 1, s = i ? -1 : 1, h = p[i], y = eyes[i] - 0.1, view = Math.max(1.12, 0.95 / aspect) * (1 - 0.05 * t), d = view / 2 / TAN, a = 0.72 + 0.05 * t;
          this.v.set(h.pivot.position.x + s * (tall ? 0.03 : -0.28 * Math.min(1, aspect / 1.6)) , y, 0);
          cam.position.set(this.v.x + s * Math.cos(a) * d, y - 0.12, Math.sin(a) * d); cam.lookAt(this.v.x + s * 0.05, y, 0);
          shift = 0.12;
        }
      }
    }
    cam.updateProjectionMatrix();
    cam.projectionMatrix.elements[9] = -shift;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld(true);
  }

  dispose() {
    this.twin?.dispose();
    for (const h of this.heroes) h.dispose();
    this.heroes.length = 0;
    for (const l of [this.hemi, this.key, this.back, ...this.spots]) l.dispose();
    this.blobs.dispose();
    this.bin.dispose();
    this.scene.environment = null;
  }
}

const DOWN = new THREE.Vector3(0, -1, 0), WHITE = new THREE.Color('#ffffff');

/** The tunnel's wall: concrete painted to shoulder height, a steel dado rail, conduit, a lamp in a cage over every bay. Below the floor the same again, upside down: what the floor mirrors. */
const WALL = /* glsl */ `
varying vec2 vP; uniform sampler2D uMapA, uMapB; uniform float uTime, uDim, uWide; uniform vec4 uA, uB; uniform vec3 uCa, uCb;
void main() {
  float y = abs(vP.y), x = vP.x, px = fwidth(x);
  vec2 uv = vec2(x, y) / 2.8; vec4 A = texture2D(uMapA, uv), Q = texture2D(uMapB, uv); vec3 tex = A.rgb * ${(1 / MEAN).toFixed(3)};
  // Indigo stage paint with cobalt stripes up to the rail.
  float low = smoothstep(1.52, 1.50, y); vec3 a = tex * mix(vec3(0.08, 0.11, 0.32), vec3(0.04, 0.18, 0.52), low);
  float rail = smoothstep(0.045, 0.04, abs(y - 1.54)), pipe = smoothstep(0.035, 0.03, abs(y - 2.72)) + smoothstep(0.022, 0.018, abs(y - 2.60));
  float bay = 3.2, bx = mod(x + bay * 0.5, bay) - bay * 0.5, id = floor((x + bay * 0.5) / bay), joint = smoothstep(0.012 + px, 0.004, abs(abs(bx) - bay * 0.5));
  a = mix(a, vec3(0.22, 0.225, 0.23), rail); a = mix(a, vec3(0.16) * (1.3 - 14.0 * abs(fract((y - 2.6) / 0.12) - 0.5) * 0.06), min(1.0, pipe)); a *= 1.0 - 0.75 * joint;
  a *= 1.0 - 0.45 * smoothstep(0.0, 0.05, 1.54 - y) * smoothstep(0.16, 0.05, 1.54 - y) * (1.0 - rail);
  // Cool, steady overhead lighting.
  float on = 1.0;
  vec2 d = vec2(bx, y - 3.05); float r2 = dot(d, d); float n = (Q.x + Q.y - 1.0) * 1.2;
  float lit = on * (0.16 + 0.84 * smoothstep(0.35, -0.6, d.y)) * 0.62 / (0.22 + r2) * (1.0 + n);
  vec3 col = a * (vec3(0.58, 0.8, 1.15) * lit + vec3(0.24));
  col += vec3(1.0, 0.88, 0.7) * on * (4.0 * smoothstep(0.065, 0.05, length(d * vec2(0.55, 1.0))) + 0.05 * exp(-r2 * 5.0));
  col = mix(col, vec3(0.01), smoothstep(0.012, 0.006, abs(length(d * vec2(0.55, 1.0)) - 0.085)));
  // Whoever is in the light throws a little of their colour on the wall behind them.
  float p = uA.z * exp(-pow((x - uA.x * 1.35) / uWide, 2.0)), b = uB.z * exp(-pow((x - uB.x * 1.35) / uWide, 2.0)), up = exp(-pow((y - 1.0) * 0.55, 2.0));
  vec3 aura = (uCa * p + uCb * b) * up;
  float stripe = smoothstep(0.28, 0.31, fract(0.48*x - 0.21*y));
  float dots = 1.0 - smoothstep(0.19, 0.27, length(fract(vP*14.0) - 0.5));
  col += (a + vec3(0.32)) * aura * (0.75 + stripe * 0.25);
  col += vec3(0.016,0.025,0.09) * stripe;
  col *= 1.0 - dots * 0.16 * (1.0 - smoothstep(0.01,0.026,px));
  col *= A.a * uDim * (1.0 - smoothstep(5.0, 11.0, abs(x)) * 0.75) * smoothstep(0.0, 0.25, y + 0.12);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Ground and polished concrete: its alpha decides how much of what is underneath (the mirror image) shows. */
const FLOOR = /* glsl */ `
varying vec3 vW; uniform sampler2D uMapA, uMapB; uniform vec4 uA, uB; uniform vec3 uCa, uCb; uniform float uDim;
float pool(vec4 s) { vec2 d = (vW.xz - s.xy) / vec2(1.0, 1.25); float r = length(d); return s.z * (1.0 - smoothstep(0.62, 1.2, r)) * (1.0 - 0.3 * r); }
void main() {
  vec3 e = normalize(cameraPosition - vW); vec2 uv = vec2(vW.x, -vW.z) / 2.6; vec4 A = texture2D(uMapA, uv), Q = texture2D(uMapB, uv);
  float fres = pow(1.0 - clamp(e.y, 0.0, 1.0), 4.0), px = length(fwidth(vW.xz)), stain = texture2D(uMapA, uv * 0.23 + 0.3).g * ${(1 / MEAN).toFixed(3)};
  vec2 cell = vec2(3.2, 3.2), g = abs(fract(vW.xz / cell) - 0.5) * cell; float joint = 1.0 - smoothstep(0.006, 0.006 + px, min(g.x, g.y));
  vec3 base = A.rgb * ${(1 / MEAN).toFixed(3)} * vec3(0.115, 0.112, 0.106) * (0.55 + 0.45 * stain * stain);
  float a = pool(uA), b = pool(uB), wall = exp(-abs(vW.z + 5.2) * 0.55);
  vec3 col = base * (vec3(0.13, 0.17, 0.37) + vec3(1.0, 0.86, 0.66) * wall * 0.5 + vec3(1.0, 0.95, 0.86) * (a + b) * 1.25 + (uCa * a + uCb * b) * 0.55);
  // A worn yellow line, the one they are told to stand behind.
  float line = 1.0 - smoothstep(0.045, 0.045 + px, abs(vW.z - 0.62)); col = mix(col, col * vec3(3.4, 2.3, 0.7) + 0.002, line * 0.75 * smoothstep(0.22, 0.32, A.g));
  col *= (1.0 - joint * 0.75) * A.a * uDim;
  float rough = Q.z * (0.8 + 0.4 * stain), mirror = (0.03 + 0.5 * fres) * smoothstep(0.95, 0.35, rough) * (1.0 - joint);
  gl_FragColor = vec4(col, 1.0 - clamp(mirror, 0.0, 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
