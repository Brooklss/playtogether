/**
 * Car sounds, all calculated in the browser: engines built from individual
 * exhaust pulses, tyre squeal, wind, gravel, and crashes that sound different
 * every time and heavier the harder you hit.
 */
import type { AudioManager } from '../../../platform/audio/audio';

const BASE_RPM = 3000;
const GEARS = [0, 13, 21, 29, 37, 45, 62];

/** One looped recording of an engine at 3000 rpm. */
function engineLoop(ctx: AudioContext, type: 'v8' | 'flat4', harsh: number): AudioBuffer {
  const sr = ctx.sampleRate, revs = 32, n = Math.round((sr * revs * 60) / BASE_RPM);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const pattern = type === 'v8' ? [1, 0.72, 0.9, 0.62, 0.97, 0.8, 0.66, 0.86] : [1, 0.52, 0.92, 0.6];
  const fires = (revs / 2) * pattern.length, gap = n / fires;
  let seed = type === 'v8' ? 5 : 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const low = type === 'v8' ? 95 : 118;
  for (let k = 0; k < fires; k++) {
    const at = Math.round(k * gap + (rnd() - 0.5) * gap * 0.03 + (type === 'flat4' && k % 2 ? gap * 0.06 : 0));
    const amp = pattern[k % pattern.length] * (0.94 + rnd() * 0.12);
    const len = Math.round(sr * 0.05);
    let nz = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      nz += (rnd() * 2 - 1 - nz) * (0.22 + harsh * 0.4);
      const v = Math.sin(6.2832 * low * t) * Math.exp(-t * 62) + 0.55 * Math.sin(6.2832 * low * 2.7 * t + 0.4) * Math.exp(-t * 95)
        + (0.25 + harsh * 0.4) * Math.sin(6.2832 * low * 6.3 * t) * Math.exp(-t * 170) + nz * (0.3 + harsh * 0.55) * Math.exp(-t * 130);
      d[(at + i + n) % n] += v * amp;
    }
  }
  // Mechanical whine on top.
  for (let i = 0; i < n; i++) d[i] += Math.sin((6.2832 * i * revs * 11) / n) * 0.035 * harsh;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < n; i++) d[i] /= peak;
  return buf;
}

function drive(amount: number) {
  const c = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 511.5 - 1) * amount; c[i] = Math.tanh(x); }
  return c;
}

class Engine {
  private low: AudioBufferSourceNode; private high: AudioBufferSourceNode;
  private gl: GainNode; private gh: GainNode; private lp: BiquadFilterNode;
  readonly out: GainNode; private pan: StereoPannerNode;
  rpm = 1000;
  gear = 1;
  private cut = 0;

  constructor(private ctx: AudioContext, bus: AudioNode, a: AudioBuffer, b: AudioBuffer) {
    const src = (buf: AudioBuffer) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * buf.duration); return s; };
    this.low = src(a); this.high = src(b);
    this.gl = ctx.createGain(); this.gh = ctx.createGain();
    const shape = ctx.createWaveShaper();
    shape.curve = drive(2.2);
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 190; body.gain.value = 6; body.Q.value = 0.9;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass'; this.lp.Q.value = 0.8;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.low.connect(this.gl).connect(shape);
    this.high.connect(this.gh).connect(shape);
    shape.connect(body).connect(this.lp).connect(this.out).connect(this.pan).connect(bus);
  }

  /** speed m/s, load 0..1; returns true when it just changed up. */
  set(speed: number, load: number, dt: number, grounded: boolean, slip: number, vol: number, pan: number, doppler: number): boolean {
    let shifted = false;
    const v = Math.abs(speed);
    if (this.gear < 6 && v > GEARS[this.gear] * 1.02) { this.gear++; this.cut = 0.11; shifted = true; }
    else if (this.gear > 1 && v < GEARS[this.gear - 1] * 0.82) { this.gear--; this.cut = 0.05; }
    const frac = v / GEARS[this.gear];
    let want = 1050 + 6300 * Math.pow(Math.min(1.08, frac), 0.9);
    if (!grounded) want += load * 1500;
    want += slip * load * 1300;
    if (v < 3) want = 1000 + load * 3400;
    this.cut -= dt;
    this.rpm += (want - this.rpm) * Math.min(1, dt * (this.cut > 0 ? 22 : 11));
    const t = this.ctx.currentTime, r = this.rpm / BASE_RPM, power = this.cut > 0 ? 0.15 : 0.32 + load * 0.68, hi = Math.min(1, Math.max(0, (this.rpm - 2600) / 3600));
    this.low.playbackRate.setTargetAtTime(r * doppler, t, 0.02);
    this.high.playbackRate.setTargetAtTime(r * doppler, t, 0.02);
    this.gl.gain.setTargetAtTime((1 - hi * 0.75) * power, t, 0.03);
    this.gh.gain.setTargetAtTime(hi * power * 1.1, t, 0.03);
    this.lp.frequency.setTargetAtTime(500 + power * 2300 + hi * 2600, t, 0.04);
    this.out.gain.setTargetAtTime(vol, t, 0.06);
    this.pan.pan.setTargetAtTime(pan, t, 0.08);
    return shifted;
  }

  stop() {
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    for (const s of [this.low, this.high]) s.stop(this.ctx.currentTime + 0.5);
    setTimeout(() => this.pan.disconnect(), 700);
  }
}

