/**
 * An engine, calculated sample by sample the way a real one makes its noise.
 *
 * Every time an exhaust valve opens, a pulse of hot gas shoots into its own
 * pipe, meets the pulses of the other cylinders where the pipes join, runs to
 * the open end, and part of it bounces back. The pipes keep their length when
 * the engine revs, so the *tone* stays while only the beat gets faster. That is
 * what a sped-up recording gets wrong, and why it sounds like a toy.
 *
 * Runs in the browser's audio thread (engine.worklet.ts), or draws a few short
 * recordings where that thread is not available. No imports from the page.
 */
import type { EngineSpec } from '../config/engines';

/** Speed of sound in the hot gas of the pipes, m/s. */
const HOT = 520;
const SIZE = 4096, MASK = SIZE - 1;

export interface EngineControls {
  rpm: number;
  /** Accelerator, 0..1. */
  load: number;
  /** Road speed in m/s (gear whine). */
  speed: number;
  /** 1 while the ignition is interrupted for a gear change. */
  cut: number;
}

/** Second-order filter section. */
class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  band(f: number, q: number, sr: number) {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, a = Math.sin(w) / (2 * q), n = 1 + a;
    this.b0 = a / n; this.b1 = 0; this.b2 = -a / n; this.a1 = (-2 * Math.cos(w)) / n; this.a2 = (1 - a) / n;
    return this;
  }
  low(f: number, q: number, sr: number) {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 + a;
    this.b1 = (1 - c) / n; this.b0 = this.b2 = this.b1 / 2; this.a1 = (-2 * c) / n; this.a2 = (1 - a) / n;
    return this;
  }
  run(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export class EngineVoice {
  readonly want: EngineControls;
  private s!: EngineSpec;
  private rpm = 0; private rpmA = 0; private load = 0; private cut = 0; private speed = 0;
  private phase = 0; private next = 0;
  private seed = 1;
  /** Per cylinder: the two halves of a pulse, their fading, and how strong it was. */
  private rise = new Float64Array(12); private fall = new Float64Array(12);
  private kRise = 0; private kFall = 0;
  private delay = new Float64Array(12);
  private strength = new Float64Array(12);
  private join = [new Float32Array(SIZE), new Float32Array(SIZE)];
  private pipe = [new Float32Array(SIZE), new Float32Array(SIZE)];
  /** The last stretch of pipe, where strong waves steepen into shocks. */
  private front = [new Float32Array(SIZE), new Float32Array(SIZE)];
  private at = 0;
  private back = [0, 0]; private lastOut = [0, 0]; private rumble = [0, 0];
  private burst = [0, 0]; private burstLeft = 0;
  private hissLow = 0;
  private subA = 0; private subB = 0;
  private muteA = new Biquad(); private muteB = new Biquad(); private muteAt = 0;
  private dcX = 0; private dcY = 0;
  private suck = 0; private suckFast = 0; private inA = new Biquad(); private inB = new Biquad();
  private tick = 0; private tickF = new Biquad(); private knock = 0; private knockF = new Biquad();
  private whine = 0; private mesh = 0;
  private spool = 0; private turboPh = 0; private vent = 0; private ventPh = 0; private ventF = new Biquad(); private lastLoad = 0;
  /** Seconds since the driver lifted off, and since the limiter last cut in. */
  private lift = 9; private limited = 0;
  private lope = 0;

  constructor(private sr: number, spec: EngineSpec, seed = 1) {
    this.want = { rpm: spec.idle, load: 0, speed: 0, cut: 0 };
    this.seed = (seed * 7919) % 2147483647 || 1;
    this.use(spec);
  }

  /** Change to another engine (its pipes start out quiet). */
  use(spec: EngineSpec) {
    this.s = spec;
    this.rpm = this.rpmA = this.want.rpm = spec.idle;
    this.phase = 0; this.next = 0;
    this.rise.fill(0); this.fall.fill(0);
    for (const b of [...this.join, ...this.pipe, ...this.front]) b.fill(0);
    spec.cylinders.forEach((c, i) => (this.delay[i] = (c.header / HOT) * this.sr));
    this.inA.band(spec.intake.tone, 2.2, this.sr); this.inB.band(spec.intake.tone * 2.3, 2.6, this.sr);
    this.tickF.band(3400, 1.6, this.sr);
    this.knockF.band(1750, 1.4, this.sr);
    this.ventF.band(3100, 0.9, this.sr);
    this.muteAt = 0;
    this.spool = 0; this.vent = 0; this.lift = 9; this.back.fill(0);
  }

  private rnd() {
    // Quick, repeatable random numbers: -1..1.
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 1073741823.5 - 1;
  }

  /** One cylinder lets go of its burnt gas. */
  private fire(i: number) {
    const s = this.s, l = this.load, over = this.rpm / s.redline;
    const mix = 1 + this.rnd() * s.uneven * (1.25 - 0.95 * l);
    let power = (0.42 + 0.58 * l) * (0.62 + 0.38 * Math.min(1, over * 1.5)) * mix;
    const lifted = l < 0.12 && over > 0.38;
    if (lifted) {
      // Engine braking: weak, ragged pulses, and fuel that catches fire late.
      power = 0.3 * (0.6 + 0.6 * Math.abs(this.rnd()));
      // They come in clusters: one bang often sets off the next.
      const often = 0.035 * Math.exp(-this.lift * 1.5) * Math.min(1, (over - 0.38) * 3) + (this.burst[0] + this.burst[1] > 0.02 ? 0.22 : 0);
      if (Math.abs(this.rnd()) < s.crackle * often) this.bang(0.35 + Math.abs(this.rnd()) ** 2 * 1.3);
    }
    if (this.cut > 0.5) {
      power *= 0.1;
      if (Math.abs(this.rnd()) < s.crackle * 0.12) this.bang(0.5 + Math.abs(this.rnd()) * 0.6);
    }
    if (this.limited > 0) power *= 0.06;
    // Big camshafts leave some burnt gas behind at idle, so every few beats one is weak.
    if (s.uneven > 0.15 && over < 0.2) power *= 0.72 + 0.4 * Math.abs(Math.sin(this.lope * 3.1 + i * 2.4));
    this.strength[i] = power;
    this.rise[i] += power; this.fall[i] += power;
    this.suckFast += (0.12 + 0.88 * l) * mix;
    this.tick += s.ticks * (0.4 + 0.6 * over) * (0.7 + 0.3 * this.rnd());
    if (s.knock) this.knock += s.knock * (0.5 + 0.5 * l) * (0.75 + 0.35 * this.rnd());
  }

  /** Unburnt fuel going off in the pipe. */
  private bang(v: number) {
    this.burst[this.rnd() > 0 ? 0 : 1] += v * 1.7;
    this.burstLeft = 1;
  }

  /** Fill two channels: what leaves the exhaust, and what comes from the front of the car. */
  process(exhaust: Float32Array, front: Float32Array, n = exhaust.length) {
    const s = this.s, w = this.want, sr = this.sr, ex = s.exhaust, cyl = s.cylinders, N = cyl.length;
    const kRpm = 1 - Math.exp(-1 / (sr * 0.018)), kLoad = 1 - Math.exp(-1 / (sr * 0.022)), kCut = 1 - Math.exp(-1 / (sr * 0.004));
    const over = this.rpm / s.redline, dt = n / sr;
    // Pulses get shorter as the engine revs, but not as fast as the gaps between them.
    const short = Math.pow(3000 / Math.max(900, this.rpm), 0.42), hard = 1.25 - 0.45 * this.load;
    this.kRise = Math.exp(-1 / (sr * 0.001 * s.pulse[0] * short * hard));
    this.kFall = Math.exp(-1 / (sr * 0.001 * s.pulse[1] * short));
    const mute = ex.mute[0] + (ex.mute[1] - ex.mute[0]) * (0.3 + 0.7 * this.load) * (0.5 + 0.5 * Math.min(1, over * 1.25));
    if (Math.abs(mute - this.muteAt) > this.muteAt * 0.015) {
      this.muteAt = mute;
      this.muteA.low(mute, 0.62, sr); this.muteB.low(mute * 1.55, 0.7, sr);
    }
    if (w.load < 0.12) this.lift += dt; else this.lift = 0;
    if (this.rpm > s.redline && this.limited <= 0) this.limited = 0.045;
    this.limited -= dt;
    this.lope += dt;
    if (s.turbo) {
      const target = Math.min(1, w.load * Math.max(0, over - 0.12) * 1.75);
      this.spool += (target - this.spool) * (1 - Math.exp(-dt / (target > this.spool ? 0.42 : 0.24)));
      // Lift off with the turbo spinning: the pressure has to go somewhere.
      if (this.lastLoad > 0.45 && w.load < 0.25 && this.spool > 0.28) { this.vent = Math.max(this.vent, this.spool); this.ventPh = 0; }
      this.lastLoad = w.load > this.lastLoad ? w.load : this.lastLoad + (w.load - this.lastLoad) * Math.min(1, dt * 14);
    }
    const ventK = Math.exp(-1 / (sr * 0.2)), burstK = Math.exp(-1 / (sr * 0.0052));
    const D0 = Math.min(SIZE - 4, (2 * ex.pipe[0] * sr) / HOT), D1 = Math.min(SIZE - 4, (2 * ex.pipe[1] * sr) / HOT);
    const i0 = Math.floor(D0), f0 = D0 - i0, i1 = Math.floor(D1), f1 = D1 - i1;
    const single = N < 1 || cyl.every((c) => c.bank === 0);
    const drv = 0.55 + ex.drive * (0.25 + 0.75 * this.load), norm = 1 / Math.tanh(drv * 0.9);
    const j0 = this.join[0], j1 = this.join[1], p0 = this.pipe[0], p1 = this.pipe[1], w0 = this.front[0], w1 = this.front[1];
    const steep = ex.shock * (0.15 + 0.85 * this.load) * (sr / 48000);

    for (let k = 0; k < n; k++) {
      // Twice smoothed: the page only sends a new speed once per picture.
      this.rpmA += (w.rpm - this.rpmA) * kRpm;
      this.rpm += (this.rpmA - this.rpm) * kRpm;
      this.load += (w.load - this.load) * kLoad;
      this.cut += (w.cut - this.cut) * kCut;
      this.phase += this.rpm / (120 * sr);
      if (this.phase >= 1) { this.phase -= 1; this.next = 0; }
      while (this.next < N && this.phase >= cyl[this.next].at) this.fire(this.next++);

      // Gas leaving the cylinders, each into its own length of pipe.
      const a = this.at;
      for (let c = 0; c < N; c++) {
        let q = this.fall[c] - this.rise[c];
        this.rise[c] *= this.kRise; this.fall[c] *= this.kFall;
        // The piston pushing out the rest during its way up.
        let p = this.phase - cyl[c].at;
        if (p < 0) p += 1;
        if (p < 0.27) { const u = p * 3.7037; q += this.strength[c] * 0.2 * 4 * u * (1 - u); }
        if (q < 1e-7) continue;
        const d = this.delay[c], di = d | 0, df = d - di, J = cyl[c].bank ? j1 : j0;
        J[(a + di) & MASK] += q * (1 - df);
        J[(a + di + 1) & MASK] += q * df;
      }
      const noise = this.rnd();
      // Only the upper part of the noise: gas hisses, it does not rumble.
      this.hissLow += (noise - this.hissLow) * 0.2;
      const hiss = noise - this.hissLow;
      let out = 0;
      for (let b = 0; b < (single ? 1 : 2); b++) {
        const J = b ? j1 : j0, P = b ? p1 : p0;
        let x = J[a];
        J[a] = 0;
        // Fast gas hisses, loudest at the front of each pulse.
        x += hiss * x * ex.rasp * (0.4 + 0.9 * this.load);
        if (this.burstLeft) {
          x += this.burst[b] * (0.35 + 0.9 * hiss);
          this.burst[b] *= burstK;
        }
        // Back and forth between where the pipes join and the open end.
        const I = b ? i1 : i0, F = b ? f1 : f0;
        const r = P[(a - I) & MASK] * (1 - F) + P[(a - I - 1) & MASK] * F;
        this.back[b] += (r - this.back[b]) * 0.36;
        const v = x - ex.ring * this.back[b];
        P[a] = v;
        // Loud waves travel faster at their crest than at their foot, so their
        // fronts pile up into shocks: the hard, brassy edge of a car flat out.
        const S = b ? w1 : w0;
        S[a] = v;
        const m = S[(a - 40) & MASK], run = 40 - Math.max(-36, Math.min(36, steep * m)), ri = run | 0, rf = run - ri;
        const y = S[(a - ri) & MASK] * (1 - rf) + S[(a - ri - 1) & MASK] * rf;
        // The open end radiates changes of pressure: highs carry further than lows.
        this.rumble[b] += (y - this.rumble[b]) * 0.0065;
        const e = (y - this.lastOut[b]) * 1.35 + (y - this.rumble[b]) * 0.42;
        this.lastOut[b] = y;
        out += e;
      }
      if (this.burstLeft && this.burst[0] + this.burst[1] < 1e-4) this.burstLeft = 0;
      if (ex.cross > 0 && !single) {
        const x0 = p0[(a - 40) & MASK], x1 = p1[(a - 40) & MASK];
        out += (x1 - x0) * ex.cross * 0.2;
      }
      this.at = (a + 1) & MASK;
      out = this.muteB.run(this.muteA.run(out));
      out = Math.tanh(out * drv) * norm;
      this.dcY = out - this.dcX + 0.9975 * this.dcY;
      this.dcX = out;
      // Nothing below what a tailpipe can push out.
      this.subA += (this.dcY - this.subA) * 0.0068;
      this.subB += (this.dcY - this.subA - this.subB) * 0.0068;
      exhaust[k] = (this.dcY - this.subA - this.subB) * 0.5 * s.gain;

      // ---- in front: air rushing in, valve gear, belts, turbo, gearbox
      this.suck += this.suckFast * 0.09;
      this.suckFast *= 0.91;
      this.suck *= 0.985;
      const gulp = this.suck * (0.8 + 0.5 * hiss * this.load);
      let f = (this.inA.run(gulp) * 1.5 + this.inB.run(gulp) * 0.8) * s.intake.level * (0.12 + 0.88 * this.load);
      f += this.tickF.run(this.tick * (0.5 + 0.8 * noise)) * 0.16;
      this.tick *= 0.955;
      if (s.knock) { f += this.knockF.run(this.knock * (0.6 + 0.7 * noise)) * 0.42; this.knock *= 0.972; }
      if (s.blower) {
        this.whine += (this.rpm * s.blower.ratio) / (60 * sr);
        if (this.whine >= 1) this.whine -= 1;
        const t = this.whine * 6.2831853;
        f += (Math.sin(t) + 0.45 * Math.sin(2 * t + 0.6) + 0.22 * Math.sin(3 * t)) * s.blower.level * 0.1 * (0.12 + 0.88 * this.load) * over;
      }
      if (s.turbo) {
        this.turboPh += (2300 + 7200 * this.spool) / sr;
        if (this.turboPh >= 1) this.turboPh -= 1;
        f += (Math.sin(this.turboPh * 6.2831853) * 0.028 + noise * 0.02) * this.spool * this.spool * s.turbo.level;
        if (this.vent > 0.002) {
          // The air flutters back through the wheel: chu-chu-chu.
          this.ventPh += 26 / sr;
          const flap = 0.45 + 0.55 * Math.max(0, Math.sin(this.ventPh * 6.2831853));
          f += this.ventF.run(noise) * this.vent * flap * s.turbo.valve * 0.5;
          this.vent *= ventK;
        }
      }
      if (s.gearWhine > 0) {
        this.mesh += (this.speed * 26 + (this.rpm / 60) * 1.7) / sr;
        this.mesh -= Math.floor(this.mesh);
        const t = this.mesh * 6.2831853;
        f += (Math.sin(t) + 0.5 * Math.sin(2 * t + 1)) * s.gearWhine * 0.05 * Math.min(1, this.speed / 16) * (0.45 + 0.55 * this.load);
      }
      this.speed += (w.speed - this.speed) * kLoad;
      front[k] = f * 0.9 * s.gain;
    }
  }
}

/**
 * How silencer, tailpipe and bodywork colour a single click, about 0.15 s long.
 * Laying the engine through it turns clean pulses into the thick, slightly
 * different-every-time tone of a real car.
 */
export function bodyResponse(sr: number, spec: EngineSpec): Float32Array {
  const n = Math.round(sr * 0.15), out = new Float32Array(n);
  let seed = 77;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 1073741823.5 - 1; };
  // Bodywork and silencer chambers ring at their own pitches.
  for (const [f, q, k] of spec.exhaust.body) {
    const tau = q / (Math.PI * f), ph = rnd() * 0.6, amp = (k * 1.5) / (tau * sr);
    for (let i = 0; i < n; i++) { const t = i / sr; out[i] += amp * Math.sin(6.2831853 * f * t + ph) * Math.exp(-t / tau); }
  }
  // Packing in the silencer scatters the rest, highs dying first.
  let l1 = 0, l2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, g = 0.5 * Math.exp(-t * 900) + 0.06;
    const x = rnd();
    l1 += (x - l1) * Math.min(1, g * 1.6); l2 += (l1 - l2) * Math.min(1, g * 2.2);
    out[i] += l2 * (0.4 * Math.exp(-t * 260) + 0.05 * Math.exp(-t * 34));
  }
  // The road a little later, then a wall across the street.
  for (const [ms, k] of [[3.1, 0.34], [7.9, 0.16], [23, 0.06], [41, 0.04]]) out[Math.round((ms / 1000) * sr)] += k;
  out[0] += 0.9;
  const tail = Math.round(sr * 0.03);
  for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
  let e = 0;
  for (let i = 0; i < n; i++) e += out[i] * out[i];
  const k = 1 / Math.sqrt(e);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
