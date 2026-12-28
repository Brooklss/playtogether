/**
 * The places a Crownbreakers fight can be in, as sound: a bed that goes on all
 * the time (one layer for every hour of the fight, one that comes up as it
 * heats), the echo of the room, and the crowd of the hall. Made in a worker,
 * like duelFoley.ts, from noise and tones only.
 */
import { Pad, RATE, hash, rnd, round, toLevel, toPeak, type Rnd } from './synth';

export type Stereo = [Float32Array, Float32Array];
export const PLACES = ['rooftops', 'avenue', 'reactor', 'hall', 'nightline', 'docks'] as const;
export type Place = (typeof PLACES)[number];

// ------------------------------------------------------------------- beds

/** Two pads that share some of their sound, so that the bed is wide but has a middle. */
function wide(seconds: number, seed: string, side: (p: Pad, at: 0 | 1) => void, middle?: (p: Pad) => void): Stereo {
  const make = (tag: string, f: (p: Pad) => void) => { const p = new Pad(seconds + 0.6, rnd(hash(seed + tag)), seconds); f(p); return round(p, seconds); };
  const l = make('l', (p) => side(p, 0)), r = make('r', (p) => side(p, 1));
  if (middle) { const m = make('m', middle); for (let i = 0; i < m.length; i++) { l[i] += m[i]; r[i] += m[i]; } }
  return toLevel([l, r], 0.1) as Stereo;
}
const on = (p: Pad) => ({ dur: p.seconds, k: 0, a: 0 });

