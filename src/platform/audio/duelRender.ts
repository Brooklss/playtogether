/**
 * Turns a duel score into stems and stingers. Runs in duelWorker.ts, never on
 * the main thread. Every note and drum is computed once and then stamped
 * wherever it is needed, which keeps a whole track to a second or two of work.
 */
import { DUEL_SONGS, OVERLAP, RATE, loopBars, stepSeconds, type Part, type Score, type Section, type Stem, type Sting } from './duelScore';

// ----------------------------------------------------------------- notes

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const pitchClass = (s: string) => (PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? 11 : 0)) % 12;
const midi = (s: string) => {
  const m = /^([A-G][#b]?)(\d)$/.exec(s);
  if (!m) throw new Error(`bad note ${s}`);
  return pitchClass(m[1]) + 12 * (Number(m[2]) + 1);
};
const QUALITY: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
  m9: [0, 3, 7, 10, 14], '7b9': [0, 4, 7, 10, 13], m7b5: [0, 3, 6, 10], sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10],
};
export interface Chord { name: string; root: number; tones: number[] }
const chord = (name: string): Chord => {
  const m = /^([A-G][#b]?)(.*)$/.exec(name), tones = m && QUALITY[m[2]];
  if (!tones) throw new Error(`bad chord ${name}`);
  return { name, root: pitchClass(m[1]), tones };
};
/** The first note at or above `low` with this pitch class. */
const above = (pc: number, low: number) => low + ((((pc - low) % 12) + 12) % 12);

export interface Ev { step: number; len: number; note: number; vel: number }

function parseLine(text: string, where: string): Ev[] {
  const out: Ev[] = [];
  let step = 0;
  text.split('|').forEach((bar, i, all) => {
    for (const tok of bar.trim().split(/\s+/)) {
      const [n, l] = tok.split(':'), len = Number(l);
      if (!(len > 0)) throw new Error(`bad length ${tok} in ${where}`);
      if (n !== '_') out.push({ step, len, note: midi(n), vel: 1 });
      step += len;
    }
    if (step < (i + 1) * 16 || (i === all.length - 1 && step % 16)) throw new Error(`${where}: bar ${i + 1} is the wrong length`);
  });
  return out;
}
const VEL: Record<string, number> = { X: 1, x: 0.74, o: 0.42 };

/** All notes of one part in one section, in steps from the section start. */
function partEvents(score: Score, name: string, sec: Section, next: Chord): Ev[] {
  const part = score.parts[name], text = sec.play[name], total = sec.bars * 16, where = `${sec.name}/${name}`;
  if (!text) return [];
  const chords = sec.chords.split(' ').map(chord);
  if (chords.length !== sec.bars) throw new Error(`${where}: ${chords.length} chords for ${sec.bars} bars`);
  const at = (step: number) => chords[step >> 4];
  if (part.kind === 'line') {
    const ev = parseLine(text, where), end = text.split('|').join(' ').trim().split(/\s+/).reduce((n, t) => n + Number(t.split(':')[1]), 0);
    if (end !== total) throw new Error(`${where}: ${end} steps, expected ${total}`);
    return ev;
  }
  if (part.kind === 'harm') return partEvents(score, part.of!, sec, next).map((e) => {
    const c = at(e.step);
    let n = e.note - 3;
    while (!c.tones.some((t) => (c.root + t) % 12 === n % 12)) n--;
    return { ...e, note: n };
  });
  const pat = text.split('|').join('');
  if (part.kind !== 'arp' && pat.length % 16) throw new Error(`${where}: pattern is ${pat.length} steps`);
  const out: Ev[] = [];
  let open = 0;
  for (let i = 0; i < total; i++) {
    const c = pat[i % pat.length];
    if (part.kind === 'drum') { if (VEL[c]) out.push({ step: i, len: 1, note: 0, vel: VEL[c] }); continue; }
    // A new bar never holds on to the old chord.
    if (i % 16 === 0) open = out.length;
    if (c === '.') { for (let k = open; k < out.length; k++) out[k].len++; continue; }
    open = out.length;
    if (c === '-') continue;
    const h = at(i), low = part.low ?? 48, root = above(h.root, low);
    if (part.kind === 'chord') {
      if (!VEL[c]) throw new Error(`${where}: ${c}`);
      for (const t of h.tones) {
        // Power chords keep their shape; everything else closes up inside one octave, so voices move little.
        const note = h.tones.length === 2 ? root + t : above((h.root + t) % 12, low);
        out.push({ step: i, len: 1, note, vel: VEL[c] });
      }
    } else if (part.kind === 'arp') {
      const k = Number(c), m = h.tones.length;
      out.push({ step: i, len: 1, note: root + (h.tones[k % m] % 12) + 12 * Math.floor(k / m), vel: i % 4 === 0 ? 1 : 0.8 });
    } else {
      const to = (i >> 4) + 1 < chords.length ? chords[(i >> 4) + 1] : next;
      const interval: Record<string, number> = { r: 0, R: 12, 3: h.tones.length > 2 ? h.tones[1] : 12, 5: h.tones[2] ?? 7, 7: h.tones[3] === undefined || h.tones[3] === 9 ? 12 : h.tones[3] };
      const note = c === 'a' ? (to.root === h.root ? root + 7 : above(to.root, low + 1) - 1) : root + interval[c];
      if (Number.isNaN(note)) throw new Error(`${where}: ${c}`);
      out.push({ step: i, len: 1, note, vel: i % 4 === 0 ? 1 : 0.86 });
    }
  }
  return out;
}

export interface Placed { part: string; bar: number; section: string; chord: Chord; ev: Ev }

/** Every note of the piece in order, bars counted from the intro. */
export function placeNotes(score: Score): Placed[] {
  const out: Placed[] = [], first = chord(score.loop[0].chords.split(' ')[0]);
  let bar = 0;
  const add = (sec: Section, next: Chord, bars = sec.bars) => {
    const chords = sec.chords.split(' ').map(chord);
    for (const name of Object.keys(sec.play)) {
      if (!score.parts[name]) throw new Error(`no part ${name}`);
      for (const ev of partEvents(score, name, sec, next)) if (ev.step < bars * 16) out.push({ part: name, bar: bar + (ev.step >> 4), section: sec.name, chord: chords[ev.step >> 4], ev: { ...ev, step: bar * 16 + ev.step } });
    }
    bar += bars;
  };
  add(score.intro, first);
  score.loop.forEach((s, i) => add(s, i + 1 < score.loop.length ? chord(score.loop[i + 1].chords.split(' ')[0]) : first));
  add(score.loop[0], first, OVERLAP);
  return out;
}

// ----------------------------------------------------------------- sound

type Wave = 'sine' | 'triangle' | 'square' | 'saw';
type Mono = Float32Array;
/** One note or drum: the same on both sides, or two takes for width. */
interface Sample { l: Mono; r: Mono }

class Filter {
  private a = 0; private b = 0; private g = 0; private k = 1; private h = 1;
  constructor(private pass: 'low' | 'band' | 'high', private rate: number, f = 1000, q = 0.7) { this.set(f, q); }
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
  if (p < d) { const v = p / d; return v + v - v * v - 1; }
  if (p > 1 - d) { const v = (p - 1) / d; return v * v + v + v + 1; }
  return 0;
};
const dice = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
/** Everything is brought to the same peak, so the levels in the score mean something. */
const level = (d: Mono) => {
  let m = 0;
  for (const v of d) m = Math.max(m, Math.abs(v));
  if (m) for (let i = 0; i < d.length; i++) d[i] /= m;
  return d;
};

interface Tone {
  wave: Wave; voices?: number; spread?: number; width?: number;
  /** Filter: starts at `cut`, settles at `to` with time constant `fall`. Multiples of the pitch if `track`. */
  cut: number; to?: number; fall?: number; q?: number; track?: boolean;
  a?: number; d?: number; s?: number; rel?: number;
  vib?: number; breath?: number; formants?: [f: number, q: number, g: number][];
  /** More partials as frequency ratios (a fifth for guitars, a sine an octave down for basses). */
  add?: [ratio: number, gain: number, wave?: Wave][];
  drive?: number; cab?: number; hp?: number;
}

function tone(rate: number, f: number, dur: number, seed: number, o: Tone): Mono {
  const rnd = dice(seed), rel = o.rel ?? 0.05, len = Math.floor((dur + rel) * rate), out = new Float32Array(len);
  const osc: { p: number; d: number; g: number; w: Wave }[] = [], n = o.voices ?? 1, base = o.track ? f : 1;
  for (const [ratio, g, w] of [[1, 1, o.wave] as [number, number, Wave?], ...(o.add ?? [])]) {
    const many = w === undefined || w === o.wave ? n : 1;
    for (let v = 0; v < many; v++) osc.push({ p: rnd(), d: (f * ratio * 2 ** ((many > 1 ? ((v / (many - 1) - 0.5) * 2 * (o.spread ?? 10) + (rnd() - 0.5) * 3) : 0) / 1200)) / rate, g: g / many, w: w ?? o.wave });
  }
  const lp = new Filter('low', rate), hp = o.hp ? new Filter('high', rate, o.hp, 0.7) : null, cab = o.cab ? new Filter('low', rate, o.cab, 0.8) : null;
  const forms = o.formants?.map(([ff, q, g]) => ({ b: new Filter('band', rate, ff, q), g }));
  const a = (o.a ?? 0.005) * rate, d = (o.d ?? 1) * rate, s = o.s ?? 1, r0 = dur * rate, w = o.width ?? 0.5, to = o.to ?? o.cut;
  const bend = new Float32Array((len >> 5) + 1).fill(1);
  if (o.vib) for (let i = 0; i < bend.length; i++) { const t = (i * 32) / rate; bend[i] += o.vib * 0.006 * Math.min(1, Math.max(0, t - 0.16) * 4) * Math.sin(t * Math.PI * 2 * 5.4); }
  // One oscillator at a time, so each loop only knows one wave.
  for (const { p: from, d: inc, g, w: wave } of osc) {
    let p = from;
    for (let i = 0; i < len; i++) {
      const dd = inc * bend[i >> 5];
      if (wave === 'saw') out[i] += (2 * p - 1 - blep(p, dd)) * g;
      else if (wave === 'square') out[i] += ((p < w ? 1 : -1) + blep(p, dd) - blep((p + 1 - w) % 1, dd) + 1 - 2 * w) * g;
      else if (wave === 'triangle') out[i] += (1 - 4 * Math.abs(p - 0.5)) * g;
      else out[i] += Math.sin(p * Math.PI * 2) * g;
      p += dd;
      if (p >= 1) p -= 1;
    }
  }
  for (let i = 0; i < len; i++) {
    if (i % 32 === 0) lp.set(Math.max(40, (to + (o.cut - to) * Math.exp(-i / rate / (o.fall ?? 0.1))) * base), o.q ?? 0.8);
    let v = out[i];
    if (o.breath) v += (rnd() * 2 - 1) * o.breath * (0.3 + Math.exp(-i / rate / 0.05));
    const e = (i < a ? i / a : s + (1 - s) * Math.exp(-(i - a) / d)) * (i > r0 ? (1 - (i - r0) / (len - r0)) ** 2 : 1);
    v = lp.run(v);
    if (o.drive) v = Math.tanh(v * o.drive * (0.35 + 0.65 * e));
    if (cab) v = cab.run(v);
    if (forms) { let u = v * 0.15; for (const m of forms) u += m.b.run(v) * m.g; v = u; }
    if (hp) v = hp.run(v);
    out[i] = v * e;
  }
  return level(out);
}

/** Bell and electric piano tones: one sine bending another. */
function fm(rate: number, f: number, dur: number, o: { pairs: [carrier: number, mod: number, index: number, fall: number, gain: number][]; a?: number; d: number; rel?: number; trem?: number }): Mono {
  const rel = o.rel ?? 0.15, len = Math.floor((dur + rel) * rate), out = new Float32Array(len), a = (o.a ?? 0.003) * rate, r0 = dur * rate, w = (Math.PI * 2 * f) / rate;
  for (const [c, m, index, fall, gain] of o.pairs) if (f * c < rate * 0.42) for (let i = 0; i < len; i++) {
    const t = i / rate;
    out[i] += Math.sin(w * c * i + index * Math.exp(-t / fall) * Math.sin(w * m * i)) * gain;
  }
  for (let i = 0; i < len; i++) out[i] *= Math.min(1, i / a) * Math.exp(-i / rate / o.d) * (i > r0 ? (1 - (i - r0) / (len - r0)) ** 2 : 1) * (1 - (o.trem ?? 0) * (0.5 + 0.5 * Math.sin((i / rate) * Math.PI * 2 * 5.2)));
  return level(out);
}

/** A plucked string: a burst of noise going round a shrinking loop. */
function string(rate: number, f: number, dur: number, seed: number, o: { bright: number; ring: number; body?: number; trem?: number; pick?: number }): Mono {
  const rnd = dice(seed), len = Math.floor((dur + 0.08) * rate), out = new Float32Array(len), size = rate / f - 0.5, n = Math.floor(size), frac = size - n;
  const d = new Float32Array(n + 2), soft = new Filter('low', rate, o.pick ?? 3500, 0.7), fb = 0.001 ** (1 / (f * o.ring)), r0 = dur * rate;
  let mean = 0;
  for (let i = 0; i <= n; i++) mean += (d[i] = soft.run(rnd() * 2 - 1)) / (n + 1);
  for (let i = 0; i <= n; i++) d[i] -= mean;
  let k = 0, last = 0;
  const w = (Math.PI * 2 * f) / rate, m = n + 2;
  d[n + 1] = 0;
  for (let i = 0; i < len; i++) {
    const p0 = d[(k - n + m) % m], p1 = d[(k - n - 1 + m) % m], v = p0 + (p1 - p0) * frac;
    const y = (v * o.bright + last * (1 - o.bright)) * fb;
    last = v;
    d[k] = y;
    if (++k >= m) k = 0;
    out[i] = v * 1.6 + (o.body ? Math.sin(w * i) * o.body * Math.exp(-i / rate / (o.ring * 0.25)) * Math.min(1, i / 40) : 0);
    out[i] *= Math.min(1, i / 30) * (i > r0 ? (1 - (i - r0) / (len - r0)) ** 2 : 1) * (1 - (o.trem ?? 0) * (0.5 + 0.5 * Math.sin((i / rate) * Math.PI * 2 * 7)));
  }
  return level(out);
}

/** Drums: falling tones and filtered noise bursts stacked up. */
interface Hit { tones?: [f0: number, f1: number, fall: number, decay: number, gain: number][]; noise?: [pass: 'low' | 'band' | 'high', f: number, q: number, decay: number, gain: number, delay?: number, attack?: number][]; dur: number; drive?: number }
function hit(rate: number, seed: number, o: Hit): Mono {
  const rnd = dice(seed), len = Math.floor(o.dur * rate), out = new Float32Array(len);
  for (const [f0, f1, fall, decay, gain] of o.tones ?? []) {
    let p = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      p += (f1 + (f0 - f1) * Math.exp(-t / fall)) / rate;
      out[i] += Math.sin(p * Math.PI * 2) * Math.exp(-t / decay) * gain * Math.min(1, i / 24);
    }
  }
  for (const [pass, f, q, decay, gain, delay = 0, attack = 0.0008] of o.noise ?? []) {
    const fl = new Filter(pass, rate, f, q);
    for (let i = Math.floor(delay * rate), j = 0; i < len; i++, j++) out[i] += fl.run(rnd() * 2 - 1) * Math.exp(-j / rate / decay) * gain * Math.min(1, j / rate / attack);
  }
  for (let i = 0; i < len; i++) out[i] = (o.drive ? Math.tanh(out[i] * o.drive) : out[i]) * Math.min(1, (len - i) / (0.01 * rate));
  return level(out);
}
const metal = (base: number, decay: number): Hit['tones'] => [1, 1.483, 2.176, 2.93, 3.617].map((r, i) => [base * r * 1.02, base * r, 0.01, decay / (1 + i * 0.35), 0.5 / (1 + i * 0.4)]);

const HITS: Record<string, Hit> = {
  kickSoft: { dur: 0.34, tones: [[140, 52, 0.022, 0.1, 1]], noise: [['low', 1800, 0.7, 0.006, 0.4]] },
  kickHard: { dur: 0.32, tones: [[230, 54, 0.018, 0.09, 1]], noise: [['band', 3000, 0.8, 0.006, 0.7]], drive: 1.6 },
  kickClub: { dur: 0.3, tones: [[260, 50, 0.02, 0.1, 1]], noise: [['high', 3000, 0.7, 0.004, 0.35]], drive: 1.3 },
  snareTight: { dur: 0.22, tones: [[260, 190, 0.02, 0.04, 0.6]], noise: [['band', 2600, 0.6, 0.045, 0.9], ['high', 5500, 0.7, 0.03, 0.4]] },
  snareBig: { dur: 0.42, tones: [[240, 160, 0.03, 0.07, 0.7]], noise: [['band', 1700, 0.5, 0.08, 0.9], ['high', 4200, 0.7, 0.07, 0.4], ['band', 900, 0.8, 0.03, 0.5]], drive: 1.5 },
  brush: { dur: 0.3, noise: [['band', 3400, 0.5, 0.06, 1, 0, 0.012], ['high', 6500, 0.7, 0.05, 0.35, 0.01, 0.01]], tones: [[210, 180, 0.02, 0.03, 0.2]] },
  hat: { dur: 0.08, noise: [['high', 8200, 0.7, 0.014, 1]] },
  ohat: { dur: 0.26, noise: [['high', 7400, 0.8, 0.06, 1]] },
  shaker: { dur: 0.1, noise: [['band', 7000, 0.9, 0.018, 1, 0, 0.012]] },
  tick: { dur: 0.05, noise: [['band', 9000, 2, 0.007, 1]], tones: [[4200, 4100, 0.01, 0.005, 0.4]] },
  ride: { dur: 0.6, tones: metal(3100, 0.14), noise: [['high', 7800, 0.7, 0.12, 0.35]] },
  rim: { dur: 0.08, tones: [[1750, 1650, 0.01, 0.012, 1], [820, 790, 0.01, 0.015, 0.6]], noise: [['band', 4000, 1, 0.005, 0.5]] },
  snap: { dur: 0.16, noise: [['band', 2300, 2.2, 0.03, 1, 0.012], ['band', 3400, 1.5, 0.004, 0.7]] },
  clapCold: { dur: 0.24, noise: [['band', 1900, 1.2, 0.005, 1], ['band', 1900, 1.2, 0.005, 1, 0.011], ['band', 2100, 1, 0.05, 1, 0.022], ['high', 6000, 0.7, 0.03, 0.3, 0.022]] },
  clapCrowd: { dur: 0.36, noise: [0, 0.007, 0.013, 0.021, 0.028, 0.037, 0.046].map((d, i) => ['band', 1100 + ((i * 487) % 900), 1.3, 0.018 + i * 0.004, 0.8, d]) },
  tom: { dur: 0.4, tones: [[190, 98, 0.05, 0.11, 1]], noise: [['band', 1200, 0.7, 0.012, 0.4]] },
  taiko: { dur: 0.6, tones: [[150, 74, 0.05, 0.16, 1], [260, 180, 0.03, 0.05, 0.3]], noise: [['low', 900, 0.8, 0.03, 0.7]], drive: 1.2 },
  tomSynth: { dur: 0.3, tones: [[420, 120, 0.06, 0.09, 1]], noise: [['high', 3000, 0.7, 0.006, 0.3]] },
  metal: { dur: 0.4, tones: metal(1180, 0.08) },
  metalBig: { dur: 0.7, tones: metal(410, 0.13), noise: [['band', 2600, 0.8, 0.03, 0.9]], drive: 1.3 },
  crash: { dur: 1.8, noise: [['high', 5200, 0.6, 0.42, 1], ['band', 3300, 0.5, 0.2, 0.4]] },
  impact: { dur: 1.9, tones: [[140, 34, 0.09, 0.42, 1], [70, 41, 0.1, 0.3, 0.5]], noise: [['low', 700, 0.7, 0.16, 0.9], ['band', 2400, 0.6, 0.05, 0.5]], drive: 1.4 },
  heart1: { dur: 0.4, tones: [[96, 47, 0.03, 0.085, 1], [150, 80, 0.02, 0.03, 0.4]], noise: [['low', 320, 0.7, 0.03, 0.4]] },
  heart2: { dur: 0.35, tones: [[112, 56, 0.025, 0.06, 1], [170, 95, 0.02, 0.025, 0.4]], noise: [['low', 380, 0.7, 0.025, 0.3]] },
};

const T = (o: Tone) => (rate: number, f: number, dur: number, seed: number) => tone(rate, f, dur, seed, o);
/** Tuned instruments; `wide` ones are played twice, once for each side. */
const PITCHED: Record<string, { play: (rate: number, f: number, dur: number, seed: number) => Mono; wide?: boolean; short?: number }> = {
  upright: { play: (r, f, d, s) => string(r, f, d, s, { bright: 0.5, ring: 1.6, body: 1.1, pick: 1100 }) },
  twangBass: { play: (r, f, d, s) => string(r, f, d, s, { bright: 0.8, ring: 1.6, body: 0.3, pick: 2600 }), short: 0.85 },
  twang: { play: (r, f, d, s) => string(r, f, Math.max(d, 0.4), s, { bright: 0.85, ring: 2, trem: 0.5, pick: 4200 }) },
  roundBass: { play: T({ wave: 'triangle', add: [[2, 0.35, 'sine'], [1, 0.5, 'saw']], cut: 900, to: 260, fall: 0.09, a: 0.006, d: 0.5, s: 0.7, rel: 0.06 }) },
  growl: { play: T({ wave: 'saw', voices: 2, spread: 8, add: [[1, 0.9, 'sine']], cut: 1300, to: 420, fall: 0.08, q: 1.2, d: 0.4, s: 0.75, drive: 2.2, cab: 1800 }), short: 0.92 },
  growlMid: { play: T({ wave: 'saw', voices: 2, spread: 12, cut: 2600, to: 900, fall: 0.05, q: 1.3, d: 0.15, s: 0.5, drive: 3, cab: 2600, hp: 130, rel: 0.03 }), short: 0.8 },
  pulseBass: { play: T({ wave: 'square', width: 0.35, add: [[1, 0.8, 'sine']], cut: 1500, to: 240, fall: 0.06, q: 2, d: 0.2, s: 0.6, rel: 0.03 }), short: 0.8 },
  pulseMid: { play: T({ wave: 'square', width: 0.3, cut: 2400, to: 500, fall: 0.05, q: 1.6, d: 0.12, s: 0.35, hp: 120, rel: 0.04 }), short: 0.8 },
  acid: { play: T({ wave: 'saw', cut: 3400, to: 420, fall: 0.055, q: 6, d: 0.2, s: 0.5, drive: 1.8, hp: 140, rel: 0.03 }), short: 0.75 },
  vibes: { play: (r, f, d) => fm(r, f, Math.max(d, 0.6), { pairs: [[1, 4, 0.35, 0.12, 1], [4, 1, 0, 1, 0.16], [10, 1, 0, 1, 0.03]], d: 0.7, rel: 0.5, trem: 0.45 }) },
  rhodes: { play: (r, f, d) => fm(r, f, Math.max(d, 0.25), { pairs: [[1, 1, 1.1, 0.35, 1], [1, 14, 0.25, 0.05, 0.35]], d: 0.9, rel: 0.25, trem: 0.25 }) },
  glass: { play: (r, f, d) => fm(r, f, d, { pairs: [[1, 2.01, 0.8, 1.4, 1], [2.003, 3, 0.5, 1, 0.3], [0.997, 1, 0.4, 2, 0.7]], a: 0.18, d: 3, rel: 0.6 }), wide: true },
  blip: { play: T({ wave: 'square', width: 0.25, cut: 3800, to: 900, fall: 0.04, q: 1.5, d: 0.07, s: 0.12, rel: 0.05 }), short: 0.9 },
  fmLead: { play: (r, f, d) => fm(r, f, d, { pairs: [[1, 2, 1.7, 0.25, 1], [1.004, 3, 0.9, 0.12, 0.5], [0.5, 1, 0.8, 0.3, 0.3]], d: 1.1, rel: 0.12, a: 0.004 }) },
  pluckLead: { play: T({ wave: 'saw', voices: 3, spread: 7, add: [[1, 0.9, 'triangle']], cut: 9, to: 2.2, fall: 0.12, track: true, q: 1, d: 0.5, s: 0.45, vib: 0.5, rel: 0.12 }), wide: true },
  horn: { play: T({ wave: 'saw', voices: 2, spread: 4, cut: 3, to: 6.5, fall: 0.07, track: true, a: 0.028, d: 0.3, s: 0.8, vib: 1, breath: 0.09, formants: [[1150, 1.6, 1], [2300, 2.5, 0.45], [520, 1.2, 0.5]], rel: 0.09 }) },
  brass: { play: T({ wave: 'saw', voices: 3, spread: 9, cut: 1.8, to: 6, fall: 0.045, track: true, a: 0.018, d: 0.35, s: 0.75, vib: 0.5, drive: 1.3, rel: 0.09 }), wide: true },
  strings: { play: T({ wave: 'saw', voices: 4, spread: 13, cut: 4200, to: 3400, a: 0.09, vib: 0.6, hp: 220, rel: 0.22 }), wide: true },
  softStrings: { play: T({ wave: 'saw', voices: 3, spread: 12, cut: 900, to: 1700, fall: 0.7, a: 0.3, hp: 140, rel: 0.45 }), wide: true },
  spiccato: { play: T({ wave: 'saw', voices: 3, spread: 11, cut: 5200, to: 1500, fall: 0.06, a: 0.006, d: 0.07, s: 0.15, hp: 240, rel: 0.06 }), wide: true },
  supersaw: { play: T({ wave: 'saw', voices: 5, spread: 17, cut: 7000, to: 2200, fall: 0.07, d: 0.09, s: 0.3, hp: 260, rel: 0.07 }), wide: true },
  gtr: { play: T({ wave: 'saw', voices: 2, spread: 7, add: [[1.5, 0.7]], cut: 5000, to: 2600, fall: 0.2, a: 0.004, d: 0.8, s: 0.8, vib: 0.4, drive: 7, cab: 3400, hp: 110, rel: 0.05 }), wide: true },
  gtrStab: { play: T({ wave: 'saw', voices: 2, spread: 9, cut: 4200, to: 1800, fall: 0.09, d: 0.25, s: 0.4, drive: 2.5, cab: 3200, hp: 180, rel: 0.05 }), wide: true },
  chug: { play: T({ wave: 'saw', voices: 2, spread: 8, cut: 2600, to: 700, fall: 0.06, d: 0.18, s: 0.45, drive: 5, cab: 2600, hp: 90, rel: 0.03 }), wide: true, short: 0.8 },
  organ: { play: T({ wave: 'sine', add: [[2, 0.7], [3, 0.45], [4, 0.3], [6, 0.18], [0.5, 0.4]], cut: 5000, a: 0.012, vib: 0.4, drive: 1.2, rel: 0.09 }), wide: true },
  organLead: { play: T({ wave: 'sine', add: [[2, 0.8], [3, 0.6], [5, 0.25], [8, 0.2]], cut: 6000, a: 0.006, vib: 0.8, drive: 1.6, rel: 0.09 }) },
  gang: { play: T({ wave: 'saw', voices: 6, spread: 38, breath: 0.5, cut: 5000, to: 2600, fall: 0.1, a: 0.02, d: 0.14, s: 0.3, formants: [[620, 4, 1], [1750, 6, 0.7], [2500, 6, 0.35]], rel: 0.12 }), wide: true },
};
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Mixes stamped samples, then adds echo and room. */
class Desk {
  l: Mono; r: Mono;
  private dl: Mono; private dr: Mono; private room: Mono; private echo: Mono;
  private cache = new Map<string, Sample>();
  constructor(private rate: number, private total: number, private stepLen: number) {
    [this.l, this.r, this.dl, this.dr, this.room, this.echo] = Array.from({ length: 6 }, () => new Float32Array(total));
  }
  /** `take` picks one of a few variations, so repeated drums don't sound stamped. */
  sound(inst: string, note: number, dur: number, take = 0): Sample {
    const key = `${inst}/${note}/${dur.toFixed(4)}/${take}`;
    let s = this.cache.get(key);
    if (!s) {
      const seed = 77 + note * 131 + take * 7919;
      if (HITS[inst]) { const m = hit(this.rate, seed, HITS[inst]); s = { l: m, r: m }; }
      else {
        const p = PITCHED[inst];
        if (!p) throw new Error(`no instrument ${inst}`);
        const l = p.play(this.rate, hz(note), dur * (p.short ?? 0.97), seed);
        s = { l, r: p.wide ? p.play(this.rate, hz(note), dur * (p.short ?? 0.97), seed + 5) : l };
      }
      this.cache.set(key, s);
    }
    return s;
  }
  stamp(s: Sample, at: number, vol: number, pan = 0, room = 0, echo = 0) {
    const a = Math.round(at), n = Math.min(s.l.length, this.total - a), gl = vol * Math.min(1, 1 - pan), gr = vol * Math.min(1, 1 + pan);
    for (let i = 0; i < n; i++) {
      const x = s.l[i] * gl, y = s.r[i] * gr, m = (x + y) * 0.5;
      this.l[a + i] += x; this.r[a + i] += y;
      if (room) this.room[a + i] += m * room;
      if (echo) this.echo[a + i] += m * echo;
    }
  }
  /** Drums go in here instead: the kick does not push them down. */
  strike(s: Sample, at: number, vol: number, pan = 0, room = 0, echo = 0) {
    const l = this.l, r = this.r;
    this.l = this.dl; this.r = this.dr;
    this.stamp(s, at, vol, pan, room, echo);
    this.l = l; this.r = r;
  }
  finish(duck: Mono | null, hall: number, wet: number): Sample {
    // Echo and room are dark, so they run at half rate and are drawn smoothly in between.
    const { total, l, r, dl, dr } = this, rate = this.rate / 2, size = (v: number) => new Float32Array(Math.max(1, Math.round((v * rate) / 44100)));
    const el = new Float32Array(Math.round((this.stepLen * 3) / 2)), er = new Float32Array(el.length), fb = 0.74 + hall * 0.11;
    const cut = new Filter('high', rate, 260, 0.7), damp = new Filter('low', rate, 3600, 0.7), half = total >> 1, sent = new Float32Array(half);
    const wide = [new Float32Array(half + 2), new Float32Array(half + 2)];
    for (let i = 0, ei = 0; i < half; i++) {
      const pl = el[ei], pr = er[ei];
      // Echo bounces from side to side, a dotted eighth apart.
      el[ei] = damp.run((this.echo[i * 2] + this.echo[i * 2 + 1]) * 0.5 + pr * 0.42);
      er[ei] = pl * 0.8;
      if (++ei >= el.length) ei = 0;
      // The speck of offset keeps silence from turning into very slow tiny numbers.
      sent[i] = cut.run((this.room[i * 2] + this.room[i * 2 + 1]) * 0.5 + (pl + pr) * 0.2) * 0.11 * wet + 1e-15;
      wide[0][i + 1] = pl * 0.6;
      wide[1][i + 1] = pr * 0.6;
    }
    for (let side = 0; side < 2; side++) {
      const out = wide[side], sum = new Float32Array(half);
      for (const v of [1116, 1188, 1277, 1356, 1422, 1491]) {
        const d = size(v + side * 23);
        for (let i = 0, k = 0, lp = 0; i < half; i++) {
          const y = d[k];
          lp = y * 0.62 + lp * 0.38;
          d[k] = sent[i] + lp * fb;
          if (++k >= d.length) k = 0;
          sum[i] += y;
        }
      }
      for (const v of [556, 441, 225]) {
        const d = size(v + side * 23);
        for (let i = 0, k = 0; i < half; i++) {
          const y = d[k], x = sum[i];
          sum[i] = y - x * 0.5;
          d[k] = x + y * 0.5;
          if (++k >= d.length) k = 0;
        }
      }
      for (let i = 0; i < half; i++) out[i + 1] += sum[i];
      const dry = side ? r : l, drum = side ? dr : dl;
      for (let i = 0; i < total; i++) {
        const j = i >> 1, w = i & 1 ? out[j + 1] : (out[j] + out[j + 1]) * 0.5;
        dry[i] = drum[i] + (dry[i] + w) * (duck ? duck[i] : 1);
      }
    }
    return { l, r };
  }
}

/** Average loudness the way ears weigh it: little bass, a bit more treble. Returns mean power. */
function loudness(s: Sample, rate: number) {
  let sum = 0;
  for (const d of [s.l, s.r]) {
    const hp = new Filter('high', rate, 60, 0.6), top = new Filter('high', rate, 1500, 0.7);
    for (let i = 0; i < d.length; i++) { const x = hp.run(d[i]), y = x + top.run(x) * 0.58; sum += y * y; }
  }
  return sum / (s.l.length * 2);
}
/** Round off single peaks above `lim`. */
const round = (d: Mono, gain: number, lim: number) => {
  for (let i = 0; i < d.length; i++) {
    const x = d[i] * gain, m = Math.abs(x), k = lim * 0.7;
    d[i] = m < k ? x : Math.sign(x) * (k + (lim - k) * Math.tanh((m - k) / (lim - k)));
  }
};

const TARGET = 0.115, LIMIT = 0.38;
/** Loudness of each stem next to the bed, in dB. */
const BALANCE: Record<Stem, number> = { bed: 0, drive: -4.5, hook: -4, peak: -1.5 };

export interface Take { rate: number; l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer>; power: number }

/** Drums need the treble; the tune does not, and takes a quarter less memory. */
const RATES: Record<Stem, number> = { bed: RATE, drive: RATE, hook: (RATE * 3) / 4, peak: RATE };

export function renderStem(name: string, stem: Stem): Take {
  const score = DUEL_SONGS[name], step = stepSeconds(score), intro = score.intro.bars, bars = intro + loopBars(score) + OVERLAP;
  const time = (s: number) => (s + (s % 2 ? score.swing : 0)) * step;
  const rate = RATES[stem], total = Math.round(bars * 16 * step * rate), desk = new Desk(rate, total, step * rate);
  const duck = new Float32Array(total).fill(1), rise = Math.floor(step * 3.2 * rate), soft = 0.004 * rate;
  for (const n of placeNotes(score)) {
    const p: Part = score.parts[n.part], e = n.ev, at = time(e.step) * rate, bar = n.bar >= bars - OVERLAP ? n.bar - loopBars(score) : n.bar;
    if (n.part === 'kick') for (let i = 0, a = Math.round(at), push = score.pump * e.vel; i < rise && a + i < total; i++) {
      const k = 1 - push * (i < soft ? i / soft : 1) * (1 - i / rise);
      if (k < duck[a + i]) duck[a + i] = k;
    }
    if (p.stem !== stem) continue;
    if (p.kind === 'drum') desk.strike(desk.sound(p.inst, 0, 0, ((e.step % 16) + bar) % 3), at, p.vol * e.vel, p.pan, p.room, p.echo);
    else {
      // Chords fan out a little across the stereo field.
      const pan = (p.pan ?? 0) + (p.kind === 'chord' ? ((e.note % 5) - 2) * 0.12 : 0);
      desk.stamp(desk.sound(p.inst, e.note, e.len * step), at, p.vol * e.vel, pan, p.room, p.echo);
    }
  }
  const { l, r } = desk.finish(duck, score.hall, score.wet) as { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> };
  // Set the stem against the others by ear-weighted loudness.
  const share = (s: Stem) => 10 ** (BALANCE[s] / 10), power = (TARGET ** 2 * share(stem)) / (share('bed') + share('drive') + share('hook')), g = Math.sqrt(power / loudness({ l, r }, rate));
  // Both ends of the loop already play the same bars; blend the last bit so they meet sample for sample.
  const start = Math.round((intro + OVERLAP) * 16 * step * rate), blend = Math.floor(0.2 * rate);
  for (const d of [l, r]) {
    round(d, g, LIMIT);
    for (let i = 1; i <= blend; i++) d[total - i] += (d[start - i] - d[total - i]) * (1 - (i - 1) / blend);
  }
  return { rate, l, r, power };
}

export const STINGERS = ['roundStart', 'ko', 'victory', 'finale'] as const;
export type Stinger = (typeof STINGERS)[number];
/** Bars of the score a stinger takes before the music comes back. */
export const STING_BARS: Record<Stinger, number> = { roundStart: 1, ko: 2, victory: 2, finale: 1 };

/** The short hits in the key of the piece. `finale` is a one-bar loop. */
export function renderStings(name: string): Record<Stinger, Take> {
  const score = DUEL_SONGS[name], step = stepSeconds(score), k = score.sting, tonic = pitchClass(score.key), out = {} as Record<Stinger, Take>;
  const bar = Math.round(16 * step * RATE);
  for (const which of STINGERS) {
    const loop = which === 'finale', total = loop ? bar * 3 : Math.round(STING_BARS[which] * bar + 1.6 * RATE), desk = new Desk(RATE, total, step * RATE), at = (s: number) => s * step * RATE;
    if (loop) {
      // Three bars, of which the last is kept: by then the room has filled up and it loops cleanly.
      const deep = above(tonic, 33);
      for (let b = 0; b < 3; b++) for (const s of [0, 8]) {
        desk.strike(desk.sound('heart1', 0, 0), at(b * 16 + s), 0.8, 0, 0.15);
        desk.strike(desk.sound('heart2', 0, 0), at(b * 16 + s) + 0.24 * RATE, 0.5, 0, 0.15);
        desk.stamp(desk.sound('softStrings', deep + 12, 8 * step), at(b * 16 + s), 0.1, -0.2, 0.3);
        desk.stamp(desk.sound('softStrings', deep + 19, 8 * step), at(b * 16 + s), 0.07, 0.2, 0.3);
      }
    } else {
      const s: Sting = which === 'roundStart' ? k.start : k[which], line = parseLine(s.line, `${name}/${which}`), last = s.chords[s.chords.length - 1][0];
      for (const e of line) desk.stamp(desk.sound(k.lead, e.note, e.len * step), at(e.step), 0.3, 0.08, 0.5, 0.15);
      s.chords.forEach(([from, c], i) => {
        const h = chord(c), len = Math.min(12, (s.chords[i + 1]?.[0] ?? from + 12) - from), low = above(h.root, 28);
        for (const t of h.tones) desk.stamp(desk.sound(k.stab, above((h.root + t) % 12, k.low), len * step), at(from), 0.13, ((t % 5) - 2) * 0.15, 0.5);
        desk.stamp(desk.sound('growl', low, len * step), at(from), 0.32);
        if (from !== last) desk.strike(desk.sound('taiko', 0, 0), at(from), 0.5, 0, 0.3);
      });
      desk.strike(desk.sound('impact', 0, 0), at(last), which === 'ko' ? 0.95 : 0.7, 0, 0.4);
      if (which !== 'ko') desk.strike(desk.sound('crash', 0, 0), at(last), 0.24, 0.2);
      if (which === 'victory') for (const i of [10, 12, 13, 14, 15]) desk.strike(desk.sound('snareBig', 0, 0, i % 3), at(i), 0.12 + (i - 10) * 0.05, 0, 0.3);
      if (which === 'roundStart') for (let i = 0; i < last; i++) desk.strike(desk.sound('snareTight', 0, 0, i % 3), at(i), 0.14 + 0.03 * i, 0, 0.2);
    }
    const s = desk.finish(null, score.hall, score.wet);
    const l = new Float32Array(loop ? s.l.subarray(bar * 2) : s.l), r = new Float32Array(loop ? s.r.subarray(bar * 2) : s.r);
    if (loop) for (const [d, src] of [[l, s.l], [r, s.r]]) for (let i = 1; i <= 800; i++) d[bar - i] += (src[bar * 2 - i] - d[bar - i]) * (1 - (i - 1) / 800);
    else for (const d of [l, r]) for (let i = 0; i < 6400; i++) d[d.length - 1 - i] *= i / 6400;
    let peak = 0;
    for (const d of [l, r]) for (const v of d) peak = Math.max(peak, Math.abs(v));
    const g = (loop ? 0.5 : 0.72) / peak;
    for (const d of [l, r]) for (let i = 0; i < d.length; i++) d[i] *= g;
    out[which] = { rate: RATE, l, r, power: loudness({ l, r }, RATE) };
  }
  return out;
}
