/**
 * The Crown Circuit: a run for one player. The hero they chose meets everybody
 * else once, in an order drawn for that run, on stages that take turns. One of
 * them is the hero's rival: they are introduced before the run, met half way up,
 * and wait at the top as the Crownholder, in the Crown Hall, for a longer fight
 * with an edge of their own. Whoever has broken a crown can play the second
 * season, which is harder from the first bout. This file is the run itself: who,
 * where, how hard, what a win or a loss leads to, the numbers that are kept, what
 * they unlock, and what is saved. No screen, no clock, no chance but the seed, so
 * all of it can be tested. `view/hudladder.ts` draws the cards and `game.ts`
 * plays the bouts.
 */
import { ROSTER as FIGHTERS, FIGHTERS as ORIGINALS, OUTFITS } from './config/fighters';
import { STAGE_LIST } from './config/stages';
import type { DuelEvent, DuelState, SideBoost } from './sim/types';

// ------------------------------------------------------------------ rules

/** An ordinary bout is best of three; the one for the crown is best of five. */
export const CIRCUIT_ROUNDS = 2, FINAL_ROUNDS = 3;
/** Tries at one bout: the first, and one more. */
export const TRIES = 2;

export type Season = 1 | 2;
type Edge = 'health' | 'meter';
interface SeasonRules {
  /** The computer's skill (see sim/persona.ts: 0.25 easy, 0.6 normal, 1 hard) in the first bout, the last one before the final, and the final. */
  first: number; last: number; final: number;
  /** What a Crownholder has more of than anybody else: a lot of what they are known for (their `edge`), and some of the other. */
  strong: Record<Edge, number>;
  some: Record<Edge, number>;
}
export const SEASONS: Record<Season, SeasonRules> = {
  1: { first: 0.25, last: 0.8, final: 0.9, strong: { health: 1.3, meter: 1.6 }, some: { health: 1.15, meter: 1.25 } },
  2: { first: 0.55, last: 0.95, final: 1, strong: { health: 1.45, meter: 2 }, some: { health: 1.3, meter: 1.5 } },
};

