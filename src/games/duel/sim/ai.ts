/**
 * The computer opponent. `cpuInput` returns the buttons one fighter holds this
 * tick, the same record a player's keys make. Its scratch space and its
 * randomness live in `memory`, so two runs with the same seed press exactly
 * the same buttons.
 *
 * It fights in beats: move about at the distance this hero likes, choose a way
 * in, carry it through, then press on, step out or rest. Whatever comes at it
 * meanwhile is answered first. What it sees is old (`senses.ts`); how good it
 * is at each skill and what each hero likes to do are numbers in `persona.ts`.
 */
import { ROSTER as FIGHTERS } from '../config/fighters';
import { CAST, MOVE_DATA, PROJ, castFar, missed, moveLength, type MoveData } from './moves';
import { LAID, tuck } from './duel';
import { OPENERS, PERSONAS, handsFor, type Hands, type Opener, type Persona } from './persona';
import { BLAST, GRAB, HAZARD } from './props';
import { guess, halfWidth, idOf, look, newEyes, type Eyes, type Picture, type Rival } from './senses';
import { MAX_METER, STAGE_HALF, type CpuInput, type CpuMemory, type DuelState, type FighterInput, type FighterState, type FighterStateName, type MoveSlot } from './types';

const B_LIGHT = 1, B_HEAVY = 2, B_SPECIAL = 4, B_BLOCK = 8;
/** What to do after the strike under way (0 = not decided). */
const GO_STOP = 1, GO_LIGHT = 2, GO_HEAVY = 3, GO_ENDER = 4, GO_CROWN = 5, GO_JUMP = 6, GO_DASH = 7;
/** Beats: moving about, going in, getting out, catching breath. */
const SPACE = 0, ATTACK = 1, OUT = 2, REST = 3;
/** Openers have the number of their place in OPENERS; these come after them. */
const OP_FETCH = 100, OP_KICK = 101, OP_TAUNT = 102;
/** Answers to a threat. */
const IGNORE = 1, BLOCK = 2, PARRY = 3, DODGE = 4, HIT = 5, HOP = 6, BACK = 7, LOCK = 8, ANSWER = 9, STAND = 10;
/** Kinds of opening a rival can fall into the habit of. */
const H_LIGHT = 1, H_LOW = 2, H_HEAVY = 3, H_BREAK = 4, H_AIR = 5, H_THROW = 6, H_RUSH = 7, H_SHOT = 8, H_POWER = 9;

const FREE: FighterStateName[] = ['idle', 'walk', 'crouch', 'block', 'crouchBlock', 'dash'];
const HELD: FighterStateName[] = ['hit', 'launched', 'wallBounce', 'pulled'];
const FLOORED: FighterStateName[] = ['down', 'getup'];
const GUARDS: FighterStateName[] = ['block', 'crouchBlock'];
const isThrow = (s: MoveSlot | null) => s === 'throw' || s === 'backThrow';
const sgn = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);

const numbers = (seed: number) => ({
  rng: (seed >>> 0) || 1,
  /** Buttons pressed last tick: they must be let go before they can be pressed again. */
  held: 0,
  /** This moment's reaction delay, and ticks until attention shifts. */
  delay: 0, attend: 0,
  /** The beat, ticks left of it, and what came before. */
  beat: SPACE, beatT: 0,
  /** Moving about: the distance wanted, ticks until it changes its mind, and whether it has got there. */
  want: 0, wantT: 0, there: 0,
  /** Going in: which way, ticks spent on it, the misjudged distance, the last two ways, and how it opens the next one (0 = free choice). */
  op: 0, opT: 0, err: 0, op1: -1, op2: -1, next: -1,
  /** Dash and dodge macros. */
  dashDir: 0, dashT: 0, dodgeT: 0, dodgeDir: 0,
  /** Its own strike: a mark of which, the tick it began, what follows, whether it has thought about it, and what became of it (0 missed, 1 guarded, 2 hit). */
  mine: 0, mineAt: 0, go: 0, thought: 0, touch: 0, fighting: 0,
  /** The rival's strike being watched: count, the last seen, and the answer chosen for it. */
  strikes: 0, seenMove: 0, seenT: 0, resp: 0, respTo: -1, low: 0, punished: -1,
  /** Shots, the sky, hazards: decided once for each. */
  shotTo: -1, shotResp: 0, sky: 0, skyDir: 0, haz: 0,
  /** Ticks to go on guarding, and ticks spent guarding lately. */
  hold: 0, long: 0,
  /** Rival in the air: answer chosen (0 = none, 1 = hit them out of it, 2 = guard). */
  aa: 0,
  /** Rival open: 0 = not noticed, 1 = go for it, 2 = let it pass. */
  open: 0,
  /** Throw to escape, combo to break out of. */
  esc: 0, burst: 0, brace: 0,
  /** What the rival opened with the last three times, the distance they did it from, and how much they guard (0…1). */
  h1: 0, h2: 0, h3: 0, hDist: 0, turtle: 0,
  /** Ticks the meter has been full, and how long it means to wait. */
  full: 0, patience: 0,
  mash: 0, fast: 0,
  /** In the air: 1 = here to shoot, 2 = just moving, 0 = to come down on them. */
  fly: 0, airDone: 0,
  /** Ticks something has been in its hands, and the finale's pause. */
  carry: 0, pause: 0,
});
type Mind = ReturnType<typeof numbers> & { eyes: Eyes };

/** Fresh scratch space for one computer fighter. */
export function newCpuMemory(seed: number): CpuMemory {
  return { ...numbers(seed), eyes: newEyes() } as unknown as CpuMemory;
}

function rnd(m: { rng: number }): number {
  const a = (m.rng + 0x6d2b79f5) >>> 0;
  m.rng = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const cache = new Map<number, Hands>();
function hands(skill: number): Hands {
  let h = cache.get(skill);
  if (!h) cache.set(skill, h = handsFor(skill));
  return h;
}

/** How far away a rival can stand and still be hit by a strike, counting how far it carries its owner first. */
function reachOf(m: MoveData, rivalHalf: number): number {
  let d = m.box.reach + rivalHalf;
  if (m.drive) d += m.drive.vx * Math.max(0, Math.min(m.drive.to, m.def.startup + m.def.active / 2) - m.drive.from) / 60;
  return d;
}

export const cpuInput: CpuInput = (state, me, skillIn, memory) => {
  const m = memory as unknown as Mind;
  if (!m.eyes) Object.assign(m, numbers(m.rng ?? 1), { eyes: newEyes() });
  const out: FighterInput = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false };
  const h = hands(Math.max(0, Math.min(1, skillIn)));
  if (--m.attend <= 0) { m.attend = 25 + Math.floor(rnd(m) * 45); m.delay = h.delay + (rnd(m) + rnd(m) - 1) * h.spread; }
  const seen = look(m.eyes, state, me, m.delay);
  if (seen) new Turn(state, me, m, h, seen, out).act();
  m.held = (out.light ? B_LIGHT : 0) | (out.heavy ? B_HEAVY : 0) | (out.special ? B_SPECIAL : 0) | (out.block ? B_BLOCK : 0);
  return out;
};

/** One tick of thinking. */
class Turn {
  private f: FighterState;
  private who: Persona;
  private moves: Record<MoveSlot, MoveData>;
  private theirs: Record<MoveSlot, MoveData>;
  /** The rival now, as far as can be told. */
  private r!: Rival;
  private dist = 0;
  private toward: 1 | -1 = 1;
  /** Half the rival's width; how close both stand chest to chest. */
  private half: number;
  private touching: number;

  constructor(private state: DuelState, private me: 0 | 1, private m: Mind, private h: Hands, private p: Picture, private out: FighterInput) {
    const f = this.f = state.fighters[me], r = state.fighters[1 - me];
    this.who = PERSONAS[idOf(f)];
    this.moves = MOVE_DATA[idOf(f)];
    this.theirs = MOVE_DATA[idOf(r)];
    this.half = halfWidth(r);
    this.touching = halfWidth(f) + this.half;
    this.r = guess(p, state.tick, f, idOf(r));
    this.dist = Math.abs(this.r.x - f.x);
    this.toward = (sgn(this.r.x - f.x) || f.facing) as 1 | -1;
  }

  private rnd() { return rnd(this.m); }
  private chance(p: number) { return rnd(this.m) < p; }
  private between(a: number, b: number) { return a + (b - a) * rnd(this.m); }

