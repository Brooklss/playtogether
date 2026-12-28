/**
 * What a fight sounds like. This reads the simulation (its events, and the
 * state on screen) and tells the mixer in platform/audio/foley.ts what to
 * play. The sounds themselves are made in platform/audio/duelFoley.ts.
 *
 *  - `event`  once for everything that happens (see `happen` in game.ts). On an
 *             online guest it can come a few ticks late, when the state has
 *             moved on already.
 *  - `frame`  once per picture: whatever follows from the state (footsteps,
 *             the air a limb moves, things that last, the bed of the place).
 *             A corrected state can only move these by a few ticks; it cannot
 *             play them twice.
 *
 * A blow is put together from parts: the thud of the body behind it, what
 * touched, what it met, and extras that only heavy ones have. How strong it
 * was (`power`) decides which parts and how loud.
 *
 * Blood is heard where the view draws it: under clean blows from the event
 * itself, and for a part that is cut off from the part as it is drawn (`piece`),
 * because only the view knows what came off and when it lands.
 */
import type { AudioManager } from '../../platform/audio/audio';
import type { Floor, SoundName } from '../../platform/audio/duelFoley';
import { Announcer } from '../../platform/audio/announcer';
import { PLACES, type Reaction } from '../../platform/audio/duelPlaces';
import { Foley, prepareFoley, type How, type Part, type Voice } from '../../platform/audio/foley';
import { ROSTER as FIGHTERS, moveKey, type FighterInfo } from './config/fighters';
import { MOVES, flung } from './sim/moves';
import { endOf } from './sim/ends';
import { STAGE_HALF, type AnimId, type DuelEvent, type DuelState, type FighterState, type MoveDef, type MoveSlot, type Projectile, type ProjectileKind, type PropSkin } from './sim/types';
import { finaleKey, finalePlan } from './view/finaleplan';
import { PROP_TIMES } from './view/proptimes';
import type { Cut } from './view/sever';

type Hit = Extract<DuelEvent, { type: 'hit' }>;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** What each stage's floor is made of, in the order of STAGE_LIST. */
const FLOOR: Floor[] = ['roof', 'street', 'deck', 'canvas', 'deck', 'street'];
/** How much of everything goes into the room there: hardly any on an open roof. */
const ECHO = [0.55, 0.85, 1.15, 1.1, 0.5, 0.7];
/** How loud each place's bed is when the fight is calm, and its second layer at the climax. */
const BED: [number, number][] = [[0.17, 0.27], [0.2, 0.32], [0.24, 0.34], [0.19, 0.36], [0.2, 0.32], [0.18, 0.31]];

/** What a strike touches with. Those not listed are a hand. */
const FOOT = new Set<AnimId>(['kick', 'sweep', 'airkick', 'dive', 'frontkick', 'roundhouse', 'spinkick', 'axekick', 'slide', 'spin', 'vaultkick', 'barswing', 'anchor', 'overswing', 'cradle']);
const BONE = new Set<AnimId>(['elbow', 'knee', 'flyknee', 'headbutt']);
/** Strikes done with whatever the hero carries; the rest of their moves are hands and feet like anyone's. */
const ARMED: Partial<Record<FighterInfo['costume']['weapon'], Set<AnimId>>> = {
  knives: new Set<AnimId>(['slash', 'stab', 'dive', 'flurry', 'uppercut']),
  spear: new Set<AnimId>(['stab', 'strike', 'backfist', 'overhead', 'sweep', 'vanish']),
  hammer: new Set<AnimId>(['butt', 'arc', 'arcback', 'scoop', 'strike', 'crossram', 'overhead', 'sweep', 'polevault']),
};
/** What Raze does with the talons. */
const RAKE = new Set<AnimId>(['jab', 'cross', 'hook', 'leap', 'slam', 'uppercut', 'overhead']);
type Touch = 'fist' | 'foot' | 'bone' | 'stone' | 'piston' | 'cut' | 'pierce' | 'claw' | 'shaft' | 'vane';
/** Strikes that open the skin, whoever does them (as the view has it). */
const EDGE = new Set<AnimId>(['stab', 'slash', 'vanish']);

/** The sound a thrown or broken object makes. */
const PICK: Partial<Record<PropSkin, SoundName>> = { dish: 'pickMetal', cardoor: 'pickMetal', speaker: 'pickWood', strapbox: 'pickWood', lifering: 'pickWood' };
const BREAK: Partial<Record<PropSkin, Part[]>> = {
  dish: [{ s: 'breakMetal', rate: 1.18 }],
  cardoor: [{ s: 'breakMetal', rate: 0.86 }, { s: 'breakGlass', g: 0.7, at: 0.015 }],
  speaker: [{ s: 'breakWood' }, { s: 'zap', g: 0.3, at: 0.05 }],
  lifering: [{ s: 'breakWood', rate: 1.25 }, { s: 'whooshS', g: 0.3, at: 0.02 }],
  strapbox: [{ s: 'breakWood', rate: 1.1 }, { s: 'breakMetal', g: 0.3, rate: 1.3, at: 0.02 }],
};
const HAZARD: Partial<Record<PropSkin, [SoundName, SoundName]>> = { steamvent: ['warnSteam', 'steam'], coil: ['warnCoil', 'coil'], sparkjet: ['warnSparks', 'sparks'], livewire: ['warnCoil', 'coil'], breaker: ['warnWave', 'wave'] };

/** What stands at the ends of each stage, going off (sim/ends.ts), in the order of STAGE_LIST. The body against the wall is heard with the 'wallBounce' before it. */
const END: Part[][] = [
  [{ s: 'coil' }, { s: 'zap', g: 0.8 }, { s: 'sparks', g: 0.4, at: 0.05 }],
  [{ s: 'explode', g: 0.75, rate: 1.2 }, { s: 'breakGlass', g: 0.7, at: 0.03 }, { s: 'crackle', g: 0.6, at: 0.25 }],
  [{ s: 'zap', rate: 0.8 }, { s: 'coil', g: 0.9 }, { s: 'sub', g: 0.6 }],
  [{ s: 'breakMetal', rate: 0.9 }, { s: 'puff', g: 0.8, at: 0.08 }, { s: 'sparks', g: 0.5, at: 0.05 }],
  [{ s: 'breakMetal', rate: 0.75 }, { s: 'slab', g: 0.8, rate: 1.15, at: 0.06 }, { s: 'whooshL', g: 0.7 }, { s: 'slab', g: 0.45, rate: 1.3, at: 0.62 }],
  [{ s: 'wave' }, { s: 'slab', g: 0.5, rate: 0.8 }, { s: 'patter', g: 0.4, at: 0.5 }],
];

/** Something to play when a move gets to a tick, if it gets that far. */
interface Cue { slot: MoveSlot; at: number; go: () => void; /** The move has been seen under way, and for how many frames it has not. */ on: boolean; wait: number }

/** One fighter, as the ear follows them. */
class Side {
  info: FighterInfo = FIGHTERS[0];
  /** Heavy heroes sound lower and hit the floor harder (1 = Helia). */
  mass = 1;
  cues: Cue[] = [];
  /** The air of the swing under way: cut off when it lands. */
  air: Voice | null = null;
  x = NaN; state = 'idle'; top = 0; gone = 0;
  set(fighter: number) {
    this.info = FIGHTERS[fighter] ?? FIGHTERS[0];
    const c = this.info.costume;
    this.mass = c.height * c.height * c.bulk * (c.armor === 'heavy' ? 1.12 : 1);
    this.cues = []; this.air = null; this.x = NaN; this.state = 'idle'; this.top = this.gone = 0;
  }
}