const BEDS: Record<Place, [() => Stereo, () => Stereo]> = {
  rooftops: [
    // Light rain on concrete, water running somewhere, the city far below.
    () => wide(13, 'roof', (p) => {
      p.noise({ ...on(p), f0: 5200, q: 0.5, g: 0.16 }).noise({ ...on(p), f0: 1700, q: 0.6, g: 0.1, flutter: [0.31, 0.3] });
      p.grains({ dur: p.seconds, n: 620, lo: 1600, hi: 7500, g: 0.34, len: 0.005, even: true }).grains({ dur: p.seconds, n: 46, lo: 700, hi: 1500, ring: 0.018, g: 0.2, even: true });
    }, (p) => {
      p.noise({ ...on(p), f0: 125, type: 'lp', q: 0.8, g: 0.75, flutter: [0.154, 0.35] }).noise({ ...on(p), f0: 330, q: 0.8, g: 0.16, flutter: [0.23, 0.6] });
      for (const t of [1.2, 5.6, 9.1]) p.noise({ t, dur: 3.4, f0: 380, f1: 620, q: 0.7, g: 0.2, hill: 0.5, pass: true }); // cars going by
    }),
    // The storm: hard rain and gusts.
    () => wide(11, 'roof2', (p) => {
      p.noise({ ...on(p), f0: 3600, q: 0.45, g: 0.5, flutter: [0.27, 0.25] }).noise({ ...on(p), f0: 950, q: 0.6, g: 0.3 }).grains({ dur: p.seconds, n: 900, lo: 1200, hi: 6000, g: 0.42, len: 0.006, even: true });
    }, (p) => { for (const t of [0.6, 3.1, 6.4, 8.2]) p.noise({ t, dur: 2.9, f0: 260, f1: p.between(520, 800), q: 2, g: 0.6, hill: 0.5, pass: true }); p.noise({ ...on(p), f0: 110, type: 'lp', g: 0.7 }); }),
  ],
  avenue: [
    // Fires in the street, something heavy moving behind the houses.
    () => wide(13, 'street', (p) => {
      p.noise({ ...on(p), f0: 420, q: 0.6, g: 0.22, flutter: [2.3, 0.35] }).noise({ ...on(p), f0: 1900, q: 0.6, g: 0.05, flutter: [3.1, 0.5] });
      p.grains({ dur: p.seconds, n: 170, lo: 900, hi: 5200, g: 0.55, len: 0.007, even: true }).grains({ dur: p.seconds, n: 16, lo: 380, hi: 900, g: 0.8, len: 0.02, even: true });
    }, (p) => {
      p.noise({ ...on(p), f0: 95, type: 'lp', q: 0.9, g: 0.95, flutter: [0.23, 0.5] });
      for (const t of [2.2, 6.4, 10.6]) p.noise({ t, dur: 1.7, f0: 120, f1: 45, type: 'lp', q: 1.1, g: 1.1, a: 0.05 }); // steps, a long way off
    }),
    () => wide(11, 'street2', (p) => {
      p.noise({ ...on(p), f0: 520, q: 0.5, g: 0.5, flutter: [4.1, 0.35] }).noise({ ...on(p), f0: 2400, q: 0.6, g: 0.12, flutter: [5.3, 0.5] }).grains({ dur: p.seconds, n: 420, lo: 800, hi: 6000, g: 0.7, len: 0.008, even: true });
    }, (p) => { p.noise({ ...on(p), f0: 150, type: 'lp', q: 0.9, g: 1, flutter: [1.7, 0.4] }); for (const t of [1, 5]) p.noise({ t, dur: 4, f0: 300, f1: 560, q: 1.6, g: 0.4, hill: 0.5, pass: true }); }),
  ],
  reactor: [
    // Transformers, air, and one big pump that never stops.
    () => wide(12, 'core', (p, at) => {
      p.noise({ ...on(p), f0: 760, q: 0.6, g: 0.12 }).noise({ ...on(p), f0: 3000, q: 0.7, g: 0.03, flutter: [0.33, 0.6] }).tone({ ...on(p), f0: at ? 181 : 179.5, wave: 'tri', g: 0.05 });
    }, (p) => {
      p.tone({ ...on(p), f0: 55, wave: 'saw', g: 0.12 }).tone({ ...on(p), f0: 55.5, wave: 'saw', g: 0.12 }).tone({ ...on(p), f0: 110, g: 0.12, flutter: [0.5, 0.4] }).filter(420).noise({ ...on(p), f0: 140, type: 'lp', q: 0.8, g: 0.3 });
      for (let t = 0.2; t < 11.9; t += 1.5) p.noise({ t, dur: 0.5, f0: 230, f1: 90, type: 'lp', q: 1.4, g: 0.45, a: 0.02 }).ring({ t: t + 0.75, f: [146, 263, 418], ring: 0.24, g: 0.1, soft: 0.01 }); // in … and out
    }),
    () => wide(10, 'core2', (p) => {
      p.noise({ ...on(p), f0: 4300, q: 0.6, g: 0.16, flutter: [0.4, 0.7] }).noise({ ...on(p), f0: 1100, q: 1, g: 0.22, flutter: [2, 0.5] });
    }, (p) => { p.tone({ ...on(p), f0: 82.4, wave: 'saw', g: 0.3, flutter: [4, 0.6] }).tone({ ...on(p), f0: 164.8, wave: 'saw', g: 0.14, flutter: [4, 0.7] }).filter(700).noise({ ...on(p), f0: 180, type: 'lp', g: 0.6, flutter: [4, 0.4] }); }),
  ],
  docks: [
    // Drizzle on steel and concrete, water slapping the wall, rigging that ticks against a mast.
    () => wide(16, 'quay', (p, at) => {
      p.noise({ ...on(p), f0: 4800, q: 0.5, g: 0.14 }).noise({ ...on(p), f0: 1500, q: 0.6, g: 0.07, flutter: [0.27, 0.35] }).grains({ dur: p.seconds, n: 560, lo: 1500, hi: 7000, g: 0.3, len: 0.005, even: true }).grains({ dur: p.seconds, n: 40, lo: 520, hi: 1300, ring: 0.03, g: 0.22, even: true });
      for (const t of at ? [0.8, 5.1, 9.6, 13.4] : [2.6, 7.2, 11.3]) p.noise({ t, dur: 2.2, f0: 620, f1: 340, q: 0.6, g: 0.34, hill: 0.28 }).grains({ t: t + 0.5, dur: 1.4, n: 26, lo: 500, hi: 2200, g: 0.22, len: 0.012 });
      for (const t of at ? [1.9, 2.5, 8.8, 9.3] : [4.2, 12.1, 12.8]) p.ring({ t, f: [1240, 2210, 3480], ring: 0.22, g: 0.09, soft: 0.002 });
    }, (p) => {
      p.noise({ ...on(p), f0: 120, type: 'lp', q: 0.8, g: 0.7, flutter: [0.125, 0.5] }).noise({ ...on(p), f0: 300, q: 0.7, g: 0.14, flutter: [0.19, 0.6] });
    }),
    // The storm: hard rain, a gale in the wires, seas that fall on the quay.
    () => wide(13, 'quay2', (p, at) => {
      p.noise({ ...on(p), f0: 3300, q: 0.45, g: 0.46, flutter: [0.31, 0.25] }).noise({ ...on(p), f0: 900, q: 0.6, g: 0.3 }).grains({ dur: p.seconds, n: 820, lo: 1100, hi: 6000, g: 0.4, len: 0.006, even: true });
      for (const t of at ? [1.2, 7.4] : [4.3, 9.9]) p.noise({ t, dur: 2.6, f0: 1500, f1: 420, q: 0.5, g: 0.85, hill: 0.16 });
    }, (p) => { p.noise({ ...on(p), f0: 95, type: 'lp', q: 0.9, g: 0.9, flutter: [0.23, 0.4] }); for (const t of [0.5, 3.8, 6.9, 9.4]) p.noise({ t, dur: 3.2, f0: 340, f1: p.between(620, 900), q: 3.2, g: 0.42, hill: 0.5, pass: true }); }),
  ],
  hall: [
    () => { const c = people(12, 'murmur', { n: 30, voiced: 0.5, low: 95, high: 230, chatter: true, bright: 0.35 }); return toLevel(c, 0.1) as Stereo; },
    () => { const c = people(10, 'lively', { n: 34, voiced: 0.45, low: 130, high: 340, chatter: true, bright: 0.8, claps: 60 }); return toLevel(c, 0.1) as Stereo; },
  ],
  nightline: [
    // On the roof of a goods train: wheels under the floor, two and two over the joints, air, and the wire's hum.
    () => wide(12, 'rail', (p) => {
      p.noise({ ...on(p), f0: 620, q: 0.5, g: 0.3, flutter: [0.25, 0.3] }).noise({ ...on(p), f0: 2300, q: 0.6, g: 0.07, flutter: [0.42, 0.45] }).grains({ dur: p.seconds, n: 260, lo: 1800, hi: 6500, g: 0.2, len: 0.004, even: true });
    }, (p) => {
      p.tone({ ...on(p), f0: 100, wave: 'saw', g: 0.02 }).tone({ ...on(p), f0: 200, g: 0.03, flutter: [0.5, 0.4] }).noise({ ...on(p), f0: 105, type: 'lp', q: 0.9, g: 0.85, flutter: [3, 0.2] });
      for (let t = 0.1; t < 11.7; t += 1) for (const [d, g] of [[0, 1], [0.13, 0.85], [0.42, 0.45], [0.55, 0.4]]) p.noise({ t: t + d, dur: 0.11, f0: 210, f1: 95, type: 'lp', q: 1.5, g: 0.95 * g, a: 0.003 }).noise({ t: t + d, dur: 0.035, f0: 1250, q: 2, g: 0.16 * g, a: 0.001 });
    }),
    // Faster, in the storm: the gale round the containers, flanges that sing, the wire spitting.
    () => wide(10, 'rail2', (p) => {
      p.noise({ ...on(p), f0: 900, q: 0.5, g: 0.5, flutter: [0.3, 0.3] }).noise({ ...on(p), f0: 3400, q: 0.5, g: 0.3, flutter: [0.7, 0.3] }).grains({ dur: p.seconds, n: 700, lo: 1400, hi: 6000, g: 0.35, len: 0.005, even: true });
    }, (p) => {
      p.noise({ ...on(p), f0: 130, type: 'lp', q: 0.9, g: 0.9, flutter: [4, 0.25] }); for (const t of [0.8, 4.3, 7]) p.noise({ t, dur: 2.6, f0: 300, f1: 560, q: 2.2, g: 0.45, hill: 0.5, pass: true });
      for (const t of [2.4, 6.1]) p.noise({ t, dur: 1.2, f0: 2700, f1: 2950, q: 18, g: 0.12, hill: 0.4 }); for (const t of [1.6, 5.2, 8.7]) p.grains({ t, dur: 0.3, n: 40, lo: 2500, hi: 8000, g: 0.4, len: 0.004 });
    }),
  ],
};
export const makeBed = (place: Place, hot: 0 | 1): Stereo => BEDS[place][hot]();