  /** A button held last tick has to be released first; it goes next tick. False if it could not be pressed. */
  private press(b: number): boolean {
    if (this.m.held & b) return false;
    if (b & B_LIGHT) this.out.light = true;
    if (b & B_HEAVY) this.out.heavy = true;
    if (b & B_SPECIAL) this.out.special = true;
    return true;
  }
  private walk(dir: number) { if (!this.unsafe(this.f.x + dir * 0.35)) this.out.x = sgn(dir) as -1 | 0 | 1; }
  private dash(dir: number) { this.m.dashDir = sgn(dir); this.m.dashT = 4; this.macro(); }
  private dodge(dir: number) { this.m.dodgeDir = sgn(dir); this.m.dodgeT = 3; this.macro(); }
  /** Two taps take a few ticks: neutral, tap, neutral, tap. */
  private macro(): boolean {
    const { m, out } = this;
    if (m.dashT > 0) { if (m.dashT % 2) out.x = m.dashDir as -1 | 0 | 1; m.dashT--; return true; }
    if (m.dodgeT > 0) { out.down = m.dodgeT !== 2; out.x = (out.down ? m.dodgeDir : 0) as -1 | 0 | 1; m.dodgeT--; return true; }
    return false;
  }
  private beat(b: number, ticks: number) { this.m.beat = b; this.m.beatT = Math.round(ticks); this.m.wantT = 0; }

  /** Is the rival's back to the edge; is its own? */
  private get pinned() { return Math.abs(this.r.x) > 6.9 && sgn(this.r.x) === this.toward; }
  private get cornered() { return Math.abs(this.f.x) > 7.4 && sgn(this.f.x) === -this.toward; }
  /** Is the hazard at the end of the stage on this side (-1 left, 1 right) ready to go off? Its lamp says so. */
  private live(side: number) { return (side < 0 ? this.p.end0 : this.p.end1) <= 0; }
  /** A rival a good blow away from a hazard that is ready; and its own back that near to one. */
  private get driven() { return STAGE_HALF - this.r.x * this.toward < 4.2 && this.live(this.toward); }
  private get exposed() { return STAGE_HALF + this.f.x * this.toward < 2.6 && this.live(-this.toward); }
  /** 0…1: behind with little time or little health left; time to gamble. */
  private get desperate() {
    const mine = this.f.health / this.f.maxHealth, behind = this.p.health - mine;
    if (behind <= 0.04) return 0;
    return Math.min(1, (this.state.timer < 1500 ? 0.7 : 0) + (mine < 0.3 ? 0.5 : 0) + behind * 0.5);
  }
  /** What the rival has opened with three times running (0 = nothing in particular). */
  private get habit() { const { m } = this; return m.h1 && m.h1 === m.h2 && m.h2 === m.h3 ? m.h1 : 0; }
  /** Has the rival just thrown everything into a big swing, with nothing to follow for a moment? */
  private get spent() {
    const { r } = this;
    if (r.state !== 'attack' || !r.move || r.move === 'light' || r.move === 'light2' || r.move === 'forwardLight' || r.move === 'crouchLight') return false;
    return r.t >= missed(this.theirs[r.move]).idle;
  }
  private get ready1() { return this.f.recharge[0] <= 0; }
  private get ready2() { return this.f.recharge[1] <= 0; }

  // ------------------------------------------------------------------ the order of things

  act() {
    const { state, f, m, me } = this;
    if (state.phase === 'finale' && state.roundWinner === me) { this.finish(); return; }
    if (state.phase !== 'fight') {
      // Between rounds: start the next one at ease. Habits are remembered.
      m.dashT = m.dodgeT = m.hold = m.long = m.sky = m.haz = m.open = m.aa = m.mine = m.go = m.carry = m.fighting = m.burst = 0;
      m.respTo = m.shotTo = m.punished = m.next = -1;
      m.beat = SPACE;
      m.beatT = Math.round(this.between(8, 50) * this.h.pause);
      m.wantT = 0;
      return;
    }
    this.learn();
    if (f.state === 'clash') { this.mash(); return; }
    m.mash = m.fast = 0;
    if (HELD.includes(f.state)) { this.reel(); return; }
    m.burst = m.brace = 0;
    if (f.state === 'thrown') { this.escape(); return; }
    m.esc = 0;
    if (f.meter >= MAX_METER) m.full++; else { m.full = 0; m.patience = 0; }
    if (this.macro()) return;
    if (f.state === 'jump' || f.state === 'hover' || (f.state === 'attack' && f.y > 0)) { this.air(); return; }
    m.fly = m.airDone = 0;
    if (f.state === 'attack') { this.follow(); return; }
    if (m.fighting) this.settle();
    if (GUARDS.includes(f.state) || m.hold > 0) m.long++; else m.long = Math.max(0, m.long - 0.5);
    if (!FREE.includes(f.state) || f.y > 0) { if (f.state === 'parry' || f.state === 'stagger') this.wake(); return; }
    if (this.sky() || this.floor() || this.breakOut() || this.baited() || this.snared() || this.answer()) return;
    if (m.hold > 0 && this.spent && f.holding < 0 && this.seize()) { m.hold = 0; return; }
    if (m.hold > 0 && f.holding < 0) { m.hold--; this.guard(m.low === 1); return; }
    if (f.holding >= 0) { this.hurl(); return; }
    m.carry = 0;
    if (this.seize() || this.crown()) return;
    this.play();
  }

  /** The fight is won: walk over, let it sink in, and end it. */
  private finish() {
    const { m, f, state } = this;
    const r = state.fighters[1 - this.me], d = Math.abs(r.x - f.x);
    if (state.phaseTicks < 2) { m.pause = 12 + Math.floor(this.rnd() * 30); return; }
    if (d > this.moves.finisher.def.reach - 0.3) this.out.x = r.x > f.x ? 1 : -1;
    else if (m.pause > 0) m.pause--;
    else if (f.state === 'idle' || f.state === 'walk') this.press(B_HEAVY);
  }

  // ------------------------------------------------------------------ watching the rival

  /** Notice new strikes, remember what the rival opens with and how much they hide behind a guard. */
  private learn() {
    const { m, p } = this;
    const code = p.move ? p.move.length * 1000 + p.move.charCodeAt(p.move.length - 1) + (p.move.charCodeAt(0) << 4) : 0;
    if (p.move && (code !== m.seenMove || p.t < m.seenT)) {
      m.strikes++;
      const from = Math.abs(p.x - p.myX), k = kindOf(p.move, this.theirs[p.move]);
      if (k && !p.combo && p.move !== 'light2' && p.move !== 'light3' && p.move !== 'heavy2') { m.h3 = m.h2; m.h2 = m.h1; m.h1 = k; m.hDist = from; }
      if (isThrow(p.move)) m.esc = 0;
    }
    m.seenMove = code;
    m.seenT = p.t;
    if (Math.abs(p.x - p.myX) < 3) m.turtle += ((GUARDS.includes(p.state) ? 1 : 0) - m.turtle) * 0.012;
  }

  /** What the rival's strike under way will do, if it can still reach: ticks until it lands. */
  private incoming(): { d: MoveData; slot: MoveSlot; eta: number } | null {
    const { r } = this;
    if (r.state !== 'attack' || !r.move) return null;
    const d = this.theirs[r.move], S = d.def.startup, A = d.def.active;
    if (!d.hits.length || r.t >= S + A) return null;
    let reach = d.box.reach + halfWidth(this.f) + 0.45;
    if (d.drive) reach += d.drive.vx * Math.max(0, d.drive.to - Math.max(d.drive.from, r.t)) / 60;
    if (d.answer && r.t < d.answer.at) return null; // (nothing comes of it unless it is struck)
    if (d.teleport !== undefined || d.impulses?.some((i) => i.at > 1) || d.leap) reach += 4;
    return this.dist < reach ? { d, slot: r.move, eta: S - r.t } : null;
  }

  private guard(low: boolean) { this.out.block = true; this.out.down = low; }

