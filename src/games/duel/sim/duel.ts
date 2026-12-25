/**
 * The Crownbreakers simulation: one 1v1 match, advanced one fixed tick at a
 * time. Pure and deterministic: no Math.random, clock, DOM or three.js; the
 * same state and inputs give the same next state on every machine, and
 * `save()` captures everything (including private bookkeeping) so `load()`
 * followed by `step()` is bit-identical to never having saved.
 *
 * A fight tick runs in this order: read buttons (edges, buffers, double taps)
 * → hit-stop freeze → each fighter decides (control) → movement and gravity →
 * bodies pushed apart, walls, camera gap → facing → projectiles → hits from
 * both sides resolved together (so trades happen) → round clock and KO.
 */
import { FIGHTERS, type FighterId, type FighterInfo } from '../config/fighters';
import {
  BEAM_AIR, C_AIRHEAVY, C_CROWN, C_HEAVY, C_SPECIAL, KNIFE_AIR, MOVE_DATA, ROCKET_SPREAD, SPIKE_HEIGHT, SPIKE_STEP, moveLength, projData,
  type MoveData, type ProjDef,
} from './moves';
import {
  MAX_GAP, MAX_HEALTH, MAX_METER, MOVE_SLOTS, NO_INPUT, STAGE_HALF, packInput, unpackInput,
  type DuelEvent, type DuelOptions, type DuelPhase, type DuelState, type FighterInput, type FighterState,
  type FighterStateName, type HitLevel, type IDuelSim, type MoveSlot, type Projectile, type ProjectileKind,
} from './types';

const DT = 1 / 60;
/** Gravity for jumps, m/s²: high, so jumps are quick and land with weight. */
const G = 46;
/** Gravity for a body knocked into the air (times the build's `fall`). */
const G_LAUNCHED = 34;
/** How fast friction stops a sliding fighter on the floor, m/s²; a body skidding on its back slides further. */
const FRICTION = 27;
const FRICTION_DOWN = 13;
/** Hitting the edge of the stage at this speed (m/s) bounces a fighter back off it. */
const WALL_SPEED = 4.5;
const WALL_BOUNCE = { vx: 3.4, vy: 9 };
/** Speed a slam drives an airborne rival down with, and how fast they bounce back up. */
const SLAM_VY = -20;
const GROUND_BOUNCE_VY = 8.5;
/** Ticks of hovering per jump, and the drift speed while hovering. */
const HOVER_TICKS = 75;
const HOVER_DRIFT = 2.4;
/** Tether: speed the rival is hauled in with, stun on arrival, longest a haul or a Full Mosaic hold can last. */
const PULL_SPEED = 15;
const PULL_STUN = 34;
const PULL_MAX = 60;
const HOLD_MAX = 150;
/** Metres a beam grows per tick. */
const BEAM_GROW = 0.9;
/** The sweep of High Noon: metres along the floor per tick, and while it burns the rival. */
const SWEEP = { from: 0.6, to: 11, step: 0.24, slow: 0.03 };
const INTRO_TICKS = 90;
const KO_TICKS = 72;
const ROUND_END_TICKS = 150;
/** A press is remembered this many ticks, so it can come out as soon as the fighter is free. */
const BUFFER = 6;
/** Two taps of a direction within this many ticks = dash. */
const TAP_WINDOW = 12;
const DOWN_TICKS = 36;
const GETUP_TICKS = 14;
/** Hits a launched rival can take before further hits pass through them. */
const JUGGLE_MAX = 3;
const COMBO_SCALE = 0.85;
const MIN_SCALE = 0.3;
/** Ticks the throw holds the rival before hurling them. */
const THROW_HOLD = 22;
/** Freeze when a Crown Art starts (the "flash"). */
const CROWN_FREEZE = 24;
/** Ticks after the active window during which a move that touched the rival can still be cancelled. */
const CANCEL_GRACE = 8;
const START_X = 2.5;

/**
 * Body size and weight per build: half width, height, crouch height, knockback
 * factor, how high launches lift them, how fast they fall, dash/backdash speed.
 */
const BUILD: Record<FighterInfo['build'], { hw: number; h: number; ch: number; weight: number; lift: number; fall: number; dash: number; back: number }> = {
  heavy: { hw: 0.45, h: 1.9, ch: 1.15, weight: 0.85, lift: 0.92, fall: 1.12, dash: 12, back: 9.5 },
  light: { hw: 0.32, h: 1.65, ch: 1.0, weight: 1.08, lift: 1.04, fall: 0.94, dash: 17, back: 13 },
  tall: { hw: 0.36, h: 2.05, ch: 1.25, weight: 1, lift: 1, fall: 1, dash: 14, back: 11.5 },
  medium: { hw: 0.36, h: 1.75, ch: 1.05, weight: 1, lift: 1, fall: 1, dash: 14, back: 11.5 },
  machine: { hw: 0.48, h: 2.0, ch: 1.2, weight: 0.82, lift: 0.9, fall: 1.15, dash: 11.5, back: 9 },
};
const DASH_TICKS = 14;
const BACKDASH_TICKS = 16;
const BACKDASH_INVULN = 6;

/** A fighter with the simulation's private bookkeeping. */
interface Fighter extends FighterState {
  /** Ticks left of hitstun, blockstun, lying down, getting up or being held. */
  stun: number;
  /** Bit i set = hit i of the current move has been used up. */
  hitMask: number;
  /** 1 once the current move has touched the rival (hit or block): it can be cancelled. */
  contact: number;
  armor: number;
  /** Air attacks used in this jump. */
  airUsed: number;
  /** Hits taken while launched (juggle limit) and in this combo (damage scaling). */
  juggle: number;
  taken: number;
  /** 1 = falls to the floor when landing; 0 = lands on its feet. */
  kdOnLand: number;
  invuln: number;
  /** Where the rival stood when the current move began (Rockfall falls there). */
  aimX: number;
  /** Ticks of hovering left in this jump, and how many of them do not need Up held. */
  hover: number;
  hoverFree: number;
  /** 1 while this body will bounce off the wall / the floor when it gets there, and whether it already has in this combo. */
  wbArm: number;
  wbUsed: number;
  gbArm: number;
  gbUsed: number;
  /** Packed input of the previous tick (for edges) and the input at the last press. */
  prev: number;
  bufIn: number;
  bufL: number;
  bufH: number;
  bufS: number;
  /** Double-tap tracking: last tapped direction and ticks since. */
  tapX: number;
  tapAge: number;
  dashDir: number;
  dashBuf: number;
}

interface Proj extends Projectile {
  hitsLeft: number;
  /** Ticks until it may hit again. */
  cd: number;
  power: number;
  /** 1 = made by a Crown Art (see CROWN_PROJ). */
  crown: number;
  /** 1 = a tether that has caught the rival. */
  latched: number;
  /** Which of its volley it is, from 0. */
  n: number;
  /** High Noon: how far in front of Helia the beam meets the floor. */
  aim: number;
}

interface SimState extends DuelState {
  fighters: [Fighter, Fighter];
  projectiles: Proj[];
  nextId: number;
  /** Seeded generator state (mulberry32); kept in the state so saving keeps it. */
  rng: number;
}

/** A hit about to be applied this tick. */
interface PendingHit {
  by: 0 | 1;
  dmg: number;
  level: HitLevel;
  hitstun: number;
  blockstun: number;
  push: number;
  /** Direction the victim is shoved. */
  dir: number;
  launch: number;
  blow: { vx: number; vy: number } | null;
  slam: boolean;
  /** Leaves the rival caught on the tether. */
  latch: boolean;
  knockdown: boolean;
  float: number;
  stop: number;
  heavy: boolean;
  chip: number;
  projectile: boolean;
  noJuggleLimit: boolean;
  crown: boolean;
  x: number;
  y: number;
}

const STATES: FighterStateName[] = ['intro', 'idle', 'walk', 'crouch', 'jump', 'dash', 'backdash', 'attack', 'block', 'crouchBlock', 'hit', 'launched', 'down', 'getup', 'thrown', 'hover', 'pulled', 'wallBounce', 'ko', 'win'];
const PHASES: DuelPhase[] = ['intro', 'fight', 'ko', 'roundEnd', 'matchEnd'];
const KINDS: ProjectileKind[] = ['boulder', 'spike', 'knife', 'beam', 'tether', 'swarm', 'hive', 'blast', 'rocket'];

