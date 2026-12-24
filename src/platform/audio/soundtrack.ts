/**
 * The soundtrack: full tracks with drums, bass, arpeggio, pads and a tune,
 * written as data and computed once into a loop by a worker (songWorker.ts).
 * Playing a finished loop costs nothing and can't stutter when the game is busy.
 */
type Note = [step: number, degree: number, length: number];

interface Song {
  bpm: number;
  /** MIDI note of the key. */
  root: number;
  scale: number[];
  /** Chord (scale degree) of each bar, repeating. */
  chords: number[];
  /** 16 steps. Kick: x. Snare/clap: x. Hats: x closed, o open. */
  kick: string; snare: string; hats: string;
  /** Bass: 16 steps, 0 = chord root, 8 = an octave up, . = rest. */
  bass: string;
  /** Arpeggio: chord notes 0-5, 16 steps. */
  arp: string;
  /** The tune: four bars of 16 steps. */
  hook: Note[];
  /** Answer to the tune, played the second time round. */
  answer: Note[];
  lead: Wave; dirt: number; bright: number; swing: number;
  /** Quiet pieces: plucked notes instead of synths, soft bass, slow pads, no build-ups. */
  calm?: boolean;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], DESERT = [0, 1, 4, 5, 7, 8, 10];
export const SONGS: Record<string, Song> = {
  // Laid-back start screen.
  menu: { bpm: 104, root: 57, scale: MINOR, chords: [0, 5, 2, 6], kick: 'x.....x...x.....', snare: '....x.......x...', hats: 'x.x.x.x.x.x.x.xo', bass: '0..0..0...0.8.0.', arp: '0.2.1.3.2.4.1.3.', lead: 'triangle', dirt: 0, bright: 0.7, swing: 0.12,
    hook: [[0, 7, 5], [6, 9, 3], [10, 8, 5], [16, 7, 8], [26, 4, 5], [32, 9, 5], [38, 11, 3], [42, 9, 5], [48, 8, 12]], answer: [[0, 11, 5], [6, 9, 3], [10, 8, 5], [16, 9, 8], [26, 7, 5], [32, 9, 5], [38, 8, 3], [42, 7, 5], [48, 6, 6], [56, 4, 6]] },
  // Sunny, four on the floor.
  coastal: { bpm: 126, root: 54, scale: MINOR, chords: [5, 6, 0, 2], kick: 'x...x...x...x...', snare: '....x.......x...', hats: 'x.o.x.o.x.o.x.ox', bass: '..0...0.8.0...08', arp: '0.2.3.2.4.3.2.3.', lead: 'sawtooth', dirt: 0, bright: 1, swing: 0.05,
    hook: [[0, 9, 3], [3, 9, 3], [6, 11, 4], [12, 9, 3], [16, 8, 3], [19, 8, 3], [22, 9, 4], [28, 7, 3], [32, 7, 3], [35, 7, 3], [38, 9, 6], [48, 8, 3], [51, 7, 3], [54, 6, 8]], answer: [[0, 9, 3], [3, 11, 3], [6, 12, 6], [16, 11, 3], [19, 9, 3], [22, 8, 6], [32, 9, 3], [35, 9, 3], [38, 11, 3], [42, 12, 4], [48, 13, 4], [54, 11, 9]] },
  // Night-city synthwave.
  neon: { bpm: 116, root: 53, scale: MINOR, chords: [0, 0, 5, 6], kick: 'x...x...x...x...', snare: '....x.......x...', hats: 'x.x.x.x.x.x.x.x.', bass: '0000008000000080', arp: '0123421301234213', lead: 'sawtooth', dirt: 0.25, bright: 0.85, swing: 0,
    hook: [[0, 7, 6], [8, 8, 2], [10, 9, 6], [16, 11, 8], [26, 9, 5], [32, 9, 6], [40, 8, 2], [42, 7, 6], [48, 8, 14]], answer: [[0, 11, 6], [8, 12, 2], [10, 13, 6], [16, 14, 8], [26, 11, 5], [32, 12, 6], [40, 11, 2], [42, 9, 6], [48, 10, 6], [56, 8, 7]] },
  // Desert breakbeat with a snarling riff.
  canyon: { bpm: 134, root: 52, scale: DESERT, chords: [0, 0, 1, 0, 0, 0, 6, 1], kick: 'x..x..x...x..x..', snare: '....x..x.x..x...', hats: 'xxoxxxoxxxoxxxox', bass: '0.0..08.0.0.8.0.', arp: '0...2..0..3...2.', lead: 'square', dirt: 1, bright: 0.8, swing: 0.04,
    hook: [[0, 7, 2], [2, 8, 2], [4, 9, 4], [10, 8, 2], [12, 7, 4], [16, 7, 2], [18, 8, 2], [20, 9, 2], [22, 11, 6], [32, 12, 3], [35, 11, 3], [38, 9, 4], [44, 8, 4], [48, 7, 12]], answer: [[0, 11, 3], [3, 12, 3], [6, 11, 4], [12, 9, 4], [16, 8, 3], [19, 9, 3], [22, 8, 8], [32, 7, 2], [34, 8, 2], [36, 9, 2], [38, 11, 2], [40, 12, 6], [48, 14, 6], [56, 11, 7]] },
  // Fast and icy drum & bass.
  snow: { bpm: 172, root: 50, scale: DORIAN, chords: [0, 0, 3, 3, 5, 5, 4, 6], kick: 'x.........x.....', snare: '....x.......x...', hats: 'x.xxx.x.x.xxx.xo', bass: '0.....0..0..8...', arp: '0.3.2.4.3.5.2.4.', lead: 'triangle', dirt: 0.35, bright: 1, swing: 0,
    hook: [[0, 11, 10], [12, 9, 4], [16, 8, 12], [32, 9, 10], [44, 11, 4], [48, 7, 14]], answer: [[0, 11, 6], [8, 12, 6], [16, 14, 12], [32, 13, 6], [40, 12, 6], [48, 11, 8], [58, 9, 5]] },
  // Plucked spring melody over a light, quick beat.
  sakura: { bpm: 140, root: 57, scale: MINOR, chords: [5, 6, 0, 0, 5, 6, 2, 4], kick: 'x.....x...x.....', snare: '....x.......x..x', hats: 'x.x.xox.x.x.xox.', bass: '0..0..4.0..8..4.', arp: '0.3.1.4.2.5.3.1.', lead: 'triangle', dirt: 0.1, bright: 0.9, swing: 0.05,
    hook: [[0, 9, 3], [3, 11, 3], [6, 12, 6], [14, 11, 2], [16, 9, 4], [20, 7, 8], [32, 9, 3], [35, 11, 3], [38, 14, 6], [46, 12, 2], [48, 11, 12]], answer: [[0, 14, 3], [3, 16, 3], [6, 14, 6], [14, 12, 2], [16, 11, 4], [20, 9, 8], [32, 7, 3], [35, 9, 3], [38, 11, 6], [46, 9, 2], [48, 7, 14]] },
  // Heavy and threatening, with half-time drums.
  ember: { bpm: 146, root: 49, scale: DESERT, chords: [0, 0, 1, 0, 5, 5, 1, 1], kick: 'x..x....x.x.....', snare: '........x.......', hats: 'x.xxx.xxx.xxx.xo', bass: '0.00.0.80.00.1..', arp: '0..1..2..1..3..2', lead: 'sawtooth', dirt: 1, bright: 0.65, swing: 0,
    hook: [[0, 7, 6], [6, 8, 2], [8, 7, 6], [16, 11, 8], [26, 9, 4], [32, 8, 6], [38, 9, 2], [40, 8, 6], [48, 7, 14]], answer: [[0, 14, 6], [6, 12, 2], [8, 11, 6], [16, 12, 8], [26, 11, 4], [32, 9, 6], [40, 8, 6], [48, 7, 6], [56, 4, 7]] },
  // Straight, driving race-day rock.
  circuit: { bpm: 150, root: 52, scale: DORIAN, chords: [0, 0, 3, 3, 6, 6, 0, 4], kick: 'x.x...x.x.x...x.', snare: '....x.......x...', hats: 'x.x.x.x.x.x.x.xo', bass: '0.0.0.0.0.0.0.8.', arp: '0.1.2.1.3.1.2.1.', lead: 'sawtooth', dirt: 0.7, bright: 0.9, swing: 0,
    hook: [[0, 7, 3], [4, 9, 3], [8, 11, 7], [16, 10, 3], [20, 9, 3], [24, 7, 7], [32, 9, 3], [36, 11, 3], [40, 12, 7], [48, 11, 12]], answer: [[0, 14, 7], [8, 12, 3], [12, 11, 3], [16, 12, 7], [24, 9, 7], [32, 11, 3], [36, 10, 3], [40, 9, 7], [48, 7, 14]] },
  // Rootlight: a sleeping greenhouse, flooded pipes, a storm, and the place where it is quiet.
  rootlight1: { bpm: 84, root: 57, scale: DORIAN, chords: [0, 3, 0, 4, 5, 3, 0, 0], kick: '................', snare: '................', hats: '..x...x...x...x.', bass: '0.......4.......', arp: '0.2.4.3.2.1.3.2.', lead: 'triangle', dirt: 0, bright: 0.55, swing: 0.1, calm: true,
    hook: [[0, 7, 6], [8, 9, 4], [12, 8, 4], [16, 7, 10], [32, 5, 6], [40, 7, 4], [44, 8, 4], [48, 4, 12]], answer: [[0, 11, 6], [8, 9, 4], [12, 8, 4], [16, 9, 10], [32, 8, 6], [40, 7, 4], [44, 5, 4], [48, 7, 14]] },
  rootlight2: { bpm: 76, root: 50, scale: MINOR, chords: [0, 0, 5, 6, 3, 3, 4, 4], kick: 'x.......x.......', snare: '................', hats: '....x.......x...', bass: '0.....0.4.......', arp: '0...3.2...4.1...', lead: 'sine', dirt: 0, bright: 0.45, swing: 0, calm: true,
    hook: [[0, 9, 10], [12, 8, 4], [16, 7, 12], [32, 11, 8], [42, 9, 4], [48, 8, 14]], answer: [[0, 7, 8], [10, 8, 4], [16, 9, 12], [32, 6, 8], [42, 7, 4], [48, 4, 14]] },
  rootlight3: { bpm: 100, root: 52, scale: MINOR, chords: [0, 5, 2, 6, 0, 5, 3, 4], kick: 'x.....x...x.....', snare: '........x.......', hats: 'x.x.x.x.x.x.x.x.', bass: '0..0..4.0..0..4.', arp: '0.2.4.5.4.2.3.1.', lead: 'triangle', dirt: 0, bright: 0.75, swing: 0.06, calm: true,
    hook: [[0, 7, 3], [3, 9, 3], [6, 11, 8], [16, 12, 3], [19, 11, 3], [22, 9, 8], [32, 11, 3], [35, 9, 3], [38, 8, 8], [48, 9, 14]], answer: [[0, 14, 6], [8, 13, 3], [11, 12, 3], [16, 11, 10], [32, 9, 6], [40, 11, 3], [43, 8, 3], [48, 7, 14]] },
  rootlight4: { bpm: 66, root: 49, scale: DESERT, chords: [0, 0, 1, 0, 5, 5, 1, 0], kick: 'x..x............', snare: '................', hats: '................', bass: '0...............', arp: '0.......2...1...', lead: 'sine', dirt: 0, bright: 0.3, swing: 0, calm: true,
    hook: [[0, 7, 14], [16, 8, 14], [32, 9, 8], [42, 8, 4], [48, 7, 14]], answer: [[0, 11, 14], [16, 9, 14], [32, 8, 14], [48, 4, 14]] },
  // Something is right behind you.
  rootlightRun: { bpm: 152, root: 49, scale: MINOR, chords: [0, 0, 5, 5, 3, 3, 4, 4], kick: 'x.....x.x.....x.', snare: '....x.......x...', hats: 'x.x.x.x.x.x.x.x.', bass: '0.0.0.8.0.0.8.4.', arp: '0.1.2.3.4.3.2.1.', lead: 'sawtooth', dirt: 0.45, bright: 0.8, swing: 0,
    hook: [[0, 7, 3], [4, 7, 3], [8, 8, 3], [12, 9, 4], [16, 11, 10], [32, 9, 3], [36, 9, 3], [40, 8, 3], [44, 7, 4], [48, 6, 12]], answer: [[0, 14, 6], [8, 13, 6], [16, 12, 6], [24, 11, 6], [32, 9, 6], [40, 11, 6], [48, 12, 14]] },
  test: { bpm: 128, root: 55, scale: MINOR, chords: [0, 2, 5, 6], kick: 'x...x...x...x...', snare: '....x.......x...', hats: '..x...x...x...x.', bass: '0..0..0.0..0..8.', arp: '0.2.4.2.0.2.4.3.', lead: 'square', dirt: 0.1, bright: 0.8, swing: 0,
    hook: [[0, 7, 4], [6, 9, 4], [12, 11, 4], [16, 9, 10], [32, 8, 4], [38, 9, 4], [44, 8, 4], [48, 7, 12]], answer: [[0, 11, 4], [6, 9, 4], [12, 8, 4], [16, 9, 10], [32, 7, 4], [38, 8, 4], [44, 9, 4], [48, 11, 12]] },
};