  /** The rival stands there waiting to be hit. Those who know better do not oblige: they stay off, or take hold of them. */
  private baited(): boolean {
    const { m, r, f } = this, a = r.state === 'attack' && r.move ? this.theirs[r.move].answer : undefined;
    if (!a || r.t >= a.end || f.holding >= 0) return false;
    if (m.respTo !== m.strikes) { m.respTo = m.strikes; m.resp = this.chance(this.h.adapt * 0.8) ? STAND : IGNORE; }
    if (m.resp !== STAND) return false;
    if (this.dist < this.touching + 0.4) { this.out.x = this.toward; this.press(B_HEAVY); }
    return true;
  }

  /** A chain is about to be thrown at it: no guard holds that. Over it, or out of its way. */
  private snared(): boolean {
    const { m, r, f, h } = this, d = r.state === 'attack' && r.move ? this.theirs[r.move] : undefined;
    if (!d?.chain || r.t >= d.def.startup + 1 || f.holding >= 0 || this.dist > this.touching + d.chain.reach + 0.8) return false;
    if (m.respTo !== m.strikes) { m.respTo = m.strikes; m.resp = !this.chance(h.heed * 0.75) ? BLOCK : this.chance(0.3 + 0.2 * this.who.agile) ? HOP : DODGE; }
    const eta = d.def.startup - r.t;
    if (m.resp === HOP) { if (eta <= 12) { m.resp = IGNORE; this.leap(this.chance(0.5) ? this.toward : -this.toward, 0); } return true; }
    if (m.resp === DODGE) { if (eta <= 9) { m.resp = IGNORE; this.dodge(-this.toward); } return true; }
    if (m.resp === BLOCK) { this.guard(false); return true; }
    return false;
  }

  /** Something is coming: decide once what to do about it, then do it when it is time. True = busy with that. */
  private answer(): boolean {
    const { m, h, f, r } = this;
    const habit = this.chance(h.adapt) ? this.habit : 0;
    const danger = this.incoming();
    if (danger && f.holding < 0) {
      const { d, slot, eta } = danger;
      if (m.respTo !== m.strikes) {
        m.respTo = m.strikes;
        m.resp = this.choose(d, slot, eta, habit);
        m.low = (d.def.level === 'low') !== this.chance(h.wrong) ? 1 : 0;
        if (d.def.level === 'mid') m.low = this.chance(0.3) ? 1 : 0;
      }
      switch (m.resp) {
        case BLOCK: this.guard(m.low === 1); m.hold = Math.max(m.hold, 9); return true;
        case PARRY:
          // Hands off Block until just before it lands.
          if (eta <= 4) { this.guard(false); m.hold = 7; m.resp = BLOCK; }
          return true;
        case DODGE: if (eta <= 9) { m.resp = IGNORE; this.dodge(this.dist < 1.5 || this.chance(0.5) ? this.toward : 0); } return true;
        case HOP: m.resp = IGNORE; this.leap(this.toward, 0); return true;
        case BACK: this.out.x = -this.toward as -1 | 1; return true;
        case LOCK:
          // One of its own, to land at the same moment: the two lock.
          if (eta <= this.moves.heavy.def.startup + 1) { m.resp = IGNORE; this.press(B_HEAVY); }
          return true;
        case ANSWER: {
          const a = this.moves.special1.answer!;
          if (eta < a.to - 1) { m.resp = IGNORE; this.press(B_SPECIAL); }
          return true;
        }
        case HIT:
          if (slot === 'forwardHeavy') { m.resp = IGNORE; return this.press(B_LIGHT); }
          if (eta <= this.moves.heavy.def.startup + 2) { m.resp = IGNORE; return this.press(B_HEAVY); }
          return true;
      }
    } else if (m.respTo === m.strikes && m.resp === BLOCK && r.state === 'attack' && r.move && !danger && r.t < this.theirs[r.move].def.startup + this.theirs[r.move].def.active + 3) { this.guard(m.low === 1); return true; }
    if (this.shots(habit)) return true;
    return this.fromAbove(habit);
  }

  /** Pinned behind the guard while they keep swinging: slip out, get away or jab back rather than sit there. */
  private breakOut(): boolean {
    const { m, h, who, p, dist } = this;
    if (m.long < 26 || this.f.holding >= 0 || !GUARDS.includes(this.f.state) || this.f.vx * this.toward < -0.8) return false;
    m.long = this.between(4, 16);
    if (dist > 2.2 || p.state !== 'attack' || !this.chance(h.punish)) return false;
    m.hold = 0;
    const k = this.rnd() * (1 + who.agile);
    if (k < 0.55) return this.press(this.chance(who.trade) ? B_HEAVY : B_LIGHT);
    if (k < 0.55 + 0.6 * who.agile || this.cornered) this.dodge(this.toward); else this.dash(-this.toward);
    return true;
  }

  private choose(d: MoveData, slot: MoveSlot, eta: number, habit: number): number {
    const { h, who, m } = this;
    if (isThrow(slot)) return IGNORE;
    if (!this.chance(habit ? Math.max(h.heed, h.adapt) : h.heed)) return IGNORE;
    const known = habit && habit === kindOf(slot, d) ? 1.8 : 1;
    const jab = this.moves.light, wait = this.moves.special1.answer;
    if (wait && this.ready1 && !d.guardBreak && slot !== 'crownArt' && eta > wait.from && this.chance((who.answer ?? 0) * known)) return ANSWER;
    if (d.guardBreak) {
      // No guard holds this. Beat it to the punch, slip it, or be elsewhere.
      if (this.chance(h.wrong)) return BLOCK;
      if (eta > 3 && this.chance(h.parry * known * 1.4)) return PARRY;
      if (eta >= this.moves.heavy.def.startup - 1 && this.dist < reachOf(this.moves.heavy, this.half) && this.chance(0.25 + who.trade)) return LOCK;
      if (eta > jab.def.startup + 1 && this.dist < reachOf(jab, this.half) - 0.05 && this.chance(0.6)) return HIT;
      return eta > 4 ? (this.chance(0.75) ? DODGE : BACK) : BACK;
    }
    if (eta >= 2 && slot !== 'crownArt' && this.chance(h.parry * known)) return PARRY;
    if (eta >= 4 && this.chance(h.dodge * who.agile * known)) return DODGE;
    const mine = this.moves.heavy;
    if (slot !== 'crownArt' && !m.hold && eta >= mine.def.startup - (mine.armor ? 9 : 3) && this.dist < reachOf(mine, this.half) && this.chance(who.trade)) return HIT;
    // Raised in the last moment a guard turns the blow aside. That is for those who mean it: most late hands just come too late.
    if (eta >= 0 && eta <= 5 && !GUARDS.includes(this.f.state) && !this.chance(0.2 + 1.6 * h.parry)) return IGNORE;
    return this.chance(0.35 + 0.65 * who.guard) ? BLOCK : IGNORE;
  }