export class DuelSound {
  readonly mix: Foley;
  private sides = [new Side(), new Side()];
  private stage = 0;
  private heat = 0;
  /** How excited the hall is, 0…1. */
  private crowd = 0;
  private dull = false;
  private beat = 0; private shoved = 0; private shoveAt = 0; private beeped = new Map<number, number>(); private rustle = 5;
  private hidden = () => { const off = document.hidden || this.paused; this.mix.sleep(off); if (off) this.voice.stop(); };
  /** Whoever calls the match, and what there is to call once the state is at hand. */
  readonly voice = new Announcer();
  private call: '' | 'round' | 'fight' | 'ko' | 'time' | 'win' = '';
  private roundsToWin = 2;
  /** Blood can be switched off, and is then not heard either. */
  private blood = true;
  /** What was cut off the loser, as it is drawn on this frame: `landed` only in the one it comes down in, `bleed` = seconds the stump still pumps. */
  piece: () => { cut: Cut; landed: boolean; bleed: number } | null = () => null;
  private lost = { cut: false, down: false, pulse: 0 };
  /** Whose low health the hall has already stirred at in this round, and how worried it is, 0…1. */
  private stirred = [false, false]; private worry = 0;
  private paused = false; private there = false;
  /** Which side's special was refused is only news to whoever plays it here. */
  isLocal: (side: number) => boolean = () => true;
  /** Where on the screen something is, 0 (left edge) … 1. */
  screenX: (x: number, y: number) => number = () => 0.5;