export interface Rival { x: number; z: number; vx: number; vz: number; speed: number; load: number }

export class CarAudio {
  private ctx: AudioContext;
  private bus: GainNode;
  readonly own: Engine;
  private others: Engine[] = [];
  private noise: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private squeal: { g: GainNode; f: BiquadFilterNode[] };
  private wind: GainNode; private windF: BiquadFilterNode;
  private dirt: GainNode; private roll: GainNode; private scrape: GainNode;
  private kerb: { osc: OscillatorNode; g: GainNode };
  private lastCrash = 0;

  static create(audio: AudioManager): CarAudio | null {
    return audio.ctx && audio.noise ? new CarAudio(audio.ctx, audio.sfxBus, audio.noise) : null;
  }

  private constructor(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.noise = noise;
    this.bus = ctx.createGain();
    this.bus.connect(out);
    const a = engineLoop(ctx, 'v8', 0.15), b = engineLoop(ctx, 'v8', 0.9), c = engineLoop(ctx, 'flat4', 0.3), d = engineLoop(ctx, 'flat4', 0.95);
    this.own = new Engine(ctx, this.bus, a, b);
    this.others = [new Engine(ctx, this.bus, c, d), new Engine(ctx, this.bus, a, b)];

    const hiss = (type: BiquadFilterType, f: number, q: number) => {
      const s = ctx.createBufferSource();
      s.buffer = noise; s.loop = true;
      s.start(0, Math.random());
      this.sources.push(s);
      const fl = ctx.createBiquadFilter();
      fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(fl).connect(g).connect(this.bus);
      return { g, fl, s };
    };
    // Squealing rubber: two narrow bands that wander.
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(this.bus);
    const f = [820, 1260, 1930].map((hz, i) => {
      const s = ctx.createBufferSource();
      s.buffer = noise; s.loop = true;
      s.start(0, i * 0.6);
      this.sources.push(s);
      const q = ctx.createBiquadFilter();
      q.type = 'bandpass'; q.frequency.value = hz; q.Q.value = 16 - i * 3;
      const k = ctx.createGain();
      k.gain.value = [3.4, 2.6, 0.9][i];
      s.connect(q).connect(k).connect(g);
      return q;
    });
    this.squeal = { g, f };
    const w = hiss('bandpass', 500, 0.5);
    this.wind = w.g; this.windF = w.fl;
    this.dirt = hiss('lowpass', 420, 0.8).g;
    this.roll = hiss('lowpass', 170, 0.7).g;
    this.scrape = hiss('bandpass', 2600, 1.1).g;
    // Tyres drumming over the blocks of a kerb.
    const osc = ctx.createOscillator(), low = ctx.createBiquadFilter(), kg = ctx.createGain();
    osc.type = 'square'; osc.frequency.value = 40;
    low.type = 'lowpass'; low.frequency.value = 240; low.Q.value = 2;
    kg.gain.value = 0;
    osc.connect(low).connect(kg).connect(this.bus);
    osc.start();
    this.sources.push(osc);
    this.kerb = { osc, g: kg };
  }

  update(dt: number, o: { speed: number; load: number; slip: number; grounded: boolean; offroad: boolean; scrape: boolean; kerb: number; volume: number; x: number; z: number; vx: number; vz: number; right: [number, number]; rivals: Rival[] }) {
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, v = Math.min(1.3, Math.abs(o.speed) / 46), vol = o.volume;
    if (this.own.set(o.speed, o.load, dt, o.grounded, o.slip, 0.3 * vol, 0, 1)) this.pop(0.22 * vol);
    this.others.forEach((e, i) => {
      const r = o.rivals[i];
      if (!r) { e.set(0, 0, dt, true, 0, 0, 0, 1); return; }
      const dx = r.x - o.x, dz = r.z - o.z, d = Math.max(3, Math.hypot(dx, dz));
      const away = ((r.vx - o.vx) * dx + (r.vz - o.vz) * dz) / d;
      e.set(r.speed, r.load, dt, true, 0, vol * 0.24 * Math.min(1, 7 / d) * (d > 90 ? 0 : 1), Math.max(-0.8, Math.min(0.8, (dx * o.right[0] + dz * o.right[1]) / d)), 343 / (343 + away));
    });
    const sq = o.grounded && !o.offroad ? Math.pow(o.slip, 1.3) : 0;
    this.squeal.g.gain.setTargetAtTime(sq * 0.3 * vol, t, 0.05);
    this.squeal.f.forEach((f, i) => f.frequency.setTargetAtTime([820, 1260, 1930][i] * (0.88 + v * 0.22 + Math.sin(t * (7 + i * 3.1)) * 0.035 + (Math.random() - 0.5) * 0.05), t, 0.04));
    this.wind.gain.setTargetAtTime(v * v * 0.16 * vol, t, 0.1);
    this.windF.frequency.setTargetAtTime(350 + v * 900, t, 0.1);
    this.dirt.gain.setTargetAtTime(o.grounded && o.offroad ? Math.min(1, v * 2) * 0.55 * vol : 0, t, 0.05);
    this.roll.gain.setTargetAtTime(o.grounded ? v * 0.32 * vol : 0, t, 0.06);
    this.kerb.osc.frequency.setTargetAtTime(Math.max(8, Math.abs(o.speed) / 0.62), t, 0.03);
    this.kerb.g.gain.setTargetAtTime(o.kerb * 0.2 * vol, t, 0.015);
    this.scrape.gain.setTargetAtTime(o.scrape ? (0.1 + v * 0.16) * vol : 0, t, 0.02);
  }

