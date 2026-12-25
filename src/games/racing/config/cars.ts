/**
 * The cars players can pick and the parts they can bolt on. Plain data (no 3D
 * code), so the menu can list them without loading the game. `view/cars.ts`
 * turns a build into a model.
 *
 * A build is one whole number: each part group owns a few bits of it, the car
 * in the lowest ones (three, so eight cars at most). A bare car index (0…7) is therefore a valid build with
 * every part left as the car comes, and -1 means "let the game pick".
 */
export interface CarStyle {
  name: string;
  /** One line for the picker. */
  blurb: string;
  body: 'coupe' | 'rally' | 'muscle' | 'pickup' | 'formula';
  /** 0 plain, 1 twin centre stripes, 2 two-tone sides, 3 stock-car sweep with race numbers. */
  livery: 0 | 1 | 2 | 3;
  kit: 'none' | 'gt' | 'rally' | 'stock';
  rim: string;
  /** How metallic the paint looks. */
  flake: number;
  /** Shown as "new" in the picker. */
  fresh?: boolean;
}

export const CAR_STYLES: CarStyle[] = [
  { name: 'Vento', blurb: 'Open-top sports car: good at everything', body: 'coupe', livery: 0, kit: 'none', rim: '#b9bcc4', flake: 1 },
  { name: 'Kaido', blurb: 'Rally saloon: quickest off the line', body: 'rally', livery: 0, kit: 'none', rim: '#8a6a34', flake: 0.8 },
  { name: 'Vento GT', blurb: 'Fastest car here, but fragile and slow to get going', body: 'coupe', livery: 1, kit: 'gt', rim: '#17181b', flake: 0.55 },
  { name: 'Kaido RS', blurb: 'Best in corners and on grass or sand', body: 'rally', livery: 2, kit: 'rally', rim: '#d9dadd', flake: 0.6 },
  { name: 'Ricochet', blurb: 'Heavy stock car: fast and very hard to wreck', body: 'rally', livery: 3, kit: 'stock', rim: '#c9ccd2', flake: 0.3 },
  { name: 'Lancet', blurb: 'Open-wheel racer: corners like nothing else, breaks like glass', body: 'formula', livery: 0, kit: 'none', rim: '#1a1b1e', flake: 0.4, fresh: true },
  { name: 'Boulder', blurb: 'Off-road pickup: grass, sand and snow hardly slow it down', body: 'pickup', livery: 2, kit: 'none', rim: '#2a2b2e', flake: 0.35, fresh: true },
  { name: 'Ironside', blurb: 'Supercharged muscle car: brutal acceleration, lazy in corners', body: 'muscle', livery: 1, kit: 'none', rim: '#c4c7cc', flake: 0.7, fresh: true },
];

/**
 * How each car drives (same order as CAR_STYLES), as multiples of the base
 * numbers in sim/car.ts. Every strength is paid for elsewhere, so lap times
 * stay close.
 */
export interface CarSpec {
  top: number; accel: number;
  /** Turning and tyre grip. */
  handling: number;
  /** Fraction of top speed kept on grass, sand and snow. */
  offroad: number;
  /** Takes this many times the beating. */
  strength: number;
}
export const CAR_SPECS: CarSpec[] = [
  { top: 1, accel: 1, handling: 1, offroad: 0.55, strength: 1 },
  { top: 0.975, accel: 1.3, handling: 1.04, offroad: 0.72, strength: 1.2 },
  { top: 1.05, accel: 0.84, handling: 0.94, offroad: 0.47, strength: 0.8 },
  { top: 0.98, accel: 1.14, handling: 1.14, offroad: 0.8, strength: 1.1 },
  { top: 1.025, accel: 0.9, handling: 0.91, offroad: 0.6, strength: 1.8 },
  { top: 1.045, accel: 1.02, handling: 1.2, offroad: 0.38, strength: 0.6 },
  { top: 0.955, accel: 1.06, handling: 0.95, offroad: 0.93, strength: 2 },
  { top: 1.02, accel: 1.36, handling: 0.84, offroad: 0.52, strength: 1.35 },
];
export const specOf = (model: number): CarSpec => CAR_SPECS[model] ?? CAR_SPECS[0];

/** Base top speed in m/s. */
export const TOP_SPEED = 46;
/** Speedometer km/h per real m/s. Reads fast on purpose, as in most arcade racers. */
export const SPEEDO = 3.6 * 1.7;

/** Bars for the garage: 0..1 and what to print. */
function statsOf(s: CarSpec) {
  const bar = (v: number, lo: number, hi: number) => Math.max(0.08, Math.min(1, 0.25 + (0.75 * (v - lo)) / (hi - lo)));
  const ten = (v: number) => String(Math.round(v * 10));
  const row = (label: string, v: number, text = ten(v)) => ({ label, value: v, text });
  return [
    row('Top speed', bar(s.top, 0.955, 1.05), `${Math.round(TOP_SPEED * s.top * SPEEDO)} km/h`),
    row('Acceleration', bar(s.accel, 0.84, 1.36)), row('Handling', bar(s.handling, 0.84, 1.2)),
    row('Off-road', bar(s.offroad, 0.38, 0.93)), row('Strength', bar(s.strength, 0.6, 2)),
  ];
}

export interface PartChoice { name: string; blurb?: string; fresh?: boolean; swatch?: string; stats?: { label: string; value: number; text: string }[] }
export interface PartGroup { key: string; label: string; bits: number; choices: PartChoice[] }

