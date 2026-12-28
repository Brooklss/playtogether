/**
 * A small bench of sound-making tools that write straight into sample arrays.
 * It runs in a worker, never on the main thread (see foleyWorker.ts), and
 * knows nothing about the Web Audio API.
 *
 * Everything takes its randomness from `Pad.r`, so a sound comes out the same
 * on every machine. Times are seconds, frequencies Hz.
 */
export const RATE = 48000;
const TAU = Math.PI * 2;

export type Rnd = () => number;
export const rnd = (seed: number): Rnd => {
  let s = (seed ^ 0x9e3779b9) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
};
export const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };

/** How loud a layer is over its life. */
interface Shape {
  /** When it starts, how long it lasts, and how loud its loudest moment is (default 1). */
  t?: number; dur: number; g?: number;
  /** Seconds to its loudest moment, then it dies away. */
  a?: number;
  /** How fast it dies away: 7 = silent at the end, less = cut off by a short fade. */
  k?: number;
  /** Instead of `a` and `k`: rises and falls like a hill, highest at this share of the length. */
  hill?: number;
  /** The hill's steepness (default 2). */
  steep?: number;
  /** Flutter: so many times a second, this deep (0…1). */
  flutter?: [number, number];
}
export interface NoiseLayer extends Shape { f0: number; f1?: number; q?: number; type?: 'lp' | 'bp' | 'hp'; /** Frequency goes up to f1 and back again (a pass by the ear). */ pass?: boolean }
export interface ToneLayer extends Shape {
  f0: number; f1?: number;
  /** Seconds in which most of the fall from f0 to f1 happens (default: evenly over the length). */
  drop?: number;
  wave?: 'sine' | 'saw' | 'tri' | 'pulse';
  /** Vibrato: speed and depth (share of the frequency). */
  wobble?: [number, number];
}

/** A mono sketch that layers are added to. */
export class Pad {
  readonly d: Float32Array;
  /** For sounds that go round: the steady tones, kept apart because they need no cross-fade (their pitches are bent to fit). */
  readonly still: Float32Array | null;
  /** `turn`: seconds after which it goes round (0 = it does not); the pad is a little longer than that. */
  constructor(readonly seconds: number, readonly r: Rnd, private turn = 0) { this.d = new Float32Array(Math.ceil(seconds * RATE)); this.still = turn ? new Float32Array(this.d.length) : null; }

  /** The nearest frequency that fits a whole number of times into the round. */
  private fit(f: number) { return this.turn ? Math.max(1, Math.round(f * this.turn)) / this.turn : f; }

  between(a: number, b: number) { return a + (b - a) * this.r(); }

  private span(o: Shape) {
    const from = Math.max(0, Math.round((o.t ?? 0) * RATE)), n = Math.max(1, Math.round(o.dur * RATE));
    return { from, n: Math.min(n, this.d.length - from), long: n };
  }

  /** The envelope at sample `i` of `n`; called every 16 samples, in between it is drawn straight. */
  private env(o: Shape, i: number, n: number) {
    let v: number;
    if (o.hill !== undefined) {
      const u = i / n, h = o.hill, x = u < h ? u / h : (1 - u) / (1 - h);
      v = Math.pow(Math.max(0, x) * Math.max(0, x) * (3 - 2 * Math.max(0, x)), (o.steep ?? 2) / 2);
    } else {
      const at = (o.a ?? 0.001) * RATE;
      v = i < at ? i / at : Math.exp((-(o.k ?? 6) * (i - at)) / Math.max(1, n - at));
      const left = n - i, fade = Math.min(n * 0.15, 480);
      if (left < fade) v *= Math.max(0, left / fade);
    }
    if (o.flutter) v *= 1 - o.flutter[1] * (0.5 + 0.5 * Math.cos((TAU * o.flutter[0] * i) / RATE));
    return v * (o.g ?? 1);
  }

