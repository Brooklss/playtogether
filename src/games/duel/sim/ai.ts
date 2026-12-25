/**
 * The computer opponent. `cpuInput` looks at the state and returns the
 * buttons one fighter holds this tick, like a player would. It only reads the
 * state; its scratch space and its randomness live in `memory`, so two runs
 * with the same seed press exactly the same buttons.
 *
 * `skill` (0…1) sets how fast it notices attacks, how often it guards,
 * parries, dodges, anti-airs and punishes, how far it takes a string that hit,
 * whether it slips out of throws, how fast it mashes in a clash, when it
 * bursts out of a combo, how well it uses the things on the stage, and how
 * often it just hesitates. At 0 it is easy to beat; at 1 it is hard but still makes mistakes.
 */
import { FIGHTERS, type FighterId } from '../config/fighters';
import { MOVE_DATA, PROJ, moveLength } from './moves';
import { BLAST, GRAB, HAZARD } from './props';
import { MAX_METER, type CpuInput, type CpuMemory, type DuelState, type FighterInput, type FighterState, type HitLevel, type MoveSlot } from './types';

/** How each fighter likes to play: preferred distance, whether it keeps away and shoots, and its combo ender. */
interface Style {
  range: number;
  zoner: boolean;
  /** Special used to finish a heavy that hit. */
  ender: 'special1' | 'special2';
  /** Its answer to a jump-in. */
  antiAir: 'special2' | 'crouchHeavy' | 'heavy';
  /** How often (per tick, in range) it uses special1, and from which distances. */
  zone: number;
  zoneMin: number;
  zoneMax: number;
  /** The same for special2 in the open. */
  poke2: number;
  poke2Min: number;
  poke2Max: number;
  /** How often it jumps in, and how often it leaves the ground to shoot from the air. */
  jumpIn: number;
  airShot: number;
  /** Range at which the Crown Art connects. */
  crown: number;
}

const STYLE: Record<FighterId, Style> = {
  ironroot: { range: 1.4, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.012, zoneMin: 2, zoneMax: 12, poke2: 0.012, poke2Min: 1.5, poke2Max: 4.2, jumpIn: 0.008, airShot: 0, crown: 7 },
  zephyra: { range: 1.3, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.014, zoneMin: 2.6, zoneMax: 9, poke2: 0.012, poke2Min: 2.4, poke2Max: 4.6, jumpIn: 0.018, airShot: 0.008, crown: 3.4 },
  helia: { range: 5.4, zoner: true, ender: 'special2', antiAir: 'special2', zone: 0.024, zoneMin: 2.4, zoneMax: 10, poke2: 0.004, poke2Min: 0, poke2Max: 1.2, jumpIn: 0.008, airShot: 0.012, crown: 8 },
  foldwalker: { range: 2.4, zoner: false, ender: 'special1', antiAir: 'heavy', zone: 0.014, zoneMin: 2.6, zoneMax: 4.8, poke2: 0.01, poke2Min: 2, poke2Max: 8, jumpIn: 0.006, airShot: 0, crown: 4.6 },
  tessel: { range: 4.0, zoner: true, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.009, zoneMin: 1.8, zoneMax: 5.8, poke2: 0.008, poke2Min: 3, poke2Max: 11, jumpIn: 0.008, airShot: 0, crown: 7 },
  ramjack: { range: 1.4, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.016, zoneMin: 2.4, zoneMax: 10, poke2: 0.01, poke2Min: 1.1, poke2Max: 2.6, jumpIn: 0.008, airShot: 0, crown: 9 },
  thunderhead: { range: 1.8, zoner: false, ender: 'special2', antiAir: 'heavy', zone: 0.012, zoneMin: 2.2, zoneMax: 10, poke2: 0.007, poke2Min: 2.3, poke2Max: 5, jumpIn: 0.006, airShot: 0, crown: 9 },
};

const B_LIGHT = 1, B_HEAVY = 2, B_SPECIAL = 4, B_BLOCK = 8;
/** What it has decided to do after the strike under way. */
const GO_STOP = 1, GO_LIGHT = 2, GO_HEAVY = 3, GO_ENDER = 4, GO_CROWN = 5, GO_JUMP = 6, GO_DASH = 7;
const isThrow = (s: MoveSlot) => s === 'throw' || s === 'backThrow';
const FREE = ['idle', 'walk', 'crouch', 'block', 'crouchBlock', 'dash'];