  /** Shots along the floor and things flying about. */
  private shots(habit: number): boolean {
    const { p, f, m, h, who, r } = this;
    let eta = 99, x = 0, single = true, id = 0, beam = false, tether = false, vx = 0, low = false, sham = false;
    const late = r.lag;
    // About to leave the hand: the wind-up gives it away.
    if (r.state === 'attack' && r.move) {
      const d = this.theirs[r.move], k = d.def.projectile, S = d.def.startup;
      const cast = d.cast && r.t < S + CAST.ticks / 2 && this.dist < CAST.most + 0.6;
      if (cast) {
        // The storm hammer leaves his hand: it is there in a few ticks (out by 4u(1-u), so soonest up close).
        const far = castFar(this.dist), u = (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, (this.dist - halfWidth(f)) / far)))) / 2;
        eta = Math.max(0, S + u * CAST.ticks - r.t); id = 1000 + m.strikes; x = r.x; vx = this.toward * -1;
      } else if (k && !['boulder', 'bolt', 'storm', 'rocket', 'swarm'].includes(k) && r.t < S + (k === 'beam' ? d.def.active : 2) && this.dist < d.def.reach + 8 && (k !== 'spike' || this.dist < 9)) {
        const flight = k === 'beam' ? this.dist / 54 : k === 'spike' ? this.dist * 3.7 : this.dist / (Math.abs(PROJ[k].vx) / 60);
        eta = Math.max(0, S - r.t) + flight; id = 1000 + m.strikes; beam = k === 'beam' || k === 'spike'; tether = k === 'tether' || k === 'hook'; single = PROJ[k].hits === 1 && !beam; x = r.x; vx = this.toward * -1;
        low = k === 'spike' && d.def.level === 'low'; sham = !!d.feint;
        if (tether && this.dist > 6.8) return false;
      }
    }
    for (const q of p.shots) {
      if (q.owner === this.me || ['boulder', 'bolt', 'storm', 'beam', 'spike'].includes(q.kind)) continue;
      const d = PROJ[q.kind];
      if (q.kind === 'rocket') { const T = (13 + Math.sqrt(169 + 60)) / 30 * 60 - q.ticks - late; const at = q.x + q.vx * T / 60; if (T < 16 && Math.abs(at - f.x) < 1.2) { eta = Math.min(eta, T); id = 5; beam = true; } continue; }
      const now = q.x + q.vx * late / 60, gap = (f.x - now) * sgn(q.vx || 1);
      if (gap < -0.6) continue;
      const t = Math.max(0, gap - halfWidth(f) - d.w) / (Math.abs(q.vx) / 60 + 0.001);
      if (t < eta) { eta = t; id = 2000 + (p.tick - q.ticks) % 5000; single = d.hits === 1; tether = q.kind === 'tether' || q.kind === 'hook'; x = now; vx = q.vx; beam = q.kind === 'hive'; }
    }
    for (const q of p.props) {
      if (q.state !== 'flying' || q.owner === this.me) continue;
      const now = q.x + q.vx * late / 60, gap = (f.x - now) * sgn(q.vx || 1);
      if (gap < -0.4) continue;
      const t = Math.max(0, gap - 0.8) / (Math.abs(q.vx) / 60 + 0.001);
      if (t < eta && t < 60) { eta = t; id = 8000 + (p.tick - q.ticks) % 5000; single = q.kind === 'throwable'; beam = false; tether = false; x = now; vx = q.vx; }
    }
    if (eta >= 34 || !id) return false;
    if (m.shotTo !== id) {
      m.shotTo = id;
      const known = habit === H_SHOT ? 1.8 : 1;
      m.shotResp = !this.chance(h.heed) || (sham && this.chance(h.adapt * 0.6)) ? IGNORE
        : single && this.chance(h.parry * known) ? PARRY
        : !beam && this.chance(h.dodge * 1.3 * who.agile * known) ? DODGE
        : !beam && f.holding < 0 && this.chance((tether ? 0.35 : 0.16) * who.agile * known * (0.4 + h.adapt)) ? HOP
        : low && f.holding < 0 && this.chance(0.35 * who.agile * known) ? HOP : BLOCK;
      if (low) m.low = this.chance(h.wrong) ? 0 : 1;
    }
    switch (m.shotResp) {
      case BLOCK: if (eta < 14) { this.guard(low && m.low === 1); m.hold = Math.max(m.hold, beam ? 12 : 4); return true; } return false;
      case PARRY: if (eta < 13) { if (eta <= 4) { this.guard(false); m.hold = 6; m.shotResp = IGNORE; } return true; } return false;
      case DODGE: if (eta <= 8) { m.shotResp = IGNORE; this.dodge(x === f.x ? 0 : -sgn(vx || -this.toward)); return true; } return false;
      case HOP: if (eta <= 15) { m.shotResp = IGNORE; if (eta > 5) { this.leap(this.toward, 0); return true; } this.guard(false); return true; } return false;
    }
    return false;
  }

  /** A rival coming down out of a jump. */
  private fromAbove(habit: number): boolean {
    const { r, f, m, h, p, who } = this;
    if (!((p.state === 'jump' || p.state === 'hover' || (p.state === 'attack' && p.y > 0.3)) && r.y > 0)) { m.aa = 0; return false; }
    const land = r.vy > -99 ? (r.vy + Math.sqrt(r.vy * r.vy + 92 * r.y)) / 46 : 0;
    const at = r.x + r.vx * land;
    if (Math.abs(at - f.x) > 1.9 && this.dist > 1.7) return false;
    if (!m.aa) m.aa = this.chance(habit === H_AIR ? Math.max(h.antiAir, h.adapt) : h.antiAir) && f.holding < 0 ? 1 : this.chance(h.heed) ? 2 : 3;
    if (m.aa === 1) {
      let slot: MoveSlot = who.antiAir;
      if (slot === 'special2' && !this.ready2) slot = 'heavy';
      const d = this.moves[slot], t = (d.def.startup + 1) / 60;
      const x = Math.abs(r.x + r.vx * t - f.x), y = r.y + r.vy * t - 23 * t * t;
      if (x < d.box.reach + this.half - 0.05 && y + tuck(y) < d.box.hi - 0.1 && y > -0.3) {
        m.aa = 3;
        if (slot === 'crouchHeavy') this.out.down = true;
        if (slot === 'special2') this.out.x = this.toward;
        return this.press(slot === 'special2' ? B_SPECIAL : B_HEAVY);
      }
      if (land < 0.09) { m.aa = 2; }
      return true;
    }
    if (m.aa === 2 && land < 0.45) { this.guard(false); m.hold = Math.max(m.hold, 6); m.low = 0; return true; }
    return false;
  }

  // ------------------------------------------------------------------ the stage

  /** Would standing at `x` be asking for it: a hazard about to fire, or a mark? */
  private unsafe(x: number): boolean {
    const { p, m, f } = this;
    if (m.haz === 2) return false;
    return p.props.some((q) => q.kind === 'hazard' && (q.state === 'warning' ? q.ticks + this.r.lag > 8 : q.state === 'active' && q.ticks + this.r.lag < HAZARD.active)
      && Math.abs(q.x - x) < HAZARD.reach + halfWidth(f) + 0.1 && Math.abs(q.x - f.x) >= Math.abs(q.x - x));
  }

  /** The floor is about to erupt: walk off it; too late, guard. */
  private floor(): boolean {
    const { p, m, h, f } = this, late = this.r.lag;
    const vent = p.props.find((q) => q.kind === 'hazard' && (q.state === 'warning' || (q.state === 'active' && q.ticks + late < HAZARD.active)) && Math.abs(q.x - f.x) < HAZARD.reach + halfWidth(f) + 0.15);
    if (!vent) { if (!p.props.some((q) => q.kind === 'hazard' && q.state !== 'idle')) m.haz = 0; return false; }
    if (!m.haz) m.haz = this.chance(h.hazard) ? 1 : 2;
    if (m.haz === 2) return false;
    const left = vent.state === 'active' ? 0 : HAZARD.warning - vent.ticks - late;
    if (left < 7) { this.guard(false); return true; }
    // There is time: go on with a strike that lands first, otherwise leave by the nearer side that is not blocked.
    if (left > 34 && this.dist < 1.5) return false;
    let dir = f.x === vent.x ? -this.toward : sgn(f.x - vent.x);
    if (dir === this.toward && this.dist < this.touching + 0.5) dir = -dir;
    if (Math.abs(f.x + dir) > STAGE_HALF) dir = -dir;
    this.out.x = dir as -1 | 1;
    return true;
  }

  /** Something is falling from the sky: step out from under it, or guard standing. */
  private sky(): boolean {
    const { p, m, h, f } = this, late = this.r.lag;
    let x = 0, left = 99;
    for (const q of p.shots) {
      if (q.owner === this.me) continue;
      let t = 99;
      if (q.kind === 'bolt') t = (q.size > 0.02 ? q.ticks / q.size : 40) - q.ticks - late;
      else if (q.kind === 'boulder') t = (q.vy + Math.sqrt(Math.max(0, q.vy * q.vy + 60 * Math.max(0, q.y - 1.6)))) / 30 * 60 - late;
      else continue;
      if (t < -4 || Math.abs(q.x - f.x) > 1.35 || t >= left) continue;
      x = q.x; left = t;
    }
    if (left === 99) { m.sky = 0; return false; }
    if (!m.sky) {
      m.sky = this.chance(h.heed) ? 1 : 2;
      const away = f.x >= x ? 1 : -1;
      m.skyDir = Math.abs(x + away * 1.4) > STAGE_HALF ? -away : away;
    }
    if (m.sky === 2) return false;
    if (left < 9) this.guard(false); else this.out.x = m.skyDir as -1 | 1;
    return true;
  }

  /** Something heavy in the hands: throw it, straight or over a guard. */
  private hurl() {
    const { m, f, r, dist } = this;
    m.carry++;
    if (FLOORED.includes(r.state) || r.state === 'dodge') { if (dist < 2.5) this.walk(-this.toward); return; }
    if (m.carry > 10 + 22 * this.h.pause && dist < 7.5 || m.carry > 110) {
      const lob = dist > 2.4 && (GUARDS.includes(this.p.state) || this.chance(0.4));
      if (this.press(lob ? B_HEAVY : B_LIGHT)) this.beat(SPACE, this.pause() * 0.6);
    } else if (dist > 4.5) this.walk(this.toward);
    else if (dist < 2 && Math.abs(f.x) < 8) this.walk(-this.toward);
  }

  // ------------------------------------------------------------------ being hit

  private mash() {
    const { m } = this;
    if (this.p.state !== 'clash') return;
    if (!m.fast) m.fast = this.h.mash * this.between(0.78, 1.22) / 60;
    m.mash += m.fast;
    if (m.mash >= 1) { m.mash -= 1; this.press(m.held & B_LIGHT ? B_HEAVY : B_LIGHT); }
  }

  /** In the middle of a beating: hold a guard for when it ends, or burst out if it is going to hurt. */
  private reel() {
    const { m, f, p, h } = this;
    if (!m.brace) m.brace = this.chance(0.25 + 0.6 * h.heed) ? 1 : 2;
    const health = f.health / f.maxHealth;
    if (p.combo >= 3 && f.meter >= 50 && m.burst !== p.combo) {
      m.burst = p.combo;
      const worth = p.combo >= 5 ? 0.3 : (health < 0.5 ? 0.7 : 0.25) + (p.meter >= MAX_METER ? 0.4 : 0);
      if (this.chance(h.burst * worth) && !(m.held & B_SPECIAL)) { this.out.block = this.out.special = true; return; }
    }
    if (m.brace === 1 && f.state === 'hit') { this.out.block = true; this.out.down = m.low === 1; m.hold = 10; }
    m.beat = SPACE;
    m.beatT = Math.max(m.beatT, 6);
    m.mine = m.go = m.fighting = 0;
  }

  /** Grabbed: break it, if the grab was seen coming in time. */
  private escape() {
    const { m, p } = this;
    m.mine = m.go = m.fighting = 0;
    if (!isThrow(p.move)) return;
    if (!m.esc) m.esc = this.chance(this.habit === H_THROW ? Math.max(this.h.escape, this.h.adapt) : this.h.escape) ? 1 : 2;
    if (m.esc === 1 && this.press(B_HEAVY)) m.esc = 2;
  }

  /** Just parried something, or just off balance: what the hands do the moment they can. */
  private wake() {
    if (this.f.state === 'parry') { if (this.p.state === 'stagger' && this.dist < reachOf(this.moves.light, this.half)) this.press(B_LIGHT); }
    else if (this.chance(this.h.heed)) this.guard(false);
  }

  // ------------------------------------------------------------------ in the air

  private leap(dir: number, fly: number) { this.out.up = true; this.out.x = sgn(dir) as -1 | 0 | 1; this.m.fly = fly; this.m.airDone = 0; }

  private air() {
    const { f, m, h, p, r, dist, moves } = this;
    if (f.state === 'attack') {
      // An air string: a second light, then the heavy that slams them down.
      if (f.move === 'airLight' && p.myMove === 'airLight' && HELD.includes(p.state) && !this.m.airDone) {
        this.press(p.myCombo < 4 && this.chance(0.55) && p.myT < 9 ? B_LIGHT : B_HEAVY);
      }
      return;
    }
    if (p.state === 'launched' || p.state === 'wallBounce') {
      const gap = r.y - f.y;
      if (dist < 2 && gap < moves.airLight.box.hi - LAID.low && gap > -1.2 && dist < moves.airLight.box.reach + this.half + 0.1) this.press(B_LIGHT);
      return;
    }
    if (m.fly === 1 && moves.special1.air) {
      // Up here to shoot: hang if she can, and fire when the line meets them.
      const flies = !!FIGHTERS[f.fighter].flies;
      if (flies) this.out.up = true;
      if (!this.ready1) { if (f.state === 'hover' && this.chance(0.05)) m.fly = 2; if (f.state === 'hover') this.out.x = -this.toward as -1 | 1; return; }
      const lands = flies ? (f.y + 0.75) * 1.73 : f.y * 1.43 + 0.9;
      if (f.vy < 3 && Math.abs(dist - lands) < 0.55 + h.misjudge * 2 && this.press(B_SPECIAL)) { if (this.chance(0.5)) m.fly = 2; }
      else if (f.state === 'hover') this.out.x = (dist > lands ? this.toward : -this.toward) as -1 | 1;
      return;
    }
    if (m.fly === 2 || m.airDone) return;
    const below = f.y - r.y;
    if (f.vy < 1 && dist < moves.airHeavy.box.reach + this.half && below < 1.75 && below > -0.6 && !FLOORED.includes(r.state)) {
      m.airDone = 1;
      if (!this.chance(h.drop * 0.6)) this.press(this.chance(0.72) ? B_HEAVY : B_LIGHT);
    }
  }

  // ------------------------------------------------------------------ strings

  /** In the middle of its own strike: where to take it. */
  private follow() {
    const { f, m, h, p, moves, who, dist, state } = this;
    const slot = f.move!, d = moves[slot], S = d.def.startup;
    const mark = 1 + slot.length * 100 + slot.charCodeAt(slot.length - 1);
    if (m.mine !== mark || f.stateTicks < 1) { m.mine = mark; m.mineAt = state.tick - f.stateTicks; m.go = m.thought = 0; m.touch = 0; m.fighting = 1; }
    if (slot === 'crownArt' || isThrow(slot)) return;
    if (d.feint) { this.fooled(d.feint.from); return; }
    // The picture has to be from after the blow for it to say anything about it.
    if (!m.go && p.tick >= m.mineAt + S + 1) {
      const hit = p.myCombo > 0 && HELD.includes(p.state), guarded = GUARDS.includes(p.state) && dist < d.box.reach + 0.9;
      if (hit || guarded) { m.touch = hit ? 2 : 1; m.go = hit ? this.onHit(slot, d) : this.onGuard(slot); }
    }
    if (!m.go && !m.thought && f.stateTicks >= 2) {
      // By habit, before knowing whether it landed.
      m.thought = 1;
      if (this.chance(h.blind)) {
        if (slot === 'light' || slot === 'forwardLight' || slot === 'light2') m.go = this.chance(0.75) ? GO_LIGHT : slot === 'light2' ? GO_STOP : GO_HEAVY;
        else if (slot === 'heavy') m.go = this.chance(0.6) ? GO_HEAVY : 0;
        else if (slot === 'crouchLight') m.go = this.chance(0.4) ? GO_HEAVY : 0;
      }
    }
    switch (m.go) {
      case GO_LIGHT: this.press(B_LIGHT); break;
      case GO_HEAVY: this.out.down = slot === 'crouchLight'; this.press(B_HEAVY); break;
      case GO_ENDER: if (who.ender === 'special2') this.out.x = this.toward; this.press(B_SPECIAL); break;
      case GO_CROWN: this.out.down = true; this.press(B_SPECIAL); break;
      case GO_JUMP: this.out.up = true; break;
      case GO_DASH: m.go = GO_STOP; this.dash(this.toward); break;
    }
  }

  /** Its own feint is under way, and the rival is guarding against nothing: go in with what that does not stop. */
  private fooled(from: number) {
    const { f, m, p, dist } = this;
    if (f.stateTicks < from - 1 || m.thought) return;
    m.thought = 1;
    if (this.chance(0.15)) return; // takes the bow
    const guarding = GUARDS.includes(p.state);
    this.begin(OPENERS.indexOf(guarding || this.chance(0.35) ? 'throw' : dist > 2 ? 'rush' : 'jabs'));
    if (dist > this.touching + 0.5) this.dash(this.toward); else { if (OPENERS[m.op] === 'throw') this.out.x = this.toward; this.press(OPENERS[m.op] === 'throw' ? B_HEAVY : B_LIGHT); }
  }

  private onHit(slot: MoveSlot, d: MoveData): number {
    const { f, h, who, r, dist, moves } = this, k = this.rnd();
    if (this.chance(h.drop)) return GO_STOP;
    const ender = (who.ender === 'special2' ? this.ready2 : this.ready1) && !(who.enderAirOnly && r.y <= 0) && this.chance(0.35 + h.finish);
    if (f.meter >= MAX_METER && d.cancel & 4 && this.chance(h.finish) && (this.crownLands(d) || !this.chance(0.3 + 0.7 * h.crownSense))) return GO_CROWN;
    if (d.launch && slot !== 'special2' && slot !== 'special1') return this.chance(h.finish * 0.85) ? GO_JUMP : ender ? GO_ENDER : GO_STOP;
    switch (slot) {
      case 'light': case 'forwardLight': return k < 0.72 ? GO_LIGHT : k < 0.72 + 0.12 * h.finish * (1 + who.flit) ? GO_DASH : GO_HEAVY;
      case 'light2': return k < 0.62 ? GO_LIGHT : k < 0.7 ? GO_DASH : GO_HEAVY;
      case 'crouchLight': return GO_HEAVY;
      case 'heavy': return dist < moves.heavy2.box.reach + 1.3 && (k < 0.75 || !ender) ? GO_HEAVY : ender ? GO_ENDER : GO_STOP;
      case 'light3': case 'heavy2': case 'crouchHeavy': return ender ? GO_ENDER : GO_STOP;
    }
    return GO_STOP;
  }

  /** Would a Crown Art out of this strike reach them before they can guard or hit the floor? */
  private crownLands(d: MoveData): boolean {
    const { r, f, moves, who } = this, need = moves.crownArt.def.startup, shot = moves.crownArt.def.projectile;
    if (moves.crownArt.chain) return r.y <= 0 && !d.launch && !d.blow && !d.knockdown && !d.floorBounce && Math.abs(r.x - f.x) < who.crown; // a guard is no help against it
    if (shot === 'rocket' || shot === 'storm') return false; // those take their time: better from a distance
    const left = r.y > 0 ? (r.vy + Math.sqrt(r.vy * r.vy + 68 * r.y)) / 34 * 60 : (d.crumple ?? d.hitstun) - (f.stateTicks - d.def.startup);
    return left > need + 1 && Math.abs(r.x + r.vx * need / 60 - f.x) < who.crown;
  }

  /** Guarded: a strike more to keep them there, or stop short and do what a guard does not stop. */
  private onGuard(slot: MoveSlot): number {
    const { m, h } = this;
    if (this.chance(0.25 + 0.5 * m.turtle + 0.25 * h.adapt * m.turtle)) { m.next = this.chance(0.6) ? OPENERS.indexOf('throw') : OPENERS.indexOf('breaker'); return GO_STOP; }
    if (slot === 'light' || slot === 'forwardLight') return this.chance(0.5) ? GO_LIGHT : GO_STOP;
    if (slot === 'light2') return this.chance(0.25) ? GO_HEAVY : GO_STOP;
    return GO_STOP;
  }

  /** Its own attack is over: press on, get out, or stand there a moment. */
  private settle() {
    const { m, h, who } = this;
    m.fighting = m.mine = m.go = 0;
    if (h.rest > 0.5 && this.chance(0.4 + h.rest / 50)) { this.beat(REST, h.rest * this.between(0.6, 1.5)); return; }
    if (m.next >= 0 && m.touch === 1) { this.begin(m.next); return; }
    m.next = -1;
    const press = Math.min(1, who.press * (m.touch === 2 ? 1.15 : m.touch === 1 ? 0.8 : 0.55) * (h.pause > 1 ? 1 / h.pause : 1) + (this.pinned ? 0.2 : 0) + 0.3 * this.desperate);
    if (m.touch < 2 && this.chance(h.wary * 0.6 * who.guard)) { this.shield(this.between(8, 20)); this.beat(SPACE, this.pause() * 0.4); }
    else if (this.chance(press)) this.beat(SPACE, this.between(2, 12));
    else if (this.chance(who.flit) && !this.cornered) this.beat(OUT, 26);
    else this.beat(SPACE, this.pause());
  }

  // ------------------------------------------------------------------ chances

  /** Raise a guard for a while, at the height this rival usually needs. */
  private shield(ticks: number) {
    const { m, h } = this;
    m.hold = Math.round(ticks);
    const low = (m.h1 === H_LOW ? 1 : 0) + (m.h2 === H_LOW ? 1 : 0);
    m.low = this.chance(low ? 0.4 + 0.5 * h.adapt : 0.28) && m.h1 !== H_AIR ? 1 : 0;
  }

  /** The rival is open: reeling, off balance, showing off, or in the recovery of something that missed. */
  private seize(): boolean {
    const { p, r, m, h, moves, dist, f } = this;
    const inHand = (s: MoveSlot) => dist < reachOf(moves[s], this.half) - 0.05;
    let left = 0;
    if (p.state === 'stagger') left = (p.t > 26 ? 44 : 28) - r.t;
    else if (p.state === 'taunt' && r.state === 'taunt') left = 50 - r.t;
    else if (p.state === 'hit') left = 22 - r.t;
    else if (p.state === 'pulled') left = 30;
    else if (p.state === 'grab' && r.t < 14) left = 14 - r.t;
    else if ((p.state === 'launched' || p.state === 'wallBounce') && r.state === p.state) {
      if (!m.open) m.open = this.chance(h.finish) ? 1 : 2;
      if (m.open === 2 || r.y > 3.2) return false;
      const t = moves.heavy.def.startup / 60, y = r.y + r.vy * t - 17 * t * t, x = Math.abs(r.x + r.vx * t - f.x);
      if (y > 0.05 && y + LAID.low < moves.heavy.box.hi && x < moves.heavy.box.reach + this.half) { m.open = 2; return this.press(B_HEAVY); }
      if (p.state === 'wallBounce' || dist > 1.4) this.walk(this.toward);
      return r.vy > -14;
    } else if (r.state === 'attack' && r.move) {
      const d = this.theirs[r.move];
      if (r.t < missed(d).idle || p.y > 0.4 || HELD.includes(f.state)) return false;
      left = missed(d).end - r.t;
      if (m.punished === m.strikes) { if (m.open !== 1) return false; } else {
        m.punished = m.strikes;
        m.open = this.chance((this.habit ? Math.max(h.punish, h.adapt) : h.punish) * this.who.punish) ? 1 : 2;
      }
    } else { m.open = 0; return false; }
    if (m.open === 0) m.open = this.chance(p.state === 'taunt' || p.state === 'grab' ? h.punish : 1 - h.drop) ? 1 : 2;
    if (m.open === 2 || left < 3) return false;
    if (f.meter >= MAX_METER && f.state !== 'dash' && left > this.moves.crownArt.def.startup * (this.moves.crownArt.def.projectile ? 0.7 : 1) && dist < this.who.crown && this.chance(h.crownSense * 0.3)) { this.out.down = true; return this.press(B_SPECIAL); }
    if (left > moves.heavy.def.startup + 1 && inHand('heavy') && this.chance(0.55)) return this.press(B_HEAVY);
    if (left > moves.light.def.startup && inHand('light')) return this.press(B_LIGHT);
    if (left > moves.heavy.def.startup && inHand('heavy')) return this.press(B_HEAVY);
    if (left > moves.forwardLight.def.startup && inHand('forwardLight') && dist > reachOf(moves.light, this.half)) { this.out.x = this.toward; return this.press(B_LIGHT); }
    if (f.state === 'dash') { if (dist < reachOf(moves.dashAttack, this.half) + 0.2) this.press(B_LIGHT); return true; }
    if (left > 11 && dist > 1.9 && dist < 4.2) { this.dash(this.toward); return true; }
    if (left > 5 && dist < 4) { this.walk(this.toward); return true; }
    return false;
  }

  /** A full meter: wait for the moment, but not for ever. */
  private crown(): boolean {
    const { m, h, who, f, p, r, dist } = this;
    if (m.full < 20 || dist > who.crown || r.y > 0 || FLOORED.includes(r.state) || HELD.includes(p.state) || (idOf(f) === 'helia' && dist < 1.2)) return false;
    if (!m.patience) m.patience = Math.round((60 + 300 * h.crownSense) * this.between(0.5, 1.5) * (1.5 - who.crownRaw));
    const guarding = GUARDS.includes(p.state) || p.state === 'dodge';
    // The chain is for whoever stands still for it, behind a guard best of all.
    if (this.moves.crownArt.chain) {
      if (m.full < m.patience * 0.3 || (!guarding && p.state !== 'attack' && this.chance(0.85))) return false;
      this.out.down = true;
      return this.press(B_SPECIAL);
    }
    // The recovery of a big swing is the moment; so is a rival caught mid-stride once patience has run out.
    if (guarding && this.chance(h.crownSense)) return false;
    if (m.full < m.patience * (1 - 0.7 * this.desperate)) return false;
    if (p.state !== 'attack' && p.state !== 'walk' && this.chance(0.9 * h.crownSense)) return false;
    this.out.down = true;
    return this.press(B_SPECIAL);
  }

  // ------------------------------------------------------------------ the beats

  private pause() {
    return this.who.tempo * this.h.pause * (this.h.rest > 8 ? this.who.novice : 1) * this.between(0.5, 1.5) * (this.pinned ? 0.6 : 1) * (1 - 0.45 * this.desperate);
  }

  private play() {
    const { m, dist, f, r, h, who } = this;
    if (m.beatT > 0) m.beatT--;
    switch (m.beat) {
      case REST: if (m.beatT <= 0) this.beat(SPACE, this.pause()); return;
      case OUT: {
        if (m.beatT <= 0 || dist > who.range + 0.6 || Math.abs(f.x) > 8.3 || this.exposed) { this.beat(SPACE, this.pause()); return; }
        if (m.beatT === 25 && dist < 2.6) { if (this.chance(0.62)) this.dash(-this.toward); else this.leap(-this.toward, 2); return; }
        this.walk(-this.toward);
        return;
      }
      case ATTACK: if (this.goIn()) return; break;
    }
    if (m.beat === SPACE && m.beatT <= 0) {
      if (FLOORED.includes(r.state) && dist < 3 && h.pause > 1.4) { this.beat(OUT, 30); return; } // room to get up
      this.begin(this.pick());
      if (this.goIn()) return;
    }
    this.space();
  }

  /** Moving about at the distance it likes, in and out, never quite still. */
  private space() {
    const { m, h, who, f, r, p, dist } = this;
    if (m.wantT-- <= 0) {
      m.wantT = Math.round(this.between(10, 30));
      let range = who.range;
      // Two who keep away would only stare at each other.
      const other = PERSONAS[idOf(this.state.fighters[1 - this.me])].range;
      if (range > 3.5 && other > 3.5) range = 3.3;
      if (this.pinned) range = Math.min(range, 2 + range * 0.25);
      range *= 1 - 0.35 * this.desperate;
      m.want = Math.max(this.touching + 0.25, range + (this.rnd() * 2 - 1) * who.sway * 1.4);
      m.there = 0;
      const reach = 1.2 + this.theirs.light.box.reach;
      // A habit seen through: be ready for it at the distance it comes from.
      const known = this.habit;
      if (known && known !== H_SHOT && known !== H_THROW && known !== H_BREAK && dist < m.hDist + 0.7 && this.chance(h.adapt * 0.7)) { this.shield(this.between(8, 18)); m.long += 4; }
      else if (dist < reach && m.long < 45 && !HELD.includes(p.state) && this.chance(h.wary * who.guard * 0.55 * (this.exposed ? 1 + 0.5 * h.hazard : 1))) this.shield(this.between(7, 22));
      else if ((this.cornered || (this.exposed && this.chance(h.hazard * 0.6))) && dist < 2.6 && this.chance(0.35 + 0.3 * h.heed)) {
        // Out of the corner: past them, over them, or through them.
        const k = this.rnd();
        if (k < 0.35 * who.agile && dist < 1.5) { this.dodge(this.toward); return; }
        if (k < 0.65) { this.leap(this.toward, 2); return; }
        m.beatT = 0;
      } else if (who.range - dist > 1.7 && !this.pinned && !this.cornered && this.chance(who.flit * 0.4 * h.heed)) { this.beat(OUT, 26); return; }
      else if (dist > m.want + 1.6 && this.chance(0.3 + 0.12 * who.agile)) { this.dash(this.toward); return; }
      if (m.hold > 0) { m.hold--; this.guard(m.low === 1); return; }
    }
    if (r.state === 'launched' || FLOORED.includes(r.state)) { if (dist < 1.6) this.walk(-this.toward); else if (dist > who.range + 1) this.walk(this.toward); return; }
    const off = dist - m.want;
    if (Math.abs(off) < 0.14) m.there = 1;
    if (m.there) return;
    if (off < 0 && Math.abs(f.x) > 8.6 && sgn(f.x) === -this.toward) { m.there = 1; return; }
    // Not one step closer to what waits behind its back, unless they are right on top of it.
    if (off < 0 && dist > this.touching + 0.5 && this.exposed) { m.there = 1; return; }
    this.walk(off > 0 ? this.toward : -this.toward);
  }

  private begin(op: number) {
    const { m, h } = this;
    m.beat = ATTACK;
    m.op = op;
    m.opT = 0;
    m.next = -1;
    m.err = (this.rnd() + this.rnd() - 1) * h.misjudge;
    m.op2 = m.op1;
    m.op1 = op;
  }

  /** Choose a way in: what this hero likes, what suits the moment, not the same thing again. */
  private pick(): number {
    const { m, h, who, dist, r, p, f, moves } = this;
    const w: number[] = [], risk = this.desperate, turtle = m.turtle * h.adapt, known = this.chance(h.adapt) ? this.habit : 0;
    const driven = this.driven;
    /** Below hard it leans on plain punches. */
    const simple = h.pause > 1.4;
    OPENERS.forEach((name: Opener, k) => {
      let v = who.open[name] ?? 0;
      if (m.op1 === k) v *= 0.25; else if (m.op2 === k) v *= 0.6;
      const at = this.window(name);
      v /= 1 + 0.45 * Math.max(0, dist - at[1], at[0] - dist);
      switch (name) {
        // A long wind-up in front of somebody quick is asking for it; the clever ones wait for room.
        case 'power1': if (!this.ready1) v = 0; else if (dist < 4.2 && !FLOORED.includes(r.state) && !moves.special1.answer && moveLength(moves.special1) > 50) v *= 1 - 0.5 * h.adapt; break;
        case 'power2': if (!this.ready2) v = 0; else v *= 1 + 0.5 * risk; break;
        case 'airshot': if (!this.ready1 || !moves.special1.air) v = 0; else if (dist < 3) v *= 1 - 0.7 * h.adapt; break;
        case 'breaker': v *= 1 + 7 * turtle + 0.8 * risk; if (known === H_LIGHT) v *= 0.3; break;
        case 'throw': v *= 1 + 7 * turtle + (this.pinned ? 0.4 : 0); break;
        case 'jump': v *= 1 + 0.8 * risk; if (known === H_SHOT) v *= 2.5; else if (known === H_THROW) v *= 1.6; else if (known === H_AIR) v *= 0.4; break;
        case 'rush': v *= 1 + 0.6 * risk; if (known === H_SHOT) v *= 1.8; break;
        case 'heavy': if (known === H_LIGHT || known === H_LOW) v *= 1.7; v *= 1 - 0.4 * turtle; break;
        case 'jabs': case 'step': v *= (simple ? 1.6 : 1) * (1 - 0.5 * turtle); if (known === H_BREAK || known === H_THROW) v *= 1.8; break;
      }
      // A hazard behind them that is awake, or soon will be: worth a shove.
      if ((name === 'heavy' || name === 'throw' || name === 'power2') && p.props.some((q) => q.kind === 'hazard' && (q.state === 'warning' || (q.state === 'idle' && q.ticks > 260)) && (q.x - r.x) * this.toward > 0 && Math.abs(q.x - r.x) < 2.8)) v *= 1.6;
      // And what stands at the end of the stage, if it is ready and a blow that sends them flying gets them there.
      if (driven && (name === 'rush' || name === 'breaker' || name === 'power2' || (name === 'throw' && !moves.throw.throw!.floor))) v *= 1 + 0.8 * h.tools;
      w.push(v);
    });
    const total = w.reduce((s, v) => s + v, 0);
    const extra: [number, number][] = [];
    const thing = this.throwable();
    if (thing && Math.abs(thing.x - f.x) < Math.abs(thing.x - r.x) + 1 && dist > 2.2) extra.push([OP_FETCH, 0.2 * who.tools * h.tools / (1 + 0.3 * Math.abs(thing.x - f.x))]);
    if (this.keg()) extra.push([OP_KICK, 0.28 * who.tools * h.tools]);
    const safe = (FLOORED.includes(r.state) && r.t < 10 && dist > 3.2) || dist > 5.8;
    if (safe && !p.shots.length && f.meter < 88 && f.health / f.maxHealth >= p.health - 0.05) extra.push([OP_TAUNT, 0.26 * who.flair]);
    let k = this.rnd() * total * (1 + extra.reduce((s, e) => s + e[1], 0));
    for (let i = 0; i < w.length; i++) { k -= w[i]; if (k < 0) return i; }
    for (const [op, v] of extra) { k -= v * total; if (k < 0) return op; }
    return 0;
  }

  private throwable() {
    let best = null as Picture['props'][number] | null;
    for (const q of this.p.props) if (q.kind === 'throwable' && q.state === 'idle' && q.y <= 0 && Math.abs(q.x - this.f.x) < 4 && (!best || Math.abs(q.x - this.f.x) < Math.abs(best.x - this.f.x))) best = q;
    return best;
  }
  /** Something explosive between the two, near enough to kick and far enough from here when it goes off. */
  private keg() {
    return this.p.props.find((q) => q.kind === 'explosive' && q.state === 'idle' && (q.x - this.f.x) * this.toward > 0 && Math.abs(q.x - this.f.x) < 3 && this.dist > BLAST.radius + 0.8 && Math.abs(this.r.x - q.x) > 0.8) ?? null;
  }

  /** Distances from which an opener works. */
  private window(op: Opener): [number, number] {
    const { moves, touching, half, who } = this;
    switch (op) {
      case 'jabs': return [0, reachOf(moves.light, half) - 0.05];
      case 'step': return [touching + 0.1, reachOf(moves.forwardLight, half) - 0.1];
      case 'low': return [0, reachOf(moves.crouchLight, half) - 0.05];
      case 'heavy': return [0, reachOf(moves.heavy, half) - 0.05];
      case 'rise': return [0, reachOf(moves.crouchHeavy, half) - 0.1];
      case 'breaker': return [touching + 0.55, reachOf(moves.forwardHeavy, half) - 0.1];
      case 'rush': return [2, 4.4];
      case 'jump': return [1.7, 3.6];
      case 'throw': return [0, touching + 0.38];
      case 'power1': return who.power1;
      case 'power2': return who.power2;
      case 'airshot': return [2.8, 7.5];
    }
  }

  /** Carry the opener through. False = nothing to do just now (or given up): move about instead. */
  private goIn(): boolean {
    const { m, f, r, p, dist, out, moves, toward } = this;
    m.opT++;
    if (m.opT > 95) { this.beat(SPACE, this.pause() * 0.4); return false; }
    if (m.op === OP_FETCH) {
      const thing = this.throwable();
      if (!thing || dist < 1.6) { this.beat(SPACE, 4); return false; }
      if (Math.abs(thing.x - f.x) > GRAB.range - 0.25) this.walk(thing.x - f.x);
      else if (!(m.held & (B_LIGHT | B_HEAVY))) { out.light = out.heavy = true; m.beat = SPACE; m.beatT = 10; }
      return true;
    }
    if (m.op === OP_KICK) {
      const keg = this.keg();
      if (!keg) { this.beat(SPACE, 4); return false; }
      const d = Math.abs(keg.x - f.x);
      if (d > moves.heavy.box.reach + 0.3) this.walk(toward);
      else if (this.press(this.chance(0.6) || d > moves.light.box.reach + 0.3 ? B_HEAVY : B_LIGHT)) this.beat(SPACE, this.pause() * 0.5);
      return true;
    }
    if (m.op === OP_TAUNT) {
      this.beat(SPACE, 6);
      if (dist < 2.4 || (m.held & (B_LIGHT | B_HEAVY)) || this.throwableHere()) return false;
      out.light = out.heavy = true;
      return true;
    }
    const op = OPENERS[m.op];
    // Nobody to hit while they are on the floor: close in and be there when they rise.
    const S = op === 'power1' ? moves.special1.def.startup : op === 'throw' ? 5 : 6;
    if ((FLOORED.includes(r.state) || r.state === 'launched' || r.state === 'dodge') && !(r.state === 'getup' && 10 - r.t < S)) {
      if (op === 'power1' && dist > this.who.power1[0] && r.state !== 'dodge' && r.t > 20 && this.ready1) return this.press(B_SPECIAL);
      if (dist > 1.9) this.walk(toward); else if (dist < 1.2) this.walk(-toward);
      return true;
    }
    if (f.state === 'dash') {
      if (op === 'throw' ? dist < this.touching + 0.5 : dist < reachOf(moves.dashAttack, this.half) - 0.15) {
        if (op === 'throw') { return true; } // the dash runs out into the grab
        if (this.press(B_LIGHT)) this.done();
      }
      return true;
    }
    const [lo, hi] = this.window(op), d = dist + m.err;
    if ((op === 'power1' || op === 'airshot') && !this.ready1 || op === 'power2' && !this.ready2) { this.begin(this.pick()); m.beat = SPACE; m.beatT = 2; return false; }
    if (d > hi) {
      if (op === 'throw' ? d > 2.2 && d < 3.4 && this.chance(0.06) : d > hi + 1.7 && this.chance(0.05)) { this.dash(toward); return true; }
      if (this.unsafe(f.x + toward * 0.35)) return false;
      out.x = toward;
      return true;
    }
    if (d < lo) {
      // Too close for it. Make room if there is any, or do something that suits.
      if (m.opT < 26 && lo - d < 1.2 && Math.abs(f.x) < 8.2 && op !== 'step' && op !== 'breaker') { this.walk(-toward); return true; }
      this.begin(this.chance(0.5) ? OPENERS.indexOf('jabs') : this.chance(0.5) ? OPENERS.indexOf('low') : OPENERS.indexOf('heavy'));
      return true;
    }
    switch (op) {
      case 'jabs': if (this.press(B_LIGHT)) this.done(); return true;
      case 'step': out.x = toward; if (this.press(B_LIGHT)) this.done(); return true;
      case 'low': out.down = true; if (this.press(B_LIGHT)) this.done(); return true;
      case 'heavy': if (this.press(B_HEAVY)) this.done(); return true;
      case 'rise': out.down = true; if (this.press(B_HEAVY)) this.done(); return true;
      case 'breaker': out.x = toward; if (this.press(B_HEAVY)) this.done(); return true;
      case 'rush': this.dash(toward); return true;
      case 'jump': this.leap(toward, 0); this.done(); return true;
      case 'throw': {
        // Behind, if that is where the edge or a hazard is; not if what is ready to go off is behind them.
        const back = this.exposed && !moves.backThrow.throw!.floor ? 0.9 : this.driven && !moves.throw.throw!.floor ? 0.1 : Math.abs(f.x) > 5 && sgn(f.x) === -toward ? 0.8 : p.props.some((q) => q.kind === 'hazard' && (q.x - f.x) * toward < 0 && Math.abs(q.x - f.x) < 3) ? 0.6 : 0.3;
        out.x = (this.chance(back) ? -toward : toward) as -1 | 1;
        if (this.press(B_HEAVY)) this.done();
        return true;
      }
      case 'power1': if (this.press(B_SPECIAL)) this.done(); return true;
      case 'power2': out.x = toward; if (this.press(B_SPECIAL)) this.done(); return true;
      case 'airshot': this.leap(this.chance(0.35) ? toward : dist < 4 ? -toward : 0, 1); this.done(); return true;
    }
    return false;
  }
  private done() { this.m.beat = SPACE; this.m.beatT = Math.round(this.pause()); this.m.wantT = 0; this.m.fighting = this.m.fighting || 0; }
  private throwableHere() { const t = this.throwable(); return !!t && Math.abs(t.x - this.f.x) < GRAB.range + 0.2; }
}

function kindOf(slot: MoveSlot, d: MoveData): number {
  switch (slot) {
    case 'light': case 'forwardLight': return H_LIGHT;
    case 'crouchLight': return H_LOW;
    case 'crouchHeavy': return d.def.level === 'low' ? H_LOW : H_HEAVY;
    case 'heavy': return H_HEAVY;
    case 'forwardHeavy': return H_BREAK;
    case 'airLight': case 'airHeavy': return H_AIR;
    case 'throw': case 'backThrow': return H_THROW;
    case 'dashAttack': return H_RUSH;
    case 'special1': case 'special2': return d.def.projectile ? H_SHOT : H_POWER;
  }
  return 0;
}
