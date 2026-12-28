/**
 * The Crownbreakers roster. Plain data (no 3D or simulation code), so the home
 * page can list fighters without loading the game.
 *
 * Eight original heroes of the city of Halden meet in the Crown Circuit, where
 * whoever breaks the champion's crown wears it next. This file is the single
 * source for who they are; `sim/moves.ts` gives the moves their frame data and
 * `view/` their look.
 */
import type { LookGroup } from '../../../platform/types';

export type FighterId = 'ironroot' | 'zephyra' | 'helia' | 'foldwalker' | 'tessel' | 'ramjack' | 'thunderhead' | 'highwire';

/** The four guests: fighters who share another's stance, build and rig but have moves of their own. */
export type GuestId = 'strait' | 'quip' | 'raze' | 'kiln';
/** Whose moves: every fighter on the roster has a table of their own (sim/moves.ts) under this name. */
export type MoveKey = FighterId | GuestId;
export const moveKey = (f: { id: FighterId; variant?: GuestId }): MoveKey => f.variant ?? f.id;

/** What a special does; the simulation implements it, the view draws it. */
export interface SpecialInfo {
  name: string;
  /** One line for the move list. */
  blurb: string;
}

/**
 * How a hero is dressed. The body is a real sculpted figure. The suit's cloth
 * is painted onto it; everything else (boots, gloves, belt, collar, armour,
 * cape, mask, weapon) is real geometry worn over it.
 */
export interface Costume {
  /** Which body model. */
  body: 'male' | 'female';
  /** Overall size against the standard body, and how much broader the upper body is. */
  height: number;
  bulk: number;
  /** Length of the trunk against the legs (less than 1 = long legs), and the size of head and hands. 1 when left out. */
  trunk?: number;
  head?: number;
  hands?: number;
  skin: 'light' | 'dark';
  /** Hair piece that fits the body (see scripts/build-duel-heroes.mjs), or bald under a helmet. */
  hair: 'buzzed' | 'parted' | 'long' | 'buns' | 'none';
  beard?: boolean;
  hairColor: string;
  /** What covers the face: an eye mask, a cowl that leaves the jaw free, a visor band, or a full helmet. */
  mask: 'domino' | 'cowl' | 'visor' | 'helmet' | 'none';
  /** What hangs from the shoulders. */
  cape: 'full' | 'half' | 'scarf' | 'none';
  /** Bare arms (suit ends at the shoulder) or covered. */
  sleeves: boolean;
  /** Chest emblem, in the accent colour. */
  emblem: 'peaks' | 'gust' | 'sun' | 'fold' | 'hex' | 'piston' | 'squall' | 'hook';
  /** Lines over the suit. */
  pattern: 'strata' | 'streaks' | 'rays' | 'stars' | 'hexes' | 'plates' | 'tattoos' | 'rigger';
  /** Armour worn over the suit: none, shoulder pads and gauntlets, or a full set with chest plate and greaves. */
  armor: 'none' | 'light' | 'heavy';
  /** Boots: ankle, mid-calf or knee high; `heavy` are armoured. */
  boots: 'ankle' | 'calf' | 'knee' | 'heavy';
  /** What is carried: nothing, a two-handed spear, a dagger in each hand, oversized stone gauntlets, or a two-handed storm hammer. */
  weapon: 'none' | 'spear' | 'knives' | 'stonefists' | 'hammer';
  /** What sits on the belt and back: pouches, a sheath pair, a jet pack, a cable spool, a cable drum on each hip, or nothing. */
  gear: 'none' | 'pouches' | 'sheaths' | 'jetpack' | 'spool' | 'drums';
}

