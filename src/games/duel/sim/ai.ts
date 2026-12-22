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

/** How each fighter likes to play: preferred distance, whether it zones with its projectile, and its combo ender. */
interface Style {
  range: number;
  zoner: boolean;
  /** Special used to finish a heavy that hit. */
  ender: 'special1' | 'special2';
  /** Special that also works as an anti-air, if any. */
  antiAir: 'special1' | 'crouchHeavy' | 'heavy';
  /** How often (per tick, at range) it throws its projectile or uses special2 in the open. */
  zone: number;
  poke2: number;
  /** Range at which the Crown Art connects. */
  crown: number;
}

const STYLE: Record<FighterId, Style> = {
  ironroot: { range: 1.3, zoner: false, ender: 'special2', antiAir: 'heavy', zone: 0.012, poke2: 0.006, crown: 2.2 },
  zephyra: { range: 1.4, zoner: false, ender: 'special1', antiAir: 'special1', zone: 0, poke2: 0.006, crown: 2.2 },
  helia: { range: 4.2, zoner: true, ender: 'special2', antiAir: 'heavy', zone: 0.024, poke2: 0, crown: 7 },
  foldwalker: { range: 2.3, zoner: false, ender: 'special1', antiAir: 'heavy', zone: 0.01, poke2: 0.004, crown: 4.6 },
  tessel: { range: 4.0, zoner: true, ender: 'special1', antiAir: 'crouchHeavy', zone: 0.018, poke2: 0, crown: 8 },
  ramjack: { range: 1.4, zoner: false, ender: 'special2', antiAir: 'crouchHeavy', zone: 0.012, poke2: 0.005, crown: 2.4 },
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

/** What is coming at `me` right now, if anything: its hit level and whether it is a jump-in. */
function threat(state: DuelState, me: 0 | 1): { level: HitLevel; jumpIn: boolean; unblockable: boolean } | null {
  const f = state.fighters[me];
  const r = state.fighters[1 - me];
  const dist = Math.abs(r.x - f.x);
  if (r.state === 'attack' && r.move) {
    const m = MOVE_DATA[idOf(r)][r.move];
    const S = m.def.startup, A = m.def.active;
    let reach = m.box.reach + 0.8;
    if (m.drive) reach += m.drive.vx * (m.drive.to - m.drive.from) / 60;
    if (m.teleport !== undefined || m.impulses) reach += 4;
    if (r.stateTicks < S + A && dist < reach && m.hits.length > 0) {
      return { level: m.def.level, jumpIn: false, unblockable: r.move === 'throw' };
    }
  }
  for (const p of state.projectiles) {
    if (p.owner === me) continue;
    const d = PROJ[p.kind];
    const dx = f.x - p.x;
    const coming = Math.sign(p.vx) === Math.sign(dx) || d.homing > p.ticks || p.kind === 'smoke';
    if (coming && Math.abs(dx) < 3.2 + Math.abs(p.vx) * 0.15) return { level: d.level, jumpIn: false, unblockable: false };
  }
  if (r.y > 0.4 && dist < 3.2 && Math.sign(f.x - r.x) * r.vx >= 0) return { level: 'high', jumpIn: true, unblockable: false };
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

  if (th && m.thr >= reaction) {
    if (th.jumpIn && m.aa && free && dist < 2.2) {
      const slot = st.antiAir;
      if (slot === 'crouchHeavy') { out.down = true; press(B_HEAVY); }
      else if (slot === 'special1') press(B_SPECIAL);
      else press(B_HEAVY);
      m.aa = 0;
      return finish();
    }
    if (th.unblockable) {
      // A throw is coming: jump out at high skill, otherwise eat it.
      if (free && rnd(m) < skill * 0.15) out.up = true;
      return finish();
    }
    // Brawlers hop over projectiles to get in.
    if (!th.jumpIn && !st.zoner && free && r.state !== 'attack' && rnd(m) < 0.03 + 0.12 * skill) {
      // Saffi sails over with her dive when it can reach.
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
  if (m.hold > 0 && (f.state === 'block' || f.state === 'crouchBlock')) {
    m.hold--;
    out.block = true;
    out.down = f.state === 'crouchBlock';
    return finish();
  }

  // ---- combos: keep a hit going
  if (f.state === 'attack' && f.move && (r.state === 'hit' || r.state === 'launched') && f.combo > 0) {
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

  // ---- juggle a launched rival
  if (r.state === 'launched' && dist < 1.6 && r.y < 1.6 && rnd(m) < 0.2 * skill) { press(B_HEAVY); return finish(); }

  // ---- crown art
  if (f.meter >= MAX_METER && dist < st.crown && r.y <= 0 && r.state !== 'down' && r.state !== 'getup' && rnd(m) < 0.02 + 0.05 * skill) {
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
  // Zoning with the projectile.
  // Against a zoner, brawlers with a projectile trade shots more often.
  const zoneRate = st.zone * (rivalStyle.zoner && !st.zoner ? 2 : 1);
  if (dist > 2.6 && zoneRate > 0 && rnd(m) < zoneRate * (0.6 + 0.6 * skill)) { press(B_SPECIAL); return finish(); }
  // Ysolde hops away when crowded; Odalys bursts the bulb.
  if (st.zoner && dist < 1.6 && rnd(m) < 0.015) {
    out.x = toward;
    press(B_SPECIAL);
    return finish();
  }
  // The second special in the open (charges, dives, folds, pistons).
  if (st.poke2 > 0 && dist > 1.2 && dist < 4.5 && rnd(m) < st.poke2 * (0.5 + skill)) {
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
    if (dist > 2 && dist < 4 && rnd(m) < (id === 'zephyra' ? 0.035 : 0.008)) { out.up = true; out.x = toward; return finish(); }
    out.x = toward;
    return finish();
  }
  if (st.zoner && dist < st.range - 0.8) {
    if (rnd(m) < 0.015) { m.dashDir = -toward; m.dashT = 4; return finish(); }
    out.x = (-toward) as -1 | 1;
  }
  return finish();
};
