/**
 * Car sounds, all calculated in the browser: engines (engineSound.ts), tyre squeal, wind, gravel, and crashes that sound different
 * every time and heavier the harder you hit.
 */
import type { AudioManager } from '../../../platform/audio/audio';
import { Drivetrain } from '../sound/drivetrain';
import { EngineSound } from './engineSound';

/** Loudness of your own engine against everything else. */
const ENGINE = 1.05;

export interface Rival { id: number; car: number; x: number; z: number; yaw: number; speed: number; grounded: boolean }

/** An engine somewhere else on the track. The pedals of the others are not known, so they are read from how the car moves. */
class OtherEngine {
  private sound: EngineSound; private drive: Drivetrain;
  id = -1;
  private car = 0; private last = 0; private load = 0.5; private wait = 0;
  constructor(ctx: AudioContext, bus: AudioNode, seed: number) {
    this.sound = new EngineSound(ctx, bus, 0, seed);
    this.drive = new Drivetrain(0);
  }

  set(r: Rival | undefined, dt: number, o: { x: number; z: number; right: [number, number]; volume: number }) {
    this.wait -= dt;
    if (r && r.id !== this.id) {
      // Someone else came closer: let the previous car fade away first.
      if (this.id >= 0 && this.wait > 0) r = undefined;
      else { this.id = r.id; this.car = r.car; this.last = r.speed; this.drive.swap(r.car); }
    } else if (r) this.wait = 0.25;
    if (!r) { this.sound.set(this.car, this.drive, 0, { volume: 0, pan: 0, distance: 40, inside: 0, behind: 1 }); if (this.wait < -1) this.id = -1; return; }
    const pull = dt > 0 ? (r.speed - this.last) / dt : 0;
    this.last = r.speed;
    this.load += ((pull > -3 ? (r.speed > 1.5 ? 0.9 : 0.15) : 0) - this.load) * Math.min(1, dt * 7);
    this.drive.step({ speed: r.speed, load: this.load, grounded: r.grounded, slip: 0 }, dt);
    const dx = r.x - o.x, dz = r.z - o.z, d = Math.max(2, Math.hypot(dx, dz));
    this.sound.set(this.car, this.drive, r.speed, {
      volume: o.volume * ENGINE * 0.8 * Math.min(1, 6.5 / d) * Math.min(1, Math.max(0, (100 - d) / 25)),
      pan: Math.max(-0.85, Math.min(0.85, (dx * o.right[0] + dz * o.right[1]) / d)),
      distance: d, inside: 0,
      behind: 0.5 + 0.5 * (Math.sin(r.yaw) * dx + Math.cos(r.yaw) * dz) / d,
    });
  }
  stop() { this.sound.stop(); }
}

export interface CarSoundFrame {
  car: number;
  drive: Drivetrain;
  speed: number; slip: number; grounded: boolean; offroad: boolean; scrape: boolean; kerb: number;
  volume: number; x: number; z: number; right: [number, number];
  /** 0 = the camera follows the car … 1 = you sit in it. */
  inside: number;
  rivals: Rival[];
}

export class CarAudio {
  private ctx: AudioContext;
  private bus: GainNode;
  private own: EngineSound;
  private others: OtherEngine[];
  private noise: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private squeal: { g: GainNode; f: BiquadFilterNode[] };
  private wind: GainNode; private windF: BiquadFilterNode;
  private dirt: GainNode; private roll: GainNode; private scrape: GainNode;
  private rain: GainNode[] = [];
  private kerb: { osc: OscillatorNode; g: GainNode };
  private lastCrash = 0;

  /** `others`: how many rivals can be heard at once. */
  static create(audio: AudioManager, car: number, others: number, rain = false): CarAudio | null {
    return audio.ctx && audio.noise ? new CarAudio(audio.ctx, audio.sfxBus, audio.noise, car, others, rain) : null;
  }

  private constructor(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, car: number, others: number, rain: boolean) {
    this.ctx = ctx;
    this.noise = noise;
    this.bus = ctx.createGain();
    this.bus.connect(out);
    this.own = new EngineSound(ctx, this.bus, car, 1);
    this.others = Array.from({ length: others }, (_, i) => new OtherEngine(ctx, this.bus, i + 2));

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
    // Rain drumming on the car, and tyres hissing through water.
    if (rain) this.rain = [hiss('highpass', 3200, 0.4).g, hiss('bandpass', 1500, 0.5).g];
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

  /** Who can be heard: keep those already sounding, so that engines don't swap back and forth. */
  private assign(rivals: Rival[]) {
    const left = [...rivals], got: (Rival | undefined)[] = this.others.map((e) => { const i = left.findIndex((r) => r.id === e.id); return i < 0 ? undefined : left.splice(i, 1)[0]; });
    return got.map((r) => r ?? left.shift());
  }

  update(dt: number, o: CarSoundFrame) {
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, v = Math.min(1.3, Math.abs(o.speed) / 46), vol = o.volume;
    this.own.set(o.car, o.drive, o.speed, { volume: ENGINE * vol, pan: 0, distance: 3, inside: o.inside, behind: 1 - o.inside * 0.5 });
    const near = this.assign(o.rivals.slice(0, this.others.length));
    this.others.forEach((e, i) => e.set(near[i], dt, o));
    const sq = o.grounded && !o.offroad ? Math.pow(o.slip, 1.3) : 0;
    this.squeal.g.gain.setTargetAtTime(sq * 0.3 * vol, t, 0.05);
    this.squeal.f.forEach((f, i) => f.frequency.setTargetAtTime([820, 1260, 1930][i] * (0.88 + v * 0.22 + Math.sin(t * (7 + i * 3.1)) * 0.035 + (Math.random() - 0.5) * 0.05), t, 0.04));
    this.wind.gain.setTargetAtTime(v * v * 0.16 * vol, t, 0.1);
    this.windF.frequency.setTargetAtTime(350 + v * 900, t, 0.1);
    this.dirt.gain.setTargetAtTime(o.grounded && o.offroad ? Math.min(1, v * 2) * 0.55 * vol : 0, t, 0.05);
    this.roll.gain.setTargetAtTime(o.grounded ? v * 0.32 * vol : 0, t, 0.06);
    this.rain[0]?.gain.setTargetAtTime((0.022 + v * 0.02) * vol, t, 0.2);
    this.rain[1]?.gain.setTargetAtTime(((o.grounded ? v * 0.17 : 0) + 0.018) * vol, t, 0.08);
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