export interface FighterInfo {
  /** The fighting style (stance, build of the body, plain blows) shared by the original fighter and a guest who grew out of it. */
  id: FighterId;
  /** Guests have their own cut and colours on the same combat rig, and their own powers (see `moveKey`). */
  variant?: GuestId;
  name: string;
  /** Their epithet, shown under the name. */
  title: string;
  blurb: string;
  /** Fighting weight: drives the stance and how the simulation moves them. */
  build: 'heavy' | 'light' | 'tall' | 'medium' | 'machine';
  /** One line on what they look like. */
  prop: string;
  /** Walk speed in m/s, jump height in m, health as a fraction of the standard bar. */
  walk: number;
  jump: number;
  health: number;
  /** Can hang in the air: holding up at the top of a jump hovers for a moment. */
  flies?: boolean;
  /** Can push off the edge of the stage, once per jump: Up and away from it while against it in the air. */
  wallKick?: boolean;
  /** Suit colours: main cloth, second cloth (boots, gloves, trunks), trim (belt, emblem, lines), skin tint, and the glow of their powers. */
  palette: { primary: string; secondary: string; accent: string; skin: string; glow: string };
  costume: Costume;
  /** Special (neutral), direction + Special, and the Crown Art (down + Special with a full meter). */
  special1: SpecialInfo;
  special2: SpecialInfo;
  crownArt: SpecialInfo;
}

/** How a hero fights up close; drives the strikes in their strings and their throws. */
export const STYLES: Record<FighterId, { name: string; blurb: string }> = {
  ironroot: { name: 'Quarry boxing', blurb: 'Heavy hooks, body shots and wrestling slams with stone fists.' },
  zephyra: { name: 'Twin-blade dance', blurb: 'Fast cuts woven with snapping kicks; always moving.' },
  helia: { name: 'Sun kickboxing', blurb: 'Knees, elbows and high roundhouses, upright and relentless.' },
  foldwalker: { name: 'Long-spear forms', blurb: 'Thrusts, shaft strikes and sweeping arcs that keep rivals at the end of the spear.' },
  tessel: { name: 'Lattice acrobatics', blurb: 'Low, spinning kicks and handsprings; attacks from odd angles.' },
  ramjack: { name: 'Piston brawling', blurb: 'Short crushing punches, shoulder barges and a clinch you do not want to be in.' },
  thunderhead: { name: 'Storm hammer', blurb: 'Sweeping hammer blows, a spinning throw and a lightning strike.' },
  highwire: { name: 'Rigger acrobatics', blurb: 'Swinging two-footed kicks off a held line, turning heels and long legs; the hands are for the cable.' },
};

/**
 * Each hero is built around one clear power or weapon:
 *   Ironroot   earth: boulders from the sky, stone spikes from the floor
 *   Zephyra    twin daggers: slashes and thrown knives
 *   Helia      beams of sunlight from her eyes, and she flies
 *   Foldwalker a spear, and steps through folds in space
 *   Tessel     a hard-light tether that yanks the rival in, and drone tiles
 *   Ramjack    power armour: palm cannon, pistons, back-mounted rockets
 *   Thunderhead a storm hammer: lightning called down on marked ground
 *   Highwire   steel cable off two hip drums: she hooks a rival, or the roof, and swings
 *   Strait     bare hands and patience: he waits behind a cocked right and answers what lands on it
 *   Quip       knives that come back, knives that never left, and a great deal of talk
 *   Raze       ice-blue crystal talons, and a rift he runs through his rivals by
 *   Kiln       fired clay: slow, hard to stop, and hotter the more of him is broken
 */