/** Fresh scratch space for one CPU fighter. */
export function newCpuMemory(seed: number): CpuMemory {
  return {
    rng: (seed >>> 0) || 1,
    /** Ticks the current threat has lasted and the guard decision taken for it. */
    thr: 0, guard: 0, guardLow: 0, aa: 0,
    /** Keep guarding this many more ticks. */
    hold: 0,
    /** Current plan (0 = neutral, 1 = approach, 2 = retreat, 3 = hesitate) and ticks left. */
    plan: 0, planT: 0,
    /** Buttons pressed last tick (they must be let go before they can be pressed again). */
    held: 0,
    /** In the air: 1 = stay up and shoot, 0 = come down on them. */
    fly: 0,
    /** Decision taken about whatever is falling from the sky (0 = none, 1 = walk away, 2 = did not notice). */
    sky: 0, skyDir: 0,
    /** Dash macro: direction and step. */
    dashDir: 0, dashT: 0,
    /** The rival move last judged for a punish. */
    punish: -1,
    /** The rival's attack being watched (0 = none), and the tick of it at which to parry or start a dodge (-1 = will not). */
    atk: 0, atkT: 0, parryAt: -1, dodgeAt: -1,
    /** The same for a shot on its way: 1 = parry it, 2 = dodge it. */
    shot: 0,
    /** Dodge macro: ticks left and direction. */
    dodgeT: 0, dodgeDir: 0,
    /** Its own attack under way and what it goes on to (GO_*, 0 = not decided). */
    mine: 0, go: 0,
    /** How much the rival has been guarding up close lately, 0…1. */
    turtle: 0,
    /** 1 once it has decided whether to break this throw. */
    held1: 0,
    /** Being comboed: 0 = not decided, 1 = burst at the first chance, 2 = take it. */
    burst: 0,
    /** Clash: fraction of a press saved up, and how fast these hands are this time. */
    mash: 0, hands: 0,
    /** What it did about a hazard under its feet (as `sky`), and a walk to something worth picking up (ticks left). */
    haz: 0, fetch: 0,
    /** Last way it opened, so that it tries another. */
    open: 0,
    /** Finale: ticks it lets the moment last. */
    pause: 0,
  };
}

