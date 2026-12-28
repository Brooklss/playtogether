/**
 * What the computer opponent can see. Everything about the rival, the shots,
 * the stage objects and what its own strikes did reaches it late, by the
 * reaction delay of its skill: `Eyes` remembers the last second and hands out
 * an old picture. Only its own body (where it stands, what it is doing, its
 * meter and recharges) is known at once, as it is to a player.
 *
 * `guess` then does what players do: it carries the old picture forward by the
 * ordinary rules (a walk goes on, a jump comes down, a strike runs its course).
 * What the rival has decided since then is not in it.
 */
import { ROSTER as FIGHTERS, moveKey, type MoveKey } from '../config/fighters';
import { MOVE_DATA, missed } from './moves';
import { STAGE_HALF, type DuelState, type FighterState, type FighterStateName, type MoveSlot, type ProjectileKind, type StageProp } from './types';

/** Longest delay there can be, and the length of the memory. */
export const MAX_DELAY = 60;
const KEEP = 64;

export interface SeenShot { owner: 0 | 1; kind: ProjectileKind; x: number; y: number; vx: number; vy: number; ticks: number; size: number }
export interface SeenProp { id: number; kind: StageProp['kind']; state: StageProp['state']; owner: number; x: number; y: number; vx: number; ticks: number }

/** One remembered moment. */
export interface Picture {
  tick: number;
  hitstop: number;
  timer: number;
  /** The rival. */
  x: number; y: number; vx: number; vy: number; facing: number;
  state: FighterStateName; move: MoveSlot | null; t: number;
  health: number; meter: number; holding: number; combo: number;
  recharge0: number; recharge1: number;
  /** Itself, for reading what its own strike did: the strike, how far along it was, the hits it had scored. */
  myMove: MoveSlot | null; myT: number; myCombo: number; myX: number;
  /** The hazards at the left and the right end: ticks until they are ready again. */
  end0: number; end1: number;
  shots: SeenShot[];
  props: SeenProp[];
}

export interface Eyes { ring: Picture[]; first: number; last: number; seen: number }
export const newEyes = (): Eyes => ({ ring: [], first: 0, last: -9, seen: -1 });

/** Half the width of a body, by build (as in duel.ts), and how fast each falls when launched. */
const WIDTH: Record<string, number> = { heavy: 0.45, light: 0.32, tall: 0.36, medium: 0.36, machine: 0.48 };
export const halfWidth = (f: { fighter: number }) => WIDTH[FIGHTERS[f.fighter].build];
/** Whose moves they have, and whose habits. */
export const idOf = (f: { fighter: number }): MoveKey => moveKey(FIGHTERS[f.fighter]);

const blank = (): Picture => ({
  tick: 0, hitstop: 0, timer: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, state: 'idle', move: null, t: 0, health: 1, meter: 0, holding: -1, combo: 0, recharge0: 0, recharge1: 0,
  myMove: null, myT: 0, myCombo: 0, myX: 0, end0: 0, end1: 0, shots: [], props: [],
});

/** Write this moment into `o` (the pictures are used over and over: this runs every tick). */
function draw(o: Picture, state: DuelState, me: 0 | 1): Picture {
  const f = state.fighters[me], r = state.fighters[1 - me];
  o.tick = state.tick; o.hitstop = state.hitstop; o.timer = state.timer;
  o.x = r.x; o.y = r.y; o.vx = r.vx; o.vy = r.vy; o.facing = r.facing; o.state = r.state; o.move = r.move; o.t = r.stateTicks;
  o.health = r.health / r.maxHealth; o.meter = r.meter; o.holding = r.holding; o.combo = r.combo; o.recharge0 = r.recharge[0]; o.recharge1 = r.recharge[1];
  o.myMove = f.move; o.myT = f.stateTicks; o.myCombo = f.combo; o.myX = f.x;
  o.end0 = state.ends[0]; o.end1 = state.ends[1];
  o.shots.length = 0;
  for (const p of state.projectiles) o.shots.push({ owner: p.owner, kind: p.kind, x: p.x, y: p.y, vx: p.vx, vy: p.vy, ticks: p.ticks, size: p.size });
  o.props.length = state.props.length;
  for (let i = 0; i < state.props.length; i++) {
    const p = state.props[i], q = o.props[i] ??= { id: 0, kind: p.kind, state: p.state, owner: -1, x: 0, y: 0, vx: 0, ticks: 0 };
    q.id = p.id; q.kind = p.kind; q.state = p.state; q.owner = p.owner; q.x = p.x; q.y = p.y; q.vx = p.vx; q.ticks = p.ticks;
  }
  return o;
}