/** Fighter fields saved as 64-bit floats (positions, speeds, health and meter can be fractional). */
const F_FLOAT = ['x', 'y', 'vx', 'vy', 'health', 'maxHealth', 'meter', 'aimX'] as const;
/** Fighter fields saved as 32-bit integers. */
const F_INT = ['fighter', 'facing', 'stateTicks', 'combo', 'wins', 'stun', 'hitMask', 'contact', 'armor', 'airUsed', 'juggle', 'taken', 'kdOnLand',
  'invuln', 'prev', 'bufIn', 'bufL', 'bufH', 'bufS', 'tapX', 'tapAge', 'dashDir', 'dashBuf',
  'hover', 'hoverFree', 'wbArm', 'wbUsed', 'gbArm', 'gbUsed'] as const;

const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const clampX = (x: number) => (x < -STAGE_HALF ? -STAGE_HALF : x > STAGE_HALF ? STAGE_HALF : x);
const approach0 = (v: number, d: number) => (v > 0 ? Math.max(0, v - d) : Math.min(0, v + d));
/** Knocked into the air and helpless. */
const reeling = (f: { state: FighterStateName }) => f.state === 'launched' || f.state === 'wallBounce';
const isSpecial = (s: MoveSlot) => s === 'special1' || s === 'special2';

function newFighter(index: number): Fighter {
  const info = FIGHTERS[index];
  const maxHealth = MAX_HEALTH * info.health;
  return {
    fighter: index, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: maxHealth, maxHealth, meter: 0, state: 'intro', move: null,
    stateTicks: 0, combo: 0, wins: 0, stun: 0, hitMask: 0, contact: 0, armor: 0, airUsed: 0, juggle: 0, taken: 0, kdOnLand: 0,
    invuln: 0, prev: 0, bufIn: 0, bufL: 0, bufH: 0, bufS: 0, tapX: 0, tapAge: 99, dashDir: 0, dashBuf: 0,
    aimX: 0, hover: 0, hoverFree: 0, wbArm: 0, wbUsed: 0, gbArm: 0, gbUsed: 0,
  };
}

export class DuelSim implements IDuelSim {
  readonly options: DuelOptions;
  private s: SimState;
  private ev: DuelEvent[] = [];

  constructor(options: DuelOptions) {
    this.options = options;
    const n = FIGHTERS.length;
    const pick = (v: number) => ((Math.floor(v) % n) + n) % n;
    this.s = {
      tick: 0, phase: 'intro', phaseTicks: 0, round: 1, timer: 0,
      fighters: [newFighter(pick(options.fighters[0])), newFighter(pick(options.fighters[1]))],
      projectiles: [], roundWinner: -1, matchWinner: -1, hitstop: 0, nextId: 1,
      rng: (options.seed >>> 0) || 1,
    };
    this.startRound();
  }

  get state(): DuelState { return this.s; }

