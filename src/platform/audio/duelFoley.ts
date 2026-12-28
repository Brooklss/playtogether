/**
 * The sounds of a Crownbreakers fight, as recipes for synth.ts. Most are not
 * whole sounds but parts: the thud of a body, the crack of a boot, the ring of
 * armour. `games/duel/sound.ts` decides which parts make up a blow.
 *
 * Everything here is made up from noise, tones and struck modes. No
 * recordings, and nothing modelled on a sound from another game or film.
 */
import { Pad, hash, rnd, round, toLevel, toPeak } from './synth';

export interface Sound {
  /** How many different takes to make; the player never hears the same one twice running. */
  takes: number;
  seconds: number;
  make(p: Pad, take: number): unknown;
  /** Goes round and round while something lasts. */
  loop?: boolean;
}
const one = (takes: number, seconds: number, make: Sound['make']): Sound => ({ takes, seconds, make });
const loop = (seconds: number, make: Sound['make']): Sound => ({ takes: 1, seconds, make, loop: true });

// ----------------------------------------------------------------- floors

export type Floor = 'roof' | 'street' | 'deck' | 'canvas';
export const FLOORS: Floor[] = ['roof', 'street', 'deck', 'canvas'];

/** Something with this much weight (0…1) comes down on the floor, at `t`. */
function floorHit(p: Pad, floor: Floor, t: number, w: number, g = 1) {
  const j = p.between(0.92, 1.08);
  switch (floor) {
    case 'roof': // wet concrete with loose gravel
      p.noise({ t, dur: 0.05 + 0.1 * w, f0: 900 * j, f1: 180, type: 'lp', q: 1, g: 0.8 * g });
      p.tone({ t, dur: 0.06 + 0.16 * w, f0: 150 * j, f1: 62, drop: 0.018, g: (0.35 + 0.7 * w) * g });
      p.noise({ t: t + 0.004, dur: 0.07 + 0.1 * w, f0: 1500, f1: 3400, q: 0.9, g: (0.2 + 0.25 * w) * g, a: 0.012 }); // the wet part
      p.grains({ t, dur: 0.07 + 0.3 * w, n: 9 + Math.round(26 * w), lo: 1800, hi: 6500, g: 0.5 * g });
      break;
    case 'street': // dry asphalt, dust and grit
      p.noise({ t, dur: 0.045 + 0.1 * w, f0: 1300 * j, f1: 260, type: 'lp', q: 0.9, g: 0.9 * g });
      p.tone({ t, dur: 0.05 + 0.17 * w, f0: 170 * j, f1: 66, drop: 0.016, g: (0.35 + 0.7 * w) * g });
      p.grains({ t: t + 0.006, dur: 0.06 + 0.26 * w, n: 7 + Math.round(20 * w), lo: 1100, hi: 4200, g: 0.42 * g, len: 0.016, q: 1.4 });
      break;
    case 'deck': // steel plate over a void
      p.ring({ t, f: [128, 211, 342, 506, 745, 1130, 1720].map((f) => f * j), ring: 0.22 + 0.5 * w, g: (0.75 + 0.3 * w) * g, tilt: 0.75, soft: 0.001 });
      p.noise({ t, dur: 0.02 + 0.03 * w, f0: 2600, f1: 1100, q: 0.9, g: 0.4 * g });
      p.tone({ t, dur: 0.07 + 0.2 * w, f0: 120 * j, f1: 54, drop: 0.02, g: (0.25 + 0.7 * w) * g });
      break;
    case 'canvas': // stretched cloth over boards
      p.tone({ t, dur: 0.12 + 0.2 * w, f0: 128 * j, f1: 68, drop: 0.03, g: (0.7 + 0.5 * w) * g, a: 0.003 });
      p.noise({ t, dur: 0.06 + 0.07 * w, f0: 620 * j, f1: 170, type: 'lp', q: 1.1, g: 0.7 * g, a: 0.002 });
      p.ring({ t: t + 0.002, f: [196 * j, 318 * j, 467 * j], ring: 0.09 + 0.08 * w, g: 0.28 * g, soft: 0.003 });
      p.noise({ t, dur: 0.02, f0: 2100, q: 0.8, g: 0.14 * g });
      break;
  }
}

/** A sole dragged over it. */
function scrape(p: Pad, floor: Floor, t: number, dur: number, g = 1, even = false) {
  const hill = even ? undefined : 0.3, k = even ? 0 : undefined;
  if (floor === 'roof') { p.noise({ t, dur, f0: 1500, f1: 2600, q: 0.7, g: 0.5 * g, hill, k, flutter: [23, 0.3] }); p.grains({ t, dur, n: Math.round(150 * dur), lo: 1500, hi: 6000, g: 0.75 * g, even: true }); p.noise({ t, dur, f0: 380, type: 'lp', g: 0.3 * g, hill, k }); }
  else if (floor === 'street') { p.noise({ t, dur, f0: 1900, f1: 1200, q: 0.8, g: 0.6 * g, hill, k, flutter: [31, 0.35] }); p.grains({ t, dur, n: Math.round(120 * dur), lo: 900, hi: 3600, g: 0.6 * g, even: true, len: 0.018 }); }
  else if (floor === 'deck') { p.noise({ t, dur, f0: 2400, f1: 1900, q: 2.2, g: 0.45 * g, hill, k, flutter: [41, 0.4] }); p.noise({ t, dur, f0: 340, q: 7, g: 0.35 * g, hill, k, flutter: [17, 0.4] }); p.noise({ t, dur, f0: 1130, q: 9, g: 0.22 * g, hill, k }); }
  else { p.noise({ t, dur, f0: 850, f1: 560, q: 0.8, g: 0.6 * g, hill, k, flutter: [19, 0.35] }); p.noise({ t, dur, f0: 180, type: 'lp', g: 0.4 * g, hill, k }); }
}

const floors: Record<string, Sound> = {};
for (const f of FLOORS) {
  floors[`step_${f}`] = one(5, 0.34, (p) => { floorHit(p, f, 0, p.between(0, 0.16)); floorHit(p, f, p.between(0.045, 0.07), 0, 0.35); }); // heel, then ball
  floors[`scuff_${f}`] = one(3, 0.34, (p) => { floorHit(p, f, 0, 0.25, 0.6); scrape(p, f, 0.01, p.between(0.2, 0.28)); });
  floors[`land_${f}`] = one(3, 0.8, (p) => { floorHit(p, f, 0, 0.6); floorHit(p, f, p.between(0.022, 0.04), 0.3, 0.6); scrape(p, f, 0.05, 0.14, 0.25); });
  floors[`fall_${f}`] = one(3, 1.1, (p) => { // hip, shoulder, then the arm
    floorHit(p, f, 0, 1); floorHit(p, f, p.between(0.05, 0.08), 0.7, 0.7); floorHit(p, f, p.between(0.17, 0.23), 0.2, 0.4);
    p.tone({ dur: 0.28, f0: 105, f1: 44, drop: 0.035, g: 1 }); p.noise({ dur: 0.14, f0: 420, f1: 150, type: 'lp', q: 1.4, g: 0.8 }); p.drive(1.5);
  });
  floors[`slide_${f}`] = loop(1.1, (p) => scrape(p, f, 0, p.seconds, 1, true));
}

/** Something soft and wet giving way: a few blobs that open upwards, each with a bubble in it. */
function squelch(p: Pad, t: number, dur: number, n: number, g = 1) {
  for (let i = 0; i < n; i++) {
    const at = t + dur * Math.pow(p.r(), 1.5), f = p.between(280, 720), k = g * (1 - 0.5 * (at - t) / dur);
    p.noise({ t: at, dur: p.between(0.03, 0.07), f0: f, f1: f * p.between(1.5, 2.3), q: 3, g: 0.8 * k, a: 0.004 }).tone({ t: at, dur: p.between(0.02, 0.04), f0: f * 0.55, f1: f, g: 0.35 * k, a: 0.003 });
  }
}
/** Drops on the floor, a few of them fat. */
function drops(p: Pad, t: number, dur: number, n: number, g = 1) {
  for (let i = 0; i < n; i++) {
    const at = t + dur * Math.pow(p.r(), 1.4), fat = p.r() < 0.25, f = fat ? p.between(420, 800) : p.between(1000, 2800), k = g * (fat ? 1 : p.between(0.25, 0.7));
    p.noise({ t: at, dur: fat ? 0.03 : 0.014, f0: f, f1: f * 0.7, q: 1.5, g: k, a: 0.0006 });
    if (fat) p.tone({ t: at + 0.004, dur: 0.025, f0: f, f1: f * 1.6, g: 0.3 * k, a: 0.002 });
  }
}

