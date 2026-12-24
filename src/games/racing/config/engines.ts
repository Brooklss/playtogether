/**
 * What is under each bonnet (same order as CAR_STYLES). Plain data: the sound
 * is calculated from it by `sound/engineVoice.ts`, and the gears drive both the
 * sound and the rev counter.
 *
 * How to read the firing order: every cylinder fires once in two turns of the
 * crankshaft, so `at` runs from 0 to 1 over 720°. Which cylinders share an
 * exhaust pipe (`bank`), and how evenly they arrive there, is most of what
 * makes a V8 burble, a boxer throb and a V10 scream.
 */
export interface Cylinder {
  /** When its exhaust valve opens, as a fraction of 720°. */
  at: number;
  /** Which exhaust pipe it empties into. */
  bank: 0 | 1;
  /** Length of its own pipe before they join, in metres. */
  header: number;
}

export interface EngineSpec {
  name: string;
  cylinders: Cylinder[];
  idle: number;
  /** Where the driver changes up, and where the limiter cuts in (rpm). */
  shift: number;
  redline: number;
  /** Speed in m/s at which each gear reaches `shift`. */
  gears: number[];
  /** Seconds a gear change takes. */
  shiftTime: number;
  /** How quickly it revs up with no load on it (1 = ordinary road car). */
  free: number;
  exhaust: {
    /** From where the cylinders join to the open end (m), one per bank. */
    pipe: [number, number];
    /** How strongly the open end throws sound back into the pipe, 0..1. */
    ring: number;
    /** Highest frequency the silencer lets through at idle and at full throttle (Hz). */
    mute: [number, number];
    /** Crossover between the two pipes, 0 = separate … 0.5 = fully mixed. */
    cross: number;
    /** How much loud pulses sharpen into shock waves on their way out (0 = never). */
    shock: number;
    /** Hiss of gas rushing through, 0..1. */
    rasp: number;
    /** How hard the sound is driven at full throttle. */
    drive: number;
    /** Resonances of silencer and bodywork: [Hz, sharpness, strength]. */
    body: [number, number, number][];
  };
  /** Length of one exhaust pulse in milliseconds at 3000 rpm: [rise, fall]. */
  pulse: [number, number];
  /** How much cylinders differ from one turn to the next, 0..1. */
  uneven: number;
  /** Fuel popping in the exhaust when you lift off, 0..1. */
  crackle: number;
  intake: { level: number; tone: number };
  /** Valves, chains and injectors ticking. */
  ticks: number;
  /** Straight-cut racing gears whining with the wheels. */
  gearWhine: number;
  /** Belt-driven supercharger: tone per turn of the engine, and strength. */
  blower?: { ratio: number; level: number };
  turbo?: { level: number; valve: number };
  /** Hard knock of diesel fuel igniting. */
  knock?: number;
  /** Evens out how loud the engines are next to each other. */
  gain: number;
}

const even = (n: number, bank: (i: number) => 0 | 1, header: (i: number) => number): Cylinder[] =>
  Array.from({ length: n }, (_, i) => ({ at: i / n, bank: bank(i), header: header(i) }));

/** Cross-plane V8: the banks take turns unevenly (L R L L R L R R). That is the burble. */
const crossplane = (header: (i: number) => number) => even(8, (i) => ([0, 1, 0, 0, 1, 0, 1, 1] as const)[i], header);
/** Boxer four with one long and one short pair of pipes: two pulses close together, then a gap. */
const boxer = (long: number, short: number) => even(4, () => 0, (i) => (i === 1 || i === 2 ? long : short));

