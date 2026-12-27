/**
 * The Crown Circuit: a run for one player. The hero they chose meets everybody
 * else once, in an order drawn for that run, on stages that take turns; then the
 * Crownholder, a rival of their own, in the Crown Hall. This file is the run
 * itself: who, where, how hard, what a win or a loss leads to, the numbers that
 * are kept, and what is saved. No screen, no clock, no chance but the seed, so
 * all of it can be tested. `view/hudladder.ts` draws the cards and `game.ts`
 * plays the bouts.
 */
import { ROSTER as FIGHTERS, FIGHTERS as ORIGINALS } from './config/fighters';
import { STAGE_LIST } from './config/stages';
import type { DuelEvent, DuelState, SideBoost } from './sim/types';

// ------------------------------------------------------------------ rules

/** Every bout is best of three. */
export const CIRCUIT_ROUNDS = 2;
/** Tries at one bout: the first, and one more. */
export const TRIES = 2;
/** The computer's skill (see sim/persona.ts: 0.25 easy, 0.6 normal, 1 hard) in the first bout, the last one before the final, and the final. */
export const SKILL_FIRST = 0.25, SKILL_LAST = 0.8, SKILL_FINAL = 0.9;

export interface Bout {
  /** Index into FIGHTERS, and into OUTFITS. */
  rival: number;
  outfit: number;
  stage: number;
  skill: number;
  final: boolean;
  /** What to say about the two of them. */
  line: string;
  /** The Crownholder's edge. It is written on the card. */
  boost: SideBoost | null;
}

/** How a bout that is over went. `score` is hero first; `tries` counts the losing one. */
export interface BoutResult { won: boolean; score: [number, number]; tries: number }

export interface RunStats {
  /** Fighting time in ticks (the clock of the rounds, not the cards between them). */
  ticks: number;
  roundsLost: number;
  bestCombo: number;
  /** The highest the style gauge has been, 0…100. */
  style: number;
}

export interface CircuitRun {
  hero: number;
  outfit: number;
  bouts: Bout[];
  /** The bout that comes next (or is on). */
  at: number;
  /** Tries at this bout that are used up. */
  tries: number;
  results: BoutResult[];
  stats: RunStats;
  state: 'on' | 'lost' | 'out' | 'crowned';
}

// ------------------------------------------------------------------ who meets whom

type Edge = 'health' | 'meter';
const EDGE: Record<Edge, { boost: SideBoost; text: string }> = {
  health: { boost: { health: 1.2 }, text: '20% more health than usual' },
  meter: { boost: { meter: 1.5 }, text: 'The Crown meter fills 50% faster' },
};

/** For each hero: who holds the crown they came for, what the holder has extra, and why it is personal. */
export const CROWNHOLDERS: Record<string, { rival: string; edge: Edge; line: string }> = {
  ironroot: { rival: 'ramjack', edge: 'health', line: 'Ramjack drilled into Ironroot’s mountain for the metal in that suit. Tonight the mountain wants it back.' },
  zephyra: { rival: 'foldwalker', edge: 'meter', line: 'Nobody has ever caught Zephyra. Foldwalker says he never tried: he was waiting at the finish.' },
  helia: { rival: 'thunderhead', edge: 'health', line: 'Sun or storm, Halden has argued about it for years. Whoever leaves with the crown sets the forecast.' },
  foldwalker: { rival: 'tessel', edge: 'meter', line: 'Tessel has mapped every shortcut he ever took. He is about to need a new one.' },
  tessel: { rival: 'ramjack', edge: 'health', line: 'She drew the first plans for that armour. He kept the plans, kept the armour, and kept the crown.' },
  ramjack: { rival: 'ironroot', edge: 'health', line: 'The one thing in Halden the Engine could never push over, and it is wearing the crown.' },
  thunderhead: { rival: 'helia', edge: 'meter', line: 'Every herd of clouds he has driven to Halden broke up over the same roof. Hers.' },
  highwire: { rival: 'thunderhead', edge: 'health', line: 'She rigs the masts and he brings them down in a night. This time she is waiting at the top of one.' },
};

