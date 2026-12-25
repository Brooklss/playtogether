/**
 * The computer opponent. `cpuInput` looks at the state and returns the
 * buttons one fighter holds this tick, like a player would. It only reads the
 * state; its scratch space and its randomness live in `memory`, so two runs
 * with the same seed press exactly the same buttons.
 *
 * `skill` (0…1) sets how fast it notices attacks, how often it guards,
 * anti-airs and punishes, how well it finishes combos and how often it just
 * hesitates. At 0 it is easy to beat; at 1 it is hard but still makes mistakes.
 */
import { FIGHTERS, type FighterId } from '../config/fighters';
import { MOVE_DATA, PROJ, moveLength } from './moves';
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
  zephyra: { range: 1.3, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.014, zoneMin: 2.6, zoneMax: 9, poke2: 0.012, poke2Min: 2.4, poke2Max: 4.6, jumpIn: 0.03, airShot: 0.008, crown: 3.4 },
  helia: { range: 5.4, zoner: true, ender: 'special2', antiAir: 'special2', zone: 0.024, zoneMin: 2.4, zoneMax: 10, poke2: 0.004, poke2Min: 0, poke2Max: 1.2, jumpIn: 0.008, airShot: 0.012, crown: 8 },
  foldwalker: { range: 2.4, zoner: false, ender: 'special1', antiAir: 'heavy', zone: 0.014, zoneMin: 2.6, zoneMax: 4.8, poke2: 0.006, poke2Min: 2, poke2Max: 8, jumpIn: 0.006, airShot: 0, crown: 4.6 },
  tessel: { range: 4.0, zoner: true, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.009, zoneMin: 1.8, zoneMax: 5.8, poke2: 0.008, poke2Min: 3, poke2Max: 11, jumpIn: 0.008, airShot: 0, crown: 9 },
  ramjack: { range: 1.4, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.016, zoneMin: 2.4, zoneMax: 10, poke2: 0.01, poke2Min: 1.1, poke2Max: 2.6, jumpIn: 0.008, airShot: 0, crown: 9 },
};

const B_LIGHT = 1, B_HEAVY = 2, B_SPECIAL = 4;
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

interface Threat { level: HitLevel; jumpIn: boolean; unblockable: boolean; tether: boolean; shot: boolean; beam: boolean }

/** What is coming at `me` right now, if anything: its hit level and what kind of thing it is. */
function threat(state: DuelState, me: 0 | 1): Threat | null {
  const f = state.fighters[me];
  const r = state.fighters[1 - me];
  const dist = Math.abs(r.x - f.x);
  const none = { jumpIn: false, unblockable: false, tether: false, shot: false, beam: false };
  const facesMe = (f.x - r.x) * r.facing > 0;
  if (r.state === 'attack' && r.move) {
    const m = MOVE_DATA[idOf(r)][r.move];
    const S = m.def.startup, A = m.def.active;
    let reach = m.box.reach + 0.8;
    if (m.drive) reach += m.drive.vx * (m.drive.to - m.drive.from) / 60;
    if (m.teleport !== undefined || m.impulses) reach += 4;
    if (r.stateTicks < S + A && dist < reach && m.hits.length > 0) return { ...none, level: m.def.level, unblockable: r.move === 'throw' };
    // Eyes lighting up, a hand coming up: a fast shot is about to leave.
    if (m.proj && facesMe && r.stateTicks < S + A && dist < m.def.reach + (m.def.projectile === 'blast' || m.def.projectile === 'knife' ? 9 : 1)) {
      const k = m.def.projectile;
      if (k === 'beam' || k === 'tether' || k === 'blast' || k === 'knife' || k === 'spike') return { ...none, level: 'mid', shot: true, tether: k === 'tether', beam: k === 'beam' };
    }
  }
  for (const p of state.projectiles) {
    if (p.owner === me || p.kind === 'boulder' || p.kind === 'beam') continue;
    const d = PROJ[p.kind];
    const dx = f.x - p.x;
    if (p.kind === 'rocket') { if (p.vy < 0 && Math.abs(dx) < 1.5) return { ...none, level: 'mid' }; continue; }
    const coming = Math.sign(p.vx) === Math.sign(dx) || d.homing > p.ticks;
    if (coming && Math.abs(dx) < 3.2 + Math.abs(p.vx) * 0.15) return { ...none, level: d.level, shot: true, tether: p.kind === 'tether' };
  }
  if (r.y > 0.4 && dist < 3.2 && (f.x - r.x) * r.vx >= 0 && r.state !== 'launched' && r.state !== 'wallBounce') return { ...none, level: 'high', jumpIn: true };
  return null;
}