// ------------------------------------------------------------------ people

/** Mouth shapes, as two resonances. Nobody says anything: the shapes drift at random. */
const MOUTHS: [number, number][] = [[730, 1150], [620, 1050], [480, 880], [400, 780], [560, 1500], [680, 1250]];

interface Crowd {
  /** How many voices are made one by one; a wash of breath stands for the rest. */
  n: number;
  /** How much of a voice is pitch and how much is breath. */
  voiced: number;
  low: number; high: number; bright: number;
  /** Broken into syllable-like bits (a murmur) instead of held (a cheer). */
  chatter?: boolean;
  /** Held: when it is loudest (share of the length), how the pitch moves, and how unevenly people join in. */
  peak?: number; bend?: number; ragged?: number;
  /** Which mouth shapes (default all). */
  mouths?: number[];
  /** Hands a second. */
  claps?: number;
}

/** A lot of people at once, all around. Goes round if `chatter`. */
function people(seconds: number, seed: string, c: Crowd): Stereo {
  const r = rnd(hash(seed)), n = Math.round(seconds * RATE), over = c.chatter ? Math.round(0.6 * RATE) : 0, all = n + over;
  const out: Stereo = [new Float32Array(all), new Float32Array(all)];
  for (let v = 0; v < c.n; v++) voice(out, all, c, r, seconds);
  // everybody else
  for (const [i, ch] of out.entries()) {
    const p = new Pad(all / RATE, rnd(hash(seed + i))), dur = p.seconds, held = c.chatter ? { k: 0, a: 0 } : { hill: c.peak ?? 0.3, steep: 1.4 };
    p.noise({ dur, f0: 720, q: 0.6, g: 0.5, ...held }).noise({ dur, f0: 1700 + 700 * c.bright, q: 0.6, g: 0.3 * c.bright, ...held }).noise({ dur, f0: 300, type: 'lp', q: 0.7, g: 0.3, ...held });
    if (c.claps) clapping(p, c.claps * dur, c.chatter ? undefined : c.peak ?? 0.3);
    for (let k = 0; k < all; k++) ch[k] = ch[k] * 0.9 + p.d[k] * 0.35;
  }
  if (!over) return out;
  return out.map((ch) => { const o = ch.slice(0, n); for (let i = 0; i < over; i++) { const u = (i / over) * (Math.PI / 2); o[i] = ch[i] * Math.sin(u) + ch[n + i] * Math.cos(u); } return o; }) as Stereo;
}