export interface Bout {
  /** Who is in the other corner: index into FIGHTERS, and into OUTFITS. */
  rival: number;
  outfit: number;
  stage: number;
  skill: number;
  /** Rounds to win it. */
  rounds: number;
  /** The first meeting with the hero's rival, half way up. */
  first: boolean;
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
  season: Season;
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

interface Rivalry {
  rival: string;
  /** What this Crownholder has most of. */
  edge: Edge;
  /** Why they are in the way: said before the run begins. */
  before: string;
  /** The first meeting, half way up. */
  meet: string;
  /** The final. */
  line: string;
}

/** For each hero (by variant where there is one): who holds the crown they came for, and why it is personal. */
export const CROWNHOLDERS: Record<string, Rivalry> = {
  ironroot: { rival: 'ramjack', edge: 'health', before: 'Ramjack wants the rest of the mountain, and Ironroot is what stands on it.', meet: 'Ramjack has come down a few steps to see what the drill missed.', line: 'Ramjack drilled into Ironroot’s mountain for the metal in that suit. Tonight the mountain wants it back.' },
  zephyra: { rival: 'foldwalker', edge: 'meter', before: 'Foldwalker keeps turning up at the end of every race she wins, already sitting down.', meet: 'He says he only came to watch her run. He is standing in the ring.', line: 'Nobody has ever caught Zephyra. Foldwalker says he never tried: he was waiting at the finish.' },
  helia: { rival: 'thunderhead', edge: 'health', before: 'Thunderhead has promised Halden a winter without a single morning in it.', meet: 'The barometer fell when she walked in. He would like her to notice that.', line: 'Sun or storm, Halden has argued about it for years. Whoever leaves with the crown sets the forecast.' },
  foldwalker: { rival: 'tessel', edge: 'meter', before: 'Tessel has put a small light on every door he uses, and she is nearly out of doors.', meet: 'She has left one way out of this ring open. It is not the one he thinks.', line: 'Tessel has mapped every shortcut he ever took. He is about to need a new one.' },
  tessel: { rival: 'ramjack', edge: 'health', before: 'Ramjack tells everybody he built that suit alone. She still has the drawings, and her name is on them.', meet: 'She came to look at the armour up close. Three things on it are already loose.', line: 'She drew the first plans for that armour. He kept the plans, kept the armour, and kept the crown.' },
  ramjack: { rival: 'ironroot', edge: 'health', before: 'Ironroot has broken every machine that was sent up the mountain. Ramjack sent all of them.', meet: 'Full throttle, straight ahead, and Ironroot has not so much as leaned.', line: 'The one thing in Halden the Engine could never push over, and it is wearing the crown.' },
  thunderhead: { rival: 'helia', edge: 'meter', before: 'Helia has cancelled eleven of his storms, and he remembers the name of each.', meet: 'He brought a small cloud, to be polite. It lasted until she looked at it.', line: 'Every herd of clouds he has driven to Halden broke up over the same roof. Hers.' },
  highwire: { rival: 'thunderhead', edge: 'health', before: 'Thunderhead has struck the same mast nine times, and she has climbed up to mend it nine times.', meet: 'She has brought him the bill for the masts. It is a long one.', line: 'She rigs the masts and he brings them down in a night. This time she is waiting at the top of one.' },
  strait: { rival: 'ironroot', edge: 'health', before: 'Every gym in Halden has the same poster on its wall: Ironroot, still standing.', meet: 'Strait’s corner has one piece of advice: hit it, and then hit it again.', line: 'Strait has put down everything that ever swung back. Ironroot has never been put down by anything.' },
  quip: { rival: 'foldwalker', edge: 'meter', before: 'Foldwalker once walked out in the middle of Quip’s best line, through a wall.', meet: 'Quip has rewritten the ending of that line and would like him to hear it.', line: 'Quip can get a rise out of anybody in Halden. The Void Emperor has yet to blink.' },
  raze: { rival: 'highwire', edge: 'meter', before: 'Highwire’s cable is the only thing in Halden that Raze has failed to cut.', meet: 'One talon, one cable, and a very quiet front row.', line: 'She is up there with the crown on a hook and the cable drawn tight. Raze has sharpened everything.' },
  kiln: { rival: 'helia', edge: 'health', before: 'Helia lit the fire that Kiln was baked in, and never came back to put it out.', meet: 'She asks whether he is still warm. The floor under him answers.', line: 'She is the only fire hotter than his own. One of them is going to have to go out.' },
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

/** The hero's rival, who holds the crown. A hero without an entry in the table gets somebody from the other half of the roster. */
export function crownholderOf(hero: number): Omit<Rivalry, 'rival'> & { rival: number } {
  const n = FIGHTERS.length, entry = CROWNHOLDERS[idOf(hero) ?? ''], rival = entry ? ORIGINALS.findIndex((f) => f.id === entry.rival) : -1;
  if (entry && rival >= 0 && rival !== hero) return { ...entry, rival };
  const other = (hero + Math.max(1, Math.floor(n / 2))) % n, [me, them] = [nameOf(hero), nameOf(other)];
  return { rival: other, edge: 'meter', before: `${them} has the crown, and has let ${me} know about it.`, meet: `${them} wanted a closer look at ${me} before the final.`, line: `${them} has the crown. ${me} has come a long way to ask for it.` };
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

const more = (v = 1) => Math.round((v - 1) * 100);
/** What is special about the final, in words, for the cards. Empty for an ordinary bout. */
export const edgesOf = (b: Bout): string[] => (b.boost ? [`${more(b.boost.health)}% more health`, `Crown meter fills ${more(b.boost.meter)}% faster`, `First to ${b.rounds} rounds`] : []);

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
export function skillOf(i: number, n: number, season: Season = 1): number {
  const t = n > 1 ? Math.max(0, Math.min(1, i / (n - 1))) : 0, { first, last } = SEASONS[season];
  return Math.round((first + (last - first) * t ** 1.2) * 100) / 100;
}

/** The same in lamps, 1…5, for the card. The scale is that of the first season; the second is off the end of it. */
export const lampsOf = (skill: number) => 1 + Math.round(4 * Math.max(0, Math.min(1, (skill - SEASONS[1].first) / (SEASONS[1].final - SEASONS[1].first))));

/** The final is always in the Crown Hall. */
export const finalStage = () => { const i = STAGE_LIST.findIndex((s) => s.name === 'Crown Hall'); return i >= 0 ? i : STAGE_LIST.length - 1; };

/** Draw a run for this hero. The same seed gives the same run, and the same way up in both seasons. */
export function newRun(hero: number, outfit: number, seed: number, season: Season = 1): CircuitRun {
  const rnd = random(seed), holder = crownholderOf(hero), hall = finalStage(), rules = SEASONS[season];
  const order = shuffle(ORIGINALS.map((_, i) => i).filter((i) => ORIGINALS[i].id !== FIGHTERS[hero]?.id), rnd);
  // The rival is met for the first time half way up.
  const half = Math.floor(order.length / 2), was = order.indexOf(holder.rival);
  if (was >= 0) order[was] = order[half];
  order[half] = holder.rival;
  const others = STAGE_LIST.map((_, i) => i).filter((i) => i !== hall), stages = shuffle(others.length ? others : [hall], rnd);
  const bouts: Bout[] = order.map((rival, i) => ({ rival, outfit: 0, stage: stages[i % stages.length], skill: skillOf(i, order.length, season), rounds: CIRCUIT_ROUNDS, first: i === half, final: false, line: i === half ? holder.meet : pairLine(hero, rival), boost: null }));
  const boost: SideBoost = { ...rules.some, [holder.edge]: rules.strong[holder.edge] };
  bouts.push({ rival: holder.rival, outfit: CROWN_OUTFIT, stage: hall, skill: rules.final, rounds: FINAL_ROUNDS, first: false, final: true, line: holder.line, boost });
  return { hero, outfit, season, bouts, at: 0, tries: 0, results: [], stats: { ticks: 0, roundsLost: 0, bestCombo: 0, style: 0 }, state: 'on' };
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
/** What stays with the player for good, besides the crowns. */
export type TitleId = 'spotless' | 'knock' | 'twice';
export const TITLES: { id: TitleId; name: string; how: string }[] = [
  { id: 'spotless', name: 'Spotless', how: 'Break the crown without losing a bout' },
  { id: 'knock', name: 'One Knock', how: 'Beat the Crownholder at the first try' },
  { id: 'twice', name: 'Twice Crowned', how: 'Break the crown of the second season' },
];

/** `second` and `titles` came later: a record without them is an older one, and reads as one with none. */
export interface CircuitRecord {
  v: 1;
  /** Runs played to their end, won or lost, in either season. */
  runs: number;
  /** The first season, by fighter id, so that a new hero in the roster changes nobody's record. */
  heroes: Record<string, HeroRecord>;
  /** The same for the second season. */
  second: Record<string, HeroRecord>;
  titles: TitleId[];
}

const count = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);

function readHeroes(raw: unknown): Record<string, HeroRecord> {
  const out: Record<string, HeroRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, h] of Object.entries(raw as Record<string, Partial<HeroRecord> | null>)) {
    if (!h || typeof h !== 'object' || !/^[a-z0-9-]{1,32}$/.test(id)) continue;
    out[id] = { won: count(h.won, 99), of: count(h.of, 99), champion: h.champion === true, ticks: count(h.ticks), roundsLost: count(h.roundsLost), bestCombo: count(h.bestCombo), style: count(h.style, 100) };
  }
  return out;
}

/** Whatever was stored, made safe. Anything unreadable starts empty. */
export function readRecord(raw: unknown): CircuitRecord {
  const r = raw as Partial<CircuitRecord> | null;
  if (!r || typeof r !== 'object' || r.v !== 1) return { v: 1, runs: 0, heroes: {}, second: {}, titles: [] };
  const titles: unknown[] = Array.isArray(r.titles) ? r.titles : [];
  return { v: 1, runs: count(r.runs), heroes: readHeroes(r.heroes), second: readHeroes(r.second), titles: TITLES.map((t) => t.id).filter((id) => titles.includes(id)) };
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
  const next: CircuitRecord = { v: 1, runs: record.runs + (over ? 1 : 0), heroes: { ...record.heroes }, second: { ...record.second }, titles: titlesWith(record, run) };
  if (!id || (!won && !over)) return { record: next, best: false };
  const list = run.season === 2 ? next.second : next.heroes, was = list[id];
  const now: HeroRecord = { ...run.stats, style: Math.round(run.stats.style), won, of: run.bouts.length, champion: run.state === 'crowned' || !!was?.champion };
  const best = !was || better(now, was);
  list[id] = best ? now : { ...was, champion: now.champion };
  return { record: next, best };
}

/** The titles after this run: those there were, and what it has earned if it reached the crown. */
function titlesWith(record: CircuitRecord, run: CircuitRun): TitleId[] {
  if (run.state !== 'crowned') return record.titles;
  const earned: Record<TitleId, boolean> = { spotless: run.results.every((r) => r.tries === 1), knock: run.results[run.results.length - 1].tries === 1, twice: run.season === 2 };
  return TITLES.map((t) => t.id).filter((id) => earned[id] || record.titles.includes(id));
}

/** The hero's best run of a season. */
export const recordOf = (record: CircuitRecord, hero: number, season: Season = 1): HeroRecord | undefined => (season === 2 ? record.second : record.heroes)[idOf(hero) ?? ''];

/** Has this hero broken a crown, in either season? */
export const isChampion = (record: CircuitRecord, hero: number) => !!recordOf(record, hero)?.champion || !!recordOf(record, hero, 2)?.champion;

// ------------------------------------------------------------------ what it unlocks

/** The outfit the Crownholder wears. Each hero wins it by breaking the crown; all the others are open from the start. */
export const CROWN_OUTFIT = 1;

/** The second season opens with the first crown, whoever broke it. */
export const seasonOpen = (record: CircuitRecord) => FIGHTERS.some((_, i) => isChampion(record, i));

/** May the player on this device choose this outfit? What somebody else has chosen is never asked, only shown. */
export const outfitOpen = (record: CircuitRecord, hero: number, outfit: number) => outfit !== CROWN_OUTFIT || isChampion(record, hero);

/** The next open outfit in that direction. */
export function nextOutfit(record: CircuitRecord, hero: number, from: number, step: 1 | -1): number {
  const n = OUTFITS.length;
  for (let i = 1; i < n; i++) { const o = (((from + step * i) % n) + n) % n; if (outfitOpen(record, hero, o)) return o; }
  return from;
}

/** How to earn an outfit, or null if it is open. */
export const outfitLock = (record: CircuitRecord, hero: number, outfit: number): string | null => (outfitOpen(record, hero, outfit) ? null : `${OUTFITS[outfit]?.name ?? 'This outfit'} is locked: win the Crown Circuit as ${nameOf(hero)}`);

export interface Unlock { kind: 'Outfit' | 'Season' | 'Title'; name: string; text: string }

/** What a run has opened: `before` is the record it began with, `after` the one it left. */
export function newUnlocks(before: CircuitRecord, after: CircuitRecord, hero: number): Unlock[] {
  const out: Unlock[] = [];
  if (isChampion(after, hero) && !isChampion(before, hero)) out.push({ kind: 'Outfit', name: OUTFITS[CROWN_OUTFIT].name, text: `The Crownholder’s cloth, now for ${nameOf(hero)}` });
  if (seasonOpen(after) && !seasonOpen(before)) out.push({ kind: 'Season', name: 'Second season', text: 'The same way up, and nobody goes easy on you' });
  for (const t of TITLES) if (after.titles.includes(t.id) && !before.titles.includes(t.id)) out.push({ kind: 'Title', name: t.name, text: t.how });
  return out;
}

/** What is still to be won with this hero, for the card before a run. */
export function stillToWin(record: CircuitRecord, hero: number): string[] {
  return [
    ...(isChampion(record, hero) ? [] : [`the ${OUTFITS[CROWN_OUTFIT].name} outfit`]),
    ...(seasonOpen(record) ? [] : ['a harder second season']),
    ...TITLES.filter((t) => !record.titles.includes(t.id) && (t.id !== 'twice' || seasonOpen(record))).map((t) => `“${t.name}” (${t.how[0].toLowerCase()}${t.how.slice(1)})`),
  ];
}

// ------------------------------------------------------------------ how far they are

export interface Progress { crowns: number; of: number; best: HeroRecord | null; titles: string[] }

/** All of it at a glance, for the home page. */
export function progressOf(record: CircuitRecord): Progress {
  let best: HeroRecord | null = null;
  for (const r of [...Object.values(record.heroes), ...Object.values(record.second)]) if (!best || better(r, best)) best = r;
  return { crowns: FIGHTERS.filter((_, i) => isChampion(record, i)).length, of: FIGHTERS.length, best, titles: TITLES.filter((t) => record.titles.includes(t.id)).map((t) => t.name) };
}

/** The same in words: a line for a button, a shorter one for a small screen, and the whole of it. */
export function progressText(record: CircuitRecord): { text: string; short: string; full: string } {
  const p = progressOf(record), n = p.titles.length, rest = [p.best ? `best ${p.best.won}/${p.best.of}` : 'no run yet', ...(n ? [`${n} ${n === 1 ? 'title' : 'titles'}`] : [])].join(' · ');
  return {
    text: `${p.crowns}/${p.of} crowns · ${rest}`, short: `${p.crowns}/${p.of} · ${rest}`,
    full: `Crowns broken with ${p.crowns} of ${p.of} fighters. ${p.best ? `Best run: ${p.best.won} of ${p.best.of} bouts.` : 'No run yet.'} Titles: ${n ? p.titles.join(', ') : 'none yet'}.`,
  };
}