export const FIGHTERS: FighterInfo[] = [
  {
    id: 'ironroot', name: 'Ironroot', title: 'The Mountain', build: 'heavy', prop: 'a massive bare-chested bearded brawler with a jagged obsidian shoulder guard, blazing amber fissures and volcanic fists',
    blurb: 'A volcanic giant who shrugs off hits, hurls boulders and breaks the ground.',
    walk: 2.6, jump: 2.1, health: 1.15,
    palette: { primary: '#242236', secondary: '#181820', accent: '#f0a830', skin: '#8a5a3c', glow: '#ff941d' },
    costume: { body: 'male', height: 1.19, bulk: 1.56, head: 0.93, skin: 'dark', hair: 'buzzed', beard: true, hairColor: '#1c1a19', mask: 'none', cape: 'none', sleeves: false, emblem: 'peaks', pattern: 'strata', armor: 'light', boots: 'heavy', weapon: 'stonefists', gear: 'none' },
    special1: { name: 'Rockfall', blurb: 'A boulder drops from the sky onto the rival. Watch for its shadow.' },
    special2: { name: 'Landslide', blurb: 'Shoulder charge that shrugs off one hit and bounces the rival off the wall.' },
    crownArt: { name: 'Aftershock', blurb: 'Stone spikes burst from the floor across the stage, then a boulder finishes.' },
  },
  {
    id: 'zephyra', name: 'Zephyra', title: 'The Gale Champion', build: 'light', prop: 'a masked champion in teal and bronze with a coral scarf and twin crescent blades',
    blurb: 'A wind warrior who dives through the air and fights with twin blades.',
    walk: 4.3, jump: 2.9, health: 0.9,
    palette: { primary: '#eef3f5', secondary: '#126b6d', accent: '#ff6f59', skin: '#c98a5e', glow: '#7df0d6' },
    costume: { body: 'female', height: 1.0, bulk: 0.99, trunk: 0.93, skin: 'light', hair: 'buns', hairColor: '#2b1d16', mask: 'domino', cape: 'scarf', sleeves: true, emblem: 'gust', pattern: 'streaks', armor: 'none', boots: 'knee', weapon: 'knives', gear: 'sheaths' },
    special1: { name: 'Knife Throw', blurb: 'Throws a dagger straight ahead; in the air it flies down at an angle.' },
    special2: { name: 'Gale Dive', blurb: 'Leaps and dives blades first across the screen.' },
    crownArt: { name: 'Hundred Cuts', blurb: 'A blur of slashes that carries the rival into the air.' },
  },
  {
    id: 'helia', name: 'Helia', title: 'The Daystar', build: 'medium', prop: 'a flying guardian in crimson and gold with a radiant crown, a flowing cape and beams of sunlight in her eyes',
    blurb: 'Hold Up to fly. Fire eye beams from above or launch a rival with a rising strike.',
    walk: 3.3, jump: 2.6, health: 1, flies: true,
    palette: { primary: '#a3102b', secondary: '#efe6d2', accent: '#f2b632', skin: '#7a4d33', glow: '#ffd27a' },
    costume: { body: 'female', height: 1.085, bulk: 1.06, trunk: 0.975, head: 0.96, skin: 'dark', hair: 'long', hairColor: '#15110f', mask: 'none', cape: 'full', sleeves: true, emblem: 'sun', pattern: 'rays', armor: 'none', boots: 'calf', weapon: 'none', gear: 'none' },
    special1: { name: 'Sunlance', blurb: 'A beam of sunlight from her eyes that crosses the stage. Works in the air.' },
    special2: { name: 'Skyward', blurb: 'Rockets upward, knocking the rival into the air, and hangs there.' },
    crownArt: { name: 'High Noon', blurb: 'Rises above the stage and sweeps the floor with a wide beam.' },
  },
  {
    id: 'foldwalker', name: 'Foldwalker', title: 'The Void Emperor', build: 'tall', prop: 'a towering emperor in a gold-edged indigo hood with a broken cyan portal on his chest and a spear of light',
    blurb: 'Folds space to strike from behind and sends his spear through portals.',
    walk: 3.1, jump: 2.3, health: 0.95,
    palette: { primary: '#262965', secondary: '#101733', accent: '#7ef0ff', skin: '#f0c9a8', glow: '#34e3ff' },
    costume: { body: 'male', height: 1.165, bulk: 0.95, trunk: 0.96, head: 0.95, skin: 'light', hair: 'none', hairColor: '#111111', mask: 'cowl', cape: 'half', sleeves: true, emblem: 'fold', pattern: 'stars', armor: 'light', boots: 'calf', weapon: 'spear', gear: 'none' },
    special1: { name: 'Long Thrust', blurb: 'A spear thrust that reaches most of the way across the stage.' },
    special2: { name: 'Shortcut', blurb: 'Steps through a fold and stabs from behind the rival.' },
    crownArt: { name: 'Blind Corner', blurb: 'Pins the rival on the spear, then strikes from everywhere at once.' },
  },
  {
    id: 'tessel', name: 'Tessel', title: 'The Night Warden', build: 'medium', prop: 'a masked vigilante with a graphite cape, a magenta visor, a wrist grapple and a belt of drone cells',
    blurb: 'A masked hunter who reels in targets with a wrist grapple and releases a drone swarm.',
    walk: 3.2, jump: 2.4, health: 1,
    palette: { primary: '#302542', secondary: '#10111d', accent: '#ff3fa4', skin: '#794431', glow: '#f032c1' },
    costume: { body: 'female', height: 0.975, bulk: 1.0, trunk: 0.94, skin: 'dark', hair: 'none', hairColor: '#190f1a', mask: 'helmet', cape: 'full', sleeves: true, emblem: 'hex', pattern: 'hexes', armor: 'light', boots: 'calf', weapon: 'none', gear: 'spool' },
    special1: { name: 'Tether', blurb: 'Fires a line of hard light. If it lands, it yanks the rival to her, wide open.' },
    special2: { name: 'Tile Swarm', blurb: 'A slow cloud of drone tiles that follows the rival for a moment.' },
    crownArt: { name: 'Full Mosaic', blurb: 'Tethers the rival in place while a wall of tiles crosses the stage.' },
  },
  {
    id: 'ramjack', name: 'Ramjack', title: 'The Engine', build: 'machine', prop: 'a pilot in fitted scarlet flight armor with a continuous cyan visor, silver cheek vents and twin jets',
    blurb: 'Hold Up for a short jet hover. Fire the palm cannon from the air to shoot downwards.',
    walk: 2.8, jump: 2.0, health: 1.1, flies: true,
    palette: { primary: '#d92126', secondary: '#1b2438', accent: '#bad4ec', skin: '#c9b27c', glow: '#41eeff' },
    costume: { body: 'male', height: 1.055, bulk: 1.24, skin: 'light', hair: 'none', hairColor: '#111111', mask: 'helmet', cape: 'none', sleeves: true, emblem: 'piston', pattern: 'plates', armor: 'heavy', boots: 'heavy', weapon: 'none', gear: 'jetpack' },
    special1: { name: 'Palm Cannon', blurb: 'A fast bolt from his palm. In the air, it angles down towards the ground.' },
    special2: { name: 'Pile Driver', blurb: 'Four rapid piston punches that drive the rival into the wall.' },
    crownArt: { name: 'Rocket Salvo', blurb: 'Six rockets arc up from his back and rain down on the rival.' },
  },
  {
    id: 'thunderhead', name: 'Thunderhead', title: 'The Stormcaller', build: 'heavy', prop: 'a broad braided warrior in cobalt plate with golden scale shoulders, a flowing storm cape and blue lightning scars, carrying a returning twin-faced storm hammer',
    blurb: 'Hurls a returning storm hammer, calls down lightning and leaps into a ground strike.',
    walk: 3.0, jump: 2.2, health: 1.08,
    palette: { primary: '#173883', secondary: '#112252', accent: '#f4b957', skin: '#7a4d33', glow: '#52ceff' },
    costume: { body: 'male', height: 1.09, bulk: 1.32, head: 0.97, skin: 'dark', hair: 'buzzed', hairColor: '#17110e', mask: 'none', cape: 'full', sleeves: false, emblem: 'squall', pattern: 'tattoos', armor: 'light', boots: 'calf', weapon: 'hammer', gear: 'none' },
    special1: { name: 'Call Down', blurb: 'Throws the hammer to mark the ground, then recalls it. Lightning strikes the mark a moment later.' },
    special2: { name: 'Storm Leap', blurb: 'Plants the hammer and vaults over low attacks and shots, coming down on the rival with a crackling overhead.' },
    crownArt: { name: 'The Herd Arrives', blurb: 'A storm gathers over the stage and strikes the rival again and again while he fights on beneath it.' },
  },
  {
    id: 'highwire', name: 'Highwire', title: 'The Skyline', build: 'light', prop: 'masked aerial acrobat in a violet and graphite racing suit with luminous cable loops and a single swept orange lens',
    blurb: 'Kicks off walls, swings over opponents and zips down a hooked line.',
    walk: 3.8, jump: 2.7, health: 0.93, wallKick: true,
    palette: { primary: '#441b95', secondary: '#0c1225', accent: '#ff8514', skin: '#c98a5e', glow: '#ff9a4d' },
    costume: { body: 'female', height: 0.985, bulk: 0.92, trunk: 0.92, skin: 'light', hair: 'none', hairColor: '#7a3a1c', mask: 'helmet', cape: 'none', sleeves: true, emblem: 'hook', pattern: 'rigger', armor: 'none', boots: 'ankle', weapon: 'none', gear: 'drums' },
    special1: { name: 'Anchor', blurb: 'Throws a hooked line. If it catches, she reels herself in and lands with both boots; a light rival in the air is reeled down to her instead.' },
    special2: { name: 'Swing', blurb: 'Hooks a point overhead and swings right over the rival, kicking on the way down behind them. The way out of a corner.' },
    crownArt: { name: "Cat's Cradle", blurb: 'Lines from every side pin the rival, and she swings through three times.' },
  },
];