function voice([L, R]: Stereo, all: number, c: Crowd, r: Rnd, seconds: number) {
  const pan = r(), gl = Math.cos((pan * Math.PI) / 2), gr = Math.sin((pan * Math.PI) / 2), far = 0.35 + 0.65 * r(), base = c.low * Math.pow(c.high / c.low, r()), late = Math.round(r() * 700);
  const shapes = c.mouths ?? [0, 1, 2, 3, 4, 5];
  let ph = r(), f0 = base, want = base, m = MOUTHS[shapes[(r() * shapes.length) | 0]], a = m[0], b = m[1], g = 0, goal = 0, left = 0, resting = false;
  const join = (c.ragged ?? 0) * r() * seconds * 0.35, stay = seconds * (1 - 0.3 * r());
  let s1 = 0, s2 = 0, t1 = 0, t2 = 0, k1 = 0, k2 = 0, d1 = 0, d2 = 0, e1 = 0, e2 = 0;
  const damp = 0.16 + 0.1 * r();
  for (let i = 0; i < all; i++) {
    if ((i & 31) === 0) {
      const t = i / RATE;
      if (--left <= 0) {
        if (c.chatter) { resting = r() < (resting ? 0.35 : 0.2); left = (resting ? 90 + r() * 900 : 90 + r() * 260) | 0; goal = resting ? 0 : 0.35 + 0.65 * r(); want = base * (0.82 + 0.42 * r()); m = MOUTHS[shapes[(r() * shapes.length) | 0]]; }
        else { left = 150 + ((r() * 400) | 0); want = base * (0.94 + 0.12 * r()); }
      }
      if (!c.chatter) {
        const u = Math.max(0, t - join) / Math.max(0.1, stay - join), p = c.peak ?? 0.3; goal = t < join || u > 1 ? 0 : u < p ? Math.sqrt(u / p) : Math.pow((1 - u) / (1 - p), 1.4);
        want = base * (1 + (c.bend ?? 0) * (u < p ? u / p : 1 - ((u - p) / (1 - p)) * 0.8));
      }
      g += (goal - g) * 0.045; f0 += (want - f0) * 0.03; a += (m[0] - a) * 0.03; b += (m[1] - b) * 0.03;
      const w1 = Math.tan((Math.PI * a) / RATE), w2 = Math.tan((Math.PI * b) / RATE);
      k1 = 1 / (1 + w1 * (w1 + damp)); d1 = w1 * k1; e1 = w1 * d1; k2 = 1 / (1 + w2 * (w2 + damp)); d2 = w2 * k2; e2 = w2 * d2;
    }
    if (g < 0.002) continue;
    ph += f0 / RATE; if (ph >= 1) ph -= 1;
    // a soft pulse, and breath
    const x = (Math.exp(-ph * 9) - 0.11) * c.voiced * 1.6 + (r() - 0.5) * (1.3 - c.voiced);
    let v3 = x - s2, v1 = k1 * s1 + d1 * v3, v2 = s2 + d1 * s1 + e1 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; const y1 = v1;
    v3 = x - t2; v1 = k2 * t1 + d2 * v3; v2 = t2 + d2 * t1 + e2 * v3; t1 = 2 * v1 - t1; t2 = 2 * v2 - t2;
    const y = (y1 + v1 * 0.55 * (0.5 + c.bright)) * g * far * 0.12;
    L[i] += y * gl; if (i + late < all) R[i + late] += y * gr;
  }
}

