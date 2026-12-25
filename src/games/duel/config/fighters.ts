/**
 * The Crownbreakers roster. Plain data (no 3D or simulation code), so the home
 * page can list fighters without loading the game.
 *
 * Seven original heroes of the city of Halden meet in the Crown Circuit, where
 * whoever breaks the champion's crown wears it next. This file is the single
 * source for who they are; `sim/moves.ts` gives the moves their frame data and
 * `view/` their look.
 */
import type { LookGroup } from '../../../platform/types';

export type FighterId = 'ironroot' | 'zephyra' | 'helia' | 'foldwalker' | 'tessel' | 'ramjack' | 'thunderhead';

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
  emblem: 'peaks' | 'gust' | 'sun' | 'fold' | 'hex' | 'piston' | 'squall';
  /** Lines over the suit. */
  pattern: 'strata' | 'streaks' | 'rays' | 'stars' | 'hexes' | 'plates' | 'tattoos';
  /** Armour worn over the suit: none, shoulder pads and gauntlets, or a full set with chest plate and greaves. */
  armor: 'none' | 'light' | 'heavy';
  /** Boots: ankle, mid-calf or knee high; `heavy` are armoured. */
  boots: 'ankle' | 'calf' | 'knee' | 'heavy';
  /** What is carried: nothing, a two-handed spear, a dagger in each hand, oversized stone gauntlets, or a two-handed weather-vane polearm. */
  weapon: 'none' | 'spear' | 'knives' | 'stonefists' | 'vane';
  /** What sits on the belt and back: pouches, a sheath pair, a jet pack, a cable spool, or nothing. */
  gear: 'none' | 'pouches' | 'sheaths' | 'jetpack' | 'spool';
}

export interface FighterInfo {
  id: FighterId;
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
  thunderhead: { name: 'Storm-vane forms', blurb: 'Wide polearm arcs, butt-end strikes, and kicks vaulted off the planted shaft.' },
};

/**
 * Each hero is built around one clear power or weapon:
 *   Ironroot   earth: boulders from the sky, stone spikes from the floor
 *   Zephyra    twin daggers: slashes and thrown knives
 *   Helia      beams of sunlight from her eyes, and she flies
 *   Foldwalker a spear, and steps through folds in space
 *   Tessel     a hard-light tether that yanks the rival in, and drone tiles
 *   Ramjack    power armour: palm cannon, pistons, back-mounted rockets
 *   Thunderhead a storm vane: lightning called down on marked ground
 */