// Preserve the eight original move tables and their numeric ids for replays.
// Each additional slot has its own mesh, portrait and name.
export const ROSTER: FighterInfo[] = [
  ...FIGHTERS,
  {
    ...FIGHTERS[5], variant: 'strait', flies: false, name: 'Strait', title: 'The Counterpuncher',
    blurb: 'A bare-handed boxer who lets you hit first. Quick hands, a crushing clinch, and an answer for everything you throw.',
    prop: 'a cropped-haired boxer in a short jade fight jacket wrapped to one hip, a brick-red sash with two uneven tails, and linen wound from elbow to knuckles',
    palette: { primary: '#0a5c4a', secondary: '#1a2230', accent: '#ffc35a', skin: '#855035', glow: '#61ffb8' },
    special1: { name: 'Short Answer', blurb: 'Waits behind a cocked right. A strike or shot that lands on it is shrugged off and answered with one heavy straight. Throws and guard breaks beat it.' },
    special2: { name: 'Rent Day', blurb: 'Steps in with three blows to the body; the last one folds the rival up on the spot.' },
    crownArt: { name: 'Closing Argument', blurb: 'Seven body blows without a breath between them, and one right hand to finish.' },
    costume: { ...FIGHTERS[5].costume, height: 1.025, bulk: 1.22, hair: 'buzzed', hairColor: '#171519', skin: 'dark', mask: 'none', gear: 'none', armor: 'none', boots: 'ankle', sleeves: false },
  },
  {
    ...FIGHTERS[1], variant: 'quip', name: 'Quip', title: 'The Heckler',
    blurb: 'A masked mercenary with a knife that comes back, throws that never happen and a habit of talking through fights.',
    prop: 'a lopsided mercenary in a cropped graphite jacket with one armoured shoulder, a bandolier of throwing knives, a long scarlet hip cloth, and a blank mask with a thin mint visor and a single orange mark',
    palette: { primary: '#3b414d', secondary: '#a8251a', accent: '#ff7e26', skin: '#a46246', glow: '#55ffe1' },
    special1: { name: 'Callback', blurb: 'A knife that flies out, turns round and comes home, cutting both ways. From the air it goes straight down at an angle.' },
    special2: { name: 'Made You Look', blurb: 'The wind-up of a throw with no knife in it. Break off into anything at once, or take the bow for a little Crown meter.' },
    crownArt: { name: 'Tough Crowd', blurb: 'Everything on the bandolier, one after another, right across the stage.' },
    costume: { ...FIGHTERS[1].costume, height: 1.02, bulk: 0.98, trunk: 0.94, head: 0.94, hair: 'none', mask: 'helmet', armor: 'light' },
  },
  {
    ...FIGHTERS[0], variant: 'raze', name: 'Raze', title: 'The Rift Claw',
    blurb: 'A pit fighter with crystal talons who rakes rivals off their feet and runs through a rift to come out behind them.',
    prop: 'a heavyweight welded into charcoal plate with copper bands, a flat helm with one straight slit, ice-blue crystal talons growing from both forearms and more of it bursting through one shoulder',
    palette: { primary: '#575e6b', secondary: '#23272f', accent: '#d07a3e', skin: '#96573a', glow: '#5eefff' },
    special1: { name: 'Icebreaker', blurb: 'Both talons dragged up from the floor: two cuts, and the rival is in the air.' },
    special2: { name: 'Through the Seam', blurb: 'Runs into a rift and out of it behind the rival, cutting them on the way. Shots along the stage pass him by.' },
    crownArt: { name: 'Every Facet', blurb: 'Nine cuts from both sides at once, stepping through the rift between them.' },
    costume: { ...FIGHTERS[0].costume, height: 1.1, bulk: 1.38, head: 0.97, hair: 'none', beard: false, mask: 'helmet', weapon: 'none', sleeves: true, pattern: 'plates' },
  },
  {
    // An original giant: fired clay, not flesh. Every blow he takes opens another crack, and the kiln inside shows through.
    ...FIGHTERS[0], variant: 'kiln', name: 'Kiln', title: 'The Unbroken', health: 1.1, /* (a fifth more had him win two fights in three; a tenth, about half) */ walk: 2.5, jump: 2.0,
    prop: 'a bald colossus with porcelain-white skin crazed with glowing cracks and mended with seams of gold, in torn indigo work trousers, a leather apron and broken iron shackles',
    blurb: 'Fired too hot and never cooled. Slow, very hard to stop, and the more he breaks, the hotter he burns.',
    palette: { primary: '#27324a', secondary: '#11131a', accent: '#d9a441', skin: '#e9e2d4', glow: '#ff6a1f' },
    special1: { name: 'Hearthquake', blurb: 'Both fists into the floor. A low shock runs along it: guard it crouching, or jump.' },
    special2: { name: 'Load Bearer', blurb: 'Walks through two hits with both arms raised and brings them down. Slow; the rival bounces off the floor.' },
    crownArt: { name: 'Fired Again', blurb: 'Throws out his broken chain, guard or no guard, and brings the rival down four times, each harder than the last. Nearly beaten, he makes it five. Jump to avoid it.' },
    costume: { ...FIGHTERS[0].costume, height: 1.23, bulk: 1.62, head: 0.91, hands: 1.27, skin: 'light', hair: 'none', beard: false, mask: 'none', weapon: 'none', armor: 'none', boots: 'ankle' },
  },
];