const BARS = 40, TAIL = 2.5, RATE = 32000;

/** Which instruments play in a bar: a build, tune, breakdown and a bigger finish. */
function arrangement(bar: number) {
  const breakdown = bar >= 20 && bar < 24;
  return {
    drums: !breakdown, light: bar < 4, bass: !breakdown, arp: true, pad: bar >= 4,
    lead: (bar >= 8 && bar < 16) || bar >= 24, high: bar >= 32, breakdown,
    crash: bar === 0 || bar === 8 || bar === 24 || bar === 32, fill: bar % 8 === 7 && bar !== 23,
  };
}

type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth';
type Pass = 'low' | 'band' | 'high';
interface Bus { l: Float32Array; r: Float32Array }

/** Resonant filter (state variable), one sample at a time. */
class Filter {
  private a = 0; private b = 0; private g = 0; private k = 1; private h = 1;
  constructor(private pass: Pass, private rate: number) {}
  set(f: number, q: number) {
    this.g = Math.tan(Math.PI * Math.min(0.45, f / this.rate));
    this.k = 1 / q;
    this.h = 1 / (1 + this.g * (this.g + this.k));
  }
  run(x: number) {
    const hi = (x - (this.g + this.k) * this.a - this.b) * this.h, bp = this.g * hi + this.a, lo = this.g * bp + this.b;
    this.a = this.g * hi + bp;
    this.b = this.g * bp + lo;
    return this.pass === 'low' ? lo : this.pass === 'band' ? bp * this.k : hi;
  }
}