/** Rim colours by choice (index 0 keeps the car's own). */
export const RIM_COLORS = ['', '#c9ccd2', '#101114', '#d9a520', '#f4f4f2', '#c8141e', '#1d6fe0'];
/** Underglow colours by choice (index 0 = off). */
export const GLOW_COLORS = ['', '#22e3ff', '#ff2bd0', '#59ff5c', '#ff8a1f', '#f4f6ff', '#8f5bff', '#ff2d46'];
/** Boost flame: bright core and cooler tip, by choice. */
export const FLAMES: { core: [number, number, number]; mid: [number, number, number]; tip: [number, number, number]; swatch: string }[] = [
  { core: [0.75, 0.85, 1], mid: [0.16, 0.3, 1], tip: [1, 0.42, 0.12], swatch: '#4f8bff' },
  { core: [0.8, 1, 0.8], mid: [0.1, 0.9, 0.3], tip: [0.7, 1, 0.1], swatch: '#3ddc5c' },
  { core: [0.95, 0.8, 1], mid: [0.6, 0.15, 1], tip: [1, 0.2, 0.8], swatch: '#a24bff' },
  { core: [1, 0.9, 0.75], mid: [1, 0.25, 0.08], tip: [1, 0.08, 0.02], swatch: '#ff4a1f' },
];

/**
 * Everything a player can choose, in the order it is packed. The car decides
 * how it drives (CAR_SPECS); the parts are looks only.
 */
export const PART_GROUPS: PartGroup[] = [
  { key: 'car', label: 'Car', bits: 3, choices: CAR_STYLES.map((c, i) => ({ name: c.name, blurb: c.blurb, fresh: c.fresh, stats: statsOf(CAR_SPECS[i]) })) },
  { key: 'livery', label: 'Livery', bits: 3, choices: [
    { name: 'Standard', blurb: 'As the car comes' }, { name: 'Plain' }, { name: 'Twin stripes' }, { name: 'Two-tone' }, { name: 'Race sweep', blurb: 'With number 27' },
  ] },
  { key: 'rims', label: 'Rims', bits: 3, choices: [
    { name: 'Standard' }, { name: 'Silver', swatch: RIM_COLORS[1] }, { name: 'Black', swatch: RIM_COLORS[2] }, { name: 'Gold', swatch: RIM_COLORS[3] },
    { name: 'White', swatch: RIM_COLORS[4] }, { name: 'Red', swatch: RIM_COLORS[5] }, { name: 'Blue', swatch: RIM_COLORS[6] },
  ] },
  { key: 'rockets', label: 'Rockets', bits: 2, choices: [
    { name: 'None' }, { name: 'Twin rockets', blurb: 'Two boosters that light when you boost', fresh: true },
    { name: 'Jet turbine', blurb: 'One big engine on the back', fresh: true }, { name: 'Side boosters', blurb: 'Slim rockets along the sills', fresh: true },
  ] },
  { key: 'wing', label: 'Wing', bits: 2, choices: [{ name: 'Standard' }, { name: 'Tall wing' }, { name: 'Double wing' }] },
  { key: 'glow', label: 'Underglow', bits: 3, choices: [
    { name: 'Off' }, { name: 'Cyan', swatch: GLOW_COLORS[1] }, { name: 'Pink', swatch: GLOW_COLORS[2] }, { name: 'Green', swatch: GLOW_COLORS[3] },
    { name: 'Orange', swatch: GLOW_COLORS[4] }, { name: 'White', swatch: GLOW_COLORS[5] }, { name: 'Violet', swatch: GLOW_COLORS[6] }, { name: 'Red', swatch: GLOW_COLORS[7] },
  ] },
  { key: 'flame', label: 'Boost flame', bits: 2, choices: [
    { name: 'Blue', swatch: FLAMES[0].swatch }, { name: 'Green', swatch: FLAMES[1].swatch }, { name: 'Violet', swatch: FLAMES[2].swatch }, { name: 'Red', swatch: FLAMES[3].swatch },
  ] },
];

export interface CarBuild { car: number; livery: number; rims: number; rockets: number; wing: number; glow: number; flame: number }

/** The picker's first entry: the game hands out a car by grid slot. */
export const AUTO_CAR = -1;

/** Read a packed build. Anything out of range falls back to the standard part. */
export function unpackBuild(n: number): CarBuild {
  const out: Record<string, number> = {};
  let shift = 0;
  const v = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  for (const g of PART_GROUPS) {
    const part = (v >>> shift) & ((1 << g.bits) - 1);
    out[g.key] = part < g.choices.length ? part : 0;
    shift += g.bits;
  }
  return out as unknown as CarBuild;
}

export function packBuild(b: Partial<CarBuild>): number {
  let n = 0, shift = 0;
  for (const g of PART_GROUPS) {
    const part = (b as Record<string, number | undefined>)[g.key] ?? 0;
    n |= (part >= 0 && part < g.choices.length ? part : 0) << shift;
    shift += g.bits;
  }
  return n;
}

/** The build a slot drives: the player's own, or a bare car by grid position. */
export function buildFor(pick: number | undefined, index: number): number {
  const n = CAR_STYLES.length;
  if (typeof pick === 'number' && pick >= 0 && (Math.floor(pick) & 7) < n) return packBuild(unpackBuild(pick));
  return ((index % n) + n) % n;
}

/** AI drivers turn up with parts of their own, so the grid is never plain. */
export function botBuild(car: number, seed: number): number {
  const r = (k: number) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return packBuild({
    car, rims: r(1) < 0.5 ? 0 : 1 + Math.floor(r(2) * 6), rockets: r(3) < 0.6 ? 0 : 1 + Math.floor(r(4) * 3),
    wing: r(5) < 0.7 ? 0 : 1 + Math.floor(r(6) * 2), glow: r(7) < 0.55 ? 0 : 1 + Math.floor(r(8) * 7), flame: Math.floor(r(9) * 4),
  });
}