function rnd(m: CpuMemory): number {
  const a = (m.rng + 0x6d2b79f5) >>> 0;
  m.rng = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const idOf = (f: FighterState): FighterId => FIGHTERS[f.fighter].id;

interface Threat { level: HitLevel; jumpIn: boolean; unblockable: boolean; tether: boolean; shot: boolean; beam: boolean; /** Ticks until it arrives, if known (99 = no idea). */ eta: number; /** One clean hit: it can be parried. */ single: boolean }

/** What is coming at `me` right now, if anything: its hit level and what kind of thing it is. */
function threat(state: DuelState, me: 0 | 1): Threat | null {
  const f = state.fighters[me];
  const r = state.fighters[1 - me];
  const dist = Math.abs(r.x - f.x);
  const none = { jumpIn: false, unblockable: false, tether: false, shot: false, beam: false, eta: 99, single: false };
  const facesMe = (f.x - r.x) * r.facing > 0;
  if (r.state === 'attack' && r.move) {
    const m = MOVE_DATA[idOf(r)][r.move];
    const S = m.def.startup, A = m.def.active;
    let reach = m.box.reach + 0.8;
    if (m.drive) reach += m.drive.vx * (m.drive.to - m.drive.from) / 60;
    if (m.teleport !== undefined || m.impulses || m.leap) reach += 4;
    if (r.stateTicks < S + A && dist < reach && m.hits.length > 0) return { ...none, level: m.def.level, unblockable: isThrow(r.move), eta: Math.max(0, S - r.stateTicks) };
    // Eyes lighting up, a hand coming up: a fast shot is about to leave.
    if (m.proj && facesMe && r.stateTicks < S + A && dist < m.def.reach + (m.def.projectile === 'blast' || m.def.projectile === 'knife' ? 9 : 1)) {
      const k = m.def.projectile;
      if (k === 'beam' || k === 'tether' || k === 'blast' || k === 'knife' || k === 'spike') return { ...none, level: 'mid', shot: true, tether: k === 'tether', beam: k === 'beam' };
    }
  }
  for (const p of state.projectiles) {
    if (p.owner === me || p.kind === 'boulder' || p.kind === 'beam' || p.kind === 'bolt' || p.kind === 'storm') continue;
    const d = PROJ[p.kind];
    const dx = f.x - p.x;
    if (p.kind === 'rocket') { if (p.vy < 0 && Math.abs(dx) < 1.5) return { ...none, level: 'mid' }; continue; }
    const coming = Math.sign(p.vx) === Math.sign(dx) || d.homing > p.ticks;
    if (coming && Math.abs(dx) < 3.2 + Math.abs(p.vx) * 0.15) return { ...none, level: d.level, shot: true, tether: p.kind === 'tether', eta: Math.max(0, Math.abs(dx) - 0.4 - d.w) / (Math.abs(p.vx) / 60 + 0.001), single: d.hits === 1 };
  }
  for (const p of state.props) {
    if (p.state !== 'flying' || p.owner === me) continue;
    const dx = f.x - p.x;
    if (Math.sign(p.vx) === Math.sign(dx) && Math.abs(dx) < 1.2 + Math.abs(p.vx) * 0.25) return { ...none, level: 'mid', shot: true, eta: Math.max(0, Math.abs(dx) - 0.8) / (Math.abs(p.vx) / 60 + 0.001), single: p.kind === 'throwable' };
  }
  if (r.y > 0.4 && dist < 3.2 && (f.x - r.x) * r.vx >= 0 && r.state !== 'launched' && r.state !== 'wallBounce') return { ...none, level: 'high', jumpIn: true };
  return null;
}

/** Something about to land close to `me` (a rock, or lightning on its mark), and whether it is nearly there; or null. */
function overhead(state: DuelState, me: 0 | 1): { x: number; soon: boolean } | null {
  const f = state.fighters[me];
  for (const p of state.projectiles) {
    if (p.owner === me || Math.abs(p.x - f.x) >= 1.25) continue;
    if (p.kind === 'boulder') return { x: p.x, soon: p.y < 3.4 };
    if (p.kind === 'bolt') return { x: p.x, soon: p.size > 0.7 };
  }
  return null;
}

export const cpuInput: CpuInput = (state, me, skillIn, m) => {
  const out: FighterInput = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false };
  const skill = Math.max(0, Math.min(1, skillIn));
  const press = (b: number) => {
    // A button held last tick has to be released first; it will go next tick.
    if (m.held & b) return;
    if (b === B_LIGHT) out.light = true;
    if (b === B_HEAVY) out.heavy = true;
    if (b === B_SPECIAL) out.special = true;
  };
  const both = () => { if (!(m.held & (B_LIGHT | B_HEAVY))) out.light = out.heavy = true; };
  const finish = () => {
    m.held = (out.light ? B_LIGHT : 0) | (out.heavy ? B_HEAVY : 0) | (out.special ? B_SPECIAL : 0) | (out.block ? B_BLOCK : 0);
    return out;
  };
  const f = state.fighters[me];
  const r = state.fighters[1 - me];
  const id = idOf(f);
  if (state.phase === 'finale' && state.roundWinner === me) {
    // The fight is won: walk over, let it sink in, and end it.
    if (state.phaseTicks < 2) { m.pause = 12 + Math.floor(rnd(m) * 30); return finish(); }
    const d = Math.abs(r.x - f.x);
    if (d > MOVE_DATA[id].finisher.def.reach - 0.3) out.x = r.x > f.x ? 1 : -1;
    else if (m.pause > 0) m.pause--;
    else if (f.state === 'idle' || f.state === 'walk') press(B_HEAVY);
    return finish();
  }
  if (state.phase !== 'fight') { m.held = 0; m.thr = 0; m.dashT = 0; return out; }

  const rivalStyle = STYLE[idOf(r)];
  // Two zoners would stare at each other all round: the one in front walks in.
  const st = STYLE[id].zoner && rivalStyle.zoner ? { ...STYLE[id], range: 2.2, zoner: false } : STYLE[id];
  const moves = MOVE_DATA[id];
  const dx = r.x - f.x;
  const dist = Math.abs(dx);
  const toward = (dx > 0 ? 1 : dx < 0 ? -1 : f.facing) as 1 | -1;
  const rival = MOVE_DATA[idOf(r)];
  /** Specials it can use right now. */
  const ready1 = f.recharge[0] <= 0, ready2 = f.recharge[1] <= 0;

  // ---- locked with the rival: mash
  if (f.state === 'clash') {
    if (!m.hands) m.hands = (3 + 6 * skill) * (0.75 + 0.5 * rnd(m)) / 60;
    m.mash += m.hands;
    if (m.mash >= 1) { m.mash -= 1; press(m.held & B_LIGHT ? B_HEAVY : B_LIGHT); }
    return finish();
  }
  m.hands = m.mash = 0;

  // ---- in the middle of a beating: burst out of it, if it has the meter and the presence of mind
  if (f.state === 'hit' || f.state === 'launched' || f.state === 'wallBounce' || f.state === 'pulled') {
    if (!m.burst && r.combo >= 3 && f.meter >= 50) m.burst = rnd(m) < (0.08 + 0.5 * skill) * (f.health < f.maxHealth * 0.5 ? 1.2 : 0.6) ? 1 : 2;
    if (m.burst === 1 && !(m.held & (B_BLOCK | B_SPECIAL))) { out.block = out.special = true; m.burst = 2; }
    return finish();
  }
  m.burst = 0;

  // ---- dash macro: neutral, tap, neutral, tap
  if (m.dashT > 0) {
    const step = 5 - m.dashT;
    out.x = step === 2 || step === 4 ? (m.dashDir as -1 | 1) : 0;
    m.dashT--;
    return finish();
  }

  // ---- dodge macro: tap, neutral, tap
  if (m.dodgeT > 0) {
    out.down = m.dodgeT !== 2;
    out.x = out.down ? (m.dodgeDir as -1 | 0 | 1) : 0;
    m.dodgeT--;
    return finish();
  }

  // ---- grabbed: break it if the hands are quick enough
  if (f.state === 'thrown') {
    if (!m.held1) { m.held1 = 1; if (rnd(m) < 0.5 * skill * skill) press(B_HEAVY); }
    return finish();
  }
  m.held1 = 0;

  m.turtle += ((dist < 2.5 && (r.state === 'block' || r.state === 'crouchBlock') ? 1 : 0) - m.turtle) * 0.012;

  // ---- a strike is starting: parry it, slip through it, or neither
  if (r.state !== 'attack' || !r.move) { m.atk = 0; m.parryAt = m.dodgeAt = -1; }
  else {
    const id2 = r.move.length * 100 + r.move.charCodeAt(r.move.length - 1);
    if (m.atk !== id2 || r.stateTicks < m.atkT) {
      m.atk = id2;
      m.parryAt = m.dodgeAt = -1;
      const rm = rival[r.move], S = rm.def.startup;
      if (rm.hits.length > 0 && !isThrow(r.move) && dist < rm.box.reach + 1.6) {
        // Nobody reacts to a jab: against the fast ones it is a guess.
        const quick = S < 9 ? 0.4 : 1;
        if (r.move !== 'crownArt' && rnd(m) < (0.015 + 0.2 * skill * skill) * quick) m.parryAt = Math.max(1, Math.round(S - 3 + (rnd(m) - 0.5) * (5 + 13 * (1 - skill))));
        else if (S >= 11 && rnd(m) < 0.02 + 0.16 * skill) m.dodgeAt = Math.max(3, Math.round(S - 6 + (rnd(m) - 0.5) * 8 * (1 - skill)));
      }
    }
    m.atkT = r.stateTicks;
  }
  const grounded = FREE.includes(f.state) && f.y <= 0;
  if (grounded && m.parryAt >= 0) {
    if (r.stateTicks >= m.parryAt) { out.block = true; m.hold = 8; m.parryAt = -1; }
    return finish();
  }
  if (grounded && m.dodgeAt >= 0 && r.stateTicks >= m.dodgeAt) {
    m.dodgeAt = -1;
    m.dodgeT = 3;
    m.dodgeDir = dist < 1.3 || rnd(m) < 0.5 ? toward : 0;
    return finish();
  }

  // ---- guarding
  const th = threat(state, me);
  if (th) {
    m.thr++;
    if (m.thr === 1) {
      m.guard = rnd(m) < 0.3 + 0.64 * skill ? 1 : 0;
      m.guardLow = th.level === 'low' && rnd(m) < 0.35 + 0.65 * skill ? 1 : 0;
      m.shot = 0;
      if (th.shot && !th.beam) { const k = rnd(m); m.shot = k < 0.02 + 0.2 * skill * skill ? 1 : k < 0.06 + 0.34 * skill ? 2 : 0; }
      m.aa = th.jumpIn && rnd(m) < 0.1 + 0.6 * skill ? 1 : 0;
    }
  } else m.thr = 0;
  if (th && grounded && m.shot && th.eta < 99) {
    if (m.shot === 1 && th.single) {
      if (th.eta <= 3.5) { out.block = true; m.hold = 8; m.shot = 0; }
      return finish();
    }
    if (m.shot === 2 && th.eta <= 8) { m.shot = 0; m.dodgeT = 3; m.dodgeDir = toward; return finish(); }
  }
  const reaction = Math.round(16 - 12 * skill);
  const free = FREE.includes(f.state) && f.y <= 0;

  // ---- meet a heavy blow with one of its own, timed to land together
  if (free && f.holding < 0 && r.state === 'attack' && r.move && (r.move === 'heavy' || r.move === 'forwardHeavy' || r.move === 'dashAttack') && r.stateTicks < rival[r.move].def.startup
    && dist < moves.heavy.box.reach + 0.3 && Math.abs(rival[r.move].def.startup - r.stateTicks - moves.heavy.def.startup) <= 2 && rnd(m) < 0.05 + 0.2 * skill) {
    press(B_HEAVY);
    return finish();
  }

  // ---- in the air: hover, shoot down, or come down on them
  if (f.state === 'jump' || f.state === 'hover') {
    const shoots = !!moves.special1.air && ready1;
    if (r.state === 'launched' && dist < 1.8) {
      // Up there together: start the air string.
      const gap = r.y - f.y;
      if (gap < 1.0 && gap > -1.6 && dist < moves.airLight.box.reach + 0.35) press(B_LIGHT);
      return finish();
    }
    if (shoots && m.fly && f.vy < 3 && dist > 1.5) {
      out.up = true; // Helia hangs there; it means nothing to the others
      // The beam comes down at 30 degrees: only fire when that line meets them.
      const lands = id === 'helia' ? (f.y + 0.7) * 1.73 : f.y * 1.43 + 0.9;
      if (Math.abs(dist - lands) < 1.3 && rnd(m) < 0.06 + 0.16 * skill) { press(B_SPECIAL); m.fly = rnd(m) < 0.4 ? 1 : 0; }
      else if (f.state === 'hover') out.x = (dist > lands ? toward : -toward) as -1 | 1;
      return finish();
    }
    const below = f.y - r.y;
    if (f.vy < 2 && dist < moves.airHeavy.box.reach + 0.5 && below < 1.9 && below > -0.8 && rnd(m) < 0.08 + 0.25 * skill) press(rnd(m) < 0.7 ? B_HEAVY : B_LIGHT);
    return finish();
  }
  m.fly = 0;

  // ---- something is falling from the sky: step out from under it, or guard standing
  const rock = overhead(state, me);
  if (!rock) m.sky = 0;
  else if (free) {
    if (!m.sky) {
      m.sky = rnd(m) < 0.5 + 0.45 * skill ? 1 : 2;
      const away = f.x >= rock.x ? 1 : -1;
      m.skyDir = Math.abs(f.x + away * 1.3) > 8.9 ? -away : away;
    }
    if (m.sky === 1) {
      if (rock.soon && Math.abs(rock.x - f.x) < 0.95) out.block = true;
      else out.x = m.skyDir as -1 | 1;
      return finish();
    }
  }

  // ---- the floor is about to erupt: walk off it; too late, guard
  const vent = state.props.find((p) => p.kind === 'hazard' && (p.state === 'warning' || p.state === 'active') && Math.abs(p.x - f.x) < HAZARD.reach + 0.75);
  if (!vent) m.haz = 0;
  else if (free) {
    if (!m.haz) m.haz = rnd(m) < 0.55 + 0.42 * skill ? 1 : 2;
    if (m.haz === 1 && (vent.state === 'active' || vent.ticks > 14)) {
      if (vent.state === 'active' || vent.ticks > HAZARD.warning - 6) out.block = true;
      else out.x = f.x === vent.x ? (-toward as -1 | 1) : f.x > vent.x ? 1 : -1;
      return finish();
    }
  }

  if (th && m.thr >= reaction) {
    if (th.jumpIn && m.aa && free && dist < 2.2 && f.holding < 0) {
      const slot = st.antiAir === 'special2' && !ready2 ? 'heavy' : st.antiAir;
      if (slot === 'crouchHeavy') { out.down = true; press(B_HEAVY); }
      else if (slot === 'special2') { out.x = toward; press(B_SPECIAL); }
      else press(B_HEAVY);
      m.aa = 0;
      return finish();
    }
    if (th.unblockable) {
      // A throw is coming: jump out at high skill, otherwise eat it.
      if (free && rnd(m) < skill * 0.15) out.up = true;
      return finish();
    }
    // Hop over a tether now and then; brawlers hop over other shots to get in. Beams are guarded.
    if (th.shot && !th.beam && free && rnd(m) < (th.tether ? 0.02 + 0.05 * skill : st.zoner || r.state === 'attack' ? 0 : 0.03 + 0.1 * skill)) {
      // Zephyra sails over with her dive when it can reach.
      if (id === 'zephyra' && ready2 && dist < 5 && rnd(m) < 0.5) { out.x = toward; press(B_SPECIAL); return finish(); }
      out.up = true;
      out.x = toward;
      return finish();
    }
    if (r.state === 'attack' && r.move === 'forwardHeavy' && m.guard) {
      // A guard is no use against this one: beat it to the punch or get out of the way.
      if (free && dist < moves.light.box.reach + 0.3 && th.eta > moves.light.def.startup + 1) { press(B_LIGHT); return finish(); }
      if (free && th.eta > 3 && th.eta < 9) { m.dodgeT = 3; m.dodgeDir = toward; return finish(); }
      if (rnd(m) < 0.3 + 0.7 * skill) { out.x = (-toward) as -1 | 1; return finish(); }
    }
    if (m.guard) {
      out.block = true;
      out.down = th.level === 'low' ? !!m.guardLow : th.level === 'mid' && f.state === 'crouchBlock';
      m.hold = 6;
      return finish();
    }
  }
  if (m.hold > 0 && !rock && (f.state === 'block' || f.state === 'crouchBlock')) {
    m.hold--;
    out.block = true;
    out.down = f.state === 'crouchBlock';
    return finish();
  }

  // ---- strings: decide once per strike where to take it, then press until it comes out
  if (f.state === 'attack' && f.move) {
    const slot: MoveSlot = f.move;
    const mine = 1 + slot.length * 100 + slot.charCodeAt(slot.length - 1);
    if (m.mine !== mine || f.stateTicks < 2) { m.mine = mine; m.go = 0; }
    const S = moves[slot].def.startup;
    const landed = f.combo > 0 && (r.state === 'hit' || r.state === 'launched' || r.state === 'wallBounce');
    const guarded = r.state === 'block' || r.state === 'crouchBlock';
    if (!m.go && f.stateTicks > S && (landed || (guarded && dist < moves[slot].box.reach + 0.5))) {
      const k = rnd(m);
      // His leap only catches someone in the air.
      const ender = (st.ender === 'special2' ? ready2 : ready1) && !(id === 'thunderhead' && r.y <= 0);
      if (landed) {
        if (f.meter >= MAX_METER && dist < st.crown && !isThrow(slot) && f.y <= 0 && rnd(m) < 0.08 + 0.5 * skill) m.go = GO_CROWN;
        else if (rnd(m) > 0.3 + 0.66 * skill) m.go = GO_STOP;
        else if (slot === 'airLight') m.go = f.combo < 4 && k < 0.6 ? GO_LIGHT : GO_HEAVY;
        else if (moves[slot].launch && slot !== 'special2' && k < 0.25 + 0.5 * skill) m.go = GO_JUMP;
        else if (slot === 'light' || slot === 'forwardLight') m.go = k < 0.72 ? GO_LIGHT : k < 0.72 + 0.1 * skill ? GO_DASH : GO_HEAVY;
        else if (slot === 'light2') m.go = k < 0.55 ? GO_LIGHT : k < 0.55 + 0.07 * skill ? GO_DASH : GO_HEAVY;
        else if (slot === 'crouchLight') m.go = GO_HEAVY;
        else if (slot === 'heavy') m.go = (k < 0.7 || !ender) && dist < moves.heavy2.box.reach + 1.2 ? GO_HEAVY : ender ? GO_ENDER : GO_STOP;
        else if (slot === 'light3' || slot === 'heavy2' || slot === 'crouchHeavy') m.go = ender && k < 0.65 ? GO_ENDER : GO_STOP;
        else m.go = GO_STOP;
      } else if (slot === 'light' || slot === 'forwardLight') m.go = k < 0.4 ? GO_LIGHT : k < 0.5 ? GO_HEAVY : GO_STOP;
      else if (slot === 'light2') m.go = k < 0.25 ? GO_LIGHT : k < 0.4 ? GO_HEAVY : GO_STOP;
      else m.go = GO_STOP;
    }
    if (m.go === GO_LIGHT) press(B_LIGHT);
    else if (m.go === GO_HEAVY) { out.down = slot === 'crouchLight'; press(B_HEAVY); }
    else if (m.go === GO_ENDER) { if (st.ender === 'special2') out.x = toward; press(B_SPECIAL); }
    else if (m.go === GO_CROWN) { out.down = true; press(B_SPECIAL); }
    else if (m.go === GO_JUMP) out.up = true;
    else if (m.go === GO_DASH) { m.go = GO_STOP; m.dashDir = toward; m.dashT = 4; }
    return finish();
  }
  m.mine = 0;
  if (!free) return finish();

  // ---- something heavy in its hands: throw it
  if (f.holding >= 0) {
    const ready = r.state !== 'down' && r.state !== 'getup' && r.state !== 'dodge';
    if (ready && dist < 7 && rnd(m) < 0.03 + 0.08 * skill) press(dist > 1.6 && (r.state === 'attack' || rnd(m) < 0.35) ? B_HEAVY : B_LIGHT);
    else if (dist > 4.5) out.x = toward;
    return finish();
  }

  // ---- a rival off balance: the best string there is
  if (r.state === 'stagger' && r.y <= 0) {
    if (dist > moves.light.box.reach + 0.25) {
      if (dist < moves.heavy.box.reach + 0.3 && r.stateTicks < 10 && rnd(m) < 0.1 + 0.6 * skill) press(B_HEAVY);
      else out.x = toward;
    } else if (rnd(m) < 0.06 + 0.6 * skill) press(r.stateTicks < 8 && rnd(m) < 0.4 ? B_HEAVY : B_LIGHT);
    return finish();
  }

  // ---- a rival reeling, bounced off the wall or hauled in by the tether: hit them again
  if (r.state === 'hit' && r.y <= 0 && dist < moves.heavy.box.reach + 0.3 && rnd(m) < 0.05 + 0.4 * skill) {
    if (dist < moves.light.box.reach + 0.2 && rnd(m) < 0.6) press(B_LIGHT); else press(B_HEAVY);
    return finish();
  }
  if ((r.state === 'launched' || r.state === 'wallBounce') && dist < moves.heavy.box.reach + 0.3 && r.y < 1.7 && rnd(m) < 0.02 + 0.22 * skill) { press(B_HEAVY); return finish(); }
  if (r.state === 'wallBounce' && dist > moves.heavy.box.reach) { out.x = toward; return finish(); }

  // ---- crown art
  if (f.meter >= MAX_METER && dist < st.crown && r.y <= 0 && r.state !== 'down' && r.state !== 'getup' && (id !== 'helia' || dist > 1) && rnd(m) < 0.012 + 0.03 * skill) {
    out.down = true;
    press(B_SPECIAL);
    return finish();
  }

  // ---- punish a whiffed move in its recovery
  if (r.state === 'attack' && r.move) {
    const rm = rival[r.move];
    const left = moveLength(rm) - r.stateTicks;
    const tag = r.move.length * 1000 + (state.tick - r.stateTicks);
    if (r.stateTicks >= rm.def.startup + rm.def.active && left > moves.heavy.def.startup && dist < moves.heavy.box.reach + 0.3 && m.punish !== tag) {
      m.punish = tag;
      if (rnd(m) < skill * skill * 0.6) { press(B_HEAVY); return finish(); }
    }
  }

  // ---- the things lying about
  const throwable = state.props.find((p) => p.kind === 'throwable' && p.state === 'idle' && p.y <= 0 && Math.abs(p.x - f.x) < 3.2);
  if (throwable && dist > 2) {
    const away = Math.abs(throwable.x - f.x);
    if (away < GRAB.range - 0.2 && rnd(m) < 0.02 + 0.06 * skill) { m.fetch = 0; both(); return finish(); }
    if (m.fetch <= 0 && dist > 3.2 && rnd(m) < 0.004 + 0.006 * skill) m.fetch = 70;
    if (m.fetch > 0) {
      m.fetch--;
      if (away >= GRAB.range - 0.3) out.x = throwable.x > f.x ? 1 : -1;
      return finish();
    }
  } else m.fetch = 0;
  // A barrel between the two: kick it over, unless the blast would reach back here.
  const keg = state.props.find((p) => p.kind === 'explosive' && p.state === 'idle' && (p.x - f.x) * toward > 0 && Math.abs(p.x - f.x) < moves.light.box.reach + 0.3);
  if (keg && dist > BLAST.radius + 0.6 && dist < 7 && r.state !== 'down' && rnd(m) < 0.03 + 0.09 * skill) { press(rnd(m) < 0.5 || Math.abs(keg.x - f.x) > moves.light.box.reach ? B_HEAVY : B_LIGHT); return finish(); }
  // Showing off, when nobody can do anything about it.
  if ((dist > 5.5 || (r.state === 'down' && dist > 2.2)) && !state.projectiles.length && !vent && f.meter < 85 && rnd(m) < (r.state === 'down' ? 0.006 : 0.0025)) { both(); return finish(); }

  // ---- plans
  if (m.planT > 0) m.planT--;
  if (m.planT <= 0) {
    const roll = rnd(m);
    if (roll < (1 - skill) * 0.25) { m.plan = 3; m.planT = 15 + Math.floor(rnd(m) * 40); }
    else { m.plan = 0; m.planT = 20 + Math.floor(rnd(m) * 30); }
  }
  if (m.plan === 3) return finish();

  const near = dist < st.range + 0.4;
  const throwRange = dist < 1.25 && r.y <= 0;

  // Throw a guarding rival, or one at the end of a dodge; behind if that is where the wall is.
  if (throwRange && (r.state === 'block' || r.state === 'crouchBlock' || r.state === 'idle' || (r.state === 'dodge' && r.stateTicks > 9)) && rnd(m) < 0.014 + 0.036 * skill) {
    out.x = (rnd(m) < (Math.abs(f.x) > 5 && f.x * toward < 0 ? 0.75 : 0.3) ? -toward : toward) as -1 | 1;
    press(B_HEAVY);
    return finish();
  }
  // Break the guard of someone who hides behind it.
  if (!throwRange && dist < moves.forwardHeavy.box.reach + 1.1 && r.y <= 0 && r.state !== 'down' && r.state !== 'getup' && rnd(m) < 0.002 + m.turtle * (0.055 + 0.075 * skill)) {
    out.x = toward;
    press(B_HEAVY);
    return finish();
  }
  // Out of a dash, or stepping in from just outside.
  if (f.state === 'dash' && dist < moves.dashAttack.box.reach + 1.4 && rnd(m) < 0.05 + 0.05 * skill) { press(B_LIGHT); return finish(); }
  if (f.state !== 'dash' && !throwRange && dist > moves.light.box.reach + 0.3 && dist < moves.forwardLight.box.reach + 0.9 && r.y <= 0 && r.state !== 'down' && rnd(m) < 0.014 + 0.02 * skill) {
    out.x = toward;
    press(B_LIGHT);
    return finish();
  }
  // Special1 from its range. Against someone who keeps away, brawlers trade shots more often.
  let zoneRate = st.zone * (rivalStyle.zoner && !st.zoner ? 1.8 : 1);
  // A rock is best dropped on someone who is standing still.
  if ((id === 'ironroot' || id === 'thunderhead') && (r.state === 'attack' || r.state === 'idle' || r.state === 'block')) zoneRate *= 2;
  if (ready1 && dist > st.zoneMin && dist < st.zoneMax && r.state !== 'down' && rnd(m) < zoneRate * (st.zoner ? 1.4 - 0.2 * skill : 0.6 + 0.6 * skill)) { press(B_SPECIAL); return finish(); }
  if (st.airShot > 0 && ready1 && dist > 2.6 && dist < 7 && rnd(m) < st.airShot * (0.5 + skill)) {
    m.fly = 1;
    out.up = true;
    return finish();
  }
  // Special2 in the open (charges, dives, folds, pistons, tiles).
  if (ready2 && dist > st.poke2Min && dist < st.poke2Max && rnd(m) < st.poke2 * (0.5 + skill)) {
    out.x = toward;
    press(B_SPECIAL);
    return finish();
  }

  if (near && dist <= st.range + 0.6) {
    // In range: poke.
    const reachH = moves.heavy.box.reach + 0.15;
    if (dist < Math.max(reachH, moves.light.box.reach + 0.5) && rnd(m) < 0.028 + 0.026 * skill) {
      let pick = rnd(m);
      // Not the same opening twice in a row, if it can help it.
      const kind = () => (pick < 0.42 ? 1 : pick < 0.6 ? 2 : pick < 0.8 ? 3 : 4);
      if (kind() === m.open && rnd(m) < 0.4 + 0.5 * skill) pick = rnd(m);
      m.open = kind();
      if (pick < 0.42) press(B_LIGHT);
      else if (pick < 0.6) { out.down = true; press(B_LIGHT); }
      else if (pick < 0.8 && dist < reachH) press(B_HEAVY);
      else if (dist < moves.crouchHeavy.box.reach + 0.35) { out.down = true; press(B_HEAVY); }
      else press(B_LIGHT);
      return finish();
    }
    // Otherwise shuffle, guard a little, or wait crouching.
    const w = rnd(m);
    if (w < 0.1) out.x = (-toward) as -1 | 1;
    else if (w < 0.25 && dist > 0.9) out.x = toward;
    else if (w < 0.25 + 0.03 + 0.05 * skill) { out.block = true; out.down = rnd(m) < 0.5; m.hold = 10 + Math.floor(rnd(m) * 26); }
    if (st.zoner && dist < st.range - 0.8) out.x = (-toward) as -1 | 1;
    return finish();
  }

  if (dist > st.range + 0.4) {
    if (st.zoner && dist < st.range + 2.5) {
      // Zoners hold their ground at range and wait for the rival to come in.
      if (rnd(m) < 0.3) out.x = toward;
      return finish();
    }
    // Approach: walk, sometimes dash, sometimes jump in.
    if (dist > 3 && rnd(m) < 0.02 + 0.02 * skill) { m.dashDir = toward; m.dashT = 4; return finish(); }
    if (dist > 2 && dist < 4 && rnd(m) < st.jumpIn) { out.up = true; out.x = toward; return finish(); }
    out.x = toward;
    return finish();
  }
  if (st.zoner && dist < st.range - 0.8) {
    if (rnd(m) < 0.015) { m.dashDir = -toward; m.dashT = 4; return finish(); }
    out.x = (-toward) as -1 | 1;
  }
  return finish();
};