/** Outfits. The last one tints the cloth with the colour the player picked on the home page. */
export const OUTFITS = [
  { name: 'Classic', blurb: 'The suit they are known for' },
  { name: 'Midnight', blurb: 'Dark cloth, bright trim' },
  { name: 'Sunrise', blurb: 'Warm, pale cloth' },
  { name: 'My colour', blurb: 'Cloth in your player colour' },
];

/** What a player can pick, packed like every look (see platform/ui/looks.ts): fighter in bits 0-2 and 5, outfit in bits 3-4. */
export const FIGHTER_GROUPS: LookGroup[] = [
  { key: 'fighter', label: 'Fighter', bits: 3, extensionBit: 5, choices: ROSTER.map((f) => ({ name: f.name, blurb: `${f.title}. ${f.blurb}`, swatch: f.palette.accent })) },
  { key: 'outfit', label: 'Outfit', bits: 2, choices: OUTFITS },
];

export interface FighterPick { fighter: number; outfit: number }

/** Read a packed look. -1, or anything out of range, gives `fallback` in the classic suit. */
export function unpackPick(look: number | undefined, fallback: number): FighterPick {
  const n = ROSTER.length;
  const safe = ((Math.floor(fallback) % n) + n) % n;
  if (typeof look !== 'number' || !(look >= 0)) return { fighter: safe, outfit: 0 };
  const v = Math.floor(look), fighter = (v & 7) | ((v >>> 2) & 8), outfit = (v >>> 3) & 3;
  return fighter < n ? { fighter, outfit: outfit < OUTFITS.length ? outfit : 0 } : { fighter: safe, outfit: 0 };
}

export const packPick = (p: FighterPick) => (p.fighter & 7) | ((p.outfit & 3) << 3) | ((p.fighter & 8) << 2);