/** Rounds off the jump of a saw or square so it doesn't whistle. */
const blep = (p: number, d: number) => {
  if (p < d) { const x = p / d; return x + x - x * x - 1; }
  if (p > 1 - d) { const x = (p - 1) / d; return x * x + x + x + 1; }
  return 0;
};

/** Compute a whole song as a seamless stereo loop. Slow-ish: run it in the worker. */
export function renderSong(name: string, rate = RATE): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const s = SONGS[name] ?? SONGS.menu, step = 60 / s.bpm / 4, bar = step * 16;
  const n = Math.round(bar * BARS * rate), total = n + Math.ceil(TAIL * rate);
  let seed = 9;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const noise = new Float32Array(rate * 2);
  for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 2 - 1;
  const freq = (deg: number, oct: number) => {
    const m = s.scale.length, note = s.root + s.scale[((deg % m) + m) % m] + 12 * (oct + Math.floor(deg / m));
    return 440 * 2 ** ((note - 69) / 12);
  };
  const bus = (): Bus => ({ l: new Float32Array(total), r: new Float32Array(total) });
  const drums = bus(), dry = bus(), arps = bus(), pads = bus(), basses = bus(), leads = bus();
  const hall = new Float32Array(total), duck = new Float32Array(total).fill(1);

  /** One note: detuned oscillators through a filter that closes. */
  const voice = (t: number, f: number, dur: number, o: { type: Wave; vol: number; to: Bus; spread?: number; voices?: number; from: number; peak: number; attack?: number; pan?: number; q?: number }) => {
    const start = Math.round(t * rate), len = Math.floor((dur + 0.05) * rate), count = o.voices ?? 1, a = (o.attack ?? 0.006) * rate, hold = Math.max(a, dur * 0.7 * rate);
    const ph: number[] = [], inc: number[] = [];
    for (let v = 0; v < count; v++) {
      ph.push(rnd());
      inc.push((f * 2 ** (((count > 1 ? (v / (count - 1) - 0.5) * 2 : 0) * (o.spread ?? 12)) / 1200)) / rate);
    }
    const lp = new Filter('low', rate), pan = ((o.pan ?? 0) + 1) * Math.PI / 4, gl = Math.cos(pan) * Math.SQRT2 * o.vol, gr = Math.sin(pan) * Math.SQRT2 * o.vol;
    const { l, r } = o.to, type = o.type, fall = Math.log(o.from / o.peak) / (dur * rate);
    for (let i = 0; i < len && start + i < total; i++) {
      if (i % 32 === 0) lp.set(Math.max(60, o.peak * Math.exp(fall * Math.min(i, dur * rate))), o.q ?? 0.9);
      let x = 0;
      for (let v = 0; v < count; v++) {
        const p = ph[v], d = inc[v];
        if (type === 'sawtooth') x += 2 * p - 1 - blep(p, d);
        else if (type === 'square') x += (p < 0.5 ? 1 : -1) + blep(p, d) - blep((p + 0.5) % 1, d);
        else if (type === 'triangle') x += 1 - 4 * Math.abs(p - 0.5);
        else x += Math.sin(p * Math.PI * 2);
        ph[v] = p + d >= 1 ? p + d - 1 : p + d;
      }
      const e = i < a ? i / a : i < hold ? 1 : (len - i) / (len - hold);
      const y = lp.run(x) * e;
      l[start + i] += y * gl;
      r[start + i] += y * gr;
    }
  };
  const hiss = (t: number, dur: number, vol: number, pass: Pass, f: number, q = 0.7, pan = 0, toHall = false) => {
    const start = Math.round(t * rate), len = Math.floor(dur * rate), fl = new Filter(pass, rate), gl = Math.min(1, 1 - pan), gr = Math.min(1, 1 + pan);
    fl.set(f, q);
    let k = Math.floor(rnd() * noise.length), e = vol;
    const decay = Math.exp(Math.log(0.0005 / vol) / len);
    for (let i = 0; i < len && start + i < total; i++) {
      const y = fl.run(noise[k]) * e;
      if (++k >= noise.length) k = 0;
      e *= decay;
      if (toHall) hall[start + i] += y;
      else { drums.l[start + i] += y * gl; drums.r[start + i] += y * gr; }
    }
  };
  /** A falling drum tone. */
  const thump = (t: number, dur: number, vol: number, f0: number, f1: number, fall: number, sag = 0) => {
    const start = Math.round(t * rate), len = Math.floor(dur * rate), decay = Math.exp(Math.log(0.001 / vol) / len);
    let p = 0, e = vol;
    for (let i = 0; i < len && start + i < total; i++) {
      const x = i / rate;
      p += (f1 + (f0 - f1) * Math.exp(-x / fall) - sag * x) / rate;
      const y = Math.sin(p * Math.PI * 2) * e * Math.min(1, i / 20);
      e *= decay;
      drums.l[start + i] += y;
      drums.r[start + i] += y;
    }
  };
  const kick = (t: number) => {
    thump(t, 0.32, 1, 190, 50, 0.022, 25);
    hiss(t, 0.012, 0.35, 'high', 2500);
    const start = Math.round(t * rate), len = Math.floor(Math.min(0.24, step * 3.4) * rate);
    for (let i = 0; i < len && start + i < total; i++) duck[start + i] = 0.42 + (0.58 * i) / len;
  };
  const snare = (t: number, vol = 1) => {
    for (const d of [0, 0.011, 0.023]) hiss(t + d, 0.05, 0.3 * vol, 'band', 1700, 1.1);
    hiss(t + 0.02, 0.19, 0.42 * vol, 'band', 2300, 0.6);
    hiss(t + 0.02, 0.24, 0.3 * vol, 'high', 3500, 0.6, 0, true);
    thump(t, 0.13, 0.42 * vol, 230, 165, 0.03);
  };
  /** Noise that rises into the next section. */
  const riser = (t: number, dur: number, f0: number, f1: number, v0: number, v1: number) => {
    const start = Math.round(t * rate), len = Math.floor(dur * rate), fl = new Filter('band', rate);
    for (let i = 0; i < len && start + i < total; i++) {
      const u = i / len;
      if (i % 32 === 0) fl.set(f0 * (f1 / f0) ** u, 1.4);
      const y = fl.run(noise[i % noise.length]) * (v0 + (v1 - v0) * u) * Math.min(1, (1 - u) * 30);
      drums.l[start + i] += y;
      drums.r[start + i] += y;
    }
  };

  for (let b = 0; b < BARS; b++) {
    const a = arrangement(b), t0 = b * bar, chord = s.chords[b % s.chords.length];
    const at = (i: number) => t0 + i * step + (i % 2 ? step * s.swing : 0);
    const open = a.breakdown ? 0.4 + (b - 20) * 0.35 : a.light ? 0.45 + b * 0.12 : 1;
    if (a.crash && !s.calm) hiss(t0, 1.7, 0.24, 'high', 4200, 0.5, 0.15);
    if (b === 7 && !s.calm) riser(t0, bar, 500, 8000, 0.01, 0.15);
    if (b === 22 && !s.calm) riser(t0, bar, 500, 3000, 0.01, 0.06);
    if (b === 23 && !s.calm) riser(t0, bar, 3000, 8000, 0.06, 0.16);
    if (b === 23 && !s.calm) for (let i = 0; i < 16; i++) if (i >= 8 || i % 2 === 0) snare(at(i), 0.25 + i * 0.045);
    for (let i = 0; i < 16; i++) {
      const t = at(i), hat = s.hats[i];
      if (a.drums) {
        if (s.kick[i] === 'x' && s.calm) thump(t, 0.4, 0.55, 110, 48, 0.03, 12);
        else if (s.kick[i] === 'x' && !(a.fill && i >= 12)) kick(t);
        if (!a.light && s.snare[i] === 'x') snare(t);
        if (a.fill && i >= 11 && !s.calm) snare(t, 0.35 + (i - 11) * 0.13);
        if (hat === 'x') hiss(t, s.calm ? 0.025 : 0.045, (i % 4 === 2 ? 0.17 : 0.1) * (s.calm ? 0.35 : 1), 'high', 8200, 0.7, -0.2);
        if (hat === 'o') hiss(t, 0.17, 0.15, 'high', 7200, 0.7, 0.2);
      } else if (i % 4 === 2) hiss(t, 0.05, 0.08, 'high', 8200);
      if (s.calm) {
        // A soft upright bass and something between a harp and a music box.
        if (s.bass[i] !== '.' && b >= 2) voice(t, freq(chord + Number(s.bass[i]), -2), step * 6, { type: 'triangle', vol: 0.5, to: dry, from: 90, peak: 420 });
        if (s.arp[i] !== '.') {
          const f = freq(chord + [0, 2, 4, 7, 9, 11][Number(s.arp[i])], 1), pan = i % 4 < 2 ? -0.5 : 0.5, v = b % 8 === 7 ? 0.09 : 0.13;
          voice(t, f, step * 5, { type: 'triangle', vol: v, to: arps, from: 200, peak: 1800 + 2600 * s.bright, pan, attack: 0.003 });
          voice(t, f * 2, step * 3, { type: 'sine', vol: v * 0.4, to: arps, from: 400, peak: 7000, pan: -pan, attack: 0.002 });
        }
        continue;
      }
      if (a.bass && s.bass[i] !== '.') {
        const f = freq(chord + (s.bass[i] === '8' ? s.scale.length : 0), -2);
        voice(t, f, step * 1.35, { type: 'sawtooth', vol: 0.4, to: basses, voices: 2, spread: 7, from: 130, peak: (500 + 900 * s.bright) * open, q: 1.6 });
        voice(t, f, step * 1.35, { type: 'sine', vol: 0.42, to: dry, from: 200, peak: 400 });
      }
      if (s.arp[i] !== '.') {
        const deg = chord + [0, 2, 4, 7, 9, 11][Number(s.arp[i])];
        voice(t, freq(deg, 1), step * 0.95, { type: 'sawtooth', vol: a.lead ? 0.055 : 0.085, to: arps, voices: 2, spread: 9, from: 500, peak: (1300 + 3400 * s.bright) * open, pan: i % 4 < 2 ? -0.45 : 0.45, q: 1.3 });
      }
    }
    if (a.pad) [0, 2, 4, 7].forEach((d, i) => voice(t0, freq(chord + d, 0), bar * (s.calm ? 1.25 : 0.99), { type: 'sawtooth', vol: a.breakdown ? 0.06 : 0.042, to: pads, voices: 3, spread: 16, from: (700 + 900 * s.bright) * (s.calm ? 0.45 : 1), peak: (1200 + 1900 * s.bright) * (a.breakdown ? 0.7 : 1) * (s.calm ? 0.5 : 1), attack: s.calm ? bar * 0.35 : 0.03, pan: (i - 1.5) * 0.4 }));
    // Power chords under the dirty tracks.
    if (s.dirt > 0.6 && a.bass && !a.light) for (const i of [0, 3, 6, 10]) for (const d of [0, 4]) voice(at(i), freq(chord + d, -1), step * 1.7, { type: 'sawtooth', vol: 0.12, to: basses, voices: 2, spread: 14, from: 900, peak: 2600 });
    if (a.lead && b % 4 === 0) {
      for (const [i, deg, len] of b % 8 < 4 ? s.hook : s.answer) {
        const t = t0 + i * step, dur = len * step * 0.95;
        voice(t, freq(deg, 0), dur, { type: s.lead, vol: s.lead === 'triangle' || s.lead === 'sine' ? 0.22 : s.lead === 'square' ? 0.1 : 0.115, to: leads, voices: 3, spread: s.calm ? 6 : 11, from: 1500, peak: 3200 + 2600 * s.bright, attack: s.calm ? 0.06 : 0.012 });
        if (a.high) voice(t, freq(deg, 1), dur, { type: s.calm ? 'sine' : 'sawtooth', vol: s.calm ? 0.07 : 0.045, to: leads, voices: 3, spread: 15, from: 1800, peak: 6500 });
      }
    }
  }

  // Mixer: drums stay dry; everything else ducks under the kick and gets echo and a room.
  const bassDrive = 1 + (0.35 + s.dirt * 0.5) * 7, leadDrive = s.dirt > 0.6 ? 4.5 : 0;
  const clip = (x: number, k: number) => Math.tanh(x * k) / Math.tanh(k);
  const echo = new Float32Array(Math.round(step * 3 * rate));
  const size = (v: number) => new Float32Array(Math.round((v * rate) / 44100));
  const combs = [0, 23].map((o) => [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((v) => ({ d: size(v + o), i: 0, lp: 0 })));
  const passes = [0, 23].map((o) => [556, 441, 341, 225].map((v) => ({ d: size(v + o), i: 0 })));
  const room = (x: number, side: number) => {
    let y = 0;
    for (const c of combs[side]) {
      const v = c.d[c.i];
      c.lp = v * 0.7 + c.lp * 0.3;
      c.d[c.i] = x + c.lp * 0.8;
      if (++c.i >= c.d.length) c.i = 0;
      y += v;
    }
    for (const p of passes[side]) {
      const v = p.d[p.i], u = v - y;
      p.d[p.i] = y + v * 0.5;
      if (++p.i >= p.d.length) p.i = 0;
      y = u;
    }
    return y;
  };
  const out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(n), new Float32Array(n)];
  const attack = 1 - Math.exp(-1 / (0.008 * rate)), release = 1 - Math.exp(-1 / (0.16 * rate));
  let env = 0, sum = 0, ei = 0;
  for (let i = 0; i < total; i++) {
    const k = duck[i], ll = leads.l[i], lead = (leadDrive ? clip(ll, leadDrive) * 0.6 : ll * 0.8), bass = clip(basses.l[i], bassDrive) * 0.6;
    const al = arps.l[i], ar = arps.r[i], pl = pads.l[i], pr = pads.r[i];
    const e = echo[ei], hallIn = (ll * 0.4 + (al + ar) * 0.15 + (pl + pr) * 0.25 + e * 0.25 + hall[i] * 0.5) * 0.06;
    echo[ei] = ll * 0.35 + (al + ar) * 0.22 + e * 0.36;
    if (++ei >= echo.length) ei = 0;
    const mid = lead + bass + e * 0.3;
    let l = drums.l[i] * 0.95 + (mid + dry.l[i] + al + pl + room(hallIn, 0)) * k;
    let r = drums.r[i] * 0.95 + (mid + dry.r[i] + ar + pr + room(hallIn, 1)) * k;
    // Gentle glue compression: 3:1 above 0.25.
    const peak = Math.max(Math.abs(l), Math.abs(r));
    env += (peak - env) * (peak > env ? attack : release);
    const g = env > 0.25 ? (0.25 / env) ** (2 / 3) : 1;
    l *= g; r *= g;
    sum += l * l + r * r;
    // The ringing tail folds back onto the start, so the loop has no seam.
    out[0][i % n] += l;
    out[1][i % n] += r;
  }
  const level = 0.2 / Math.sqrt(sum / (n * 2) || 1);
  for (const d of out) for (let i = 0; i < n; i++) {
    const x = d[i] * level, m = Math.abs(x);
    d[i] = m < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((m - 0.7) / 0.28));
  }
  return out;
}

