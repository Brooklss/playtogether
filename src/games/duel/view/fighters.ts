/**
 * A Crownbreakers fighter on screen: a sculpted hero body in a real costume
 * (heroes.ts), told where to be by the pose system (poses.ts) and moved there
 * by springs, weight and footwork (motion.ts).
 *
 * If the body models could not be loaded, a simple figure made in code
 * (blocky.ts) stands in, driven by the same Rig.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { ROSTER as FIGHTERS, moveKey, type FighterId, type FighterInfo, type MoveKey } from '../config/fighters';
import { GRAB } from '../sim/props';
import { MOVES } from '../sim/moves';
import { hurtSpan } from '../sim/duel';
import { Severed, type Cut } from './sever';
import { MAX_HEALTH, MOVE_SLOTS, STAGE_HALF, type AnimId, type FighterState, type MoveDef, type MoveSlot } from '../sim/types';
import { Bin } from './bin';
import { Signature } from './signature';
import { buildBlocky } from './blocky';
import { HeroBody, heroReady } from './heroes';
import type { AnchorName, HasAnchors } from './anchors';
import { FLAT, heading, heldAt, heldPose, holdPose, turnSteps, type Grip } from './holds';
import { Hand } from './hands';
import { suffer } from './finishers';
import { drift, finaleKey, finalePlan, type FinaleKey, type Suffering } from './finaleplan';
import { Motion } from './motion';
import { P, POSE_N, Rig, dimsFor, legFK, legReach, type Dims } from './rig';
import { cycleOf } from './clipmap';
import { shuffleCycle } from './katasteps';
import type { Occasion } from './moments';
import { Limb, SHUFFLE, STRIDE, buildPoses, newAnimInfo, targetPose, type AnimInfo, type PoseSet } from './poses';
import { BUTT } from './katashaft';
import type { Rim } from './rim';

export { makeRim, type Rim } from './rim';
export { preloadHeroes } from './heroes';

// ---------------------------------------------------------------- colours

export interface Colours { cloth: THREE.Color; cloth2: THREE.Color; trim: THREE.Color; skin: THREE.Color; glow: THREE.Color; trimGlow: number }

/** Outfit colours. `alt` = player 2 mirrors player 1's pick exactly and needs a different tint. */
export function outfitColours(f: FighterInfo, outfit: number, mine: string, alt: boolean): Colours {
  const p = f.palette;
  const c = (s: string) => new THREE.Color(s);
  let cloth = c(p.primary), cloth2 = c(p.secondary), trim = c(p.accent), trimGlow = 0;
  if (outfit === 1) {
    // Midnight: near-black cloth, the trim kept bright.
    cloth = c(p.primary).lerp(c('#0d0f16'), 0.86);
    cloth2 = c(p.secondary).lerp(c('#15182a'), 0.8);
    // (bronze stays bronze: with a blue glow in it, it would turn to silver)
    trim = f.id === 'thunderhead' ? c(p.accent).multiplyScalar(1.35) : c(p.accent).lerp(c(p.glow), 0.4).multiplyScalar(1.1);
    trimGlow = 0.35;
  } else if (outfit === 2) {
    // Sunrise: warm, pale cloth.
    // (kept clearly off skin tones: creamy white with a deep warm second colour)
    cloth = c(p.primary).lerp(c('#fff4e4'), 0.78);
    cloth2 = c(p.secondary).lerp(c('#a83a24'), 0.62);
    trim = c(p.accent).lerp(c('#ff7a3d'), 0.35);
  } else if (outfit === 3) {
    let col: THREE.Color;
    try { col = c(mine || p.primary); } catch { col = c(p.primary); }
    cloth = col.clone();
    cloth2 = col.clone().multiplyScalar(0.38).lerp(c(p.secondary), 0.3);
  }
  if (alt) {
    const hsl = { h: 0, s: 0, l: 0 };
    cloth.getHSL(hsl);
    if (hsl.s < 0.25) { cloth.lerp(c('#3f72b0'), 0.5); cloth2.lerp(c('#24456e'), 0.4); }
    else { cloth.offsetHSL(0.45, 0.05, -0.06); cloth2.offsetHSL(0.4, 0, -0.04); }
  }
  return { cloth, cloth2, trim, skin: c(p.skin), glow: c(p.glow), trimGlow };
}

// ---------------------------------------------------------------- the model

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Which model draws which fighter's state, so that the two bodies of a throw can find each other. */
const DRAWN_BY = new WeakMap<FighterState, FighterModel>();
/** Rough radius of the body where it is gripped. */
const THICK: Record<Grip, number> = { neck: 0.05, chest: 0.13, waist: 0.12, thigh: 0.07, wrist: 0.02 };
/** How far a blow of each fighter carries at the moment it lands, drawn at the origin: ahead, up, and how far the hips go with it, in metres (worked out once per hero). */
const REACH = new Map<MoveKey, Partial<Record<MoveSlot, readonly [number, number, number]>>>();
/** The same for finishing sequences: metres to the rival at each blow. */
const MEET = new Map<FinaleKey, number[]>();
/** Blows that must meet the rival, and how high on a standing body (share of their height). */
const MEETS: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['light', 'light2', 'light3', 'heavy', 'heavy2', 'forwardLight', 'forwardHeavy', 'dashAttack', 'crouchLight', 'crouchHeavy']);
/** Blows that are brought up or down to the rival's height (see `level`) and otherwise go where they go. */
const AIRBORNE: ReadonlySet<MoveSlot> = new Set<MoveSlot>(['airLight', 'airHeavy', 'special2']);
/** See `sunk`: at most this much of a body's own height scale. */
const SUNK = 0.55;
const AIM: Partial<Record<AnimId, number>> = { jab: 0.87, cross: 0.87, leap: 0.86, elbow: 0.87, backfist: 0.88, slash: 0.74, hook: 0.8, palm: 0.72, strike: 0.8 };
/** Parts of two bodies that cannot be in one place, and how far apart they have to stay (m). */
const BULK: readonly (readonly [AnchorName, AnchorName, number])[] = [['chest', 'chest', 0.1], ['head', 'head', 0.25], ['head', 'chest', 0.12], ['chest', 'head', 0.12], ['back', 'back', 0.5]];
/** Metres between the two when one swings the other round. */
const SWING = 1.15;

const _ankle = new THREE.Vector3(), _sole = new THREE.Quaternion();
const _across = new THREE.Vector3(), _upward = new THREE.Vector3(), _ahead = new THREE.Vector3(), _basis = new THREE.Matrix4();

/** Points a trail can follow. */
export interface LimbAnchors { base: THREE.Object3D; tip: THREE.Object3D }