/** A line for every other pairing, whichever of the two is the player. Keys: both ids in alphabetical order. */
const PAIRS: Record<string, string> = {
  'foldwalker|helia': 'She sees the whole city from up there. The one thing she keeps losing sight of is him.',
  'foldwalker|ironroot': 'One has not moved in years. The other has never been seen arriving.',
  'foldwalker|ramjack': 'Six rockets, one target, and the target is already behind the launcher.',
  'foldwalker|tessel': 'Her tether needs somebody to stay put. Good luck with that one.',
  'foldwalker|thunderhead': 'Two of the longest reaches on the Circuit. Somebody has to step in first.',
  'foldwalker|zephyra': 'Blink and you miss her. Blink again and you have missed them both.',
  'helia|ironroot': 'Sunlight against stone. The stone has had more practice at waiting.',
  'helia|ramjack': 'They both fly, in a way. Only one of them needs to refuel.',
  'helia|tessel': 'Hard light against the real thing, and neither thinks much of the other’s.',
  'helia|thunderhead': 'He brings the clouds and she burns them off. Bring a coat and a hat.',
  'helia|zephyra': 'Two who like the air, and it is about to get crowded up there.',
  'helia|highwire': 'One of them needs a line to stay up there. Guess who has read the safety manual.',
  'highwire|ironroot': 'She has climbed taller things than him. None of them swung back.',
  'highwire|ramjack': 'A hook, a cable and a very heavy engine. That is an ordinary Tuesday at the docks.',
  'highwire|tessel': 'Two lines, two spools, one ring. Somebody is going home in a knot.',
  'highwire|thunderhead': 'Steel cable, copper braid, lightning. Her insurers are watching from home.',
  'highwire|zephyra': 'The two quickest ways across a Halden rooftop, and they are about to collide.',
  'foldwalker|highwire': 'She anchors every step before she takes it. He leaves the steps out.',
  'ironroot|ramjack': 'Rock and engine. The front row has been moved back, and then moved back again.',
  'ironroot|tessel': 'She has caught cars with that tether. Tonight she tries it on a mountain.',
  'ironroot|thunderhead': 'Lightning goes for the tallest thing around. That would be Ironroot.',
  'ironroot|zephyra': 'She will land ten before he lands one. He is counting on the one.',
  'ramjack|tessel': 'An engineer and an engine. One of them knows where the off switch is.',
  'ramjack|thunderhead': 'A steel suit in a thunderstorm. His mechanics have asked us not to comment.',
  'ramjack|zephyra': 'His rockets are quick. She has been outrunning quick since she was nine.',
  'tessel|thunderhead': 'He marks the ground, she tiles it. There will not be much floor left to stand on.',
  'tessel|zephyra': 'If the tether lands, the race is over. If it does not, there never was one.',
  'thunderhead|zephyra': 'A gale and a storm share the sky for one night. The roof is insured.',
};

/** What the presenter says when the crown is broken. */
const ENDINGS: Record<string, string[]> = {
  ironroot: ['The crown cracked first. Ironroot did not.', 'He carried the pieces up the mountain and set them where the drill had stood.', 'They say the quarry is quiet now. Nobody has been up to check.'],
  zephyra: ['For once the crowd saw where she went: straight up the steps to the crown.', 'She wore it one lap around the Hall and threw it to the back row.', 'By the time it was caught, Zephyra was over the rooftops.', 'The gate count says she never left.'],
  helia: ['The roof of the Hall was opened for the ceremony. She had asked for daylight.', 'It was past midnight. It got light anyway.', 'Halden has had nine clear mornings since, and nobody dares to complain.'],
  foldwalker: ['The crown was on its stand, then it was not, and the doors never opened.', 'He sent a card from a town that is not on any map: thank you for the hat.', 'The Circuit has put up a second stand, in case he brings it back.', 'So far it has only gone missing too.'],
  tessel: ['She took the crown apart on the winner’s table, in front of the cameras.', 'By morning it was a hundred small lights, one on every dark corner of Broken Avenue.', 'The Circuit asked for its crown back. She sent them the wiring diagram.'],
  ramjack: ['Four punches for the title and a fifth for the photographers.', 'The crown would not fit over the helmet, so he welded it on.', 'It whistles at full throttle. You can hear the champion of Halden three streets away.', 'People have started to wave.'],
  thunderhead: ['The storm waited outside the whole night, like a good dog.', 'When he came out with the crown, it rained on everybody except him.', 'He hung it on top of the vane. It points wherever the weather is going next.'],
  highwire: ['She did not take the stairs down. She took a cable to the roof, and the crown went with her.', 'It hangs from the highest mast in Halden now, bolted on, with a red lamp inside for the airships.', 'The Circuit sent a man up to fetch it. He waved, and asked for a ladder.'],
};

const idOf = (n: number): string | undefined => FIGHTERS[n]?.variant ?? FIGHTERS[n]?.id;
const nameOf = (n: number) => FIGHTERS[n]?.name ?? 'the rival';