export const ENGINES: EngineSpec[] = [
  {
    name: 'Flat-plane V8', cylinders: even(8, (i) => (i % 2) as 0 | 1, (i) => 0.52 + (i % 3) * 0.02),
    idle: 1000, shift: 8300, redline: 8700, gears: [13, 20, 28, 36, 46, 62], shiftTime: 0.09, free: 1.5,
    exhaust: { pipe: [1.55, 1.62], ring: 0.5, mute: [1700, 6200], shock: 15, cross: 0.12, rasp: 0.26, drive: 1.9, body: [[118, 1.6, 0.5], [245, 2, 0.5], [520, 2.4, 0.6], [1150, 2.6, 0.7], [2350, 2.4, 0.4]] },
    pulse: [0.34, 1.5], uneven: 0.1, crackle: 0.55, intake: { level: 0.5, tone: 410 }, ticks: 0.35, gearWhine: 0.05, gain: 0.98,
  },
  {
    name: 'Turbo boxer four', cylinders: boxer(1.18, 0.5),
    idle: 850, shift: 6900, redline: 7300, gears: [12, 19, 27, 36, 47, 60], shiftTime: 0.13, free: 1.15,
    exhaust: { pipe: [2.35, 2.35], ring: 0.42, mute: [1300, 4600], shock: 14, cross: 0, rasp: 0.24, drive: 1.7, body: [[92, 1.5, 0.75], [176, 1.8, 0.35], [390, 2.2, 0.6], [840, 2.4, 0.8], [1700, 2.2, 0.6]] },
    pulse: [0.5, 2.7], uneven: 0.14, crackle: 0.35, intake: { level: 0.42, tone: 300 }, ticks: 0.4, gearWhine: 0.06, turbo: { level: 0.55, valve: 0.75 }, gain: 1.4,
  },
  {
    name: 'V10', cylinders: even(10, (i) => (i % 2) as 0 | 1, (i) => 0.46 + (i % 5) * 0.012),
    idle: 1050, shift: 8600, redline: 9000, gears: [15, 23, 31, 39, 48, 64], shiftTime: 0.06, free: 1.7,
    exhaust: { pipe: [1.3, 1.36], ring: 0.52, mute: [2100, 7000], shock: 16, cross: 0.2, rasp: 0.24, drive: 2.1, body: [[132, 1.6, 0.45], [280, 2, 0.5], [640, 2.4, 0.65], [1400, 2.6, 0.75], [2900, 2.4, 0.4]] },
    pulse: [0.3, 1.25], uneven: 0.09, crackle: 0.8, intake: { level: 0.6, tone: 470 }, ticks: 0.3, gearWhine: 0.16, gain: 0.94,
  },
  {
    name: 'Rally boxer four', cylinders: boxer(1.26, 0.46),
    idle: 1150, shift: 7100, redline: 7600, gears: [11, 17, 24, 32, 42, 58], shiftTime: 0.06, free: 1.4,
    exhaust: { pipe: [1.95, 1.95], ring: 0.48, mute: [1700, 5800], shock: 19, cross: 0, rasp: 0.32, drive: 2.3, body: [[104, 1.6, 0.75], [205, 1.8, 0.4], [450, 2.2, 0.65], [980, 2.4, 0.85], [2100, 2.2, 0.55]] },
    pulse: [0.42, 2.3], uneven: 0.2, crackle: 1, intake: { level: 0.45, tone: 330 }, ticks: 0.4, gearWhine: 0.42, turbo: { level: 0.7, valve: 1 }, gain: 1.25,
  },
  {
    name: 'Stock-car V8', cylinders: crossplane((i) => 0.78 + (i % 2) * 0.03),
    idle: 1200, shift: 8000, redline: 8400, gears: [18, 29, 41, 62], shiftTime: 0.13, free: 1.25,
    exhaust: { pipe: [1.7, 1.86], ring: 0.54, mute: [2300, 6200], shock: 19, cross: 0.05, rasp: 0.28, drive: 2.5, body: [[84, 1.5, 0.8], [168, 1.8, 0.6], [340, 2.2, 0.55], [760, 2.4, 0.8], [1650, 2.2, 0.55]] },
    pulse: [0.36, 2.1], uneven: 0.16, crackle: 0.6, intake: { level: 0.5, tone: 260 }, ticks: 0.5, gearWhine: 0.3, gain: 0.94,
  },
  {
    name: 'Racing V10', cylinders: even(10, (i) => (i % 2) as 0 | 1, (i) => 0.38 + (i % 5) * 0.008),
    idle: 3600, shift: 13200, redline: 13900, gears: [17, 25, 32, 39, 46, 54, 66], shiftTime: 0.035, free: 2.6,
    exhaust: { pipe: [0.72, 0.75], ring: 0.5, mute: [4600, 8600], shock: 14, cross: 0.06, rasp: 0.24, drive: 2.4, body: [[190, 1.6, 0.4], [420, 2, 0.5], [980, 2.4, 0.7], [1950, 2.4, 0.7], [3700, 2.2, 0.3]] },
    pulse: [0.2, 0.75], uneven: 0.08, crackle: 0.45, intake: { level: 0.7, tone: 640 }, ticks: 0.25, gearWhine: 0.5, gain: 0.93,
  },
  {
    name: 'Turbo-diesel straight six', cylinders: even(6, () => 0, (i) => 0.4 + i * 0.05),
    idle: 700, shift: 3500, redline: 3900, gears: [9, 15, 22, 31, 42, 58], shiftTime: 0.2, free: 0.7,
    exhaust: { pipe: [3.1, 3.1], ring: 0.46, mute: [1300, 3600], shock: 13, cross: 0, rasp: 0.22, drive: 1.9, body: [[62, 1.5, 0.9], [124, 1.8, 0.6], [270, 2.2, 0.6], [640, 2.4, 0.8], [1450, 2, 0.5]] },
    pulse: [0.7, 3.6], uneven: 0.1, crackle: 0, intake: { level: 0.5, tone: 190 }, ticks: 0.6, gearWhine: 0.08, turbo: { level: 1, valve: 0.6 }, knock: 0.8, gain: 1.55,
  },
  {
    name: 'Supercharged V8', cylinders: crossplane((i) => 0.86 + ((i * 3) % 4) * 0.05),
    idle: 780, shift: 6300, redline: 6700, gears: [16, 26, 36, 47, 62], shiftTime: 0.15, free: 1.1,
    exhaust: { pipe: [2.5, 2.72], ring: 0.46, mute: [1500, 5000], shock: 17, cross: 0.08, rasp: 0.27, drive: 2.3, body: [[70, 1.5, 0.9], [138, 1.8, 0.65], [300, 2, 0.4], [680, 2.4, 0.85], [1500, 2.2, 0.65]] },
    pulse: [0.42, 2.9], uneven: 0.24, crackle: 0.7, intake: { level: 0.35, tone: 230 }, ticks: 0.4, gearWhine: 0.05, blower: { ratio: 9.6, level: 0.5 }, gain: 1.12,
  },
];
export const engineOf = (car: number): EngineSpec => ENGINES[car] ?? ENGINES[0];