  /** Filtered noise, its colour moving from f0 to f1. */
  noise(o: NoiseLayer) {
    const { from, n, long } = this.span(o), d = this.d, r = this.r, kind = o.type ?? 'bp', damp = 1 / (o.q ?? 0.8), up = Math.log((o.f1 ?? o.f0) / o.f0);
    let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0, e = this.env(o, 0, long), de = 0;
    // A band keeps its loudness as it narrows.
    const even = kind === 'bp' ? damp * Math.sqrt(Math.max(1, (o.q ?? 0.8))) * 1.4 : 1;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        const u = i / long, f = Math.min(21000, o.f0 * Math.exp(up * (o.pass ? Math.sin(Math.PI * u) : u))), g = Math.tan((Math.PI * f) / RATE);
        a1 = 1 / (1 + g * (g + damp)); a2 = g * a1; a3 = g * a2;
        e = this.env(o, i, long); de = (this.env(o, i + 16, long) - e) / 16;
      }
      const x = r() * 2 - 1, v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      d[from + i] += (kind === 'lp' ? v2 : kind === 'bp' ? v1 * even : x - damp * v1 - v2) * e;
      e += de;
    }
    return this;
  }

  tone(o: ToneLayer) {
    if (this.still) o = { ...o, f0: this.fit(o.f0), f1: undefined, flutter: o.flutter && [this.fit(o.flutter[0]), o.flutter[1]], wobble: undefined };
    const { from, n, long } = this.span(o), d = this.still ?? this.d, f1 = o.f1 ?? o.f0, wave = o.wave ?? 'sine', up = Math.log(f1 / o.f0);
    let ph = wave === 'sine' ? 0 : this.r(), inc = 0, e = 0, de = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        let f = o.drop ? f1 + (o.f0 - f1) * Math.exp(-i / (o.drop * RATE)) : o.f0 * Math.exp((up * i) / long);
        if (o.wobble) f *= 1 + o.wobble[1] * Math.sin((TAU * o.wobble[0] * i) / RATE);
        inc = f / RATE; e = this.env(o, i, long); de = (this.env(o, i + 16, long) - e) / 16;
      }
      let v: number;
      if (wave === 'sine') v = Math.sin(TAU * ph);
      else if (wave === 'tri') v = 4 * Math.abs(ph - 0.5) - 1;
      else {
        // (corners rounded over one sample either side, so that it does not whistle)
        v = 2 * ph - 1;
        if (ph < inc) { const x = ph / inc; v -= x + x - x * x - 1; } else if (ph > 1 - inc) { const x = (ph - 1) / inc; v -= x * x + x + x + 1; }
        if (wave === 'pulse') { const q = ph + 0.5 - (ph >= 0.5 ? 1 : 0); let w = 2 * q - 1; if (q < inc) { const x = q / inc; w -= x + x - x * x - 1; } else if (q > 1 - inc) { const x = (q - 1) / inc; w -= x * x + x + x + 1; } v = (v - w) * 0.7; }
      }
      d[from + i] += v * e;
      e += de;
      ph += inc; if (ph >= 1) ph -= 1;
    }
    return this;
  }

  /**
   * Something solid that was struck: each part rings at its own pitch and dies
   * away, the high ones first. `ring` is how long the lowest is heard. Every
   * strike finds the parts a little differently, as a real one does.
   */
  ring(o: { t?: number; f: number[]; ring: number; g?: number; /** How much faster the high parts die (0 = all alike, 1 = in step with pitch). */ tilt?: number; /** How unalike two strikes are. */ loose?: number; /** Seconds of a softer strike. */ soft?: number }) {
    const from = Math.max(0, Math.round((o.t ?? 0) * RATE)), d = this.d, loose = o.loose ?? 0.4, tilt = o.tilt ?? 0.6, soft = Math.max(1, (o.soft ?? 0.0006) * RATE);
    o.f.forEach((f0, k) => {
      const f = f0 * (1 + (this.r() - 0.5) * 0.012), life = o.ring * Math.pow(o.f[0] / f0, tilt), n = Math.min(d.length - from, Math.ceil(life * RATE)), w = (TAU * f) / RATE;
      let g = ((o.g ?? 1) / Math.sqrt(o.f.length)) * (1 - loose * this.r()) * Math.pow(0.86, k);
      const fall = Math.exp(-6.9 / (life * RATE)), c = 2 * Math.cos(w), ph = this.r() * 0.6;
      let y1 = Math.sin(ph), y2 = Math.sin(ph - w);
      for (let i = 0; i < n; i++) { d[from + i] += y1 * g * (i < soft ? i / soft : 1); g *= fall; const y = c * y1 - y2; y2 = y1; y1 = y; }
    });
    return this;
  }

  /** Many small particles: gravel, splinters, sparks, drops. They come thick at first and thin out (`even`: all the way through). */
  grains(o: { t?: number; dur: number; n: number; lo: number; hi: number; g?: number; len?: number; q?: number; even?: boolean; ring?: number; k?: number }) {
    for (let i = 0; i < o.n; i++) {
      const u = o.even ? this.r() : Math.pow(this.r(), 1.8), t = (o.t ?? 0) + u * o.dur, f = o.lo * Math.pow(o.hi / o.lo, this.r()), g = (o.g ?? 1) * (0.25 + 0.75 * this.r() * this.r()) * (o.even ? 1 : Math.exp(-(o.k ?? 1.6) * u));
      if (o.ring) this.ring({ t, f: [f, f * 1.53, f * 2.31], ring: o.ring * this.between(0.6, 1.3), g, tilt: 0.3 });
      else this.noise({ t, dur: (o.len ?? 0.012) * this.between(0.6, 1.6), f0: f, q: o.q ?? 2, g, a: 0.0004 });
    }
    return this;
  }

  /** Push it into soft clipping: fuller and harder. */
  drive(k: number) { const d = this.d, n = 1 / Math.tanh(k); let top = 0; for (const v of d) top = Math.max(top, Math.abs(v)); if (top) for (let i = 0; i < d.length; i++) d[i] = Math.tanh((d[i] / top) * k) * n; return this; }

  /** Take away what is above (or, with `high`, below) a frequency. */
  filter(f: number, high = false) {
    const k = 1 - Math.exp((-TAU * f) / RATE);
    for (const d of this.still ? [this.d, this.still] : [this.d]) { let y = 0, z = 0; for (let i = 0; i < d.length; i++) { y += k * (d[i] - y); z += k * (y - z); d[i] = high ? d[i] - z : z; } }
    return this;
  }


  /** Cut off the silence at the end, and bring the loudest sample to `peak`. */
  done(peak = 0.9): Float32Array {
    const d = this.d; let top = 0; for (const v of d) top = Math.max(top, Math.abs(v));
    if (!top) return d;
    let end = d.length; const floor = top * 0.0015; while (end > 1 && Math.abs(d[end - 1]) < floor) end--;
    const out = d.slice(0, end), fade = Math.min(end, 256), g = peak / top;
    for (let i = 0; i < end; i++) out[i] *= g * (i > end - fade ? (end - i) / fade : 1);
    return out;
  }
}

/** Make a pad go round without a seam: the noise past `seconds` is folded over the beginning, the tones fit already. */
export function round({ d, still }: Pad, seconds: number): Float32Array {
  const n = Math.round(seconds * RATE), over = d.length - n, out = d.slice(0, n);
  for (let i = 0; i < over; i++) { const u = i / over; out[i] = d[i] * Math.sin((u * Math.PI) / 2) + d[n + i] * Math.cos((u * Math.PI) / 2); }
  // (from a little way in, where the filters have settled)
  if (still) for (let i = 0; i < n; i++) out[i] += still[i + (over >> 1)];
  return out;
}

export const toPeak = (channels: Float32Array[], peak: number) => {
  let top = 0; for (const c of channels) for (const v of c) top = Math.max(top, Math.abs(v));
  if (top) for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= peak / top;
  return channels;
};

/** Bring the channels to this effective loudness, whatever their peaks (for beds and loops). */
export const toLevel = (channels: Float32Array[], level: number) => {
  let e = 0, n = 0; for (const c of channels) { for (const v of c) e += v * v; n += c.length; }
  const g = e ? level / Math.sqrt(e / n) : 1;
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
  return channels;
};
