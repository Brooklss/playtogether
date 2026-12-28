/**
 * Plays whole matches without a screen, to see how the computer opponent does:
 * who wins, how long rounds last, how often each part of the game is used.
 * Used by the tests and for balancing; the game itself does not load it.
 */
import { DuelSim } from './duel';
import { FIGHTERS, ROSTER } from '../config/fighters';
import { cpuInput, newCpuMemory } from './ai';
import { NO_INPUT, type CpuInput, type CpuMemory, type DuelEvent, type DuelState, type FighterInput, type FighterStateName } from './types';

/** Whoever holds one side's buttons, called once per tick. */
export type Hands = (state: DuelState, me: 0 | 1) => FighterInput;

/** The computer at a skill (0…1). `ai` lets an older version be measured with the same yardstick. */
export function computer(skill: number, seed: number, ai: { cpuInput: CpuInput; newCpuMemory: (seed: number) => CpuMemory } = { cpuInput, newCpuMemory }): Hands {
  const m = ai.newCpuMemory(seed);
  return (state, me) => ai.cpuInput(state, me, skill, m);
}

/**
 * Somebody who learnt the keys ten minutes ago: walks in, mashes Light with
 * some Heavy, jumps and tries a power now and then, holds Block for a while
 * when hurt (always standing), and looks up only about twice a second.
 */