/** Who holds the crown against this hero. A hero without a line in the table gets somebody from the other half of the roster. */
export function crownholderOf(hero: number): { rival: number; edge: Edge; line: string } {
  const n = FIGHTERS.length, entry = CROWNHOLDERS[FIGHTERS[hero]?.id ?? ''], rival = entry ? FIGHTERS.findIndex((f) => f.id === entry.rival) : -1;
  if (entry && rival >= 0 && rival !== hero) return { rival, edge: entry.edge, line: FIGHTERS[hero]?.variant ? nameOf(hero) + ' faces ' + nameOf(rival) + ' for the crown.' : entry.line };
  const other = (hero + Math.max(1, Math.floor(n / 2))) % n;
  return { rival: other, edge: 'meter', line: `${nameOf(other)} has the crown. ${nameOf(hero)} has come a long way to ask for it.` };
}

/** The presenter's line for an ordinary bout. */
export function pairLine(a: number, b: number): string {
  const key = [idOf(a) ?? '', idOf(b) ?? ''].sort().join('|');
  const [p, q] = [Math.min(a, b), Math.max(a, b)];
  return PAIRS[key] ?? `${nameOf(p)} and ${nameOf(q)} have never settled this. The Hall has a clock and a bell for that.`;
}

/** Is there a line written for this pairing, or only the general one? */
export const hasPairLine = (a: number, b: number) => [idOf(a) ?? '', idOf(b) ?? ''].sort().join('|') in PAIRS;

export function endingOf(hero: number): string[] {
  return ENDINGS[idOf(hero) ?? ''] ?? [`${nameOf(hero)} broke the crown, and the Hall stood up as one.`, 'The pieces are still being counted. There seem to be more of them than there was crown.', 'Whoever wants it next knows who to ask.'];
}

/** The Crownholder's edge in words, for the cards. */
export const edgeText = (b: SideBoost | null) => (!b ? '' : (b.health ?? 1) > 1 ? EDGE.health.text : EDGE.meter.text);

// ------------------------------------------------------------------ the draw

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rnd: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

/** Skill of bout `i` out of `n` before the final: slow to rise at first. */
export function skillOf(i: number, n: number): number {
  const t = n > 1 ? Math.max(0, Math.min(1, i / (n - 1))) : 0;
  return Math.round((SKILL_FIRST + (SKILL_LAST - SKILL_FIRST) * t ** 1.2) * 100) / 100;
}

/** The same in lamps, 1…5, for the card. */
export const lampsOf = (skill: number) => 1 + Math.round(4 * Math.max(0, Math.min(1, (skill - SKILL_FIRST) / (SKILL_FINAL - SKILL_FIRST))));

/** The final is always in the Crown Hall. */
export const finalStage = () => { const i = STAGE_LIST.findIndex((s) => s.name === 'Crown Hall'); return i >= 0 ? i : STAGE_LIST.length - 1; };

/** Draw a run for this hero. The same seed gives the same run. */
export function newRun(hero: number, outfit: number, seed: number): CircuitRun {
  const rnd = random(seed), holder = crownholderOf(hero), hall = finalStage();
  const order = shuffle(ORIGINALS.map((_, i) => i).filter((i) => ORIGINALS[i].id !== FIGHTERS[hero]?.id), rnd);
  // The Crownholder is met on the way too, but not just before the final.
  const late = order.indexOf(holder.rival), early = Math.max(1, order.length - 2);
  if (late >= early) { const to = Math.floor(rnd() * early); [order[late], order[to]] = [order[to], order[late]]; }
  const others = STAGE_LIST.map((_, i) => i).filter((i) => i !== hall), stages = shuffle(others.length ? others : [hall], rnd);
  const bouts: Bout[] = order.map((rival, i) => ({ rival, outfit: 0, stage: stages[i % stages.length], skill: skillOf(i, order.length), final: false, line: pairLine(hero, rival), boost: null }));
  bouts.push({ rival: holder.rival, outfit: 1, stage: hall, skill: SKILL_FINAL, final: true, line: holder.line, boost: EDGE[holder.edge].boost });
  return { hero, outfit, bouts, at: 0, tries: 0, results: [], stats: { ticks: 0, roundsLost: 0, bestCombo: 0, style: 0 }, state: 'on' };
}

// ------------------------------------------------------------------ the run

export const boutOf = (run: CircuitRun): Bout => run.bouts[Math.min(run.at, run.bouts.length - 1)];
export const boutsWon = (run: CircuitRun) => run.results.filter((r) => r.won).length;