export class FighterModel implements HasAnchors {
  /** Placed at the fighter's stage position; scale.x = facing. */
  readonly root: THREE.Group;
  /** World-space extras (the cape or scarf): add to the scene next to root. */
  readonly world = new THREE.Group();
  readonly id: FighterId;
  readonly info: FighterInfo;
  readonly d: Dims;
  readonly rig: Rig;
  readonly poses: PoseSet;
  readonly colours: Colours;
  readonly meshes: THREE.Mesh[] = [];
  readonly anim: AnimInfo & Occasion = newAnimInfo();
  /** They have won a round, not the match: the small gesture instead of the whole celebration. Set by the view. */
  small = false;
  /** Where specials come from (the right fist). */
  readonly tip = new THREE.Object3D();
  private readonly bin = new Bin();
  private readonly hero: HeroBody | null = null;
  private readonly motion: Motion;
  private readonly spots: Partial<Record<AnchorName, THREE.Object3D>> = {};
  private readonly target = new Float32Array(POSE_N);
  private readonly anchors: Record<number, LimbAnchors>;
  private readonly glowMat: (THREE.Material & { emissiveIntensity: number }) | null = null;
  private glowBoost = 0;
  private readonly signature: Signature;
  /** Studio-only shot effects. In matches the simulation owns the projectiles. */
  studio = false;
  private walk = 0;
  private face: 1 | -1 = 1;
  private vis = 1;
  private thin = 1;
  private plant = 0;
  /** Ticks the front hand has been off the shaft: it opens only if it stays off. */
  private slip = 0;
  private started = false;
  private readonly from = new Float32Array(POSE_N);
  private chained = false;
  private lastSlot: FighterState['move'] = null;
  private lastTicks = 0;
  /** What the other fighter is doing, as of this frame (see `setRival`). */
  private rival: FighterState | null = null;
  private rivalX = 0;
  private rivalDef: MoveDef | undefined;
  /** This move has hold of the rival; which way it began; how far through the hold (0…1). */
  private holding = false;
  private grabFace: 1 | -1 = 1;
  private grabP = 0;
  private style: MoveDef['throwStyle'];
  /** Drawn this far from where the simulation says (only during and just after a throw). */
  private readonly off = new THREE.Vector3();
  /** How a thrown body was let go: its pitch, the pitch it must land with, and its turn. */
  private readonly carry = { on: false, tip: 0, flat: 0, yaw: 0, style: 'slam' as NonNullable<MoveDef['throwStyle']> };
  private readonly spot = new THREE.Vector3();
  /** Clash: where it began, how it stands, and the winner's follow-through (ticks left). */
  private clashX = 0;
  private lead = 0;
  private lastThrow = false;
  private after = 0;
  /** Just broken out of a grab (1), or had one broken (-1); and the ticks left of it. */
  private broke = 0;
  private broken = 0;
  private toldLead = NaN;
  private toldLeft = NaN;
  /** Lights of this air string so far. */
  private lights = 0;
  private wasState: FighterState['state'] = 'idle';
  private wasTicks = 0;
  /** How far a finisher has taken over where the hero is drawn. */
  private close = 0;
  private lifted = false;
  /** Being finished: where the last blow has put them (finishers.ts). */
  private taken: Suffering | null = null;
  /** How high the last jump went (m). */
  private fell = 0;
  /** Drawn this far along the stage from where the simulation has them, so that a blow lands on the rival and not short of them or through them. */
  private lunge = 0;
  private want = 0;
  /** How far the hands move up a long weapon for a rival this near (m). */
  private choke = 0;
  private lift = 0;
  /** How far a body lying back in the air is drawn below standing height: it turns about its middle, not about its feet (m). */
  private sunk = 0;
  /** Pushed back this far from a rival whose body it would otherwise stand in (m, away from them). */
  private clear = 0;
  /** Has been drawn since the last cut (so the hands may no longer jump). */
  private settled = false;
  private metX = 0;