function clapping(p: Pad, n: number, peak?: number) {
  for (let i = 0; i < n; i++) {
    const u = p.r(), g = peak === undefined ? 1 : u < peak ? u / peak : 1 - (u - peak) / (1 - peak);
    p.noise({ t: u * p.seconds, dur: 0.018, f0: p.between(850, 2100), q: 1.3, g: 0.5 * g * p.between(0.3, 1), a: 0.0005 });
  }
}

/** What the crowd does all together. Several takes of each. */
const REACTIONS: Record<string, { takes: number; seconds: number; crowd: Omit<Crowd, 'n'> & { n?: number } }> = {
  ooh: { takes: 3, seconds: 1.7, crowd: { voiced: 0.62, low: 130, high: 330, bright: 0.35, peak: 0.24, bend: -0.2, ragged: 0.12, mouths: [2, 3] } },
  gasp: { takes: 2, seconds: 0.95, crowd: { voiced: 0.2, low: 160, high: 380, bright: 1, peak: 0.4, bend: 0.3, ragged: 0.1, mouths: [0, 4] } },
  cheer: { takes: 3, seconds: 2.8, crowd: { voiced: 0.5, low: 160, high: 470, bright: 0.9, peak: 0.2, bend: 0.16, ragged: 0.3, mouths: [0, 1, 4, 5], claps: 40 } },
  roar: { takes: 2, seconds: 5.4, crowd: { n: 54, voiced: 0.48, low: 130, high: 520, bright: 1, peak: 0.16, bend: 0.14, ragged: 0.32, mouths: [0, 1, 4, 5], claps: 110 } },
  // a murmur that climbs, when somebody is about to go down
  swell: { takes: 2, seconds: 3.6, crowd: { voiced: 0.55, low: 115, high: 290, bright: 0.4, peak: 0.74, bend: 0.24, ragged: 0.6, mouths: [1, 2, 3] } },
  applause: { takes: 1, seconds: 4.2, crowd: { n: 10, voiced: 0.4, low: 150, high: 400, bright: 0.7, peak: 0.25, bend: 0.05, ragged: 0.8, claps: 260 } },
};
export type Reaction = 'swell' | 'ooh' | 'gasp' | 'cheer' | 'roar' | 'applause';
export const REACTION_TAKES = Object.fromEntries(Object.entries(REACTIONS).map(([k, v]) => [k, v.takes])) as Record<Reaction, number>;
export function makeReaction(name: Reaction, take: number): Stereo {
  const o = REACTIONS[name];
  return toPeak(people(o.seconds, `${name}${take}`, { n: 38, ...o.crowd }), 0.9) as Stereo;
}