// ----------------------------------------------------------------- the table

const hill = 0.6;

export const SOUNDS = {
  ...floors,

  // --- a blow, in parts: the body behind it …
  thudS: one(4, 0.2, (p) => { const j = p.between(0.92, 1.1); p.tone({ dur: 0.12, f0: 215 * j, f1: 92, drop: 0.016 }).noise({ dur: 0.07, f0: 900 * j, f1: 220, type: 'lp', q: 1.2, g: 0.9 }).drive(1.3); }),
  thudM: one(4, 0.34, (p) => { const j = p.between(0.92, 1.1); p.tone({ dur: 0.21, f0: 178 * j, f1: 62, drop: 0.022 }).noise({ dur: 0.11, f0: 720 * j, f1: 150, type: 'lp', q: 1.5, g: 1 }).noise({ dur: 0.05, f0: 420, q: 1.6, g: 0.5 }).drive(1.9); }),
  thudL: one(3, 0.6, (p) => { const j = p.between(0.94, 1.08); p.tone({ dur: 0.36, f0: 165 * j, f1: 46, drop: 0.03 }).noise({ dur: 0.17, f0: 900 * j, f1: 110, type: 'lp', q: 1.6, g: 1.1 }).noise({ t: 0.012, dur: 0.09, f0: 330, q: 1.4, g: 0.7 }).drive(2.8); }),
  sub: one(2, 0.75, (p, i) => p.tone({ dur: 0.62, f0: i ? 88 : 80, f1: i ? 36 : 33, drop: 0.07, a: 0.004, k: 5 }).drive(1.4)),
  // (short and very low, for the heaviest: felt before `sub` has begun to roll)
  punch: one(2, 0.24, (p) => { p.tone({ dur: 0.18, f0: p.between(122, 134), f1: 44, drop: 0.028, a: 0.002 }).noise({ dur: 0.02, f0: 320, type: 'lp', g: 0.5 }).drive(1.8); }),
  // … what touched …
  fist: one(5, 0.12, (p) => { const j = p.between(0.88, 1.15); p.noise({ dur: 0.034, f0: 2100 * j, f1: 780, q: 0.7, a: 0.0005 }).noise({ dur: 0.011, f0: 3800, type: 'hp', g: 0.55, a: 0.0003 }).noise({ t: p.between(0.007, 0.012), dur: 0.05, f0: 1050 * j, f1: 500, q: 0.8, g: 0.6 }); }),
  foot: one(4, 0.2, (p) => { const j = p.between(0.9, 1.12); p.noise({ dur: 0.055, f0: 1500 * j, f1: 420, q: 0.7, a: 0.0006 }).noise({ dur: 0.013, f0: 3000, type: 'hp', g: 0.42, a: 0.0004 }).ring({ f: [270 * j, 430 * j], ring: 0.06, g: 0.5 }).noise({ t: 0.014, dur: 0.1, f0: 760, f1: 300, q: 0.9, g: 0.5 }); }),
  bone: one(4, 0.14, (p) => { const j = p.between(0.9, 1.12); p.ring({ f: [410, 735, 1190, 1840].map((f) => f * j), ring: 0.07, tilt: 0.5 }).noise({ dur: 0.02, f0: 1900 * j, f1: 1100, q: 1.1, g: 0.9, a: 0.0003 }); }),
  stone: one(4, 0.4, (p) => { const j = p.between(0.88, 1.1); p.ring({ f: [310, 545, 890, 1420, 2280].map((f) => f * j), ring: 0.09, tilt: 0.45 }).noise({ dur: 0.045, f0: 1700, f1: 480, q: 0.7, g: 0.9, a: 0.0003 }).grains({ t: 0.015, dur: 0.24, n: 16, lo: 900, hi: 4200, g: 0.5, len: 0.01, q: 2.5 }); }),
  piston: one(4, 0.42, (p) => { const j = p.between(0.94, 1.07); p.ring({ f: [232, 517, 885, 1370, 2210].map((f) => f * j), ring: 0.16, tilt: 0.6 }).noise({ dur: 0.03, f0: 2300, f1: 900, q: 0.7, g: 0.9, a: 0.0003 }).noise({ t: 0.035, dur: 0.2, f0: 3800, f1: 6200, q: 0.6, g: 0.22, a: 0.02 }); }),
  cut: one(4, 0.32, (p) => { const j = p.between(0.9, 1.12); p.noise({ dur: 0.1, f0: 6800 * j, f1: 2100, q: 1.1, a: 0.002 }).noise({ t: 0.006, dur: 0.06, f0: 1300, f1: 600, q: 0.8, g: 0.7 }).ring({ f: [2790, 4180, 6350, 7900].map((f) => f * j), ring: 0.2, g: 0.28, tilt: 0.3 }); }),
  shaft: one(4, 0.24, (p) => { const j = p.between(0.92, 1.1); p.ring({ f: [345, 905, 1660, 2540].map((f) => f * j), ring: 0.11, tilt: 0.4 }).noise({ dur: 0.022, f0: 2500, f1: 1300, q: 0.9, g: 0.8, a: 0.0003 }); }),
  vane: one(4, 0.75, (p) => { const j = p.between(0.96, 1.05); p.ring({ f: [418, 1157, 1893, 2741, 4120].map((f) => f * j), ring: 0.55, g: 0.8, tilt: 0.55 }).noise({ dur: 0.04, f0: 2700, f1: 800, q: 0.7, a: 0.0004 }).ring({ f: [171 * j], ring: 0.18, g: 0.6 }); }),
  // (the head of the hammer is a lump of iron under the ring of `vane`)
  maul: one(3, 0.5, (p) => { const j = p.between(0.95, 1.06); p.ring({ f: [96, 163, 247, 391].map((f) => f * j), ring: 0.3, tilt: 0.7 }).tone({ dur: 0.3, f0: 132 * j, f1: 40, drop: 0.028, g: 1.2 }).noise({ dur: 0.07, f0: 800, f1: 160, type: 'lp', q: 1.3, g: 0.9 }).drive(2.2); }),
  // (a spear goes in at one point; talons rake, one after the other)
  pierce: one(4, 0.34, (p) => { const j = p.between(0.92, 1.1); p.noise({ dur: 0.014, f0: 4400, type: 'hp', g: 0.8, a: 0.0003 }).noise({ dur: 0.08, f0: 850 * j, f1: 2500, q: 1.3, a: 0.002 }).tone({ dur: 0.1, f0: 205 * j, f1: 92, drop: 0.016, g: 0.8 }).ring({ f: [690, 1720, 3130].map((f) => f * j), ring: 0.2, g: 0.32, tilt: 0.4 }); }),
  claw: one(4, 0.34, (p) => { for (let i = 0; i < 4; i++) { const t = i * p.between(0.017, 0.026), j = p.between(0.88, 1.12); p.noise({ t, dur: 0.075, f0: 6400 * j, f1: 2100, q: 1.5, g: 0.8, a: 0.001 }).ring({ t, f: [1870 * j, 3240 * j, 5010 * j], ring: 0.08, g: 0.22 }); } p.noise({ t: 0.02, dur: 0.14, f0: 1500, f1: 600, q: 0.8, g: 0.7, flutter: [48, 0.7] }); }),
  // … what it met …
  cloth: one(4, 0.2, (p) => p.noise({ dur: 0.13, f0: p.between(800, 1200), f1: 420, q: 0.6, a: 0.006 }).noise({ t: 0.02, dur: 0.08, f0: 2600, q: 0.7, g: 0.25, a: 0.01 })),
  plate: one(4, 0.6, (p) => { const j = p.between(0.95, 1.06); p.ring({ f: [287, 463, 742, 1108, 1693, 2467, 3380].map((f) => f * j), ring: 0.36, tilt: 0.65 }).noise({ dur: 0.02, f0: 3100, f1: 1500, q: 0.8, g: 0.8, a: 0.0003 }); }),
  scales: one(4, 0.36, (p) => p.grains({ dur: 0.17, n: 15, lo: 1900, hi: 4800, ring: 0.035, g: 0.8, k: 2.2 }).noise({ dur: 0.05, f0: 1400, f1: 700, q: 0.8, g: 0.4 })),
  slab: one(2, 1.1, (p) => { p.ring({ f: [61, 94, 143, 228, 351], ring: 0.7, tilt: 0.7, g: 1.1 }).noise({ dur: 0.16, f0: 1100, f1: 120, type: 'lp', q: 1.2, g: 1.1 }).tone({ dur: 0.4, f0: 118, f1: 38, drop: 0.04, g: 1 }).drive(1.9); p.grains({ t: 0.05, dur: 0.7, n: 24, lo: 500, hi: 3000, g: 0.28, len: 0.014 }); }), // (the end of the stage)
  // … a guard instead of a body …
  guard: one(4, 0.22, (p) => { const j = p.between(0.92, 1.1); p.noise({ dur: 0.075, f0: 680 * j, f1: 260, type: 'lp', q: 1.6 }).tone({ dur: 0.1, f0: 172 * j, f1: 108, drop: 0.02, g: 0.7 }).noise({ dur: 0.02, f0: 1250, q: 1.2, g: 0.35 }); }),
  guardPlate: one(4, 0.24, (p) => { const j = p.between(0.95, 1.06); p.ring({ f: [254, 402, 655, 1010].map((f) => f * j), ring: 0.1, tilt: 0.9, g: 0.9 }).noise({ dur: 0.06, f0: 800, f1: 320, type: 'lp', q: 1.2, g: 0.7 }); }),
  guardHeavy: one(3, 0.4, (p) => { p.noise({ dur: 0.13, f0: 560, f1: 170, type: 'lp', q: 1.7 }).tone({ dur: 0.2, f0: 138, f1: 74, drop: 0.03 }).noise({ t: 0.03, dur: 0.16, f0: 900, f1: 600, q: 0.8, g: 0.22, a: 0.03 }).drive(1.4); }),
  // … and what makes some of them special.
  parry: one(3, 1.5, (p) => { const j = p.between(0.97, 1.04); p.ring({ f: [1187, 1193, 1978, 2893, 2904, 4127, 5610].map((f) => f * j), ring: 1.35, tilt: 0.4, loose: 0.2 }).noise({ dur: 0.028, f0: 6200, f1: 3500, type: 'hp', g: 0.8, a: 0.0003 }).ring({ f: [396 * j, 611 * j], ring: 0.12, g: 0.7 }).noise({ dur: 0.05, f0: 1500, f1: 700, q: 0.8, g: 0.6 }); }),
  shatter: one(2, 1.1, (p) => { p.noise({ dur: 0.05, f0: 3600, f1: 1200, q: 0.6, a: 0.0003, g: 1.3 }).noise({ t: 0.032, dur: 0.05, f0: 2400, f1: 900, q: 0.8, g: 0.9 }).tone({ dur: 0.4, f0: 190, f1: 45, drop: 0.05 }).grains({ t: 0.03, dur: 0.6, n: 34, lo: 1400, hi: 6200, ring: 0.06, g: 0.65, k: 2 }).grains({ t: 0.02, dur: 0.3, n: 22, lo: 600, hi: 2400, g: 0.6 }); }),
  counter: one(3, 0.7, (p) => { const j = p.between(0.96, 1.05); p.noise({ dur: 0.016, f0: 5200, type: 'hp', a: 0.0002, g: 1.3 }).noise({ t: 0.021, dur: 0.07, f0: 4200, f1: 1200, q: 0.7, g: 1.1, a: 0.0004 }).ring({ t: 0.021, f: [523, 1291, 2087, 3310].map((f) => f * j), ring: 0.42, g: 0.85, tilt: 0.5 }).tone({ t: 0.021, dur: 0.22, f0: 420, f1: 70, drop: 0.03, g: 0.8 }); }),
  crunch: one(3, 0.7, (p) => { p.noise({ dur: 0.09, f0: 2400, f1: 380, q: 0.6, a: 0.0005 }).grains({ dur: 0.2, n: 26, lo: 700, hi: 3400, g: 0.8, len: 0.014 }).noise({ t: 0.05, dur: 0.4, f0: 520, f1: 170, type: 'lp', q: 1.4, g: 0.45, a: 0.02 }).drive(1.8); }),
  final: one(1, 3.4, (p) => {
    p.noise({ dur: 0.03, f0: 4800, type: 'hp', a: 0.0003, g: 1.2 }).noise({ dur: 0.5, f0: 5200, f1: 140, type: 'lp', q: 0.9, a: 0.001, g: 1.5 }).tone({ dur: 1.7, f0: 190, f1: 31, drop: 0.09, k: 4.5, g: 1.7 }).drive(3);
    p.noise({ t: 0.05, dur: 3.1, f0: 380, f1: 70, type: 'lp', q: 1.1, g: 0.5, a: 0.12, k: 4 }).grains({ t: 0.12, dur: 1.7, n: 60, lo: 500, hi: 3600, g: 0.2 }).ring({ t: 0.01, f: [147, 221, 333, 512, 790], ring: 1.8, g: 0.22, tilt: 0.7 });
  }),

  // --- blood: under a clean blow, a while after it, and when something comes off
  wet: one(5, 0.26, (p) => { const j = p.between(0.88, 1.12); p.noise({ dur: 0.08, f0: 760 * j, f1: 190, type: 'lp', q: 1.7 }).noise({ dur: 0.045, f0: 1700 * j, f1: 560, q: 0.8, g: 0.6, a: 0.0006 }); squelch(p, 0.008, 0.13, 5); }),
  gash: one(4, 0.34, (p) => { const j = p.between(0.9, 1.1); p.noise({ dur: 0.06, f0: 5000 * j, f1: 1500, q: 1.1, g: 0.8, a: 0.001 }).noise({ t: 0.008, dur: 0.15, f0: 1900 * j, f1: 480, q: 0.9, g: 0.8, flutter: [44, 0.6] }); squelch(p, 0.03, 0.18, 6); }),
  patter: one(4, 0.75, (p) => drops(p, 0, 0.62, 22)),
  spurt: one(3, 0.7, (p) => { p.noise({ dur: 0.2, f0: 520, f1: 1500, q: 0.9, g: 0.7, hill: 0.25 }); squelch(p, 0.01, 0.16, 5, 0.8); drops(p, 0.2, 0.42, 12, 0.6); }),
  cleave: one(3, 1.5, (p) => {
    p.noise({ dur: 0.05, f0: 5800, f1: 1700, q: 0.8, a: 0.0005 }).tone({ dur: 0.34, f0: 150, f1: 42, drop: 0.032, g: 1.3 }).noise({ dur: 0.14, f0: 850, f1: 140, type: 'lp', q: 1.5, g: 1 }); // it bites …
    p.noise({ t: 0.04, dur: 0.4, f0: 2500, f1: 620, q: 0.9, g: 0.9, a: 0.02, k: 4, flutter: [33, 0.75] }).noise({ t: 0.05, dur: 0.46, f0: 900, f1: 260, q: 1.1, g: 0.9, a: 0.03, k: 4, flutter: [21, 0.65] }); // … tears through …
    p.grains({ t: 0.05, dur: 0.24, n: 18, lo: 480, hi: 2100, g: 0.9, len: 0.016 }).ring({ t: p.between(0.09, 0.12), f: [286, 541, 917], ring: 0.07, g: 0.9 }).drive(1.9);
    squelch(p, 0.18, 0.6, 16, 0.6); drops(p, 0.5, 0.85, 24, 0.35); // … and pours
  }),
  flop: one(3, 0.5, (p) => { const j = p.between(0.92, 1.08); p.tone({ dur: 0.2, f0: 124 * j, f1: 47, drop: 0.028, g: 1.1 }).noise({ dur: 0.12, f0: 560 * j, f1: 120, type: 'lp', q: 1.5 }).noise({ dur: 0.03, f0: 1600, f1: 620, q: 0.8, g: 0.6, a: 0.0006 }); squelch(p, 0.015, 0.2, 6, 0.8); }),

  // --- the air moved by a limb or a weapon
  whooshS: one(4, 0.16, (p) => p.noise({ dur: p.between(0.11, 0.14), f0: 850, f1: p.between(2100, 2700), q: 1.1, hill, pass: true })),
  whooshM: one(4, 0.28, (p) => p.noise({ dur: p.between(0.2, 0.25), f0: 480, f1: p.between(1250, 1600), q: 1.1, hill, pass: true }).noise({ dur: 0.2, f0: 220, f1: 420, q: 0.9, g: 0.4, hill, pass: true })),
  whooshKick: one(4, 0.32, (p) => p.noise({ dur: p.between(0.24, 0.29), f0: 300, f1: p.between(780, 1000), q: 1, hill, pass: true }).noise({ t: 0.05, dur: 0.16, f0: 1600, f1: 2600, q: 0.8, g: 0.16, hill, flutter: [38, 0.7] })),
  whooshL: one(3, 0.46, (p) => p.noise({ dur: p.between(0.38, 0.44), f0: 190, f1: p.between(620, 800), q: 0.95, hill: 0.65, pass: true }).noise({ t: 0.06, dur: 0.3, f0: 900, f1: 1700, q: 0.8, g: 0.2, hill: 0.65 }).tone({ dur: 0.4, f0: 62, f1: 96, g: 0.3, hill: 0.65 })),
  hiss: one(4, 0.2, (p) => p.noise({ dur: p.between(0.13, 0.17), f0: 3600, f1: p.between(6800, 8200), q: 1.6, hill, steep: 3, pass: true }).noise({ dur: 0.13, f0: 1200, f1: 2000, q: 1, g: 0.3, hill, pass: true })),
  spear: one(4, 0.3, (p) => p.noise({ dur: p.between(0.2, 0.26), f0: 700, f1: p.between(1500, 1900), q: 2.6, hill, steep: 3, pass: true }).noise({ dur: 0.22, f0: 3000, f1: 4300, q: 1.4, g: 0.2, hill, steep: 3 })),
  hum: one(4, 0.5, (p) => { const f = p.between(26, 32); p.noise({ dur: 0.44, f0: 200, f1: p.between(430, 520), q: 2.2, hill, pass: true, flutter: [f, 0.45] }).tone({ dur: 0.42, f0: 88, f1: 122, wave: 'tri', g: 0.35, hill, flutter: [f, 0.6] }).noise({ t: 0.08, dur: 0.3, f0: 2300, f1: 3300, q: 3, g: 0.13, hill }); }),
  flap: one(4, 0.4, (p) => { const n = p.r() < 0.5 ? 2 : 3; for (let i = 0; i < n; i++) p.noise({ t: i * p.between(0.07, 0.1), dur: p.between(0.06, 0.11), f0: p.between(500, 900), f1: 300, q: 0.7, g: 1 - i * 0.28, a: 0.008 }).noise({ t: i * 0.085, dur: 0.02, f0: 1900, q: 0.8, g: 0.35 }); }),
  rattle: one(4, 0.4, (p) => p.grains({ dur: 0.22, n: 12, lo: 1700, hi: 4200, ring: 0.05, g: 0.8, k: 1.8 })),
  servo: one(3, 0.34, (p) => { const f = p.between(150, 190); p.tone({ dur: 0.2, f0: f, f1: f * 1.45, wave: 'saw', g: 0.5, hill: 0.4 }).tone({ dur: 0.2, f0: f * 5.02, f1: f * 7.1, wave: 'tri', g: 0.16, hill: 0.4 }).filter(2200).ring({ t: 0.17, f: [330, 712, 1240], ring: 0.07, g: 0.35 }).noise({ t: 0.16, dur: 0.12, f0: 4200, q: 0.6, g: 0.1 }); }),
  slip: one(3, 0.3, (p) => p.noise({ dur: 0.24, f0: 2900, f1: 700, q: 1.3, hill: 0.25 }).noise({ dur: 0.18, f0: 500, f1: 240, q: 0.8, g: 0.4, hill: 0.4 })),
  grab: one(3, 0.24, (p) => { p.noise({ dur: 0.05, f0: 1100, f1: 420, q: 0.8 }).noise({ t: 0.03, dur: 0.15, f0: 1700, f1: 900, q: 0.8, g: 0.35, a: 0.03, flutter: [44, 0.5] }).tone({ dur: 0.09, f0: 160, f1: 88, drop: 0.02, g: 0.8 }); }),
  heave: one(3, 0.5, (p) => p.noise({ dur: 0.44, f0: 260, f1: 760, q: 0.9, hill: 0.75 }).noise({ dur: 0.36, f0: 1300, f1: 700, q: 0.7, g: 0.25, hill: 0.5, flutter: [17, 0.6] })),

  // --- powers: light and heat
  beamUp: one(1, 0.5, (p) => p.tone({ dur: 0.44, f0: 210, f1: 830, wave: 'saw', g: 0.3, hill: 0.85 }).tone({ dur: 0.44, f0: 317, f1: 1180, wave: 'tri', g: 0.4, hill: 0.85, flutter: [31, 0.4] }).noise({ dur: 0.44, f0: 1900, f1: 7200, q: 2, g: 0.6, hill: 0.88 })),
  beamOut: one(1, 0.7, (p) => { p.noise({ dur: 0.34, f0: 7000, f1: 900, q: 0.6, a: 0.001 }).tone({ dur: 0.4, f0: 640, f1: 92, drop: 0.05, wave: 'saw', g: 0.7 }).tone({ dur: 0.5, f0: 150, f1: 58, drop: 0.06, g: 1 }).drive(2); }),
  beam: loop(1.2, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.tone({ ...o, f0: 116, wave: 'saw', g: 0.5 }).tone({ ...o, f0: 117.6, wave: 'saw', g: 0.5 }).tone({ ...o, f0: 348, wave: 'saw', g: 0.2, wobble: [7, 0.012] }).noise({ ...o, f0: 2600, q: 1, g: 0.5, flutter: [55, 0.35] }).noise({ ...o, f0: 6200, q: 1.2, g: 0.3 }).noise({ ...o, f0: 240, type: 'lp', q: 1, g: 0.5 }); }),
  sizzle: one(3, 0.8, (p) => p.noise({ dur: 0.08, f0: 3800, f1: 1200, q: 0.6, a: 0.0005 }).noise({ t: 0.02, dur: 0.6, f0: 6800, f1: 3400, q: 0.7, g: 0.5, a: 0.01 }).grains({ t: 0.02, dur: 0.6, n: 38, lo: 3000, hi: 9000, g: 0.7, len: 0.005 })),
  rise: one(1, 0.9, (p) => { p.noise({ dur: 0.75, f0: 320, f1: 1900, q: 0.7, a: 0.03, k: 4 }).tone({ dur: 0.6, f0: 70, f1: 190, g: 0.7, a: 0.02 }).noise({ dur: 0.5, f0: 3800, f1: 6000, q: 0.8, g: 0.3, a: 0.02 }).drive(1.3); }),
  hover: loop(1.6, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.noise({ ...o, f0: 420, q: 0.8, flutter: [6.25, 0.3] }).noise({ ...o, f0: 2200, q: 0.9, g: 0.2, flutter: [6.25, 0.5] }).tone({ ...o, f0: 95, g: 0.15 }); }),

  // --- lightning and weather
  charge: one(2, 0.85, (p) => p.noise({ dur: 0.68, f0: 2200, f1: 6800, q: 3, g: 0.6, hill: 0.96 }).tone({ dur: 0.68, f0: 96, f1: 212, wave: 'saw', g: 0.35, hill: 0.95, flutter: [47, 0.6] }).grains({ t: 0.05, dur: 0.6, n: 26, lo: 2800, hi: 8800, g: 0.8, len: 0.004, even: true })),
  bolt: one(2, 2.6, (p) => {
    p.noise({ dur: 0.02, f0: 5200, type: 'hp', a: 0.0002, g: 1.5 }); for (let i = 0; i < 5; i++) p.noise({ t: 0.012 + p.r() * 0.13, dur: p.between(0.015, 0.05), f0: p.between(1500, 5200), f1: 900, q: 0.6, g: p.between(0.5, 1.1), a: 0.0004 });
    p.tone({ dur: 0.7, f0: 170, f1: 38, drop: 0.06, g: 1.5 }).noise({ dur: 0.45, f0: 3400, f1: 260, type: 'lp', q: 0.9, g: 1.2 }).drive(2.6);
    p.noise({ t: 0.12, dur: 2.4, f0: 330, f1: 60, type: 'lp', q: 1.1, g: 0.75, a: 0.09, k: 4.5, flutter: [5.3, 0.45] }).grains({ t: 0.1, dur: 0.5, n: 24, lo: 3000, hi: 9000, g: 0.2, len: 0.005 });
  }),
  zap: one(4, 0.45, (p) => { const f = p.between(92, 128); p.noise({ dur: 0.03, f0: 6400, f1: 2300, q: 0.7, a: 0.0003 }).tone({ t: 0.004, dur: 0.24, f0: f, f1: f * 0.8, wave: 'pulse', g: 0.4, flutter: [59, 0.8] }).grains({ dur: 0.32, n: 24, lo: 2400, hi: 8500, g: 1, len: 0.004 }).noise({ dur: 0.12, f0: 900, f1: 400, q: 0.8, g: 0.45 }); }),
  storm: loop(3.2, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.noise({ ...o, f0: 170, type: 'lp', q: 1.1, g: 1.3, flutter: [0.625, 0.5] }).noise({ ...o, f0: 620, q: 1.2, g: 0.5, flutter: [0.9375, 0.6] }).noise({ ...o, f0: 2700, q: 0.7, g: 0.16, flutter: [1.25, 0.5] }); }),
  farThunder: one(2, 4.2, (p) => { for (let i = 0; i < 4; i++) p.noise({ t: i * p.between(0.35, 0.7), dur: p.between(1.6, 2.4), f0: p.between(150, 260), f1: 55, type: 'lp', q: 1, g: p.between(0.5, 1), a: p.between(0.05, 0.3), k: 4.5 }); }),

  // --- fire and rockets
  arm: one(1, 0.34, (p) => p.tone({ dur: 0.28, f0: 130, f1: 520, wave: 'saw', g: 0.4, hill: 0.9 }).noise({ dur: 0.28, f0: 900, f1: 3400, q: 2.5, g: 0.6, hill: 0.9 }).filter(5200).ring({ f: [390, 846, 1510], ring: 0.08, g: 0.4 })),
  cannon: one(2, 0.9, (p) => { p.noise({ dur: 0.02, f0: 3600, type: 'hp', a: 0.0003 }).tone({ dur: 0.42, f0: 330, f1: 48, drop: 0.035, g: 1.6 }).noise({ dur: 0.24, f0: 2900, f1: 240, type: 'lp', q: 1, g: 1.2 }).drive(2.4); p.noise({ t: 0.06, dur: 0.6, f0: 900, f1: 380, q: 0.7, g: 0.22, a: 0.04 }).ring({ f: [212, 498, 866], ring: 0.22, g: 0.2 }); }),
  burstS: one(4, 1.1, (p) => { p.noise({ dur: 0.014, f0: 3000, type: 'hp', a: 0.0003 }).tone({ dur: 0.4, f0: p.between(150, 185), f1: 42, drop: 0.04, g: 1.4 }).noise({ dur: 0.36, f0: p.between(2000, 2900), f1: 150, type: 'lp', q: 0.9, g: 1.3 }).drive(2.4); p.noise({ t: 0.08, dur: 0.9, f0: 480, f1: 150, type: 'lp', q: 1, g: 0.35, a: 0.05 }).grains({ t: 0.08, dur: 0.6, n: 18, lo: 900, hi: 4000, g: 0.22 }); }),
  explode: one(2, 2.6, (p) => {
    p.noise({ dur: 0.02, f0: 2600, type: 'hp', a: 0.0002, g: 1.3 }).tone({ dur: 1.1, f0: 175, f1: 30, drop: 0.075, g: 1.7 }).noise({ dur: 0.8, f0: 3800, f1: 120, type: 'lp', q: 0.9, g: 1.6 }).drive(3);
    p.noise({ t: 0.1, dur: 2.3, f0: 420, f1: 80, type: 'lp', q: 1, g: 0.55, a: 0.08, k: 4.5 }).grains({ t: 0.2, dur: 1.5, n: 26, lo: 1200, hi: 4800, ring: 0.05, g: 0.3 }).noise({ t: 0.15, dur: 1.4, f0: 1700, f1: 700, q: 0.6, g: 0.16, a: 0.1 });
  }),
  launch: one(3, 0.7, (p) => { p.noise({ dur: 0.5, f0: 600, f1: p.between(2200, 3000), q: 0.7, a: 0.008 }).tone({ dur: 0.16, f0: 190, f1: 66, drop: 0.03, g: 1.1 }).noise({ dur: 0.6, f0: 5200, f1: 2600, q: 0.8, g: 0.3, a: 0.02 }).drive(1.5); }),
  rocket: loop(0.9, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.noise({ ...o, f0: 760, q: 0.7, flutter: [33.33, 0.4] }).noise({ ...o, f0: 190, type: 'lp', g: 0.8 }).noise({ ...o, f0: 3400, q: 0.8, g: 0.3 }); }),
  coolant: one(1, 1.5, (p) => p.noise({ dur: 1.3, f0: 7200, f1: 2600, q: 0.6, a: 0.01, k: 4 }).noise({ dur: 0.8, f0: 1500, f1: 600, q: 0.8, g: 0.4, a: 0.02 }).grains({ t: 0.15, dur: 1.1, n: 40, lo: 2600, hi: 7600, ring: 0.025, g: 0.4 })),

  // --- stone, knives, tether, folds
  rumble: one(2, 1, (p) => p.noise({ dur: 0.9, f0: 210, f1: 120, type: 'lp', q: 1.4, hill: 0.45, flutter: [13, 0.5] }).tone({ dur: 0.9, f0: 41, f1: 56, g: 0.7, hill: 0.5, flutter: [11, 0.4] }).grains({ t: 0.1, dur: 0.7, n: 22, lo: 500, hi: 2300, g: 0.35, even: true })),
  dropping: one(2, 0.75, (p) => p.noise({ dur: 0.66, f0: 1500, f1: 430, q: 1.2, hill: 0.85 }).noise({ dur: 0.66, f0: 260, f1: 150, type: 'lp', q: 1.2, g: 0.8, hill: 0.9, flutter: [21, 0.35] })),
  boulder: one(2, 1.7, (p) => { p.tone({ dur: 0.7, f0: 140, f1: 32, drop: 0.06, g: 1.5 }).noise({ dur: 0.4, f0: 1500, f1: 110, type: 'lp', q: 1.1, g: 1.4 }).ring({ f: [186, 322, 541, 868, 1390], ring: 0.16, g: 0.9 }).drive(2.4); p.grains({ t: 0.03, dur: 1.2, n: 60, lo: 350, hi: 3000, g: 0.4, len: 0.022, q: 2.5 }).noise({ t: 0.08, dur: 1.4, f0: 300, f1: 90, type: 'lp', g: 0.4, a: 0.05 }); }),
  spike: one(4, 0.7, (p) => { const j = p.between(0.88, 1.14); p.noise({ dur: 0.1, f0: 420 * j, f1: 1900, q: 0.8, a: 0.004 }).tone({ dur: 0.2, f0: 58 * j, f1: 120, g: 0.9 }).ring({ t: 0.02, f: [280, 497, 815, 1330].map((f) => f * j), ring: 0.1, g: 0.9 }).grains({ t: 0.03, dur: 0.5, n: 26, lo: 600, hi: 3600, g: 0.5, len: 0.014 }).drive(1.4); }),
  crumble: one(3, 0.8, (p) => p.grains({ dur: 0.65, n: 44, lo: 380, hi: 2700, g: 0.8, len: 0.02, q: 2.4, k: 2 }).noise({ dur: 0.3, f0: 420, f1: 160, type: 'lp', q: 1.2, g: 0.6 })),
  knife: one(3, 0.36, (p) => { const f = p.between(24, 30); p.noise({ dur: 0.32, f0: 4400, f1: 2700, q: 2, a: 0.004, k: 4, flutter: [f, 0.8] }).ring({ f: [3120, 4730, 6870], ring: 0.2, g: 0.25 }).noise({ dur: 0.05, f0: 1300, f1: 2500, q: 0.9, g: 0.5, hill: 0.4 }); }),
  ting: one(4, 0.6, (p) => { const j = p.between(0.9, 1.12); p.ring({ f: [2210, 3547, 5312, 7480].map((f) => f * j), ring: 0.45, tilt: 0.4 }).noise({ dur: 0.012, f0: 4200, q: 0.7, a: 0.0002 }).ring({ t: p.between(0.09, 0.14), f: [2360 * j, 3790 * j], ring: 0.2, g: 0.35 }); }),
  tether: one(2, 0.6, (p) => p.noise({ dur: 0.04, f0: 2600, f1: 1200, q: 0.7, a: 0.0005 }).tone({ dur: 0.3, f0: 310, f1: 1240, wave: 'pulse', g: 0.3, a: 0.004, flutter: [73, 0.6] }).noise({ dur: 0.42, f0: 1700, f1: 5400, q: 2.4, g: 0.7, a: 0.01 }).ring({ f: [702, 1433], ring: 0.2, g: 0.3 })),
  reel: one(2, 0.7, (p) => { for (let i = 0; i < 13; i++) p.ring({ t: 0.02 + i * (0.05 - i * 0.0017), f: [1240 + i * 32, 2170 + i * 41], ring: 0.03, g: 0.6 }); p.tone({ dur: 0.5, f0: 118, f1: 290, wave: 'saw', g: 0.4, hill: 0.7 }).noise({ dur: 0.5, f0: 700, f1: 2500, q: 2, g: 0.6, hill: 0.7 }).filter(6500); }),
  tiles: loop(1.2, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.tone({ ...o, f0: 190, wave: 'tri', g: 0.3, flutter: [20, 0.7] }).tone({ ...o, f0: 283.33, wave: 'tri', g: 0.22, flutter: [26.67, 0.7] }).noise({ ...o, f0: 3100, q: 3.5, g: 0.5, flutter: [20, 0.8] }).grains({ dur: p.seconds, n: 26, lo: 2100, hi: 5200, ring: 0.03, g: 0.3, even: true }); }),
  tileUp: one(2, 0.8, (p) => { for (let i = 0; i < 9; i++) p.ring({ t: i * p.between(0.028, 0.045), f: [900 + 170 * i, 1530 + 260 * i, 2600 + 300 * i], ring: 0.09, g: 0.6 }); p.noise({ dur: 0.5, f0: 1300, f1: 3900, q: 2, g: 0.5, hill: 0.7 }); }),
  tileHit: one(4, 0.45, (p) => { const j = p.between(0.88, 1.14); p.ring({ f: [932, 1571, 2604, 3987].map((f) => f * j), ring: 0.16 }).noise({ dur: 0.03, f0: 3000, f1: 1300, q: 0.7, a: 0.0004 }).grains({ t: 0.02, dur: 0.26, n: 12, lo: 1700, hi: 5600, ring: 0.03, g: 0.6 }); }),
  fold: one(2, 0.6, (p) => { p.noise({ dur: 0.24, f0: 500, f1: 5200, q: 1.4, hill: 0.93, steep: 3 }).tone({ dur: 0.24, f0: 120, f1: 660, g: 0.4, hill: 0.93, steep: 3 }).noise({ t: 0.235, dur: 0.05, f0: 1500, f1: 320, q: 0.7, g: 0.9 }).tone({ t: 0.235, dur: 0.16, f0: 240, f1: 58, drop: 0.02, g: 1.1 }).noise({ t: 0.25, dur: 0.3, f0: 5400, f1: 2300, q: 1.6, g: 0.2 }); }),
  gather: one(2, 0.5, (p) => p.noise({ dur: 0.42, f0: 900, f1: 3300, q: 2.2, hill: 0.9, steep: 3 }).ring({ f: [1480, 2230, 3345], ring: 0.4, g: 0.25, soft: 0.05 }).noise({ dur: 0.4, f0: 260, f1: 520, q: 0.9, g: 0.5, hill: 0.9 })),
  crown: one(1, 2.4, (p) => { // everything draws breath, then the floor drops out
    p.noise({ dur: 0.5, f0: 380, f1: 3600, q: 0.9, g: 0.9, hill: 0.92 }).tone({ dur: 0.5, f0: 65, f1: 147, wave: 'saw', g: 0.4, hill: 0.92 });
    p.tone({ t: 0.44, dur: 1.5, f0: 175, f1: 36.7, drop: 0.08, g: 1.4, k: 5 }).noise({ t: 0.44, dur: 0.5, f0: 3300, f1: 180, type: 'lp', g: 1.1 }).drive(2);
    p.ring({ t: 0.44, f: [220, 331, 493, 587, 881, 1319], ring: 1.8, g: 0.4, tilt: 0.5, soft: 0.004 }).noise({ t: 0.5, dur: 1.7, f0: 1500, f1: 480, q: 0.7, g: 0.2, a: 0.1 });
  }),

  // --- two forces meeting
  clash: one(2, 1.4, (p) => { p.noise({ dur: 0.02, f0: 3800, type: 'hp', a: 0.0002, g: 1.2 }).noise({ dur: 0.22, f0: 3400, f1: 400, q: 0.6, g: 1.2, a: 0.0005 }).tone({ dur: 0.5, f0: 210, f1: 47, drop: 0.045, g: 1.5 }).drive(2.4); p.ring({ f: [233, 391, 617, 943, 1452, 2230], ring: 1.1, g: 0.5, tilt: 0.7 }); }),
  grind: loop(1.1, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.tone({ ...o, f0: 58.2, wave: 'saw', g: 0.7, flutter: [14.55, 0.6] }).tone({ ...o, f0: 87.3, wave: 'saw', g: 0.4, flutter: [21.8, 0.6] }).filter(900).noise({ ...o, f0: 1300, q: 1.6, g: 0.4, flutter: [29.1, 0.7] }).noise({ ...o, f0: 260, type: 'lp', q: 1.2, g: 0.6, flutter: [14.55, 0.5] }); }),
  shove: one(4, 0.3, (p) => { const j = p.between(0.9, 1.12); p.noise({ dur: 0.1, f0: 760 * j, f1: 230, type: 'lp', q: 1.5 }).tone({ dur: 0.14, f0: 168 * j, f1: 82, drop: 0.02 }).noise({ t: 0.02, dur: 0.14, f0: 1500, f1: 900, q: 0.8, g: 0.3, a: 0.02 }); }),
  burst: one(1, 1.4, (p) => { p.noise({ dur: 0.12, f0: 260, f1: 3800, q: 0.8, hill: 0.9 }).tone({ t: 0.09, dur: 0.8, f0: 205, f1: 40, drop: 0.07, g: 1.5 }).noise({ t: 0.09, dur: 0.6, f0: 4600, f1: 260, type: 'lp', q: 0.9, g: 1.2 }).drive(2.2); p.noise({ t: 0.16, dur: 1, f0: 700, f1: 1900, q: 0.7, g: 0.3, a: 0.08 }); }),

  // --- objects
  pickMetal: one(3, 0.4, (p) => { const j = p.between(0.9, 1.1); p.ring({ f: [318, 641, 1072, 1790].map((f) => f * j), ring: 0.16, g: 0.7, soft: 0.003 }).noise({ dur: 0.18, f0: 1800, f1: 1100, q: 1.4, g: 0.5, a: 0.03, flutter: [33, 0.6] }).tone({ dur: 0.1, f0: 140, f1: 90, g: 0.6 }); }),
  pickWood: one(2, 0.36, (p) => { p.ring({ f: [142, 236, 371, 590], ring: 0.12, g: 0.9, soft: 0.003 }).noise({ dur: 0.2, f0: 900, f1: 500, q: 0.9, g: 0.5, a: 0.03, flutter: [27, 0.6] }); }),
  spin: one(3, 0.7, (p) => p.noise({ dur: 0.6, f0: 330, f1: 820, q: 0.9, hill: 0.3, pass: true, flutter: [9.5, 0.7] }).noise({ dur: 0.5, f0: 1700, f1: 2400, q: 1.2, g: 0.2, hill: 0.3, flutter: [9.5, 0.8] })),
  breakMetal: one(2, 1.4, (p) => { p.noise({ dur: 0.05, f0: 3000, f1: 900, q: 0.6, a: 0.0003 }).ring({ f: [174, 289, 443, 697, 1088, 1621, 2390], ring: 0.9, tilt: 0.6, g: 1.1 }).noise({ dur: 0.18, f0: 1400, f1: 220, type: 'lp', g: 0.9 }); for (const t of [0.19, 0.34, 0.45, 0.53]) p.ring({ t: t * p.between(0.9, 1.1), f: [231, 503, 922, 1540], ring: 0.2, g: 0.6 * (0.9 - t) }); }),
  breakGlass: one(2, 1.2, (p) => p.noise({ dur: 0.04, f0: 4800, f1: 2200, q: 0.6, a: 0.0003 }).grains({ dur: 0.9, n: 56, lo: 2200, hi: 8200, ring: 0.05, g: 0.8, k: 2.4 }).grains({ dur: 0.35, n: 24, lo: 1600, hi: 5200, g: 0.6 })),
  breakWood: one(2, 1, (p) => { p.noise({ dur: 0.05, f0: 1900, f1: 600, q: 0.6, a: 0.0004 }).ring({ f: [118, 203, 344, 561, 870], ring: 0.17, g: 1.2 }).grains({ t: 0.01, dur: 0.5, n: 26, lo: 420, hi: 2600, g: 0.8, len: 0.016, q: 2.2 }).tone({ t: 0.03, dur: 0.5, f0: 96, f1: 71, wave: 'pulse', g: 0.3, flutter: [23, 0.8] }); }),
  drum: one(3, 0.9, (p) => { const j = p.between(0.94, 1.07); p.ring({ f: [108, 187, 296, 431, 688, 1012].map((f) => f * j), ring: 0.6, tilt: 0.7 }).noise({ dur: 0.05, f0: 1700, f1: 500, q: 0.7, a: 0.0005 }); }),
  roll: loop(1.2, (p) => { const o = { dur: p.seconds, k: 0, a: 0 }; p.noise({ ...o, f0: 230, q: 1.8, g: 1, flutter: [7.5, 0.6] }).noise({ ...o, f0: 520, q: 5, g: 0.5, flutter: [15, 0.6] }).noise({ ...o, f0: 2300, q: 1.6, g: 0.35, flutter: [30, 0.5] }); }),
  fuse: one(3, 0.24, (p) => p.noise({ dur: 0.18, f0: 5400, f1: 7600, q: 0.8, a: 0.003, k: 4 }).grains({ dur: 0.14, n: 12, lo: 3200, hi: 9000, g: 0.9, len: 0.004 }).ring({ f: [1730, 2890], ring: 0.05, g: 0.35 })),

  // --- hazards: a second of warning, then the thing itself
  warnSteam: one(1, 1.1, (p) => { p.noise({ dur: 1, f0: 1100, f1: 4600, q: 2, hill: 0.97 }); for (let i = 0; i < 7; i++) p.ring({ t: 0.04 + i * (0.2 - i * 0.011), f: [420, 962, 1710], ring: 0.06, g: 0.3 + i * 0.07 }); }),
  warnCoil: one(1, 1.1, (p) => p.tone({ dur: 1, f0: 98, f1: 392, wave: 'saw', g: 0.5, hill: 0.97 }).tone({ dur: 1, f0: 147, f1: 591, wave: 'tri', g: 0.4, hill: 0.97, flutter: [24, 0.6] }).filter(3600).grains({ t: 0.2, dur: 0.78, n: 30, lo: 3000, hi: 8600, g: 0.7, len: 0.004, even: true })),
  warnSparks: one(1, 1.1, (p) => p.noise({ dur: 1, f0: 3300, f1: 6400, q: 1, g: 0.5, hill: 0.97, flutter: [18, 0.5] }).grains({ dur: 0.98, n: 46, lo: 2500, hi: 8000, g: 0.7, len: 0.005, even: true }).tone({ dur: 1, f0: 165, f1: 330, wave: 'tri', g: 0.35, hill: 0.97 })),
  pip: one(1, 0.16, (p) => p.tone({ dur: 0.1, f0: 1046, wave: 'tri', a: 0.002 }).tone({ dur: 0.09, f0: 1571, g: 0.4, a: 0.002 }).noise({ dur: 0.008, f0: 3000, g: 0.3 })),
  steam: one(1, 1.5, (p) => { p.tone({ dur: 0.3, f0: 128, f1: 52, drop: 0.05, g: 1 }).noise({ dur: 1.1, f0: 3300, f1: 4800, q: 0.5, g: 1, a: 0.012, k: 3.6 }).noise({ dur: 1.2, f0: 800, f1: 520, q: 0.7, g: 0.7, a: 0.02, k: 4 }).grains({ t: 0.5, dur: 0.8, n: 12, lo: 1500, hi: 4000, g: 0.2 }); }),
  coil: one(1, 1.2, (p) => { p.noise({ dur: 0.03, f0: 5000, type: 'hp', a: 0.0003, g: 1.3 }).tone({ dur: 0.75, f0: 100, f1: 97, wave: 'pulse', g: 0.55, k: 2.4, flutter: [50, 0.8] }).tone({ dur: 0.3, f0: 150, f1: 48, drop: 0.04, g: 1 }).grains({ dur: 0.75, n: 70, lo: 2200, hi: 8800, g: 1, len: 0.005, even: true }).noise({ dur: 0.75, f0: 4300, q: 0.8, g: 0.35, k: 2.4, flutter: [33, 0.8] }); }),
  sparks: one(1, 1.4, (p) => { p.tone({ dur: 0.35, f0: 165, f1: 50, drop: 0.05, g: 1.1 }).noise({ dur: 0.95, f0: 5600, f1: 4200, q: 0.6, g: 0.9, a: 0.006, k: 3 }).noise({ dur: 0.9, f0: 700, f1: 420, q: 0.6, g: 0.6, a: 0.01, k: 3.4 }).grains({ dur: 1.2, n: 80, lo: 2600, hi: 9000, g: 0.55, len: 0.005, even: true }); }),

  // the sea over the wall: it draws breath and rises, then falls on the concrete and runs off
  warnWave: one(1, 1.1, (p) => { p.noise({ dur: 1, f0: 190, f1: 900, q: 0.7, hill: 0.97 }).noise({ dur: 1, f0: 1800, f1: 3600, q: 0.6, g: 0.4, hill: 0.97, flutter: [9, 0.4] }).tone({ dur: 1, f0: 58, f1: 87, g: 0.5, hill: 0.97 }); for (const t of [0.05, 0.4, 0.68, 0.88]) p.ring({ t, f: [622, 1244, 1890], ring: 0.09, g: 0.32 }); }),
  wave: one(1, 2, (p) => p.tone({ dur: 0.45, f0: 92, f1: 36, drop: 0.07, g: 1.2 }).noise({ dur: 1.0, f0: 1500, f1: 480, q: 0.45, g: 1.3, a: 0.008, k: 3 }).noise({ dur: 1.6, f0: 4200, f1: 2300, q: 0.5, g: 0.6, a: 0.05, k: 3 }).grains({ t: 0.25, dur: 1.6, n: 90, lo: 700, hi: 4200, g: 0.4, len: 0.012 })),
  horn: one(1, 3.6, (p) => p.tone({ dur: 3.2, f0: 92.5, f1: 91.4, wave: 'saw', g: 0.6, a: 0.3, k: 1.1 }).tone({ dur: 3.2, f0: 138.6, f1: 137.4, wave: 'saw', g: 0.35, a: 0.3, k: 1.1 }).filter(520).noise({ dur: 3, f0: 180, type: 'lp', g: 0.12, a: 0.3, k: 1.2 })),

  // --- the match itself
  bell: one(1, 3.2, (p) => p.ring({ f: [349, 698, 847, 1192, 1741, 2389, 3120], ring: 2.9, tilt: 0.75, loose: 0, soft: 0.001 }).ring({ f: [350.4, 851], ring: 2.6, g: 0.4, loose: 0 }).noise({ dur: 0.03, f0: 2700, f1: 1500, q: 0.7, g: 0.5, a: 0.0004 })),
  go: one(1, 1.6, (p) => { for (const t of [0, 0.16]) p.tone({ t, dur: 0.6, f0: 165, f1: t ? 49 : 65, drop: 0.045, g: t ? 1.5 : 0.8 }).noise({ t, dur: 0.12, f0: 1700, f1: 300, q: 0.6, g: t ? 1 : 0.5 }).ring({ t, f: [131, 197, 294, 441], ring: t ? 0.9 : 0.25, g: 0.5 }); p.drive(1.7); }),
  ko: one(1, 2.8, (p) => { p.noise({ dur: 0.02, f0: 3300, type: 'hp', a: 0.0003 }).tone({ dur: 1.5, f0: 155, f1: 33, drop: 0.12, g: 1.5, k: 5 }).noise({ dur: 0.7, f0: 2400, f1: 110, type: 'lp', g: 1.2 }).drive(2.4); p.noise({ t: 0.1, dur: 2.4, f0: 260, f1: 60, type: 'lp', g: 0.5, a: 0.1 }).ring({ f: [98, 147, 233, 349], ring: 2, g: 0.35 }); }),
  over: one(1, 1.9, (p) => { for (const t of [0, 0.42]) p.tone({ t, dur: t ? 1.1 : 0.32, f0: 233, wave: 'saw', g: 0.5, a: 0.015, k: 2.6 }).tone({ t, dur: t ? 1.1 : 0.32, f0: 294.5, wave: 'saw', g: 0.4, a: 0.015, k: 2.6 }); p.filter(1500); }),
  hush: one(1, 2.4, (p) => p.tone({ dur: 2, f0: 170, f1: 31, g: 1, a: 0.01, k: 4 }).noise({ dur: 1.8, f0: 3800, f1: 90, type: 'lp', q: 1, g: 0.6, a: 0.02, k: 4 })),
  heart: one(2, 0.6, (p, i) => { for (const [t, g] of [[0, 1], [0.21 + i * 0.01, 0.7]]) p.tone({ t, dur: 0.17, f0: 92, f1: 44, drop: 0.03, g, a: 0.004 }).noise({ t, dur: 0.05, f0: 240, type: 'lp', g: 0.4 * g }); }),
  refuse: one(1, 0.2, (p) => p.tone({ dur: 0.07, f0: 142, f1: 112, wave: 'tri' }).noise({ t: 0.05, dur: 0.1, f0: 620, f1: 300, type: 'lp', g: 0.7 }).ring({ f: [310, 517], ring: 0.05, g: 0.4 })),
  stomp: one(2, 0.7, (p) => { for (const t of [0, 0.19]) p.tone({ t, dur: 0.24, f0: 130, f1: 55, drop: 0.03, g: t ? 1 : 0.7 }).noise({ t, dur: 0.09, f0: 900, f1: 250, type: 'lp', g: t ? 0.9 : 0.6 }); }),

  // --- things that happen now and then in a place
  drip: one(4, 0.3, (p) => { const f = p.between(900, 1500); p.tone({ dur: 0.05, f0: f, f1: f * 1.9, a: 0.002 }).tone({ t: p.between(0.07, 0.12), dur: 0.04, f0: f * 1.3, f1: f * 2.2, g: 0.4, a: 0.002 }).noise({ dur: 0.012, f0: 3800, g: 0.3 }); }),
  train: one(1, 7, (p) => { p.noise({ dur: 6.8, f0: 150, f1: 230, type: 'lp', q: 1, hill: 0.5, pass: true }).noise({ dur: 6.8, f0: 620, f1: 900, q: 1, g: 0.35, hill: 0.5, pass: true }); for (let i = 0; i < 26; i++) { const t = 0.5 + i * 0.225 + (i & 1 ? 0.075 : 0), g = Math.sin((Math.PI * t) / 6.9) ** 2; p.ring({ t, f: [207, 388, 655], ring: 0.09, g: 0.55 * g }); } p.filter(1700); }),
  crackle: one(4, 0.5, (p) => p.grains({ dur: 0.4, n: 9, lo: 900, hi: 5200, g: 1, len: 0.007 }).noise({ dur: 0.03, f0: 1300, f1: 600, q: 0.8, g: 0.8, a: 0.0005 })),
  collapse: one(2, 4, (p) => p.noise({ dur: 3.6, f0: 260, f1: 70, type: 'lp', q: 1, a: 0.25, k: 4.5 }).grains({ dur: 2.8, n: 70, lo: 200, hi: 1100, g: 0.5, len: 0.05, q: 1.8 }).tone({ dur: 1.4, f0: 62, f1: 34, g: 0.7, a: 0.05 }).filter(1200)),
  groan: one(3, 2.6, (p) => { const f = p.between(68, 96); p.tone({ dur: 2.2, f0: f, f1: f * p.between(0.8, 1.3), wave: 'saw', g: 0.6, hill: 0.4, wobble: [p.between(3, 6), 0.05], flutter: [p.between(17, 26), 0.6] }).noise({ dur: 2.2, f0: f * 5.1, f1: f * 6.3, q: 14, g: 0.9, hill: 0.45 }).noise({ dur: 2.2, f0: f * 9.3, f1: f * 8.1, q: 16, g: 0.6, hill: 0.4 }).filter(1900); }),
  puff: one(3, 1, (p) => p.noise({ dur: p.between(0.5, 0.9), f0: 2600, f1: 3900, q: 0.6, a: 0.02, k: 4 }).noise({ dur: 0.5, f0: 700, q: 0.7, g: 0.35, a: 0.03 })),
  alarm: one(1, 1.7, (p) => p.tone({ dur: 0.7, f0: 311, f1: 415, wave: 'saw', g: 0.6, hill: 0.8, steep: 1 }).tone({ t: 0.8, dur: 0.7, f0: 311, f1: 415, wave: 'saw', g: 0.6, hill: 0.8, steep: 1 }).filter(1100)),
} satisfies Record<string, Sound>;

export type SoundName = keyof typeof SOUNDS | `${'step' | 'scuff' | 'land' | 'fall' | 'slide'}_${Floor}`;

/** One take of one sound, ready to play: loudest sample 0.9, or an even loudness for the ones that go round. */
export function makeSound(name: string, take: number): Float32Array {
  const s = (SOUNDS as Record<string, Sound>)[name], p = new Pad(s.seconds + (s.loop ? 0.2 : 0.02), rnd(hash(name) + take * 7919), s.loop ? s.seconds : 0);
  s.make(p, take);
  if (!s.loop) return p.done();
  const d = toLevel([round(p, s.seconds)], 0.2);
  let top = 0; for (const v of d[0]) top = Math.max(top, Math.abs(v));
  return top > 0.95 ? toPeak(d, 0.95)[0] : d[0];
}