  /** Short filtered burst. */
  private burst(o: { f: number; q: number; type?: BiquadFilterType; gain: number; dur: number; delay?: number; to?: number }) {
    const t = this.ctx.currentTime + (o.delay ?? 0), s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = o.type ?? 'bandpass'; f.Q.value = o.q;
    f.frequency.setValueAtTime(o.f, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(f).connect(g).connect(this.bus);
    s.start(t, Math.random() * 1.5);
    s.stop(t + o.dur + 0.02);
  }

  private thump(f0: number, f1: number, gain: number, dur: number) {
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private pop(gain: number) {
    this.burst({ f: 700, q: 0.8, gain, dur: 0.07, to: 180 });
    this.thump(160, 60, gain * 0.7, 0.08);
  }

  /** Metal on something. `v` = closing speed in m/s, `vol` by distance. */
  crash(v: number, vol: number) {
    const t = this.ctx.currentTime;
    if (this.ctx.state !== 'running' || vol < 0.03 || t - this.lastCrash < 0.06) return;
    this.lastCrash = t;
    const p = Math.min(1, v / 22), k = vol * (0.25 + p * 0.75);
    this.thump(110 - p * 35, 38, k * 0.95, 0.16 + p * 0.22);
    this.burst({ f: 1500, q: 0.4, type: 'lowpass', gain: k * 0.8, dur: 0.05 + p * 0.06, to: 300 });
    // Panels ringing: a handful of random metallic tones, each a bit later.
    const n = 3 + Math.round(p * 6);
    for (let i = 0; i < n; i++) this.burst({ f: 380 + Math.random() * 2600, q: 9 + Math.random() * 16, gain: k * (0.5 + Math.random() * 0.8), dur: 0.05 + Math.random() * (0.08 + p * 0.28), delay: Math.random() * (0.02 + p * 0.09) });
    // Crumpling, then bits and glass falling on the road.
    if (p > 0.3) for (let i = 0; i < 5; i++) this.burst({ f: 600 + Math.random() * 900, q: 1.5, gain: k * 0.45 * Math.random(), dur: 0.05, delay: 0.03 + i * 0.025 + Math.random() * 0.02 });
    if (p > 0.5) for (let i = 0; i < 12; i++) this.burst({ f: 3800 + Math.random() * 5200, q: 22, gain: k * 0.3 * Math.random(), dur: 0.03 + Math.random() * 0.06, delay: 0.09 + Math.random() * 0.55 });
  }

  /** A cone, crate or snowman bouncing off the bumper. */
  tap(v: number, vol: number, soft: boolean) {
    if (this.ctx.state !== 'running' || vol < 0.03) return;
    const k = vol * (0.25 + Math.min(1, v / 30) * 0.4);
    this.burst({ f: soft ? 420 : 780, q: soft ? 0.6 : 3, gain: k, dur: soft ? 0.16 : 0.07, to: soft ? 120 : 340 });
    this.thump(soft ? 90 : 170, 55, k * 0.8, 0.09);
  }

  /** Suspension taking a landing. */
  land(v: number, vol: number) {
    this.thump(85, 32, vol * (0.3 + v * 0.7), 0.2);
    this.burst({ f: 900, q: 0.5, type: 'lowpass', gain: vol * (0.15 + v * 0.35), dur: 0.09, to: 160 });
  }

  stop() {
    this.own.stop();
    for (const e of this.others) e.stop();
    const t = this.ctx.currentTime;
    this.bus.gain.setTargetAtTime(0, t, 0.08);
    for (const s of this.sources) s.stop(t + 0.5);
    setTimeout(() => this.bus.disconnect(), 700);
  }
}