// ------------------------------------------------------------------- rooms

/**
 * The echo of each place, as an impulse response: a few clear reflections,
 * then a tail that loses its treble. `size` = seconds until it has died away.
 */
const ROOMS: Record<Place, { size: number; wait: number; dark: number; walls: [number, number][]; tail: number; ring?: number[] }> = {
  // open air: the parapet, the tower opposite, and not much else
  rooftops: { size: 1.1, wait: 0.03, dark: 2600, walls: [[0.019, 0.5], [0.043, 0.35], [0.171, 0.3], [0.262, 0.16]], tail: 0.45 },
  // a street between high fronts
  avenue: { size: 1.5, wait: 0.028, dark: 3000, walls: [[0.031, 0.5], [0.047, 0.45], [0.083, 0.34], [0.127, 0.3], [0.196, 0.2]], tail: 0.7 },
  // steel and concrete, and a lot of it
  reactor: { size: 2.1, wait: 0.016, dark: 5200, walls: [[0.014, 0.5], [0.023, 0.45], [0.039, 0.4], [0.058, 0.35]], tail: 1, ring: [186, 297, 463] },
  // open water in front, walls of steel boxes left and right
  docks: { size: 1.3, wait: 0.026, dark: 3600, walls: [[0.024, 0.55], [0.037, 0.42], [0.061, 0.34], [0.29, 0.16]], tail: 0.45, ring: [231] },
  // an arena full of people, who swallow the treble
  hall: { size: 1.9, wait: 0.034, dark: 2300, walls: [[0.036, 0.4], [0.052, 0.36], [0.071, 0.3], [0.098, 0.26]], tail: 1 },
  // open air that rushes past, and the two steel walls at the ends of the car
  nightline: { size: 0.9, wait: 0.022, dark: 3400, walls: [[0.021, 0.5], [0.049, 0.42], [0.077, 0.26], [0.105, 0.16]], tail: 0.35, ring: [212, 341] },
};

/** At the sample rate of whoever plays it: a convolver takes no other. Its energy is 1, whatever the room. */
export function makeRoom(place: Place, rate: number): Stereo {
  const o = ROOMS[place], n = Math.round(o.size * rate), r = rnd(hash(place));
  const ch = [0, 1].map((side) => {
    const d = new Float32Array(n); let y = 0, low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, u = t / o.size, k = 1 - Math.exp((-2 * Math.PI * o.dark * Math.exp(-2.2 * u)) / rate);
      y += k * ((r() * 2 - 1) - y); low += (1 - Math.exp((-2 * Math.PI * 110) / rate)) * (y - low);
      if (t > o.wait) d[i] = (y - low) * o.tail * Math.min(1, (t - o.wait) / 0.03) * Math.exp(-6.2 * u) * Math.pow(o.dark / 2500, -0.3);
    }
    for (const [t, g] of o.walls) { const at = Math.round((t * (side ? 1.07 : 0.96)) * rate); for (let i = 0; i < 0.004 * rate; i++) if (at + i < n) d[at + i] += g * (r() * 2 - 1) * Math.exp(-i / (0.0012 * rate)); }
    for (const f of o.ring ?? []) for (let i = 0; i < n; i++) d[i] += 0.012 * Math.sin((2 * Math.PI * f * (side ? 1.004 : 1) * i) / rate) * Math.exp((-5 * i) / n);
    return d;
  });
  let e = 0; for (const c of ch) for (const v of c) e += v * v;
  const g = 1 / Math.sqrt(e / 2); for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= g;
  return ch as Stereo;
}