  constructor(core: RenderCore, fighter: number, outfit: number, colour: string, alt: boolean, rim: Rim, shadows: boolean) {
    this.info = FIGHTERS[((fighter % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length];
    this.id = this.info.id;
    this.colours = outfitColours(this.info, outfit, colour, alt);
    this.signature = new Signature(this.bin, this.world, this.id, this.colours.glow, core.reducedMotion, this.info.variant);
    const costume = this.info.costume;
    let hero: HeroBody | null = null;
    if (heroReady(costume.body)) {
      try { hero = new HeroBody(core, this.info, this.colours, rim, shadows, this.bin); }
      catch (e) { console.warn('[duel] could not build the hero body; using the simple figure', e); hero = null; }
    }
    this.hero = hero;
    this.d = hero ? hero.dims : dimsFor(this.info.build);
    this.rig = new Rig(this.d);
    this.root = this.rig.root;
    this.rig.yaw.scale.setScalar(costume.height);
    this.anim.size = costume.height;
    this.poses = buildPoses(this.id, this.d, finaleKey(this.info));
    if (hero) {
      this.rig.yaw.add(hero.group);
      this.meshes.push(...hero.meshes);
      if (hero.cape) { this.world.add(hero.cape.mesh); this.meshes.push(hero.cape.mesh); }
      hero.fistR.add(this.tip);
      this.anchors = {
        [Limb.HandL]: { base: hero.elbowL, tip: hero.fistL },
        [Limb.HandR]: hero.blade ?? { base: hero.elbowR, tip: hero.fistR },
        [Limb.FootL]: { base: hero.kneeL, tip: hero.toeL },
        [Limb.FootR]: { base: hero.kneeR, tip: hero.toeR },
      };
    } else {
      this.glowMat = buildBlocky(core, this.rig, this.d, this.info, this.colours, rim, this.bin, shadows, this.meshes);
      const at = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
      const r = this.rig;
      this.tip.position.set(0, -0.1, 0);
      r.wrR.add(this.tip);
      this.anchors = {
        [Limb.HandL]: { base: r.elL, tip: at(r.wrL, 0, -0.08, 0) },
        [Limb.HandR]: { base: r.elR, tip: this.tip },
        [Limb.FootL]: { base: r.knL, tip: at(r.anL, 0, -this.d.ankle, 0.16) },
        [Limb.FootR]: { base: r.knR, tip: at(r.anR, 0, -this.d.ankle, 0.16) },
      };
      const d = this.d, A = this.anchors;
      Object.assign(this.spots, {
        eyes: at(r.head, 0, d.headR * 1.15, d.headR), head: at(r.head, 0, d.headR, 0), chest: at(r.chest, 0, d.chest * 0.6, d.chestD), back: at(r.chest, 0, d.chest * 0.65, -d.chestD),
        handL: A[Limb.HandL].tip, handR: this.tip, footL: A[Limb.FootL].tip, footR: A[Limb.FootR].tip, weaponTip: this.tip, weaponButt: this.tip,
      });
    }
    const w = { heavy: 1.35, machine: 1.3, tall: 1, medium: 0.95, light: 0.75 }[this.info.build];
    this.motion = new Motion(this.d, costume.height, this.poses.stance, w);
    this.rig.apply(this.motion.pose);
    this.measure();
    this.measureFinale();
    this.hero?.pose(this.rig, this.motion.pose);
  }

  /** Does this move have to land on the rival, wherever they stand? */
  private meets(slot: MoveSlot) { return MEETS.has(slot) || MOVES[moveKey(this.info)][slot].anim === 'rise' || (!!this.poses.katas[slot] && !slot.startsWith('air') && slot !== 'special2' && !MOVES[moveKey(this.info)][slot].projectile); }

  /** Strike each blow once at the origin and see how far it carries. */
  private measure() {
    if (!this.hero || REACH.has(moveKey(this.info))) return;
    const out: Partial<Record<MoveSlot, readonly [number, number, number]>> = {}, a = this.anim;
    const fs: FighterState = { fighter: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0, state: 'attack', move: null, stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0 };
    for (const slot of MOVE_SLOTS) {
      if (!this.meets(slot) && !AIRBORNE.has(slot)) continue;
      const def = MOVES[moveKey(this.info)][slot];
      fs.move = slot; fs.stateTicks = def.hitTicks?.[0] ?? def.startup;
      targetPose(this.target, this.id, this.poses, this.d, fs, def, 0, 0, a, this.motion.react);
      this.rig.apply(this.target); this.hero.pose(this.rig, this.target);
      this.root.updateMatrixWorld(true);
      if (a.limb === Limb.None) { this.anchor(def.anim === 'headbutt' ? 'eyes' : 'chest', _ahead); _ahead.x += def.anim === 'headbutt' ? 0.05 : 0.24; } else { this.limbPoints(a.limb, _across, _ahead); if (_across.x > _ahead.x) _ahead.copy(_across); }
      if (BUTT[this.id]?.includes(slot)) { this.anchor('weaponButt', _ahead); if (this.id === 'foldwalker') _ahead.x += 0.62; }
      out[slot] = [_ahead.x, _ahead.y, this.target[P.px] * this.info.costume.height];
    }
    REACH.set(moveKey(this.info), out);
  }

  /** Where each blow of the finishing sequence reaches, so that it can be thrown from there. */
  private measureFinale() {
    const F = this.poses.finale, key = F.key, known = MEET.get(key);
    if (known) { F.meet.splice(0, F.meet.length, ...known); return; }
    if (!this.hero) return;
    const a = this.anim, def = MOVES[moveKey(this.info)].finisher;
    const fs: FighterState = { fighter: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0, state: 'attack', move: 'finisher', stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0 };
    F.hits.forEach((h, k) => {
      const act = F.plan.acts.find((q) => q.k === k);
      if (!act || act.gap !== undefined) return;
      // (the tick it is drawn on while it hangs in the freeze)
      for (const t of [act.t, h + 1]) { fs.stateTicks = t; targetPose(this.target, this.id, this.poses, this.d, fs, def, 0, 0, a, this.motion.react); }
      this.rig.apply(this.target); this.hero!.pose(this.rig, this.target); this.root.updateMatrixWorld(true);
      const behind = act.turn ? -1 : 1, w = this.info.costume.weapon;
      let far = 0, into = 0.02;
      if (a.limb === Limb.None) { this.anchor('eyes', _ahead); far = _ahead.x * behind; } else {
        this.limbPoints(a.limb, _across, _ahead); far = Math.max(_across.x * behind, _ahead.x * behind);
        if (a.limb === Limb.HandR && (w === 'spear' || w === 'hammer' || w === 'knives')) { this.anchor('weaponTip', _ahead); this.anchor('weaponButt', _across); far = Math.max(far, _ahead.x * behind, w === 'knives' ? 0 : _across.x * behind); into = w === 'spear' ? 0.22 : w === 'hammer' ? 0.1 : 0.12; }
      }
      F.meet[k] = behind * Math.max(0.55 + 0.13 * this.info.costume.bulk, far - into - (act.in ?? 0));
    });
    F.at = -1; F.was = 1e9;
    MEET.set(key, F.meet.slice());
  }

  /** Bring a blow to the rival: how far off its mark it would land, taken up by the step into it. */
  private meeting(fs: FighterState, def: MoveDef | undefined, x: number, dt: number, frozen: boolean) {
    const f = fs.facing === -1 ? -1 : 1, slot = fs.state === 'attack' ? fs.move : null, r = this.rival, far = slot && this.meets(slot) ? REACH.get(moveKey(this.info))?.[slot] : undefined;
    let to = 0, rate = 9;
    if (def && far && r && slot && fs.y < 0.3 && r.y < 2.6 && r.state !== 'down' && r.state !== 'getup' && r.state !== 'thrown') {
      const s = def.hitTicks?.[0] ?? def.startup, t = fs.stateTicks, D = (this.rivalX - x) * f, tall = FIGHTERS[r.fighter]?.costume.height ?? 1, armed = this.poses.shaft, give = 0.6; // (how far they step into a blow that would fall short)
      if (armed && this.poses.katas[slot] && this.anim.limb === Limb.HandR) {
        // A long weapon is shortened for somebody close: the hands choke up on it, so that the point stops at them.
        if (t <= s + 1) {
          const room = D - 0.12, short = D - 0.13 - far[0], back = short > 0 ? Math.min(slot === 'special1' ? 0.95 : give, short) : Math.max(-0.75, Math.min(0, D - 0.72 - far[2]));
          this.want = D > 0.2 ? back : 0; this.choke = D > 0.2 ? Math.max(0, Math.min(def.anim === 'stab' ? 0.95 : 0.32, far[0] + back - room)) / this.info.costume.height : 0;
        }
        const k = clamp01((t - s * 0.35) / (s * 0.45)) * (1 - clamp01((t - s - def.active - 1) / 9));
        this.target[P.slide] += (BUTT[this.id]?.includes(slot) ? 0.6 : -1) * this.choke * k;
      } else if (t <= s + 1) {
        const gap = Math.min(D - 0.13 - far[0], D - (armed ? 0.95 : 0.66) - far[2]); // on the mark, but never inside them
        // a leg that is too long for the distance folds (below), so a kick gives way less
        const kick = this.anim.limb >= Limb.FootL && !!this.poses.katas[slot];
        this.want = D > 0.2 && (armed || gap < 1.2) ? Math.max(kick ? -0.3 : -0.5, Math.min(give, gap)) : 0;
        const aim = AIM[def.anim], low = r.state === 'crouch' || r.state === 'crouchBlock';
        this.lift = aim && !armed && r.y < 0.3 && r.state !== 'launched' && this.want !== 0 ? Math.max(-0.45, Math.min(0.6, ((low ? aim * 0.68 : aim) * 1.8 * tall - far[1]) / 0.72)) : 0;
      }
      if (t >= s * 0.3 && t <= s + def.active + 3) { to = this.want * f; rate = 26 + 60 / s; }
      const k = clamp01((t - s + 4) / 3) * (1 - clamp01((t - s - 4) / 7));
      if (k > 0) this.target[this.anim.limb === Limb.HandL ? P.aLx : P.aRx] += this.lift * k * (this.anim.limb === Limb.HandL || this.anim.limb === Limb.HandR ? 1 : 0);
    }
    if (!frozen) this.lunge += (to - this.lunge) * (1 - Math.exp(-dt * rate));
    if (slot && r && this.anim.limb >= Limb.FootL && this.poses.katas[slot]?.folds) this.fold(r, x, f);
  }

  /**
   * A blow goes to where the rival is: a fist, a foot or a point that would pass under somebody in the air (or over
   * somebody below) is brought up or down to the body, as far as a shoulder or a hip gives, for the ticks in which it can land.
   */
  private level(fs: FighterState, def: MoveDef | undefined) {
    const slot = fs.state === 'attack' ? fs.move : null, r = this.rival, far = slot ? REACH.get(moveKey(this.info))?.[slot] : undefined, limb = this.anim.limb;
    if (!def || !far || !slot || !r || limb === Limb.None || (fs.y < 0.3 && r.y < 0.3) || r.state === 'down' || r.state === 'thrown') return;
    const s = def.hitTicks?.[0] ?? def.startup, t = fs.stateTicks, on = clamp01((t - s + 4) / 3) * (1 - clamp01((t - s - def.active - 1) / 6));
    if (on <= 0) return;
    const [lo, hi] = hurtSpan(r), y = Math.max(0, fs.y) + far[1], mid = (lo + hi) / 2, H = this.info.costume.height;
    const off = Math.max(Math.min(lo + 0.22, mid), Math.min(Math.max(hi - 0.22, mid), y)) - y, up = Math.max(-0.5, Math.min(0.5, off)) * on, T = this.target;
    if (Math.abs(off) > 0.9 || Math.abs(up) < 0.01) return; // (far out of reach: it swings as it always does)
    if (limb >= Limb.FootL) {
      const i = limb === Limb.FootL ? 0 : 1;
      legFK(T, i, this.d, _ankle, _sole);
      _ankle.y += up / H;
      legReach(T, i, this.d, _ankle, _sole);
    } else if (this.poses.shaft) T[P.spP] += Math.asin(Math.max(-0.6, Math.min(0.6, up / Math.max(0.8, far[0] - 0.2))));
    else T[limb === Limb.HandL ? P.aLx : P.aRx] += up / 0.72;
  }

  /** A foot stops at the body it meets: the knee of the kicking leg stays bent by as much as the rival is too near. */
  private fold(r: FighterState, x: number, f: number) {
    if (r.state === 'down' || r.state === 'thrown' || Math.abs(r.y - this.root.position.y) > 1.5) return;
    const i = this.anim.limb === Limb.FootL ? 0 : 1, H = this.info.costume.height, D = (this.rivalX - x - this.lunge) * f, t = this.target;
    if (D < 0.35) return;
    legFK(t, i, this.d, _ankle, _sole);
    _across.set(0, -this.d.ankle, 0.16).applyQuaternion(_sole);
    const over = Math.max(0, _across.z) + _ankle.z - (D - 0.12) / H;
    if (over <= 0 || _ankle.y < 0.2) return;
    const side = 1 - clamp01((Math.abs(_ankle.x) - 0.3) / 0.25);
    _ankle.z -= Math.min(over, 0.6) * side;
    legReach(t, i, this.d, _ankle, _sole);
  }

  /** Two bodies do not stand in one place: where chests, heads or hips would, both give way, half each. */
  private room(fs: FighterState, x: number, dt: number, frozen: boolean) {
    const r = this.rival, him = r ? DRAWN_BY.get(r) : undefined, f = fs.facing === -1 ? -1 : 1;
    let want = 0;
    const solid = (s: FighterState) => s.y < 0.7 && s.state !== 'down' && s.state !== 'thrown' && s.state !== 'dodge' && s.state !== 'ko' && s.state !== 'clash' && s.move !== 'throw' && s.move !== 'backThrow' && s.move !== 'finisher';
    if (r && him && him !== this && him.started && solid(fs) && solid(r) && (this.rivalX - x) * f > 0.3 && (r.facing || 1) !== f && Math.abs(him.root.position.x - this.rivalX) < 0.8) {
      let over = 0;
      for (let k = 0; k < BULK.length; k++) {
        const [mine, his, need] = BULK[k];
        this.anchor(mine, _across); him.anchor(his, _ahead);
        const dy = Math.abs(_across.y - _ahead.y); if (dy > 0.3) continue;
        over = Math.max(over, need * (1 - (dy / 0.3) ** 2 * 0.6) - (_ahead.x - _across.x) * f);
      }
      want = clamp01((over + this.clear + him.clear) / 1.2) * 0.6;
    }
    if (!frozen) this.clear += (want - this.clear) * (1 - Math.exp(-dt * (want > this.clear ? 40 : 9)));
  }

  /** World position of a point on the body as drawn this frame (after `update`), written into `out`. */
  anchor(name: AnchorName, out: THREE.Vector3): THREE.Vector3 {
    if (this.hero) return this.hero.anchor(name, out);
    return out.setFromMatrixPosition((this.spots[name] ?? this.root).matrixWorld);
  }

  /** False while the right hand's dagger is in flight (Zephyra's throw). */
  get armed(): boolean { return !this.anim.thrown; }

  /** World positions of the swinging limb's two ends, as drawn this frame (after `update`). False if there is none. */
  limbPoints(limb: Limb, base: THREE.Vector3, tip: THREE.Vector3): boolean {
    const a = this.anchors[limb];
    if (!a) return false;
    base.setFromMatrixPosition(a.base.matrixWorld);
    tip.setFromMatrixPosition(a.tip.matrixWorld);
    return true;
  }

  /**
   * What strikes in the blow under way, as drawn: from `a` to `b` along the forearm, the shin or the weapon (where no limb
   * leads, the brow or the front of the chest). The storm hammer strikes wherever it is in its flight.
   */
  strikeLine(def: MoveDef | undefined, slot: MoveSlot | null, a: THREE.Vector3, b: THREE.Vector3) {
    const limb = this.anim.limb;
    if (slot && BUTT[this.id]?.includes(slot)) { this.anchor('handR', a); this.anchor('weaponButt', b); return; }
    if (def?.anim === 'summon' || (limb !== Limb.None && !this.limbPoints(limb, a, b))) { this.anchor('weaponTip', b); a.copy(b); return; }
    if (limb === Limb.None) { this.anchor(def?.anim === 'headbutt' ? 'eyes' : 'chest', b); a.copy(b); }
  }

  /**
   * The place on this body's surface nearest to the line `a`…`b`, as seen from the side the camera is on, written into `out`;
   * of places as near as one another, the one that faces the blow (which travels towards `dir`). Returns how far off it is (m).
   */
  touch(a: THREE.Vector3, b: THREE.Vector3, dir: number, out: THREE.Vector3): number {
    const lx = b.x - a.x, ly = b.y - a.y, L = lx * lx + ly * ly, cx = this.root.position.x;
    let best = Infinity, far = Infinity;
    for (const m of this.meshes) {
      if (!(m instanceof THREE.SkinnedMesh) || !m.visible || (m.name !== 'Costume' && m.name !== 'Body')) continue;
      const g = m.geometry, count = g.index?.count ?? g.attributes.position.count, stride = Math.max(1, Math.floor(count / 420));
      for (let i = 0; i < count; i += stride) {
        const p = m.getVertexPosition(g.index ? g.index.getX(i) : i, this.spot).applyMatrix4(m.matrixWorld);
        const u = L > 1e-6 ? clamp01(((p.x - a.x) * lx + (p.y - a.y) * ly) / L) : 0, dx = p.x - a.x - lx * u, dy = p.y - a.y - ly * u, d = dx * dx + dy * dy;
        const score = d + 0.05 * (p.x - cx) * dir - 0.03 * p.z;
        if (score < best) { best = score; far = d; out.copy(p); }
      }
    }
    return Math.sqrt(far);
  }

  /** A blow has landed at this height above the floor: the part of the body that was hit gives first. */
  struck(y: number, hard: number) { this.motion.struck((y - this.root.position.y) / (1.8 * this.info.costume.height), hard); }

  /**
   * Tell this fighter about the other one: their state, drawn position and, while
   * they attack, their move. Call it every frame before `update`; throws need it
   * for both bodies, and the head follows the rival with it.
   */
  setRival(fs: FighterState, x: number, _y: number, def: MoveDef | undefined) { this.rival = fs; this.rivalX = x; this.rivalDef = def; }

  /**
   * Optional: how a clash stands for this fighter (`lead` -1 = being pushed
   * over … 1 = pushing the rival over; `left` 1 → 0). Without it the model works
   * both out from how far the pair has been pushed along the stage.
   */
  setClash(lead: number, left: number) { this.toldLead = lead; this.toldLeft = left; }

  /**
   * World position of the middle of whatever this hero has in both hands (its
   * centre, for an object about a metre across), as drawn this frame. `turn`,
   * if given, receives its orientation (upright = facing the way the hero faces).
   */
  carryPoint(out: THREE.Vector3, turn?: THREE.Quaternion): THREE.Vector3 {
    this.anchor('handL', out); this.anchor('handR', this.spot);
    if (turn) {
      _across.copy(out).sub(this.spot).normalize();
      _upward.set(0, 1, 0).applyQuaternion(this.rig.chest.getWorldQuaternion(turn));
      _upward.addScaledVector(_across, -_upward.dot(_across)).normalize();
      turn.setFromRotationMatrix(_basis.makeBasis(_across, _upward, _ahead.crossVectors(_across, _upward)));
    }
    out.add(this.spot).multiplyScalar(0.5);
    // held by its lower half: near the floor it is taken by the middle, over the head it stands on the palms
    out.y += 0.1 + 0.26 * clamp01((out.y - this.root.position.y - 0.7) / 1.1);
    return out;
  }

  /** Flash the glow parts (specials, crown arts). */
  flare(amount: number) { this.glowBoost = Math.max(this.glowBoost, amount); }

  setRenderOrder(n: number) { for (const m of this.meshes) m.renderOrder = n; }

  /**
   * Pose the fighter. `x`, `y` are the (interpolated) stage position; `frozen`
   * holds the pose during hitstop; `time` is a free clock for idles.
   */
  update(fs: FighterState, def: MoveDef | undefined, x: number, y: number, z: number, dt: number, time: number, frozen: boolean) {
    const facing = fs.facing === -1 ? -1 : 1, fwd = (fs.vx || 0) * facing, m = this.motion;
    if (fs.state === 'intro' && this.wasState !== 'intro') this.snap(); // a new round: nobody flies up off the floor into it
    if (!frozen) {
      // Phase of the feet, tied to the ground covered so that they do not slide.
      const H = this.info.costume.height * 4;
      if (fs.state === 'walk' && fs.holding < 0) { if (this.wasState !== 'walk') this.walk = fwd < 0 ? TAU * 0.88 : 0; const h = this.info.costume.height; this.walk += (fwd * dt * TAU) / (h * shuffleCycle(this.id, fwd / h)); }
      else if (this.poses.clips && (fs.state === 'walk' || fs.state === 'dash')) { const h = this.info.costume.height; this.walk += (fwd * dt * TAU) / (h * cycleOf(fwd / h, fs.state === 'dash')); }
      else if (fs.state === 'walk') this.walk += (fwd * dt * TAU * SHUFFLE.floor * 2) / (H * STRIDE.walk);
      else if (fs.state === 'dash') this.walk += (Math.max(3, Math.abs(fwd)) * dt * TAU) / (H * STRIDE.dash);
      else if (fs.state === 'hit' || fs.state === 'block') this.walk += (fwd * dt * TAU) / (H * STRIDE.hit);
    }
    if (this.started && facing !== this.face && fs.state === 'attack' && Math.abs(x - this.root.position.x) < 1) m.mirror();
    if (this.started && facing !== this.face) {
      // Turn round by stepping through, unless they blinked to the other side.
      m.turn = fs.state !== 'attack' && Math.abs(x - this.root.position.x) < 1 && fs.state !== 'launched' && fs.state !== 'thrown' ? 1 : 0;
    }
    this.face = facing;
    m.sense(fs, frozen, dt);
    // Inside a string (or a cancel) the new blow winds up out of wherever the last one ended.
    const slot = fs.state === 'attack' ? fs.move : null;
    if (slot !== this.lastSlot || (slot && fs.stateTicks < this.lastTicks)) { this.chained = !!slot && this.started; if (this.chained) this.from.set(this.target); }
    if (slot !== this.lastSlot || (slot && fs.stateTicks < this.lastTicks)) this.holding = false;
    this.lastSlot = slot; this.lastTicks = fs.stateTicks;
    if (y > 0.25) { this.anim.land = 0; this.fell = Math.max(this.fell, y); } else if (y < 0.03 && !frozen) { this.anim.land = Math.min(1, this.anim.land + (dt * 60) / (12 + 5 * Math.min(2, this.fell))); if (this.anim.land >= 1) this.fell = 0; }
    this.situation(fs, x); this.anim.foe = (this.rival && FIGHTERS[this.rival.fighter]?.costume.height) || 1; this.anim.small = this.small;
    targetPose(this.target, this.id, this.poses, this.d, fs, def, time, this.walk, this.anim, m.react, this.chained ? this.from : null);
    this.followUp(fs, dt, frozen);
    this.throwing(fs, def, x, y, dt, frozen);
    this.nearing(fs, x, dt, frozen);
    this.meeting(fs, def, x, dt, frozen);
    this.level(fs, def);
    this.room(fs, x, dt, frozen);
    if (!this.started) { m.snap(); this.started = true; this.hero?.hands.snap(); this.vis = this.anim.vis; this.thin = this.anim.thin; this.plant = this.anim.plantW; }
    m.step(this.target, this.anim, fs, Math.max(0, dt), frozen, x + this.off.x + this.lunge - this.clear * facing);
    if (!frozen) {
      this.vis += (this.anim.vis - this.vis) * Math.min(1, dt * 30);
      this.plant += (this.anim.plantW - this.plant) * Math.min(1, dt * 40);
    }
    this.rig.apply(m.pose);
    if (!frozen) {
      const flying = (fs.state === 'launched' || fs.state === 'wallBounce') && y > 0.02, lie = flying ? 1 - Math.cos(Math.min(Math.PI / 2, Math.abs(m.pose[P.tumble]))) : 0;
      this.sunk += (Math.min(SUNK * this.info.costume.height * lie, y + 0.1) - this.sunk) * (1 - Math.exp(-dt * 24));
    }
    const f = facing, T = m.turn;
    this.root.rotation.y = T > 0 ? -facing * Math.PI * T * T * (3 - 2 * T) : 0;
    const v = Math.max(0.001, this.vis);
    this.root.position.set(x + this.off.x + this.lunge - this.clear * facing, y + this.off.y - this.sunk, z + this.off.z);
    if (!frozen) this.thin += (this.anim.thin - this.thin) * Math.min(1, dt * 34);
    this.root.scale.set(f * v * this.thin, v, v);
    this.root.visible = v > 0.01;
    this.glowBoost = Math.max(0, this.glowBoost - dt * 1.4);
    const power = this.glowBoost + this.anim.glow + (fs.state === 'attack' && (fs.move === 'crownArt' || def?.projectile) ? 0.35 : 0) + (this.anim.limb === Limb.None && def?.anim === 'eyebeam' && this.anim.phase === 1 && fs.state === 'attack' ? 0.8 : 0);
    if (this.hero) {
      { const a = this.anim; if (!frozen) { this.slip = this.hero.offHand < 0.5 ? Math.min(4, this.slip + dt * 60) : 0; this.hero.hands.jolt(0, m.jolt[0] * 0.55); this.hero.hands.jolt(1, m.jolt[1] * 0.55); } this.hero.hands.step(frozen ? dt * 0.4 : dt, a.handL === Hand.Grip && this.poses.shaft && this.slip > 2.5 ? Hand.Guard : a.handL, a.handR, a.handRate, time, a.life, a.flexL, a.flexR); }
      const pl = this.hero.plant, H = this.info.costume.height;
      pl.w = this.plant; pl.y = -(y + this.off.y) / H; pl.z = this.anim.plantZ / H;
      if (!frozen) this.hero.stow += ((this.anim.stow ? 1 : 0) - this.hero.stow) * Math.min(1, dt * 16);
      this.hero.ease = this.settled ? Math.max(0.02, dt * 30) : 9; this.settled = true;
      this.hero.pose(this.rig, m.pose);
      this.hero.showDagger(0, !this.anim.stow); this.hero.showDagger(1, !this.anim.thrown && !this.anim.stow);
      // Kiln burns brighter the more of him is broken.
      this.hero.setGlow(this.info.variant === 'kiln' ? power + 0.9 * Math.max(0, 1 - fs.health / (MAX_HEALTH * this.info.health)) : power);
    } else if (this.glowMat) this.glowMat.emissiveIntensity = 1.3 * (1 + power * 2.5);
    this.root.updateMatrixWorld(true);
    this.brace();
    if (this.id === 'thunderhead' && fs.state === 'attack' && def?.anim === 'summon') {
      // (how far it goes is known to the simulation alone; on the turntable there is none)
      this.hero?.castHammer(this.root, fs.stateTicks - def.startup, (fs as FighterState & { aimX?: number }).aimX ?? 1.97, (x - this.root.position.x) * facing);
    }
    if (DRAWN_BY.get(fs) !== this) DRAWN_BY.set(fs, this);
    // Hands onto the held body. Whichever of the two is drawn last has both in place.
    if (this.holding) this.grip();
    else if (fs.state === 'thrown' && this.rival) { const by = DRAWN_BY.get(this.rival); if (by?.holding) by.grip(true); }
    if (!frozen) this.signature.update(this, this.root, fs, def, time, power, this.studio);
    this.faceRival(fs, def, dt, time);
    this.hero?.dangle.update(frozen ? 0 : dt, time, v * this.thin > 0.97);
    if (this.hero?.cape) {
      this.hero.cape.mesh.visible = this.root.visible && v * this.thin > 0.6 && this.lost?.cut !== 'half';
      this.hero.cape.update(frozen ? 0 : dt, time, fs.facing || 1);
    }
    this.lostHand?.apply(); this.lost?.apply();
  }

  /** How far the eyes are open (0…1). */
  get eyesOpen(): number { return this.hero?.face.open ?? 1; }
  /** Their face: eyes on the rival's head, the rest from what they are doing. */
  private faceRival(fs: FighterState, def: MoveDef | undefined, dt: number, time: number) {
    const r = this.rival, him = r ? DRAWN_BY.get(r) : undefined;
    if (him && him !== this) him.anchor('eyes', _ahead); else if (r) _ahead.set(this.rivalX, r.y + 1.6, 0);
    this.hero?.face.update(fs, def, r ? _ahead : null, dt, time);
  }

  /** What the round has done to body and costume (damage.ts); nothing for a stand-in. */
  get damage() { return this.hero?.damage ?? null; }

  /** What the last blow took off, if anything. */
  lost: Severed | null = null;
  /** Lose a part to a blow travelling towards `dir`. False if this model cannot (a stand-in without a skeleton). */
  sever(cut: Cut, dir: number): boolean {
    if (this.lost || !this.hero) return false;
    this.lost = Severed.make(this.world, this.meshes, cut, dir);
    // Hands that are gone hold nothing.
    if (this.lost && cut !== 'head' && cut !== 'legL' && cut !== 'legR') this.hero.disarm(true);
    return !!this.lost;
  }
  /** The hand they hold nothing in, lost in the middle of a round (null: still theirs). */
  lostHand: Severed | null = null;
  /**
   * Lose that hand to a blow travelling towards `dir`, and fight on: what the other hand holds stays in it, and
   * nothing they can do is taken away. Once a round, and only while nothing else is gone.
   */
  severHand(dir: number): boolean {
    if (this.lostHand || this.lost || !this.hero) return false;
    this.lostHand = Severed.make(this.world, this.meshes, 'handL', dir);
    return !!this.lostHand;
  }
  /** Whole again (a new round). */
  mend() {
    if (this.lostHand) { this.lostHand.dispose(); this.lostHand = null; }
    if (!this.lost) return;
    this.lost.dispose(); this.lost = null;
    this.hero?.disarm(false);
  }

  /** Palms that carry weight stand on the floor. */
  private brace() {
    const body = this.hero, g = this.anim.palm;
    if (!body || (g[0].w < 0.02 && g[1].w < 0.02)) return;
    for (let i = 0 as 0 | 1; ; i = 1) {
      const q = g[i];
      if (q.w >= 0.02) {
        this.rig.yaw.localToWorld(this.spot.set(q.x, 0, q.z)); this.spot.y = -0.02;
        body.grab(i, this.spot, 0.04, q.w);
      }
      if (i === 1) break;
    }
    this.root.updateMatrixWorld(true);
  }

  /** What the pose needs to know and the state alone does not say. */
  private situation(fs: FighterState, x: number) {
    const a = this.anim, began = fs.state !== this.wasState || fs.stateTicks < this.wasTicks;
    if (began && fs.state === 'clash') this.clashX = x;
    if (fs.state === 'clash') {
      // every push moves both of them along the stage, so the ground gained says who is winning
      this.lead = Number.isFinite(this.toldLead) ? this.toldLead : Math.max(-1, Math.min(1, (x - this.clashX) * (fs.facing || 1) * 1.04));
      a.shove += (this.lead - a.shove) * 0.25; a.left = Number.isFinite(this.toldLeft) ? this.toldLeft : clamp01(1 - fs.stateTicks / 90);
    } else {
      if (this.wasState === 'clash' && this.lead > 0.3 && (fs.state === 'idle' || fs.state === 'walk')) this.after = 16;
      this.toldLead = this.toldLeft = NaN; a.shove = 0; this.lead = 0;
    }
    if (began && fs.state === 'block' && (this.wasState === 'thrown' || (this.wasState === 'attack' && this.rival?.state === 'block' && this.lastThrow))) { this.broke = this.wasState === 'thrown' ? 1 : -1; this.broken = 17; }
    this.lastThrow = fs.state === 'attack' && (fs.move === 'throw' || fs.move === 'backThrow');
    if (fs.y <= 0.02 && fs.state !== 'attack') this.lights = 0;
    if (began && fs.state === 'attack' && fs.move === 'airLight') this.lights++;
    a.other = this.lights > 0 && this.lights % 2 === 0;
    // it changes hands half way: held before that (or not held after it) means it is being thrown
    a.hauling = this.rival?.state === 'pulled' && fs.state === 'attack' && fs.y < 0.05 && fs.stateTicks > 0;
    a.loaded = (fs.stateTicks < GRAB.at) === (fs.holding >= 0);
    // the simulation keeps which throw it is in a field of its own
    a.lob = (fs as FighterState & { handling?: number }).handling === 3;
    this.wasState = fs.state; this.wasTicks = fs.stateTicks;
  }

  /** The winner of a clash goes on through the push; a beaten rival is rocked by every beat of a finisher. */
  private followUp(fs: FighterState, dt: number, frozen: boolean) {
    if (this.after > 0) {
      const p = this.poses.acts.clash.shove, w = clamp01(this.after / 7);
      if (fs.state !== 'idle' && fs.state !== 'walk') this.after = 0;
      else {
        for (let i = 0; i < POSE_N; i++) this.target[i] += (p[i] - this.target[i]) * w;
        this.anim.rate = 45;
        if (!this.poses.shaft && this.id !== 'zephyra') this.anim.handL = this.anim.handR = Hand.Spread;
        if (!frozen) this.after -= dt * 60;
      }
    }
    if (this.broken > 0) {
      // The grip is broken: forearms burst up and out between the arms that held; the other's hands are flung off and they rock back.
      if (fs.state !== 'block' && fs.state !== 'idle' && fs.state !== 'walk') this.broken = 0;
      else {
        const p = this.broke > 0 ? this.poses.acts.burst : this.poses.moments.stagger, w = clamp01(this.broken / 9), u = w * w * (3 - 2 * w), pole = this.poses.shaft;
        for (let i = 0; i < POSE_N; i++) if (!pole || i < P.spP || i > P.slide) this.target[i] += (p[i] - this.target[i]) * u * (this.broke > 0 ? 0.9 : 0.8);
        this.anim.rate = 60; if (!pole && this.id !== 'zephyra') this.anim.handL = this.anim.handR = Hand.Spread;
        if (!frozen) this.broken -= dt * 60;
      }
    }
    const r = this.rival, at = this.rivalDef?.hitTicks;
    this.taken = fs.state === 'dazed' && r?.state === 'attack' && r.move === 'finisher' && at ? suffer(this.target, this.poses, finaleKey(FIGHTERS[r.fighter]), at, r.stateTicks, this.anim) : null;
  }

  /** Finishers choose their own distance from the rival: drawn there, and eased back to where the simulation has them afterwards. */
  private nearing(fs: FighterState, x: number, dt: number, frozen: boolean) {
    const a = this.anim, off = this.off;
    if (a.close > 0 && fs.state === 'attack' && this.rival) {
      if (!frozen) this.close = Math.min(1, this.close + dt * 6);
      // measured from where the rival stands; once they are sent flying, from where they stood
      if (this.rival.state !== 'launched' && this.rival.state !== 'wallBounce' && this.rival.state !== 'down' && this.rival.state !== 'ko') this.metX = this.rivalX;
      const k = this.close;
      off.x = (this.metX - (fs.facing === -1 ? -1 : 1) * a.gap - x) * k * k * (3 - 2 * k);
      if (fs.move === 'finisher') off.x += drift(this.poses.finale.plan, this.poses.finale.hits, fs.stateTicks, this.metX, fs.facing === -1 ? -1 : 1, STAGE_HALF);
      off.z = 0.75 * clamp01(0.45 - a.gap * 0.55) * (fs.move === 'finisher' ? clamp01((a.gap + 0.5) / 0.4) : 1) * k; // past them means round them, on the side of the camera (a finisher strikes from right behind them)
    } else this.close = 0;
    // The one it is done to goes where each blow puts them.
    if (this.taken && this.rival) { const f = this.rival.facing === -1 ? -1 : 1; off.x = f * this.taken.x + drift(finalePlan(finaleKey(FIGHTERS[this.rival.fighter])), this.rivalDef!.hitTicks!, this.rival.stateTicks, x, f, STAGE_HALF); off.z *= 0.8; a.up = this.taken.up; }
    if (a.up > 0) { off.y = a.up; this.lifted = true; } else if (this.lifted && !frozen) { off.y *= Math.exp(-dt * 20); if (off.y < 0.002) { off.y = 0; this.lifted = false; } }
  }

  /** Both sides of a throw: writes this frame's target pose and where the body is drawn. */
  private throwing(fs: FighterState, def: MoveDef | undefined, x: number, y: number, dt: number, frozen: boolean) {
    const { target, anim, off, carry, rival } = this;
    // The throw under way, if this fighter is on either end of one.
    const mine = fs.state === 'attack' && !!def?.throwStyle && !!def.releaseTick;
    if (mine && !this.holding && rival?.state === 'thrown') { this.holding = true; this.grabFace = fs.facing === -1 ? -1 : 1; }
    if (this.holding && mine) {
      const S = def!.startup, R = def!.releaseTick!, style = def!.throwStyle!, swap = fs.move === 'backThrow', t = fs.stateTicks + (frozen ? 0 : 1.2);
      const p = (t - S) / (R - S), h = this.poses.holds[style], end = S + def!.active + def!.recovery;
      this.style = style; this.grabP = (fs.stateTicks - S) / (R - S);
      holdPose(target, h, clamp01(p), clamp01((t - R) / Math.max(1, end - R)), this.poses.stance);
      const turned = heading(style, clamp01(p), swap), flipped = (fs.facing === -1 ? -1 : 1) !== this.grabFace;
      target[P.yaw] += flipped ? Math.PI + turned : -turned;
      if (turned > 0.1 && p < 1 && style !== 'toss') turnSteps(target, turned, this.d);
      anim.rate = p < 1 ? 85 : 30; anim.limb = Limb.None; anim.planted = style !== 'suplex' && style !== 'spin'; anim.look = style === 'suplex' || turned > 0.1 ? 0 : 0.7;
      anim.handL = anim.handR = p < 0.88 || style === 'slam' ? Hand.Claw : Hand.Spread; anim.handRate = 30;
      if (this.poses.shaft) anim.handR = Hand.Grip;
      if (style === 'knees' && def!.hitTicks) for (let i = 0; i < def!.hitTicks.length - 1; i++) {
        // draw the knee back, drive it in, put it down
        const q = t - def!.hitTicks[i], k = this.poses.kneeing[i % 2];
        if (q < -8 || q > 8) continue;
        const w = q < 0 ? clamp01((q + 8) / 4) : 1 - clamp01((q - 2) / 6), on = clamp01((q + 4) / 4), yaw = target[P.yaw];
        for (let c = 0; c < POSE_N; c++) if (c < P.aLx || c > P.wR) target[c] += (k.a[c] + (k.h[c] - k.a[c]) * on * on - target[c]) * w * w * (3 - 2 * w);
        target[P.yaw] = yaw; anim.limb = i % 2 ? Limb.FootL : Limb.FootR;
      }
    }
    if (fs.state === 'thrown' && rival && this.rivalDef?.throwStyle && this.rivalDef.releaseTick) {
      const rd = this.rivalDef, S = rd.startup, style = rd.throwStyle!, swap = rival.move === 'backThrow';
      const raw = (rival.stateTicks - S) / (rd.releaseTick! - S), p = clamp01(raw), own = this.info.costume.height, his = FIGHTERS[rival.fighter]?.costume.height ?? 1;
      const held = this.poses.helds[style], ahead = clamp01(raw + (frozen ? 0 : 0.03));
      heldPose(target, held, Math.max(0, ahead - 0.03)); const before = heldAt.tip;
      heldPose(target, held, ahead);
      // whatever hangs loose comes after the turn: legs and arms trail it, the head is last
      const lag = Math.max(-1.1, Math.min(1.1, (heldAt.tip - before) * 3.2));
      target[P.tLx] += 0.5 * lag; target[P.tRx] += 0.65 * lag; target[P.kL] = Math.max(0, target[P.kL] + 0.35 * Math.abs(lag)); target[P.kR] = Math.max(0, target[P.kR] + 0.2 * Math.abs(lag)); target[P.aLx] += 0.6 * lag; target[P.aRx] += 0.5 * lag; target[P.spX] -= 0.16 * lag; target[P.hdX] -= 0.3 * lag;
      const turned = heading(style, p, swap);
      target[P.yaw] = turned; target[P.spP] = heldAt.tip + 0.25; // a spear still in hand stays level with the ground
      if (style === 'knees' && rd.hitTicks) for (let i = 0; i < rd.hitTicks.length - 1; i++) {
        const q = rival.stateTicks - rd.hitTicks[i];
        if (q >= 0 && q < 9) { const w = 1 - q / 9; target[P.spX] += 0.3 * w; target[P.pelX] += 0.25 * w; target[P.tLx] += 0.5 * w; target[P.tRx] += 0.4 * w; target[P.hdX] -= 0.3 * w; }
      }
      anim.rate = 38 + 47 * clamp01(p / 0.25); anim.planted = p < 0.2; anim.look = 0; anim.handL = Hand.Claw; anim.handR = this.poses.shaft ? Hand.Grip : Hand.Claw;
      // Drawn where the hands are: the hips at the height of the choreography.
      const stand = this.d.hipY * own, w = clamp01(p / 0.3), hips = stand + (heldAt.h * his - stand) * w * w * (3 - 2 * w);
      off.y = hips - (y + stand); off.x = 0; off.z = 0;
      if (style === 'knees') off.x = (fs.facing === -1 ? 1 : -1) * 0.3 * clamp01(p / 0.3) * (1 - clamp01((p - 0.85) / 0.15)); // room for the knee
      if (style === 'spin') {
        const k = clamp01((p - 0.12) / 0.3), f = fs.facing === -1 ? 1 : -1;
        off.x = (this.rivalX + f * SWING * Math.cos(turned) - x) * k; off.z = SWING * Math.sin(turned) * k;
      }
      carry.on = true; carry.tip = heldAt.tip; carry.flat = FLAT[style]; carry.style = style; carry.yaw = Math.round(turned / Math.PI) * Math.PI;
      return;
    }
    if (!frozen) off.multiplyScalar(Math.exp(-dt * (fs.state === 'launched' ? 5 : fs.state === 'win' || fs.state === 'idle' ? 7 : 20)));
    if (!carry.on) return;
    if (fs.state === 'launched') {
      // The turn they were given goes on until they are flat on their back.
      const u = clamp01((fs.stateTicks + 1) / 22), K = this.poses.helds[carry.style].on, last = K[K.length - 1].pose, still = 1 - clamp01((fs.stateTicks - 2) / 7);
      // still the shape it was let go in (or hit the floor in); the flight opens it
      if (still > 0) for (let i = P.pelX; i < POSE_N; i++) target[i] += (last[i] - target[i]) * still * (3 - 2 * still) * still;
      target[P.tumble] = carry.tip + (carry.flat - carry.tip) * (1 - (1 - u) * (1 - u));
      target[P.yaw] = carry.yaw; target[P.spP] = target[P.tumble] + 0.25; anim.rate = 34;
    } else if (fs.state === 'down' || fs.state === 'ko') target[P.yaw] = carry.yaw;
    else if (fs.state === 'getup') target[P.yaw] += carry.yaw * (1 - clamp01(fs.stateTicks / 10));
    else carry.on = false;
  }

  /** Close the hands on the rival's body. `again` = the arms have already been moved this frame. */
  private grip(again = false) {
    const body = this.hero, style = this.style, him = this.rival ? DRAWN_BY.get(this.rival) : undefined;
    if (!body || !style || !him?.hero || him === this) return;
    const h = this.poses.holds[style], p = this.grabP;
    const w = clamp01((p + 0.12) / 0.14) * (1 - clamp01((p - h.to) / 0.03));
    if (w <= 0.01) return;
    if (again) body.pose(this.rig, this.motion.pose);
    const flipped = this.face !== this.grabFace;
    for (let i = 0 as 0 | 1; ; i = 1) {
      // The spear (or the vane) stays in the right hand.
      if (!(i === 1 && this.poses.shaft)) {
        const g = h.grips[flipped ? 1 - i : i];
        body.grab(i, him.hero.hold(g, this.spot), THICK[g], w);
      }
      if (i === 1) break;
    }
    this.root.updateMatrixWorld(true);
  }

  /** Snap to the current pose (new round, teleports). */
  snap() { this.started = false; this.settled = false; this.holding = false; this.carry.on = false; this.lunge = 0; this.clear = 0; this.sunk = 0; this.off.set(0, 0, 0); this.motion.snap(); this.hero?.cape?.reset(); this.hero?.dangle.reset(); }

  dispose() {
    this.lost?.dispose(); this.lostHand?.dispose();
    this.root.removeFromParent();
    this.world.removeFromParent();
    this.hero?.dispose();
    this.bin.dispose();
  }
}