  constructor(private audio: AudioManager) {
    this.mix = new Foley(audio);
    prepareFoley();
    document.addEventListener('visibilitychange', this.hidden);
    if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __duelSound: DuelSound }).__duelSound = this;
  }

  /** Get a stage's sounds ready before it is needed. */
  prepare(stage: number) { this.mix.prepare(PLACES[stage] ?? 'hall'); }

  /** A new match: who is on which side, and where. */
  match(fighters: readonly number[], stage: number, how: { blood?: boolean; roundsToWin?: number } = {}) {
    this.stage = stage; this.prepare(stage);
    this.blood = how.blood !== false; this.roundsToWin = Math.max(1, how.roundsToWin ?? 2); this.voice.stop(); this.call = ''; this.afresh(); this.worry = 0;
    this.sides.forEach((s, i) => s.set(fighters[i]));
    this.beeped.clear(); this.shoved = this.crowd = this.heat = 0; this.hush(false);
    if (this.there) this.enter();
  }

  /** The bell: the place comes alive. `leave`: back to the menus. */
  enter() { this.there = true; this.mix.enter(PLACES[this.stage] ?? 'hall'); }
  leave() { this.there = false; this.voice.stop(); this.hush(false); this.mix.enter(null); }

  /** A new round: everybody whole again. */
  private afresh() { this.lost.cut = this.lost.down = false; this.stirred[0] = this.stirred[1] = false; }

  dispose() { this.voice.stop(); this.hush(false); document.removeEventListener('visibilitychange', this.hidden); this.mix.dispose(); }

  // ------------------------------------------------------------------ helpers

  private get floor() { return FLOOR[this.stage] ?? 'canvas'; }
  private pan(x: number, y = 1) { const u = this.screenX(x, y); return Number.isFinite(u) ? Math.max(-0.6, Math.min(0.6, (u - 0.5) * 1.1)) : 0; }
  private play(parts: Part[] | SoundName, x: number | null, how: How = {}) {
    return this.mix.play(typeof parts === 'string' ? [{ s: parts }] : parts, { ...how, pan: x === null ? 0 : this.pan(x), room: (how.room ?? 0.2) * (ECHO[this.stage] ?? 1) });
  }
  private def(side: number, slot: MoveSlot | null): MoveDef | undefined { return slot ? (MOVES[moveKey(this.sides[side].info)] as Partial<Record<MoveSlot, MoveDef>>)[slot] : undefined; }
  /** Two of a kind going off together are one sound, from the middle. */
  private twin(st: DuelState, id: number) { const p = st.props.find((q) => q.id === id); return !!p && st.props.some((q) => q !== p && q.skin === p.skin && q.state === p.state); }
  private skin(st: DuelState, id: number) { return st.props.find((p) => p.id === id)?.skin; }

  /** Everybody in the hall at once. Elsewhere nobody is watching. */
  private people(what: Reaction, g: number, gap: number, rank = 2, more: Part[] = []) {
    if (this.stage !== 3 || (this.dull && rank < 4)) return;
    this.mix.play([{ s: what }, ...more], { g: g * 0.5, rank, room: 0.35, key: `crowd-${what}`, gap });
  }
  private thrill(k: number) { this.crowd = Math.min(1, this.crowd + k); }

  // ------------------------------------------------------------------- events

  event(e: DuelEvent, st: DuelState) {
    switch (e.type) {
      case 'hit': this.hit(e, st); break;
      case 'finisher': this.lastBlow(st.fighters[1 - e.by].x); break;
      case 'parry': this.sides[1 - e.by].air = null; this.play([{ s: 'parry' }, { s: 'thudS', g: 0.5 }, { s: `scuff_${this.floor}`, g: 0.3, at: 0.14 }], e.x, { g: 0.85, room: 0.5, rank: 4 }); this.mix.duck(3, 0.12, 0.35); this.people('ooh', 0.5, 1.5); this.thrill(0.2); break;
      case 'guardBreak': this.play([{ s: 'shatter' }, { s: 'thudL', g: 0.7 }, { s: 'punch', g: 0.7 }, { s: `scuff_${this.floor}`, g: 0.35, at: 0.2 }], e.x, { g: 1, room: 0.4, rank: 4 }); this.mix.duck(5, 0.15, 0.4); this.people('ooh', 0.7, 1.2); this.thrill(0.3); break;
      case 'dodge': this.play([{ s: 'slip' }, { s: `scuff_${this.floor}`, g: 0.45, at: 0.05 }], e.x, { g: 0.2 }); this.cloth(e.who, e.x, 0.15); break;
      case 'swing': this.swing(e.by, e.slot, st); break;
      case 'special': this.special(e.by, e.slot, st); break;
      case 'crownArt': this.play([{ s: 'crown' }], st.fighters[e.by].x, { g: 0.75, room: 0.5, rank: 4, key: `crown${e.by}`, gap: 0.5 }); this.mix.duck(6, 0.7, 0.8); this.people('gasp', 0.8, 1, 3); this.thrill(0.6); break;
      case 'throw': {
        const x = st.fighters[e.by].x, def = this.def(e.by, st.fighters[e.by].move), slot = st.fighters[e.by].move;
        this.play([{ s: 'grab' }, { s: this.metal(1 - e.by) ? 'scales' : 'cloth', g: 0.4 }], x, { g: 0.6, rank: 2 });
        if (def?.releaseTick && slot) { this.at(e.by, slot, def.releaseTick - 20, () => this.play('heave', x, { g: 0.55 })); this.at(e.by, slot, def.releaseTick - 7, () => this.play('whooshL', x, { g: 0.55, rank: 2 })); }
        break;
      }
      case 'projectile': this.shot(e.owner, e.kind, e.x, st); break;
      case 'impact': this.impact(e.kind, e.x); break;
      case 'wallBounce': this.play([{ s: 'thudL' }, { s: `fall_${this.floor}`, g: 0.6 }, { s: 'crunch', g: 0.6 }, { s: 'slab', g: 0.9 }, { s: 'punch', g: 0.8 }, { s: 'drum', g: this.floor === 'canvas' ? 0.25 : 0.4, rate: 0.7 }, ...this.gear(e.who, 0.5)], e.x, { g: 0.9, room: 0.45, rank: 4 }); this.mix.duck(4, 0.15, 0.4); this.people('ooh', 0.95, 1, 3, [{ s: 'cheer', g: 0.6, at: 0.35 }]); this.thrill(0.45); break;
      case 'groundBounce': this.play([{ s: `fall_${this.floor}` }, { s: 'thudL', g: 0.7, rate: 0.9 }, { s: 'sub', g: 0.6 }, { s: 'punch', g: 0.8 }, ...this.gear(e.who, 0.5)], e.x, { g: 0.95, room: 0.4, rank: 4, key: `floor${e.who}`, gap: 0.12 }); this.mix.duck(4, 0.15, 0.4); this.people('ooh', 0.7, 1); this.thrill(0.3); break;
      case 'clash': this.play([{ s: 'clash' }, { s: 'sub', g: 0.7 }], e.x, { g: 1, room: 0.5, rank: 4 }); this.mix.duck(6, 0.4, 0.8); this.people('gasp', 0.8, 1); this.thrill(0.5); break;
      case 'clashEnd': this.play(e.winner === 2 ? [{ s: 'shove' }, { s: 'whooshM', g: 0.6 }] : [{ s: 'burstS', rate: 0.85 }, { s: 'thudL' }, { s: 'sub', g: 0.8 }, { s: 'whooshL', g: 0.5, at: 0.05 }], e.x, { g: e.winner === 2 ? 0.7 : 1, room: 0.45, rank: 4 }); this.people('cheer', 0.8, 1.5); break;
      case 'burst': this.play('burst', e.x, { g: 0.7, room: 0.45, rank: 4 }); this.mix.duck(5, 0.2, 0.5); this.people('cheer', 0.7, 2); this.thrill(0.4); break;
      case 'taunt': {
        const x = st.fighters[e.who].x;
        if (!e.done) { this.cloth(e.who, x, 0.45, true); this.step(e.who, x, 0.6); break; }
        this.play([{ s: 'stomp' }, { s: `step_${this.floor}`, g: 0.6 }, { s: `land_${this.floor}`, g: 0.6, at: 0.19 }], x, { g: 0.8, rank: 2 });
        this.people('cheer', 0.9, 1.5); this.thrill(0.5); break;
      }
      case 'throwEscape': this.play([{ s: 'shove' }, { s: 'grab', g: 0.5, rate: 1.2 }, { s: 'whooshS', g: 0.5, at: 0.03 }], e.x, { g: 0.75, rank: 3 }); this.sides.forEach((s) => (s.cues = [])); break;
      case 'notReady': if (this.isLocal(e.who)) this.play('refuse', null, { g: 0.35, room: 0, rank: 3, key: 'refuse', gap: 0.2 }); break;
      case 'propGrab': this.play(PICK[this.skin(st, e.id) ?? 'dish'] ?? 'pickMetal', st.fighters[e.who].x, { g: 0.55, rank: 2 }); this.people('ooh', 0.4, 2); break;
      case 'propThrow': { const s = this.skin(st, e.id); this.play([{ s: 'spin', rate: s === 'dish' ? 1.25 : s === 'speaker' ? 0.85 : 1 }, { s: 'heave', g: 0.5, rate: 1.3 }], st.fighters[e.who].x, { g: 0.7, rank: 2 }); break; }
      case 'propKick': this.sides[e.who].air = null; this.play([{ s: 'drum' }, { s: 'foot', g: 0.6 }, { s: 'thudM', g: 0.5 }], e.x, { g: 0.8, room: 0.35, rank: 3 }); this.thrill(0.1); break;
      case 'propBreak': {
        const skin = this.skin(st, e.id) ?? 'dish';
        if (!e.explosion) { this.play([...(BREAK[skin] ?? BREAK.dish!), { s: 'thudM', g: 0.6 }], e.x, { g: 0.85, room: 0.35, rank: 3 }); this.thrill(0.2); this.people('ooh', 0.5, 1.2); break; }
        this.play([{ s: 'explode' }, { s: 'sub', g: 0.6 }, ...(skin === 'canister' ? [{ s: 'coolant' as const, g: 0.6, at: 0.06 }] : [])], e.x, { g: 1.05, room: 0.5, rank: 4 });
        this.mix.duck(6, 0.4, 0.9); this.thrill(0.4); break;
      }
      case 'hazard': {
        if (endOf(e)) { this.play(END[this.stage] ?? END[0], e.x, { g: 0.95, room: 0.45, rank: 4, key: `end${e.id}`, gap: 0.3 }); this.mix.duck(5, 0.25, 0.6); this.people('ooh', 1, 0.8, 3, [{ s: 'cheer', g: 0.7, at: 0.3 }]); this.thrill(0.4); break; }
        const s = HAZARD[this.skin(st, e.id) ?? 'steamvent'], warn = e.stage === 'warning', name = s?.[warn ? 0 : 1];
        if (name) this.play(name, this.twin(st, e.id) ? null : e.x, { g: warn ? 0.42 : 0.7, room: 0.3, rank: 3, loose: 0.5, key: name, gap: 0.1 });
        break;
      }
      case 'jump': this.play([{ s: `scuff_${this.floor}`, rate: 1.1 }, { s: 'whooshS', g: 0.35, rate: 0.75, at: 0.03 }], e.x, { g: 0.15 * this.weight(e.who), key: `jump${e.who}`, gap: 0.12 }); this.cloth(e.who, e.x, 0.2); if (this.sides[e.who].info.build === 'machine') this.play('servo', e.x, { g: 0.2 }); break;
      case 'land': this.land(e.who, e.x); break;
      case 'dash': this.play([{ s: `scuff_${this.floor}` }, { s: 'whooshM', g: 0.45, rate: 1.1 }], e.x, { g: 0.18 * this.weight(e.who), key: `dash${e.who}`, gap: 0.12 }); this.cloth(e.who, e.x, 0.22); break;
      case 'knockdown': {
        const s = this.sides[e.who], h = clamp01(s.top / 2.6);
        this.play([{ s: `fall_${this.floor}`, rate: 1.06 - 0.12 * (s.mass - 1) }, ...this.gear(e.who, 0.45), ...(h > 0.5 ? [{ s: 'sub' as const, g: 0.35 }] : [])], e.x, { g: (0.6 + 0.35 * h) * this.weight(e.who), room: 0.3, rank: 3, key: `floor${e.who}`, gap: 0.12 });
        this.cloth(e.who, e.x, 0.35); this.people(h > 0.6 ? 'cheer' : 'ooh', 0.6, 2.5); break;
      }
      // The hall draws one breath and holds it (`hush`, below, takes the rest away).
      case 'finale': this.play('hush', null, { g: 0.55, room: 0.4, rank: 4 }); this.people('gasp', 1, 1, 4); this.voice.say('Break the crown', 0.9); break;
      case 'fight': this.crowd = 0.9; this.people('cheer', 0.9, 1, 3); break;
      case 'ko': this.crowd = 1; if (st.phase === 'ko' && st.roundWinner >= 0) this.placeAnswers(1); break;
      case 'matchEnd': this.crowd = 1; this.people('roar', 0.9, 3, 4); this.people('applause', 0.7, 3, 3); break;
      default: break;
    }
  }

  private metal(side: number) { return this.sides[side].info.costume.armor !== 'none'; }
  private weight(side: number) { return 0.75 + 0.35 * (this.sides[side].mass - 0.8) / 0.5; }
  /** What rattles on them when they are thrown about. */
  private gear(side: number, g: number): Part[] {
    const c = this.sides[side].info.costume;
    return c.armor === 'heavy' ? [{ s: 'plate', g, rate: 0.85 }, { s: 'rattle', g: g * 0.7, at: 0.05 }] : c.armor === 'light' ? [{ s: 'rattle', g: g * 0.8 }] : [{ s: 'cloth', g }];
  }
  /** Capes, scarves and loose armour follow a sudden move. */
  private cloth(side: number, x: number, g: number, always = false) {
    const c = this.sides[side].info.costume, cape = { full: 1, half: 0.7, scarf: 0.55, none: 0 }[c.cape];
    if (cape) this.play([{ s: 'flap', rate: 1.25 - 0.3 * cape }], x, { g: g * cape, room: 0.12, rank: 0, key: `cloth${side}`, gap: 0.4 });
    else if (c.armor !== 'none') this.play('rattle', x, { g: g * (c.armor === 'heavy' ? 0.5 : 0.32), room: 0.12, rank: 0, key: `cloth${side}`, gap: 0.4 });
    else if (always) this.play('cloth', x, { g: g * 0.7, room: 0.1, rank: 0, key: `cloth${side}`, gap: 0.4 });
  }

  // ------------------------------------------------------------------ contact

  private touchOf(side: number, def: MoveDef | undefined): Touch {
    const c = this.sides[side].info.costume, anim = def?.anim;
    if (!anim) return 'fist';
    if (ARMED[c.weapon]?.has(anim)) return c.weapon === 'knives' ? 'cut' : c.weapon === 'hammer' ? 'vane' : anim === 'stab' || anim === 'vanish' ? 'pierce' : 'shaft';
    if (this.sides[side].info.variant === 'raze' && RAKE.has(anim)) return 'claw';
    if (FOOT.has(anim)) return 'foot';
    if (BONE.has(anim)) return 'bone';
    return c.weapon === 'stonefists' ? 'stone' : c.armor === 'heavy' ? 'piston' : 'fist';
  }

  private hit(e: Hit, st: DuelState) {
    const by = e.by, me = st.fighters[by], him = st.fighters[1 - by], who = this.sides[by], other = this.sides[1 - by];
    // The blows of a finisher do no damage; the last one has an event of its own.
    const ending = !e.projectile && !e.blocked && e.damage <= 1 && (me.move === 'finisher' || st.phase === 'finale' || st.phase === 'ko');
    if (ending && e.heavy) return;
    if (ending && me.move === 'finisher') {
      // What each blow of the sequence does is the view's plan; which one it is follows from the tick.
      const at = MOVES[moveKey(who.info)].finisher.hitTicks ?? [], n = at.reduce((best, t, i) => (Math.abs(t - me.stateTicks) < Math.abs(at[best] - me.stateTicks) ? i : best), 0), b = finalePlan(finaleKey(who.info)).beats[n];
      if (b) this.wet(1 - by, e.x, 0.45 + 0.45 * b.k, !!b.cut);
    }
    const thrown = e.projectile && flung(who.info.id, me); // steel, not a shot
    const def = e.projectile ? undefined : this.def(by, me.move), each = def ? def.damage / Math.max(1, def.throwStyle ? 1 : def.hitTicks?.length ?? 1) : 0;
    // Late in a combo the damage shrinks, but the blow is the same blow.
    const power = ending ? 56 : Math.max(e.damage, (def?.throwStyle ? e.damage : each) * 0.9, e.projectile ? (e.heavy ? 62 : 34) : 0);
    const flies = !e.blocked && (him.state === 'launched' || him.state === 'wallBounce');
    const s = clamp01((power - 24) / 76 + (flies ? 0.32 : 0) + (e.counter ? 0.1 : 0) + (e.heavy ? 0.06 : 0));
    const touch = thrown ? 'vane' : this.touchOf(by, def), shot = e.projectile && !thrown ? this.shotHit(e, st) : null;
    if (!e.projectile) { this.mix.hushVoice(who.air); who.air = null; }
    else this.landed = { tick: st.tick, x: e.x };
    if (e.blocked) {
      const plate = other.info.costume.armor === 'heavy' || other.info.costume.weapon === 'stonefists';
      const parts: Part[] = [{ s: e.heavy ? 'guardHeavy' : 'guard', rate: 1.08 - 0.2 * s }, { s: plate ? 'guardPlate' : 'cloth', g: 0.5 }];
      if (shot) parts.push({ ...shot[0], g: (shot[0].g ?? 1) * 0.35, rate: 0.85 }); else parts.push({ s: touch, g: touch === 'fist' ? 0.2 : 0.28, rate: 0.8 });
      this.play(parts, e.x, { g: 0.26 + 0.17 * s, room: 0.14, rank: 2, key: `block${by}`, gap: 0.04 });
      return;
    }
    const parts: Part[] = [{ s: s < 0.2 ? 'thudS' : s < 0.6 ? 'thudM' : 'thudL', g: 0.72 + 0.28 * s, rate: (1.12 - 0.2 * s) * Math.pow(other.mass, -0.35) }];
    if (shot) parts.push(...shot); else if (def?.throwStyle && e.heavy) parts.push({ s: 'grab', g: 0.5 }); else parts.push({ s: touch, g: 1.9 - 0.75 * s, rate: 1.08 - 0.16 * s });
    const c = other.info.costume;
    parts.push(c.armor === 'heavy' ? { s: 'plate', g: 0.55 + 0.25 * s, rate: 1.05 - 0.15 * s } : c.armor === 'light' ? { s: 'scales', g: 0.32 + 0.16 * s } : { s: 'cloth', g: 0.5 });
    if (s >= 0.42) parts.push({ s: 'sub', g: 0.95 * s - 0.2 });
    if (s >= 0.45) parts.push({ s: 'crunch', g: 0.8 * s - 0.05 });
    if (flies && !def?.throwStyle) parts.push({ s: 'whooshL', g: 0.3, at: 0.07 });
    if (e.counter) parts.push({ s: 'counter', g: 0.85 });
    if (touch === 'vane') parts.push({ s: 'maul', g: 0.55 + 0.45 * s, rate: 1.12 - 0.2 * s });
    if (s >= 0.64) parts.push({ s: 'punch', g: 0.5 + 0.5 * s });
    this.play(parts, e.x, { g: LOUD.least + (LOUD.most - LOUD.least) * Math.pow(s, 1.5), room: 0.12 + 0.3 * s, rank: s > 0.55 ? 4 : 3, key: `hit${by}`, gap: 0.03 });
    if (!ending && e.damage > 0 && (!e.projectile || thrown || who.info.costume.weapon === 'knives')) {
      const anim = def?.anim, sharp = e.projectile ? who.info.costume.weapon === 'knives' : !!anim && (EDGE.has(anim) || touch === 'claw' || (who.info.id === 'zephyra' && anim === 'dive'));
      this.wet(1 - by, e.x, (sharp || e.heavy ? 1 : 0.45) * (0.4 + 0.6 * s), sharp);
    }
    if (s > 0.45) this.mix.duck(2 + 4 * s, 0.05 + 0.12 * s, 0.35);
    this.thrill(0.03 + 0.22 * s);
    if (flies && me.combo <= 2 && s > 0.45) this.people('gasp', 0.45 + 0.45 * s, 1.6, 2, s > 0.75 ? [{ s: 'cheer', g: 0.7, at: 0.3 }] : []);
    else if (s > 0.6 || e.counter) this.people('ooh', 0.35 + 0.45 * s, 2.6);
    if (me.combo >= 5 && me.combo % 3 === 2) this.people('cheer', Math.min(1, 0.4 + me.combo * 0.05), 1.6);
  }

  /** What a blow that draws blood adds: the wet of it, and the drops that come down after. `k`: how much of it, 0…1. */
  private wet(loser: number, x: number, k: number, sharp: boolean) {
    if (!this.blood) return;
    const i = this.sides[loser].info, dry = i.variant === 'kiln' ? 0.35 : i.costume.armor === 'heavy' ? 0.75 : 1; // (fired clay hardly bleeds, and plate muffles it)
    const parts: Part[] = [{ s: sharp ? 'gash' : 'wet', at: 0.006, rate: 1.15 - 0.25 * k }];
    if (sharp && k > 0.6) parts.push({ s: 'wet', g: 0.6, rate: 0.9, at: 0.02 });
    if (k > 0.3) parts.push({ s: 'patter', g: 0.2 + 0.4 * k, at: 0.3 + 0.12 * Math.random() });
    this.play(parts, x, { g: LOUD.wet * k * dry, room: 0.12, rank: 1, key: `wet${loser}`, gap: 0.07 });
  }

  /** Something comes off, pumps, and lands. Each of them once, however often the state is corrected. */
  private severed(x: number) {
    const p = this.piece(), l = this.lost;
    if (!p) return;
    const beat = Math.floor((p.bleed * 9 - Math.PI / 2) / (2 * Math.PI)), half = p.cut === 'half', head = p.cut === 'head'; // (the view pumps by the same sine)
    if (!l.cut) {
      l.cut = true; l.pulse = beat;
      this.play([{ s: 'cleave', rate: half ? 0.84 : head ? 1 : 1.18 }, { s: 'gash', g: 0.5, at: 0.03 }, { s: 'patter', g: 0.4, at: 0.7 }], x, { g: LOUD.cleave * (half || head ? 1 : 0.8), room: 0.35, rank: 5, loose: 0.3 });
    }
    if (beat < l.pulse) { l.pulse = beat; this.play([{ s: 'spurt', rate: half ? 0.85 : 1 }], x, { g: LOUD.spurt * Math.min(1, p.bleed / 1.6), room: 0.12, rank: 2 }); }
    if (!p.landed || l.down) return;
    l.down = true;
    const step: Part = { s: `step_${this.floor}`, g: 0.4, rate: 0.9, at: 0.33 }; // (it bounces once)
    this.play(half ? [{ s: 'flop', rate: 0.78 }, { s: `fall_${this.floor}`, g: 0.8 }, { s: 'sub', g: 0.4 }, { s: 'flop', g: 0.35, at: 0.3 }, { s: 'patter', g: 0.4, at: 0.08 }] : [{ s: 'flop', rate: head ? 1.05 : 1.3 }, { s: `land_${this.floor}`, g: head ? 0.7 : 0.4 }, step], x, { g: LOUD.lands * (half ? 1 : head ? 0.75 : 0.5), room: 0.3, rank: 4 });
  }

  /** Where and when a shot last struck somebody: what is left of it then breaks without a second bang. */
  private landed = { tick: -9, x: 0 };

  /** What a hit from afar sounds like, from whatever is there to have made it. */
  private shotHit(e: Hit, st: DuelState): Part[] {
    if (Math.abs(Math.abs(e.x) - STAGE_HALF) < 0.005 && st.ends[e.x < 0 ? 0 : 1] > 0) return [{ s: 'crunch', g: 0.4 }]; // (the end of the stage, which has a sound of its own)
    for (const p of st.props) {
      if (p.state === 'active' && Math.abs(p.x - e.x) < p.reach + 0.8) return p.skin === 'steamvent' ? [{ s: 'sizzle', g: 0.4, rate: 0.7 }] : p.skin === 'breaker' ? [{ s: 'thudM', g: 0.7 }] : [{ s: 'zap', g: 0.7 }];
      if (p.state === 'broken' && p.ticks <= 1 && Math.abs(p.x - e.x) < 2.4) return [{ s: 'crunch', g: 0.4 }];
    }
    const f = st.fighters[e.by], him = st.fighters[1 - e.by];
    switch (this.sides[e.by].info.id) {
      case 'helia': return [{ s: 'sizzle', g: 0.75 }];
      case 'thunderhead': return [{ s: 'zap', g: 0.9 }];
      case 'zephyra': return [{ s: 'cut' }];
      case 'highwire': return [{ s: 'ting', g: 0.8, rate: 0.8 }, { s: 'reel', g: 0.8, at: 0.05 }];
      case 'ramjack': return e.heavy ? [{ s: 'burstS', g: 0.6 }] : [{ s: 'burstS', g: 0.5, rate: 1.25 }];
      case 'tessel': return him.state === 'pulled' ? [{ s: 'tileHit', g: 0.6 }, { s: 'reel', g: 0.7, at: 0.04 }] : f.move === 'crownArt' || e.heavy ? [{ s: 'tileHit' }, { s: 'zap', g: 0.4 }] : [{ s: 'tileHit', g: 0.9 }];
      default: return [{ s: 'stone' }];
    }
  }

  /** The biggest sound of the match. */
  private lastBlow(x: number) {
    this.ended = this.tick;
    this.hush(false);
    this.play([{ s: 'final' }, { s: 'thudL', rate: 0.85 }, { s: 'counter', g: 0.4, rate: 0.8 }, { s: 'sub', g: 0.9, rate: 0.85 }, { s: 'punch', g: 0.9, rate: 0.9 }, { s: 'crunch', g: 0.6, rate: 0.8 }], x * 0.5, { g: LOUD.last, room: 0.55, rank: 5, loose: 0 });
    this.mix.duck(12, 0.7, 1.6);
    this.crowd = 1; this.people('roar', 1.35, 3, 5, [{ s: 'cheer', g: 0.7, at: 0.25 }, { s: 'roar', g: 0.75, rate: 0.93, at: 1.1 }]); this.placeAnswers(1.2);
    this.voice.say('The crown is broken', 0.7);
  }

  // -------------------------------------------------------- limbs and weapons

  private swing(side: 0 | 1, slot: MoveSlot, st: DuelState) {
    const s = this.sides[side], def = this.def(side, slot), f = st.fighters[side];
    s.cues = []; s.air = null;
    if (!def || def.throwStyle) { if (def) this.play([{ s: 'whooshS', rate: 0.8 }], f.x, { g: 0.2, rank: 0 }); return; }
    const t = this.touchOf(side, def), hits = def.hitTicks ?? [def.startup], each = def.damage / hits.length, w = clamp01((each - 24) / 50 + (def.startup - 5) / 40);
    if (slot !== 'finisher' && /special|crown/.test(slot) && def.projectile && def.anim !== 'toss') return; // the shot has its own sound
    // By reach and mass: hands are short and high, feet longer and lower, a blade hisses, a pole hums.
    const [name, peak]: [SoundName, number] = t === 'cut' || t === 'claw' ? ['hiss', 0.09] : t === 'shaft' || t === 'pierce' ? ['spear', 0.13] : t === 'vane' ? ['hum', 0.25]
      : w > 0.8 || slot === 'finisher' ? ['whooshL', 0.24] : t === 'foot' ? ['whooshKick', 0.155] : w > 0.4 ? ['whooshM', 0.135] : ['whooshS', 0.075];
    hits.forEach((at, i) => this.at(side, slot, Math.max(0, at - Math.round((peak * 60) / (1.2 - 0.35 * w))), () => {
      const x = this.lastX(side), many = hits.length > 3 ? 0.7 : 1;
      s.air = this.play([{ s: name, rate: (1.2 - 0.35 * w) * (i % 2 ? 1.08 : 1) }], x, { g: (0.14 + 0.2 * w) * many, room: 0.1, rank: 1, key: `air${side}`, gap: 0.045 });
      if (w > 0.45) this.cloth(side, x, 0.12 + 0.2 * w);
      if (s.info.build === 'machine' && t === 'piston') this.play('servo', x, { g: 0.1 + 0.16 * w, room: 0.1, rank: 0, key: `servo${side}`, gap: 0.2 });
    }));
    // A big one is driven off the floor: the front foot comes down as it lands.
    if (w > 0.4 && f.y <= 0 && t !== 'foot') this.at(side, slot, Math.max(1, def.startup - 3), () => { if (this.sides[side].top <= 0) this.play([{ s: `land_${this.floor}`, rate: 1.1 }], this.lastX(side), { g: (0.16 + 0.2 * w) * this.weight(side), room: 0.12, rank: 0, key: `step${side}`, gap: 0.09 }); });
  }
  /** Play something once `slot` has got to this tick. */
  private at(side: number, slot: MoveSlot, at: number, go: () => void) { this.sides[side].cues.push({ slot, at, go, on: false, wait: 0 }); }
  private lastX(side: number) { const x = this.sides[side].x; return Number.isFinite(x) ? x : 0; }

  private special(side: 0 | 1, slot: 'special1' | 'special2', st: DuelState) {
    // (the four who came later have moves of their own: they are known by those, not by whose body they share)
    const id = moveKey(this.sides[side].info), x = st.fighters[side].x, up = (parts: Part[], g: number, room = 0.25) => this.play(parts, x, { g, room, rank: 2, key: `sp${side}`, gap: 0.1 });
    if (slot === 'special1') switch (id) {
      case 'ironroot': up([{ s: 'rumble' }], 0.6); break;
      case 'zephyra': up([{ s: 'gather', rate: 1.6 }], 0.25); break;
      case 'helia': up([{ s: 'beamUp', rate: 1.3 }], 0.55); break;
      case 'foldwalker': up([{ s: 'gather', rate: 1.6 }], 0.45); break;
      case 'tessel': up([{ s: 'arm', rate: 1.15 }], 0.4); break;
      case 'ramjack': up([{ s: 'arm', rate: 1.35 }, { s: 'servo', g: 0.4 }], 0.5); break;
      case 'thunderhead': up([{ s: 'vane', g: 0.35, rate: 1.2 }, { s: 'gather', g: 0.7, rate: 0.9 }], 0.55, 0.4); break;
      case 'highwire': up([{ s: 'whooshS', rate: 0.8 }, { s: 'ting', g: 0.3, rate: 0.7 }], 0.4); break;
      case 'strait': up([{ s: `scuff_${this.floor}`, g: 0.6 }], 0.3); break;                                   // he sets his feet and waits
      case 'quip': up([{ s: 'whooshS', rate: 1.35 }, { s: 'ting', g: 0.35, rate: 1.2, at: 0.03 }], 0.4); break;  // a knife that means to come back
      case 'raze': up([{ s: 'whooshL', rate: 1.25 }, { s: 'ting', g: 0.4, rate: 0.6, at: 0.05 }], 0.5); break;   // talons going up
      case 'kiln': up([{ s: 'rumble', rate: 0.8 }, { s: `scuff_${this.floor}`, g: 0.7 }], 0.65); break;          // the floor takes it
    } else switch (id) {
      case 'ironroot': up([{ s: 'rumble', rate: 1.25 }, { s: `scuff_${this.floor}`, g: 0.7 }], 0.6); break;
      case 'zephyra': up([{ s: 'whooshL', rate: 1.3 }, { s: 'flap', g: 0.5 }], 0.45); break;
      case 'helia': up([{ s: 'rise' }], 0.65, 0.35); break;
      case 'foldwalker': up([{ s: 'fold' }], 0.6, 0.35); break;
      case 'tessel': up([{ s: 'arm', g: 0.6 }, { s: 'tileUp', g: 0.8, at: 0.06 }], 0.45); break;
      case 'ramjack': up([{ s: 'servo' }, { s: 'puff', g: 0.5, rate: 1.3 }], 0.5); break;
      case 'thunderhead': up([{ s: 'vane', g: 0.4, rate: 0.85 }, { s: `scuff_${this.floor}`, g: 0.6 }, { s: 'charge', g: 0.5, at: 0.1 }], 0.55, 0.35); break;
      case 'highwire': up([{ s: 'ting', g: 0.5, rate: 0.75 }, { s: 'reel', g: 0.8, rate: 1.1, at: 0.04 }, { s: 'whooshL', g: 0.5, at: 0.12 }], 0.55); break;
      case 'strait': up([{ s: 'whooshS', rate: 1.1 }, { s: `scuff_${this.floor}`, g: 0.5, at: 0.05 }], 0.4); break;   // stepping in under the guard
      case 'quip': up([{ s: 'whooshS', rate: 1.5, g: 0.6 }], 0.25); break;                                           // nothing leaves his hand
      case 'raze': up([{ s: 'whooshL', rate: 1.45 }, { s: 'fold', g: 0.35, at: 0.04 }], 0.5, 0.3); break;             // through, and out the other side
      case 'kiln': up([{ s: 'rumble', rate: 1.1 }], 0.55); break;                                                    // he braces
    }
  }

  /** Something leaves a hand, a shoulder or the ground. */
  private shot(owner: 0 | 1, kind: ProjectileKind, x: number, st: DuelState) {
    const crown = st.fighters[owner].move === 'crownArt' || st.projectiles.some((p) => p.owner === owner && p.kind === 'storm');
    const go = (parts: Part[], g: number, room = 0.25, rank = 3) => this.play(parts, x, { g, room, rank, key: `shot-${kind}${owner}`, gap: 0.05 });
    switch (kind) {
      case 'boulder': go([{ s: 'dropping', rate: crown ? 0.8 : 1.05 }], crown ? 0.7 : 0.5); break;
      case 'spike': go([{ s: 'spike' }], 0.6); break;
      case 'knife': go([{ s: 'knife' }], 0.35); break;
      case 'beam': go([{ s: 'beamOut', rate: crown ? 0.75 : 1 }], crown ? 0.9 : 0.65, 0.35); if (crown) this.mix.duck(4, 1, 0.6); break;
      case 'tether': go([{ s: 'tether' }], 0.6); break;
      case 'hook': go([{ s: 'whooshM', rate: 1.15 }, { s: 'reel', g: 0.55, rate: 1.35 }, ...(crown ? [{ s: 'whooshL' as const, g: 0.5 }] : [])], crown ? 0.6 : 0.45); break;
      case 'swarm': go([{ s: 'tileUp' }], 0.4); break;
      case 'hive': go([{ s: 'tileUp', rate: 0.7 }, { s: 'whooshL', g: 0.7 }], 0.8, 0.35); break;
      case 'blast': go([{ s: 'cannon' }], 0.7, 0.35); break;
      case 'rocket': go([{ s: 'launch' }], 0.45); break;
      // The mark hums for exactly as long as it takes to be struck (40 ticks; 28 in the storm).
      case 'bolt': go([{ s: 'charge', rate: crown ? 1.43 : 1 }], crown ? 0.34 : 0.48); break;
      case 'storm': go([{ s: 'farThunder' }, { s: 'whooshL', g: 0.4, rate: 0.6 }], 0.8, 0.4); break;
    }
  }

  /** … and comes down. */
  private impact(kind: ProjectileKind, x: number) {
    const on = Math.abs(x - this.landed.x) < 1.6 && this.tick - this.landed.tick < 4;
    const go = (parts: Part[], g: number, room = 0.35, rank = 3, gap = 0.05) => this.play(parts, x, { g, room, rank, key: `imp-${kind}`, gap });
    switch (kind) {
      case 'boulder': go([{ s: 'boulder' }, { s: `land_${this.floor}`, g: 0.5 }], 0.85, 0.4, 4); this.mix.duck(4, 0.15, 0.5); this.thrill(0.15); break;
      case 'spike': go([{ s: 'crumble' }], 0.28); break;
      case 'knife': if (!on) go([{ s: 'ting' }], 0.35); break;
      case 'blast': if (!on) go([{ s: 'burstS', rate: 1.2 }], 0.45); break;
      case 'rocket': go([{ s: 'burstS' }], on ? 0.45 : 0.6); break;
      case 'bolt': go([{ s: 'bolt' }, { s: 'sub', g: 0.5 }], 0.9, 0.45, 4); this.mix.duck(4, 0.2, 0.6); this.thrill(0.15); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------- floors

  private step(side: number, x: number, g: number) {
    const s = this.sides[side], c = s.info.costume, heavy = c.boots === 'heavy';
    const parts: Part[] = [{ s: `step_${this.floor}`, rate: (heavy ? 0.86 : 1.02) * Math.pow(s.mass, -0.25) }];
    if (c.armor === 'heavy') parts.push({ s: 'rattle', g: 0.2 }); else if (c.weapon === 'hammer') parts.push({ s: 'rattle', g: 0.1 });
    this.play(parts, x, { g: g * this.weight(side) * (heavy ? 1.25 : 1), room: 0.12, rank: 0, key: `step${side}`, gap: 0.09, loose: 1.6 });
  }

  private land(side: number, x: number) {
    const s = this.sides[side], h = clamp01(s.top / 2.8);
    this.play([{ s: `land_${this.floor}`, rate: (1.08 - 0.16 * h) * Math.pow(s.mass, -0.25) }, ...(h > 0.45 ? [{ s: 'thudS' as const, g: 0.35 * h, rate: 0.75 }] : []), ...(this.metal(side) ? this.gear(side, 0.22) : [])], x, { g: (0.26 + 0.34 * h) * this.weight(side), room: 0.16, rank: 1, key: `land${side}`, gap: 0.12 });
    this.cloth(side, x, 0.2 + 0.2 * h);
  }

  /** A stage without a crowd has its own way of answering a knockout. */
  private placeAnswers(g: number) {
    if (this.stage === 3) { this.people('roar', 1.1 * g, 3, 4); this.people('applause', 0.5, 4, 2); }
    else this.mix.play([{ s: this.stage === 0 || this.stage === 4 || this.stage === 5 ? 'farThunder' : this.stage === 1 ? 'collapse' : 'groan', at: 0.35 }], { g: 0.55 * g, room: 0.3, rank: 3, key: 'place', gap: 3 });
  }

  // -------------------------------------------------------------------- state

  private tick = 0; private ended = -999;

  /** `heat`: 0 calm, 1 tense, 2 climax. `paused`: the fight stands still behind the menu. */
  frame(st: DuelState, dt: number, heat: number, paused = false) {
    if (paused !== this.paused) { this.paused = paused; this.hidden(); }
    if (paused || document.hidden) { this.call = ''; return; }
    this.tick = st.tick;
    this.heat += (heat - this.heat) * (1 - Math.exp(-dt * 0.9));
    this.crowd = Math.max(0, this.crowd - dt * 0.22);
    this.hush(st.phase === 'finale');
    for (const i of [0, 1] as const) this.follow(i, st, st.fighters[i], dt);
    this.lasting(st);
    this.countdowns(st, dt);
    this.nowAndThen(dt);
    if (st.phase === 'intro') this.afresh();
    else if (this.blood && (st.phase === 'ko' || st.phase === 'finale' || st.phase === 'roundEnd')) this.severed(st.fighters[st.roundWinner === 0 ? 1 : 0].x);
    this.fear(st, dt);
    this.announce(st);
    if (this.voice.frame(dt) && !this.dull) this.mix.duck(3, 0.7, 0.5); // (in the hush the music is down already, and must stay there)
    const h = clamp01(this.heat / 2), [base, hot] = BED[this.stage] ?? BED[3];
    if (this.stage === 3) this.mix.frame(base * (1 - 0.35 * this.crowd) * (1 + 0.8 * this.worry), hot * Math.max(h * 0.55, this.crowd, 0.4 * this.worry));
    else this.mix.frame(base * (1 - 0.3 * h), hot * h);
  }

  /** The hall grows restless as somebody's health runs out: the murmur rises, and stirs once for each of them. */
  private fear(st: DuelState, dt: number) {
    let k = 0;
    if (st.phase === 'fight') st.fighters.forEach((f, i) => {
      const left = f.health / Math.max(1, f.maxHealth);
      k = Math.max(k, clamp01((0.4 - left) / 0.3));
      if (left < 0.25 && left > 0 && !this.stirred[i]) { this.stirred[i] = true; this.people('swell', 0.8, 3); }
    });
    this.worry += (k - this.worry) * (1 - Math.exp(-dt * 1.2));
  }

  /** The finale's silence: the music goes dull and far, the place holds its breath. */
  private hush(on: boolean) {
    if (on === this.dull) return;
    this.dull = on;
    this.audio.muffleMusic(on ? 1 : 0, on ? 0.5 : 0.25);
    // (the lid alone leaves the bass, which is most of the music's weight; the finale is over long before a minute is)
    this.audio.duckMusic(on ? 10 : 0, on ? 60 : 0, 0.4);
    this.mix.hush(on ? 0.12 : 1);
    if (on) this.crowd = 0;
  }

  private follow(i: 0 | 1, st: DuelState, f: FighterState, dt: number) {
    const s = this.sides[i], moved = Number.isFinite(s.x) ? f.x - s.x : 0, was = s.state;
    s.x = f.x; s.state = f.state;
    // How far they fall: the highest point since they left the floor.
    if (f.y > 0.02) s.top = Math.max(s.top, f.y); else if (was === f.state) s.top = 0;
    // ---- the parts of a move
    for (let k = 0; k < s.cues.length; k++) {
      const c = s.cues[k];
      // (a corrected state can be a little behind the news of the move)
      if (f.state !== 'attack' || f.move !== c.slot) { if (++c.wait > (c.on ? 2 : 6)) s.cues.splice(k--, 1); continue; }
      c.on = true; c.wait = 0;
      if (f.stateTicks < c.at) continue;
      s.cues.splice(k--, 1);
      if (f.stateTicks < c.at + 8) c.go(); // (else the news of it came too late)
    }
    if (st.hitstop > 0) return;
    // ---- footsteps: one for every half turn of the legs, which cover more ground the faster they go
    const v = Math.abs(f.vx), size = s.info.costume.height, afoot = f.y <= 0 && (f.state === 'walk' || f.state === 'dash' || f.state === 'backdash');
    if (afoot && Math.abs(moved) < 1) {
      if (f.state === 'walk') {
        const run = clamp01((v / size - 1) / 4.2), half = (size * (1.3 + 3.6 * run)) / 2;
        if (was !== 'walk') s.gone = half * 0.55;
        s.gone += Math.abs(moved);
        if (s.gone >= half) { s.gone %= half; this.step(i, f.x, 0.2 + 0.12 * run); }
      } else { s.gone += Math.abs(moved); if (s.gone > 1.35 * size) { s.gone = 0; this.step(i, f.x, 0.34); } }
    }
    if (f.state === 'getup' && was === 'down') { this.cloth(i, f.x, 0.3, true); this.step(i, f.x, 0.25); }
    if (f.state === 'stagger' || (f.state === 'dazed' && f.stateTicks > 6)) { s.gone += dt; if (s.gone > (f.state === 'dazed' ? 1.15 : 0.23)) { s.gone = 0; this.step(i, f.x, f.state === 'dazed' ? 0.22 : 0.3); } }
    // ---- sliding: on the back after a fall, on the feet when driven back
    const lying = f.state === 'down' || f.state === 'ko', shoved = f.state === 'hit' || f.state === 'block' || f.state === 'crouchBlock';
    if (f.y <= 0 && v > (lying ? 0.7 : 3.2) && (lying || shoved)) this.mix.keep(`slide${i}`, `slide_${this.floor}`, { g: clamp01(v / 9) * (lying ? 0.4 : 0.22) * this.weight(i), rate: 0.8 + v * 0.035, pan: this.pan(f.x, 0), room: 0.12 });
    if (f.state === 'hover') this.mix.keep(`hover${i}`, 'hover', { g: 0.2, pan: this.pan(f.x, f.y), room: 0.2 });
  }

  /** What goes on for a while: beams, swarms, storms, rockets in the air, things rolling, two fighters locked together. */
  private lasting(st: DuelState) {
    const kinds: Partial<Record<ProjectileKind, Projectile[]>> = {};
    for (const p of st.projectiles) (kinds[p.kind] ??= []).push(p);
    const keep = (kind: ProjectileKind, name: SoundName, g: number, rate = 1) => {
      for (const o of [0, 1] as const) {
        const all = kinds[kind]?.filter((p) => p.owner === o);
        if (all?.length) this.mix.keep(`${kind}${o}`, name, { g: g * Math.min(1.5, Math.sqrt(all.length)), rate, pan: this.pan(all.reduce((n, p) => n + p.x + (kind === 'beam' ? Math.sign(p.vx) * p.size * 0.5 : 0), 0) / all.length, 1), room: 0.25 });
      }
    };
    const crown = (o: number) => st.fighters[o].move === 'crownArt';
    if (kinds.beam) keep('beam', 'beam', kinds.beam.some((p) => crown(p.owner)) ? 0.85 : 0.6, kinds.beam.some((p) => crown(p.owner)) ? 0.75 : 1);
    if (kinds.swarm) keep('swarm', 'tiles', 0.28);
    if (kinds.hive) keep('hive', 'tiles', 0.65, 0.7);
    if (kinds.rocket) keep('rocket', 'rocket', 0.26);
    if (kinds.storm) keep('storm', 'storm', 0.6);
    if (kinds.blast) keep('blast', 'rocket', 0.22, 1.3);
    for (const p of st.props) if (p.kind === 'explosive' && p.state === 'flying' && Math.abs(p.vx) > 0.4) this.mix.keep(`roll${p.id}`, 'roll', { g: 0.12 + 0.35 * clamp01(Math.abs(p.vx) / 12), rate: 0.7 + Math.abs(p.vx) * 0.045, pan: this.pan(p.x, 0), room: 0.2 });
    if (st.clashTicks > 0) this.mix.keep('clash', 'grind', { g: 0.45 + 0.35 * Math.abs(st.clash), rate: 0.9 + 0.5 * (1 - Math.min(1, st.clashTicks / PROP_TIMES.clash)), pan: this.pan((st.fighters[0].x + st.fighters[1].x) / 2), room: 0.3 });
  }

  /** Shoves in a clash, fuses that spit faster, hazards that count down, and the heartbeat of the finale. */
  private countdowns(st: DuelState, dt: number) {
    this.shoveAt -= dt;
    if (st.clashTicks <= 0) this.shoved = 0;
    else if (Math.abs(st.clash - this.shoved) > 0.035 && this.shoveAt <= 0) {
      this.shoved = st.clash; this.shoveAt = 0.13;
      this.play('shove', (st.fighters[0].x + st.fighters[1].x) / 2, { g: 0.5, rank: 2 });
    }
    for (const p of st.props) {
      const n = p.kind === 'explosive' && p.state === 'flying' ? Math.floor(7 * Math.pow(p.ticks / PROP_TIMES.fuse, 1.6)) : p.state === 'warning' ? 100 + Math.floor((p.ticks / PROP_TIMES.warning) * 4) : -1, was = this.beeped.get(p.id) ?? -1;
      if (n === was) continue;
      this.beeped.set(p.id, n);
      if (n > 100 && n > was) this.play([{ s: 'pip', rate: 0.75 + (n - 100) * 0.12 }], this.twin(st, p.id) ? null : p.x, { g: 0.3, room: 0.15, rank: 3, loose: 0, key: 'pip', gap: 0.1 });
      else if (n >= 0 && n < 100 && n > was) this.play([{ s: 'fuse', rate: 0.9 + n * 0.05 }], p.x, { g: 0.3, room: 0.12, rank: 2, key: `fuse${p.id}`, gap: 0.05 });
    }
    const waiting = st.phase === 'finale' && st.fighters.some((f) => f.state === 'dazed') && !st.fighters.some((f) => f.state === 'attack' && f.move === 'finisher');
    if (!waiting) { this.beat = 0.5; return; }
    this.beat -= dt;
    if (this.beat <= 0) { this.beat = 0.98; this.play('heart', null, { g: 0.55, room: 0.25, rank: 4, loose: 0.3 }); }
  }

  /** The place itself, every few seconds. */
  private nowAndThen(dt: number) {
    if ((this.rustle -= dt) > 0 || this.dull) return;
    const r = Math.random(), hot = this.heat > 0.7, pan = Math.random() * 1.6 - 0.8;
    const [s, g, wait]: [Reaction | SoundName, number, number] =
      this.stage === 0 ? (hot && r < 0.35 ? ['farThunder', 0.3, 6] : r < 0.12 ? ['train', 0.16, 16] : ['drip', 0.12, 1.6])
      : this.stage === 1 ? (r < 0.12 ? ['collapse', hot ? 0.3 : 0.18, 9] : ['crackle', 0.14, 1.8])
      : this.stage === 2 ? (this.heat > 1.5 && r < 0.4 ? ['alarm', 0.12, 5] : r < 0.55 ? ['puff', hot ? 0.16 : 0.1, 3.5] : ['groan', 0.14, 7])
      : this.stage === 5 ? (hot && r < 0.3 ? ['farThunder', 0.28, 6] : r < 0.45 ? ['horn', 0.13, 14] : r < 0.7 ? ['groan', 0.11, 6] : ['drip', 0.12, 2])
      : this.stage === 4 ? (hot && r < 0.4 ? ['farThunder', 0.3, 6] : r < 0.6 ? ['groan', 0.12, 6] : ['train', 0.16, 14])
      : r < 0.7 ? ['applause', hot ? 0.24 : 0.12, 7] : ['cheer', hot ? 0.2 : 0.1, 6];
    this.rustle = wait * (0.6 + Math.random() * 0.9);
    this.mix.play([{ s }], { g, pan, room: 0.3, rank: 0, loose: 2 });
  }

  // -------------------------------------------------------------- the announcer

  /** Say what `cue` was given, now that the state it belongs to is here. */
  private announce(st: DuelState) {
    const call = this.call, w = st.roundWinner, last = this.roundsToWin - 1;
    this.call = '';
    // (whoever has struck already need not be told to)
    if (st.phase === 'finale' && st.fighters.some((f) => f.move === 'finisher')) this.voice.drop();
    switch (call) {
      case 'round': this.voice.say(last > 0 && st.fighters.every((f) => f.wins === last) ? 'Final round' : `Round ${COUNT[st.round] ?? st.round}`, 0.25); break;
      case 'fight': this.voice.say('Fight'); break;
      case 'ko': this.voice.say('Knockout', 0.5); break;
      case 'time': if (st.phase !== 'roundEnd') this.voice.say('Time'); else if (w === 2) this.voice.say('Nobody takes it', 0.3); break;
      case 'win': {
        if (w !== 0 && w !== 1) break;
        const f = st.fighters[w], name = this.sides[w].info.name, perfect = f.health >= f.maxHealth;
        this.voice.say(f.wins > last ? `${name} wins${perfect ? '. A perfect round' : ''}` : perfect ? `A perfect round for ${name}` : `${name} takes the round`, 0.8);
        break;
      }
    }
  }

  /** Moments of the match that game.ts announces. */
  cue(what: 'bell' | 'fight' | 'ko' | 'timeUp' | 'win' | 'thunder' | 'storm' | 'vane' | 'swish') {
    const go = (parts: Part[], g: number, room = 0.35) => this.play(parts, null, { g, room, rank: 4, loose: 0.3 });
    switch (what) {
      case 'bell': this.call = 'round'; go([{ s: 'bell' }], 0.5); break;
      case 'fight': this.call = 'fight'; go([{ s: 'go' }], 0.8); break;
      // (the last blow of the match has said it already)
      case 'ko': if (Math.abs(this.tick - this.ended) < 90) break; this.call = 'ko'; go([{ s: 'ko' }], 0.85, 0.45); this.mix.duck(6, 0.3, 0.8); break;
      case 'timeUp': this.call = 'time'; go([{ s: 'over' }], 0.4, 0.5); break;
      case 'win': this.call = 'win'; go([{ s: 'stomp', rate: 0.8 }], 0.6); this.people('applause', 0.8, 2, 3); break;
      case 'thunder': go([{ s: 'bolt' }], 0.6, 0.4); break;
      case 'storm': go([{ s: 'farThunder' }], 0.55, 0.3); break;
      case 'vane': go([{ s: 'vane', rate: 0.7 }, { s: 'bolt', g: 0.7 }], 0.6, 0.45); break;
      case 'swish': go([{ s: 'whooshL' }], 0.45, 0.2); break;
    }
  }
}

const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Loudness of the lightest blow, the heaviest, and the one that ends the match; then of blood: under a blow, a part cut off, the stump, and the part landing. */
const LOUD = { least: 0.5, most: 1, last: 2.2, wet: 0.75, cleave: 1.5, spurt: 0.4, lands: 0.9 };