/** One tick of a bout: the numbers of the run. `side` is the hero's. */
export function tally(run: CircuitRun, state: DuelState, events: readonly DuelEvent[], side: 0 | 1) {
  const s = run.stats, me = state.fighters[side];
  if (state.phase === 'fight') s.ticks++;
  if (me.combo > s.bestCombo) s.bestCombo = me.combo;
  if (me.style > s.style) s.style = me.style;
  for (const e of events) if (e.type === 'roundEnd' && e.winner === 1 - side) s.roundsLost++;
}

/**
 * A bout is over. A win leads to the next one, or to the crown ('crowned'). The
 * first loss leaves the choice to try again ('lost'); the second ends the run ('out').
 */
export function finishBout(run: CircuitRun, won: boolean, score: [number, number]): CircuitRun['state'] {
  if (run.state !== 'on') return run.state;
  run.tries++;
  run.results[run.at] = { won, score, tries: run.tries };
  if (won) { run.at++; run.tries = 0; run.state = run.at >= run.bouts.length ? 'crowned' : 'on'; }
  else run.state = run.tries < TRIES ? 'lost' : 'out';
  return run.state;
}

/** Take the second try. False if there is none to take. */
export function retryBout(run: CircuitRun): boolean {
  if (run.state !== 'lost') return false;
  run.state = 'on';
  return true;
}

/** Leave the second try and end the run here. */
export function endRun(run: CircuitRun) { if (run.state === 'lost' || run.state === 'on') run.state = 'out'; }

/** Fighting time as minutes and seconds. */
export function clockText(ticks: number): string {
  const s = Math.floor(ticks / 60);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ what is saved

/** Where it goes: loadGameData / saveGameData('duel', RECORD_KEY) in platform/storage.ts. */
export const RECORD_KEY = 'circuit';

export interface HeroRecord extends RunStats {
  /** Bouts won in the best run, out of how many. */
  won: number;
  of: number;
  /** Has broken the crown at least once. It stays, whatever comes later. */
  champion: boolean;
}
export interface CircuitRecord {
  v: 1;
  /** Runs played to their end, won or lost. */
  runs: number;
  /** By fighter id, so that a new hero in the roster changes nobody's record. */
  heroes: Record<string, HeroRecord>;
}

const count = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);

/** Whatever was stored, made safe. Anything unreadable starts empty. */
export function readRecord(raw: unknown): CircuitRecord {
  const out: CircuitRecord = { v: 1, runs: 0, heroes: {} }, r = raw as Partial<CircuitRecord> | null;
  if (!r || typeof r !== 'object' || r.v !== 1) return out;
  out.runs = count(r.runs);
  if (r.heroes && typeof r.heroes === 'object') {
    for (const [id, h] of Object.entries(r.heroes)) {
      if (!h || typeof h !== 'object' || !/^[a-z0-9-]{1,32}$/.test(id)) continue;
      out.heroes[id] = { won: count(h.won, 99), of: count(h.of, 99), champion: h.champion === true, ticks: count(h.ticks), roundsLost: count(h.roundsLost), bestCombo: count(h.bestCombo), style: count(h.style, 100) };
    }
  }
  return out;
}

/** The better run: the crown, then more bouts won, then fewer rounds lost, then less time. */
function better(a: HeroRecord, b: HeroRecord): boolean {
  if ((a.won >= a.of) !== (b.won >= b.of)) return a.won >= a.of;
  return a.won !== b.won ? a.won > b.won : a.roundsLost !== b.roundsLost ? a.roundsLost < b.roundsLost : a.ticks < b.ticks;
}

/**
 * The record with this run in it. `record` is what was saved before the run
 * began. Save the answer after every bout: a run that is left half way still
 * counts for the hero's best; `runs` only counts those that are over. `best`
 * says whether this run is the hero's best result.
 */
export function addRun(record: CircuitRecord, run: CircuitRun): { record: CircuitRecord; best: boolean } {
  const over = run.state === 'out' || run.state === 'crowned', id = idOf(run.hero), won = boutsWon(run);
  const next: CircuitRecord = { v: 1, runs: record.runs + (over ? 1 : 0), heroes: { ...record.heroes } };
  if (!id || (!won && !over)) return { record: next, best: false };
  const was = record.heroes[id], now: HeroRecord = { ...run.stats, style: Math.round(run.stats.style), won, of: run.bouts.length, champion: run.state === 'crowned' || !!was?.champion };
  const best = !was || better(now, was);
  next.heroes[id] = best ? now : { ...was, champion: now.champion };
  return { record: next, best };
}

export const isChampion = (record: CircuitRecord, hero: number) => !!record.heroes[idOf(hero) ?? '']?.champion;