export interface SongReply { name: string; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }

let worker: Worker | null = null;
const ready = new Map<string, Promise<AudioBuffer>>();

function compose(name: string): Promise<AudioBuffer> {
  return new Promise((done, fail) => {
    worker ??= new Worker(new URL('./songWorker.ts', import.meta.url), { type: 'module' });
    const w = worker;
    const end = () => { w.removeEventListener('message', got); w.removeEventListener('error', bad); };
    const got = (e: MessageEvent<SongReply>) => {
      if (e.data.name !== name) return;
      end();
      const { left, right } = e.data, b = new AudioBuffer({ numberOfChannels: 2, length: left.length, sampleRate: RATE });
      b.copyToChannel(left, 0);
      b.copyToChannel(right, 1);
      done(b);
    };
    const bad = (e: ErrorEvent) => { end(); worker = null; fail(new Error(e.message || 'music worker failed')); };
    w.addEventListener('message', got);
    w.addEventListener('error', bad);
    w.postMessage(name);
  });
}

/** A finished loop. The start-screen track and the last two others are kept. */
export function songLoop(name: string): Promise<AudioBuffer> {
  let p = ready.get(name);
  if (!p) {
    ready.set(name, (p = compose(name)));
    p.catch(() => ready.delete(name));
    const others = [...ready.keys()].filter((k) => k !== 'menu' && k !== name);
    if (others.length > 1) ready.delete(others[0]);
  }
  return p;
}