  /** Next number from the seeded generator, in [0, 1). Reserved for random effects; kept in the state. */
  random(): number {
    const a = (this.s.rng + 0x6d2b79f5) >>> 0;
    this.s.rng = a;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private info(f: Fighter) { return FIGHTERS[f.fighter]; }
  private id(f: Fighter): FighterId { return FIGHTERS[f.fighter].id; }
  private body(f: Fighter) { return BUILD[FIGHTERS[f.fighter].build]; }
  private data(f: Fighter): MoveData | null { return f.move ? MOVE_DATA[this.id(f)][f.move] : null; }

  /** Health, places and stances back to the start; meter and wins carry over. */
  private startRound() {
    const s = this.s;
    s.phase = 'intro';
    s.phaseTicks = 0;
    s.timer = Math.max(1, Math.round(this.options.roundSeconds * 60));
    s.projectiles = [];
    s.roundWinner = -1;
    s.hitstop = 0;
    s.nextId = 1;
    s.fighters.forEach((f, i) => {
      Object.assign(f, {
        x: i === 0 ? -START_X : START_X, y: 0, vx: 0, vy: 0, facing: i === 0 ? 1 : -1, health: f.maxHealth, state: 'intro', move: null,
        stateTicks: 0, combo: 0, stun: 0, hitMask: 0, contact: 0, armor: 0, airUsed: 0, juggle: 0, taken: 0, kdOnLand: 0, invuln: 0,
        bufIn: 0, bufL: 0, bufH: 0, bufS: 0, tapX: 0, tapAge: 99, dashDir: 0, dashBuf: 0,
        aimX: 0, hover: 0, hoverFree: 0, wbArm: 0, wbUsed: 0, gbArm: 0, gbUsed: 0,
      });
    });
  }

  // ------------------------------------------------------------------ the tick

  step(inputs: [FighterInput, FighterInput]): DuelEvent[] {
    const s = this.s;
    this.ev = [];
    s.tick++;
    const [f0, f1] = s.fighters;
    switch (s.phase) {
      case 'intro':
        if (s.phaseTicks === 0) this.ev.push({ type: 'round', n: s.round });
        f0.prev = packInput(inputs[0]);
        f1.prev = packInput(inputs[1]);
        s.phaseTicks++;
        if (s.phaseTicks >= INTRO_TICKS) {
          s.phase = 'fight';
          s.phaseTicks = 0;
          for (const f of s.fighters) { f.state = 'idle'; f.stateTicks = 0; }
          this.ev.push({ type: 'fight' });
        }
        break;
      case 'fight':
        this.readInput(f0, inputs[0]);
        this.readInput(f1, inputs[1]);
        if (s.hitstop > 0) { s.hitstop--; break; }
        s.phaseTicks++;
        this.simulate(inputs, true);
        if (s.phase === 'fight') this.checkRoundOver();
        break;
      case 'ko':
        s.phaseTicks++;
        if (s.hitstop > 0) s.hitstop--;
        else this.simulate([NO_INPUT, NO_INPUT], false);
        if (s.phaseTicks >= KO_TICKS) this.endRound();
        break;
      case 'roundEnd':
        s.phaseTicks++;
        this.simulate([NO_INPUT, NO_INPUT], false);
        if (s.phaseTicks >= ROUND_END_TICKS) {
          const need = Math.max(1, this.options.roundsToWin);
          const w = f0.wins >= need ? 0 : f1.wins >= need ? 1 : -1;
          if (w >= 0) {
            s.phase = 'matchEnd';
            s.phaseTicks = 0;
            s.matchWinner = w as 0 | 1;
            this.ev.push({ type: 'matchEnd', winner: w as 0 | 1 });
          } else {
            s.round++;
            this.startRound();
          }
        }
        break;
      case 'matchEnd':
        s.phaseTicks++;
        this.simulate([NO_INPUT, NO_INPUT], false);
        break;
    }
    return this.ev;
  }

  /** Edges, buffered presses and double taps. Runs even during hit-stop so presses there are not lost. */
  private readInput(f: Fighter, inp: FighterInput) {
    const now = packInput(inp);
    const prev = unpackInput(f.prev);
    if (inp.light && !prev.light) { f.bufL = BUFFER; f.bufIn = now; }
    if (inp.heavy && !prev.heavy) { f.bufH = BUFFER; f.bufIn = now; }
    if (inp.special && !prev.special) { f.bufS = BUFFER; f.bufIn = now; }
    if (inp.x !== 0 && inp.x !== prev.x) {
      if (f.tapX === inp.x && f.tapAge <= TAP_WINDOW && !inp.down && !inp.up) { f.dashDir = inp.x; f.dashBuf = BUFFER; f.tapX = 0; }
      else { f.tapX = inp.x; f.tapAge = 0; }
    }
    f.prev = now;
  }

  /** One unfrozen tick. `live` = the fight is on (control and hits); otherwise bodies just settle. */
  private simulate(inputs: [FighterInput, FighterInput], live: boolean) {
    const s = this.s;
    const [f0, f1] = s.fighters;
    const px0 = f0.x, px1 = f1.x;
    this.control(0, live ? inputs[0] : NO_INPUT, live);
    this.control(1, live ? inputs[1] : NO_INPUT, live);
    this.physics(0);
    this.physics(1);
    this.separate(px0, px1);
    this.face(f0, f1);
    this.face(f1, f0);
    const hits: [PendingHit | null, PendingHit | null] = [null, null];
    const projHits = this.stepProjectiles(live);
    if (live) {
      hits[0] = this.melee(0);
      hits[1] = this.melee(1);
      this.throws();
    }
    // Melee and projectile hits of this tick all land together, so trades happen.
    if (hits[0]) this.applyHit(hits[0]);
    if (hits[1]) this.applyHit(hits[1]);
    for (const h of projHits) this.applyHit(h);
    for (const f of s.fighters) {
      if (f.bufL > 0) f.bufL--;
      if (f.bufH > 0) f.bufH--;
      if (f.bufS > 0) f.bufS--;
      if (f.dashBuf > 0) f.dashBuf--;
      if (f.invuln > 0) f.invuln--;
      if (f.tapAge < 99) f.tapAge++;
      f.stateTicks++;
    }
    if (live) {
      if (s.timer > 0) s.timer--;
    }
  }

  // ------------------------------------------------------------------ deciding

  private go(f: Fighter, st: FighterStateName) {
    if (f.state !== st) { f.state = st; f.stateTicks = 0; }
    if (st !== 'attack') f.move = null;
    // `stun` only means something while reeling, lying down or held; free states start clear.
    if (st !== 'hit' && st !== 'down' && st !== 'getup' && st !== 'thrown' && st !== 'pulled') f.stun = 0;
  }

  private control(i: 0 | 1, inp: FighterInput, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    switch (f.state) {
      case 'intro': case 'ko': case 'win':
        return;
      case 'thrown':
        // Released early (the thrower was hit): fall.
        if (!(r.state === 'attack' && r.move === 'throw' && r.hitMask & 1)) { this.go(f, 'launched'); f.kdOnLand = 1; f.vy = 2; }
        return;
      case 'hit':
        if (--f.stun <= 0) this.neutral(i, inp, live);
        return;
      case 'block': case 'crouchBlock':
        if (f.stun > 0) {
          f.stun--;
          // Blockstun: locked in a guard, but may switch between standing and crouching.
          f.state = inp.down ? 'crouchBlock' : 'block';
          return;
        }
        this.neutral(i, inp, live);
        return;
      case 'launched': case 'wallBounce':
        return;
      case 'pulled':
        // The line is gone (she was hit, or it ran out): free again.
        if (!s.projectiles.some((p) => p.latched && p.owner !== i)) {
          if (f.y > 0) { this.go(f, 'launched'); f.kdOnLand = 0; } else this.neutral(i, inp, live);
        }
        return;
      case 'down':
        if (--f.stun <= 0) {
          if (f.health <= 0) { this.go(f, 'ko'); return; }
          this.go(f, 'getup'); f.stun = GETUP_TICKS;
        }
        return;
      case 'getup':
        if (--f.stun <= 0) { this.go(f, 'idle'); f.invuln = 2; }
        return;
      case 'jump':
        if (live && this.tryAttack(i)) return;
        // Heroes that fly hang in the air near the top of the jump while Up is held.
        if (live && inp.up && f.hover > 0 && f.vy <= 1.5 && f.y > 0.8) { this.go(f, 'hover'); this.hoverTick(f, inp); }
        return;
      case 'hover':
        if (live && this.tryAttack(i)) return;
        if (!live || f.hover <= 0 || !(inp.up || f.hoverFree > 0)) { this.go(f, 'jump'); f.hoverFree = 0; return; }
        this.hoverTick(f, inp);
        return;
      case 'dash': case 'backdash': {
        const len = f.state === 'dash' ? DASH_TICKS : BACKDASH_TICKS;
        const b = this.body(f);
        const t = f.stateTicks / len;
        const speed = (f.state === 'dash' ? b.dash : b.back) * (1 - t * t);
        f.vx = (f.state === 'dash' ? f.facing : -f.facing) * speed;
        // A forward dash may be cut short by an attack.
        if (f.state === 'dash' && f.stateTicks >= 4 && live && this.tryAttack(i)) return;
        if (f.stateTicks >= len) this.neutral(i, inp, live);
        return;
      }
      case 'attack':
        this.attackTick(i, inp, live);
        return;
      default:
        this.neutral(i, inp, live);
    }
  }

  /** One tick of hanging in the air: no falling, a slow drift. */
  private hoverTick(f: Fighter, inp: FighterInput) {
    f.hover--;
    if (f.hoverFree > 0) f.hoverFree--;
    f.vy = 0;
    const want = inp.x * HOVER_DRIFT;
    f.vx = want + approach0(f.vx - want, 20 * DT);
  }

  /** Free on the ground: attack, dash, jump, guard, crouch, walk or stand. */
  private neutral(i: 0 | 1, inp: FighterInput, live: boolean) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    if (f.taken) { f.taken = 0; f.juggle = 0; f.wbUsed = 0; f.gbUsed = 0; r.combo = 0; }
    f.wbArm = 0;
    f.gbArm = 0;
    f.kdOnLand = 0;
    if (f.y > 0) { this.go(f, 'jump'); return; }
    if (!live) { this.go(f, 'idle'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (this.tryAttack(i)) return;
    if (f.dashBuf > 0) {
      const fwd = f.dashDir === f.facing;
      f.dashBuf = 0;
      this.go(f, fwd ? 'dash' : 'backdash');
      f.stateTicks = 0;
      if (!fwd) f.invuln = BACKDASH_INVULN;
      this.ev.push({ type: 'dash', who: i, x: f.x });
      return;
    }
    const info = this.info(f);
    if (inp.up) {
      this.go(f, 'jump');
      f.airUsed = 0;
      f.hover = info.flies ? HOVER_TICKS : 0;
      f.hoverFree = 0;
      f.vy = Math.sqrt(2 * G * info.jump);
      f.vx = inp.x * (3.2 + info.walk * 0.6);
      this.ev.push({ type: 'jump', who: i, x: f.x });
      return;
    }
    if (inp.block) { this.go(f, inp.down ? 'crouchBlock' : 'block'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (inp.down) { this.go(f, 'crouch'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (inp.x !== 0) {
      this.go(f, 'walk');
      f.vx = inp.x * (inp.x === f.facing ? info.walk : info.walk * 0.8);
      return;
    }
    this.go(f, 'idle');
    f.vx = approach0(f.vx, FRICTION * DT);
  }

  /** Which move a buffered press asks for (null = none or not available). */
  private wanted(i: 0 | 1, cancelling = false): MoveSlot | null {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    const d = unpackInput(f.bufIn);
    if (f.y > 0) {
      // One attack per jump; heroes that fly get two.
      if (!cancelling && f.airUsed >= (this.info(f).flies ? 2 : 1)) return null;
      if (f.bufS > 0 && MOVE_DATA[this.id(f)].special1.air) return 'special1';
      return f.bufH > 0 ? 'airHeavy' : f.bufL > 0 ? 'airLight' : null;
    }
    if (f.bufS > 0) {
      if (d.down && f.meter >= MAX_METER) return 'crownArt';
      return d.x !== 0 ? 'special2' : 'special1';
    }
    if (f.bufH > 0) {
      const b = this.body(f).hw + this.body(r).hw;
      if (d.x === f.facing && !d.down && Math.abs(r.x - f.x) <= b + 0.45 && r.y <= 0) return 'throw';
      return d.down ? 'crouchHeavy' : 'heavy';
    }
    if (f.bufL > 0) return d.down ? 'crouchLight' : 'light';
    return null;
  }

  /** A special that throws one of the single projectiles waits until the last one is gone. */
  private projectileBusy(i: 0 | 1, slot: MoveSlot) {
    const m = MOVE_DATA[this.id(this.s.fighters[i])][slot];
    if (slot === 'crownArt' || !m.proj) return false;
    const kind = m.proj[0].kind;
    return this.s.projectiles.some((p) => p.owner === i && p.kind === kind);
  }

  private tryAttack(i: 0 | 1): boolean {
    const slot = this.wanted(i);
    const f = this.s.fighters[i];
    if (!slot) return false;
    f.bufL = f.bufH = f.bufS = 0;
    if (this.projectileBusy(i, slot)) return false;
    this.startMove(i, slot);
    this.moveEffects(i, true);
    return true;
  }

  private startMove(i: 0 | 1, slot: MoveSlot) {
    const s = this.s;
    const f = s.fighters[i];
    const m = MOVE_DATA[this.id(f)][slot];
    f.state = 'attack';
    f.move = slot;
    f.stateTicks = 0;
    f.hitMask = 0;
    f.contact = 0;
    f.armor = m.armor ?? 0;
    f.aimX = s.fighters[1 - i].x;
    if (f.y > 0) f.airUsed++;
    f.bufL = f.bufH = f.bufS = 0;
    if (f.y <= 0) f.vx = 0;
    this.ev.push({ type: 'swing', by: i, slot });
    if (isSpecial(slot)) this.ev.push({ type: 'special', by: i, slot: slot as 'special1' | 'special2' });
    if (slot === 'crownArt') {
      f.meter = 0;
      this.ev.push({ type: 'crownArt', by: i });
      s.hitstop = Math.max(s.hitstop, CROWN_FREEZE);
    }
  }

  /** One tick of a move in progress: cancels, movement, teleport, projectiles, and its end. */
  private attackTick(i: 0 | 1, inp: FighterInput, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const m = this.data(f)!;
    const t = f.stateTicks;
    const S = m.def.startup, A = m.def.active;
    if (t >= moveLength(m)) {
      f.move = null;
      if (f.y <= 0) { this.neutral(i, inp, live); return; }
      f.airUsed = Math.max(1, f.airUsed);
      if (m.endHover && live) { this.go(f, 'hover'); f.airUsed = 1; f.hover = m.endHover; f.hoverFree = m.endHover; f.vx = 0; this.hoverTick(f, inp); }
      else this.go(f, 'jump');
      return;
    }
    // Cancel a move that touched the rival into a stronger one.
    if (live && f.contact && t < S + A + CANCEL_GRACE) {
      const next = this.wanted(i, true);
      if (next && next !== f.move && this.canCancel(m, next) && !this.projectileBusy(i, next)) {
        this.startMove(i, next);
        this.attackTick(i, inp, live);
        return;
      }
    }
    // Throw: hold the rival, then hurl them.
    if (f.move === 'throw' && f.hitMask & 1 && t === S + THROW_HOLD && r.state === 'thrown') {
      const dmg = this.scaled(r, m.hits[0]);
      r.health -= dmg;
      f.meter = Math.min(MAX_METER, f.meter + dmg * 0.1 + 1);
      r.meter = Math.min(MAX_METER, r.meter + dmg * 0.05);
      r.taken++;
      f.combo = r.taken;
      this.go(r, 'launched');
      r.kdOnLand = 1;
      r.vy = 7.5;
      r.vx = f.facing * 6 * this.body(r).weight;
      r.y = Math.max(r.y, 0.01);
      this.ev.push({ type: 'hit', by: i, x: (f.x + r.x) / 2, y: 1.2, damage: dmg, heavy: true, blocked: false, projectile: false });
      s.hitstop = Math.max(s.hitstop, m.stop);
      if (r.health <= 0) r.health = 0;
    }
    this.moveEffects(i, live);
  }

  /** Come out on the far side of the rival, facing them. */
  private stepBehind(f: Fighter, r: Fighter) {
    const b = this.body(f).hw + this.body(r).hw + 0.25;
    const dir = sign(r.x - f.x) || f.facing;
    let nx = r.x + dir * b;
    if (Math.abs(nx) > STAGE_HALF) nx = r.x - dir * b; // no room behind: come out in front
    f.x = clampX(nx);
    f.facing = (sign(r.x - f.x) || f.facing) as 1 | -1;
  }

  /** What the move does to its owner on this tick: teleport, pushes, driving forward, projectiles. */
  private moveEffects(i: 0 | 1, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const m = this.data(f)!;
    const t = f.stateTicks;
    if (m.teleport !== undefined && t === m.teleport) {
      this.stepBehind(f, r);
    }
    if (m.blinks && f.contact && r.state === 'hit' && m.blinks.includes(t)) this.stepBehind(f, r);
    if (m.impulses) for (const im of m.impulses) if (im.at === t) {
      if (im.vx !== undefined) f.vx = f.facing * im.vx;
      if (im.vy !== undefined) { f.vy = im.vy; if (im.vy > 0 && f.y <= 0) f.y = 0.001; }
    }
    if (m.drive && t >= m.drive.from && t < m.drive.to) f.vx = f.facing * m.drive.vx;
    else if (f.y <= 0 && !(m.impulses && m.impulses.some((im) => im.at === t))) f.vx = approach0(f.vx, FRICTION * DT);
    if (m.lift && t >= m.lift.from && t < m.lift.to) { f.vy = m.lift.vy; if (f.y <= 0) f.y = 0.001; }
    if (m.hang && t >= m.hang.from && t < m.hang.to && f.y > 0) { f.vx = 0; f.vy = 0; }
    if (m.follow && f.contact && reeling(r)) {
      // Rise with the rival, cutting all the way.
      const gap = this.body(f).hw + this.body(r).hw + 0.15;
      f.vx = Math.max(-8, Math.min(8, (r.x - f.facing * gap - f.x) * 10));
      f.vy = Math.max(-8, Math.min(8, (Math.max(0.05, r.y - 0.15) - f.y) * 10));
      if (f.y <= 0) f.y = 0.001;
    }
    if (m.proj && live) for (const v of m.proj) {
      const k = t - v.at;
      if (k < 0) continue;
      const n = v.every > 0 ? k / v.every : k;
      if (Number.isInteger(n) && n < v.count) this.spawn(i, v.kind, n, f.move === 'crownArt');
    }
  }

  /** Is this fighter held up by a hover or by its move this tick (no gravity)? */
  private weightless(f: Fighter) {
    if (f.state === 'hover') return true;
    const m = this.data(f);
    if (!m) return false;
    const t = f.stateTicks;
    if (m.lift && t >= m.lift.from && t < m.lift.to) return true;
    if (m.hang && t >= m.hang.from && t < m.hang.to) return true;
    return !!m.follow && !!f.contact && reeling(this.s.fighters[f === this.s.fighters[0] ? 1 : 0]);
  }

  private canCancel(m: MoveData, next: MoveSlot) {
    if (next === 'heavy' || next === 'crouchHeavy') return !!(m.cancel & C_HEAVY);
    if (isSpecial(next)) return !!(m.cancel & C_SPECIAL);
    if (next === 'crownArt') return !!(m.cancel & C_CROWN);
    if (next === 'airHeavy') return !!(m.cancel & C_AIRHEAVY);
    return false;
  }

  // ------------------------------------------------------------------ moving

  private physics(i: 0 | 1) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    if (f.state === 'thrown') return;
    const airborne = f.y > 0 || f.vy > 0;
    if (airborne) {
      if (!this.weightless(f)) f.vy -= (reeling(f) ? G_LAUNCHED * this.body(f).fall : G) * DT;
      f.x += f.vx * DT;
      f.y += f.vy * DT;
      if (f.y <= 0) {
        f.y = 0;
        f.vy = 0;
        if (reeling(f) && f.gbArm && !f.gbUsed) {
          // Slammed into the floor: up they go again, once per combo.
          f.gbArm = 0;
          f.gbUsed = 1;
          f.y = 0.001;
          f.vy = GROUND_BOUNCE_VY * this.body(f).lift;
          f.kdOnLand = 1;
          this.go(f, 'launched');
          f.stateTicks = 0;
          this.ev.push({ type: 'groundBounce', who: i, x: f.x, y: 0 });
        } else this.land(i);
      }
    } else {
      f.x += f.vx * DT;
      // Sliding after a shove slows down unless the fighter is driving itself.
      if (f.state === 'hit' || f.state === 'block' || f.state === 'crouchBlock' || f.state === 'down' || f.state === 'ko' || f.state === 'win' || f.state === 'getup') {
        f.vx = approach0(f.vx, (f.state === 'down' || f.state === 'ko' ? FRICTION_DOWN : FRICTION) * DT);
      }
    }
    if (Math.abs(f.x) >= STAGE_HALF && f.wbArm && !f.wbUsed && sign(f.vx) === sign(f.x) && Math.abs(f.vx) >= WALL_SPEED && (f.state === 'hit' || f.state === 'launched')) {
      // Thrown into the edge of the stage: rebound into the air, once per combo.
      const side = sign(f.x);
      f.wbArm = 0;
      f.wbUsed = 1;
      f.vx = -side * WALL_BOUNCE.vx;
      f.vy = WALL_BOUNCE.vy * this.body(f).lift;
      f.y = Math.max(f.y, 0.01);
      f.kdOnLand = 1;
      f.juggle = Math.min(f.juggle, JUGGLE_MAX - 1);
      this.go(f, 'wallBounce');
      this.ev.push({ type: 'wallBounce', who: i, x: side * STAGE_HALF, y: f.y + this.height(f) * 0.5 });
    }
    f.x = clampX(f.x);
    // The thrower holds the rival just in front.
    if (f.state === 'attack' && f.move === 'throw' && f.hitMask & 1 && r.state === 'thrown') {
      r.x = clampX(f.x + f.facing * (this.body(f).hw + this.body(r).hw + 0.1));
      r.y = 0.3 + Math.min(0.6, f.stateTicks * 0.03);
      r.vx = r.vy = 0;
    }
  }

  private land(i: 0 | 1) {
    const f = this.s.fighters[i];
    const m = this.data(f);
    switch (f.state) {
      case 'jump':
        this.go(f, 'idle');
        f.vx = 0;
        this.ev.push({ type: 'land', who: i, x: f.x });
        break;
      case 'launched': case 'wallBounce':
        f.wbArm = f.gbArm = 0;
        if (f.health <= 0) { this.go(f, 'ko'); f.vx *= 0.6; this.ev.push({ type: 'knockdown', who: i, x: f.x }); break; }
        if (f.kdOnLand) {
          this.go(f, 'down');
          f.stun = DOWN_TICKS;
          f.vx *= 0.6;
          this.ev.push({ type: 'knockdown', who: i, x: f.x });
        } else {
          this.go(f, 'idle');
          f.vx = 0;
          this.ev.push({ type: 'land', who: i, x: f.x });
        }
        f.juggle = 0;
        break;
      case 'attack':
        this.ev.push({ type: 'land', who: i, x: f.x });
        if (f.move === 'airLight' || f.move === 'airHeavy') { this.go(f, 'idle'); f.vx = 0; }
        else if (m?.air) { f.stateTicks = Math.max(f.stateTicks, moveLength(m) - 8); f.vx = 0; }
        else if (m?.endOnLand) { f.stateTicks = Math.max(f.stateTicks, m.def.startup + m.def.active); f.vx = 0; }
        else f.vx = 0;
        break;
      default:
        f.vx = 0;
    }
  }

  private solid(f: Fighter) {
    return f.state !== 'thrown';
  }

  /** Bodies cannot overlap; walls; and the two never get further apart than the camera can hold. */
  private separate(px0: number, px1: number) {
    const [a, b] = this.s.fighters;
    const ba = this.body(a), bb = this.body(b);
    if (this.solid(a) && this.solid(b)) {
      const ha = a.state === 'down' ? 0.5 : ba.h, hb = b.state === 'down' ? 0.5 : bb.h;
      const vertical = a.y < b.y + hb && b.y < a.y + ha;
      const min = ba.hw + bb.hw;
      const dx = b.x - a.x;
      if (vertical && Math.abs(dx) < min) {
        // Who is on the left: by position, or by who was on the left last tick when they stand on the same spot.
        const dir = dx !== 0 ? sign(dx) : (px1 - px0 !== 0 ? sign(px1 - px0) : a.facing);
        const over = min - Math.abs(dx);
        a.x = clampX(a.x - dir * over / 2);
        b.x = clampX(b.x + dir * over / 2);
        const left = min - Math.abs(b.x - a.x);
        if (left > 1e-9) {
          // One is against a wall: the other takes the rest.
          if (Math.abs(a.x) >= STAGE_HALF) b.x = clampX(a.x + dir * min);
          else a.x = clampX(b.x - dir * min);
        }
      }
    }
    const gap = Math.abs(b.x - a.x);
    if (gap > MAX_GAP) {
      const excess = gap - MAX_GAP;
      const dir = sign(b.x - a.x);
      // Blame whoever moved away this tick; if neither did, share it.
      const awayA = Math.max(0, -(a.x - px0) * dir), awayB = Math.max(0, (b.x - px1) * dir);
      const tot = awayA + awayB;
      const shareA = tot > 0 ? awayA / tot : 0.5;
      a.x = clampX(a.x + dir * excess * shareA);
      b.x = clampX(b.x - dir * excess * (1 - shareA));
    }
  }

  private face(f: Fighter, r: Fighter) {
    if (f.y > 0 && f.state !== 'hover') return;
    switch (f.state) {
      case 'hover':
      case 'idle': case 'walk': case 'crouch': case 'block': case 'crouchBlock': case 'hit': case 'getup': case 'intro': {
        const d = sign(r.x - f.x);
        if (d !== 0) f.facing = d as 1 | -1;
      }
    }
  }

  // ------------------------------------------------------------------ hitting

  private height(f: Fighter) {
    const b = this.body(f);
    switch (f.state) {
      case 'crouch': case 'crouchBlock': return b.ch;
      case 'attack': return f.move === 'crouchLight' || f.move === 'crouchHeavy' ? b.ch : b.h;
      case 'down': return 0.45;
      case 'launched': case 'wallBounce': return b.h * 0.7;
      default: return b.h;
    }
  }

  /** Can anything touch this fighter right now? */
  private hittable(f: Fighter) {
    if (f.health <= 0 || f.invuln > 0) return false;
    switch (f.state) {
      case 'down': case 'getup': case 'ko': case 'win': case 'intro': case 'thrown': return false;
    }
    const m = this.data(f);
    if (m?.invuln && f.stateTicks >= m.invuln[0] && f.stateTicks < m.invuln[1]) return false;
    return true;
  }

  private scaled(r: Fighter, dmg: number) {
    let k = 1;
    for (let n = 0; n < r.taken && k > MIN_SCALE; n++) k *= COMBO_SCALE;
    k = Math.max(MIN_SCALE, k);
    return Math.max(1, Math.round(dmg * k));
  }

  /** The hit, if any, fighter i's move lands this tick. */
  private melee(i: 0 | 1): PendingHit | null {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    if (f.state !== 'attack' || f.move === 'throw') return null;
    const m = this.data(f)!;
    const n = m.hits.length;
    const t = f.stateTicks - m.def.startup;
    if (n === 0 || t < 0 || t >= m.def.active) return null;
    const k = Math.floor((t * n) / m.def.active);
    if (f.hitMask & (1 << k)) return null;
    if (!this.hittable(r)) return null;
    if (reeling(r) && r.juggle >= JUGGLE_MAX && !m.noJuggleLimit) return null;
    const x0 = f.x + f.facing * m.box.back * -1, x1 = f.x + f.facing * m.box.reach;
    const hx0 = Math.min(x0, x1), hx1 = Math.max(x0, x1);
    const hy0 = f.y + m.box.lo, hy1 = f.y + m.box.hi;
    const rb = this.body(r);
    const rx0 = r.x - rb.hw, rx1 = r.x + rb.hw, ry0 = r.y, ry1 = r.y + this.height(r);
    if (hx1 < rx0 || rx1 < hx0 || hy1 < ry0 || ry1 < hy0) return null;
    f.hitMask |= 1 << k;
    const last = k === n - 1;
    return {
      by: i, dmg: m.hits[k], level: m.def.level, hitstun: k === 0 && m.pin ? m.pin : m.hitstun, blockstun: m.blockstun, push: m.push,
      dir: sign(r.x - f.x) || f.facing, launch: m.launch && last ? m.launch : 0, blow: last && m.blow ? m.blow : null, slam: !!m.slam, latch: false,
      knockdown: !!m.knockdown && last, float: !last && m.float ? m.float : 0, stop: last && m.lastStop ? m.lastStop : m.stop, heavy: m.heavy || (last && !!m.blow), chip: m.chip,
      projectile: false, noJuggleLimit: !!m.noJuggleLimit, crown: f.move === 'crownArt',
      x: (Math.max(hx0, rx0) + Math.min(hx1, rx1)) / 2, y: (Math.max(hy0, ry0) + Math.min(hy1, ry1)) / 2,
    };
  }

  /** Throws connect on their first active tick against a grounded rival in reach. Both throwing at once: both miss. */
  private throws() {
    const s = this.s;
    const grabbing = [0, 1].map((i) => {
      const f = s.fighters[i];
      if (f.state !== 'attack' || f.move !== 'throw') return false;
      const m = this.data(f)!;
      return f.stateTicks === m.def.startup;
    });
    if (grabbing[0] && grabbing[1]) return;
    for (const i of [0, 1] as const) {
      if (!grabbing[i]) continue;
      const f = s.fighters[i];
      const r = s.fighters[1 - i];
      const m = this.data(f)!;
      f.hitMask |= 2; // the throw's single try is used
      if (!this.hittable(r) || r.y > 0) continue;
      if (r.stun > 0 || !['idle', 'walk', 'crouch', 'block', 'crouchBlock', 'dash', 'attack'].includes(r.state)) continue;
      if (Math.abs(r.x - f.x) > this.body(f).hw + this.body(r).hw + m.def.reach * 0.5) continue;
      this.go(r, 'thrown');
      r.stun = THROW_HOLD;
      r.vx = r.vy = 0;
      f.hitMask |= 1;
      f.contact = 1;
      this.ev.push({ type: 'throw', by: i });
    }
  }

  /** Make projectile number `n` of a volley. */
  private spawn(i: 0 | 1, kind: ProjectileKind, n: number, crownMove: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const crown = crownMove ? 1 : 0;
    const d = projData(kind, crown);
    const p: Proj = {
      id: s.nextId, owner: i, kind, x: f.x + f.facing * d.dx, y: f.y + d.y, vx: f.facing * d.vx, vy: d.vy, ticks: 0, size: 0,
      hitsLeft: d.hits, cd: 0, power: d.power, crown, latched: 0, n, aim: SWEEP.from,
    };
    switch (kind) {
      case 'boulder':
        // Rockfall comes down where the rival stood when he raised his arm; Aftershock's on where they are now.
        if (crown && f.hitMask & 1) return; // the spike that hit has already called it down
        if (crown) f.hitMask |= 1;
        p.x = crown ? r.x : f.aimX;
        p.y = d.y;
        p.vx = 0;
        break;
      case 'spike':
        p.x += f.facing * n * SPIKE_STEP;
        p.y = 0;
        if (Math.abs(p.x) > STAGE_HALF + 0.3) return;
        if (f.hitMask & 1) p.hitsLeft = 0; // one spike of the row hits; the rest are for show
        break;
      case 'knife':
        if (f.y > 0) { p.vx = f.facing * d.vx * KNIFE_AIR.x; p.vy = d.vx * KNIFE_AIR.y; }
        break;
      case 'beam':
        if (!crown && f.y > 0) { p.vx = f.facing * BEAM_AIR.x; p.vy = BEAM_AIR.y; }
        break;
      case 'rocket': {
        // Time until it is back down at chest height, then the speed that covers the distance by then.
        const T = (d.vy + Math.sqrt(d.vy * d.vy + 2 * d.gravity * (p.y - 0.9))) / d.gravity;
        p.vx = (clampX(r.x + ROCKET_SPREAD[n % ROCKET_SPREAD.length]) - p.x) / T;
      }
    }
    if (kind !== 'spike' && kind !== 'rocket') p.x = clampX(p.x);
    s.nextId++;
    s.projectiles.push(p);
    this.ev.push({ type: 'projectile', owner: i, kind, x: p.x, y: p.y });
  }

  /** Move projectiles, let opposing ones cancel, and collect the hits they land. */
  private stepProjectiles(live: boolean): PendingHit[] {
    const s = this.s;
    const out: PendingHit[] = [];
    const list = s.projectiles;
    for (const p of list) {
      const d = projData(p.kind, p.crown);
      const f = s.fighters[p.owner], r = s.fighters[1 - p.owner];
      p.ticks++;
      if (p.cd > 0) p.cd--;
      if (p.kind === 'beam') { this.aimBeam(p, d, f, r); continue; }
      if (p.latched) { this.haul(p, f, r); continue; }
      if (p.kind === 'spike') p.size = Math.min(SPIKE_HEIGHT, SPIKE_HEIGHT * p.ticks / 7);
      if (d.homing > 0 && p.ticks <= d.homing) {
        // Steer toward the rival's chest at a constant speed.
        const tx = r.x - p.x, ty = r.y + 1.0 - p.y;
        const len = Math.sqrt(tx * tx + ty * ty) || 1;
        const sp = d.vx;
        p.vx += (tx / len * sp - p.vx) * 0.06;
        p.vy += (ty / len * sp - p.vy) * 0.06;
      }
      p.vy -= d.gravity * DT;
      // The wall of tiles grinds through a rival slowly, so every row of it bites.
      const grind = p.kind === 'hive' && p.hitsLeft > 0 && this.hittable(r) && this.touches(p, d, r) ? 0.35 : 1;
      p.x += p.vx * DT * grind;
      p.y += p.vy * DT;
    }
    // Opposing projectiles that touch: the stronger flies on, equals destroy each other.
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = list[a], q = list[b];
      if (p.owner === q.owner || p.power <= 0 || q.power <= 0 || p.latched || q.latched) continue;
      if (!this.clash(p, q)) continue;
      const pp = p.power;
      if (pp <= q.power) p.power = -1;
      if (q.power <= pp) q.power = -1;
    }
    if (live) for (const p of list) {
      if (p.power < 0 || p.cd > 0 || p.hitsLeft <= 0 || p.latched) continue;
      const d = projData(p.kind, p.crown);
      const r = s.fighters[1 - p.owner];
      if (!this.hittable(r)) continue;
      if (reeling(r) && r.juggle >= JUGGLE_MAX && !p.crown) continue;
      if (p.kind === 'spike' && p.ticks > 16) continue;
      if (p.kind === 'rocket' && p.vy > 0) continue;
      if (!this.touches(p, d, r)) continue;
      p.hitsLeft--;
      p.cd = d.every;
      out.push(this.projHit(p, d, r, p.hitsLeft <= 0));
      if (p.kind === 'spike') this.rowHit(p);
      if (p.kind === 'tether' && !this.blocks(r, d.level) && !this.armored(r)) { p.latched = 1; p.vx = 0; p.x = r.x; p.y = r.y + 1.1; }
    }
    s.projectiles = s.projectiles.filter((p) => this.alive(p));
    return out;
  }

  /** One spike of Aftershock struck: the others are spent and the boulder comes down on the rival at once. */
  private rowHit(p: Proj) {
    const f = this.s.fighters[p.owner];
    for (const q of this.s.projectiles) if (q.owner === p.owner && q.kind === 'spike') q.hitsLeft = 0;
    if (f.state === 'attack' && f.move === 'crownArt') this.spawn(p.owner, 'boulder', 0, true);
  }

  /** Whether a projectile stays; breaks it (event 'impact') on the floor or the wall. */
  private alive(p: Proj): boolean {
    const d = projData(p.kind, p.crown);
    const s = this.s;
    const f = s.fighters[p.owner];
    if (p.power < 0) return false;
    if (p.latched) return true; // `haul` ends it
    const over = p.ticks >= d.life;
    switch (p.kind) {
      case 'beam': return !over && f.state === 'attack' && !!this.data(f)?.proj?.some((v) => v.kind === 'beam') && p.aim < SWEEP.to;
      case 'spike':
        if (over) this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: 0 });
        return !over;
      case 'boulder':
        // It falls on past whoever it hit and shatters on the floor.
        if (p.y - d.h <= 0) { this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: 0 }); return false; }
        return !over;
      case 'rocket':
        if (p.hitsLeft <= 0 || p.y <= 0.15) { this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: Math.max(0, p.y) }); return false; }
        return !over;
    }
    if (over || p.hitsLeft <= 0) return false;
    const edge = STAGE_HALF + (d.edge ?? 0.5);
    if (Math.abs(p.x) > edge || p.y <= 0) {
      if (d.breaks) this.ev.push({ type: 'impact', kind: p.kind, x: Math.max(-edge, Math.min(edge, p.x)), y: Math.max(0, p.y) });
      return false;
    }
    return true;
  }

  /** Keep a beam at her eyes and work out how far it reaches this tick. */
  private aimBeam(p: Proj, d: ProjDef, f: Fighter, r: Fighter) {
    p.x = f.x + f.facing * d.dx;
    p.y = f.y + d.y;
    if (p.crown) {
      // High Noon: the spot on the floor runs outwards, and lingers on the rival while it burns them.
      const burning = p.hitsLeft > 0 && this.hittable(r) && this.beamEntry(p, d, this.box(r)) <= p.size;
      p.aim += burning ? SWEEP.slow : SWEEP.step;
      const len = Math.sqrt(p.aim * p.aim + p.y * p.y) || 1;
      p.vx = f.facing * p.aim / len;
      p.vy = -p.y / len;
    }
    let max = ((p.vx > 0 ? STAGE_HALF + 0.5 - p.x : p.x + STAGE_HALF + 0.5)) / (Math.abs(p.vx) || 1e-6);
    if (p.vy < 0) max = Math.min(max, p.y / -p.vy);
    // An ordinary beam stops at the rival's body; the wide one burns through.
    if (!p.crown && this.hittable(r)) max = Math.min(max, this.beamEntry(p, d, this.box(r)) + this.body(r).hw);
    p.size = Math.max(0, Math.min(p.size + BEAM_GROW, max));
  }

  private box(r: Fighter) {
    const hw = this.body(r).hw;
    return { x0: r.x - hw, x1: r.x + hw, y0: r.y, y1: r.y + this.height(r) };
  }

  /** Distance along a beam at which it enters a box (Infinity = it misses). */
  private beamEntry(p: Proj, d: ProjDef, b: { x0: number; x1: number; y0: number; y1: number }): number {
    // The beam's thickness is added to the box, so the beam itself can be a line.
    const y0 = b.y0 - d.h, y1 = b.y1 + (d.drop ?? d.h);
    let near = 0, far = Infinity;
    for (const [o, v, lo, hi] of [[p.x, p.vx, b.x0, b.x1], [p.y, p.vy, y0, y1]]) {
      if (v === 0) { if (o < lo || o > hi) return Infinity; continue; }
      const t0 = (lo - o) / v, t1 = (hi - o) / v;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    return near <= far ? near : Infinity;
  }

  private touches(p: Proj, d: ProjDef, r: Fighter): boolean {
    const b = this.box(r);
    if (p.kind === 'beam') return this.beamEntry(p, d, b) <= p.size;
    if (p.kind === 'spike') return p.x + d.w >= b.x0 && p.x - d.w <= b.x1 && p.size >= b.y0;
    return p.x + d.w >= b.x0 && p.x - d.w <= b.x1 && p.y + d.h >= b.y0 && p.y - d.h <= b.y1;
  }

  private clash(p: Proj, q: Proj): boolean {
    const dp = projData(p.kind, p.crown), dq = projData(q.kind, q.crown);
    if (p.kind === 'beam' && q.kind === 'beam') return Math.abs(p.x - q.x) <= p.size + q.size && Math.abs(p.y - q.y) < 0.5 && p.vx * q.vx < 0;
    if (p.kind === 'beam') return this.beamEntry(p, dp, { x0: q.x - dq.w, x1: q.x + dq.w, y0: q.y - dq.h, y1: q.y + dq.h }) <= p.size;
    if (q.kind === 'beam') return this.clash(q, p);
    return Math.abs(p.x - q.x) < dp.w + dq.w && Math.abs(p.y - q.y) < dp.h + dq.h;
  }

  /** A tether that has caught the rival: haul them in, or (Full Mosaic) hold them where they are. */
  private haul(p: Proj, f: Fighter, r: Fighter) {
    if (r.state !== 'pulled' || (!p.crown && (f.state !== 'attack' || f.move !== 'special1'))) { p.power = -1; return; }
    const dir = sign(r.x - f.x) || f.facing;
    const goal = f.x + dir * (this.body(f).hw + this.body(r).hw + 0.2);
    r.stun--;
    p.vx = p.vy = 0;
    if (p.crown) {
      r.vx = 0;
      if (r.stun <= 0) p.power = -1;
    } else {
      // She keeps hauling until the rival has arrived.
      const m = this.data(f)!;
      f.stateTicks = Math.min(f.stateTicks, m.def.startup + m.def.active - 2);
      const left = (r.x - goal) * dir;
      if ((left <= PULL_SPEED * DT && r.y <= 0) || r.stun <= 0) {
        if (left > 0) r.x = goal;
        r.vx = 0;
        this.go(r, 'hit');
        r.stateTicks = 0;
        r.stun = PULL_STUN;
        f.stateTicks = moveLength(m) - 3;
        p.power = -1;
        return;
      }
      r.vx = left > 0 ? -dir * PULL_SPEED : 0;
      p.vx = r.vx;
    }
    p.x = r.x;
    p.y = r.y + 1.1;
  }

  private armored(r: Fighter) {
    const m = this.data(r);
    return r.state === 'attack' && r.armor > 0 && !!m && r.stateTicks < m.def.startup + m.def.active;
  }

  private projHit(p: Proj, d: ProjDef, r: Fighter, last: boolean): PendingHit {
    const b = this.box(r);
    const f = this.s.fighters[p.owner];
    let hx = p.x, hy = p.kind === 'spike' ? p.size * 0.6 : p.y;
    if (p.kind === 'beam') { const e = this.beamEntry(p, d, b); hx += p.vx * e; hy += p.vy * e; }
    const falling = p.kind === 'boulder' || p.kind === 'rocket' || p.kind === 'spike';
    return {
      by: p.owner, dmg: d.dmg, level: d.level, hitstun: d.hitstun, blockstun: d.blockstun, push: d.push,
      dir: (falling ? sign(r.x - f.x) : sign(p.vx)) || sign(r.x - p.x) || 1,
      launch: last && d.launch ? d.launch : 0, blow: null, slam: !!d.slam, latch: p.kind === 'tether', knockdown: !!d.knockdown && last,
      float: d.float && (!last || d.hits === 1) ? d.float : 0,
      stop: p.kind === 'rocket' && p.n === 5 ? 26 : last && d.lastStop ? d.lastStop : d.stop, heavy: d.heavy, chip: d.chip, projectile: true,
      noJuggleLimit: !!p.crown, crown: !!p.crown,
      x: Math.max(b.x0, Math.min(b.x1, hx)), y: Math.max(b.y0, Math.min(b.y1, hy)),
    };
  }

  private blocks(r: Fighter, level: HitLevel) {
    if (r.y > 0) return false;
    if (r.state === 'block') return level !== 'low';
    if (r.state === 'crouchBlock') return level !== 'high';
    return false;
  }

  private applyHit(h: PendingHit) {
    const s = this.s;
    const a = s.fighters[h.by];
    const r = s.fighters[1 - h.by];
    if (!h.projectile) a.contact = 1;
    const w = this.body(r).weight;
    if (this.blocks(r, h.level)) {
      const chip = Math.round(h.dmg * h.chip);
      r.health = Math.max(0, r.health - chip);
      r.stun = h.blockstun;
      r.vx = h.dir * h.push * 1.3 * w;
      if (!h.crown) a.meter = Math.min(MAX_METER, a.meter + h.dmg * 0.04);
      r.meter = Math.min(MAX_METER, r.meter + 2);
      this.wallPush(a, r, h);
      s.hitstop = Math.max(s.hitstop, Math.max(4, h.stop - 2));
      this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: chip, heavy: h.heavy, blocked: true, projectile: h.projectile });
      if (r.health <= 0) { this.go(r, 'launched'); r.vy = 6; r.y = 0.01; r.vx = h.dir * 2; r.kdOnLand = 1; }
      return;
    }
    // Crown Arts always do their full damage; everything else shrinks as the combo grows.
    const dmg = h.crown ? h.dmg : this.scaled(r, h.dmg);
    r.health = Math.max(0, r.health - dmg);
    if (!h.crown) a.meter = Math.min(MAX_METER, a.meter + dmg * 0.1 + 1);
    r.meter = Math.min(MAX_METER, r.meter + dmg * 0.05);
    s.hitstop = Math.max(s.hitstop, h.stop);
    this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: dmg, heavy: h.heavy, blocked: false, projectile: h.projectile });
    // Armour: the move keeps going, only the damage counts.
    if (this.armored(r) && r.health > 0) {
      r.armor--;
      return;
    }
    r.taken++;
    a.combo = r.taken;
    r.move = null;
    const wasAir = r.y > 0 || reeling(r);
    r.gbArm = 0;
    r.wbArm = h.blow || (h.heavy && h.push >= 5) ? 1 : 0;
    if (h.latch && r.health > 0) {
      this.go(r, 'pulled');
      r.stateTicks = 0;
      r.stun = h.crown ? HOLD_MAX : PULL_MAX;
      r.vx = r.vy = 0;
      if (!wasAir) { const d = sign(a.x - r.x); if (d) r.facing = d as 1 | -1; }
    } else if (h.launch || h.blow || h.float || h.knockdown || wasAir || r.health <= 0) {
      const b = this.body(r);
      if (reeling(r)) r.juggle++;
      this.go(r, 'launched');
      r.stateTicks = 0;
      r.y = Math.max(r.y, 0.01);
      if (h.slam && wasAir) { r.vy = SLAM_VY; r.vx = h.dir * 2.2 * w; r.kdOnLand = 1; r.gbArm = 1; }
      else if (h.launch) { r.vy = h.launch * b.lift; r.vx = h.dir * h.push * 0.5 * w + h.dir * 1.2; r.kdOnLand = 1; }
      else if (h.blow) { r.vy = h.blow.vy * b.lift; r.vx = h.dir * h.blow.vx * w; r.kdOnLand = 1; }
      else if (h.float) { r.vy = h.float; r.vx = h.dir * 0.6 * w; r.kdOnLand = 1; }
      else if (h.knockdown) { r.vy = 4.5; r.vx = h.dir * 2.5 * w; r.kdOnLand = 1; }
      else { r.vy = h.heavy ? 6 : 4.5; r.vx = h.dir * (h.heavy ? Math.max(3, h.push) : 2.4) * w; if (h.heavy) r.kdOnLand = 1; } // a light tap out of a jump: lands on their feet
      if (r.health <= 0) { r.vy = Math.max(r.vy, 7); r.vx = h.dir * Math.max(Math.abs(r.vx), 5) * w; r.wbArm = 1; r.gbArm = 0; r.kdOnLand = 1; }
    } else {
      this.go(r, 'hit');
      r.stateTicks = 0;
      r.stun = h.hitstun;
      r.vx = h.dir * h.push * w;
      this.wallPush(a, r, h);
    }
  }

  /** A rival pinned on the wall cannot slide back, so the attacker is pushed off instead. */
  private wallPush(a: Fighter, r: Fighter, h: PendingHit) {
    if (h.projectile || a.y > 0) return;
    if (Math.abs(r.x) >= STAGE_HALF - 0.05 && sign(r.x) === h.dir) a.vx = -h.dir * h.push * 0.55;
  }

  // ------------------------------------------------------------------ rounds

  private checkRoundOver() {
    const s = this.s;
    const [f0, f1] = s.fighters;
    const ko0 = f0.health <= 0, ko1 = f1.health <= 0;
    if (ko0 || ko1) {
      s.roundWinner = ko0 && ko1 ? 2 : ko0 ? 1 : 0;
      if (ko0) this.ev.push({ type: 'ko', loser: 0 });
      if (ko1) this.ev.push({ type: 'ko', loser: 1 });
      s.phase = 'ko';
      s.phaseTicks = 0;
      return;
    }
    if (s.timer <= 0) {
      // Time: the bigger share of their own bar wins; equal is a draw.
      const a = f0.health / f0.maxHealth, b = f1.health / f1.maxHealth;
      s.roundWinner = a > b ? 0 : b > a ? 1 : 2;
      this.ev.push({ type: 'timeUp' });
      s.phase = 'ko';
      s.phaseTicks = 0;
    }
  }

  private endRound() {
    const s = this.s;
    const w = s.roundWinner === -1 ? 2 : s.roundWinner;
    s.phase = 'roundEnd';
    s.phaseTicks = 0;
    s.hitstop = 0;
    s.projectiles = [];
    let perfect = false;
    if (w === 0 || w === 1) {
      const f = s.fighters[w];
      f.wins++;
      perfect = f.health >= f.maxHealth;
      f.state = 'win';
      f.move = null;
      f.stateTicks = 0;
      f.vx = 0;
    }
    for (const f of s.fighters) f.combo = 0;
    this.ev.push({ type: 'roundEnd', winner: w, perfect });
  }

  // ------------------------------------------------------------------ save / load

  save(): Uint8Array {
    const s = this.s;
    const w = new Writer();
    w.u8(2); // format version
    w.i32(s.tick); w.u8(PHASES.indexOf(s.phase)); w.i32(s.phaseTicks); w.i32(s.round); w.i32(s.timer);
    w.i8(s.roundWinner); w.i8(s.matchWinner); w.i32(s.hitstop); w.i32(s.nextId); w.u32(s.rng);
    for (const f of s.fighters) {
      for (const k of F_FLOAT) w.f64(f[k]);
      for (const k of F_INT) w.i32(f[k]);
      w.u8(STATES.indexOf(f.state));
      w.u8(f.move ? MOVE_SLOTS.indexOf(f.move) + 1 : 0);
    }
    w.u16(s.projectiles.length);
    for (const p of s.projectiles) {
      w.i32(p.id); w.u8(p.owner); w.u8(KINDS.indexOf(p.kind));
      w.f64(p.x); w.f64(p.y); w.f64(p.vx); w.f64(p.vy);
      w.i32(p.ticks); w.i32(p.hitsLeft); w.i32(p.cd); w.i32(p.power);
      w.f64(p.size); w.f64(p.aim); w.u8(p.crown); w.u8(p.latched); w.u8(p.n);
    }
    return w.finish();
  }

  load(bytes: Uint8Array): void {
    const s = this.s;
    const r = new Reader(bytes);
    if (r.u8() !== 2) throw new Error('DuelSim.load: unknown save format');
    s.tick = r.i32(); s.phase = PHASES[r.u8()]; s.phaseTicks = r.i32(); s.round = r.i32(); s.timer = r.i32();
    s.roundWinner = r.i8() as DuelState['roundWinner']; s.matchWinner = r.i8() as DuelState['matchWinner'];
    s.hitstop = r.i32(); s.nextId = r.i32(); s.rng = r.u32();
    for (const f of s.fighters) {
      for (const k of F_FLOAT) f[k] = r.f64();
      for (const k of F_INT) (f as unknown as Record<string, number>)[k] = r.i32();
      f.state = STATES[r.u8()];
      const m = r.u8();
      f.move = m ? MOVE_SLOTS[m - 1] : null;
    }
    const count = r.u16();
    const list: Proj[] = [];
    for (let k = 0; k < count; k++) {
      const id = r.i32(), owner = r.u8() as 0 | 1, kind = KINDS[r.u8()];
      const x = r.f64(), y = r.f64(), vx = r.f64(), vy = r.f64();
      const ticks = r.i32(), hitsLeft = r.i32(), cd = r.i32(), power = r.i32();
      const size = r.f64(), aim = r.f64(), crown = r.u8(), latched = r.u8(), n = r.u8();
      list.push({ id, owner, kind, x, y, vx, vy, ticks, hitsLeft, cd, power, size, aim, crown, latched, n });
    }
    s.projectiles = list;
  }
}