export const FIGHTERS: FighterInfo[] = [
  {
    id: 'ironroot', name: 'Ironroot', title: 'The Mountain', build: 'heavy', prop: 'a huge bearded man in a sleeveless slate suit, fists and forearms sheathed in rough stone, amber seams like cracks in rock',
    blurb: 'Slow, heavy and very hard to move. Rocks fall where he points.',
    walk: 2.6, jump: 2.1, health: 1.15,
    palette: { primary: '#4a5560', secondary: '#3f5a3a', accent: '#f0a830', skin: '#8a5a3c', glow: '#ffb84d' },
    costume: { body: 'male', height: 1.08, bulk: 1.14, skin: 'dark', hair: 'buzzed', beard: true, hairColor: '#1c1a19', mask: 'none', cape: 'none', sleeves: false, emblem: 'peaks', pattern: 'strata', armor: 'light', boots: 'heavy', weapon: 'stonefists', gear: 'none' },
    special1: { name: 'Rockfall', blurb: 'A boulder drops from the sky onto the rival. Watch for its shadow.' },
    special2: { name: 'Landslide', blurb: 'Shoulder charge that shrugs off one hit and bounces the rival off the wall.' },
    crownArt: { name: 'Aftershock', blurb: 'Stone spikes burst from the floor across the stage, then a boulder finishes.' },
  },
  {
    id: 'zephyra', name: 'Zephyra', title: 'The Gale', build: 'light', prop: 'a slight woman in white and teal with a long coral scarf, a curved dagger in each hand',
    blurb: 'Fast and light. Cuts, throws her knives and is gone.',
    walk: 4.3, jump: 2.9, health: 0.9,
    palette: { primary: '#eef3f5', secondary: '#1f8f8a', accent: '#ff6f59', skin: '#c98a5e', glow: '#7df0d6' },
    costume: { body: 'female', height: 0.95, bulk: 0.96, skin: 'light', hair: 'buns', hairColor: '#2b1d16', mask: 'domino', cape: 'scarf', sleeves: true, emblem: 'gust', pattern: 'streaks', armor: 'none', boots: 'knee', weapon: 'knives', gear: 'sheaths' },
    special1: { name: 'Knife Throw', blurb: 'Throws a dagger straight ahead; in the air it flies down at an angle.' },
    special2: { name: 'Gale Dive', blurb: 'Leaps and dives blades first across the screen.' },
    crownArt: { name: 'Hundred Cuts', blurb: 'A blur of slashes that carries the rival into the air.' },
  },
  {
    id: 'helia', name: 'Helia', title: 'The Daystar', build: 'medium', prop: 'a woman in deep crimson with ivory boots and gloves, a gold sun collar and a long cape; her eyes burn with sunlight and she flies',
    blurb: 'Flies. Burns rivals down from range with beams from her eyes.',
    walk: 3.3, jump: 2.6, health: 1, flies: true,
    palette: { primary: '#8a1626', secondary: '#efe6d2', accent: '#f2b632', skin: '#7a4d33', glow: '#ffd27a' },
    costume: { body: 'female', height: 1, bulk: 1, skin: 'dark', hair: 'long', hairColor: '#15110f', mask: 'none', cape: 'full', sleeves: true, emblem: 'sun', pattern: 'rays', armor: 'none', boots: 'calf', weapon: 'none', gear: 'none' },
    special1: { name: 'Sunlance', blurb: 'A beam of sunlight from her eyes that crosses the stage. Works in the air.' },
    special2: { name: 'Skyward', blurb: 'Rockets upward, knocking the rival into the air, and hangs there.' },
    crownArt: { name: 'High Noon', blurb: 'Rises above the stage and sweeps the floor with a wide beam.' },
  },
  {
    id: 'foldwalker', name: 'Foldwalker', title: 'The Shortcut', build: 'tall', prop: 'a tall thin man in deep teal crossed by bright cyan star lines, with a close hood, glowing lenses and a long spear with a glowing blade',
    blurb: 'A spear, the longest reach in Halden, and he is never where you last saw him.',
    walk: 3.1, jump: 2.3, health: 0.95,
    palette: { primary: '#123a45', secondary: '#0b2229', accent: '#7ef0ff', skin: '#f0c9a8', glow: '#9ad1ff' },
    costume: { body: 'male', height: 1.06, bulk: 0.9, skin: 'light', hair: 'none', hairColor: '#111111', mask: 'cowl', cape: 'half', sleeves: true, emblem: 'fold', pattern: 'stars', armor: 'light', boots: 'calf', weapon: 'spear', gear: 'pouches' },
    special1: { name: 'Long Thrust', blurb: 'A spear thrust that reaches most of the way across the stage.' },
    special2: { name: 'Shortcut', blurb: 'Steps through a fold and stabs from behind the rival.' },
    crownArt: { name: 'Blind Corner', blurb: 'Pins the rival on the spear, then strikes from everywhere at once.' },
  },
  {
    id: 'tessel', name: 'Tessel', title: 'The Mosaic', build: 'medium', prop: 'an engineer in graphite with glowing magenta hexagons, a visor and a cable spool on her hip; a hard-light tether fires from her wrist',
    blurb: 'Hooks rivals with a tether, drags them in, and buries them in drone tiles.',
    walk: 3.2, jump: 2.4, health: 1,
    palette: { primary: '#2b2d33', secondary: '#17181c', accent: '#ff3fa4', skin: '#b9825a', glow: '#ff7ac6' },
    costume: { body: 'female', height: 0.98, bulk: 1, skin: 'light', hair: 'buzzed', hairColor: '#ff3fa4', mask: 'visor', cape: 'none', sleeves: true, emblem: 'hex', pattern: 'hexes', armor: 'light', boots: 'calf', weapon: 'none', gear: 'spool' },
    special1: { name: 'Tether', blurb: 'Fires a line of hard light. If it lands, it yanks the rival to her, wide open.' },
    special2: { name: 'Tile Swarm', blurb: 'A slow cloud of drone tiles that follows the rival for a moment.' },
    crownArt: { name: 'Full Mosaic', blurb: 'Tethers the rival in place while a wall of tiles crosses the stage.' },
  },
  {
    id: 'ramjack', name: 'Ramjack', title: 'The Engine', build: 'machine', prop: 'a man in heavy orange and gunmetal power armour with a helmet, piston gauntlets, glowing chest vents and a rocket pack',
    blurb: 'A walking engine: a cannon in his palm and rockets on his back.',
    walk: 2.8, jump: 2.0, health: 1.1,
    palette: { primary: '#e8641b', secondary: '#33383f', accent: '#ffd23f', skin: '#c9b27c', glow: '#ff7b54' },
    costume: { body: 'male', height: 1.05, bulk: 1.1, skin: 'light', hair: 'none', hairColor: '#111111', mask: 'helmet', cape: 'none', sleeves: true, emblem: 'piston', pattern: 'plates', armor: 'heavy', boots: 'heavy', weapon: 'none', gear: 'jetpack' },
    special1: { name: 'Palm Cannon', blurb: 'A fast bolt from his open palm.' },
    special2: { name: 'Pile Driver', blurb: 'Four rapid piston punches that drive the rival into the wall.' },
    crownArt: { name: 'Rocket Salvo', blurb: 'Six rockets arc up from his back and rain down on the rival.' },
  },
  {
    id: 'thunderhead', name: 'Thunderhead', title: 'The Stormherd', build: 'heavy', prop: 'a broad highland warrior in dark bronze lamellar over grey wool, a saffron half-skirt, long braids bound in copper and glowing storm tattoos, carrying a tall weather vane that crackles',
    blurb: 'Drives storms the way others drive cattle. Keep off the ground he marks.',
    walk: 3.0, jump: 2.2, health: 1.08,
    palette: { primary: '#565f6b', secondary: '#d9921a', accent: '#94622f', skin: '#7a4d33', glow: '#9fd4ff' },
    costume: { body: 'male', height: 1.05, bulk: 1.1, skin: 'dark', hair: 'buzzed', hairColor: '#17110e', mask: 'none', cape: 'none', sleeves: false, emblem: 'squall', pattern: 'tattoos', armor: 'light', boots: 'calf', weapon: 'vane', gear: 'none' },
    special1: { name: 'Call Down', blurb: 'Marks the ground under the rival. A moment later lightning strikes it: walk off the mark, or guard.' },
    special2: { name: 'Storm Leap', blurb: 'Plants the vane and vaults over low attacks and shots, coming down on the rival with a crackling overhead.' },
    crownArt: { name: 'The Herd Arrives', blurb: 'A storm gathers over the stage and strikes the rival again and again while he fights on beneath it.' },
  },
];