export function beginner(seed: number): Hands {
  let rng = (seed >>> 0) || 1;
  const rnd = () => {
    rng = (rng + 0x6d2b79f5) >>> 0;
    let t = rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let look = 0, doing: 'in' | 'mash' | 'guard' | 'away' | 'stare' = 'in', next = 0, button: 'light' | 'heavy' | 'special' = 'light', dir: -1 | 1 = 1, up = false, health = 0;
  return (state, me) => {
    if (state.phase === 'finale') return state.roundWinner === me && state.phaseTicks > 40 ? { ...NO_INPUT, x: state.fighters[1 - me].x > state.fighters[me].x ? 1 : -1, heavy: state.phaseTicks % 14 < 3 } : NO_INPUT;
    if (state.phase !== 'fight') return NO_INPUT;
    const f = state.fighters[me], r = state.fighters[1 - me];
    if (--look <= 0) {
      look = 20 + Math.floor(rnd() * 24);
      const dist = Math.abs(r.x - f.x), hurt = f.health < health, k = rnd();
      health = f.health;
      dir = r.x > f.x ? 1 : -1;
      up = rnd() < 0.08;
      if (hurt && k < 0.4) doing = 'guard';
      else if (k < 0.1) doing = 'guard';
      else if (k < 0.15) doing = 'away';
      else if (k < 0.22) doing = 'stare';
      else doing = dist > 1.9 ? 'in' : 'mash';
      button = rnd() < 0.62 ? 'light' : rnd() < 0.85 ? 'heavy' : 'special';
    }
    const out: FighterInput = { ...NO_INPUT };
    if (doing === 'guard') out.block = true;
    else if (doing === 'away') out.x = -dir as -1 | 1;
    else if (doing === 'in') { out.x = dir; out.up = up && look > 10; if (button === 'special' && look < 4) out.special = true; }
    else if (doing === 'mash') {
      if (rnd() < 0.3) out.x = dir;
      if (--next <= 0) next = 9 + Math.floor(rnd() * 8);
      if (next <= 3) out[button] = true;
    }
    return out;
  };
}

export const MECHANICS = ['strings', 'airStrings', 'launchers', 'breaks', 'throws', 'escapes', 'parries', 'dodges', 'bursts', 'taunts', 'grabs', 'objectHits', 'kicks', 'hazardHits', 'crownUsed', 'crownLanded', 'clashes', 'finishers', 'specials', 'jumps', 'dashes', 'openers', 'whiffs'] as const;
export type Mechanic = (typeof MECHANICS)[number];

export interface Report {
  winner: 0 | 1 | -1;
  ticks: number;
  /** Ticks each round's fight lasted. */
  rounds: number[];
  /** Per side. */
  used: [Record<Mechanic, number>, Record<Mechanic, number>];
  /** Share of the fight each side spent guarding, standing still, and within 2.5 m of the rival. */
  guarding: [number, number];
  still: [number, number];
  near: number;
  /** Share of the fight in the air of its own accord, and average distance between the two in metres. */
  air: [number, number];
  distance: number;
  /** Longest stretch, in ticks, in which nobody started a strike. */
  lull: number;
  /** Moves started, by slot, per side. */
  moves: [Record<string, number>, Record<string, number>];
  sim: DuelSim;
}

const GUARDS: FighterStateName[] = ['block', 'crouchBlock'];
const LAUNCHERS: Record<string, string[]> = {
  ironroot: ['crouchHeavy'], zephyra: ['light3', 'crouchHeavy'], helia: ['light3', 'special2'], foldwalker: [], tessel: ['heavy2', 'crouchHeavy'], ramjack: ['light3', 'crouchHeavy'], thunderhead: ['heavy2'], highwire: ['heavy2'],
};

export function playMatch(fighters: [number, number], hands: [Hands, Hands], o: { seed: number; stage?: number; roundsToWin?: number; roundSeconds?: number; watch?: (sim: DuelSim, events: DuelEvent[]) => void }): Report {
  const sim = new DuelSim({ fighters, roundsToWin: o.roundsToWin ?? 2, roundSeconds: o.roundSeconds ?? 99, seed: o.seed, stage: o.stage ?? 0 });
  const zero = () => Object.fromEntries(MECHANICS.map((k) => [k, 0])) as Record<Mechanic, number>;
  const used: Report['used'] = [zero(), zero()], moves: Report['moves'] = [{}, {}];
  const guarding: [number, number] = [0, 0], still: [number, number] = [0, 0];
  const rounds: number[] = [];
  const air: [number, number] = [0, 0];
  let ticks = 0, lasted = 0, near = 0, fought = 0, distance = 0, quiet = 0, lull = 0;
  /** The strike under way per side: its slot and whether it touched; and whether this Crown Art has counted. */
  const slot: [string, string] = ['', ''], touched = [true, true], crown = [0, 0];
  while (sim.state.phase !== 'matchEnd' && ticks < 60 * 60 * 12) {
    const fighting = sim.state.phase === 'fight';
    const events = sim.step([hands[0](sim.state, 0), hands[1](sim.state, 1)]);
    o.watch?.(sim, events);
    ticks++;
    const s = sim.state;
    if (fighting) {
      lasted++;
      fought++;
      const d = Math.abs(s.fighters[0].x - s.fighters[1].x);
      distance += d;
      if (d < 2.5) near++;
      quiet = events.length && events.some((e) => e.type === 'swing') ? 0 : quiet + 1;
      lull = Math.max(lull, quiet);
      for (const i of [0, 1] as const) { const st = s.fighters[i].state; if (GUARDS.includes(st)) guarding[i]++; else if (st === 'idle') still[i]++; if (s.fighters[i].y > 0 && (st === 'jump' || st === 'hover' || st === 'attack')) air[i]++; }
      if ((s.phase as string) !== 'fight') { rounds.push(lasted); lasted = 0; }
    }
    for (const e of events) switch (e.type) {
      case 'swing': {
        const u = used[e.by], prev = slot[e.by];
        moves[e.by][e.slot] = (moves[e.by][e.slot] ?? 0) + 1;
        if (!touched[e.by]) u.whiffs++;
        touched[e.by] = !MOVE_HITS.has(e.slot);
        slot[e.by] = e.slot;
        if (e.slot === 'light3' || e.slot === 'heavy2') u.strings++;
        if (e.slot === 'airLight' && prev === 'airLight' && s.fighters[1 - e.by].state === 'launched') u.airStrings++;
        if (!['light2', 'light3', 'heavy2', 'finisher'].includes(e.slot)) u.openers++;
        if (e.slot === 'crownArt') { u.crownUsed++; crown[e.by] = 0; }
        break;
      }
      case 'hit': {
        if (!e.projectile) touched[e.by] = true;
        const f = s.fighters[e.by];
        if (!e.blocked && LAUNCHERS[ROSTER[f.fighter].id].includes(slot[e.by]) && s.fighters[1 - e.by].state === 'launched' && !e.projectile) used[e.by].launchers++;
        // Hits of a Crown Art, body or shot, until the next move that is not one.
        if (!e.blocked && slot[e.by] === 'crownArt' && !crown[e.by]) { crown[e.by] = 1; used[e.by].crownLanded++; }
        break;
      }
      case 'throw': used[e.by].throws++; touched[e.by] = true; break;
      case 'guardBreak': used[1 - e.who].breaks++; break;
      case 'throwEscape': used[e.who].escapes++; break;
      case 'parry': used[e.by].parries++; break;
      case 'dodge': used[e.who].dodges++; break;
      case 'burst': used[e.who].bursts++; break;
      case 'taunt': if (e.done) used[e.who].taunts++; break;
      case 'propGrab': used[e.who].grabs++; break;
      case 'propKick': used[e.who].kicks++; break;
      case 'clash': used[0].clashes++; used[1].clashes++; break;
      case 'finisher': used[e.by].finishers++; break;
      case 'special': used[e.by].specials++; break;
      case 'jump': used[e.who].jumps++; break;
      case 'dash': used[e.who].dashes++; break;
      case 'propBreak': {
        if (events.some((h) => h.type === 'hit' && h.projectile && !h.blocked && Math.abs(h.x - e.x) < 2.2)) { const h = events.find((q) => q.type === 'hit' && q.projectile && !q.blocked); if (h && h.type === 'hit') used[h.by].objectHits++; }
        break;
      }
    }
    // A hazard that fires on somebody: a projectile-like hit right on an active one. Counted for the one who was hurt.
    if (events.length) for (const p of s.props) if (p.kind === 'hazard' && p.state === 'active') for (const e of events) if (e.type === 'hit' && e.projectile && !e.blocked && e.damage >= 10 && Math.abs(s.fighters[1 - e.by].x - p.x) < 1.6 && !s.projectiles.some((q) => q.owner === e.by)) used[1 - e.by].hazardHits++;
  }
  const n = Math.max(1, fought);
  return { winner: sim.state.matchWinner, ticks, rounds, used, moves, guarding: [guarding[0] / n, guarding[1] / n], still: [still[0] / n, still[1] / n], near: near / n, air: [air[0] / n, air[1] / n], distance: distance / n, lull, sim };
}
const MOVE_HITS = new Set(['light', 'light2', 'light3', 'heavy', 'heavy2', 'forwardLight', 'forwardHeavy', 'crouchLight', 'crouchHeavy', 'airLight', 'airHeavy', 'dashAttack', 'throw', 'backThrow']);

export interface Batch {
  /** wins[a][b] of games[a][b]: fighter a against fighter b. */
  wins: number[][];
  games: number[][];
  rounds: number[];
  /** Per hero, summed over all their matches (mirror matches count twice), and in how many matches. */
  used: Record<Mechanic, number>[];
  moves: Record<string, number>[];
  matches: number[];
  guarding: number[];
  still: number[];
  air: number[];
  distance: number[];
  near: number;
  /** Longest quiet stretch of each match, in ticks. */
  lulls: number[];
}

/** Every pairing `seeds` times on each side. `hands` makes the player of a side for a seed. */
export function playAll(o: { seeds: number; from?: number; mirrors?: boolean; roundSeconds?: number; hands: (side: 0 | 1, seed: number) => Hands; each?: (r: Report, a: number, b: number, seed: number) => void }): Batch {
  const n = FIGHTERS.length, grid = () => Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const list = <T>(v: () => T) => Array.from({ length: n }, v);
  const out: Batch = { wins: grid(), games: grid(), rounds: [], used: list(() => Object.fromEntries(MECHANICS.map((k) => [k, 0])) as Record<Mechanic, number>), moves: list(() => ({})), matches: list(() => 0), guarding: list(() => 0), still: list(() => 0), air: list(() => 0), distance: list(() => 0), near: 0, lulls: [] };
  let count = 0;
  const from = o.from ?? 1;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    if (a === b && !o.mirrors) continue;
    for (let seed = from; seed < from + o.seeds; seed++) {
      const r = playMatch([a, b], [o.hands(0, seed * 7 + 1 + a * 101 + b * 13), o.hands(1, seed * 13 + 5 + a * 31 + b * 211)], { seed, stage: (seed + a + b) % 4, roundSeconds: o.roundSeconds });
      o.each?.(r, a, b, seed);
      if (r.winner === 0) out.wins[a][b]++;
      if (r.winner === 1) out.wins[b][a]++;
      out.games[a][b]++;
      out.games[b][a]++;
      out.rounds.push(...r.rounds);
      out.near += r.near;
      out.lulls.push(r.lull);
      count++;
      for (const [i, id] of [[0, a], [1, b]] as const) {
        for (const k of MECHANICS) out.used[id][k] += r.used[i][k];
        for (const k of Object.keys(r.moves[i])) out.moves[id][k] = (out.moves[id][k] ?? 0) + r.moves[i][k];
        out.matches[id]++;
        out.guarding[id] += r.guarding[i];
        out.still[id] += r.still[i];
        out.air[id] += r.air[i];
        out.distance[id] += r.distance;
      }
    }
  }
  out.near /= Math.max(1, count);
  return out;
}

const pct = (v: number) => `${Math.round(100 * v)}%`;
/** Win rates, row beats column. */
export function winTable(b: Batch): string {
  const names = FIGHTERS.map((f) => f.id.slice(0, 7).padEnd(8));
  return ['        ' + names.join(''), ...names.map((nm, a) => nm + names.map((_, c) => (a === c || !b.games[a][c] ? '-' : pct(b.wins[a][c] / b.games[a][c])).padEnd(8)).join(''))].join('\n');
}
export function meanRound(b: Batch) { return b.rounds.reduce((s, v) => s + v, 0) / Math.max(1, b.rounds.length) / 60; }
/** Uses per match and fighter, over all heroes. */
export function useTable(b: Batch): Record<Mechanic, number> {
  const n = b.matches.reduce((s, v) => s + v, 0);
  return Object.fromEntries(MECHANICS.map((k) => [k, b.used.reduce((s, u) => s + u[k], 0) / n])) as Record<Mechanic, number>;
}