/** Little-endian writer with 64-bit floats, so positions survive a save exactly. */
class Writer {
  private buf = new ArrayBuffer(512);
  private view = new DataView(this.buf);
  private o = 0;
  private need(n: number) {
    if (this.o + n <= this.buf.byteLength) return;
    const next = new ArrayBuffer(Math.max(this.buf.byteLength * 2, this.o + n));
    new Uint8Array(next).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = next;
    this.view = new DataView(next);
  }
  u8(v: number) { this.need(1); this.view.setUint8(this.o, v); this.o += 1; }
  i8(v: number) { this.need(1); this.view.setInt8(this.o, v); this.o += 1; }
  u16(v: number) { this.need(2); this.view.setUint16(this.o, v, true); this.o += 2; }
  i32(v: number) { this.need(4); this.view.setInt32(this.o, v, true); this.o += 4; }
  u32(v: number) { this.need(4); this.view.setUint32(this.o, v, true); this.o += 4; }
  f64(v: number) { this.need(8); this.view.setFloat64(this.o, v, true); this.o += 8; }
  finish() { return new Uint8Array(this.buf.slice(0, this.o)); }
}

class Reader {
  private view: DataView;
  private o = 0;
  constructor(b: Uint8Array) { this.view = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { const v = this.view.getUint8(this.o); this.o += 1; return v; }
  i8() { const v = this.view.getInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.view.getUint16(this.o, true); this.o += 2; return v; }
  i32() { const v = this.view.getInt32(this.o, true); this.o += 4; return v; }
  u32() { const v = this.view.getUint32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.view.getFloat64(this.o, true); this.o += 8; return v; }
}