/** Outfits. The last one tints the cloth with the colour the player picked on the home page. */
export const OUTFITS = [
  { name: 'Classic', blurb: 'The suit they are known for' },
  { name: 'Midnight', blurb: 'Dark cloth, bright trim' },
  { name: 'Sunrise', blurb: 'Warm, pale cloth' },
  { name: 'My colour', blurb: 'Cloth in your player colour' },
];

/** What a player can pick, packed like every look (see platform/ui/looks.ts): fighter in bits 0-2, outfit in bits 3-4. */
export const FIGHTER_GROUPS: LookGroup[] = [
  { key: 'fighter', label: 'Fighter', bits: 3, choices: FIGHTERS.map((f) => ({ name: f.name, blurb: `${f.title}. ${f.blurb}`, swatch: f.palette.accent })) },
  { key: 'outfit', label: 'Outfit', bits: 2, choices: OUTFITS },
];

export interface FighterPick { fighter: number; outfit: number }

/** Read a packed look. -1, or anything out of range, gives `fallback` in the classic suit. */
export function unpackPick(look: number | undefined, fallback: number): FighterPick {
  const n = FIGHTERS.length;
  const safe = ((Math.floor(fallback) % n) + n) % n;
  if (typeof look !== 'number' || !(look >= 0)) return { fighter: safe, outfit: 0 };
  const v = Math.floor(look), fighter = v & 7, outfit = (v >>> 3) & 3;
  return fighter < n ? { fighter, outfit: outfit < OUTFITS.length ? outfit : 0 } : { fighter: safe, outfit: 0 };
}

export const packPick = (p: FighterPick) => (p.fighter & 7) | ((p.outfit & 3) << 3);