/** Take in this tick and return the picture from `delay` ticks ago, never one older than what was seen before. Null while nothing is that old yet. */
export function look(e: Eyes, state: DuelState, me: 0 | 1, delay: number): Picture | null {
  if (state.tick !== e.last) {
    if (state.tick !== e.last + 1) { e.first = state.tick; e.seen = -1; } // a new match, or a jump in time
    draw(e.ring[state.tick % KEEP] ??= blank(), state, me);
    e.last = state.tick;
  }
  e.seen = Math.max(e.seen, state.tick - Math.min(MAX_DELAY, Math.round(delay)));
  return e.seen < e.first ? null : e.ring[e.seen % KEEP];
}

/** The rival as the computer supposes them to be now. */
export interface Rival {
  x: number; y: number; vx: number; vy: number;
  state: FighterStateName; move: MoveSlot | null;
  /** Ticks into the state or strike. */
  t: number;
  /** How old the picture is, frozen ticks aside. */
  lag: number;
}

const G = 46;
const FREE: FighterStateName[] = ['idle', 'walk', 'crouch'];

export function guess(p: Picture, now: number, f: FighterState, rival: MoveKey): Rival {
  const lag = Math.max(0, now - p.tick - p.hitstop), s = lag / 60;
  const r: Rival = { x: p.x, y: p.y, vx: p.vx, vy: p.y > 0 ? p.vy - G * s : 0, state: p.state, move: p.move, t: p.t + lag, lag };
  const air = p.y > 0 || p.state === 'launched' || p.state === 'wallBounce';
  if (p.state === 'attack' && p.move) {
    const m = MOVE_DATA[rival][p.move], end = missed(m).end;
    const drive = m.drive;
    if (drive) r.x += p.facing * drive.vx * Math.max(0, Math.min(drive.to, r.t) - Math.max(drive.from, p.t)) / 60;
    else if (m.teleport !== undefined && p.t < m.teleport && r.t >= m.teleport) r.x = f.x + (Math.sign(f.x - p.x) || 1) * 1.1;
    else r.x += p.vx * s * 0.6;
    if (air) r.y = fall(p.y, p.vy, s);
    if (r.t >= end) { r.state = 'idle'; r.move = null; r.t -= end; r.y = 0; }
  } else if (air && p.state !== 'thrown') {
    if (p.state === 'hover') r.x += p.vx * s;
    else {
      r.x += p.vx * s;
      r.y = fall(p.y, p.vy, s);
      if (r.y <= 0) { r.y = 0; if (p.state === 'jump') r.state = 'idle'; else if (p.state === 'launched' || p.state === 'wallBounce') r.state = 'down'; r.t = 0; }
    }
  } else if (FREE.includes(p.state)) r.x += p.vx * s;
  else if (p.state === 'dash' || p.state === 'backdash') r.x += p.vx * Math.min(lag, Math.max(0, 16 - p.t)) / 60 * 0.6;
  else if (p.state === 'down' && p.t >= 28) { /* still there after the usual time: they were floored for good, and it shows when they stir */ }
  else if (p.state === 'down' && r.t >= 28) { r.state = r.t < 38 ? 'getup' : 'idle'; r.t = r.t < 38 ? r.t - 28 : 0; }
  else if (p.state === 'getup' && r.t >= 10) { r.state = 'idle'; r.t = 0; }
  else if (p.state === 'dodge' && r.t >= 22) { r.state = 'idle'; r.t = 0; }
  else if (p.state === 'taunt' && r.t >= 50) { r.state = 'idle'; r.t = 0; }
  r.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, r.x));
  // Bodies do not pass through each other on the ground.
  const side = Math.sign(p.x - p.myX) || 1, gap = halfWidth(f) + 0.36;
  if (r.y <= 0.8 && f.y <= 0 && p.y <= 0 && (p.x - f.x) * side > 0 && (r.x - f.x) * side < gap && !['dodge', 'attack', 'thrown'].includes(p.state)) r.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, f.x + side * gap));
  return r;
}
const fall = (y: number, vy: number, s: number) => Math.max(0, y + vy * s - 0.5 * G * s * s);