/** Where a rock is about to land close to `me`, or null. */
function overhead(state: DuelState, me: 0 | 1): { x: number; y: number } | null {
  const f = state.fighters[me];
  for (const p of state.projectiles) if (p.owner !== me && p.kind === 'boulder' && Math.abs(p.x - f.x) < 1.25) return p;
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
  const finish = () => {
    m.held = (out.light ? B_LIGHT : 0) | (out.heavy ? B_HEAVY : 0) | (out.special ? B_SPECIAL : 0);
    return out;
  };
  if (state.phase !== 'fight') { m.held = 0; m.thr = 0; m.dashT = 0; return out; }

  const f = state.fighters[me];
  const r = state.fighters[1 - me];
  const id = idOf(f);
  const rivalStyle = STYLE[idOf(r)];
  // Two zoners would stare at each other all round: the one in front walks in.
  const st = STYLE[id].zoner && rivalStyle.zoner ? { ...STYLE[id], range: 2.2, zoner: false } : STYLE[id];
  const moves = MOVE_DATA[id];
  const dx = r.x - f.x;
  const dist = Math.abs(dx);
  const toward = (dx > 0 ? 1 : dx < 0 ? -1 : f.facing) as 1 | -1;
  const rival = MOVE_DATA[idOf(r)];

  // ---- dash macro: neutral, tap, neutral, tap
  if (m.dashT > 0) {
    const step = 5 - m.dashT;
    out.x = step === 2 || step === 4 ? (m.dashDir as -1 | 1) : 0;
    m.dashT--;
    return finish();
  }

  // ---- guarding
  const th = threat(state, me);
  if (th) {
    m.thr++;
    if (m.thr === 1) {
      m.guard = rnd(m) < 0.12 + 0.78 * skill ? 1 : 0;
      m.guardLow = th.level === 'low' && rnd(m) < 0.35 + 0.65 * skill ? 1 : 0;
      m.aa = th.jumpIn && rnd(m) < 0.1 + 0.6 * skill ? 1 : 0;
    }
  } else m.thr = 0;
  const reaction = Math.round(22 - 15 * skill);
  const free = FREE.includes(f.state) && f.y <= 0;

  // ---- in the air: hover, shoot down, or come down on them
  if (f.state === 'jump' || f.state === 'hover') {
    const shoots = !!moves.special1.air;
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
      if (rock.y < 3.4 && Math.abs(rock.x - f.x) < 0.95) out.block = true;
      else out.x = m.skyDir as -1 | 1;
      return finish();
    }
  }

  if (th && m.thr >= reaction) {
    if (th.jumpIn && m.aa && free && dist < 2.2) {
      const slot = st.antiAir;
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
      if (id === 'zephyra' && dist < 5 && rnd(m) < 0.5) { out.x = toward; press(B_SPECIAL); return finish(); }
      out.up = true;
      out.x = toward;
      return finish();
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

  // ---- combos: keep a hit going
  if (f.state === 'attack' && f.move && (r.state === 'hit' || r.state === 'launched' || r.state === 'wallBounce') && f.combo > 0) {
    const slot: MoveSlot = f.move;
    if (f.meter >= MAX_METER && dist < st.crown && rnd(m) < 0.05 + 0.3 * skill) { out.down = true; press(B_SPECIAL); return finish(); }
    if ((slot === 'light' || slot === 'crouchLight') && rnd(m) < 0.15 + 0.55 * skill) {
      out.down = slot === 'crouchLight';
      press(B_HEAVY);
      return finish();
    }
    if ((slot === 'heavy' || slot === 'crouchHeavy') && rnd(m) < 0.1 + 0.5 * skill) {
      if (st.ender === 'special2') out.x = toward;
      press(B_SPECIAL);
      return finish();
    }
    return finish();
  }
  if (!free) return finish();

  // ---- a rival reeling, bounced off the wall or hauled in by the tether: hit them again
  if (r.state === 'hit' && r.y <= 0 && dist < moves.heavy.box.reach + 0.3 && rnd(m) < 0.05 + 0.4 * skill) {
    if (dist < moves.light.box.reach + 0.2 && rnd(m) < 0.6) press(B_LIGHT); else press(B_HEAVY);
    return finish();
  }
  if ((r.state === 'launched' || r.state === 'wallBounce') && dist < moves.heavy.box.reach + 0.3 && r.y < 1.7 && rnd(m) < 0.02 + 0.22 * skill) { press(B_HEAVY); return finish(); }
  if (r.state === 'wallBounce' && dist > moves.heavy.box.reach) { out.x = toward; return finish(); }

  // ---- crown art
  if (f.meter >= MAX_METER && dist < st.crown && r.y <= 0 && r.state !== 'down' && r.state !== 'getup' && (id !== 'helia' || dist > 1) && rnd(m) < 0.02 + 0.05 * skill) {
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
      if (rnd(m) < skill * skill * 0.85) { press(B_HEAVY); return finish(); }
    }
  }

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

  // Throw a guarding rival.
  if (throwRange && (r.state === 'block' || r.state === 'crouchBlock' || r.state === 'idle') && rnd(m) < 0.02 + 0.05 * skill) {
    out.x = toward;
    press(B_HEAVY);
    return finish();
  }
  // Special1 from its range. Against someone who keeps away, brawlers trade shots more often.
  let zoneRate = st.zone * (rivalStyle.zoner && !st.zoner ? 1.8 : 1);
  // A rock is best dropped on someone who is standing still.
  if (id === 'ironroot' && (r.state === 'attack' || r.state === 'idle' || r.state === 'block')) zoneRate *= 2;
  if (dist > st.zoneMin && dist < st.zoneMax && r.state !== 'down' && rnd(m) < zoneRate * (0.6 + 0.6 * skill)) { press(B_SPECIAL); return finish(); }
  if (st.airShot > 0 && dist > 2.6 && dist < 7 && rnd(m) < st.airShot * (0.5 + skill)) {
    m.fly = 1;
    out.up = true;
    return finish();
  }
  // Special2 in the open (charges, dives, folds, pistons, tiles).
  if (dist > st.poke2Min && dist < st.poke2Max && rnd(m) < st.poke2 * (0.5 + skill)) {
    out.x = toward;
    press(B_SPECIAL);
    return finish();
  }

  if (near && dist <= st.range + 0.6) {
    // In range: poke.
    const reachH = moves.heavy.box.reach + 0.35;
    if (dist < Math.max(reachH, moves.light.box.reach + 0.5) && rnd(m) < 0.05 + 0.05 * skill) {
      const pick = rnd(m);
      if (pick < 0.32) press(B_LIGHT);
      else if (pick < 0.55) { out.down = true; press(B_LIGHT); }
      else if (pick < 0.78 && dist < reachH) press(B_HEAVY);
      else if (dist < moves.crouchHeavy.box.reach + 0.35) { out.down = true; press(B_HEAVY); }
      else press(B_LIGHT);
      return finish();
    }
    // Otherwise shuffle, guard a little, or wait crouching.
    const w = rnd(m);
    if (w < 0.1) out.x = (-toward) as -1 | 1;
    else if (w < 0.25 && dist > 0.9) out.x = toward;
    else if (w < 0.25 + 0.2 * skill) { out.block = true; out.down = rnd(m) < 0.5; }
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
